import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveSafePath, WORKSPACE_ROOT } from './workspace.ts';

const execFileAsync = promisify(execFile);

const MAX_HEX_CHUNK = 16 * 1024; // 16 KB per hex read
const MAX_ZIP_EXTRACT_BYTES = 500 * 1024 * 1024; // 500 MB safety ceiling
const MAX_ZIP_ENTRIES = 5000;

function minimalEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: WORKSPACE_ROOT,
    LANG: 'en_US.UTF-8',
    PYTHONIOENCODING: 'utf-8',
  };
}

function formatHexDump(buffer: Buffer, baseOffset: number): string {
  const lines: string[] = [];
  for (let i = 0; i < buffer.length; i += 16) {
    const slice = buffer.subarray(i, i + 16);
    const offsetStr = (baseOffset + i).toString(16).padStart(8, '0');
    const hexParts: string[] = [];
    let ascii = '';
    for (let j = 0; j < 16; j++) {
      if (j < slice.length) {
        const b = slice[j];
        hexParts.push(b.toString(16).padStart(2, '0'));
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
      } else {
        hexParts.push('  ');
      }
    }
    const leftHex = hexParts.slice(0, 8).join(' ');
    const rightHex = hexParts.slice(8).join(' ');
    lines.push(`${offsetStr}  ${leftHex}  ${rightHex}  |${ascii}|`);
  }
  return lines.join('\n');
}

function isProbablyBinaryBuffer(sample: Buffer): boolean {
  if (sample.length === 0) return false;
  let nonPrintable = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 0) return true;
    if (b < 7 || (b > 14 && b < 32)) nonPrintable++;
  }
  return nonPrintable / sample.length > 0.2;
}

function computeEntropy(sample: Buffer): number {
  if (sample.length === 0) return 0;
  const freq = new Uint32Array(256);
  for (let i = 0; i < sample.length; i++) {
    freq[sample[i]]++;
  }
  let entropy = 0;
  const len = sample.length;
  for (let i = 0; i < 256; i++) {
    if (freq[i] === 0) continue;
    const p = freq[i] / len;
    entropy -= p * Math.log2(p);
  }
  return Math.round(entropy * 1000) / 1000;
}

function streamSha256(absPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(absPath, { highWaterMark: 1024 * 1024 });
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex')));
    rs.on('error', reject);
  });
}

function sniffMagicFormat(head: Buffer): string {
  if (head.length >= 4) {
    if (head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46) return 'ELF binary';
    if (head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07)) return 'ZIP archive (ZIP/APK/JAR/DOCX/WHL)';
    if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return 'PDF document';
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'PNG image';
    if (head[0] === 0x1f && head[1] === 0x8b) return 'GZIP archive';
    if (head[0] === 0x64 && head[1] === 0x65 && head[2] === 0x78 && head[3] === 0x0a) return 'Android DEX bytecode';
    if (head[0] === 0xca && head[1] === 0xfe && head[2] === 0xba && head[3] === 0xbe) return 'Java Class / Mach-O Universal';
    if (head[0] === 0xfe && head[1] === 0xed && head[2] === 0xfa && (head[3] === 0xce || head[3] === 0xcf)) return 'Mach-O binary';
    if (head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d) return 'WebAssembly (WASM)';
  }
  if (head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a) return 'PE/COFF executable (EXE/DLL)';
  if (head.length >= 16 && head.subarray(0, 15).toString('ascii') === 'SQLite format 3') return 'SQLite 3 database';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'JPEG image';
  return isProbablyBinaryBuffer(head) ? 'Binary data' : 'Text / Source file';
}

