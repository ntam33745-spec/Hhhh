import { useState } from 'react';
import { Bot, Plus, Play, Pencil, Trash2, X } from 'lucide-react';
import type { ModelId, SubAgentTemplate } from '../types';
import { ALL_AVAILABLE_TOOLS } from '../lib/defaults';

interface Props {
  templates: SubAgentTemplate[];
  onRefresh: () => void;
  onRunTemplate: (template: SubAgentTemplate, task: string) => void;
}

export function SubAgentsPane({ templates, onRefresh, onRunTemplate }: Props) {
  const [editing, setEditing] = useState<Partial<SubAgentTemplate> | null>(null);
  const [launchTarget, setLaunchTarget] = useState<SubAgentTemplate | null>(null);
  const [launchTask, setLaunchTask] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openCreate = () => {
    setError(null);
    setEditing({
      name: '',
      role: '',
      description: '',
      systemPrompt: '',
      allowedTools: ['list_files', 'read_file', 'search_code', 'write_file', 'run_python'],
      model: 'gemini-3.5-flash-lite',
    });
  };

  const toggleTool = (toolId: string) => {
    if (!editing) return;
    const current = editing.allowedTools ?? [];
    const next = current.includes(toolId) ? current.filter((t) => t !== toolId) : [...current, toolId];
    setEditing({ ...editing, allowedTools: next });
  };

  const handleSave = async () => {
    if (!editing?.name?.trim() || !editing?.systemPrompt?.trim()) {
      setError('Vui lòng nhập đầy đủ Tên và System Prompt cho Agent con.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/subagents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu Agent con.');
      setEditing(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu Agent con.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await fetch(`/api/subagents/${encodeURIComponent(id)}`, { method: 'DELETE' });
      onRefresh();
    } catch {
      // ignore
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-5 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Xưởng chế tạo Agent con
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              Tạo và lưu các Agent chuyên biệt vào thư mục .agents/ để phối hợp trực tiếp với Agent chính.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo Agent con</span>
          </button>
        </div>

        {/* Create / Edit form */}
        {editing && (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#2A2A2A] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {editing.id ? 'Chỉnh sửa Agent con' : 'Thiết kế Agent con mới'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && <p className="text-xs text-rose-500">{error}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">Tên Agent con</span>
                <input
                  value={editing.name ?? ''}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="Ví dụ: Kiến trúc sư API"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0D0E11] focus:outline-none focus:border-blue-500"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">Vai trò chuyên môn</span>
                <input
                  value={editing.role ?? ''}
                  onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                  placeholder="Ví dụ: Backend & Security"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0D0E11] focus:outline-none focus:border-blue-500"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">Mô tả ngắn</span>
              <input
                value={editing.description ?? ''}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                placeholder="Agent này giải quyết công việc gì..."
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0D0E11] focus:outline-none focus:border-blue-500"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">System Prompt riêng</span>
              <textarea
                rows={4}
                value={editing.systemPrompt ?? ''}
                onChange={(e) => setEditing({ ...editing, systemPrompt: e.target.value })}
                placeholder="Định nghĩa cách Agent con suy luận, dùng công cụ và báo cáo kết quả..."
                className="w-full p-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0D0E11] font-mono text-xs leading-relaxed focus:outline-none focus:border-blue-500"
              />
            </label>

            <div className="space-y-1.5 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">Mô hình Gemini</span>
              <div className="flex gap-2">
                {(['gemini-3.5-flash-lite', 'gemini-helium'] as ModelId[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setEditing({ ...editing, model: m })}
                    className={`min-h-[38px] px-3 rounded-lg border text-xs font-medium whitespace-nowrap ${
                      editing.model === m
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400'
                        : 'border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {m === 'gemini-3.5-flash-lite' ? 'Gemini 3.5 Flash Lite' : 'Gemini Helium'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">Bộ công cụ cấp phép</span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {ALL_AVAILABLE_TOOLS.map((tool) => {
                  const checked = (editing.allowedTools ?? []).includes(tool.id);
                  return (
                    <label
                      key={tool.id}
                      className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        checked
                          ? 'border-blue-500/50 bg-blue-50/60 dark:bg-blue-950/20'
                          : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTool(tool.id)}
                        className="mt-0.5 accent-blue-600"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-zinc-900 dark:text-zinc-100">{tool.label}</span>
                        <span className="block text-[11px] text-zinc-500">{tool.desc}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[42px] px-4 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
              >
                {saving ? 'Đang lưu...' : 'Lưu mẫu Agent con'}
              </button>
            </div>
          </div>
        )}

        {/* Quick launch modal/card */}
        {launchTarget && (
          <div className="rounded-2xl border border-blue-500/35 bg-blue-50/50 dark:bg-blue-950/20 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Giao việc cho: {launchTarget.name}
              </div>
              <button
                type="button"
                onClick={() => setLaunchTarget(null)}
                aria-label="Đóng"
                className="p-1 text-zinc-400 hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              autoFocus
              rows={3}
              value={launchTask}
              onChange={(e) => setLaunchTask(e.target.value)}
              placeholder={`Mô tả nhiệm vụ cụ thể cho ${launchTarget.name}...`}
              className="w-full p-3 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#0D0E11] text-xs focus:outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLaunchTarget(null)}
                className="min-h-[40px] px-3 rounded-lg text-xs text-zinc-600 dark:text-zinc-400"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!launchTask.trim()}
                onClick={() => {
                  onRunTemplate(launchTarget, launchTask.trim());
                  setLaunchTask('');
                  setLaunchTarget(null);
                }}
                className="min-h-[40px] px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-400 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Chạy trong Chat</span>
              </button>
            </div>
          </div>
        )}

        {/* Saved Templates Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#2A2A2A] p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {tpl.name}
                    </h3>
                    <div className="text-[11px] text-zinc-500 truncate">
                      {tpl.role} · {tpl.allowedTools.length} công cụ
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditing(tpl)}
                    aria-label={`Sửa ${tpl.name}`}
                    className="p-2 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(tpl.id)}
                    aria-label={`Xóa ${tpl.name}`}
                    className="p-2 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed flex-1">
                {tpl.description || tpl.systemPrompt.slice(0, 110)}
              </p>

              <div className="text-[11px] text-zinc-500 font-mono truncate">
                {tpl.allowedTools.join(' · ')}
              </div>

              <button
                type="button"
                onClick={() => {
                  setLaunchTarget(tpl);
                  setLaunchTask('');
                }}
                className="w-full min-h-[40px] rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-blue-500/60 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5 text-blue-500" />
                <span>Giao việc ngay</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
