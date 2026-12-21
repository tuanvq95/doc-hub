# doc-hub

Trang web xem tài liệu: liệt kê các file tài liệu trong thư mục, bấm vào để đọc trực tiếp trên trình duyệt.

## Yêu cầu

- Windows
- Python 3 (kiểm tra bằng lệnh `python --version` trong Command Prompt)

## Bắt đầu nhanh

1. Giải nén file zip ra bất kỳ thư mục nào.
2. Bỏ tài liệu vào thư mục:
   - File `.html` → `docs/`
   - File `.md` (markdown) → `docs/md/`
3. Double-click `manage.cmd` → menu quản lý server → chọn `1` (chạy nền) hoặc `2` (console).
4. Mở trình duyệt tại `http://localhost:9091`.

Thêm / sửa / xóa tài liệu xong chỉ cần **refresh trình duyệt**, không cần khởi động lại server.

## Quản lý server (`manage.cmd`)

Double-click `manage.cmd` để mở menu, đầu menu luôn hiện trạng thái (đang chạy / đã dừng, PID, địa chỉ, auto start):

| Phím | Chức năng |
|------|-----------|
| 1 | Khởi động, chạy nền (ẩn cửa sổ) |
| 2 | Khởi động, chạy console (xem log trực tiếp, Ctrl+C để dừng) |
| 3 | Dừng |
| 4 | Khởi động lại (chọn lại chế độ) |
| 5 / 6 | Bật / tắt tự chạy cùng Windows |
| 7 | Xem log (`server.log`, chỉ có khi chạy nền) |
| 8 | Gỡ cài đặt: dừng server, tắt auto start, xóa file log/pid/trạng thái (giữ nguyên tài liệu và cấu hình) |

Dùng dòng lệnh (không menu):

```
manage.cmd status | start [--background|--console] | stop | restart | autostart-on | autostart-off | uninstall [-y]
```

- Nếu di chuyển thư mục sang chỗ khác, chọn lại mục 5 để cập nhật auto start (menu sẽ cảnh báo khi cấu hình cũ).
- `start_server_doc_hub.vbs` vẫn dùng được: double-click để chạy nền nhanh, không hiện cửa sổ.

## Đổi port

1. Mở `config.json` bằng Notepad, sửa số trong `"port"` (ví dụ `8080`).
2. Khởi động lại server (`manage.cmd` → `4`).
3. Mở `http://localhost:<port mới>`.

Muốn máy khác trong mạng LAN truy cập: dùng `http://<IP máy chạy server>:<port>` (có thể cần cho phép port trong Windows Firewall).

## Xử lý sự cố

- **Không mở được trang:** kiểm tra server đang chạy, port đúng như trong `config.json`.
- **"Port ... đang bận":** port đã bị chương trình khác dùng → đổi port trong `config.json`.
- **Danh sách trống:** chưa có file `.html` trong `docs/` hoặc `.md` trong `docs/md/`.
- **Lệnh `python` không chạy:** cài Python 3 và tick "Add Python to PATH" khi cài.

## Cấu trúc thư mục

| Thư mục / File | Vai trò |
|----------------|---------|
| `docs/` | Tài liệu HTML của bạn |
| `docs/md/` | Tài liệu Markdown của bạn |
| `config.json` | Cấu hình port/host |
| `manage.cmd` / `manage.py` | Menu quản lý server: chạy, dừng, restart, auto start, gỡ cài đặt |
| `start_server_doc_hub.vbs` | Chạy nhanh server nền, ẩn cửa sổ |
| `server.py` | Server HTTP |
| `index.html`, `doc-viewer.html`, `assets/` | Giao diện |