export async function getFileInfo(relPath: string, includeHash = true): Promise<{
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
}> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy tệp: ${relPath}`);
  }
  const stat = fs.statSync(absPath);
  if (stat.isDirectory()) {
    throw new Error(`"${safeRel}" là thư mục.`);
  }

  // Sample first 64KB + middle + end for entropy without loading 100MB into memory
  const sampleSize = Math.min(stat.size, 65_536);
  const fd = fs.openSync(absPath, 'r');
  let head: Buffer;
  let entropySample: Buffer;
  try {
    head = Buffer.alloc(Math.min(stat.size, 8192));
    if (head.length > 0) fs.readSync(fd, head, 0, head.length, 0);

    entropySample = Buffer.alloc(sampleSize);
    if (sampleSize > 0) {
      const startOff = stat.size > sampleSize ? Math.floor(stat.size / 3) : 0;
      fs.readSync(fd, entropySample, 0, sampleSize, startOff);
    }
  } finally {
    fs.closeSync(fd);
  }

  const isBinary = isProbablyBinaryBuffer(head);
  const detectedFormat = sniffMagicFormat(head);
  const ext = path.extname(safeRel).toLowerCase();
  const isZipLike =
    detectedFormat.startsWith('ZIP archive') ||
    ['.zip', '.apk', '.jar', '.whl', '.docx', '.xlsx', '.pptx', '.epub'].includes(ext);

  let fileCommandOutput = '';
  try {
    const res = await execFileAsync('file', ['-b', '--', absPath], {
      timeout: 5000,
      env: minimalEnv(),
    });
    fileCommandOutput = res.stdout.trim();
  } catch {
    fileCommandOutput = detectedFormat;
  }

  let sha256: string | undefined;
  if (includeHash && stat.size <= 512 * 1024 * 1024) {
    sha256 = await streamSha256(absPath);
  }

  return {
    path: safeRel,
    size: stat.size,
    sizeMB: Math.round((stat.size / (1024 * 1024)) * 1000) / 1000,
    modifiedAt: stat.mtimeMs,
    isBinary,
    isZipLike,
    detectedFormat,
    fileCommandOutput,
    entropy: computeEntropy(entropySample),
    sha256,
    magicHex: head.subarray(0, 32).toString('hex').match(/.{1,2}/g)?.join(' ') ?? '',
  };
}

export function readHexRange(
  relPath: string,
  offset = 0,
  length = 512
): {
  path: string;
  fileSize: number;
  offset: number;
  length: number;
  hexDump: string;
  rawHex: string;
} {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy tệp: ${relPath}`);
  }
  const stat = fs.statSync(absPath);
  if (stat.isDirectory()) throw new Error(`"${safeRel}" là thư mục.`);

  const safeOffset = Math.max(0, Math.min(stat.size, Math.floor(offset)));
  const safeLen = Math.max(0, Math.min(MAX_HEX_CHUNK, Math.floor(length), stat.size - safeOffset));
  const buf = Buffer.alloc(safeLen);

  const fd = fs.openSync(absPath, 'r');
  try {
    if (safeLen > 0) fs.readSync(fd, buf, 0, safeLen, safeOffset);
  } finally {
    fs.closeSync(fd);
  }

  return {
    path: safeRel,
    fileSize: stat.size,
    offset: safeOffset,
    length: safeLen,
    hexDump: formatHexDump(buf, safeOffset),
    rawHex: buf.toString('hex'),
  };
}

