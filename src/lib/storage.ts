import type { AgentSettings, ChatThread } from '../types';
import { DEFAULT_SETTINGS } from './defaults';

const SETTINGS_KEY = 'codedock_settings_v1';
const THREADS_KEY = 'codedock_threads_v1';

export function loadSettings(): AgentSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AgentSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      permissions: {
        ...DEFAULT_SETTINGS.permissions,
        ...(parsed.permissions ?? {}),
        allowedPaths:
          Array.isArray(parsed.permissions?.allowedPaths) && parsed.permissions.allowedPaths.length > 0
            ? parsed.permissions.allowedPaths
            : ['.'],
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AgentSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadThreads(): ChatThread[] {
  try {
    const raw = localStorage.getItem(THREADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatThread[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((t) => ({
      ...t,
      messages: (t.messages ?? []).map((m) => ({ ...m, isStreaming: false })),
    }));
  } catch {
    return [];
  }
}

export function saveThreads(threads: ChatThread[]): void {
  try {
    // Trim oversized preview html before saving so localStorage never fills up
    const trimmed = threads.slice(0, 40).map((t) => ({
      ...t,
      messages: t.messages.slice(-60).map((m) => ({
        ...m,
        isStreaming: false,
        previews: m.previews?.map((p) => ({
          ...p,
          html: p.html.length > 200_000 ? '' : p.html,
        })),
      })),
    }));
    localStorage.setItem(THREADS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota failures
  }
}

export function createNewThread(title = 'Cuộc trò chuyện mới'): ChatThread {
  const now = Date.now();
  return {
    id: `thr_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function exportThreadsAsJson(threads: ChatThread[]): void {
  const blob = new Blob([JSON.stringify(threads, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `agent-kaiser-lich-su-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
