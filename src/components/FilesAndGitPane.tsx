import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileText,
  FileArchive,
  Binary,
  Folder,
  FolderOpen,
  Plus,
  Trash2,
  Save,
  Play,
  RefreshCw,
  GitBranch,
  GitCommitHorizontal,
  RotateCcw,
  Upload,
  Search,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ArrowUpFromLine,
  ArrowDownToLine,
  ArchiveRestore,
  Lock,
  Wrench,
} from 'lucide-react';
import type { AgentSettings, CodeRunResult, FileEntry, GitStatusInfo, ReactPreviewPayload } from '../types';

interface Props {
  files: FileEntry[];
  rootName: string;
  activeFilePath: string | null;
  gitStatus: GitStatusInfo | null;
  settings: AgentSettings;
  localFolderName: string | null;
  onRefresh: () => void;
  onSelectFile: (path: string | null) => void;
  onPickLocalFolder: () => void;
  onImportFolderFiles: (fileList: FileList) => void;
  onFileSaved: (path: string, content: string) => void;
  onOpenPreview: (preview: ReactPreviewPayload) => void;
  compact?: boolean;
}

type ViewerMode = 'text' | 'large_text' | 'zip' | 'binary';

interface FileInfoData {
  path: string;
  size: number;
  sizeMB: number;
  modifiedAt: number;
  isBinary: boolean;
  isZipLike: boolean;
  detectedFormat: string;
  fileCommandOutput: string;
  entropy: number;
  sha256?: string;
  magicHex: string;
}

interface BinaryInspectData {
  info: FileInfoData;
  elfSummary?: string;
  sections?: string;
  symbolsPreview?: string;
}

interface ZipEntryItem {
  name: string;
  size: number;
  compressedSize: number;
  isDir: boolean;
  encrypted: boolean;
  crc: string;
}

interface ZipListData {
  path: string;
  totalEntries: number;
  totalUncompressed: number;
  entries: ZipEntryItem[];
}

interface ZipReadData {
  zipPath: string;
  entry: string;
  size: number;
  isBinary: boolean;
  content?: string;
  hexDump?: string;
  totalLines?: number;
  truncated?: boolean;
}

const ZIP_EXTS = new Set(['zip', 'apk', 'jar', 'whl', 'docx', 'xlsx', 'pptx', 'epub']);
const BINARY_EXTS = new Set([
  'bin', 'dat', 'elf', 'so', 'dll', 'exe', 'o', 'a', 'dylib', 'wasm',
  'dex', 'class', 'pyc', 'db', 'sqlite', 'sqlite3', 'pdf', 'png', 'jpg',
  'jpeg', 'gif', 'webp', 'mp3', 'mp4', 'wav', 'gz', 'tar', 'bz2', 'xz', '7z',
]);
const LARGE_TEXT_THRESHOLD = 2 * 1024 * 1024;
const LARGE_PAGE_LINES = 250;
const HEX_PAGE_BYTES = 512;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function getExt(filePath: string): string {
  return filePath.split('.').pop()?.toLowerCase() ?? '';
}

function detectLanguage(path: string): 'python' | 'node' | 'react' | null {
  const ext = getExt(path);
  if (ext === 'py') return 'python';
  if (ext === 'js' || ext === 'mjs' || ext === 'ts' || ext === 'mts') return 'node';
  if (ext === 'tsx' || ext === 'jsx' || ext === 'html') return 'react';
  return null;
}