export function patchBinaryBytes(
  relPath: string,
  offset: number,
  hexBytes: string
): {
  path: string;
  offset: number;
  bytesWritten: number;
  beforeHex: string;
  afterHex: string;
  fileSize: number;
} {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy tệp: ${relPath}`);
  }
  const stat = fs.statSync(absPath);
  if (stat.isDirectory()) throw new Error(`"${safeRel}" là thư mục.`);

  const cleanedHex = hexBytes.replace(/[^0-9a-fA-F]/g, '');
  if (!cleanedHex || cleanedHex.length % 2 !== 0) {
    throw new Error('Chuỗi hex không hợp lệ (cần số lượng ký tự hex chẵn, ví dụ: "90 90 90").');
  }
  if (cleanedHex.length > 64 * 1024) {
    throw new Error('Mỗi lần vá nhị phân tối đa 32KB để đảm bảo an toàn.');
  }

  const patchBuf = Buffer.from(cleanedHex, 'hex');
  const safeOffset = Math.floor(offset);
  if (safeOffset < 0 || safeOffset > stat.size) {
    throw new Error(`Offset vượt phạm vi tệp (0..${stat.size}).`);
  }

  const fd = fs.openSync(absPath, 'r+');
  let beforeHex = '';
  try {
    const readLen = Math.min(patchBuf.length, Math.max(0, stat.size - safeOffset));
    if (readLen > 0) {
      const before = Buffer.alloc(readLen);
      fs.readSync(fd, before, 0, readLen, safeOffset);
      beforeHex = before.toString('hex').match(/.{1,2}/g)?.join(' ') ?? '';
    }
    fs.writeSync(fd, patchBuf, 0, patchBuf.length, safeOffset);
  } finally {
    fs.closeSync(fd);
  }

  const newStat = fs.statSync(absPath);
  return {
    path: safeRel,
    offset: safeOffset,
    bytesWritten: patchBuf.length,
    beforeHex,
    afterHex: patchBuf.toString('hex').match(/.{1,2}/g)?.join(' ') ?? '',
    fileSize: newStat.size,
  };
}

export async function searchBinaryPattern(
  relPath: string,
  pattern: string,
  isHex = false,
  maxHits = 50
): Promise<{
  path: string;
  fileSize: number;
  count: number;
  hits: Array<{ offset: number; offsetHex: string; context: string }>;
}> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy tệp: ${relPath}`);
  }
  const stat = fs.statSync(absPath);
  if (stat.isDirectory()) throw new Error(`"${safeRel}" là thư mục.`);

  let needle: Buffer;
  if (isHex) {
    const cleaned = pattern.replace(/[^0-9a-fA-F]/g, '');
    if (!cleaned || cleaned.length % 2 !== 0) {
      throw new Error('Mẫu hex không hợp lệ.');
    }
    needle = Buffer.from(cleaned, 'hex');
  } else {
    if (!pattern) throw new Error('Thiếu chuỗi cần tìm.');
    needle = Buffer.from(pattern, 'utf8');
  }

  const CHUNK_SIZE = 4 * 1024 * 1024;
  const overlap = Math.max(needle.length - 1, 0);
  const hits: Array<{ offset: number; offsetHex: string; context: string }> = [];

  const fd = fs.openSync(absPath, 'r');
  try {
    let pos = 0;
    let carry = Buffer.alloc(0);
    const readBuf = Buffer.alloc(CHUNK_SIZE);

    while (pos < stat.size && hits.length < maxHits) {
      const toRead = Math.min(CHUNK_SIZE, stat.size - pos);
      const bytesRead = fs.readSync(fd, readBuf, 0, toRead, pos);
      if (bytesRead <= 0) break;

      const chunk = carry.length > 0 ? Buffer.concat([carry, readBuf.subarray(0, bytesRead)]) : readBuf.subarray(0, bytesRead);
      const chunkBase = pos - carry.length;

      let searchFrom = 0;
      while (hits.length < maxHits) {
        const idx = chunk.indexOf(needle, searchFrom);
        if (idx === -1) break;
        const absOff = chunkBase + idx;
        const ctxStart = Math.max(0, idx - 16);
        const ctxEnd = Math.min(chunk.length, idx + needle.length + 16);
        const ctxSlice = chunk.subarray(ctxStart, ctxEnd);
        let ctx = '';
        for (let i = 0; i < ctxSlice.length; i++) {
          const b = ctxSlice[i];
          ctx += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
        }
        hits.push({
          offset: absOff,
          offsetHex: `0x${absOff.toString(16)}`,
          context: ctx,
        });
        searchFrom = idx + Math.max(1, needle.length);
      }

      carry = overlap > 0 ? Buffer.from(chunk.subarray(Math.max(0, chunk.length - overlap))) : Buffer.alloc(0);
      pos += bytesRead;
    }
  } finally {
    fs.closeSync(fd);
  }

  return { path: safeRel, fileSize: stat.size, count: hits.length, hits };
}

