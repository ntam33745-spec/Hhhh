import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import {
  listWorkspaceFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  editWorkspaceFile,
  patchLargeTextFile,
  deleteWorkspaceFile,
  searchWorkspaceCode,
  isPathAllowedByPolicy,
  getGitStatus,
  getGitDiff,
  gitCommitAll,
  saveSubAgentTemplate,
  listSubAgentTemplates,
} from './workspace.ts';
import {
  getFileInfo,
  readHexRange,
  patchBinaryBytes,
  searchBinaryPattern,
  extractBinaryStrings,
  inspectBinaryStructure,
  disassembleBinary,
  zipListEntries,
  zipReadEntry,
  zipExtractSafe,
  zipUpdateEntry,
  zipCreateArchive,
} from './binary.ts';
import { runPython, runNode, buildReactPreview } from './runners.ts';

export type ModelId = 'gemini-3.5-flash-lite' | 'gemini-helium';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';
export type PermissionMode = 'auto' | 'ask' | 'deny';

export interface PermissionPolicy {
  readFiles: PermissionMode;
  writeFiles: PermissionMode;
  deleteFiles: PermissionMode;
  executeCode: PermissionMode;
  webSearch: boolean;
  fetchUrl: boolean;
  gitOperations: boolean;
  spawnSubagents: boolean;
  autoGitSync: boolean;
  allowedPaths: string[];
}

export interface AgentRunInput {
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  systemPrompt: string;
  model: ModelId;
  thinkingLevel: ThinkingLevel;
  permissions: PermissionPolicy;
  gitAuthorName?: string;
  gitAuthorEmail?: string;
  gitAutoCommitPrefix?: string;
}

export type StreamEmitter = (event: string, payload: Record<string, unknown>) => void;

// Multi-key Pool with Auto-Rotation on Quota Exceeded (429 / RESOURCE_EXHAUSTED)
let activeKeyIndex = 0;

function getApiKeysPool(): string[] {
  const envKey = process.env.GEMINI_API_KEY || '';
  const rawList = process.env.GEMINI_API_KEYS || process.env.GEMINI_KEY_POOL || '';
  const list = rawList
    .split(/[,;\s]+/)
    .map((k) => k.trim())
    .filter(Boolean);
  if (envKey && !list.includes(envKey)) {
    list.unshift(envKey);
  }
  if (list.length === 0) {
    list.push('AIzaSy_dummy_key_fallback');
  }
  return list;
}

function getNextApiClient(): { client: GoogleGenAI; keyHint: string } {
  const pool = getApiKeysPool();
  if (activeKeyIndex >= pool.length) {
    activeKeyIndex = 0;
  }
  const key = pool[activeKeyIndex];
  const client = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const keyHint = `${key.slice(0, 6)}...${key.slice(-4)}`;
  return { client, keyHint };
}

function rotateApiKeyOnError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const isQuotaError =
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('Exhausted');
  if (isQuotaError) {
    const pool = getApiKeysPool();
    if (pool.length > 1) {
      activeKeyIndex = (activeKeyIndex + 1) % pool.length;
      console.warn(`[Agent Kaiser Quota Rotation] Hết hạn ngạch (429/Exhausted). Tự động chuyển sang API key thứ #${activeKeyIndex + 1}`);
      return true;
    }
  }
  return false;
}

// In-memory approval gate for interactive "ask" permissions
interface PendingResolver {
  resolve: (decision: 'allow' | 'allow_session' | 'deny') => void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingApprovals = new Map<string, PendingResolver>();

export function resolveApproval(approvalId: string, decision: 'allow' | 'allow_session' | 'deny'): boolean {
  const entry = pendingApprovals.get(approvalId);
  if (!entry) return false;
  clearTimeout(entry.timer);
  pendingApprovals.delete(approvalId);
  entry.resolve(decision);
  return true;
}

function waitForApproval(
  emit: StreamEmitter,
  info: {
    toolName: string;
    title: string;
    description: string;
    targetPath?: string;
    diff?: string;
    codePreview?: string;
    language?: string;
  }
): Promise<'allow' | 'allow_session' | 'deny'> {
  const approvalId = `apr_${crypto.randomBytes(6).toString('hex')}`;
  emit('permission_request', { approvalId, ...info });
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingApprovals.delete(approvalId);
      resolve('deny');
    }, 120_000);
    pendingApprovals.set(approvalId, { resolve, timer });
  });
}

function assertSafePublicUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL không hợp lệ.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Chỉ hỗ trợ URL http:// hoặc https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Không được phép truy cập địa chỉ nội bộ hoặc loopback.');
  }
  return parsed.toString();
}

