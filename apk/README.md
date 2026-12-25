# Thư mục APK — Agent Kaiser

Môi trường máy chủ hiện tại không có sẵn Android SDK / Java / Gradle nên không thể biên dịch trực tiếp tệp `.apk` tại đây. Dự án đã được tích hợp sẵn cấu hình **Capacitor** (`capacitor.config.json`) và **GitHub Actions** (`.github/workflows/build-apk.yml`) để tự động xuất tệp `apk/Agent-Kaiser.apk` thật ngay khi bạn đẩy mã lên GitHub.

## Cách lấy file `Agent-Kaiser.apk`

1. Đẩy mã nguồn này lên kho GitHub của bạn (nhánh `main` hoặc `master`).
2. Vào tab **Actions** trên GitHub → chọn workflow **Build Agent Kaiser APK**.
3. Sau khi chạy xong, tải artifact **Agent-Kaiser-APK** — bên trong là tệp cài đặt **`Agent-Kaiser.apk`**.
4. Nếu tạo tag phiên bản (ví dụ `v1.0.0`) rồi push tag đó, GitHub sẽ tự tạo Release kèm sẵn file `Agent-Kaiser.apk`.

## Kết nối backend cho APK (quan trọng)

Ứng dụng **Agent Kaiser** sử dụng backend Node/Express (`/api/*`) để gọi Gemini API, chạy Python/Node.js, đọc tệp 100MB+, ZIP, nhị phân và Git. Vì vậy khi build APK trên GitHub, hãy đặt biến repo (Settings → Secrets and variables → Actions → Variables):

- Tên biến: `AGENT_KAISER_SERVER_URL`
- Giá trị: URL máy chủ đang chạy của bạn (ví dụ `https://your-app.run.app`)

Hoặc nhập trực tiếp URL này khi chạy thủ công workflow (**Run workflow** → ô `server_url`).