export function extractBinaryStrings(
  relPath: string,
  opts?: { minLen?: number; filter?: string; maxResults?: number }
): Promise<{ path: string; count: number; truncated: boolean; strings: string[] }> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    return Promise.reject(new Error(`Không tìm thấy tệp: ${relPath}`));
  }
  const minLen = Math.max(3, Math.min(64, Math.floor(opts?.minLen ?? 5)));
  const maxResults = Math.max(10, Math.min(500, Math.floor(opts?.maxResults ?? 150)));
  const filterLower = opts?.filter ? opts.filter.toLowerCase() : '';

  return new Promise((resolve, reject) => {
    const child = spawn('strings', ['-t', 'x', '-n', String(minLen), '--', absPath], {
      env: minimalEnv(),
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const out: string[] = [];
    let remainder = '';
    let truncated = false;
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      truncated = true;
      child.kill('SIGKILL');
    }, 15_000);

    child.stdout.on('data', (chunk: Buffer) => {
      if (out.length >= maxResults) {
        truncated = true;
        child.kill('SIGKILL');
        return;
      }
      const text = remainder + chunk.toString('utf8');
      const lines = text.split('\n');
      remainder = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (filterLower && !trimmed.toLowerCase().includes(filterLower)) continue;
        out.push(trimmed.slice(0, 260));
        if (out.length >= maxResults) {
          truncated = true;
          child.kill('SIGKILL');
          break;
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (remainder.trim() && out.length < maxResults) {
        if (!filterLower || remainder.toLowerCase().includes(filterLower)) {
          out.push(remainder.trim().slice(0, 260));
        }
      }
      resolve({ path: safeRel, count: out.length, truncated, strings: out });
    };

    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(new Error(stderr || err.message));
    });
    child.on('close', done);
  });
}

export async function inspectBinaryStructure(relPath: string): Promise<{
  info: Awaited<ReturnType<typeof getFileInfo>>;
  elfSummary?: string;
  sections?: string;
  symbolsPreview?: string;
}> {
  const info = await getFileInfo(relPath, true);
  const { absPath } = resolveSafePath(relPath);
  const result: Awaited<ReturnType<typeof inspectBinaryStructure>> = { info };

  if (info.detectedFormat.includes('ELF')) {
    try {
      const h = await execFileAsync('readelf', ['-h', '--', absPath], {
        timeout: 8000,
        maxBuffer: 256 * 1024,
        env: minimalEnv(),
      });
      result.elfSummary = h.stdout.trim();
    } catch {
      // skip
    }
    try {
      const sec = await execFileAsync('readelf', ['-S', '-W', '--', absPath], {
        timeout: 8000,
        maxBuffer: 256 * 1024,
        env: minimalEnv(),
      });
      result.sections = sec.stdout.trim().slice(0, 10_000);
    } catch {
      // skip
    }
    try {
      const sym = await execFileAsync('readelf', ['-s', '-W', '--', absPath], {
        timeout: 8000,
        maxBuffer: 256 * 1024,
        env: minimalEnv(),
      });
      result.symbolsPreview = sym.stdout.trim().slice(0, 8_000);
    } catch {
      // skip
    }
  }
  return result;
}