interface FunctionToolDef {
  type: 'function';
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

const ALL_TOOL_DEFS: FunctionToolDef[] = [
  {
    type: 'function',
    name: 'list_files',
    description: 'Liệt kê cây tệp và thư mục trong thư mục làm việc được cấp phép.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tương đối (bỏ trống để liệt kê từ gốc workspace).' },
      },
    },
  },
  {
    type: 'function',
    name: 'read_file',
    description: 'Đọc nội dung tài liệu hoặc mã nguồn trực tiếp từ thư mục được phép.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tương đối tới tệp.' },
        startLine: { type: 'number', description: 'Dòng bắt đầu (tùy chọn, từ 1).' },
        endLine: { type: 'number', description: 'Dòng kết thúc (tùy chọn).' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'write_file',
    description: 'Tạo mới hoặc ghi đè tệp trực tiếp vào thư mục làm việc được phép (không cần xuất tệp).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tương đối tới tệp cần ghi.' },
        content: { type: 'string', description: 'Toàn bộ nội dung tệp.' },
        commitMessage: { type: 'string', description: 'Mô tả ngắn cho Git commit tự động (tùy chọn).' },
      },
      required: ['path', 'content'],
    },
  },
  {
    type: 'function',
    name: 'edit_file',
    description: 'Chỉnh sửa cục bộ bằng tìm-và-thay-thế trực tiếp trong một tệp hiện có.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tương đối tới tệp.' },
        search: { type: 'string', description: 'Đoạn văn bản chính xác cần thay.' },
        replace: { type: 'string', description: 'Nội dung mới thay thế.' },
      },
      required: ['path', 'search', 'replace'],
    },
  },
  {
    type: 'function',
    name: 'delete_file',
    description: 'Xóa một tệp hoặc thư mục con trong thư mục được phép.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tương đối tới tệp cần xóa.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'search_code',
    description: 'Tìm kiếm chuỗi văn bản hoặc biểu thức trong mã nguồn thuộc thư mục được phép.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Từ khóa cần tìm.' },
        path: { type: 'string', description: 'Thư mục con giới hạn phạm vi tìm (tùy chọn).' },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'run_python',
    description: 'Thực thi mã Python 3 thực tế hoặc chạy một tệp .py trong workspace và trả về stdout/stderr.',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Mã nguồn Python cần thực thi.' },
        filePath: { type: 'string', description: 'Hoặc đường dẫn tệp .py trong workspace để chạy.' },
      },
    },
  },
  {
    type: 'function',
    name: 'run_node',
    description: 'Thực thi mã JavaScript/TypeScript bằng Node.js 22 thực tế hoặc chạy tệp .js/.ts/.mjs trong workspace.',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Mã nguồn JavaScript ESM cần chạy.' },
        filePath: { type: 'string', description: 'Hoặc đường dẫn tệp .js/.ts/.mjs trong workspace.' },
      },
    },
  },
  {
    type: 'function',
    name: 'preview_react',
    description: 'Biên dịch và hiển thị bản xem trước trực tiếp cho thành phần React/TSX (hoặc HTML) trong khung sandbox.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Tiêu đề bản xem trước.' },
        code: { type: 'string', description: 'Mã thành phần React TSX (có export default function...) hoặc HTML đầy đủ.' },
      },
      required: ['code'],
    },
  },
  {
    type: 'function',
    name: 'web_search',
    description: 'Tìm kiếm thông tin mới nhất trên web bằng Google Search grounding và trả về nguồn trích dẫn.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Câu truy vấn tìm kiếm web.' },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'fetch_url',
    description: 'Đọc và phân tích nội dung từ một đường dẫn URL công khai (https://...).',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Địa chỉ URL công khai.' },
        instruction: { type: 'string', description: 'Thông tin cần trích xuất từ trang.' },
      },
      required: ['url'],
    },
  },
  {
    type: 'function',
    name: 'git_status',
    description: 'Kiểm tra trạng thái Git, nhánh hiện tại, tệp thay đổi và lịch sử commit gần đây.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'git_diff',
    description: 'Xem chi tiết khác biệt Git (diff) của workspace hoặc một tệp cụ thể.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp (tùy chọn).' },
      },
    },
  },
  {
    type: 'function',
    name: 'git_commit',
    description: 'Đồng bộ và tạo Git commit cho toàn bộ thay đổi hiện có trong thư mục làm việc.',
    parameters: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Thông điệp commit.' },
      },
      required: ['message'],
    },
  },
  {
    type: 'function',
    name: 'spawn_subagent',
    description: 'Khởi tạo và chạy một Agent con chuyên biệt song song/độc lập để xử lý một nhiệm vụ con và trả kết quả về.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Tên Agent con (ví dụ: Kiểm thử viên Python).' },
        role: { type: 'string', description: 'Vai trò chuyên môn của Agent con.' },
        task: { type: 'string', description: 'Mô tả nhiệm vụ cụ thể cần Agent con thực hiện.' },
        tools: {
          type: 'array',
          items: { type: 'string' },
          description: 'Danh sách công cụ cấp cho Agent con.',
        },
        systemPrompt: { type: 'string', description: 'Chỉ dẫn hệ thống riêng cho Agent con (tùy chọn).' },
      },
      required: ['name', 'task'],
    },
  },
  {
    type: 'function',
    name: 'create_subagent_template',
    description: 'Tạo và lưu vĩnh viễn một mẫu Agent con mới vào thư mục .agents/ để người dùng tái sử dụng sau này.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Tên mẫu Agent con.' },
        role: { type: 'string', description: 'Vai trò.' },
        description: { type: 'string', description: 'Mô tả ngắn công dụng.' },
        systemPrompt: { type: 'string', description: 'System prompt chuyên biệt cho Agent con này.' },
        allowedTools: {
          type: 'array',
          items: { type: 'string' },
          description: 'Danh sách tên công cụ cho phép.',
        },
      },
      required: ['name', 'systemPrompt'],
    },
  },
  {
    type: 'function',
    name: 'file_info',
    description: 'Kiểm tra thông tin tệp bất kỳ (kể cả tệp 100MB+): dung lượng, loại định dạng, SHA-256 streaming, entropy và phát hiện nhị phân/ZIP.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tương đối tới tệp.' },
        includeHash: { type: 'boolean', description: 'Tính SHA-256 (mặc định true).' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'patch_large_file',
    description: 'Chỉnh sửa tệp văn bản dung lượng lớn (100MB+) theo kiểu streaming không tốn RAM.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp lớn.' },
        startLine: { type: 'number', description: 'Dòng bắt đầu.' },
        endLine: { type: 'number', description: 'Dòng kết thúc.' },
        replacement: { type: 'string', description: 'Nội dung thay thế.' },
        search: { type: 'string', description: 'Chuỗi cần tìm.' },
        replace: { type: 'string', description: 'Chuỗi thay thế.' },
        replaceAll: { type: 'boolean', description: 'Thay tất cả vị trí khớp.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'read_hex',
    description: 'Đọc hexdump + ASCII tại offset byte bất kỳ của tệp nhị phân hoặc tệp 100MB+ (tối đa 16KB).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp.' },
        offset: { type: 'number', description: 'Vị trí byte bắt đầu.' },
        length: { type: 'number', description: 'Số byte cần đọc.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'patch_binary',
    description: 'Ghi đè trực tiếp các byte hex tại offset cụ thể trong tệp nhị phân (hỗ trợ tệp 100MB+).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp nhị phân.' },
        offset: { type: 'number', description: 'Vị trí byte bắt đầu.' },
        hexBytes: { type: 'string', description: 'Chuỗi byte hex mới (ví dụ: "90 90").' },
      },
      required: ['path', 'offset', 'hexBytes'],
    },
  },
  {
    type: 'function',
    name: 'search_binary',
    description: 'Quét streaming tìm chuỗi hoặc chuỗi byte hex trong tệp lớn hoặc nhị phân.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp.' },
        pattern: { type: 'string', description: 'Mẫu cần tìm.' },
        isHex: { type: 'boolean', description: 'Đặt true nếu pattern là hex.' },
        maxHits: { type: 'number', description: 'Số kết quả tối đa.' },
      },
      required: ['path', 'pattern'],
    },
  },
  {
    type: 'function',
    name: 'extract_strings',
    description: 'Trích xuất chuỗi ký tự đọc được kèm hex offset từ tệp nhị phân.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp.' },
        minLen: { type: 'number', description: 'Độ dài tối thiểu.' },
        filter: { type: 'string', description: 'Lọc từ khóa.' },
        maxResults: { type: 'number', description: 'Số lượng tối đa.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'inspect_binary',
    description: 'Phân tích cấu trúc nhị phân: file magic, entropy, SHA-256, ELF headers, sections và symbols.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'disassemble_binary',
    description: 'Dịch ngược mã máy tệp ELF / object file bằng objdump -d.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp.' },
        section: { type: 'string', description: 'Tên section.' },
        startAddress: { type: 'string', description: 'Địa chỉ bắt đầu.' },
        stopAddress: { type: 'string', description: 'Địa chỉ kết thúc.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'zip_list',
    description: 'Liệt kê các mục bên trong tệp nén .zip, .apk, .jar, .whl, .docx.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Đường dẫn tệp.' },
        filter: { type: 'string', description: 'Lọc tên tệp.' },
      },
      required: ['path'],
    },
  },
  {
    type: 'function',
    name: 'zip_read_entry',
    description: 'Đọc trực tiếp một mục bên trong tệp nén mà không cần giải nén cả tệp.',
    parameters: {
      type: 'object',
      properties: {
        zipPath: { type: 'string', description: 'Đường dẫn tệp ZIP.' },
        entry: { type: 'string', description: 'Tên mục trong ZIP.' },
        startLine: { type: 'number', description: 'Dòng bắt đầu nếu là text.' },
        endLine: { type: 'number', description: 'Dòng kết thúc.' },
      },
      required: ['zipPath', 'entry'],
    },
  },
  {
    type: 'function',
    name: 'zip_extract',
    description: 'Giải nén an toàn toàn bộ hoặc từng mục từ tệp nén vào workspace.',
    parameters: {
      type: 'object',
      properties: {
        zipPath: { type: 'string', description: 'Đường dẫn tệp ZIP.' },
        destDir: { type: 'string', description: 'Thư mục đích.' },
        entries: { type: 'array', items: { type: 'string' }, description: 'Các mục cụ thể.' },
      },
      required: ['zipPath'],
    },
  },
  {
    type: 'function',
    name: 'zip_update',
    description: 'Cập nhật hoặc thêm tệp bên trong tệp nén .zip.',
    parameters: {
      type: 'object',
      properties: {
        zipPath: { type: 'string', description: 'Đường dẫn tệp ZIP.' },
        entry: { type: 'string', description: 'Mục trong ZIP.' },
        content: { type: 'string', description: 'Nội dung mới.' },
        isBase64: { type: 'boolean', description: 'Kiểu base64.' },
      },
      required: ['zipPath', 'entry', 'content'],
    },
  },
  {
    type: 'function',
    name: 'zip_create',
    description: 'Tạo tệp nén .zip từ workspace.',
    parameters: {
      type: 'object',
      properties: {
        outputPath: { type: 'string', description: 'Đường dẫn tệp ZIP đầu ra.' },
        sourcePaths: { type: 'array', items: { type: 'string' }, description: 'Nguồn cần nén.' },
      },
      required: ['outputPath', 'sourcePaths'],
    },
  },
];

