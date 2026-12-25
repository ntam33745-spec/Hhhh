import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as esbuild from 'esbuild';
import { WORKSPACE_ROOT, resolveSafePath } from './workspace.ts';

export interface RunResult {
  language: 'python' | 'node' | 'react';
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  previewHtml?: string;
}

const MAX_OUTPUT_BYTES = 180_000;
const EXEC_TIMEOUT_MS = 30_000;

function getSandboxedEnv(): NodeJS.ProcessEnv {
  // Never pass GEMINI_API_KEY or host secrets to executed code
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: WORKSPACE_ROOT,
    LANG: 'en_US.UTF-8',
    PYTHONIOENCODING: 'utf-8',
    NODE_ENV: 'development',
  };
}

function runProcess(
  command: string,
  args: string[],
  cwd: string
): Promise<{ exitCode: number | null; stdout: string; stderr: string; durationMs: number; timedOut: boolean }> {
  const start = Date.now();
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const child = spawn(command, args, {
      cwd,
      env: getSandboxedEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, EXEC_TIMEOUT_MS);

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT_BYTES) {
        stdout += chunk.toString('utf8');
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT_BYTES) {
        stderr += chunk.toString('utf8');
      }
    });

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stdout.length >= MAX_OUTPUT_BYTES) stdout += '\n... [Đã cắt ngắn đầu ra]';
      if (stderr.length >= MAX_OUTPUT_BYTES) stderr += '\n... [Đã cắt ngắn lỗi]';
      resolve({
        exitCode,
        stdout,
        stderr,
        durationMs: Date.now() - start,
        timedOut,
      });
    };

    child.on('error', (err) => {
      stderr += err.message;
      finish(1);
    });

    child.on('close', (code) => {
      finish(code);
    });
  });
}

export async function runPython(opts: { code?: string; filePath?: string }): Promise<RunResult> {
  if (opts.filePath) {
    const { absPath } = resolveSafePath(opts.filePath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Không tìm thấy tệp Python: ${opts.filePath}`);
    }
    const res = await runProcess('python3', [absPath], WORKSPACE_ROOT);
    return { language: 'python', ...res };
  }
  const code = String(opts.code ?? '');
  if (!code.trim()) {
    throw new Error('Không có mã Python để thực thi.');
  }
  const res = await runProcess('python3', ['-c', code], WORKSPACE_ROOT);
  return { language: 'python', ...res };
}

export async function runNode(opts: { code?: string; filePath?: string }): Promise<RunResult> {
  if (opts.filePath) {
    const { absPath } = resolveSafePath(opts.filePath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Không tìm thấy tệp Node.js: ${opts.filePath}`);
    }
    const ext = path.extname(absPath).toLowerCase();
    if (ext === '.ts' || ext === '.mts') {
      const source = fs.readFileSync(absPath, 'utf8');
      const transformed = await esbuild.transform(source, {
        loader: 'ts',
        format: 'esm',
        target: 'node22',
      });
      const tmpFile = path.join(os.tmpdir(), `codedock_${Date.now()}_${Math.random().toString(36).slice(2)}.mjs`);
      fs.writeFileSync(tmpFile, transformed.code, 'utf8');
      try {
        const res = await runProcess('node', [tmpFile], WORKSPACE_ROOT);
        return { language: 'node', ...res };
      } finally {
        fs.unlink(tmpFile, () => {});
      }
    }
    const res = await runProcess('node', [absPath], WORKSPACE_ROOT);
    return { language: 'node', ...res };
  }

  const code = String(opts.code ?? '');
  if (!code.trim()) {
    throw new Error('Không có mã Node.js để thực thi.');
  }
  const tmpFile = path.join(os.tmpdir(), `codedock_${Date.now()}_${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(tmpFile, code, 'utf8');
  try {
    const res = await runProcess('node', [tmpFile], WORKSPACE_ROOT);
    return { language: 'node', ...res };
  } finally {
    fs.unlink(tmpFile, () => {});
  }
}

export async function buildReactPreview(opts: { code: string; title?: string }): Promise<RunResult> {
  const start = Date.now();
  const code = String(opts.code ?? '').trim();
  if (!code) {
    throw new Error('Không có mã React/JSX để xem trước.');
  }

  // If the code already looks like a complete HTML doc, return it directly
  if (/^\s*<!doctype html/i.test(code) || /^\s*<html/i.test(code)) {
    return {
      language: 'react',
      exitCode: 0,
      stdout: 'Đã biên dịch bản xem trước HTML.',
      stderr: '',
      durationMs: Date.now() - start,
      timedOut: false,
      previewHtml: code,
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codedock_react_'));
  const compFile = path.join(tmpDir, 'UserComponent.tsx');
  const entryFile = path.join(tmpDir, 'entry.tsx');

  // Auto-detect export style (default export vs named export vs plain JSX)
  const hasDefaultExport = /export\s+default\s+/.test(code);
  const compSource = hasDefaultExport
    ? code
    : `import React from 'react';\n${code}\nexport default typeof App !== 'undefined' ? App : () => null;`;

  fs.writeFileSync(compFile, compSource, 'utf8');
  fs.writeFileSync(
    entryFile,
    `
import React from 'react';
import { createRoot } from 'react-dom/client';
import UserComp from './UserComponent';

class PreviewErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 16, color: '#fca5a5', background: '#1f1215', border: '1px solid #7f1d1d', borderRadius: 10, fontFamily: 'monospace', fontSize: 13 }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Lỗi hiển thị React:</div>
          <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{this.state.error.message}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <PreviewErrorBoundary>
      <UserComp />
    </PreviewErrorBoundary>
  );
}
`,
    'utf8'
  );

  try {
    const result = await esbuild.build({
      entryPoints: [entryFile],
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      target: 'es2020',
      minify: true,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      nodePaths: [path.resolve(process.cwd(), 'node_modules')],
      absWorkingDir: tmpDir,
    });

    const jsCode = result.outputFiles[0]?.text ?? '';
    // Escape closing script tag safely
    const safeJs = jsCode.replace(/<\/script/gi, '<\\/script');
    const safeTitle = (opts.title || 'Agent Kaiser React Preview')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle}</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #0d0e11; color: #f4f4f5; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; min-height: 100%; }
  #root { padding: 12px; }
  button, input, select, textarea { font-family: inherit; }
</style>
</head>
<body>
<div id="root"></div>
<script>${safeJs}</script>
</body>
</html>`;

    return {
      language: 'react',
      exitCode: 0,
      stdout: `Biên dịch React thành công (${Math.round(jsCode.length / 1024)} KB bundle).`,
      stderr: '',
      durationMs: Date.now() - start,
      timedOut: false,
      previewHtml: html,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      language: 'react',
      exitCode: 1,
      stdout: '',
      stderr: msg,
      durationMs: Date.now() - start,
      timedOut: false,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