export async function disassembleBinary(
  relPath: string,
  opts?: { section?: string; startAddress?: string; stopAddress?: string }
): Promise<{ path: string; output: string; truncated: boolean }> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy tệp: ${relPath}`);
  }
  const args = ['-d'];
  if (opts?.section && /^[.a-zA-Z0-9_-]+$/.test(opts.section)) {
    args.push('-j', opts.section);
  }
  if (opts?.startAddress && /^0x[0-9a-fA-F]+$/.test(opts.startAddress)) {
    args.push(`--start-address=${opts.startAddress}`);
  }
  if (opts?.stopAddress && /^0x[0-9a-fA-F]+$/.test(opts.stopAddress)) {
    args.push(`--stop-address=${opts.stopAddress}`);
  }
  args.push('--', absPath);

  const res = await execFileAsync('objdump', args, {
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
    env: minimalEnv(),
  });
  const text = res.stdout || res.stderr || '';
  const maxLen = 24_000;
  return {
    path: safeRel,
    output: text.slice(0, maxLen),
    truncated: text.length > maxLen,
  };
}

// ===== SAFE PYTHON-POWERED ZIP ARCHIVE ENGINE (handles multi-100MB archives cleanly) =====
async function runZipPython(script: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  let stdout = '';
  let stderr = '';
  try {
    const res = await execFileAsync('python3', ['-c', script, JSON.stringify(payload)], {
      cwd: WORKSPACE_ROOT,
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
      env: minimalEnv(),
    });
    stdout = res.stdout;
    stderr = res.stderr;
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    const errText = (e.stderr || e.stdout || e.message || '').trim();
    const lastLine = errText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .pop();
    throw new Error(lastLine || 'Không thể xử lý tệp ZIP.');
  }
  if (!stdout.trim()) {
    throw new Error(stderr.trim() || 'Không nhận được kết quả xử lý ZIP.');
  }
  const parsed = JSON.parse(stdout) as Record<string, unknown>;
  if (parsed.error) throw new Error(String(parsed.error));
  return parsed;
}

export async function zipListEntries(relPath: string, filter = ''): Promise<{
  path: string;
  totalEntries: number;
  totalUncompressed: number;
  entries: Array<{
    name: string;
    size: number;
    compressedSize: number;
    isDir: boolean;
    encrypted: boolean;
    crc: string;
  }>;
}> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) throw new Error(`Không tìm thấy tệp ZIP: ${relPath}`);

  const script = `
import json, sys, zipfile
p = json.loads(sys.argv[1])
flt = p.get("filter", "").lower()
with zipfile.ZipFile(p["path"], "r") as zf:
    infos = zf.infolist()
    total_size = sum(i.file_size for i in infos)
    out = []
    for i in infos:
        if flt and flt not in i.filename.lower():
            continue
        out.append({
            "name": i.filename,
            "size": i.file_size,
            "compressedSize": i.compress_size,
            "isDir": i.is_dir(),
            "encrypted": bool(i.flag_bits & 0x1),
            "crc": format(i.CRC, "08x"),
        })
        if len(out) >= 500:
            break
    print(json.dumps({"totalEntries": len(infos), "totalUncompressed": total_size, "entries": out}))
`;
  const data = await runZipPython(script, { path: absPath, filter });
  return {
    path: safeRel,
    totalEntries: Number(data.totalEntries ?? 0),
    totalUncompressed: Number(data.totalUncompressed ?? 0),
    entries: (data.entries as Array<{ name: string; size: number; compressedSize: number; isDir: boolean; encrypted: boolean; crc: string }>) ?? [],
  };
}

export async function zipReadEntry(
  relPath: string,
  entryName: string,
  opts?: { startLine?: number; endLine?: number; offset?: number; length?: number }
): Promise<{
  zipPath: string;
  entry: string;
  size: number;
  isBinary: boolean;
  content?: string;
  hexDump?: string;
  totalLines?: number;
  truncated?: boolean;
}> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) throw new Error(`Không tìm thấy tệp ZIP: ${relPath}`);

  const script = `