function filterToolsForPermissions(perms: PermissionPolicy, subset?: string[]): FunctionToolDef[] {
  const readTools = new Set([
    'list_files', 'read_file', 'search_code', 'file_info', 'read_hex',
    'search_binary', 'extract_strings', 'inspect_binary', 'disassemble_binary',
    'zip_list', 'zip_read_entry',
  ]);
  const writeTools = new Set([
    'write_file', 'edit_file', 'patch_large_file', 'patch_binary',
    'zip_extract', 'zip_update', 'zip_create',
  ]);
  return ALL_TOOL_DEFS.filter((t) => {
    if (subset && subset.length > 0 && !subset.includes(t.name)) return false;
    if (readTools.has(t.name) && perms.readFiles === 'deny') return false;
    if (writeTools.has(t.name) && perms.writeFiles === 'deny') return false;
    if (t.name === 'delete_file' && perms.deleteFiles === 'deny') return false;
    if ((t.name === 'run_python' || t.name === 'run_node') && perms.executeCode === 'deny') return false;
    if (t.name === 'web_search' && !perms.webSearch) return false;
    if (t.name === 'fetch_url' && !perms.fetchUrl) return false;
    if ((t.name === 'git_status' || t.name === 'git_diff' || t.name === 'git_commit') && !perms.gitOperations) return false;
    if ((t.name === 'spawn_subagent' || t.name === 'create_subagent_template') && !perms.spawnSubagents) return false;
    return true;
  });
}

