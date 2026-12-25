import { useState } from 'react';
import {
  SquarePen,
  Trash2,
  Search,
  PanelLeftClose,
  Pencil,
  Check,
  FolderGit2,
  Bot,
  Settings,
} from 'lucide-react';
import type { ActiveTab, ChatThread } from '../types';

interface Props {
  threads: ChatThread[];
  activeThreadId: string;
  activeTab: ActiveTab;
  desktopOpen: boolean;
  mobileOpen: boolean;
  localFolderName: string | null;
  onSelectThread: (id: string) => void;
  onSelectTab: (tab: ActiveTab) => void;
  onNewThread: () => void;
  onDeleteThread: (id: string) => void;
  onRenameThread: (id: string, title: string) => void;
  onCloseDesktop: () => void;
  onCloseMobile: () => void;
}

export function HistoryDrawer({
  threads,
  activeThreadId,
  activeTab,
  desktopOpen,
  mobileOpen,
  localFolderName,
  onSelectThread,
  onSelectTab,
  onNewThread,
  onDeleteThread,
  onRenameThread,
  onCloseDesktop,
  onCloseMobile,
}: Props) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const filtered = threads.filter((t) =>
    t.title.toLowerCase().includes(query.trim().toLowerCase())
  );

  const commitRename = () => {
    if (editingId && editTitle.trim()) {
      onRenameThread(editingId, editTitle.trim());
    }
    setEditingId(null);
  };

  const navContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-[#F9F9F9] dark:bg-[#171717] text-[#0D0D0D] dark:text-[#ECECEC] select-none">
      {/* Minimal Top Bar */}
      <div className="flex items-center justify-between px-2.5 h-[52px] shrink-0">
        <button
          type="button"
          onClick={isMobile ? onCloseMobile : onCloseDesktop}
          aria-label="Ẩn thanh bên"
          className="h-10 w-10 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#5D5D5D] dark:text-[#B4B4B4] transition-colors"
        >
          <PanelLeftClose className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Tìm kiếm đoạn chat"
            className="h-10 w-10 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#5D5D5D] dark:text-[#B4B4B4] transition-colors"
          >
            <Search className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => {
              onNewThread();
              if (isMobile) onCloseMobile();
            }}
            aria-label="Đoạn chat mới"
            className="h-10 w-10 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center text-[#5D5D5D] dark:text-[#B4B4B4] transition-colors"
          >
            <SquarePen className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>

      {/* Optional inline search */}
      {searchOpen && (
        <div className="px-3 pb-2 shrink-0">
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm đoạn chat..."
            className="w-full h-9 px-3 rounded-lg bg-black/[0.04] dark:bg-[#2F2F2F] text-xs text-[#0D0D0D] dark:text-[#ECECEC] placeholder:text-[#8E8E8E] focus:outline-none"
          />
        </div>
      )}

      {/* Primary thread list */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5">
        <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-[#7A7A7A] dark:text-[#8E8E8E]">
          Đoạn chat
        </div>

        {filtered.length === 0 ? (
          <p className="text-xs text-[#8E8E8E] px-2.5 py-4">Không tìm thấy đoạn chat.</p>
        ) : (
          filtered.map((thread) => {
            const isActive = activeTab === 'chat' && thread.id === activeThreadId;
            const isEditing = editingId === thread.id;
            return (
              <div
                key={thread.id}
                className={`group flex items-center gap-1 rounded-lg px-2.5 min-h-[38px] transition-colors ${
                  isActive
                    ? 'bg-black/[0.07] dark:bg-[#212121] text-[#0D0D0D] dark:text-white'
                    : 'text-[#3A3A3A] dark:text-[#D4D4D4] hover:bg-black/[0.04] dark:hover:bg-[#212121]/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!isEditing) {
                      onSelectThread(thread.id);
                      if (isMobile) onCloseMobile();
                    }
                  }}
                  className="flex-1 min-w-0 text-left py-2"
                >
                  {isEditing ? (
                    <input
                      autoFocus
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="w-full px-1.5 py-0.5 text-sm rounded bg-white dark:bg-[#2F2F2F] text-[#0D0D0D] dark:text-white focus:outline-none"
                    />
                  ) : (
                    <div className="text-[13.5px] leading-snug truncate">{thread.title}</div>
                  )}
                </button>

                {isEditing ? (
                  <button
                    type="button"
                    onClick={commitRename}
                    aria-label="Lưu tên"
                    className="p-1 rounded text-[#0D0D0D] dark:text-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <div className="flex items-center opacity-70 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingId(thread.id);
                        setEditTitle(thread.title);
                      }}
                      aria-label="Đổi tên"
                      className="p-1 rounded text-[#8E8E8E] hover:text-[#0D0D0D] dark:hover:text-white"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteThread(thread.id);
                      }}
                      aria-label="Xóa"
                      className="p-1 rounded text-[#8E8E8E] hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Quiet bottom utility links */}
      <div className="p-2 border-t border-black/[0.06] dark:border-white/[0.07] space-y-0.5 shrink-0 pb-safe">
        {([
          {
            id: 'files' as ActiveTab,
            label: localFolderName ? `Tệp: ${localFolderName}` : 'Tệp & Git',
            Icon: FolderGit2,
          },
          { id: 'subagents' as ActiveTab, label: 'Agent con', Icon: Bot },
          { id: 'settings' as ActiveTab, label: 'Cài đặt & Prompt', Icon: Settings },
        ]).map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectTab(id);
                if (isMobile) onCloseMobile();
              }}
              className={`w-full min-h-[42px] px-2.5 rounded-lg flex items-center gap-2.5 text-[13.5px] transition-colors ${
                active
                  ? 'bg-black/[0.07] dark:bg-[#212121] text-[#0D0D0D] dark:text-white font-medium'
                  : 'text-[#3A3A3A] dark:text-[#D4D4D4] hover:bg-black/[0.04] dark:hover:bg-[#212121]/70'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0 opacity-75" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      {desktopOpen && (
        <aside className="hidden lg:block w-[260px] shrink-0 h-full">{navContent(false)}</aside>
      )}

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-black/50"
          onClick={onCloseMobile}
        >
          <div className="w-[82vw] max-w-[300px] h-full" onClick={(e) => e.stopPropagation()}>
            {navContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