import json, sys, zipfile, base64
p = json.loads(sys.argv[1])
with zipfile.ZipFile(p["path"], "r") as zf:
    info = zf.getinfo(p["entry"])
    with zf.open(info, "r") as f:
        sample = f.read(4096)
    is_bin = (b"\\x00" in sample) or (len(sample) > 0 and sum(1 for b in sample if b < 7 or (14 < b < 32)) / len(sample) > 0.2)
    if is_bin:
        off = max(0, int(p.get("offset") or 0))
        ln = max(1, min(16384, int(p.get("length") or 512)))
        with zf.open(info, "r") as f:
            if off > 0:
                f.read(off)
            chunk = f.read(ln)
        print(json.dumps({"size": info.file_size, "isBinary": True, "offset": off, "b64": base64.b64encode(chunk).decode("ascii")}))
    else:
        start_l = max(1, int(p.get("startLine") or 1))
        end_l = int(p.get("endLine") or 300)
        if end_l < start_l:
            end_l = start_l + 200
        collected = []
        total = 0
        char_count = 0
        trunc = False
        with zf.open(info, "r") as f:
            for raw in f:
                total += 1
                if start_l <= total <= end_l:
                    line = raw.decode("utf-8", errors="replace").rstrip("\\r\\n")
                    if char_count + len(line) > 80000:
                        trunc = True
                        break
                    collected.append(line)
                    char_count += len(line) + 1
        print(json.dumps({"size": info.file_size, "isBinary": False, "content": "\\n".join(collected), "totalLines": total, "truncated": trunc}))
`;
  const data = await runZipPython(script, {
    path: absPath,
    entry: entryName,
    startLine: opts?.startLine,
    endLine: opts?.endLine,
    offset: opts?.offset,
    length: opts?.length,
  });

  if (data.isBinary) {
    const buf = Buffer.from(String(data.b64 ?? ''), 'base64');
    const off = Number(data.offset ?? 0);
    return {
      zipPath: safeRel,
      entry: entryName,
      size: Number(data.size ?? 0),
      isBinary: true,
      hexDump: formatHexDump(buf, off),
    };
  }

  return {
    zipPath: safeRel,
    entry: entryName,
    size: Number(data.size ?? 0),
    isBinary: false,
    content: String(data.content ?? ''),
    totalLines: Number(data.totalLines ?? 0),
    truncated: Boolean(data.truncated),
  };
}

export async function zipExtractSafe(
  relPath: string,
  destRelDir?: string,
  onlyEntries?: string[]
): Promise<{ zipPath: string; destDir: string; extractedCount: number; totalBytes: number }> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) throw new Error(`Không tìm thấy tệp ZIP: ${relPath}`);

  const baseName = path.basename(safeRel, path.extname(safeRel)) || 'extracted';
  const targetRel = destRelDir ? destRelDir : `extracted/${baseName}`;
  const { absPath: destAbs, relPath: safeDestRel } = resolveSafePath(targetRel);
  fs.mkdirSync(destAbs, { recursive: true });

  const script = `
import json, os, sys, zipfile
p = json.loads(sys.argv[1])
dest = os.path.realpath(p["dest"])
only = set(p.get("only") or [])
max_bytes = p["maxBytes"]
max_entries = p["maxEntries"]
extracted = 0
total = 0
with zipfile.ZipFile(p["zipPath"], "r") as zf:
    for info in zf.infolist():
        if only and info.filename not in only:
            continue
        if extracted >= max_entries:
            raise ValueError("Vuot gioi han so luong tep giai nen an toan.")
        norm = os.path.normpath(info.filename).replace("\\\\", "/")
        if norm.startswith("/") or norm == ".." or norm.startswith("../"):
            raise ValueError(f"Chan Zip Slip khong an toan: {info.filename}")
        target = os.path.realpath(os.path.join(dest, norm))
        if target != dest and not target.startswith(dest + os.sep):
            raise ValueError(f"Chan Zip Slip ngoai thu muc dich: {info.filename}")
        if info.is_dir():
            os.makedirs(target, exist_ok=True)
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with zf.open(info, "r") as src, open(target, "wb") as dst:
            while True:
                chunk = src.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise ValueError("Vuot gioi han dung luong giai nen an toan (500MB).")
                dst.write(chunk)
        extracted += 1