function summarizeToolCall(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'list_files': return `Liệt kê ${String(args.path || 'gốc workspace')}`;
    case 'read_file': return `Đọc ${String(args.path || '')}`;
    case 'write_file': return `Ghi ${String(args.path || '')}`;
    case 'edit_file': return `Sửa ${String(args.path || '')}`;
    case 'patch_large_file': return `Sửa tệp lớn: ${String(args.path || '')}`;
    case 'delete_file': return `Xóa ${String(args.path || '')}`;
    case 'search_code': return `Tìm "${String(args.query || '')}"`;
    case 'file_info': return `Thông tin tệp: ${String(args.path || '')}`;
    case 'read_hex': return `Đọc hex ${String(args.path || '')} @ ${String(args.offset ?? 0)}`;
    case 'patch_binary': return `Vá nhị phân ${String(args.path || '')} @ ${String(args.offset ?? 0)}`;
    case 'search_binary': return `Quét nhị phân: ${String(args.pattern || '')}`;
    case 'extract_strings': return `Trích chuỗi: ${String(args.path || '')}`;
    case 'inspect_binary': return `Phân tích nhị phân: ${String(args.path || '')}`;
    case 'disassemble_binary': return `Dịch ngược ELF: ${String(args.path || '')}`;
    case 'zip_list': return `Xem nội dung ZIP: ${String(args.path || '')}`;
    case 'zip_read_entry': return `Đọc trong ZIP: ${String(args.entry || '')}`;
    case 'zip_extract': return `Giải nén ZIP: ${String(args.zipPath || '')}`;
    case 'zip_update': return `Cập nhật mục ZIP: ${String(args.entry || '')}`;
    case 'zip_create': return `Tạo ZIP: ${String(args.outputPath || '')}`;
    case 'run_python': return args.filePath ? `Chạy Python: ${String(args.filePath)}` : 'Thực thi mã Python';
    case 'run_node': return args.filePath ? `Chạy Node.js: ${String(args.filePath)}` : 'Thực thi mã Node.js';
    case 'preview_react': return `Xem trước React: ${String(args.title || 'Component')}`;
    case 'web_search': return `Tìm web: "${String(args.query || '')}"`;
    case 'fetch_url': return `Đọc URL: ${String(args.url || '')}`;
    case 'git_status': return 'Kiểm tra trạng thái Git';
    case 'git_diff': return 'Xem thay đổi Git diff';
    case 'git_commit': return `Commit: "${String(args.message || '')}"`;
    case 'spawn_subagent': return `Tạo Agent con: ${String(args.name || 'Sub-agent')}`;
    case 'create_subagent_template': return `Lưu mẫu Agent con: ${String(args.name || '')}`;
    default: return name;
  }
}

