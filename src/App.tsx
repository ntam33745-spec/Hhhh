import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PanelLeft,
  SquarePen,
  ChevronDown,
  ChevronLeft,
  X,
  CheckCircle2,
  AlertCircle,
  Check,
} from 'lucide-react';
import type {
  ActiveTab,
  AgentSettings,
  ChatMessage,
  ChatThread,
  CodeRunResult,
  FileEntry,
  GitStatusInfo,
  ModelId,
  ReactPreviewPayload,
  SubAgentTemplate,
} from './types';
import {
  loadSettings,
  saveSettings,
  loadThreads,
  saveThreads,
  createNewThread,
  exportThreadsAsJson,
} from './lib/storage';
import {
  pickLocalDirectory,
  readAllFromDirectoryHandle,
  readFilesFromFileList,
  supportsDirectoryPicker,
  writeFileToDirectoryHandle,
} from './lib/deviceFs';
import { HistoryDrawer } from './components/HistoryDrawer';
import { ChatPane } from './components/ChatPane';
import { FilesAndGitPane } from './components/FilesAndGitPane';
import { SubAgentsPane } from './components/SubAgentsPane';
import { SettingsPane } from './components/SettingsPane';
import { ReactPreviewModal } from './components/ReactPreviewModal';

interface ToastState {
  kind: 'info' | 'error';
  message: string;
}