function parseOffsetInput(raw: string): number {
  const clean = raw.trim();
  if (!clean) return 0;
  const parsed = /^0x/i.test(clean) ? parseInt(clean, 16) : parseInt(clean, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

export function FilesAndGitPane({
  files,
  rootName,
  activeFilePath,
  gitStatus,
  settings,
  localFolderName,
  onRefresh,
  onSelectFile,
  onPickLocalFolder,
  onImportFolderFiles,
  onFileSaved,
  onOpenPreview,
  compact = false,
}: Props) {
  const [subTab, setSubTab] = useState<'files' | 'git'>('files');
  const [searchQ, setSearchQ] = useState('');
  const [viewerMode, setViewerMode] = useState<ViewerMode>('text');
  const [fileInfo, setFileInfo] = useState<FileInfoData | null>(null);
  const [inspectData, setInspectData] = useState<BinaryInspectData | null>(null);

  // Normal text editor state
  const [editorContent, setEditorContent] = useState('');
  const [editorDirty, setEditorDirty] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runOutput, setRunOutput] = useState<CodeRunResult | null>(null);

  // Large text (>2MB) streamed viewer state
  const [largeStartLine, setLargeStartLine] = useState(1);
  const [largeJumpInput, setLargeJumpInput] = useState('1');
  const [largeTruncated, setLargeTruncated] = useState(false);
  const [largePatchOpen, setLargePatchOpen] = useState(false);
  const [largeSearch, setLargeSearch] = useState('');
  const [largeReplace, setLargeReplace] = useState('');
  const [largeReplaceAll, setLargeReplaceAll] = useState(false);
  const [largePatchBusy, setLargePatchBusy] = useState(false);

  // ZIP viewer state
  const [zipData, setZipData] = useState<ZipListData | null>(null);
  const [zipFilter, setZipFilter] = useState('');
  const [zipPreview, setZipPreview] = useState<ZipReadData | null>(null);
  const [zipBusy, setZipBusy] = useState(false);

  // Binary viewer state
  const [binTab, setBinTab] = useState<'hex' | 'strings' | 'info'>('hex');
  const [hexOffset, setHexOffset] = useState(0);
  const [hexOffsetInput, setHexOffsetInput] = useState('0x0');
  const [hexDump, setHexDump] = useState('');
  const [hexFileSize, setHexFileSize] = useState(0);
  const [hexBusy, setHexBusy] = useState(false);
  const [patchOpen, setPatchOpen] = useState(false);
  const [patchOffsetInput, setPatchOffsetInput] = useState('0x0');
  const [patchHexInput, setPatchHexInput] = useState('');
  const [patchBusy, setPatchBusy] = useState(false);
  const [stringsFilter, setStringsFilter] = useState('');
  const [stringsList, setStringsList] = useState<string[]>([]);
  const [stringsTruncated, setStringsTruncated] = useState(false);
  const [stringsBusy, setStringsBusy] = useState(false);
  const [infoBusy, setInfoBusy] = useState(false);

  // Common UI state
  const [notice, setNotice] = useState<string | null>(null);
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFileName, setNewFileName] = useState('');

  // Git states
  const [commitMsg, setCommitMsg] = useState('');
  const [gitDiff, setGitDiff] = useState<string>('');
  const [diffTarget, setDiffTarget] = useState<string | null>(null);
  const [remoteInput, setRemoteInput] = useState('');
  const [gitBusy, setGitBusy] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRemoteInput(gitStatus?.remoteUrl || '');
  }, [gitStatus?.remoteUrl]);

  const showTempNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 3600);
  }, []);

  const fetchHex = useCallback(
    async (relPath: string, offset: number) => {
      setHexBusy(true);
      try {
        const res = await fetch(
          `/api/files/hex?path=${encodeURIComponent(relPath)}&offset=${Math.max(0, Math.floor(offset))}&length=${HEX_PAGE_BYTES}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể đọc hex.');
        setHexOffset(data.offset ?? 0);
        setHexOffsetInput(`0x${(data.offset ?? 0).toString(16)}`);
        setHexDump(data.hexDump ?? '');
        setHexFileSize(data.fileSize ?? 0);
      } catch (err) {
        showTempNotice(err instanceof Error ? err.message : 'Không thể đọc hex.');
      } finally {
        setHexBusy(false);
      }
    },
    [showTempNotice]
  );

  const fetchStrings = useCallback(
    async (relPath: string, filter: string) => {
      setStringsBusy(true);
      try {
        const qs = new URLSearchParams({ path: relPath, minLen: '5' });
        if (filter.trim()) qs.set('filter', filter.trim());
        const res = await fetch(`/api/files/strings?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể trích chuỗi.');
        setStringsList(Array.isArray(data.strings) ? data.strings : []);
        setStringsTruncated(Boolean(data.truncated));
      } catch (err) {
        showTempNotice(err instanceof Error ? err.message : 'Không thể trích chuỗi.');
      } finally {
        setStringsBusy(false);
      }
    },
    [showTempNotice]
  );

  const fetchBinaryInspect = useCallback(
    async (relPath: string) => {
      setInfoBusy(true);
      try {
        const res = await fetch(`/api/files/inspect?path=${encodeURIComponent(relPath)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể phân tích nhị phân.');
        setInspectData(data);
        if (data.info) setFileInfo(data.info);
      } catch (err) {
        showTempNotice(err instanceof Error ? err.message : 'Không thể phân tích nhị phân.');
      } finally {
        setInfoBusy(false);
      }
    },
    [showTempNotice]
  );

  const fetchZipList = useCallback(
    async (relPath: string, filter = '') => {
      setZipBusy(true);
      try {
        const qs = new URLSearchParams({ path: relPath });
        if (filter.trim()) qs.set('filter', filter.trim());
        const res = await fetch(`/api/zip/list?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể liệt kê ZIP.');
        setZipData(data);
      } catch (err) {
        showTempNotice(err instanceof Error ? err.message : 'Không thể liệt kê tệp nén.');
      } finally {
        setZipBusy(false);
      }
    },
    [showTempNotice]
  );

  const fetchLargeRange = useCallback(
    async (relPath: string, startLine: number) => {
      const safeStart = Math.max(1, Math.floor(startLine));
      const endLine = safeStart + LARGE_PAGE_LINES - 1;
      setLoadingFile(true);
      try {
        const res = await fetch(
          `/api/files/read?path=${encodeURIComponent(relPath)}&startLine=${safeStart}&endLine=${endLine}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Không thể đọc tệp.');
        setEditorContent(data.content ?? '');
        setLargeStartLine(safeStart);
        setLargeJumpInput(String(safeStart));
        setLargeTruncated(Boolean(data.truncated));
      } catch (err) {
        showTempNotice(err instanceof Error ? err.message : 'Không thể đọc tệp lớn.');
      } finally {
        setLoadingFile(false);
      }
    },
    [showTempNotice]
  );

  useEffect(() => {
    if (!activeFilePath) {
      setEditorContent('');
      setEditorDirty(false);
      setRunOutput(null);
      setFileInfo(null);
      setInspectData(null);
      setZipData(null);
      setZipPreview(null);
      setHexDump('');
      setStringsList([]);
      setViewerMode('text');
      return;
    }

    let cancelled = false;
    setLoadingFile(true);
    setRunOutput(null);
    setEditorDirty(false);
    setFileInfo(null);
    setInspectData(null);
    setZipData(null);
    setZipPreview(null);
    setZipFilter('');
    setHexDump('');
    setHexOffset(0);
    setHexOffsetInput('0x0');
    setPatchOpen(false);
    setLargePatchOpen(false);
    setStringsList([]);
    setStringsFilter('');
    setBinTab('hex');

    (async () => {
      try {
        const infoRes = await fetch(`/api/files/info?path=${encodeURIComponent(activeFilePath)}&hash=false`);
        const info = (await infoRes.json()) as FileInfoData & { error?: string };
        if (cancelled) return;
        if (!infoRes.ok || info.error) {
          throw new Error(info.error || 'Không thể kiểm tra tệp.');
        }
        setFileInfo(info);

        if (info.isZipLike) {
          setViewerMode('zip');
          setLoadingFile(false);
          await fetchZipList(activeFilePath);
          return;
        }

        if (info.isBinary) {
          setViewerMode('binary');
          setHexFileSize(info.size);
          setLoadingFile(false);
          await fetchHex(activeFilePath, 0);
          return;
        }

        if (info.size > LARGE_TEXT_THRESHOLD) {
          setViewerMode('large_text');
          await fetchLargeRange(activeFilePath, 1);
          return;
        }

        setViewerMode('text');
        const readRes = await fetch(`/api/files/read?path=${encodeURIComponent(activeFilePath)}`);
        const readData = await readRes.json();
        if (cancelled) return;
        if (!readRes.ok || readData.error) {
          throw new Error(readData.error || 'Không thể đọc tệp.');
        }
        setEditorContent(readData.content ?? '');
        setEditorDirty(false);
      } catch (err) {
        if (!cancelled) {
          showTempNotice(err instanceof Error ? err.message : 'Không thể đọc tệp.');
        }
      } finally {
        if (!cancelled) setLoadingFile(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeFilePath, fetchHex, fetchLargeRange, fetchZipList, showTempNotice]);

  // Lazy load strings or full info/ELF inspect when switching binary tabs
  useEffect(() => {
    if (!activeFilePath || viewerMode !== 'binary') return;
    if (binTab === 'strings' && stringsList.length === 0 && !stringsBusy) {
      fetchStrings(activeFilePath, stringsFilter);
    } else if (binTab === 'info' && !inspectData && !infoBusy) {
      fetchBinaryInspect(activeFilePath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [binTab, viewerMode, activeFilePath]);

  const handleSave = async () => {
    if (!activeFilePath) return;
    setSaving(true);
    try {
      const res = await fetch('/api/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: activeFilePath,
          content: editorContent,
          autoGitSync: settings.permissions.autoGitSync && settings.permissions.gitOperations,
          authorName: settings.gitAuthorName,
          authorEmail: settings.gitAuthorEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu tệp');
      setEditorDirty(false);
      onFileSaved(activeFilePath, editorContent);
      showTempNotice(
        data.gitSync?.committed
          ? `Đã lưu & commit ${data.gitSync.hash}`
          : 'Đã lưu trực tiếp vào thư mục.'
      );
      onRefresh();
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi lưu tệp.');
    } finally {
      setSaving(false);
    }
  };

  const handleLargePatch = async () => {
    if (!activeFilePath || !largeSearch) return;
    setLargePatchBusy(true);
    try {
      const res = await fetch('/api/files/patch-large', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: activeFilePath,
          search: largeSearch,
          replace: largeReplace,
          replaceAll: largeReplaceAll,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể sửa tệp lớn.');
      showTempNotice(`Đã thay ${data.replaced ?? 0} vị trí (${formatSize(data.fileSizeAfter ?? 0)})`);
      setLargePatchOpen(false);
      await fetchLargeRange(activeFilePath, largeStartLine);
      onRefresh();
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi sửa tệp lớn.');
    } finally {
      setLargePatchBusy(false);
    }
  };

  const handleBinaryPatch = async () => {
    if (!activeFilePath || !patchHexInput.trim()) return;
    setPatchBusy(true);
    try {
      const offset = parseOffsetInput(patchOffsetInput);
      const res = await fetch('/api/files/patch-binary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: activeFilePath,
          offset,
          hexBytes: patchHexInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể vá byte.');
      showTempNotice(
        `Đã vá ${data.bytesWritten} byte tại 0x${Number(data.offset).toString(16)}: ${data.beforeHex} → ${data.afterHex}`
      );
      setPatchHexInput('');
      setPatchOpen(false);
      setInspectData(null);
      await fetchHex(activeFilePath, offset);
      onRefresh();
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi vá nhị phân.');
    } finally {
      setPatchBusy(false);
    }
  };

  const handleZipReadEntry = async (entry: ZipEntryItem) => {
    if (!activeFilePath || entry.isDir) return;
    setZipBusy(true);
    try {
      const res = await fetch(
        `/api/zip/read?zipPath=${encodeURIComponent(activeFilePath)}&entry=${encodeURIComponent(entry.name)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể đọc mục trong ZIP.');
      setZipPreview(data);
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Không thể đọc mục trong ZIP.');
    } finally {
      setZipBusy(false);
    }
  };

  const handleZipExtract = async (onlyEntry?: string) => {
    if (!activeFilePath) return;
    setZipBusy(true);
    try {
      const res = await fetch('/api/zip/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          zipPath: activeFilePath,
          entries: onlyEntry ? [onlyEntry] : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể giải nén.');
      showTempNotice(
        `Đã giải nén ${data.extractedCount} tệp (${formatSize(data.totalBytes ?? 0)}) vào ${data.destDir}/`
      );
      onRefresh();
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi giải nén ZIP.');
    } finally {
      setZipBusy(false);
    }
  };

  const handleRunActiveFile = async () => {
    if (!activeFilePath) return;
    const lang = detectLanguage(activeFilePath);
    if (!lang) return;
    if (editorDirty) await handleSave();
    setRunning(true);
    setRunOutput(null);
    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: lang,
          code: editorContent,
          filePath: lang === 'react' ? undefined : activeFilePath,
          title: activeFilePath,
        }),
      });
      const data = (await res.json()) as CodeRunResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Không thể chạy mã.');
      setRunOutput(data);
      if (lang === 'react' && data.previewHtml) {
        onOpenPreview({
          id: `prv_${Date.now()}`,
          title: activeFilePath,
          code: editorContent,
          html: data.previewHtml,
          createdAt: Date.now(),
        });
      }
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi thực thi.');
    } finally {
      setRunning(false);
    }
  };

  const handleCreateFile = async () => {
    const clean = newFileName.trim();
    if (!clean) return;
    try {
      const res = await fetch('/api/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: clean, content: '', autoGitSync: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo tệp');
      setNewFileName('');
      setNewFileOpen(false);
      onRefresh();
      onSelectFile(data.path);
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi tạo tệp.');
    }
  };

  const handleDeleteFile = async (relPath: string) => {
    try {
      const res = await fetch(
        `/api/files?path=${encodeURIComponent(relPath)}&autoGitSync=${settings.permissions.autoGitSync}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xóa tệp.');
      if (activeFilePath === relPath) onSelectFile(null);
      showTempNotice(`Đã xóa ${relPath}`);
      onRefresh();
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi xóa tệp.');
    }
  };

  const handleGitCommit = async () => {
    setGitBusy(true);
    try {
      const res = await fetch('/api/git/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: commitMsg.trim() || 'chore: đồng bộ thay đổi',
          authorName: settings.gitAuthorName,
          authorEmail: settings.gitAuthorEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi commit.');
      setCommitMsg('');
      showTempNotice(data.committed ? `Đã commit ${data.hash}` : data.message);
      onRefresh();
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi commit.');
    } finally {
      setGitBusy(false);
    }
  };

  const handleLoadDiff = async (path?: string) => {
    setDiffTarget(path ?? 'toàn bộ');
    const res = await fetch(`/api/git/diff${path ? `?path=${encodeURIComponent(path)}` : ''}`);
    const data = await res.json();
    setGitDiff(data.diff || '');
  };

  const handleRevert = async (relPath: string) => {
    setGitBusy(true);
    try {
      const res = await fetch('/api/git/revert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: relPath }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể khôi phục tệp.');
      showTempNotice(`Đã khôi phục ${relPath}`);
      onRefresh();
      if (activeFilePath === relPath) {
        onSelectFile(null);
        setTimeout(() => onSelectFile(relPath), 30);
      }
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi khôi phục.');
    } finally {
      setGitBusy(false);
    }
  };

  const handleSaveRemote = async () => {
    setGitBusy(true);
    try {
      const res = await fetch('/api/git/remote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remoteUrl: remoteInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu remote.');
      showTempNotice(data.remoteUrl ? 'Đã cập nhật remote origin.' : 'Đã gỡ remote origin.');
      onRefresh();
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : 'Lỗi lưu remote.');
    } finally {
      setGitBusy(false);
    }
  };

  const handleRemoteSync = async (action: 'push' | 'pull') => {
    setGitBusy(true);
    try {
      const res = await fetch('/api/git/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Lỗi ${action}.`);
      showTempNotice(data.output || `Đã ${action} xong.`);
      onRefresh();
    } catch (err) {
      showTempNotice(err instanceof Error ? err.message : `Lỗi ${action}.`);
    } finally {
      setGitBusy(false);
    }
  };

  const filteredFiles = files.filter((f) =>
    f.path.toLowerCase().includes(searchQ.trim().toLowerCase())
  );

  const activeLang = activeFilePath && viewerMode === 'text' ? detectLanguage(activeFilePath) : null;

  const renderFileIcon = (entry: FileEntry) => {
    if (entry.type === 'directory') return <Folder className="w-4 h-4 text-zinc-400 shrink-0" />;
    const ext = getExt(entry.name);
    if (ZIP_EXTS.has(ext)) return <FileArchive className="w-4 h-4 text-amber-400 shrink-0" />;
    if (BINARY_EXTS.has(ext)) return <Binary className="w-4 h-4 text-sky-400 shrink-0" />;
    return <FileText className="w-4 h-4 text-zinc-400 shrink-0" />;
  };

  const switchToHexPeek = () => {
    if (!activeFilePath) return;
    setViewerMode('binary');
    setBinTab('hex');
    fetchHex(activeFilePath, 0);
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#212121] text-zinc-900 dark:text-zinc-100">
      {/* Header segmented bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
        <div className="flex items-center gap-1 bg-zinc-100 dark:bg-[#171717] p-0.5 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('files')}
            className={`min-h-[36px] px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
              subTab === 'files'
                ? 'bg-white dark:bg-[#2F2F2F] text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            Tệp ({files.filter((f) => f.type === 'file').length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('git')}
            className={`min-h-[36px] px-3 rounded-md text-xs font-medium whitespace-nowrap flex items-center gap-1.5 transition-colors ${
              subTab === 'git'
                ? 'bg-white dark:bg-[#2F2F2F] text-zinc-900 dark:text-zinc-100 shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Git ({gitStatus?.changes.length ?? 0})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          aria-label="Làm mới"
          className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-zinc-100 dark:hover:bg-[#2F2F2F] flex items-center justify-center text-zinc-500 transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {notice && (
        <div className="px-3 py-2 bg-zinc-100 dark:bg-[#2F2F2F] border-b border-zinc-200 dark:border-zinc-700/80 text-xs text-zinc-800 dark:text-zinc-200 shrink-0">
          {notice}
        </div>
      )}

      {subTab === 'files' ? (
        <div className="flex-1 min-h-0 flex flex-col">
          {activeFilePath ? (
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Active file toolbar */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectFile(null)}
                  className="min-h-[40px] px-1.5 -ml-1.5 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#2F2F2F] flex items-center gap-1 min-w-0"
                >
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                  <span className="truncate font-mono">{activeFilePath}</span>
                  {viewerMode === 'text' && editorDirty && <span className="text-amber-500 shrink-0">*</span>}
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {viewerMode === 'text' && (
                    <>
                      <button
                        type="button"
                        onClick={switchToHexPeek}
                        aria-label="Xem dạng Hex"
                        className="min-h-[36px] px-2 rounded-lg text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-[#2F2F2F] whitespace-nowrap"
                      >
                        Hex
                      </button>
                      {activeLang && (
                        <button
                          type="button"
                          onClick={handleRunActiveFile}
                          disabled={running}
                          className="min-h-[36px] px-2.5 rounded-lg bg-zinc-100 dark:bg-[#2F2F2F] hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center gap-1 whitespace-nowrap"
                        >
                          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                          <span>{activeLang === 'react' ? 'Xem trước' : 'Chạy'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving || !editorDirty}
                        className="min-h-[36px] px-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 disabled:bg-zinc-200 dark:disabled:bg-zinc-800 disabled:text-zinc-500 text-xs font-medium flex items-center gap-1 whitespace-nowrap transition-colors"
                      >
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        <span>Lưu</span>
                      </button>
                    </>
                  )}

                  {viewerMode === 'zip' && !zipPreview && (
                    <button
                      type="button"
                      onClick={() => handleZipExtract()}
                      disabled={zipBusy}
                      className="min-h-[36px] px-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium flex items-center gap-1 whitespace-nowrap"
                    >
                      {zipBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArchiveRestore className="w-3.5 h-3.5" />}
                      <span>Giải nén</span>
                    </button>
                  )}

                  {viewerMode === 'large_text' && (
                    <button
                      type="button"
                      onClick={() => setLargePatchOpen((v) => !v)}
                      className="min-h-[36px] px-2.5 rounded-lg bg-zinc-100 dark:bg-[#2F2F2F] hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium flex items-center gap-1 whitespace-nowrap"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>Thay thế</span>
                    </button>
                  )}
                </div>
              </div>

              {loadingFile ? (
                <div className="flex-1 flex items-center justify-center text-xs text-zinc-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang đọc tệp...</span>
                </div>
              ) : viewerMode === 'zip' ? (
                /* ZIP Archive Browser & Entry Preview */
                zipPreview ? (
                  <div className="flex-1 min-h-0 flex flex-col">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 bg-zinc-50 dark:bg-[#171717] border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
                      <button
                        type="button"
                        onClick={() => setZipPreview(null)}
                        className="min-h-[34px] text-xs font-medium text-zinc-600 dark:text-zinc-300 flex items-center gap-1 min-w-0"
                      >
                        <ChevronLeft className="w-4 h-4 shrink-0" />
                        <span className="truncate font-mono">{zipPreview.entry}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleZipExtract(zipPreview.entry)}
                        disabled={zipBusy}
                        className="min-h-[34px] px-2.5 rounded-lg bg-zinc-200 dark:bg-[#2F2F2F] text-xs font-medium whitespace-nowrap shrink-0"
                      >
                        Trích xuất
                      </button>
                    </div>
                    <div className="px-3 py-1.5 text-[11px] text-zinc-500 border-b border-zinc-200 dark:border-zinc-800/70 tabular-nums shrink-0">
                      {formatSize(zipPreview.size)}
                      {zipPreview.isBinary ? ' · Hex preview (512 B đầu)' : ` · ${zipPreview.totalLines ?? 0} dòng${zipPreview.truncated ? ' (cắt bớt)' : ''}`}
                    </div>
                    <pre className="flex-1 min-h-0 overflow-auto p-3.5 bg-zinc-50 dark:bg-[#171717] text-zinc-900 dark:text-zinc-100 font-mono text-xs leading-relaxed whitespace-pre">
                      {zipPreview.isBinary ? zipPreview.hexDump : zipPreview.content}
                    </pre>
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 flex flex-col">
                    <div className="p-3 space-y-2 border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-50 dark:bg-[#171717] shrink-0">
                      <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        <span>{fileInfo ? formatSize(fileInfo.size) : ''}</span>
                        <span>
                          {zipData
                            ? `${zipData.totalEntries} mục · giải nén ${formatSize(zipData.totalUncompressed)}`
                            : 'Đang đọc danh mục...'}
                        </span>
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          fetchZipList(activeFilePath, zipFilter);
                        }}
                        className="flex gap-1.5"
                      >
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            value={zipFilter}
                            onChange={(e) => setZipFilter(e.target.value)}
                            placeholder="Tìm tệp bên trong ZIP..."
                            className="w-full h-9 pl-8 pr-2.5 rounded-lg bg-white dark:bg-[#212121] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none focus:border-zinc-500"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={zipBusy}
                          className="h-9 px-3 rounded-lg bg-zinc-200 dark:bg-[#2F2F2F] text-xs font-medium whitespace-nowrap"
                        >
                          Lọc
                        </button>
                      </form>
                    </div>

                    <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/60">
                      {zipBusy && !zipData ? (
                        <div className="flex items-center justify-center py-8 text-xs text-zinc-500 gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Đang đọc tệp nén...</span>
                        </div>
                      ) : !zipData || zipData.entries.length === 0 ? (
                        <p className="text-xs text-zinc-500 text-center py-8">Không có mục nào khớp.</p>
                      ) : (
                        zipData.entries.map((entry) => (
                          <button
                            key={entry.name}
                            type="button"
                            disabled={entry.isDir}
                            onClick={() => handleZipReadEntry(entry)}
                            className="w-full flex items-center justify-between gap-2 px-3 min-h-[44px] text-left hover:bg-zinc-50 dark:hover:bg-[#2A2A2A] disabled:opacity-60 transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {entry.isDir ? (
                                <Folder className="w-4 h-4 text-zinc-400 shrink-0" />
                              ) : (
                                <FileText className="w-4 h-4 text-zinc-400 shrink-0" />
                              )}
                              <span className="text-xs font-mono truncate">{entry.name}</span>
                              {entry.encrypted && <Lock className="w-3 h-3 text-amber-500 shrink-0" />}
                            </div>
                            {!entry.isDir && (
                              <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
                                {formatSize(entry.size)}
                              </span>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )
              ) : viewerMode === 'binary' ? (
                /* Binary Inspector: Hex / Strings / Info + In-place Hex Patch */
                <div className="flex-1 min-h-0 flex flex-col">
                  <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-50 dark:bg-[#171717] shrink-0">
                    <div className="flex items-center gap-1">
                      {(['hex', 'strings', 'info'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setBinTab(t)}
                          className={`min-h-[34px] px-2.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                            binTab === t
                              ? 'bg-white dark:bg-[#2F2F2F] text-zinc-900 dark:text-zinc-100 shadow-xs'
                              : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                          }`}
                        >
                          {t === 'hex' ? 'Hex' : t === 'strings' ? 'Chuỗi' : 'Thông tin'}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-zinc-500 tabular-nums truncate">
                      {fileInfo ? `${formatSize(fileInfo.size)}` : formatSize(hexFileSize)}
                    </span>
                  </div>

                  {binTab === 'hex' && (
                    <div className="flex-1 min-h-0 flex flex-col">
                      <div className="p-2.5 space-y-2 border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            fetchHex(activeFilePath, parseOffsetInput(hexOffsetInput));
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <button
                            type="button"
                            disabled={hexBusy || hexOffset <= 0}
                            onClick={() => fetchHex(activeFilePath, Math.max(0, hexOffset - HEX_PAGE_BYTES))}
                            aria-label="Trang trước"
                            className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center disabled:opacity-40 shrink-0"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <input
                            value={hexOffsetInput}
                            onChange={(e) => setHexOffsetInput(e.target.value)}
                            placeholder="0x0 hoặc offset"
                            className="flex-1 h-9 px-2.5 rounded-lg bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-700 text-xs font-mono focus:outline-none focus:border-zinc-500"
                          />
                          <button
                            type="submit"
                            disabled={hexBusy}
                            className="h-9 px-2.5 rounded-lg bg-zinc-200 dark:bg-[#2F2F2F] text-xs font-medium whitespace-nowrap"
                          >
                            Nhảy
                          </button>
                          <button
                            type="button"
                            disabled={hexBusy || hexOffset + HEX_PAGE_BYTES >= hexFileSize}
                            onClick={() => fetchHex(activeFilePath, hexOffset + HEX_PAGE_BYTES)}
                            aria-label="Trang sau"
                            className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center disabled:opacity-40 shrink-0"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPatchOffsetInput(`0x${hexOffset.toString(16)}`);
                              setPatchOpen((v) => !v);
                            }}
                            aria-label="Vá byte hex"
                            className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium whitespace-nowrap"
                          >
                            Vá
                          </button>
                        </form>

                        {patchOpen && (
                          <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-700 space-y-2">
                            <div className="flex gap-1.5">
                              <input
                                value={patchOffsetInput}
                                onChange={(e) => setPatchOffsetInput(e.target.value)}
                                placeholder="Offset (0x100)"
                                className="w-28 h-9 px-2 rounded-md bg-white dark:bg-[#212121] border border-zinc-300 dark:border-zinc-700 text-xs font-mono"
                              />
                              <input
                                value={patchHexInput}
                                onChange={(e) => setPatchHexInput(e.target.value)}
                                placeholder="Bytes hex (ví dụ: 90 90 90)"
                                className="flex-1 h-9 px-2 rounded-md bg-white dark:bg-[#212121] border border-zinc-300 dark:border-zinc-700 text-xs font-mono"
                              />
                            </div>
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPatchOpen(false)}
                                className="h-8 px-2.5 rounded-md text-xs text-zinc-500"
                              >
                                Hủy
                              </button>
                              <button
                                type="button"
                                onClick={handleBinaryPatch}
                                disabled={patchBusy || !patchHexInput.trim()}
                                className="h-8 px-3 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium disabled:opacity-40"
                              >
                                {patchBusy ? 'Đang ghi...' : 'Ghi đè byte'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <pre className="flex-1 min-h-0 overflow-auto p-3 bg-zinc-50 dark:bg-[#171717] text-zinc-900 dark:text-zinc-100 font-mono text-[11px] leading-relaxed whitespace-pre">
                        {hexBusy ? 'Đang đọc byte...' : hexDump || '(Tệp rỗng)'}
                      </pre>
                    </div>
                  )}

                  {binTab === 'strings' && (
                    <div className="flex-1 min-h-0 flex flex-col">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          fetchStrings(activeFilePath, stringsFilter);
                        }}
                        className="p-2.5 flex gap-1.5 border-b border-zinc-200 dark:border-zinc-800/80 shrink-0"
                      >
                        <input
                          value={stringsFilter}
                          onChange={(e) => setStringsFilter(e.target.value)}
                          placeholder="Lọc chuỗi (vd: http, key, error)..."
                          className="flex-1 h-9 px-2.5 rounded-lg bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none focus:border-zinc-500"
                        />
                        <button
                          type="submit"
                          disabled={stringsBusy}
                          className="h-9 px-3 rounded-lg bg-zinc-200 dark:bg-[#2F2F2F] text-xs font-medium whitespace-nowrap"
                        >
                          {stringsBusy ? '...' : 'Trích'}
                        </button>
                      </form>
                      <div className="flex-1 min-h-0 overflow-auto p-3 bg-zinc-50 dark:bg-[#171717] font-mono text-[11px] space-y-1">
                        {stringsBusy ? (
                          <div className="text-zinc-500 flex items-center gap-2">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Đang trích chuỗi...</span>
                          </div>
                        ) : stringsList.length === 0 ? (
                          <div className="text-zinc-500">Không tìm thấy chuỗi nào.</div>
                        ) : (
                          <>
                            {stringsList.map((line, i) => (
                              <div key={i} className="break-all text-zinc-800 dark:text-zinc-200">
                                {line}
                              </div>
                            ))}
                            {stringsTruncated && (
                              <div className="text-zinc-500 pt-2">Hiển thị tối đa 200 kết quả đầu. Hãy nhập từ khóa lọc.</div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {binTab === 'info' && (
                    <div className="flex-1 min-h-0 overflow-auto p-3.5 space-y-3 text-xs">
                      {infoBusy ? (
                        <div className="flex items-center gap-2 text-zinc-500">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Đang tính SHA-256 và đọc cấu trúc...</span>
                        </div>
                      ) : (
                        <>
                          <div className="space-y-1.5 rounded-xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-800 p-3">
                            <div className="flex justify-between gap-2">
                              <span className="text-zinc-500">Định dạng</span>
                              <span className="font-medium text-right">{fileInfo?.detectedFormat}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-zinc-500">Dung lượng</span>
                              <span className="font-mono tabular-nums">{fileInfo ? formatSize(fileInfo.size) : '—'}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-zinc-500">Entropy (mẫu)</span>
                              <span className="font-mono tabular-nums">{fileInfo?.entropy ?? '—'} / 8</span>
                            </div>
                            <div className="pt-1 border-t border-zinc-200 dark:border-zinc-800">
                              <div className="text-zinc-500 mb-0.5">Nhận diện (file)</div>
                              <div className="font-mono text-[11px] break-words">{fileInfo?.fileCommandOutput || '—'}</div>
                            </div>
                            <div className="pt-1 border-t border-zinc-200 dark:border-zinc-800">
                              <div className="text-zinc-500 mb-0.5">Magic bytes</div>
                              <div className="font-mono text-[11px] break-all">{fileInfo?.magicHex || '—'}</div>
                            </div>
                            {fileInfo?.sha256 && (
                              <div className="pt-1 border-t border-zinc-200 dark:border-zinc-800">
                                <div className="text-zinc-500 mb-0.5">SHA-256</div>
                                <div className="font-mono text-[11px] break-all">{fileInfo.sha256}</div>
                              </div>
                            )}
                          </div>

                          {inspectData?.elfSummary && (
                            <div className="space-y-1">
                              <div className="font-semibold text-zinc-700 dark:text-zinc-300">ELF Header</div>
                              <pre className="p-2.5 rounded-xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-800 font-mono text-[11px] overflow-x-auto whitespace-pre">
                                {inspectData.elfSummary}
                              </pre>
                            </div>
                          )}

                          {inspectData?.sections && (
                            <div className="space-y-1">
                              <div className="font-semibold text-zinc-700 dark:text-zinc-300">Sections</div>
                              <pre className="p-2.5 rounded-xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-800 font-mono text-[10px] overflow-x-auto whitespace-pre">
                                {inspectData.sections}
                              </pre>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              ) : viewerMode === 'large_text' ? (
                /* Streamed Large Text Viewer (>2MB, handles 100MB+ files without freezing) */
                <div className="flex-1 min-h-0 flex flex-col">
                  <div className="p-2.5 space-y-2 bg-zinc-50 dark:bg-[#171717] border-b border-zinc-200 dark:border-zinc-800/80 shrink-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                      <span>
                        Tệp lớn {fileInfo ? formatSize(fileInfo.size) : ''} · đọc theo dòng
                      </span>
                      <span>
                        Dòng {largeStartLine}–{largeStartLine + LARGE_PAGE_LINES - 1}
                      </span>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        fetchLargeRange(activeFilePath, Math.max(1, parseInt(largeJumpInput, 10) || 1));
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <button
                        type="button"
                        disabled={largeStartLine <= 1}
                        onClick={() => fetchLargeRange(activeFilePath, Math.max(1, largeStartLine - LARGE_PAGE_LINES))}
                        aria-label="Trang dòng trước"
                        className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center disabled:opacity-40"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        value={largeJumpInput}
                        onChange={(e) => setLargeJumpInput(e.target.value)}
                        placeholder="Dòng bắt đầu"
                        className="flex-1 h-9 px-2.5 rounded-lg bg-white dark:bg-[#212121] border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                      />
                      <button
                        type="submit"
                        className="h-9 px-2.5 rounded-lg bg-zinc-200 dark:bg-[#2F2F2F] text-xs font-medium whitespace-nowrap"
                      >
                        Tới dòng
                      </button>
                      <button
                        type="button"
                        disabled={!largeTruncated}
                        onClick={() => fetchLargeRange(activeFilePath, largeStartLine + LARGE_PAGE_LINES)}
                        aria-label="Trang dòng sau"
                        className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center disabled:opacity-40"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </form>

                    {largePatchOpen && (
                      <div className="p-2.5 rounded-lg bg-white dark:bg-[#212121] border border-zinc-200 dark:border-zinc-700 space-y-2">
                        <input
                          value={largeSearch}
                          onChange={(e) => setLargeSearch(e.target.value)}
                          placeholder="Chuỗi cần tìm..."
                          className="w-full h-9 px-2.5 rounded-md bg-zinc-50 dark:bg-[#171717] border border-zinc-300 dark:border-zinc-700 text-xs font-mono"
                        />
                        <input
                          value={largeReplace}
                          onChange={(e) => setLargeReplace(e.target.value)}
                          placeholder="Thay bằng..."
                          className="w-full h-9 px-2.5 rounded-md bg-zinc-50 dark:bg-[#171717] border border-zinc-300 dark:border-zinc-700 text-xs font-mono"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                            <input
                              type="checkbox"
                              checked={largeReplaceAll}
                              onChange={(e) => setLargeReplaceAll(e.target.checked)}
                            />
                            Thay tất cả
                          </label>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setLargePatchOpen(false)}
                              className="h-8 px-2 text-xs text-zinc-500"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              onClick={handleLargePatch}
                              disabled={largePatchBusy || !largeSearch}
                              className="h-8 px-3 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium disabled:opacity-40"
                            >
                              {largePatchBusy ? 'Đang sửa...' : 'Áp dụng'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <pre className="flex-1 min-h-0 overflow-auto p-3.5 bg-zinc-50 dark:bg-[#171717] text-zinc-900 dark:text-zinc-100 font-mono text-xs leading-relaxed whitespace-pre">
                    {editorContent}
                  </pre>
                </div>
              ) : (
                /* Direct Text / Code Editor */
                <textarea
                  value={editorContent}
                  onChange={(e) => {
                    setEditorContent(e.target.value);
                    setEditorDirty(true);
                  }}
                  spellCheck={false}
                  className="flex-1 min-h-0 w-full p-3.5 bg-zinc-50 dark:bg-[#171717] text-zinc-900 dark:text-zinc-100 font-mono text-xs leading-relaxed resize-none focus:outline-none"
                />
              )}

              {runOutput && (
                <div className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100 max-h-56 overflow-auto shrink-0 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400 tabular-nums">
                    <span>
                      {runOutput.language} · mã thoát {runOutput.exitCode ?? '—'} · {runOutput.durationMs}ms
                    </span>
                    <button
                      type="button"
                      onClick={() => setRunOutput(null)}
                      className="text-zinc-400 hover:text-white"
                    >
                      Đóng
                    </button>
                  </div>
                  {runOutput.stdout && (
                    <pre className="text-xs font-mono text-emerald-300 whitespace-pre-wrap m-0">{runOutput.stdout}</pre>
                  )}
                  {runOutput.stderr && (
                    <pre className="text-xs font-mono text-rose-300 whitespace-pre-wrap m-0">{runOutput.stderr}</pre>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Workspace Explorer */
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="p-3 space-y-2 border-b border-zinc-200/80 dark:border-zinc-800/70 shrink-0">
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <span className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                    {localFolderName ? `Thiết bị: ${localFolderName}` : `Thư mục: ${rootName}/`}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={onPickLocalFolder}
                    className="min-h-[38px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-[#2F2F2F] hover:border-zinc-400 dark:hover:border-zinc-500 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-300" />
                    <span>Gắn thư mục</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => importInputRef.current?.click()}
                    className="min-h-[38px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-[#2F2F2F] hover:border-zinc-400 dark:hover:border-zinc-500 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-300" />
                    <span>Nhập tệp</span>
                  </button>
                  <input
                    ref={importInputRef}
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
                  <button
                    type="button"
                    onClick={() => setNewFileOpen((v) => !v)}
                    className="min-h-[38px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-[#2F2F2F] hover:border-zinc-400 dark:hover:border-zinc-500 text-xs font-medium flex items-center gap-1 whitespace-nowrap transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tệp mới</span>
                  </button>
                </div>

                {newFileOpen && (
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      autoFocus
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleCreateFile();
                      }}
                      placeholder="ví dụ: scripts/app.py"
                      className="flex-1 h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#171717] text-xs font-mono focus:outline-none focus:border-zinc-500"
                    />
                    <button
                      type="button"
                      onClick={handleCreateFile}
                      className="h-9 px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium whitespace-nowrap"
                    >
                      Tạo
                    </button>
                  </div>
                )}

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Lọc tệp..."
                    className="w-full h-9 pl-8 pr-2.5 rounded-lg bg-zinc-100 dark:bg-[#171717] text-xs focus:outline-none focus:ring-1 focus:ring-zinc-500"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/50">
                {filteredFiles.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-8 px-4">Không tìm thấy tệp nào.</p>
                ) : (
                  filteredFiles.map((entry) => {
                    const depth = entry.path.split('/').length - 1;
                    return (
                      <div
                        key={entry.path}
                        className="flex items-center justify-between gap-2 px-3 min-h-[46px] hover:bg-zinc-50 dark:hover:bg-[#2A2A2A] transition-colors"
                        style={{ paddingLeft: `${12 + Math.min(depth, 4) * 14}px` }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (entry.type === 'file') onSelectFile(entry.path);
                          }}
                          className="flex-1 min-w-0 flex items-center gap-2.5 text-left py-2"
                        >
                          {renderFileIcon(entry)}
                          <span className="text-xs font-mono truncate text-zinc-800 dark:text-zinc-200">
                            {entry.name}
                          </span>
                        </button>
                        {entry.type === 'file' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] text-zinc-400 tabular-nums">
                              {formatSize(entry.size)}
                            </span>
                            {!compact && (
                              <button
                                type="button"
                                onClick={() => handleDeleteFile(entry.path)}
                                aria-label={`Xóa ${entry.path}`}
                                className="p-1.5 rounded text-zinc-400 hover:text-rose-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Real Git Sync View */
        <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
          <div className="space-y-1">
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Nhánh hiện tại</div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <GitBranch className="w-4 h-4 text-zinc-500 dark:text-zinc-300" />
                <span className="font-mono">{gitStatus?.branch || 'main'}</span>
              </div>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {gitStatus?.clean ? 'Không có thay đổi' : `${gitStatus?.changes.length ?? 0} tệp thay đổi`}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">Tệp &gt; 50 MB được tự động bỏ qua khi auto-commit Git.</p>
          </div>

          <div className="space-y-2">
            <input
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              placeholder="Thông điệp commit (ví dụ: feat: thêm API mới)"
              className="w-full h-10 px-3 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#171717] text-xs focus:outline-none focus:border-zinc-500"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleGitCommit}
                disabled={gitBusy || Boolean(gitStatus?.clean)}
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 disabled:bg-zinc-200 dark:disabled:bg-zinc-800 disabled:text-zinc-500 text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <GitCommitHorizontal className="w-4 h-4" />
                <span>Commit thay đổi</span>
              </button>
              <button
                type="button"
                onClick={() => handleLoadDiff()}
                className="min-h-[42px] px-3 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-medium whitespace-nowrap hover:bg-zinc-100 dark:hover:bg-[#2F2F2F]"
              >
                Xem Diff
              </button>
            </div>
          </div>

          {gitStatus && gitStatus.changes.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Tệp chưa commit</div>
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800/80 overflow-hidden">
                {gitStatus.changes.map((c) => (
                  <div key={`${c.status}_${c.path}`} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <button
                      type="button"
                      onClick={() => handleLoadDiff(c.path)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    >
                      <span className="font-mono text-amber-600 dark:text-amber-400 w-5 shrink-0">{c.status}</span>
                      <span className="font-mono truncate">{c.path}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRevert(c.path)}
                      aria-label={`Khôi phục ${c.path}`}
                      className="p-1.5 text-zinc-400 hover:text-rose-500 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {gitDiff && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">Diff: {diffTarget}</span>
                <button type="button" onClick={() => setGitDiff('')} className="text-zinc-500 hover:text-zinc-200">
                  Ẩn
                </button>
              </div>
              <pre className="max-h-60 overflow-auto rounded-xl bg-zinc-950 p-3 text-[11px] font-mono leading-relaxed">
                {gitDiff.split('\n').map((line, idx) => {
                  const color =
                    line.startsWith('+') && !line.startsWith('+++')
                      ? 'text-emerald-400'
                      : line.startsWith('-') && !line.startsWith('---')
                      ? 'text-rose-400'
                      : line.startsWith('@@')
                      ? 'text-sky-400'
                      : 'text-zinc-300';
                  return (
                    <div key={idx} className={color}>
                      {line}
                    </div>
                  );
                })}
              </pre>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
            <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Kho Git từ xa (Origin)</div>
            <div className="flex gap-1.5">
              <input
                value={remoteInput}
                onChange={(e) => setRemoteInput(e.target.value)}
                placeholder="https://github.com/user/repo.git"
                className="flex-1 h-10 px-3 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#171717] text-xs font-mono focus:outline-none focus:border-zinc-500"
              />
              <button
                type="button"
                onClick={handleSaveRemote}
                disabled={gitBusy}
                className="h-10 px-3 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-medium whitespace-nowrap hover:bg-zinc-100 dark:hover:bg-[#2F2F2F]"
              >
                Lưu
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleRemoteSync('pull')}
                disabled={gitBusy || !gitStatus?.remoteUrl}
                className="flex-1 min-h-[40px] rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>Pull</span>
              </button>
              <button
                type="button"
                onClick={() => handleRemoteSync('push')}
                disabled={gitBusy || !gitStatus?.remoteUrl}
                className="flex-1 min-h-[40px] rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                <span>Push</span>
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800/80">
            <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Lịch sử commit gần đây</div>
            {gitStatus?.commits && gitStatus.commits.length > 0 ? (
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {gitStatus.commits.map((cm) => (
                  <div key={cm.hash} className="py-2.5 space-y-0.5">
                    <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">{cm.message}</div>
                    <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                      {cm.hash} · {cm.author} · {cm.date}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">Chưa có bản commit nào.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
