import { X, RefreshCw, Code2 } from 'lucide-react';
import { useState } from 'react';
import type { ReactPreviewPayload } from '../types';

interface Props {
  preview: ReactPreviewPayload | null;
  onClose: () => void;
}

export function ReactPreviewModal({ preview, onClose }: Props) {
  const [showCode, setShowCode] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  if (!preview) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Xem trước React: ${preview.title}`}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-3xl h-[88vh] sm:h-[82vh] bg-white dark:bg-[#14161B] text-zinc-900 dark:text-zinc-100 rounded-t-3xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0" />
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold truncate">{preview.title}</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Bản xem trước React sandbox</p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Code2 className="w-4 h-4" />
              <span>{showCode ? 'Xem giao diện' : 'Xem mã'}</span>
            </button>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              aria-label="Tải lại bản xem trước"
              className="min-h-[40px] min-w-[40px] rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="min-h-[40px] min-w-[40px] rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 bg-[#0D0E11]">
          {showCode ? (
            <pre className="w-full h-full overflow-auto p-4 text-xs font-mono text-zinc-200 leading-relaxed whitespace-pre">
              {preview.code}
            </pre>
          ) : (
            <iframe
              key={`${preview.id}_${reloadKey}`}
              title={preview.title}
              sandbox="allow-scripts"
              srcDoc={preview.html}
              className="w-full h-full border-0 bg-[#0D0E11]"
            />
          )}
        </div>
      </div>
    </div>
  );
}
