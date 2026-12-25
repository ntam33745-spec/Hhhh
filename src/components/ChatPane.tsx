import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  Square,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Play,
  Save,
  ExternalLink,
  GitCommitHorizontal,
  Bot,
  Plus,
  FolderGit2,
  SlidersHorizontal,
  Loader2,
  Maximize2,
  ShieldAlert,
} from 'lucide-react';
import type {
  ActiveTab,
  ChatMessage,
  PendingApproval,
  ReactPreviewPayload,
  SubAgentRun,
  ToolExecutionStep,
} from '../types';
import { QUICK_PROMPTS } from '../lib/defaults';

interface Props {
  messages: ChatMessage[];
  isRunning: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  onApprove: (approvalId: string, decision: 'allow' | 'allow_session' | 'deny') => void;
  onRunSnippet: (language: 'python' | 'node' | 'react', code: string) => void;
  onSaveSnippet: (suggestedName: string, code: string) => void;
  onOpenPreview: (preview: ReactPreviewPayload) => void;
  onOpenFile: (path: string) => void;
  onOpenTab: (tab: ActiveTab) => void;
  onImportFolderFiles: (fileList: FileList) => void;
}

function getSafeHref(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

function statusLabel(status: ToolExecutionStep['status']): string {
  switch (status) {
    case 'running': return 'Đang chạy';
    case 'awaiting_approval': return 'Chờ phép';
    case 'completed': return 'Xong';
    case 'denied': return 'Từ chối';
    case 'error': return 'Lỗi';
  }
}

function ToolStepInline({
  step,
  onOpenFile,
}: {
  step: ToolExecutionStep;
  onOpenFile: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const filePathArg = typeof step.args.path === 'string' ? step.args.path : undefined;

  return (
    <div className="text-xs text-[#676767] dark:text-[#9B9B9B]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex items-center gap-1.5 py-1 hover:text-[#0D0D0D] dark:hover:text-[#ECECEC] transition-colors text-left"
      >
        {step.status === 'running' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        ) : expanded ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="truncate">{step.summary || step.name}</span>
        <span aria-hidden="true">·</span>
        <span className={`tabular-nums shrink-0 ${step.status === 'error' ? 'text-rose-500' : ''}`}>
          {statusLabel(step.status)}
          {typeof step.durationMs === 'number' ? ` ${step.durationMs}ms` : ''}
        </span>
      </button>

      {expanded && (
        <div className="pl-5 pb-2 pt-1 space-y-1.5">
          {filePathArg && (step.name === 'write_file' || step.name === 'edit_file' || step.name === 'read_file') && (
            <button
              type="button"
              onClick={() => onOpenFile(filePathArg)}
              className="text-xs underline text-[#0D0D0D] dark:text-[#ECECEC]"
            >
              Mở {filePathArg}
            </button>
          )}
          {step.result !== undefined && (
            <pre className="max-h-48 overflow-auto rounded-xl bg-[#171717] text-[#ECECEC] p-3 text-[11px] font-mono leading-relaxed whitespace-pre-wrap break-words">
              {typeof step.result === 'string'
                ? step.result
                : JSON.stringify(step.result, null, 2).slice(0, 3500)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function SubAgentInline({
  run,
  onOpenFile,
}: {
  run: SubAgentRun;
  onOpenFile: (path: string) => void;
}) {
  const [open, setOpen] = useState(run.status === 'running');
  return (
    <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#2A2A2A]/70 px-3.5 py-2.5 text-xs space-y-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          {run.status === 'running' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#0D0D0D] dark:text-white" />
          ) : (
            <Bot className="w-3.5 h-3.5 shrink-0 opacity-70" />
          )}
          <span className="font-medium text-[#0D0D0D] dark:text-[#ECECEC] truncate">
            Agent con: {run.name}
          </span>
          <span className="text-[#7A7A7A] dark:text-[#9B9B9B] truncate">
            · {run.status === 'running' ? 'Đang làm' : run.status === 'completed' ? 'Xong' : 'Lỗi'}
          </span>
        </div>
        {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-60" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />}
      </button>

      {open && (
        <div className="space-y-1.5 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
          {run.steps.map((s) => (
            <ToolStepInline key={s.id} step={s} onOpenFile={onOpenFile} />
          ))}
          {run.output && (
            <p className="text-[#2F2F2F] dark:text-[#D4D4D4] whitespace-pre-wrap leading-relaxed pt-1">
              {run.output}
            </p>
          )}
          {run.error && <p className="text-rose-500">{run.error}</p>}
        </div>
      )}
    </div>
  );
}

function ApprovalInline({
  approval,
  onApprove,
}: {
  approval: PendingApproval;
  onApprove: (approvalId: string, decision: 'allow' | 'allow_session' | 'deny') => void;
}) {
  return (
    <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-[#F9F9F9] dark:bg-[#2A2A2A] p-3.5 space-y-2.5 text-xs">
      <div className="flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-amber-500" />
        <div className="min-w-0">
          <div className="font-medium text-[#0D0D0D] dark:text-white">{approval.title}</div>
          <div className="text-[#676767] dark:text-[#B4B4B4] mt-0.5">{approval.description}</div>
        </div>
      </div>

      {(approval.diff || approval.codePreview) && (
        <pre className="max-h-40 overflow-auto rounded-xl bg-[#171717] text-[#ECECEC] p-2.5 text-[11px] font-mono whitespace-pre-wrap break-words">
          {approval.diff || approval.codePreview}
        </pre>
      )}

      {approval.resolved ? (
        <div className="text-[#7A7A7A] dark:text-[#9B9B9B]">
          {approval.resolved === 'deny'
            ? 'Đã từ chối.'
            : approval.resolved === 'allow_session'
            ? 'Đã cho phép phiên này.'
            : 'Đã cho phép.'}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onApprove(approval.approvalId, 'allow')}
            className="min-h-[38px] px-4 rounded-full bg-[#0D0D0D] text-white dark:bg-white dark:text-[#0D0D0D] font-medium whitespace-nowrap"
          >
            Cho phép
          </button>
          <button
            type="button"
            onClick={() => onApprove(approval.approvalId, 'allow_session')}
            className="min-h-[38px] px-4 rounded-full border border-black/15 dark:border-white/15 font-medium whitespace-nowrap"
          >
            Cả phiên
          </button>
          <button
            type="button"
            onClick={() => onApprove(approval.approvalId, 'deny')}
            className="min-h-[38px] px-4 rounded-full text-rose-500 font-medium whitespace-nowrap hover:bg-rose-500/10"
          >
            Từ chối
          </button>
        </div>
      )}
    </div>
  );
}

function CodeBlock({
  className,
  children,
  onRunSnippet,
  onSaveSnippet,
}: {
  className?: string;
  children: React.ReactNode;
  onRunSnippet: (language: 'python' | 'node' | 'react', code: string) => void;
  onSaveSnippet: (suggestedName: string, code: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([\w+-]+)/.exec(className || '');
  const lang = (langMatch?.[1] || '').toLowerCase();
  const raw = String(children).replace(/\n$/, '');

  const isInline = !langMatch && !raw.includes('\n');
  if (isInline) {
    return (
      <code className="px-1.5 py-0.5 rounded bg-black/[0.06] dark:bg-white/[0.1] font-mono text-[0.87em]">
        {children}
      </code>
    );
  }

  const runnableLang: 'python' | 'node' | 'react' | null =
    lang === 'python' || lang === 'py'
      ? 'python'
      : lang === 'js' || lang === 'javascript' || lang === 'mjs' || lang === 'node'
      ? 'node'
      : lang === 'tsx' || lang === 'jsx' || lang === 'react'
      ? 'react'
      : null;

  const ext =
    runnableLang === 'python'
      ? 'py'
      : runnableLang === 'react'
      ? 'tsx'
      : runnableLang === 'node'
      ? 'js'
      : lang || 'txt';

  return (
    <div className="my-3.5 rounded-2xl overflow-hidden bg-[#171717] text-[#ECECEC] border border-black/10 dark:border-white/[0.08]">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-[#232323] text-[11px] text-[#B4B4B4]">
        <span className="font-mono">{lang || 'code'}</span>
        <div className="flex items-center gap-2">
          {runnableLang && (
            <button
              type="button"
              onClick={() => onRunSnippet(runnableLang, raw)}
              className="hover:text-white flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <Play className="w-3 h-3" />
              <span>{runnableLang === 'react' ? 'Xem' : 'Chạy'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSaveSnippet(`snippet_${Date.now().toString().slice(-4)}.${ext}`, raw)}
            className="hover:text-white flex items-center gap-1 whitespace-nowrap transition-colors"
          >
            <Save className="w-3 h-3" />
            <span>Lưu</span>
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(raw).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="hover:text-white flex items-center gap-1 whitespace-nowrap transition-colors"
          >
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Đã chép' : 'Chép'}</span>
          </button>
        </div>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[12.5px] font-mono leading-relaxed m-0">
        <code>{raw}</code>
      </pre>
    </div>
  );
}

export function ChatPane({
  messages,
  isRunning,
  onSend,
  onStop,
  onApprove,
  onRunSnippet,
  onSaveSnippet,
  onOpenPreview,
  onOpenFile,
  onOpenTab,
  onImportFolderFiles,
}: Props) {
  const [input, setInput] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, messages[messages.length - 1]?.content, messages[messages.length - 1]?.steps?.length]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [menuOpen]);

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (!trimmed || isRunning) return;
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    onSend(trimmed);
  };

  const composer = (
    <div className="w-full max-w-[760px] mx-auto px-3 sm:px-5">
      <div className="relative flex flex-col rounded-[26px] bg-[#F4F4F4] dark:bg-[#2F2F2F] px-3 py-2 border border-black/[0.06] dark:border-white/[0.06] shadow-xs">
        <div className="flex items-end gap-1.5">
          {/* Quick '+' Menu */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Mở công cụ nhanh"
              className="h-9 w-9 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#0D0D0D] dark:text-[#ECECEC] transition-colors"
            >
              <Plus className="w-5 h-5" />
            </button>

            {menuOpen && (
              <div className="absolute left-0 bottom-12 z-30 w-56 rounded-2xl bg-white dark:bg-[#262626] border border-black/10 dark:border-white/10 shadow-xl p-1.5 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    folderInputRef.current?.click();
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[#0D0D0D] dark:text-[#ECECEC]"
                >
                  <Plus className="w-4 h-4 opacity-70" />
                  <span>Nhập thư mục tệp</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenTab('files');
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[#0D0D0D] dark:text-[#ECECEC]"
                >
                  <FolderGit2 className="w-4 h-4 opacity-70" />
                  <span>Tệp & Git</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenTab('subagents');
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[#0D0D0D] dark:text-[#ECECEC]"
                >
                  <Bot className="w-4 h-4 opacity-70" />
                  <span>Agent con</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenTab('settings');
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl flex items-center gap-2.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[#0D0D0D] dark:text-[#ECECEC]"
                >
                  <SlidersHorizontal className="w-4 h-4 opacity-70" />
                  <span>Prompt & Quyền</span>
                </button>
              </div>
            )}

            <input
              ref={folderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onImportFolderFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </div>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Hỏi bất cứ điều gì hoặc giao việc lập trình..."
            className="flex-1 bg-transparent text-[15px] text-[#0D0D0D] dark:text-[#ECECEC] placeholder:text-[#7A7A7A] dark:placeholder:text-[#9B9B9B] resize-none focus:outline-none max-h-[160px] py-1.5 leading-snug"
          />

          {isRunning ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Dừng"
              className="h-9 w-9 rounded-full bg-[#0D0D0D] text-white dark:bg-white dark:text-[#0D0D0D] flex items-center justify-center shrink-0 transition-opacity hover:opacity-85"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!input.trim()}
              aria-label="Gửi"
              className="h-9 w-9 rounded-full bg-[#0D0D0D] text-white dark:bg-white dark:text-[#0D0D0D] disabled:opacity-25 flex items-center justify-center shrink-0 transition-opacity hover:opacity-85"
            >
              <ArrowUp className="w-[18px] h-[18px]" strokeWidth={2.4} />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  // Empty state: Classic centered ChatGPT hero + composer
  if (messages.length === 0) {
    return (
      <div className="flex flex-col h-full justify-center items-center px-3 sm:px-5 pb-12">
        <div className="w-full max-w-[760px] space-y-6">
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-center text-[#0D0D0D] dark:text-[#ECECEC]">
            Tôi có thể giúp gì cho bạn?
          </h1>

          {composer}

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {QUICK_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onSend(item.prompt)}
                className="min-h-[38px] px-3.5 rounded-full border border-black/10 dark:border-white/10 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-xs text-[#4A4A4A] dark:text-[#C4C4C4] whitespace-nowrap transition-colors"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-[760px] mx-auto space-y-6">
          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] sm:max-w-[72%] rounded-[22px] bg-[#F4F4F4] dark:bg-[#2F2F2F] text-[#0D0D0D] dark:text-[#ECECEC] px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">
                    {msg.content}
                  </div>
                </div>
              );
            }

            if (msg.role === 'error') {
              return (
                <div key={msg.id} className="text-sm text-rose-500 py-1">
                  {msg.content}
                </div>
              );
            }

            const topSteps = (msg.steps ?? []).filter((s) => !s.parentSubagentId);

            return (
              <div key={msg.id} className="space-y-3">
                {/* Quiet collapsible tool steps */}
                {topSteps.length > 0 && (
                  <div className="space-y-0.5">
                    {topSteps.map((step) => (
                      <ToolStepInline key={step.id} step={step} onOpenFile={onOpenFile} />
                    ))}
                  </div>
                )}

                {msg.approvals && msg.approvals.length > 0 && (
                  <div className="space-y-2">
                    {msg.approvals.map((apr) => (
                      <ApprovalInline key={apr.approvalId} approval={apr} onApprove={onApprove} />
                    ))}
                  </div>
                )}

                {msg.subagents && msg.subagents.length > 0 && (
                  <div className="space-y-2">
                    {msg.subagents.map((sub) => (
                      <SubAgentInline key={sub.id} run={sub} onOpenFile={onOpenFile} />
                    ))}
                  </div>
                )}

                {msg.thoughtSummary && (
                  <details className="text-xs text-[#7A7A7A] dark:text-[#9B9B9B]">
                    <summary className="cursor-pointer select-none">Quá trình suy luận</summary>
                    <p className="mt-1.5 whitespace-pre-wrap leading-relaxed pl-3 border-l border-black/10 dark:border-white/15">
                      {msg.thoughtSummary}
                    </p>
                  </details>
                )}

                {msg.previews && msg.previews.length > 0 && (
                  <div className="space-y-2">
                    {msg.previews.map((prv) => (
                      <div
                        key={prv.id}
                        className="rounded-2xl border border-black/10 dark:border-white/10 overflow-hidden bg-[#171717]"
                      >
                        <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-[#232323] text-xs text-[#ECECEC]">
                          <span className="truncate font-medium">{prv.title}</span>
                          <button
                            type="button"
                            onClick={() => onOpenPreview(prv)}
                            className="flex items-center gap-1 text-[#B4B4B4] hover:text-white whitespace-nowrap shrink-0"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>Mở rộng</span>
                          </button>
                        </div>
                        {prv.html ? (
                          <iframe
                            title={prv.title}
                            sandbox="allow-scripts"
                            srcDoc={prv.html}
                            className="w-full h-72 border-0 bg-[#171717]"
                          />
                        ) : (
                          <div className="p-4 text-xs text-[#9B9B9B]">
                            Đã lưu mã nguồn. Nhấn chạy lại từ tệp để xem trực tiếp.
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {msg.content && (
                  <div className="text-[15px] leading-[1.68] text-[#0D0D0D] dark:text-[#ECECEC] break-words">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        a: ({ href, children }) => {
                          const safe = getSafeHref(href);
                          if (!safe) return <span>{children}</span>;
                          return (
                            <a
                              href={safe}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline underline-offset-2 decoration-black/30 dark:decoration-white/30 hover:decoration-current"
                            >
                              {children}
                            </a>
                          );
                        },
                        code: ({ className, children }) => (
                          <CodeBlock
                            className={className}
                            onRunSnippet={onRunSnippet}
                            onSaveSnippet={onSaveSnippet}
                          >
                            {children}
                          </CodeBlock>
                        ),
                        p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
                        ul: ({ children }) => <ul className="list-disc pl-5 mb-3 space-y-1.5">{children}</ul>,
                        ol: ({ children }) => <ol className="list-decimal pl-5 mb-3 space-y-1.5">{children}</ol>,
                        h1: ({ children }) => <h1 className="text-xl font-semibold mt-5 mb-2">{children}</h1>,
                        h2: ({ children }) => <h2 className="text-lg font-semibold mt-4 mb-2">{children}</h2>,
                        h3: ({ children }) => <h3 className="text-base font-semibold mt-3 mb-1.5">{children}</h3>,
                        table: ({ children }) => (
                          <div className="overflow-x-auto my-3">
                            <table className="w-full text-xs border-collapse border border-black/10 dark:border-white/10">
                              {children}
                            </table>
                          </div>
                        ),
                        th: ({ children }) => (
                          <th className="border border-black/10 dark:border-white/10 bg-black/[0.04] dark:bg-white/[0.05] px-2.5 py-1.5 text-left font-medium">
                            {children}
                          </th>
                        ),
                        td: ({ children }) => (
                          <td className="border border-black/10 dark:border-white/10 px-2.5 py-1.5">
                            {children}
                          </td>
                        ),
                      }}
                    >
                      {msg.content}
                    </ReactMarkdown>
                  </div>
                )}

                {msg.isStreaming && !msg.content && (
                  <div className="flex items-center gap-2 text-xs text-[#8E8E8E] py-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang suy nghĩ...</span>
                  </div>
                )}

                {msg.sources && msg.sources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#7A7A7A] dark:text-[#9B9B9B]">
                    <span>Nguồn:</span>
                    {msg.sources.map((src) => {
                      const safe = getSafeHref(src.url);
                      if (!safe) return null;
                      return (
                        <a
                          key={safe}
                          href={safe}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 underline underline-offset-2 max-w-[220px] truncate hover:text-[#0D0D0D] dark:hover:text-white"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span className="truncate">{src.title || new URL(safe).hostname}</span>
                        </a>
                      );
                    })}
                  </div>
                )}

                {msg.gitSyncs && msg.gitSyncs.length > 0 && (
                  <div className="space-y-0.5 pt-0.5">
                    {msg.gitSyncs.map((g, i) => (
                      <div key={`${g.hash || i}_${i}`} className="flex items-center gap-1.5 text-[11px] text-[#7A7A7A] dark:text-[#9B9B9B]">
                        <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-mono">{g.hash || 'git'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{g.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <div ref={endRef} />
        </div>
      </div>

      {/* Bottom pinned composer */}
      <div className="pt-2 pb-3 pb-safe shrink-0 bg-white dark:bg-[#212121]">
        {composer}
      </div>
    </div>
  );
}