print(json.dumps({"extractedCount": extracted, "totalBytes": total}))
`;
  const data = await runZipPython(script, {
    zipPath: absPath,
    dest: destAbs,
    only: onlyEntries ?? [],
    maxBytes: MAX_ZIP_EXTRACT_BYTES,
    maxEntries: MAX_ZIP_ENTRIES,
  });

  return {
    zipPath: safeRel,
    destDir: safeDestRel,
    extractedCount: Number(data.extractedCount ?? 0),
    totalBytes: Number(data.totalBytes ?? 0),
  };
}

export async function zipUpdateEntry(
  relPath: string,
  entryName: string,
  content: string,
  isBase64 = false
): Promise<{ zipPath: string; entry: string; updatedBytes: number }> {
  const { absPath, relPath: safeRel } = resolveSafePath(relPath);
  if (!safeRel || !fs.existsSync(absPath)) throw new Error(`Không tìm thấy tệp ZIP: ${relPath}`);
  const cleanEntry = entryName.replaceAll('\\', '/').replace(/^\/+/, '');
  if (!cleanEntry || cleanEntry.includes('../') || cleanEntry === '..') {
    throw new Error('Tên mục trong ZIP không hợp lệ.');
  }

  const tmpZip = path.join(path.dirname(absPath), `.zip_tmp_${Date.now()}_${Math.random().toString(36).slice(2)}.zip`);
  const payloadFile = path.join(os.tmpdir(), `codedock_zip_entry_${Date.now()}.bin`);
  const newBuf = isBase64 ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
  fs.writeFileSync(payloadFile, newBuf);

  const script = `
import json, os, sys, zipfile
p = json.loads(sys.argv[1])
replaced = False
with zipfile.ZipFile(p["src"], "r") as zin, zipfile.ZipFile(p["tmp"], "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if item.filename == p["entry"]:
            continue
        with zin.open(item, "r") as fsrc, zout.open(item, "w") as fdst:
            while True:
                buf = fsrc.read(1024 * 1024)
                if not buf:
                    break
                fdst.write(buf)
    with open(p["payload"], "rb") as np, zout.open(p["entry"], "w") as fdst:
        while True:
            buf = np.read(1024 * 1024)
            if not buf:
                break
            fdst.write(buf)
    replaced = True
os.replace(p["tmp"], p["src"])
print(json.dumps({"ok": replaced}))
`;
  try {
    await runZipPython(script, {
      src: absPath,
      tmp: tmpZip,
      entry: cleanEntry,
      payload: payloadFile,
    });
  } finally {
    fs.unlink(payloadFile, () => {});
    if (fs.existsSync(tmpZip)) fs.unlink(tmpZip, () => {});
  }
  return { zipPath: safeRel, entry: cleanEntry, updatedBytes: newBuf.length };
}

export async function zipCreateArchive(
  outputRelPath: string,
  sourceRelPaths: string[]
): Promise<{ zipPath: string; fileCount: number; size: number }> {
  const { absPath: outAbs, relPath: safeOut } = resolveSafePath(outputRelPath);
  if (!safeOut) throw new Error('Thiếu tên tệp ZIP đầu ra.');
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });

  const absSources = sourceRelPaths.map((s) => resolveSafePath(s));
  const script = `
import json, os, sys, zipfile
p = json.loads(sys.argv[1])
count = 0
with zipfile.ZipFile(p["out"], "w", zipfile.ZIP_DEFLATED) as zf:
    for src in p["sources"]:
        ap, rp = src["abs"], src["rel"]
        if not os.path.exists(ap):
            continue
        if os.path.isdir(ap):
            for root, dirs, files in os.walk(ap):
                dirs[:] = [d for d in dirs if d != ".git" and d != "node_modules"]
                for fn in files:
                    full = os.path.join(root, fn)
                    rel_in = os.path.relpath(full, p["root"]).replace("\\\\", "/")
                    zf.write(full, rel_in)
                    count += 1
        else:
            zf.write(ap, rp or os.path.basename(ap))
            count += 1
print(json.dumps({"fileCount": count, "size": os.path.getsize(p["out"])}))
`;
  const data = await runZipPython(script, {
    out: outAbs,
    root: WORKSPACE_ROOT,
    sources: absSources.map((s) => ({ abs: s.absPath, rel: s.relPath })),
  });
  return {
    zipPath: safeOut,
    fileCount: Number(data.fileCount ?? 0),
    size: Number(data.size ?? 0),
  };
}
