// Direct device folder access via File System Access API (when supported outside restricted iframes)
// Mirrors files straight to/from the user's real local directory with zero export dialogs.

export interface LocalDirPickerWindow extends Window {
  showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as LocalDirPickerWindow).showDirectoryPicker === 'function';
}

export async function pickLocalDirectory(): Promise<FileSystemDirectoryHandle> {
  const win = window as LocalDirPickerWindow;
  if (!win.showDirectoryPicker) {
    throw new Error('Trình duyệt hiện tại không hỗ trợ chọn thư mục trực tiếp. Vui lòng dùng nút "Nhập thư mục" bên cạnh.');
  }
  return win.showDirectoryPicker({ mode: 'readwrite' });
}

export async function readAllFromDirectoryHandle(
  handle: FileSystemDirectoryHandle,
  maxFiles = 80
): Promise<Array<{ path: string; content: string }>> {
  const results: Array<{ path: string; content: string }> = [];
  const skipDirs = new Set(['.git', 'node_modules', '__pycache__', 'dist', '.next', '.venv']);

  const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    if (results.length >= maxFiles) return;
    const iterable = dir as unknown as AsyncIterable<[string, FileSystemHandle]>;
    for await (const [name, entry] of iterable) {
      if (results.length >= maxFiles) break;
      if (entry.kind === 'directory') {
        if (skipDirs.has(name)) continue;
        await walk(entry as FileSystemDirectoryHandle, prefix ? `${prefix}/${name}` : name);
      } else {
        try {
          const file = await (entry as FileSystemFileHandle).getFile();
          if (file.size > 350_000) continue;
          const text = await file.text();
          if (text.includes('\0')) continue;
          results.push({ path: prefix ? `${prefix}/${name}` : name, content: text });
        } catch {
          continue;
        }
      }
    }
  };

  await walk(handle, '');
  return results;
}

export async function writeFileToDirectoryHandle(
  root: FileSystemDirectoryHandle,
  relPath: string,
  content: string
): Promise<void> {
  const parts = relPath.split('/').filter((p) => p && p !== '.');
  if (parts.length === 0) return;
  let dir = root;
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create: true });
  }
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function readFilesFromFileList(
  fileList: FileList,
  maxFiles = 100
): Promise<Array<{ path: string; content: string }>> {
  const skipSegments = ['/node_modules/', '/.git/', '/__pycache__/', '/dist/', '/.venv/'];
  const out: Array<{ path: string; content: string }> = [];

  for (let i = 0; i < fileList.length && out.length < maxFiles; i++) {
    const file = fileList[i];
    const rawPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    // Strip top-level chosen folder name so files land neatly inside workspace root
    const parts = rawPath.split('/').filter(Boolean);
    const relPath = parts.length > 1 ? parts.slice(1).join('/') : parts[0];
    if (!relPath) continue;
    const check = `/${relPath}/`;
    if (skipSegments.some((s) => check.includes(s))) continue;
    if (file.size > 400_000) continue;
    try {
      const content = await file.text();
      if (content.includes('\0')) continue;
      out.push({ path: relPath, content });
    } catch {
      continue;
    }
  }
  return out;
}
