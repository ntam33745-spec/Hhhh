import { useState } from 'react';
import { Sun, Moon, FolderLock, Trash2, Download, Plus, X } from 'lucide-react';
import type { AgentSettings, FileEntry, ModelId, PermissionMode, ThinkingLevel } from '../types';
import { SYSTEM_PROMPT_PRESETS } from '../lib/defaults';

interface Props {
  settings: AgentSettings;
  files: FileEntry[];
  onChange: (next: AgentSettings) => void;
  onClearHistory: () => void;
  onExportHistory: () => void;
}

function ModeSelector({
  label,
  desc,
  value,
  onChange,
}: {
  label: string;
  desc: string;
  value: PermissionMode;
  onChange: (m: PermissionMode) => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3">
      <div className="min-w-0">
        <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{label}</div>
        <div className="text-xs text-zinc-500 dark:text-zinc-400">{desc}</div>
      </div>
      <div className="flex items-center gap-1 bg-zinc-100 dark:bg-[#191C22] p-0.5 rounded-lg shrink-0">
        {([
          { id: 'auto', text: 'Tự động' },
          { id: 'ask', text: 'Hỏi trước' },
          { id: 'deny', text: 'Tắt' },
        ] as Array<{ id: PermissionMode; text: string }>).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
              value === opt.id
                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            {opt.text}
          </button>
        ))}
      </div>
    </div>
  );
}

function SwitchRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0 cursor-pointer" onClick={() => onChange(!checked)}>
        <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{label}</div>
        <div className="text-xs text-zinc-500 dark:text-zinc-400">{desc}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-blue-600' : 'bg-zinc-300 dark:bg-zinc-700'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
            checked ? 'translate-x-5.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsPane({
  settings,
  files,
  onChange,
  onClearHistory,
  onExportHistory,
}: Props) {
  const [newAllowedPath, setNewAllowedPath] = useState('');
  const dirs = files.filter((f) => f.type === 'directory').map((d) => d.path);

  const updatePerms = (patch: Partial<AgentSettings['permissions']>) => {
    onChange({
      ...settings,
      permissions: { ...settings.permissions, ...patch },
    });
  };

  const addAllowedPath = (raw: string) => {
    const cleaned = raw.trim().replace(/^\/+/, '').replace(/\/+$/, '');
    if (!cleaned) return;
    const prev = settings.permissions.allowedPaths;
    if (prev.includes(cleaned)) return;
    updatePerms({ allowedPaths: cleaned === '.' ? ['.'] : [...prev.filter((p) => p !== '.'), cleaned] });
    setNewAllowedPath('');
  };

  const removeAllowedPath = (target: string) => {
    const next = settings.permissions.allowedPaths.filter((p) => p !== target);
    updatePerms({ allowedPaths: next.length > 0 ? next : ['.'] });
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-5 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-8 pb-8">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            System Prompt & Cấp phép
          </h2>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Tất cả thiết lập và lịch sử đều được lưu cục bộ trên thiết bị của bạn.
          </p>
        </div>

        {/* Model & Theme */}
        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Mô hình Gemini & Giao diện</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {([
              { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', desc: 'Tốc độ cao, tối ưu di động (mặc định)' },
              { id: 'gemini-helium', name: 'Gemini Helium', desc: 'Phân tích sâu và lập kế hoạch phức tạp' },
            ] as Array<{ id: ModelId; name: string; desc: string }>).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChange({ ...settings, model: m.id })}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  settings.model === m.id
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#2A2A2A]'
                }`}
              >
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{m.name}</div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{m.desc}</div>
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <div>
              <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Mức độ suy luận</div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Điều chỉnh độ sâu tư duy cho mỗi lượt gọi</div>
            </div>
            <div className="flex items-center gap-1 bg-zinc-100 dark:bg-[#191C22] p-0.5 rounded-lg">
              {(['minimal', 'low', 'medium', 'high'] as ThinkingLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onChange({ ...settings, thinkingLevel: lvl })}
                  className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium capitalize transition-colors ${
                    settings.thinkingLevel === lvl
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Chủ đề hiển thị</div>
            <button
              type="button"
              onClick={() => onChange({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              className="min-h-[40px] px-3.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#2A2A2A] text-xs font-medium flex items-center gap-2"
            >
              {settings.theme === 'dark' ? <Moon className="w-4 h-4 text-blue-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
              <span>{settings.theme === 'dark' ? 'Giao diện tối' : 'Giao diện sáng'}</span>
            </button>
          </div>
        </section>

        {/* System Prompt */}
        <section className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800/80">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">System Prompt</h3>
          <div className="flex flex-wrap gap-1.5">
            {SYSTEM_PROMPT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChange({ ...settings, systemPrompt: preset.prompt })}
                className="min-h-[36px] px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#151820] hover:border-blue-500/60 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
              >
                {preset.name}
              </button>
            ))}
          </div>
          <textarea
            rows={6}
            value={settings.systemPrompt}
            onChange={(e) => onChange({ ...settings, systemPrompt: e.target.value })}
            placeholder="Nhập chỉ dẫn hệ thống định hình cách Agent làm việc..."
            className="w-full p-3.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#2A2A2A] font-mono text-xs leading-relaxed text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
          />
        </section>

        {/* Permissions Manager */}
        <section className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800/80">
          <div className="flex items-center gap-2">
            <FolderLock className="w-4 h-4 text-blue-500" />
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Cơ chế cấp phép thư mục & công cụ
            </h3>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#2A2A2A] p-3.5 space-y-3">
            <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Phạm vi thư mục được phép (dấu chấm "." nghĩa là toàn bộ workspace)
            </div>
            <div className="flex flex-wrap gap-2">
              {settings.permissions.allowedPaths.map((p) => (
                <div
                  key={p}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-[#1B1F27] text-xs font-mono text-zinc-800 dark:text-zinc-200"
                >
                  <span>{p === '.' ? 'workspace/ (tất cả)' : p}</span>
                  {settings.permissions.allowedPaths.length > 1 || p !== '.' ? (
                    <button
                      type="button"
                      onClick={() => removeAllowedPath(p)}
                      aria-label={`Bỏ ${p}`}
                      className="text-zinc-400 hover:text-rose-500"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={newAllowedPath}
                onChange={(e) => setNewAllowedPath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addAllowedPath(newAllowedPath);
                }}
                placeholder="Thêm thư mục con, ví dụ: src hoặc docs"
                className="flex-1 h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#0D0E11] text-xs font-mono focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => addAllowedPath(newAllowedPath)}
                className="h-9 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm</span>
              </button>
            </div>
            {dirs.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                <span className="text-zinc-500 py-1">Thư mục có sẵn:</span>
                {dirs.slice(0, 8).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => addAllowedPath(d)}
                    className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 font-mono text-zinc-600 dark:text-zinc-300 hover:border-blue-500"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => updatePerms({ allowedPaths: ['.'] })}
                  className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 text-blue-600 dark:text-blue-400 hover:border-blue-500"
                >
                  Cho phép tất cả
                </button>
              </div>
            )}
          </div>

          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80 border-y border-zinc-200 dark:border-zinc-800/80">
            <ModeSelector
              label="Đọc tài liệu trực tiếp"
              desc="Cho phép list_files, read_file và search_code"
              value={settings.permissions.readFiles}
              onChange={(readFiles) => updatePerms({ readFiles })}
            />
            <ModeSelector
              label="Ghi trực tiếp vào thư mục"
              desc="Áp dụng write_file và edit_file mà không cần xuất tệp"
              value={settings.permissions.writeFiles}
              onChange={(writeFiles) => updatePerms({ writeFiles })}
            />
            <ModeSelector
              label="Xóa tệp & thư mục con"
              desc="Khuyến nghị chọn Hỏi trước để an toàn"
              value={settings.permissions.deleteFiles}
              onChange={(deleteFiles) => updatePerms({ deleteFiles })}
            />
            <ModeSelector
              label="Thực thi Python & Node.js"
              desc="Chạy mã trực tiếp bằng trình thông dịch thực tế"
              value={settings.permissions.executeCode}
              onChange={(executeCode) => updatePerms({ executeCode })}
            />
            <SwitchRow
              label="Tự động đồng bộ Git"
              desc="Tự động commit sau mỗi lần Agent ghi hoặc sửa tệp"
              checked={settings.permissions.autoGitSync}
              onChange={(autoGitSync) => updatePerms({ autoGitSync })}
            />
            <SwitchRow
              label="Tìm kiếm Web (Google Search)"
              desc="Cho phép Agent tra cứu tài liệu và trích dẫn nguồn mới nhất"
              checked={settings.permissions.webSearch}
              onChange={(webSearch) => updatePerms({ webSearch })}
            />
            <SwitchRow
              label="Đọc nội dung URL công khai"
              desc="Cho phép phân tích trang tài liệu từ liên kết web"
              checked={settings.permissions.fetchUrl}
              onChange={(fetchUrl) => updatePerms({ fetchUrl })}
            />
            <SwitchRow
              label="Thao tác Git (Status / Diff / Commit)"
              desc="Cho phép Agent xem lịch sử và commit thay đổi"
              checked={settings.permissions.gitOperations}
              onChange={(gitOperations) => updatePerms({ gitOperations })}
            />
            <SwitchRow
              label="Tự tạo Agent con hỗ trợ"
              desc="Cho phép Agent chính khởi tạo và lưu mẫu Agent con mới"
              checked={settings.permissions.spawnSubagents}
              onChange={(spawnSubagents) => updatePerms({ spawnSubagents })}
            />
          </div>
        </section>

        {/* Git author */}
        <section className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800/80">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Thông tin tác giả Git</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">Tên tác giả</span>
              <input
                value={settings.gitAuthorName}
                onChange={(e) => onChange({ ...settings, gitAuthorName: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#14171D] focus:outline-none focus:border-blue-500"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">Email commit</span>
              <input
                value={settings.gitAuthorEmail}
                onChange={(e) => onChange({ ...settings, gitAuthorEmail: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#14171D] focus:outline-none focus:border-blue-500"
              />
            </label>
          </div>
        </section>

        {/* History data management */}
        <section className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800/80">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Dữ liệu trên thiết bị</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onExportHistory}
              className="min-h-[42px] px-4 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#14171D] text-xs font-medium flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Xuất lịch sử JSON</span>
            </button>
            <button
              type="button"
              onClick={onClearHistory}
              className="min-h-[42px] px-4 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center gap-2 hover:bg-rose-500/10"
            >
              <Trash2 className="w-4 h-4" />
              <span>Xóa toàn bộ lịch sử chat</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
