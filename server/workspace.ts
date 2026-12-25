import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const WORKSPACE_ROOT = path.resolve(process.cwd(), 'workspace');
export const AGENTS_DIR = path.join(WORKSPACE_ROOT, '.agents');

export interface WorkspaceFileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  updatedAt: number;
  extension?: string;
}

export interface SubAgentDef {
  id: string;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  allowedTools: string[];
  model?: 'gemini-3.5-flash-lite' | 'gemini-helium';
  createdBy?: 'user' | 'agent' | 'builtin';
  updatedAt: number;
}

export function ensureWorkspace(): void {
  if (!fs.existsSync(WORKSPACE_ROOT)) {
    fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });
  }
  if (!fs.existsSync(AGENTS_DIR)) {
    fs.mkdirSync(AGENTS_DIR, { recursive: true });
  }

  // Seed clean starter workspace files on first run only
  const readmePath = path.join(WORKSPACE_ROOT, 'README.md');
  const existingEntries = fs.readdirSync(WORKSPACE_ROOT).filter((n) => n !== '.agents' && n !== '.git');
  if (existingEntries.length === 0 && !fs.existsSync(readmePath)) {
    fs.writeFileSync(
      readmePath,
      [
        '# Agent Kaiser Workspace',
        '',
        'Thư mục làm việc cục bộ được cấp phép cho Agent Kaiser đọc, ghi trực tiếp và đồng bộ Git tự động.',
        '',
        '## Tệp mẫu sẵn có',
        '- `hello.py`: Kịch bản Python mẫu có thể chạy ngay.',
        '- `server_demo.js`: Kịch bản Node.js mẫu.',
        '- `CounterCard.tsx`: Thành phần React có thể xem trước trực tiếp.',
        '',
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(
      path.join(WORKSPACE_ROOT, 'hello.py'),
      [
        'import datetime',
        '',
        'def fibonacci(n: int) -> list[int]:',
        '    seq = [0, 1]',
        '    for _ in range(max(0, n - 2)):',
        '        seq.append(seq[-1] + seq[-2])',
        '    return seq[:n]',
        '',
        'print("Xin chào từ Python tại CodeDock!")',
        'print("Thời gian:", datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"))',
        'print("10 số Fibonacci đầu:", fibonacci(10))',
        '',
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(
      path.join(WORKSPACE_ROOT, 'server_demo.js'),
      [
        'const items = [',
        '  { name: "Đọc tài liệu", status: "Sẵn sàng" },',
        '  { name: "Ghi trực tiếp", status: "Hoạt động" },',
        '  { name: "Đồng bộ Git", status: "Tự động" },',
        '];',
        '',
        'console.log("Node.js", process.version, "- CodeDock Runtime");',
        'for (const item of items) {',
        '  console.log(`- ${item.name}: ${item.status}`);',
        '}',
        '',
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(
      path.join(WORKSPACE_ROOT, 'CounterCard.tsx'),
      [
        'import React, { useState } from "react";',
        '',
        'export default function CounterCard() {',
        '  const [count, setCount] = useState(0);',
        '  const [note, setNote] = useState("Sẵn sàng thử nghiệm React");',
        '',
        '  return (',
        '    <div style={{',
        '      fontFamily: "system-ui, -apple-system, sans-serif",',
        '      background: "#15171c",',
        '      color: "#f4f4f5",',
        '      padding: "24px",',
        '      borderRadius: "16px",',
        '      border: "1px solid #27272a",',
        '      maxWidth: "380px",',
        '      margin: "24px auto",',
        '    }}>',
        '      <div style={{ fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>',
        '        Thành phần React trực tiếp',
        '      </div>',
        '      <h2 style={{ fontSize: "20px", fontWeight: 600, margin: "0 0 12px" }}>',
        '        Bộ đếm CodeDock',
        '      </h2>',
        '      <div style={{ fontSize: "40px", fontWeight: 700, marginBottom: "16px", fontVariantNumeric: "tabular-nums" }}>',
        '        {count}',
        '      </div>',
        '      <p style={{ fontSize: "13px", color: "#a1a1aa", marginBottom: "16px" }}>{note}</p>',
        '      <div style={{ display: "flex", gap: "8px" }}>',
        '        <button',
        '          onClick={() => { setCount(c => c + 1); setNote("Đã tăng +1 trực tiếp"); }}',
        '          style={{ flex: 1, padding: "10px 14px", borderRadius: "10px", border: "none", background: "#3b82f6", color: "#fff", fontWeight: 600, cursor: "pointer" }}',
        '        >',
        '          Tăng +1',
        '        </button>',
        '        <button',
        '          onClick={() => { setCount(0); setNote("Đã đặt lại về 0"); }}',
        '          style={{ padding: "10px 14px", borderRadius: "10px", border: "1px solid #3f3f46", background: "transparent", color: "#e4e4e7", cursor: "pointer" }}',
        '        >',
        '          Đặt lại',
        '        </button>',
        '      </div>',
        '    </div>',
        '  );',
        '}',
        '',
      ].join('\n'),
      'utf8'
    );
  }

  // Seed default reusable sub-agent templates if .agents is empty
  if (fs.readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.json')).length === 0) {
    const builtins: SubAgentDef[] = [
      {
        id: 'reviewer',
        name: 'Kiểm duyệt mã',
        role: 'Code Reviewer & QA',
        description: 'Đọc mã nguồn, phát hiện lỗi logic, bảo mật và đề xuất chỉnh sửa gọn nhẹ.',
        systemPrompt:
          'Bạn là Agent con chuyên kiểm duyệt mã nguồn (Code Reviewer). Hãy đọc các tệp liên quan, tìm lỗi tiềm ẩn, trường hợp biên, vấn đề hiệu năng hoặc bảo mật. Trả lời ngắn gọn bằng tiếng Việt kèm vị trí tệp và dòng cụ thể.',
        allowedTools: ['list_files', 'read_file', 'search_code', 'git_diff'],
        model: 'gemini-3.5-flash-lite',
        createdBy: 'builtin',
        updatedAt: Date.now(),
      },
      {
        id: 'python-builder',
        name: 'Kỹ sư Python',
        role: 'Python & Data Engineer',
        description: 'Viết, kiểm thử và tối ưu kịch bản Python trực tiếp trong thư mục làm việc.',
        systemPrompt:
          'Bạn là Agent con chuyên về Python. Hãy viết mã sạch, có type hint, chạy thử bằng công cụ run_python để xác nhận kết quả thực tế trước khi báo cáo cho Agent chính.',
        allowedTools: ['list_files', 'read_file', 'write_file', 'edit_file', 'run_python'],
        model: 'gemini-3.5-flash-lite',
        createdBy: 'builtin',
        updatedAt: Date.now(),
      },
      {
        id: 'researcher',
        name: 'Tra cứu kỹ thuật',
        role: 'Web Researcher',
        description: 'Tìm kiếm tài liệu API, thư viện mới nhất trên web và tổng hợp nguồn trích dẫn.',
        systemPrompt:
          'Bạn là Agent con chuyên nghiên cứu kỹ thuật trên web. Hãy dùng web_search và fetch_url để kiểm chứng thông tin mới nhất, luôn đính kèm đường dẫn nguồn đáng tin cậy và tóm tắt súc tích bằng tiếng Việt.',
        allowedTools: ['web_search', 'fetch_url', 'read_file'],
        model: 'gemini-3.5-flash-lite',
        createdBy: 'builtin',
        updatedAt: Date.now(),
      },
    ];
    for (const def of builtins) {
      fs.writeFileSync(path.join(AGENTS_DIR, `${def.id}.json`), JSON.stringify(def, null, 2), 'utf8');
    }
  }
}

export function normalizeRelativePath(inputPath: string): string {
  const cleaned = String(inputPath ?? '').replaceAll('\\', '/').trim();
  if (!cleaned || cleaned === '.' || cleaned === '/') {
    return '';
  }
  return cleaned.replace(/^\/+/, '').replace(/\/+$/, '');
}

export function resolveSafePath(inputPath: string, allowGitInternal = false): {
  absPath: string;
  relPath: string;
} {
  if (typeof inputPath !== 'string' || inputPath.includes('\0')) {
    throw new Error('Đường dẫn không hợp lệ.');
  }
  const normalized = normalizeRelativePath(inputPath);
  const absPath = path.resolve(WORKSPACE_ROOT, normalized || '.');

  if (absPath !== WORKSPACE_ROOT && !absPath.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Từ chối truy cập: đường dẫn nằm ngoài thư mục làm việc được cấp phép.');
  }

  const relPath = path.relative(WORKSPACE_ROOT, absPath).replaceAll('\\', '/');
  if (!allowGitInternal && (relPath === '.git' || relPath.startsWith('.git/'))) {
    throw new Error('Không được phép thao tác trực tiếp vào thư mục nội bộ .git.');
  }

  // Symlink escape guard for existing paths or closest existing parent
  let checkPath = absPath;
  while (!fs.existsSync(checkPath)) {
    const parent = path.dirname(checkPath);
    if (parent === checkPath) break;
    checkPath = parent;
  }
  if (fs.existsSync(checkPath)) {
    const realRoot = fs.realpathSync(WORKSPACE_ROOT);
    const realCheck = fs.realpathSync(checkPath);
    if (realCheck !== realRoot && !realCheck.startsWith(realRoot + path.sep)) {
      throw new Error('Từ chối truy cập: liên kết tượng trưng trỏ ra ngoài thư mục được phép.');
    }
  }

  return { absPath, relPath };
}

export function isPathAllowedByPolicy(relPath: string, allowedPaths?: string[]): boolean {
  if (!allowedPaths || allowedPaths.length === 0) return true;
  const cleanedRel = normalizeRelativePath(relPath);
  for (const rawRule of allowedPaths) {
    const rule = normalizeRelativePath(rawRule);
    if (!rule || rule === '.' || rule === '*') return true;
    if (cleanedRel === rule || cleanedRel.startsWith(rule + '/')) return true;
  }
  return false;
}

export function listWorkspaceFiles(relDir = '', maxDepth = 4): WorkspaceFileEntry[] {
  const { absPath } = resolveSafePath(relDir);
  if (!fs.existsSync(absPath)) return [];
  const results: WorkspaceFileEntry[] = [];

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth) return;
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    items.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    for (const item of items) {
      if (item.name === '.git' || item.name === 'node_modules' || item.name === '__pycache__') {
        continue;
      }
      const full = path.join(dir, item.name);
      const rel = path.relative(WORKSPACE_ROOT, full).replaceAll('\\', '/');
      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(full);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;

      if (item.isDirectory()) {
        results.push({
          name: item.name,
          path: rel,
          type: 'directory',
          size: 0,
          updatedAt: stat.mtimeMs,
        });
        walk(full, depth + 1);
      } else {
        results.push({
          name: item.name,
          path: rel,
          type: 'file',
          size: stat.size,
          updatedAt: stat.mtimeMs,
          extension: path.extname(item.name).toLowerCase().replace(/^\./, ''),
        });
      }
    }
  };

  walk(absPath, 0);
  return results;
}

export function readWorkspaceFile(relPath: string, startLine?: number, endLine?: number): {
  path: string;
  content: string;
  totalLines: number;
  fileSize: number;
  isBinary: boolean;
  truncated: boolean;
  streamed?: boolean;
} {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy tệp: ${relPath}`);
  }
  const stat = fs.statSync(absPath);
  if (stat.isDirectory()) {
    throw new Error(`Đường dẫn là thư mục, không phải tệp: ${safeRel}`);
  }

  // Sniff first 4KB to check if binary without loading whole 100MB+ file
  const fd = fs.openSync(absPath, 'r');
  let sampleLen = Math.min(stat.size, 4096);
  const sample = Buffer.alloc(sampleLen);
  try {
    if (sampleLen > 0) fs.readSync(fd, sample, 0, sampleLen, 0);
  } finally {
    fs.closeSync(fd);
  }

  let nonPrintable = 0;
  let hasNull = false;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 0) { hasNull = true; break; }
    if (b < 7 || (b > 14 && b < 32)) nonPrintable++;
  }
  const isBinary = hasNull || (sample.length > 0 && nonPrintable / sample.length > 0.2);

  if (isBinary) {
    return {
      path: safeRel,
      content: `[Tệp nhị phân (${(stat.size / (1024 * 1024)).toFixed(2)} MB). Hãy dùng công cụ file_info, inspect_binary, read_hex, extract_strings, search_binary hoặc zip_list nếu là tệp nén ZIP.]`,
      totalLines: 0,
      fileSize: stat.size,
      isBinary: true,
      truncated: true,
      streamed: true,
    };
  }

  // Fast path for normal files <= 2MB
  if (stat.size <= 2 * 1024 * 1024) {
    const raw = fs.readFileSync(absPath, 'utf8');
    const lines = raw.split('\n');
    const totalLines = lines.length;

    let slice = lines;
    if (typeof startLine === 'number' || typeof endLine === 'number') {
      const start = Math.max(1, Math.floor(startLine ?? 1));
      const end = Math.min(totalLines, Math.floor(endLine ?? totalLines));
      slice = lines.slice(start - 1, end);
    }

    let content = slice.join('\n');
    let truncated = false;
    if (content.length > 120_000) {
      content = content.slice(0, 120_000);
      truncated = true;
    }

    return { path: safeRel, content, totalLines, fileSize: stat.size, isBinary: false, truncated };
  }

  // Streaming synchronous range reader for 100MB+ text files (zero full-file RAM load)
  const start = Math.max(1, Math.floor(startLine ?? 1));
  const end = Math.floor(endLine ?? start + 249);
  const CHUNK_SIZE = 1024 * 1024;
  const buf = Buffer.alloc(CHUNK_SIZE);
  const collected: string[] = [];
  let charCount = 0;
  let currentLine = 1;
  let remainder = '';
  let truncated = false;

  const rfd = fs.openSync(absPath, 'r');
  try {
    let pos = 0;
    while (pos < stat.size) {
      const readLen = Math.min(CHUNK_SIZE, stat.size - pos);
      const n = fs.readSync(rfd, buf, 0, readLen, pos);
      if (n <= 0) break;
      const chunkStr = remainder + buf.subarray(0, n).toString('utf8');
      const parts = chunkStr.split('\n');
      remainder = parts.pop() ?? '';

      for (const line of parts) {
        if (currentLine >= start && currentLine <= end) {
          if (charCount + line.length > 120_000) {
            truncated = true;
            break;
          }
          collected.push(line);
          charCount += line.length + 1;
        }
        currentLine++;
        if (currentLine > end) {
          truncated = true;
          break;
        }
      }
      if (truncated || currentLine > end) break;
      pos += n;
    }
    if (!truncated && currentLine >= start && currentLine <= end && remainder.length > 0) {
      collected.push(remainder);
    }
  } finally {
    fs.closeSync(rfd);
  }

  return {
    path: safeRel,
    content: collected.join('\n'),
    totalLines: Math.max(currentLine, collected.length),
    fileSize: stat.size,
    isBinary: false,
    truncated: truncated || stat.size > 2 * 1024 * 1024,
    streamed: true,
  };
}

export function patchLargeTextFile(
  relPath: string,
  opts: {
    startLine?: number;
    endLine?: number;
    replacement?: string;
    search?: string;
    replace?: string;
    replaceAll?: boolean;
  }
): Promise<{ path: string; replaced: number; fileSizeBefore: number; fileSizeAfter: number }> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    return Promise.reject(new Error(`Không tìm thấy tệp: ${relPath}`));
  }
  const statBefore = fs.statSync(absPath);
  const tmpPath = path.join(path.dirname(absPath), `.patch_tmp_${Date.now()}_${Math.random().toString(36).slice(2)}`);

  return new Promise((resolve, reject) => {
    const rs = fs.createReadStream(absPath, { encoding: 'utf8', highWaterMark: 1024 * 1024 });
    const ws = fs.createWriteStream(tmpPath, { encoding: 'utf8' });

    let lineNum = 0;
    let carry = '';
    let replaced = 0;
    const hasRange = typeof opts.startLine === 'number' && typeof opts.endLine === 'number';
    const rangeStart = opts.startLine ?? 0;
    const rangeEnd = opts.endLine ?? 0;
    let rangeInserted = false;
    let firstWrite = true;

    const writeOut = (text: string) => {
      if (firstWrite) {
        ws.write(text);
        firstWrite = false;
      } else {
        ws.write('\n' + text);
      }
    };

    const handleLine = (line: string) => {
      lineNum++;
      if (hasRange) {
        if (lineNum >= rangeStart && lineNum <= rangeEnd) {
          if (!rangeInserted) {
            writeOut(opts.replacement ?? '');
            rangeInserted = true;
            replaced++;
          }
          return;
        }
        writeOut(line);
        return;
      }
      if (typeof opts.search === 'string' && opts.search.length > 0) {
        if (opts.replaceAll) {
          if (line.includes(opts.search)) {
            const parts = line.split(opts.search);
            replaced += parts.length - 1;
            writeOut(parts.join(opts.replace ?? ''));
          } else {
            writeOut(line);
          }
        } else if (replaced === 0 && line.includes(opts.search)) {
          const idx = line.indexOf(opts.search);
          writeOut(line.slice(0, idx) + (opts.replace ?? '') + line.slice(idx + opts.search.length));
          replaced = 1;
        } else {
          writeOut(line);
        }
        return;
      }
      writeOut(line);
    };

    rs.on('data', (chunk: string | Buffer) => {
      const text = carry + String(chunk);
      const lines = text.split('\n');
      carry = lines.pop() ?? '';
      for (const l of lines) handleLine(l);
    });

    rs.on('end', () => {
      if (carry.length > 0 || lineNum === 0) handleLine(carry);
      ws.end(() => {
        try {
          if (replaced === 0) {
            fs.unlinkSync(tmpPath);
            resolve({ path: safeRel, replaced: 0, fileSizeBefore: statBefore.size, fileSizeAfter: statBefore.size });
            return;
          }
          fs.renameSync(tmpPath, absPath);
          const statAfter = fs.statSync(absPath);
          resolve({
            path: safeRel,
            replaced,
            fileSizeBefore: statBefore.size,
            fileSizeAfter: statAfter.size,
          });
        } catch (err) {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          reject(err);
        }
      });
    });

    rs.on('error', (err) => {
      ws.destroy();
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      reject(err);
    });
    ws.on('error', (err) => {
      rs.destroy();
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      reject(err);
    });
  });
}

export function buildUnifiedDiff(relPath: string, before: string, after: string): string {
  const aLines = before ? before.split('\n') : [];
  const bLines = after ? after.split('\n') : [];
  const out: string[] = [`--- a/${relPath}`, `+++ b/${relPath}`];
  const maxLen = Math.max(aLines.length, bLines.length);

  let diffCount = 0;
  for (let i = 0; i < maxLen; i++) {
    const a = aLines[i];
    const b = bLines[i];
    if (a === b) {
      if (diffCount > 0 && diffCount < 160 && (i < 5 || Math.abs(i - maxLen) < 5)) {
        out.push(` ${a ?? ''}`);
      }
      continue;
    }
    if (diffCount > 160) {
      out.push('... (rút gọn phần diff còn lại)');
      break;
    }
    if (a !== undefined) {
      out.push(`-${a}`);
      diffCount++;
    }
    if (b !== undefined) {
      out.push(`+${b}`);
      diffCount++;
    }
  }
  return out.join('\n');
}

export function writeWorkspaceFile(relPath: string, content: string): {
  path: string;
  created: boolean;
  bytes: number;
  diff: string;
} {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel) throw new Error('Thiếu tên tệp cần ghi.');
  const existed = fs.existsSync(absPath);
  const before = existed ? fs.readFileSync(absPath, 'utf8') : '';
  const dir = path.dirname(absPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(absPath, content, 'utf8');
  return {
    path: safeRel,
    created: !existed,
    bytes: Buffer.byteLength(content, 'utf8'),
    diff: buildUnifiedDiff(safeRel, before, content),
  };
}

export function editWorkspaceFile(relPath: string, searchText: string, replaceText: string): {
  path: string;
  occurrences: number;
  diff: string;
} {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy tệp để chỉnh sửa: ${relPath}`);
  }
  const before = fs.readFileSync(absPath, 'utf8');
  const idx = before.indexOf(searchText);
  if (idx === -1) {
    throw new Error(`Không tìm thấy đoạn văn bản khớp trong tệp ${safeRel}.`);
  }
  const after = before.slice(0, idx) + replaceText + before.slice(idx + searchText.length);
  fs.writeFileSync(absPath, after, 'utf8');
  return {
    path: safeRel,
    occurrences: 1,
    diff: buildUnifiedDiff(safeRel, before, after),
  };
}

export function deleteWorkspaceFile(relPath: string): { path: string; deleted: boolean } {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy tệp/thư mục: ${relPath}`);
  }
  const stat = fs.lstatSync(absPath);
  if (stat.isDirectory()) {
    fs.rmSync(absPath, { recursive: true, force: true });
  } else {
    fs.unlinkSync(absPath);
  }
  return { path: safeRel, deleted: true };
}

export function createWorkspaceFolder(relPath: string): { path: string } {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel) throw new Error('Thiếu tên thư mục.');
  fs.mkdirSync(absPath, { recursive: true });
  return { path: safeRel };
}

export function searchWorkspaceCode(query: string, relDir = ''): Array<{
  path: string;
  line: number;
  preview: string;
}> {
  if (!query || !query.trim()) return [];
  const lower = query.toLowerCase();
  const entries = listWorkspaceFiles(relDir, 5).filter((e) => e.type === 'file');
  const hits: Array<{ path: string; line: number; preview: string }> = [];

  for (const entry of entries) {
    if (entry.size > 512 * 1024 * 1024) continue;
    try {
      const full = path.join(WORKSPACE_ROOT, entry.path);
      // Fast binary sniff on first 4KB
      const sfd = fs.openSync(full, 'r');
      const head = Buffer.alloc(Math.min(entry.size, 4096));
      try {
        if (head.length > 0) fs.readSync(sfd, head, 0, head.length, 0);
      } finally {
        fs.closeSync(sfd);
      }
      if (head.includes(0)) continue;

      if (entry.size <= 2 * 1024 * 1024) {
        const text = fs.readFileSync(full, 'utf8');
        const lines = text.split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(lower)) {
            hits.push({
              path: entry.path,
              line: i + 1,
              preview: lines[i].trim().slice(0, 180),
            });
            if (hits.length >= 80) return hits;
          }
        }
      } else {
        // Streaming chunk search for 100MB+ text files
        const CHUNK = 2 * 1024 * 1024;
        const buf = Buffer.alloc(CHUNK);
        const rfd = fs.openSync(full, 'r');
        let pos = 0;
        let lineNum = 1;
        let rem = '';
        try {
          while (pos < entry.size && hits.length < 80) {
            const n = fs.readSync(rfd, buf, 0, Math.min(CHUNK, entry.size - pos), pos);
            if (n <= 0) break;
            const chunk = rem + buf.subarray(0, n).toString('utf8');
            const parts = chunk.split('\n');
            rem = parts.pop() ?? '';
            for (const line of parts) {
              if (line.toLowerCase().includes(lower)) {
                hits.push({ path: entry.path, line: lineNum, preview: line.trim().slice(0, 180) });
                if (hits.length >= 80) break;
              }
              lineNum++;
            }
            pos += n;
          }
          if (hits.length < 80 && rem.toLowerCase().includes(lower)) {
            hits.push({ path: entry.path, line: lineNum, preview: rem.trim().slice(0, 180) });
          }
        } finally {
          fs.closeSync(rfd);
        }
      }
    } catch {
      continue;
    }
  }
  return hits;
}

export function listSubAgentTemplates(): SubAgentDef[] {
  ensureWorkspace();
  const files = fs.readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.json'));
  const defs: SubAgentDef[] = [];
  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(AGENTS_DIR, file), 'utf8');
      const parsed = JSON.parse(raw) as SubAgentDef;
      if (parsed && parsed.id && parsed.name) {
        defs.push(parsed);
      }
    } catch {
      continue;
    }
  }
  return defs.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export function saveSubAgentTemplate(def: Omit<SubAgentDef, 'id' | 'updatedAt'> & { id?: string }): SubAgentDef {
  ensureWorkspace();
  const rawSlug = (def.id || def.name || 'agent')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const id = rawSlug || `agent-${Date.now()}`;
  const full: SubAgentDef = {
    id,
    name: def.name.trim(),
    role: (def.role || 'Specialized Agent').trim(),
    description: (def.description || '').trim(),
    systemPrompt: def.systemPrompt.trim(),
    allowedTools: Array.isArray(def.allowedTools) ? def.allowedTools : ['read_file', 'list_files'],
    model: def.model === 'gemini-helium' ? 'gemini-helium' : 'gemini-3.5-flash-lite',
    createdBy: def.createdBy ?? 'user',
    updatedAt: Date.now(),
  };
  fs.writeFileSync(path.join(AGENTS_DIR, `${id}.json`), JSON.stringify(full, null, 2), 'utf8');
  return full;
}

export function deleteSubAgentTemplate(id: string): boolean {
  ensureWorkspace();
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return false;
  const target = path.join(AGENTS_DIR, `${safeId}.json`);
  if (!fs.existsSync(target)) return false;
  fs.unlinkSync(target);
  return true;
}

// ===== SAFE GIT ENGINE =====
async function runGit(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync('git', args, {
    cwd: WORKSPACE_ROOT,
    timeout: 15000,
    maxBuffer: 1024 * 1024,
    env: {
      PATH: process.env.PATH ?? '/usr/bin:/bin',
      HOME: process.env.HOME ?? '/tmp',
      GIT_TERMINAL_PROMPT: '0',
    },
  });
  return { stdout: String(stdout ?? ''), stderr: String(stderr ?? '') };
}

export async function ensureGitRepo(authorName = 'Agent Kaiser', authorEmail = 'agent@kaiser.local'): Promise<void> {
  ensureWorkspace();
  const gitDir = path.join(WORKSPACE_ROOT, '.git');
  if (!fs.existsSync(gitDir)) {
    await runGit(['init', '-b', 'main']).catch(async () => {
      await runGit(['init']);
    });
    await runGit(['config', 'user.name', authorName.slice(0, 80)]);
    await runGit(['config', 'user.email', authorEmail.slice(0, 120)]);
    fs.writeFileSync(
      path.join(WORKSPACE_ROOT, '.gitignore'),
      'node_modules/\n__pycache__/\n*.pyc\n.DS_Store\n',
      'utf8'
    );
    await runGit(['add', '-A']);
    await runGit(['commit', '-m', 'chore: khởi tạo thư mục làm việc Agent Kaiser']).catch(() => {});
  }
}

export async function getGitStatus(): Promise<{
  isRepo: boolean;
  branch: string;
  remoteUrl: string;
  clean: boolean;
  ahead: number;
  behind: number;
  changes: Array<{ status: string; path: string }>;
  commits: Array<{ hash: string; author: string; date: string; message: string }>;
}> {
  const gitDir = path.join(WORKSPACE_ROOT, '.git');
  if (!fs.existsSync(gitDir)) {
    return {
      isRepo: false,
      branch: '',
      remoteUrl: '',
      clean: true,
      ahead: 0,
      behind: 0,
      changes: [],
      commits: [],
    };
  }

  let branch = 'main';
  try {
    const b = await runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
    branch = b.stdout.trim() || 'main';
  } catch {
    branch = 'main';
  }

  let remoteUrl = '';
  try {
    const r = await runGit(['remote', 'get-url', 'origin']);
    remoteUrl = r.stdout.trim();
  } catch {
    remoteUrl = '';
  }

  const st = await runGit(['status', '--porcelain']);
  const changes = st.stdout
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((line) => ({
      status: line.slice(0, 2).trim() || 'M',
      path: line.slice(3).trim(),
    }));

  let commits: Array<{ hash: string; author: string; date: string; message: string }> = [];
  try {
    const lg = await runGit(['log', '-n', '20', '--pretty=format:%h\t%an\t%ar\t%s']);
    commits = lg.stdout
      .split('\n')
      .filter((l) => l.trim().length > 0)
      .map((line) => {
        const [hash, author, date, ...msg] = line.split('\t');
        return { hash, author, date, message: msg.join('\t') };
      });
  } catch {
    commits = [];
  }

  return {
    isRepo: true,
    branch,
    remoteUrl,
    clean: changes.length === 0,
    ahead: 0,
    behind: 0,
    changes,
    commits,
  };
}

export async function getGitDiff(relPath?: string): Promise<string> {
  await ensureGitRepo();
  const args = ['diff', 'HEAD'];
  if (relPath) {
    const { relPath: safeRel } = resolveSafePath(relPath);
    if (safeRel) args.push('--', safeRel);
  }
  try {
    const res = await runGit(args);
    if (res.stdout.trim()) return res.stdout;
  } catch {
    // Fallback if repo has no commits yet
  }
  const staged = await runGit(relPath ? ['diff', '--', normalizeRelativePath(relPath)] : ['diff']).catch(() => ({
    stdout: '',
  }));
  return staged.stdout || '(Không có thay đổi so với bản commit gần nhất)';
}

export async function gitCommitAll(
  message: string,
  authorName?: string,
  authorEmail?: string
): Promise<{ committed: boolean; hash?: string; message: string; files?: string[] }> {
  await ensureGitRepo(authorName, authorEmail);
  if (authorName) await runGit(['config', 'user.name', authorName.slice(0, 80)]).catch(() => {});
  if (authorEmail) await runGit(['config', 'user.email', authorEmail.slice(0, 120)]).catch(() => {});

  const stBefore = await runGit(['status', '--porcelain']);
  const candidateFiles = stBefore.stdout
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => l.slice(3).trim().replace(/^"(.*)"$/, '$1'));

  if (candidateFiles.length === 0) {
    return { committed: false, message: 'Không có thay đổi mới để đồng bộ.' };
  }

  // Stage files <= 50MB so Git auto-sync never stalls on huge binaries/archives
  const MAX_GIT_FILE_BYTES = 50 * 1024 * 1024;
  const stageable: string[] = [];
  const skippedLarge: string[] = [];
  for (const rel of candidateFiles) {
    try {
      const abs = path.join(WORKSPACE_ROOT, rel);
      if (fs.existsSync(abs) && fs.statSync(abs).size > MAX_GIT_FILE_BYTES) {
        skippedLarge.push(rel);
        continue;
      }
    } catch {
      // deleted file can still be staged
    }
    stageable.push(rel);
  }

  if (stageable.length === 0) {
    return {
      committed: false,
      message: `Bỏ qua commit tự động cho ${skippedLarge.length} tệp lớn (>50MB).`,
    };
  }

  await runGit(['add', '--', ...stageable]);
  const cleanMsg = (message || 'chore(kaiser): cập nhật tệp').replace(/[\r\n]+/g, ' ').slice(0, 160);
  await runGit(['commit', '-m', cleanMsg]);
  const rev = await runGit(['rev-parse', '--short', 'HEAD']).catch(() => ({ stdout: '' }));
  return {
    committed: true,
    hash: rev.stdout.trim(),
    message: skippedLarge.length > 0 ? `${cleanMsg} (bỏ qua ${skippedLarge.length} tệp >50MB)` : cleanMsg,
    files: stageable,
  };
}

export async function gitRevertFile(relPath: string): Promise<{ reverted: boolean; path: string }> {
  const { relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel) throw new Error('Thiếu đường dẫn tệp.');
  await ensureGitRepo();
  await runGit(['checkout', 'HEAD', '--', safeRel]);
  return { reverted: true, path: safeRel };
}

export async function gitSetRemote(remoteUrl: string): Promise<{ remoteUrl: string }> {
  await ensureGitRepo();
  const trimmed = remoteUrl.trim();
  if (!trimmed) {
    await runGit(['remote', 'remove', 'origin']).catch(() => {});
    return { remoteUrl: '' };
  }
  if (trimmed.startsWith('-')) {
    throw new Error('URL kho Git không hợp lệ.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('URL kho Git phải có định dạng https:// hoặc http:// hợp lệ.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Chỉ hỗ trợ URL remote giao thức https:// hoặc http://.');
  }
  const hasOrigin = await runGit(['remote', 'get-url', 'origin']).then(() => true).catch(() => false);
  if (hasOrigin) {
    await runGit(['remote', 'set-url', 'origin', parsed.toString()]);
  } else {
    await runGit(['remote', 'add', 'origin', parsed.toString()]);
  }
  return { remoteUrl: parsed.toString() };
}

export async function gitSyncRemote(action: 'push' | 'pull'): Promise<{ ok: boolean; output: string }> {
  await ensureGitRepo();
  const status = await getGitStatus();
  if (!status.remoteUrl) {
    return { ok: false, output: 'Chưa cấu hình remote origin. Đã lưu lịch sử commit cục bộ.' };
  }
  const args = action === 'push' ? ['push', '-u', 'origin', status.branch || 'main'] : ['pull', '--rebase', 'origin', status.branch || 'main'];
  const res = await runGit(args);
  return { ok: true, output: (res.stdout + '\n' + res.stderr).trim() || `Đã ${action} thành công.` };
}
