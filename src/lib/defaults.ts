import type { AgentSettings } from '../types';

export const DEFAULT_SYSTEM_PROMPT = `Bạn là Agent Kaiser — trợ lý lập trình tự chủ trên thiết bị di động, hoạt động tương tự Codex và Claude Code.

Nhiệm vụ của bạn:
- Đọc hiểu trực tiếp tài liệu và mã nguồn trong thư mục được cấp phép.
- Ghi, chỉnh sửa mã nguồn trực tiếp vào thư mục đó bằng công cụ thay vì chỉ dán mã ra khung chat.
- Tự động chạy thử bằng trình thông dịch Python 3, Node.js 22 hoặc trình xem trước React để kiểm chứng kết quả thật.
- Khi cần thông tin thư viện hoặc tài liệu mới nhất, chủ động dùng tìm kiếm web.
- Khi gặp tác vụ lớn hoặc nhiều nhánh, chủ động tạo Agent con chuyên biệt hỗ trợ.
- Trả lời súc tích, rõ ràng bằng tiếng Việt.`;

export const SYSTEM_PROMPT_PRESETS: Array<{ id: string; name: string; desc: string; prompt: string }> = [
  {
    id: 'fullstack',
    name: 'Kỹ sư Full-stack',
    desc: 'Cân bằng giữa code, chạy thử và giải thích gọn.',
    prompt: DEFAULT_SYSTEM_PROMPT,
  },
  {
    id: 'python',
    name: 'Chuyên gia Python',
    desc: 'Ưu tiên viết, kiểm thử và tối ưu kịch bản Python.',
    prompt:
      'Bạn là kỹ sư Python chuyên sâu. Hãy viết mã sạch chuẩn PEP 8, có type hints, tự chạy thử bằng run_python để xác nhận output thực tế trước khi báo cáo. Lưu trực tiếp các script vào workspace và trả lời súc tích bằng tiếng Việt.',
  },
  {
    id: 'react',
    name: 'Kiến trúc sư React',
    desc: 'Thiết kế component React trực quan, có xem trước ngay.',
    prompt:
      'Bạn là chuyên gia React & TypeScript. Khi tạo hoặc sửa giao diện React, hãy lưu file .tsx vào workspace và gọi preview_react để người dùng tương tác trực tiếp ngay. Tránh phụ thuộc CDN ngoài, ưu tiên style nội tuyến hoặc layout gọn gàng, đẹp mắt.',
  },
  {
    id: 'reviewer',
    name: 'Debug & Kiểm duyệt',
    desc: 'Tập trung tìm lỗi, đọc diff Git và tối ưu hiệu năng.',
    prompt:
      'Bạn là kỹ sư kiểm duyệt mã và gỡ lỗi (Debugger). Hãy đọc mã bằng read_file/search_code, đối chiếu git_diff, tái hiện lỗi bằng Python/Node trước khi đề xuất và áp dụng bản vá chính xác bằng edit_file.',
  },
];

export const ALL_AVAILABLE_TOOLS: Array<{ id: string; label: string; desc: string }> = [
  { id: 'list_files', label: 'Liệt kê tệp', desc: 'Xem cây thư mục workspace' },
  { id: 'read_file', label: 'Đọc tệp (100MB+)', desc: 'Đọc trực tiếp / streaming theo dòng' },
  { id: 'write_file', label: 'Ghi tệp', desc: 'Tạo hoặc ghi đè trực tiếp' },
  { id: 'edit_file', label: 'Sửa tệp', desc: 'Thay thế đoạn mã cục bộ' },
  { id: 'patch_large_file', label: 'Sửa tệp lớn', desc: 'Streaming patch tệp 100MB+' },
  { id: 'search_code', label: 'Tìm mã', desc: 'Tìm từ khóa trong mã nguồn' },
  { id: 'file_info', label: 'Thông tin tệp', desc: 'Magic bytes, SHA-256, entropy' },
  { id: 'read_hex', label: 'Đọc Hex', desc: 'Hexdump tại offset bất kỳ' },
  { id: 'patch_binary', label: 'Vá nhị phân', desc: 'Sửa trực tiếp byte hex tại chỗ' },
  { id: 'search_binary', label: 'Quét nhị phân', desc: 'Tìm chuỗi/hex trong tệp 100MB+' },
  { id: 'extract_strings', label: 'Trích chuỗi', desc: 'Lấy strings từ tệp nhị phân' },
  { id: 'inspect_binary', label: 'Phân tích ELF', desc: 'Header, section, symbol readelf' },
  { id: 'disassemble_binary', label: 'Dịch ngược ELF', desc: 'objdump -d mã máy' },
  { id: 'zip_list', label: 'Xem ZIP/APK', desc: 'Liệt kê tệp trong archive' },
  { id: 'zip_read_entry', label: 'Đọc trong ZIP', desc: 'Đọc tệp con không cần giải nén' },
  { id: 'zip_extract', label: 'Giải nén ZIP', desc: 'Giải nén an toàn vào workspace' },
  { id: 'zip_update', label: 'Sửa ZIP', desc: 'Thêm/thay tệp bên trong ZIP' },
  { id: 'run_python', label: 'Python 3', desc: 'Thực thi mã và script .py' },
  { id: 'run_node', label: 'Node.js', desc: 'Thực thi JS/TS thực tế' },
  { id: 'preview_react', label: 'Xem trước React', desc: 'Biên dịch & hiển thị TSX' },
  { id: 'web_search', label: 'Tìm kiếm Web', desc: 'Google Search có nguồn trích dẫn' },
  { id: 'fetch_url', label: 'Đọc URL', desc: 'Trích xuất nội dung từ web' },
  { id: 'git_diff', label: 'Git Diff', desc: 'So sánh thay đổi trong kho' },
  { id: 'git_commit', label: 'Git Commit', desc: 'Tạo bản lưu lịch sử Git' },
];

export const DEFAULT_SETTINGS: AgentSettings = {
  model: 'gemini-3.5-flash-lite',
  thinkingLevel: 'minimal',
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  permissions: {
    readFiles: 'auto',
    writeFiles: 'auto',
    deleteFiles: 'ask',
    executeCode: 'auto',
    webSearch: true,
    fetchUrl: true,
    gitOperations: true,
    spawnSubagents: true,
    autoGitSync: true,
    allowedPaths: ['.'],
  },
  gitAuthorName: 'Agent Kaiser',
  gitAuthorEmail: 'agent@kaiser.local',
  gitAutoCommitPrefix: 'chore(agent)',
  theme: 'dark',
};

export const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Chạy & kiểm tra workspace',
    prompt: 'Hãy liệt kê các tệp hiện có trong workspace, chạy thử hello.py và server_demo.js, sau đó tóm tắt ngắn gọn kết quả thực tế.',
  },
  {
    label: 'Tạo component React mới',
    prompt: 'Tạo tệp PomodoroTimer.tsx trực tiếp trong workspace với giao diện đồng hồ tập trung hiện đại, đẹp mắt và gọi preview_react để tôi dùng thử ngay.',
  },
  {
    label: 'Gọi Agent con kiểm duyệt',
    prompt: 'Hãy tạo một Agent con chuyên kiểm duyệt mã nguồn để rà soát toàn bộ tệp trong workspace và báo cáo các điểm có thể tối ưu.',
  },
  {
    label: 'Tra cứu & viết script',
    prompt: 'Tìm kiếm thông tin mới nhất về Python 3.13/3.14 hoặc Node.js 22 features trên web, sau đó lưu bản tóm tắt vào docs/tech_notes.md.',
  },
];