async function runWebSearchGroundingWithRetry(
  model: ModelId,
  query: string
): Promise<{ answer: string; sources: Array<{ url: string; title?: string }> }> {
  const pool = getApiKeysPool();
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < pool.length; attempt++) {
    try {
      const { client, keyHint } = getNextApiClient();
      const interaction = await client.interactions.create({
        model,
        input: query,
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const sources: Array<{ url: string; title?: string }> = [];
      const seen = new Set<string>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of (block as { annotations?: Array<{ type?: string; url?: string; title?: string }> }).annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
                  seen.add(ann.url);
                  sources.push({ url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }
      return {
        answer: interaction.output_text || 'Không có kết quả tìm kiếm.',
        sources,
      };
    } catch (err) {
      lastErr = err;
      if (!rotateApiKeyOnError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

async function runUrlContextFetchWithRetry(
  model: ModelId,
  rawUrl: string,
  instruction?: string
): Promise<{ url: string; summary: string }> {
  const safeUrl = assertSafePublicUrl(rawUrl);
  const prompt = instruction
    ? `Dựa trên nội dung từ ${safeUrl}, hãy thực hiện: ${instruction}`
    : `Tóm tắt đầy đủ nội dung kỹ thuật chính từ ${safeUrl}`;

  const pool = getApiKeysPool();
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < pool.length; attempt++) {
    try {
      const { client } = getNextApiClient();
      const interaction = await client.interactions.create({
        model,
        input: prompt,
        tools: [{ type: 'url_context' }],
        store: false,
      });
      return { url: safeUrl, summary: interaction.output_text || 'Không trích xuất được nội dung.' };
    } catch (err) {
      lastErr = err;
      if (!rotateApiKeyOnError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

export async function runAgentTurn(
  input: AgentRunInput,
  emit: StreamEmitter,
  signal?: AbortSignal
): Promise<void> {
  const sessionOverrides = new Set<string>();
  const model: ModelId = input.model === 'gemini-helium' ? 'gemini-helium' : 'gemini-3.5-flash-lite';
  const activeTools = filterToolsForPermissions(input.permissions);

  const builtInContext = buildAgentSystemPrompt(input.systemPrompt, input.permissions);

  const turnSteps: Array<Record<string, unknown>> = [];
  const recentHistory = (input.history ?? []).slice(-16);
  for (const msg of recentHistory) {
    if (!msg.content?.trim()) continue;
    if (msg.role === 'user') {
      turnSteps.push({
        type: 'user_input',
        content: [{ type: 'text', text: msg.content }],
      });
    } else {
      turnSteps.push({
        type: 'model_output',
        content: [{ type: 'text', text: msg.content }],
      });
    }
  }
  turnSteps.push({
    type: 'user_input',
    content: [{ type: 'text', text: input.prompt }],
  });

  const executeTool = async (
    name: string,
    args: Record<string, unknown>,
    opts: { allowSubagents: boolean; parentSubagentId?: string; isSubagent?: boolean }
  ): Promise<unknown> => {
    const stepId = `stp_${crypto.randomBytes(5).toString('hex')}`;
    const startMs = Date.now();
    const summary = summarizeToolCall(name, args);

    emit('tool_start', {
      id: stepId,
      name,
      args,
      summary,
      parentSubagentId: opts.parentSubagentId,
    });

    const needsPolicyPath = (p: string) => {
      if (!isPathAllowedByPolicy(p, input.permissions.allowedPaths)) {
        throw new Error(
          `Từ chối theo chính sách cấp phép: "${p}" không nằm trong danh sách thư mục được phép (${input.permissions.allowedPaths.join(', ')}).`
        );
      }
    };

    const checkInteractivePermission = async (
      category: 'readFiles' | 'writeFiles' | 'deleteFiles' | 'executeCode',
      reqInfo: {
        title: string;
        description: string;
        targetPath?: string;
        diff?: string;
        codePreview?: string;
        language?: string;
      }
    ): Promise<boolean> => {
      const mode = input.permissions[category];
      if (mode === 'deny') return false;
      if (mode === 'auto' || sessionOverrides.has(category)) return true;
      emit('tool_update', { id: stepId, status: 'awaiting_approval', parentSubagentId: opts.parentSubagentId });
      const decision = await waitForApproval(emit, { toolName: name, ...reqInfo });
      if (decision === 'allow_session') {
        sessionOverrides.add(category);
        return true;
      }
      return decision === 'allow';
    };

    try {
      let result: unknown;

      if (name === 'list_files') {
        const rel = String(args.path ?? '');
        if (rel) needsPolicyPath(rel);
        const ok = await checkInteractivePermission('readFiles', {
          title: 'Cấp phép liệt kê thư mục',
          description: `Agent muốn đọc danh sách tệp trong "${rel || 'gốc workspace'}".`,
          targetPath: rel || '.',
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Người dùng từ chối quyền đọc.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối quyền liệt kê thư mục.' };
        }
        const entries = listWorkspaceFiles(rel).filter((e) =>
          isPathAllowedByPolicy(e.path, input.permissions.allowedPaths)
        );
        result = { count: entries.length, entries: entries.slice(0, 200) };
      } else if (name === 'read_file') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        const ok = await checkInteractivePermission('readFiles', {
          title: 'Cấp phép đọc tài liệu',
          description: `Agent muốn đọc trực tiếp nội dung tệp "${rel}".`,
          targetPath: rel,
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối quyền đọc tệp.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối quyền đọc tệp này.' };
        }
        result = readWorkspaceFile(
          rel,
          typeof args.startLine === 'number' ? args.startLine : undefined,
          typeof args.endLine === 'number' ? args.endLine : undefined
        );
      } else if (name === 'write_file') {
        const rel = String(args.path ?? '');
        const content = String(args.content ?? '');
        needsPolicyPath(rel);
        const ok = await checkInteractivePermission('writeFiles', {
          title: 'Cấp phép ghi trực tiếp vào thư mục',
          description: `Agent sẽ ghi trực tiếp tệp "${rel}" (${Buffer.byteLength(content, 'utf8')} bytes).`,
          targetPath: rel,
          codePreview: content.slice(0, 4000),
          language: rel.split('.').pop() || 'text',
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối quyền ghi tệp.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối quyền ghi tệp này.' };
        }
        const writeRes = writeWorkspaceFile(rel, content);
        emit('file_changed', { action: 'write', path: writeRes.path, created: writeRes.created, content });

        let gitSync: unknown = null;
        if (input.permissions.autoGitSync && input.permissions.gitOperations) {
          const prefix = input.gitAutoCommitPrefix || 'chore(codedock)';
          const msg = String(args.commitMessage || `${prefix}: ${writeRes.created ? 'tạo' : 'cập nhật'} ${writeRes.path}`);
          const committed = await gitCommitAll(msg, input.gitAuthorName, input.gitAuthorEmail).catch(() => null);
          if (committed?.committed) {
            gitSync = committed;
            emit('git_sync', { ...committed, timestamp: Date.now() });
          }
        }
        result = { ...writeRes, gitSync };
      } else if (name === 'edit_file') {
        const rel = String(args.path ?? '');
        const search = String(args.search ?? '');
        const replace = String(args.replace ?? '');
        needsPolicyPath(rel);
        const ok = await checkInteractivePermission('writeFiles', {
          title: 'Cấp phép chỉnh sửa trực tiếp tệp',
          description: `Agent muốn sửa đổi nội dung trong "${rel}".`,
          targetPath: rel,
          diff: `--- a/${rel}\n+++ b/${rel}\n-${search.slice(0, 1000)}\n+${replace.slice(0, 1000)}`,
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối quyền sửa tệp.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối quyền sửa tệp.' };
        }
        const editRes = editWorkspaceFile(rel, search, replace);
        emit('file_changed', { action: 'edit', path: editRes.path });
        let gitSync: unknown = null;
        if (input.permissions.autoGitSync && input.permissions.gitOperations) {
          const prefix = input.gitAutoCommitPrefix || 'chore(codedock)';
          const committed = await gitCommitAll(`${prefix}: sửa ${editRes.path}`, input.gitAuthorName, input.gitAuthorEmail).catch(() => null);
          if (committed?.committed) {
            gitSync = committed;
            emit('git_sync', { ...committed, timestamp: Date.now() });
          }
        }
        result = { ...editRes, gitSync };
      } else if (name === 'delete_file') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        const ok = await checkInteractivePermission('deleteFiles', {
          title: 'Cấp phép xóa tệp',
          description: `Agent yêu cầu xóa "${rel}" khỏi thư mục làm việc.`,
          targetPath: rel,
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối quyền xóa.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối quyền xóa tệp.' };
        }
        const delRes = deleteWorkspaceFile(rel);
        emit('file_changed', { action: 'delete', path: delRes.path });
        if (input.permissions.autoGitSync && input.permissions.gitOperations) {
          const committed = await gitCommitAll(`chore(codedock): xóa ${delRes.path}`, input.gitAuthorName, input.gitAuthorEmail).catch(() => null);
          if (committed?.committed) emit('git_sync', { ...committed, timestamp: Date.now() });
        }
        result = delRes;
      } else if (name === 'search_code') {
        const rel = String(args.path ?? '');
        if (rel) needsPolicyPath(rel);
        const hits = searchWorkspaceCode(String(args.query ?? ''), rel).filter((h) =>
          isPathAllowedByPolicy(h.path, input.permissions.allowedPaths)
        );
        result = { count: hits.length, hits };
      } else if (name === 'run_python') {
        const fp = args.filePath ? String(args.filePath) : undefined;
        if (fp) needsPolicyPath(fp);
        const ok = await checkInteractivePermission('executeCode', {
          title: 'Cấp phép thực thi Python',
          description: fp ? `Chạy tệp Python "${fp}".` : 'Chạy đoạn mã Python 3 trong workspace.',
          targetPath: fp,
          codePreview: args.code ? String(args.code).slice(0, 3000) : undefined,
          language: 'python',
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối chạy Python.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối thực thi Python.' };
        }
        result = await runPython({ code: args.code ? String(args.code) : undefined, filePath: fp });
      } else if (name === 'run_node') {
        const fp = args.filePath ? String(args.filePath) : undefined;
        if (fp) needsPolicyPath(fp);
        const ok = await checkInteractivePermission('executeCode', {
          title: 'Cấp phép thực thi Node.js',
          description: fp ? `Chạy tệp Node.js "${fp}".` : 'Chạy đoạn mã JavaScript bằng Node.js 22.',
          targetPath: fp,
          codePreview: args.code ? String(args.code).slice(0, 3000) : undefined,
          language: 'javascript',
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối chạy Node.js.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối thực thi Node.js.' };
        }
        result = await runNode({ code: args.code ? String(args.code) : undefined, filePath: fp });
      } else if (name === 'preview_react') {
        const code = String(args.code ?? '');
        const title = String(args.title ?? 'Bản xem trước React');
        const built = await buildReactPreview({ code, title });
        if (built.previewHtml) {
          emit('react_preview', {
            id: `prv_${crypto.randomBytes(4).toString('hex')}`,
            title,
            code,
            html: built.previewHtml,
            createdAt: Date.now(),
          });
        }
        result = {
          exitCode: built.exitCode,
          stdout: built.stdout,
          stderr: built.stderr,
          durationMs: built.durationMs,
        };
      } else if (name === 'web_search') {
        const searchRes = await runWebSearchGroundingWithRetry(model, String(args.query ?? ''));
        if (searchRes.sources.length > 0) {
          emit('sources', { sources: searchRes.sources });
        }
        result = searchRes;
      } else if (name === 'fetch_url') {
        result = await runUrlContextFetchWithRetry(
          model,
          String(args.url ?? ''),
          args.instruction ? String(args.instruction) : undefined
        );
      } else if (name === 'git_status') {
        result = await getGitStatus();
      } else if (name === 'git_diff') {
        const rel = args.path ? String(args.path) : undefined;
        if (rel) needsPolicyPath(rel);
        result = { diff: await getGitDiff(rel) };
      } else if (name === 'git_commit') {
        const committed = await gitCommitAll(String(args.message ?? 'chore: commit'), input.gitAuthorName, input.gitAuthorEmail);
        if (committed.committed) {
          emit('git_sync', { ...committed, timestamp: Date.now() });
        }
        result = committed;
      } else if (name === 'spawn_subagent') {
        if (!opts.allowSubagents) {
          throw new Error('Agent con không được phép tự tạo thêm Agent con lồng nhau.');
        }
        const subId = `sub_${crypto.randomBytes(5).toString('hex')}`;
        const subName = String(args.name ?? 'Agent con');
        const subRole = String(args.role ?? 'Trợ lý chuyên môn');
        const subTask = String(args.task ?? '');
        const reqTools = Array.isArray(args.tools)
          ? args.tools.map((x) => String(x)).filter((x) => x !== 'spawn_subagent' && x !== 'create_subagent_template')
          : ['list_files', 'read_file', 'search_code', 'run_python', 'run_node', 'web_search'];
        const subPrompt = String(
          args.systemPrompt ||
            `Bạn là Agent con tên "${subName}" đảm nhận vai trò "${subRole}". Hãy hoàn thành chính xác nhiệm vụ được giao bằng các công cụ được cấp, sau đó báo cáo kết quả ngắn gọn, đầy đủ bằng tiếng Việt.`
        );

        emit('subagent_start', { id: subId, name: subName, role: subRole, task: subTask, startedAt: Date.now() });

        try {
          const subTools = filterToolsForPermissions(input.permissions, reqTools);
          const subSteps: Array<Record<string, unknown>> = [
            { type: 'user_input', content: [{ type: 'text', text: subTask }] },
          ];
          let finalSubText = '';

          for (let round = 0; round < 6; round++) {
            if (signal?.aborted) break;

            // Run subagent step with multi-key auto-rotation
            let subInteraction: any = null;
            const pool = getApiKeysPool();
            let lastSubErr: unknown = null;

            for (let attempt = 0; attempt < pool.length; attempt++) {
              try {
                const { client } = getNextApiClient();
                subInteraction = await client.interactions.create({
                  model,
                  input: subSteps as never,
                  system_instruction: subPrompt,
                  tools: subTools.length > 0 ? (subTools as never) : undefined,
                  store: false,
                });
                break;
              } catch (subApiErr) {
                lastSubErr = subApiErr;
                if (!rotateApiKeyOnError(subApiErr)) {
                  throw subApiErr;
                }
              }
            }
            if (!subInteraction && lastSubErr) throw lastSubErr;

            if (subInteraction.steps) {
              subSteps.push(...(subInteraction.steps as unknown as Array<Record<string, unknown>>));
            }
            const calls = (subInteraction.steps ?? []).filter(
              (s: any): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call'
            );
            if (calls.length === 0) {
              finalSubText = subInteraction.output_text || '';
              break;
            }
            for (const call of calls) {
              const callArgs = (call.arguments ?? {}) as Record<string, unknown>;
              const out = await executeTool(call.name, callArgs, {
                allowSubagents: false,
                parentSubagentId: subId,
                isSubagent: true,
              });
              subSteps.push({
                type: 'function_result',
                call_id: call.id,
                name: call.name,
                result: JSON.stringify(out),
              });
            }
          }

          emit('subagent_end', {
            id: subId,
            status: 'completed',
            output: finalSubText || 'Agent con đã hoàn tất nhiệm vụ.',
            finishedAt: Date.now(),
          });
          result = { subagentId: subId, name: subName, role: subRole, output: finalSubText };
        } catch (subErr) {
          const msg = subErr instanceof Error ? subErr.message : String(subErr);
          emit('subagent_end', { id: subId, status: 'error', error: msg, finishedAt: Date.now() });
          result = { error: `Agent con gặp lỗi: ${msg}` };
        }
      } else if (name === 'create_subagent_template') {
        const saved = saveSubAgentTemplate({
          name: String(args.name ?? 'Agent con mới'),
          role: String(args.role ?? 'Trợ lý chuyên môn'),
          description: String(args.description ?? ''),
          systemPrompt: String(args.systemPrompt ?? ''),
          allowedTools: Array.isArray(args.allowedTools) ? args.allowedTools.map(String) : ['read_file', 'list_files'],
          createdBy: 'agent',
          model,
        });
        emit('subagent_template_created', { template: saved });
        result = { saved };
      } else if (name === 'file_info') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        result = await getFileInfo(rel, args.includeHash !== false);
      } else if (name === 'patch_large_file') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        const ok = await checkInteractivePermission('writeFiles', {
          title: 'Cấp phép sửa tệp dung lượng lớn',
          description: `Áp dụng streaming patch trực tiếp lên "${rel}".`,
          targetPath: rel,
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối sửa tệp lớn.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối sửa tệp lớn.' };
        }
        result = await patchLargeTextFile(rel, {
          startLine: typeof args.startLine === 'number' ? args.startLine : undefined,
          endLine: typeof args.endLine === 'number' ? args.endLine : undefined,
          replacement: typeof args.replacement === 'string' ? args.replacement : undefined,
          search: typeof args.search === 'string' ? args.search : undefined,
          replace: typeof args.replace === 'string' ? args.replace : undefined,
          replaceAll: args.replaceAll === true,
        });
        emit('file_changed', { action: 'edit', path: rel });
      } else if (name === 'read_hex') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        result = readHexRange(
          rel,
          typeof args.offset === 'number' ? args.offset : 0,
          typeof args.length === 'number' ? args.length : 512
        );
      } else if (name === 'patch_binary') {
        const rel = String(args.path ?? '');
        const offset = Number(args.offset ?? 0);
        const hexBytes = String(args.hexBytes ?? '');
        needsPolicyPath(rel);
        const ok = await checkInteractivePermission('writeFiles', {
          title: 'Cấp phép vá trực tiếp byte nhị phân',
          description: `Ghi đè byte hex tại offset ${offset} (0x${offset.toString(16)}) trong "${rel}".`,
          targetPath: rel,
          codePreview: `offset: ${offset} (0x${offset.toString(16)})\nbytes: ${hexBytes}`,
          language: 'hex',
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối vá nhị phân.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối vá nhị phân.' };
        }
        result = patchBinaryBytes(rel, offset, hexBytes);
        emit('file_changed', { action: 'edit', path: rel });
      } else if (name === 'search_binary') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        result = await searchBinaryPattern(
          rel,
          String(args.pattern ?? ''),
          args.isHex === true,
          typeof args.maxHits === 'number' ? args.maxHits : 50
        );
      } else if (name === 'extract_strings') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        result = await extractBinaryStrings(rel, {
          minLen: typeof args.minLen === 'number' ? args.minLen : 5,
          filter: typeof args.filter === 'string' ? args.filter : undefined,
          maxResults: typeof args.maxResults === 'number' ? args.maxResults : 150,
        });
      } else if (name === 'inspect_binary') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        result = await inspectBinaryStructure(rel);
      } else if (name === 'disassemble_binary') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        result = await disassembleBinary(rel, {
          section: typeof args.section === 'string' ? args.section : undefined,
          startAddress: typeof args.startAddress === 'string' ? args.startAddress : undefined,
          stopAddress: typeof args.stopAddress === 'string' ? args.stopAddress : undefined,
        });
      } else if (name === 'zip_list') {
        const rel = String(args.path ?? '');
        needsPolicyPath(rel);
        result = await zipListEntries(rel, typeof args.filter === 'string' ? args.filter : '');
      } else if (name === 'zip_read_entry') {
        const rel = String(args.zipPath ?? '');
        needsPolicyPath(rel);
        result = await zipReadEntry(rel, String(args.entry ?? ''), {
          startLine: typeof args.startLine === 'number' ? args.startLine : undefined,
          endLine: typeof args.endLine === 'number' ? args.endLine : undefined,
          offset: typeof args.offset === 'number' ? args.offset : undefined,
          length: typeof args.length === 'number' ? args.length : undefined,
        });
      } else if (name === 'zip_extract') {
        const rel = String(args.zipPath ?? '');
        needsPolicyPath(rel);
        const dest = typeof args.destDir === 'string' ? args.destDir : undefined;
        if (dest) needsPolicyPath(dest);
        const ok = await checkInteractivePermission('writeFiles', {
          title: 'Cấp phép giải nén tệp ZIP',
          description: `Giải nén "${rel}" vào "${dest || 'extracted/...'}" trong workspace.`,
          targetPath: rel,
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối giải nén.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối giải nén.' };
        }
        result = await zipExtractSafe(
          rel,
          dest,
          Array.isArray(args.entries) ? args.entries.map(String) : undefined
        );
        emit('file_changed', { action: 'write', path: dest || rel });
      } else if (name === 'zip_update') {
        const rel = String(args.zipPath ?? '');
        needsPolicyPath(rel);
        const ok = await checkInteractivePermission('writeFiles', {
          title: 'Cấp phép cập nhật mục trong ZIP',
          description: `Thêm/thay thế "${String(args.entry ?? '')}" bên trong "${rel}".`,
          targetPath: rel,
        });
        if (!ok) {
          emit('tool_end', { id: stepId, status: 'denied', durationMs: Date.now() - startMs, result: { error: 'Từ chối cập nhật ZIP.' }, parentSubagentId: opts.parentSubagentId });
          return { error: 'Người dùng đã từ chối cập nhật tệp ZIP.' };
        }
        result = await zipUpdateEntry(rel, String(args.entry ?? ''), String(args.content ?? ''), args.isBase64 === true);
        emit('file_changed', { action: 'edit', path: rel });
      } else if (name === 'zip_create') {
        const out = String(args.outputPath ?? '');
        needsPolicyPath(out);
        const sources = Array.isArray(args.sourcePaths) ? args.sourcePaths.map(String) : [];
        for (const s of sources) needsPolicyPath(s);
        result = await zipCreateArchive(out, sources);
        emit('file_changed', { action: 'write', path: out });
      } else {
        result = { error: `Công cụ không được hỗ trợ: ${name}` };
      }

      emit('tool_end', {
        id: stepId,
        status: 'completed',
        durationMs: Date.now() - startMs,
        result,
        parentSubagentId: opts.parentSubagentId,
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      emit('tool_end', {
        id: stepId,
        status: 'error',
        durationMs: Date.now() - startMs,
        result: { error: msg },
        parentSubagentId: opts.parentSubagentId,
      });
      return { error: msg };
    }
  };

  // Main Agentic Loop with automatic API key rotation on quota / 429
  const genConfig: Record<string, unknown> = {};
  if (model === 'gemini-helium' && input.thinkingLevel) {
    genConfig.thinking_level = input.thinkingLevel;
  } else if (model === 'gemini-3.5-flash-lite' && input.thinkingLevel && input.thinkingLevel !== 'minimal') {
    genConfig.thinking_level = input.thinkingLevel;
  }

  for (let round = 0; round < 10; round++) {
    if (signal?.aborted) break;

    const pool = getApiKeysPool();
    let interaction: any = null;
    let lastTurnErr: unknown = null;

    for (let attempt = 0; attempt < pool.length; attempt++) {
      try {
        const { client } = getNextApiClient();
        interaction = await client.interactions.create({
          model,
          input: turnSteps as never,
          system_instruction: builtInContext,
          tools: activeTools.length > 0 ? (activeTools as never) : undefined,
          generation_config: Object.keys(genConfig).length > 0 ? (genConfig as never) : undefined,
          store: false,
        });
        break;
      } catch (err) {
        lastTurnErr = err;
        if (!rotateApiKeyOnError(err)) {
          throw err;
        }
      }
    }
    if (!interaction && lastTurnErr) throw lastTurnErr;

    const steps = (interaction.steps ?? []) as Array<Record<string, unknown>>;
    if (steps.length > 0) {
      turnSteps.push(...steps);
    }

    for (const step of steps) {
      if (step.type === 'thought' && Array.isArray(step.summary)) {
        const thoughtText = (step.summary as Array<{ type?: string; text?: string }>)
          .filter((c) => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text)
          .join('');
        if (thoughtText.trim()) {
          emit('thought', { text: thoughtText });
        }
      }
    }

    const calls = (interaction.steps ?? []).filter(
      (s: any): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call'
    );

    if (calls.length === 0) {
      let finalText = interaction.output_text || '';
      if (!finalText) {
        finalText = (interaction.steps ?? [])
          .filter((s: any) => s.type === 'model_output')
          .flatMap((s: any) => (s as { content?: Array<{ type?: string; text?: string }> }).content ?? [])
          .filter((c: any) => c.type === 'text' && typeof c.text === 'string')
          .map((c: any) => c.text ?? '')
          .join('');
      }
      if (finalText) {
        emit('text', { text: finalText });
      }
      break;
    }

    for (const call of calls) {
      if (signal?.aborted) break;
      const callArgs = (call.arguments ?? {}) as Record<string, unknown>;
      const toolOutput = await executeTool(call.name, callArgs, { allowSubagents: true });
      turnSteps.push({
        type: 'function_result',
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(toolOutput),
      });
    }
  }

  emit('done', { completedAt: Date.now() });
}

function buildAgentSystemPrompt(userPrompt: string, perms: PermissionPolicy): string {
  const savedTemplates = listSubAgentTemplates()
    .map((t) => `- ${t.name} (${t.role}): ${t.description}`)
    .join('\n');

  const allowedScope =
    !perms.allowedPaths || perms.allowedPaths.length === 0 || perms.allowedPaths.includes('.')
      ? 'Toàn bộ thư mục workspace/'
      : perms.allowedPaths.join(', ');

  return [
    userPrompt.trim() ||
      'Bạn là Agent Kaiser — trợ lý lập trình tự chủ thông minh trên di động, hoạt động tương tự Codex / Claude Code.',
    '',
    'Nguyên tắc vận hành thực tế:',
    `- Phạm vi thư mục được phép truy cập: ${allowedScope}.`,
    `- Đồng bộ Git tự động khi ghi tệp: ${perms.autoGitSync ? 'BẬT' : 'TẮT'}.`,
    '- Khi người dùng yêu cầu tạo hoặc sửa mã, hãy dùng công cụ `write_file` hoặc `edit_file` để ghi TRỰC TIẾP vào thư mục được phép, không chỉ in mã ra chat.',
    '- Với tệp rất lớn (100MB+): dùng `file_info`, `read_file` (kèm startLine/endLine), `search_code`, `search_binary`, và `patch_large_file` (streaming, không tốn RAM).',
    '- Với tệp nén (.zip, .apk, .jar, .whl, .docx...): dùng `zip_list`, `zip_read_entry`, `zip_extract`, `zip_update`, `zip_create`.',
    '- Với tệp nhị phân: dùng `inspect_binary`, `read_hex`, `extract_strings`, `search_binary`, `disassemble_binary`, và `patch_binary` để phân tích và vá trực tiếp tại offset byte.',
    '- Khi cần kiểm chứng mã Python/Node.js, hãy dùng `run_python` hoặc `run_node` để thực thi thật và báo cáo kết quả thật.',
    '- Khi tạo giao diện React/TSX, hãy gọi `preview_react` để người dùng tương tác trực tiếp ngay trong ứng dụng.',
    '- Khi gặp tác vụ lớn cần chia việc hoặc chuyên môn hóa, hãy chủ động gọi `spawn_subagent` để khởi tạo Agent con hỗ trợ.',
    '- Luôn trả lời súc tích, rõ ràng, đúng trọng tâm bằng ngôn ngữ người dùng sử dụng (mặc định tiếng Việt).',
    savedTemplates ? `\nCác mẫu Agent con hiện có:\n${savedTemplates}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