export default function App() {
  const [settings, setSettings] = useState<AgentSettings>(() => loadSettings());
  const [threads, setThreads] = useState<ChatThread[]>(() => {
    const saved = loadThreads();
    return saved.length > 0 ? saved : [createNewThread()];
  });
  const [activeThreadId, setActiveThreadId] = useState<string>(() => {
    return loadThreads()[0]?.id ?? '';
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);

  const [files, setFiles] = useState<FileEntry[]>([]);
  const [rootName, setRootName] = useState('workspace');
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [gitStatus, setGitStatus] = useState<GitStatusInfo | null>(null);
  const [subAgents, setSubAgents] = useState<SubAgentTemplate[]>([]);

  const [localDirHandle, setLocalDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [activePreview, setActivePreview] = useState<ReactPreviewPayload | null>(null);
  const [snippetOutput, setSnippetOutput] = useState<CodeRunResult | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];

  const notify = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToast({ kind, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3400);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveThreads(threads);
  }, [threads]);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [modelMenuOpen]);

  const refreshWorkspace = useCallback(async () => {
    try {
      const [filesRes, gitRes, subRes] = await Promise.all([
        fetch('/api/files'),
        fetch('/api/git/status'),
        fetch('/api/subagents'),
      ]);
      if (filesRes.ok) {
        const fd = await filesRes.json();
        setFiles(fd.entries ?? []);
        setRootName(fd.rootName ?? 'workspace');
      }
      if (gitRes.ok) {
        setGitStatus(await gitRes.json());
      }
      if (subRes.ok) {
        const sd = await subRes.json();
        setSubAgents(sd.templates ?? []);
      }
    } catch {
      // Ignore transient network hiccups
    }
  }, []);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  useEffect(() => {
    if (threads.length > 0 && !threads.some((t) => t.id === activeThreadId)) {
      setActiveThreadId(threads[0].id);
    }
  }, [threads, activeThreadId]);

  const mutateAssistantMessage = useCallback(
    (threadId: string, msgId: string, updater: (msg: ChatMessage) => ChatMessage) => {
      setThreads((prev) =>
        prev.map((thr) => {
          if (thr.id !== threadId) return thr;
          return {
            ...thr,
            updatedAt: Date.now(),
            messages: thr.messages.map((m) => (m.id === msgId ? updater(m) : m)),
          };
        })
      );
    },
    []
  );

  const handleNewThread = () => {
    const fresh = createNewThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setActiveTab('chat');
  };

  const handleDeleteThread = (id: string) => {
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (next.length === 0) {
        const fresh = createNewThread();
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === id) {
        setActiveThreadId(next[0].id);
      }
      return next;
    });
  };

  const handleRenameThread = (id: string, title: string) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === id ? { ...t, title, updatedAt: Date.now() } : t))
    );
  };

  const handleClearHistory = () => {
    const fresh = createNewThread();
    setThreads([fresh]);
    setActiveThreadId(fresh.id);
    notify('Đã xóa toàn bộ lịch sử trò chuyện.');
  };

  const handlePickLocalFolder = async () => {
    if (!supportsDirectoryPicker()) {
      setActiveTab('files');
      notify('Trình duyệt hiện tại không hỗ trợ gắn trực tiếp — dùng nút "Nhập tệp".');
      return;
    }
    try {
      const handle = await pickLocalDirectory();
      const loaded = await readAllFromDirectoryHandle(handle);
      setLocalDirHandle(handle);
      if (loaded.length > 0) {
        const res = await fetch('/api/files/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: loaded,
            autoGitSync: settings.permissions.autoGitSync,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể đồng bộ thư mục.');
        notify(`Đã gắn "${handle.name}" và đồng bộ ${data.count} tệp.`);
        refreshWorkspace();
      } else {
        notify(`Đã gắn thư mục "${handle.name}".`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/aborted|cancelled|cancel/i.test(msg)) return;
      notify(msg || 'Không thể gắn thư mục trực tiếp. Hãy dùng nút "Nhập tệp".', 'error');
    }
  };

  const handleImportFolderFiles = async (fileList: FileList) => {
    try {
      const loaded = await readFilesFromFileList(fileList);
      if (loaded.length === 0) {
        notify('Không tìm thấy tệp văn bản/mã nguồn hợp lệ trong thư mục.', 'error');
        return;
      }
      const res = await fetch('/api/files/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: loaded,
          autoGitSync: settings.permissions.autoGitSync,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể nhập thư mục.');
      notify(`Đã nhập trực tiếp ${data.count} tệp vào workspace.`);
      refreshWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi nhập thư mục.', 'error');
    }
  };

  const mirrorToLocalDevice = useCallback(
    async (relPath: string, content: string) => {
      if (!localDirHandle) return;
      try {
        await writeFileToDirectoryHandle(localDirHandle, relPath, content);
      } catch {
        // Keep server workspace copy if handle permission is revoked
      }
    },
    [localDirHandle]
  );

  const handleSendMessage = async (prompt: string) => {
    if (!activeThread || isRunning) return;
    const threadId = activeThread.id;
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: Date.now(),
    };
    const assistantMsgId = `a_${Date.now() + 1}`;
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      steps: [],
      subagents: [],
      sources: [],
      previews: [],
      gitSyncs: [],
      approvals: [],
      isStreaming: true,
    };

    const historyForApi = activeThread.messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    const nextTitle =
      activeThread.messages.length === 0
        ? prompt.slice(0, 40) + (prompt.length > 40 ? '…' : '')
        : activeThread.title;

    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? { ...t, title: nextTitle, updatedAt: Date.now(), messages: [...t.messages, userMsg, assistantMsg] }
          : t
      )
    );

    const controller = new AbortController();
    abortRef.current = controller;
    setIsRunning(true);

    try {
      const res = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt,
          history: historyForApi,
          systemPrompt: settings.systemPrompt,
          model: settings.model,
          thinkingLevel: settings.thinkingLevel,
          permissions: settings.permissions,
          gitAuthorName: settings.gitAuthorName,
          gitAuthorEmail: settings.gitAuthorEmail,
          gitAutoCommitPrefix: settings.gitAutoCommitPrefix,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({ error: 'Không thể kết nối máy chủ.' }));
        throw new Error(errData.error || `Lỗi HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const handleEvent = (eventType: string, payload: Record<string, unknown>) => {
        if (eventType === 'thought') {
          const text = String(payload.text ?? '');
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            thoughtSummary: m.thoughtSummary ? `${m.thoughtSummary}\n${text}` : text,
          }));
        } else if (eventType === 'tool_start') {
          const parentSub = typeof payload.parentSubagentId === 'string' ? payload.parentSubagentId : undefined;
          const step = {
            id: String(payload.id),
            name: String(payload.name),
            args: (payload.args as Record<string, unknown>) ?? {},
            status: 'running' as const,
            summary: String(payload.summary ?? payload.name),
            parentSubagentId: parentSub,
          };
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            steps: [...(m.steps ?? []), step],
            subagents: parentSub
              ? (m.subagents ?? []).map((sub) =>
                  sub.id === parentSub ? { ...sub, steps: [...sub.steps, step] } : sub
                )
              : m.subagents,
          }));
        } else if (eventType === 'tool_update') {
          const id = String(payload.id);
          const status = payload.status as 'awaiting_approval' | 'running';
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            steps: (m.steps ?? []).map((s) => (s.id === id ? { ...s, status } : s)),
            subagents: (m.subagents ?? []).map((sub) => ({
              ...sub,
              steps: sub.steps.map((s) => (s.id === id ? { ...s, status } : s)),
            })),
          }));
        } else if (eventType === 'tool_end') {
          const id = String(payload.id);
          const status = (payload.status as 'completed' | 'denied' | 'error') ?? 'completed';
          const durationMs = typeof payload.durationMs === 'number' ? payload.durationMs : undefined;
          const result = payload.result;
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            steps: (m.steps ?? []).map((s) => (s.id === id ? { ...s, status, durationMs, result } : s)),
            subagents: (m.subagents ?? []).map((sub) => ({
              ...sub,
              steps: sub.steps.map((s) => (s.id === id ? { ...s, status, durationMs, result } : s)),
            })),
          }));
        } else if (eventType === 'permission_request') {
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            approvals: [
              ...(m.approvals ?? []),
              {
                approvalId: String(payload.approvalId),
                toolName: String(payload.toolName),
                title: String(payload.title),
                description: String(payload.description),
                targetPath: typeof payload.targetPath === 'string' ? payload.targetPath : undefined,
                diff: typeof payload.diff === 'string' ? payload.diff : undefined,
                codePreview: typeof payload.codePreview === 'string' ? payload.codePreview : undefined,
                language: typeof payload.language === 'string' ? payload.language : undefined,
              },
            ],
          }));
        } else if (eventType === 'subagent_start') {
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            subagents: [
              ...(m.subagents ?? []),
              {
                id: String(payload.id),
                name: String(payload.name),
                role: String(payload.role),
                task: String(payload.task),
                status: 'running',
                steps: [],
                startedAt: Number(payload.startedAt ?? Date.now()),
              },
            ],
          }));
        } else if (eventType === 'subagent_end') {
          const subId = String(payload.id);
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            subagents: (m.subagents ?? []).map((s) =>
              s.id === subId
                ? {
                    ...s,
                    status: payload.status === 'error' ? 'error' : 'completed',
                    output: typeof payload.output === 'string' ? payload.output : undefined,
                    error: typeof payload.error === 'string' ? payload.error : undefined,
                    finishedAt: Number(payload.finishedAt ?? Date.now()),
                  }
                : s
            ),
          }));
        } else if (eventType === 'subagent_template_created') {
          refreshWorkspace();
          notify('Đã lưu mẫu Agent con mới.');
        } else if (eventType === 'react_preview') {
          const preview = payload as unknown as ReactPreviewPayload;
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            previews: [...(m.previews ?? []), preview],
          }));
        } else if (eventType === 'sources') {
          const incoming = Array.isArray(payload.sources)
            ? (payload.sources as Array<{ url: string; title?: string }>)
            : [];
          mutateAssistantMessage(threadId, assistantMsgId, (m) => {
            const seen = new Set((m.sources ?? []).map((x) => x.url));
            const merged = [...(m.sources ?? [])];
            for (const s of incoming) {
              if (s.url && !seen.has(s.url)) {
                seen.add(s.url);
                merged.push(s);
              }
            }
            return { ...m, sources: merged };
          });
        } else if (eventType === 'file_changed') {
          if (payload.action === 'write' && typeof payload.path === 'string' && typeof payload.content === 'string') {
            mirrorToLocalDevice(payload.path, payload.content);
          }
          refreshWorkspace();
        } else if (eventType === 'git_sync') {
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            gitSyncs: [
              ...(m.gitSyncs ?? []),
              {
                committed: Boolean(payload.committed),
                hash: typeof payload.hash === 'string' ? payload.hash : undefined,
                message: String(payload.message ?? 'Git commit'),
                timestamp: Number(payload.timestamp ?? Date.now()),
              },
            ],
          }));
          refreshWorkspace();
        } else if (eventType === 'text') {
          const text = String(payload.text ?? '');
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            content: m.content ? `${m.content}\n\n${text}` : text,
          }));
        } else if (eventType === 'error') {
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            role: 'error',
            content: String(payload.message ?? 'Đã xảy ra lỗi khi gọi Gemini.'),
            isStreaming: false,
          }));
        } else if (eventType === 'done') {
          mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
            ...m,
            isStreaming: false,
          }));
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
          let eventType = 'message';
          const dataLines: string[] = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) eventType = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length === 0) continue;
          try {
            const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
            handleEvent(eventType, parsed);
          } catch {
            // Skip malformed frame
          }
        }
      }

      mutateAssistantMessage(threadId, assistantMsgId, (m) => ({ ...m, isStreaming: false }));
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
          ...m,
          content: m.content || 'Đã dừng.',
          isStreaming: false,
        }));
      } else {
        mutateAssistantMessage(threadId, assistantMsgId, (m) => ({
          ...m,
          role: 'error',
          content: err instanceof Error ? err.message : 'Lỗi kết nối.',
          isStreaming: false,
        }));
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
      refreshWorkspace();
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleApprove = async (approvalId: string, decision: 'allow' | 'allow_session' | 'deny') => {
    setThreads((prev) =>
      prev.map((thr) => ({
        ...thr,
        messages: thr.messages.map((m) => ({
          ...m,
          approvals: m.approvals?.map((a) =>
            a.approvalId === approvalId ? { ...a, resolved: decision } : a
          ),
        })),
      }))
    );
    await fetch('/api/agent/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalId, decision }),
    });
  };

  const handleRunSnippet = async (language: 'python' | 'node' | 'react', code: string) => {
    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, code, title: 'Xem trước React' }),
      });
      const data = (await res.json()) as CodeRunResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Lỗi thực thi mã.');
      if (language === 'react' && data.previewHtml) {
        setActivePreview({
          id: `prv_${Date.now()}`,
          title: 'Xem trước React',
          code,
          html: data.previewHtml,
          createdAt: Date.now(),
        });
      } else {
        setSnippetOutput(data);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể thực thi mã.', 'error');
    }
  };

  const handleSaveSnippet = async (suggestedName: string, code: string) => {
    try {
      const res = await fetch('/api/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: suggestedName,
          content: code,
          autoGitSync: settings.permissions.autoGitSync && settings.permissions.gitOperations,
          authorName: settings.gitAuthorName,
          authorEmail: settings.gitAuthorEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu tệp.');
      mirrorToLocalDevice(data.path, code);
      notify(`Đã lưu ${data.path}`);
      refreshWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi lưu tệp.', 'error');
    }
  };

  const handleOpenFileFromChat = (path: string) => {
    setActiveFilePath(path);
    setActiveTab('files');
  };

  const handleRunSubAgentTemplate = (template: SubAgentTemplate, task: string) => {
    setActiveTab('chat');
    const composed = `Hãy gọi công cụ spawn_subagent với tên "${template.name}", vai trò "${template.role}", công cụ [${template.allowedTools.join(', ')}], systemPrompt "${template.systemPrompt.replace(/"/g, "'")}" để thực hiện nhiệm vụ sau:\n\n${task}`;
    handleSendMessage(composed);
  };

  const handleModelChange = (model: ModelId) => {
    setSettings((prev) => ({ ...prev, model }));
    setModelMenuOpen(false);
  };

  const activeModelLabel = settings.model === 'gemini-helium' ? 'Gemini Helium' : 'Gemini 3.5 Flash Lite';

  const tabTitle =
    activeTab === 'files'
      ? 'Tệp & Git'
      : activeTab === 'subagents'
      ? 'Agent con'
      : activeTab === 'settings'
      ? 'Cài đặt & Prompt'
      : activeModelLabel;

  return (
    <div className="h-[100dvh] w-full flex overflow-hidden bg-white dark:bg-[#212121] text-[#0D0D0D] dark:text-[#ECECEC]">
      <HistoryDrawer
        threads={threads}
        activeThreadId={activeThreadId}
        activeTab={activeTab}
        desktopOpen={desktopSidebarOpen}
        mobileOpen={mobileSidebarOpen}
        localFolderName={localDirHandle?.name ?? null}
        onSelectThread={(id) => {
          setActiveThreadId(id);
          setActiveTab('chat');
        }}
        onSelectTab={setActiveTab}
        onNewThread={handleNewThread}
        onDeleteThread={handleDeleteThread}
        onRenameThread={handleRenameThread}
        onCloseDesktop={() => setDesktopSidebarOpen(false)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full">
        {/* Clean single-row ChatGPT-style top bar */}
        <header className="h-[52px] shrink-0 flex items-center justify-between px-2.5 sm:px-3.5 bg-white dark:bg-[#212121]">
          <div className="flex items-center gap-1 min-w-0">
            {/* Sidebar toggle */}
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) {
                  setMobileSidebarOpen(true);
                } else {
                  setDesktopSidebarOpen((v) => !v);
                }
              }}
              aria-label="Mở thanh bên"
              className={`h-10 w-10 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#5D5D5D] dark:text-[#B4B4B4] shrink-0 transition-colors ${
                desktopSidebarOpen ? 'lg:hidden' : ''
              }`}
            >
              <PanelLeft className="w-5 h-5" />
            </button>

            {activeTab === 'chat' ? (
              <div className="relative" ref={modelMenuRef}>
                <button
                  type="button"
                  onClick={() => setModelMenuOpen((v) => !v)}
                  className="h-10 px-2.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/[0.07] flex items-center gap-1.5 text-[15px] font-semibold tracking-tight text-[#0D0D0D] dark:text-[#ECECEC] whitespace-nowrap transition-colors"
                >
                  <span>{activeModelLabel}</span>
                  <ChevronDown className="w-4 h-4 opacity-55" />
                </button>

                {modelMenuOpen && (
                  <div className="absolute left-0 top-11 z-30 w-64 rounded-2xl bg-white dark:bg-[#2A2A2A] border border-black/10 dark:border-white/10 shadow-xl p-1.5">
                    {([
                      { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', desc: 'Nhanh, mặc định' },
                      { id: 'gemini-helium', name: 'Gemini Helium', desc: 'Suy luận sâu hơn' },
                    ] as Array<{ id: ModelId; name: string; desc: string }>).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleModelChange(m.id)}
                        className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.07]"
                      >
                        <div>
                          <div className="text-sm font-medium text-[#0D0D0D] dark:text-[#ECECEC]">{m.name}</div>
                          <div className="text-xs text-[#7A7A7A] dark:text-[#9B9B9B]">{m.desc}</div>
                        </div>
                        {settings.model === m.id && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('chat')}
                  className="h-9 px-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-1 text-sm text-[#5D5D5D] dark:text-[#B4B4B4] whitespace-nowrap"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Chat</span>
                </button>
                <span className="text-sm font-semibold truncate">{tabTitle}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleNewThread}
            aria-label="Đoạn chat mới"
            className="h-10 w-10 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#5D5D5D] dark:text-[#B4B4B4] shrink-0 transition-colors"
          >
            <SquarePen className="w-[18px] h-[18px]" />
          </button>
        </header>

        {/* Main centered view */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeTab === 'chat' && (
            <ChatPane
              messages={activeThread?.messages ?? []}
              isRunning={isRunning}
              onSend={handleSendMessage}
              onStop={handleStop}
              onApprove={handleApprove}
              onRunSnippet={handleRunSnippet}
              onSaveSnippet={handleSaveSnippet}
              onOpenPreview={setActivePreview}
              onOpenFile={handleOpenFileFromChat}
              onOpenTab={setActiveTab}
              onImportFolderFiles={handleImportFolderFiles}
            />
          )}
          {activeTab === 'files' && (
            <div className="h-full max-w-4xl mx-auto">
              <FilesAndGitPane
                files={files}
                rootName={rootName}
                activeFilePath={activeFilePath}
                gitStatus={gitStatus}
                settings={settings}
                localFolderName={localDirHandle?.name ?? null}
                onRefresh={refreshWorkspace}
                onSelectFile={setActiveFilePath}
                onPickLocalFolder={handlePickLocalFolder}
                onImportFolderFiles={handleImportFolderFiles}
                onFileSaved={mirrorToLocalDevice}
                onOpenPreview={setActivePreview}
              />
            </div>
          )}
          {activeTab === 'subagents' && (
            <SubAgentsPane
              templates={subAgents}
              onRefresh={refreshWorkspace}
              onRunTemplate={handleRunSubAgentTemplate}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsPane
              settings={settings}
              files={files}
              onChange={setSettings}
              onClearHistory={handleClearHistory}
              onExportHistory={() => exportThreadsAsJson(threads)}
            />
          )}
        </main>
      </div>

      {/* Snippet Output Modal */}
      {snippetOutput && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
          onClick={() => setSnippetOutput(null)}
        >
          <div
            className="w-full sm:max-w-xl bg-[#171717] text-[#ECECEC] rounded-t-2xl sm:rounded-2xl border border-white/10 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="text-xs text-[#B4B4B4] tabular-nums">
                {snippetOutput.language === 'python' ? 'Python 3' : 'Node.js'} · mã thoát{' '}
                {snippetOutput.exitCode ?? '—'} · {snippetOutput.durationMs}ms
              </div>
              <button
                type="button"
                onClick={() => setSnippetOutput(null)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg text-[#9B9B9B] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[55vh] overflow-auto p-4 space-y-2">
              {snippetOutput.stdout && (
                <pre className="text-xs font-mono text-emerald-300 whitespace-pre-wrap m-0">
                  {snippetOutput.stdout}
                </pre>
              )}
              {snippetOutput.stderr && (
                <pre className="text-xs font-mono text-rose-300 whitespace-pre-wrap m-0">
                  {snippetOutput.stderr}
                </pre>
              )}
              {!snippetOutput.stdout && !snippetOutput.stderr && (
                <p className="text-xs text-[#8E8E8E] font-mono m-0">(Không có đầu ra)</p>
              )}
            </div>
          </div>
        </div>
      )}

      <ReactPreviewModal preview={activePreview} onClose={() => setActivePreview(null)} />

      {toast && (
        <div
          role="status"
          className={`fixed top-14 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] px-4 py-2 rounded-full border shadow-lg text-xs font-medium flex items-center gap-2 ${
            toast.kind === 'error'
              ? 'bg-rose-950 border-rose-700 text-rose-100'
              : 'bg-[#171717] border-white/15 text-[#ECECEC]'
          }`}
        >
          {toast.kind === 'error' ? (
            <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-white shrink-0" />
          )}
          <span className="truncate">{toast.message}</span>
        </div>
      )}
    </div>
  );
}
