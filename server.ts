import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import {
  WORKSPACE_ROOT,
  ensureWorkspace,
  ensureGitRepo,
  listWorkspaceFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  patchLargeTextFile,
  deleteWorkspaceFile,
  createWorkspaceFolder,
  searchWorkspaceCode,
  listSubAgentTemplates,
  saveSubAgentTemplate,
  deleteSubAgentTemplate,
  getGitStatus,
  getGitDiff,
  gitCommitAll,
  gitRevertFile,
  gitSetRemote,
  gitSyncRemote,
} from './server/workspace.ts';
import {
  getFileInfo,
  readHexRange,
  patchBinaryBytes,
  extractBinaryStrings,
  inspectBinaryStructure,
  zipListEntries,
  zipReadEntry,
  zipExtractSafe,
} from './server/binary.ts';
import { runPython, runNode, buildReactPreview } from './server/runners.ts';
import { runAgentTurn, resolveApproval, type AgentRunInput } from './server/agent.ts';

async function startServer() {
  ensureWorkspace();
  await ensureGitRepo().catch((err) => {
    console.warn('Git init skipped:', err instanceof Error ? err.message : String(err));
  });

  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // --- WORKSPACE FILES ---
  app.get('/api/files', (req, res) => {
    try {
      const dir = typeof req.query.path === 'string' ? req.query.path : '';
      const entries = listWorkspaceFiles(dir);
      res.json({ root: WORKSPACE_ROOT, rootName: path.basename(WORKSPACE_ROOT), entries });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể liệt kê tệp.' });
    }
  });

  app.get('/api/files/read', (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const startLine = typeof req.query.startLine === 'string' ? Number(req.query.startLine) : undefined;
      const endLine = typeof req.query.endLine === 'string' ? Number(req.query.endLine) : undefined;
      const data = readWorkspaceFile(
        relPath,
        Number.isFinite(startLine) ? startLine : undefined,
        Number.isFinite(endLine) ? endLine : undefined
      );
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể đọc tệp.' });
    }
  });

  app.get('/api/files/info', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const includeHash = req.query.hash !== 'false';
      res.json(await getFileInfo(relPath, includeHash));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể đọc thông tin tệp.' });
    }
  });

  app.get('/api/files/hex', (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const offset = Number(req.query.offset ?? 0) || 0;
      const length = Number(req.query.length ?? 512) || 512;
      res.json(readHexRange(relPath, offset, length));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể đọc hex.' });
    }
  });

  app.post('/api/files/patch-binary', (req, res) => {
    try {
      const { path: relPath, offset, hexBytes } = req.body ?? {};
      if (typeof relPath !== 'string' || typeof hexBytes !== 'string') {
        res.status(400).json({ error: 'Thiếu đường dẫn hoặc chuỗi byte hex.' });
        return;
      }
      res.json(patchBinaryBytes(relPath, Number(offset ?? 0), hexBytes));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể vá tệp nhị phân.' });
    }
  });

  app.post('/api/files/patch-large', async (req, res) => {
    try {
      const { path: relPath, startLine, endLine, replacement, search, replace, replaceAll } = req.body ?? {};
      if (typeof relPath !== 'string') {
        res.status(400).json({ error: 'Thiếu đường dẫn tệp.' });
        return;
      }
      res.json(
        await patchLargeTextFile(relPath, {
          startLine: typeof startLine === 'number' ? startLine : undefined,
          endLine: typeof endLine === 'number' ? endLine : undefined,
          replacement: typeof replacement === 'string' ? replacement : undefined,
          search: typeof search === 'string' ? search : undefined,
          replace: typeof replace === 'string' ? replace : undefined,
          replaceAll: replaceAll === true,
        })
      );
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể sửa tệp lớn.' });
    }
  });

  app.get('/api/files/strings', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const filter = typeof req.query.filter === 'string' ? req.query.filter : undefined;
      const minLen = Number(req.query.minLen ?? 5) || 5;
      res.json(await extractBinaryStrings(relPath, { minLen, filter, maxResults: 200 }));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể trích chuỗi.' });
    }
  });

  app.get('/api/files/inspect', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      res.json(await inspectBinaryStructure(relPath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể phân tích nhị phân.' });
    }
  });

  app.get('/api/zip/list', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const filter = typeof req.query.filter === 'string' ? req.query.filter : '';
      res.json(await zipListEntries(relPath, filter));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể liệt kê ZIP.' });
    }
  });

  app.get('/api/zip/read', async (req, res) => {
    try {
      const zipPath = typeof req.query.zipPath === 'string' ? req.query.zipPath : '';
      const entry = typeof req.query.entry === 'string' ? req.query.entry : '';
      res.json(await zipReadEntry(zipPath, entry, { startLine: 1, endLine: 300 }));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể đọc mục ZIP.' });
    }
  });

  app.post('/api/zip/extract', async (req, res) => {
    try {
      const { zipPath, destDir, entries } = req.body ?? {};
      if (typeof zipPath !== 'string') {
        res.status(400).json({ error: 'Thiếu đường dẫn tệp ZIP.' });
        return;
      }
      res.json(
        await zipExtractSafe(
          zipPath,
          typeof destDir === 'string' ? destDir : undefined,
          Array.isArray(entries) ? entries.map(String) : undefined
        )
      );
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể giải nén ZIP.' });
    }
  });

  app.post('/api/files/write', async (req, res) => {
    try {
      const { path: relPath, content, autoGitSync, commitMessage, authorName, authorEmail } = req.body ?? {};
      if (typeof relPath !== 'string' || typeof content !== 'string') {
        res.status(400).json({ error: 'Thiếu đường dẫn hoặc nội dung tệp.' });
        return;
      }
      const written = writeWorkspaceFile(relPath, content);
      let gitSync = null;
      if (autoGitSync) {
        gitSync = await gitCommitAll(
          typeof commitMessage === 'string' && commitMessage.trim()
            ? commitMessage.trim()
            : `chore(editor): ${written.created ? 'tạo' : 'cập nhật'} ${written.path}`,
          typeof authorName === 'string' ? authorName : undefined,
          typeof authorEmail === 'string' ? authorEmail : undefined
        ).catch(() => null);
      }
      res.json({ ...written, gitSync });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể ghi tệp.' });
    }
  });

  app.post('/api/files/mkdir', (req, res) => {
    try {
      const { path: relPath } = req.body ?? {};
      if (typeof relPath !== 'string') {
        res.status(400).json({ error: 'Thiếu tên thư mục.' });
        return;
      }
      res.json(createWorkspaceFolder(relPath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể tạo thư mục.' });
    }
  });

  app.delete('/api/files', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const autoGitSync = req.query.autoGitSync === 'true';
      const deleted = deleteWorkspaceFile(relPath);
      if (autoGitSync) {
        await gitCommitAll(`chore(editor): xóa ${deleted.path}`).catch(() => {});
      }
      res.json(deleted);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể xóa tệp.' });
    }
  });

  app.post('/api/files/import', async (req, res) => {
    try {
      const { files, autoGitSync } = req.body ?? {};
      if (!Array.isArray(files) || files.length === 0) {
        res.status(400).json({ error: 'Không có tệp nào để nhập.' });
        return;
      }
      if (files.length > 150) {
        res.status(400).json({ error: 'Vui lòng chọn tối đa 150 tệp mỗi lần.' });
        return;
      }
      const imported: string[] = [];
      for (const item of files) {
        if (!item || typeof item.path !== 'string' || typeof item.content !== 'string') continue;
        const written = writeWorkspaceFile(item.path, item.content);
        imported.push(written.path);
      }
      let gitSync = null;
      if (autoGitSync && imported.length > 0) {
        gitSync = await gitCommitAll(`chore(import): nhập ${imported.length} tệp từ thiết bị`).catch(() => null);
      }
      res.json({ count: imported.length, files: imported, gitSync });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể nhập thư mục.' });
    }
  });

  app.get('/api/files/search', (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const dir = typeof req.query.path === 'string' ? req.query.path : '';
      res.json({ hits: searchWorkspaceCode(q, dir) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Lỗi tìm kiếm mã.' });
    }
  });

  // --- CODE RUNNERS ---
  app.post('/api/run', async (req, res) => {
    try {
      const { language, code, filePath, title } = req.body ?? {};
      if (language === 'python') {
        res.json(await runPython({ code, filePath }));
        return;
      }
      if (language === 'node') {
        res.json(await runNode({ code, filePath }));
        return;
      }
      if (language === 'react') {
        let reactCode = typeof code === 'string' ? code : '';
        if (!reactCode && typeof filePath === 'string') {
          reactCode = readWorkspaceFile(filePath).content;
        }
        res.json(await buildReactPreview({ code: reactCode, title: typeof title === 'string' ? title : filePath }));
        return;
      }
      res.status(400).json({ error: 'Ngôn ngữ không được hỗ trợ (python, node, react).' });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Lỗi khi thực thi mã.' });
    }
  });

  // --- GIT SYNC ---
  app.get('/api/git/status', async (_req, res) => {
    try {
      res.json(await getGitStatus());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lỗi kiểm tra Git.' });
    }
  });

  app.get('/api/git/diff', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : undefined;
      res.json({ diff: await getGitDiff(relPath) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lỗi đọc Git diff.' });
    }
  });

  app.post('/api/git/commit', async (req, res) => {
    try {
      const { message, authorName, authorEmail } = req.body ?? {};
      res.json(await gitCommitAll(typeof message === 'string' ? message : 'chore: đồng bộ thủ công', authorName, authorEmail));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Lỗi Git commit.' });
    }
  });

  app.post('/api/git/revert', async (req, res) => {
    try {
      const { path: relPath } = req.body ?? {};
      if (typeof relPath !== 'string') {
        res.status(400).json({ error: 'Thiếu đường dẫn tệp cần khôi phục.' });
        return;
      }
      res.json(await gitRevertFile(relPath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Lỗi khôi phục tệp.' });
    }
  });

  app.post('/api/git/remote', async (req, res) => {
    try {
      const { remoteUrl } = req.body ?? {};
      if (typeof remoteUrl !== 'string') {
        res.status(400).json({ error: 'URL remote không hợp lệ.' });
        return;
      }
      res.json(await gitSetRemote(remoteUrl));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Lỗi cấu hình remote Git.' });
    }
  });

  app.post('/api/git/sync', async (req, res) => {
    try {
      const action = req.body?.action === 'pull' ? 'pull' : 'push';
      res.json(await gitSyncRemote(action));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Lỗi đồng bộ Git remote.' });
    }
  });

  // --- SUB-AGENT TEMPLATES ---
  app.get('/api/subagents', (_req, res) => {
    try {
      res.json({ templates: listSubAgentTemplates() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Không thể đọc danh sách Agent con.' });
    }
  });

  app.post('/api/subagents', (req, res) => {
    try {
      const { id, name, role, description, systemPrompt, allowedTools, model } = req.body ?? {};
      if (typeof name !== 'string' || !name.trim() || typeof systemPrompt !== 'string' || !systemPrompt.trim()) {
        res.status(400).json({ error: 'Cần nhập tên và System Prompt cho Agent con.' });
        return;
      }
      const saved = saveSubAgentTemplate({
        id: typeof id === 'string' ? id : undefined,
        name,
        role: typeof role === 'string' ? role : 'Trợ lý chuyên môn',
        description: typeof description === 'string' ? description : '',
        systemPrompt,
        allowedTools: Array.isArray(allowedTools) ? allowedTools.map(String) : ['read_file', 'list_files'],
        model: model === 'gemini-helium' ? 'gemini-helium' : 'gemini-3.5-flash-lite',
        createdBy: 'user',
      });
      res.json({ template: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể lưu Agent con.' });
    }
  });

  app.delete('/api/subagents/:id', (req, res) => {
    try {
      const ok = deleteSubAgentTemplate(req.params.id);
      if (!ok) {
        res.status(404).json({ error: 'Không tìm thấy mẫu Agent con.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể xóa Agent con.' });
    }
  });

  // --- INTERACTIVE PERMISSION APPROVAL ---
  app.post('/api/agent/approve', (req, res) => {
    const { approvalId, decision } = req.body ?? {};
    if (
      typeof approvalId !== 'string' ||
      (decision !== 'allow' && decision !== 'allow_session' && decision !== 'deny')
    ) {
      res.status(400).json({ error: 'Yêu cầu xác nhận quyền không hợp lệ.' });
      return;
    }
    const ok = resolveApproval(approvalId, decision);
    res.json({ ok });
  });

  // --- GEMINI AGENT SSE STREAM ---
  app.post('/api/agent/run', async (req, res) => {
    const body = req.body as Partial<AgentRunInput>;
    if (!body || typeof body.prompt !== 'string' || !body.prompt.trim()) {
      res.status(400).json({ error: 'Thiếu nội dung yêu cầu.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    req.on('close', () => {
      controller.abort();
    });

    const emit = (event: string, payload: Record<string, unknown>) => {
      if (res.writableEnded || controller.signal.aborted) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      await runAgentTurn(
        {
          prompt: body.prompt,
          history: Array.isArray(body.history) ? body.history : [],
          systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : '',
          model: body.model === 'gemini-helium' ? 'gemini-helium' : 'gemini-3.5-flash-lite',
          thinkingLevel:
            body.thinkingLevel === 'low' || body.thinkingLevel === 'medium' || body.thinkingLevel === 'high'
              ? body.thinkingLevel
              : 'minimal',
          permissions: {
            readFiles: body.permissions?.readFiles ?? 'auto',
            writeFiles: body.permissions?.writeFiles ?? 'auto',
            deleteFiles: body.permissions?.deleteFiles ?? 'ask',
            executeCode: body.permissions?.executeCode ?? 'auto',
            webSearch: body.permissions?.webSearch !== false,
            fetchUrl: body.permissions?.fetchUrl !== false,
            gitOperations: body.permissions?.gitOperations !== false,
            spawnSubagents: body.permissions?.spawnSubagents !== false,
            autoGitSync: body.permissions?.autoGitSync !== false,
            allowedPaths: Array.isArray(body.permissions?.allowedPaths) ? body.permissions.allowedPaths : ['.'],
          },
          gitAuthorName: typeof body.gitAuthorName === 'string' ? body.gitAuthorName : undefined,
          gitAuthorEmail: typeof body.gitAuthorEmail === 'string' ? body.gitAuthorEmail : undefined,
          gitAutoCommitPrefix: typeof body.gitAutoCommitPrefix === 'string' ? body.gitAutoCommitPrefix : undefined,
        },
        emit,
        controller.signal
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      emit('error', { message: msg });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  // --- VITE / STATIC FRONTEND ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get(/.*/, (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Agent Kaiser server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
