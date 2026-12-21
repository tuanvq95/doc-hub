# doc-hub

Trang web xem tài liệu: liệt kê các file `.html` / `.md` trong các thư mục (kể cả thư mục nằm ngoài dự án), bấm vào để đọc trực tiếp trên trình duyệt.

## Yêu cầu

- Windows
- Python 3 (kiểm tra bằng lệnh `python --version` trong Command Prompt)

## Bắt đầu nhanh

1. Giải nén file zip ra bất kỳ thư mục nào.
2. Bỏ tài liệu vào các thư mục (mặc định):
   - File `.html` → `docs/`
   - File `.md` (markdown) → `docs/md/`
3. Double-click `manage.cmd` → menu quản lý server → chọn `1` (chạy nền) hoặc `2` (console).
4. Mở trình duyệt tại `http://localhost:9091`.

Thêm / sửa / xóa tài liệu xong chỉ cần **refresh trình duyệt**, không cần khởi động lại server.

## Giao diện web (`index.html`)

- **Tìm kiếm** tài liệu theo tên ngay trên trang.
- **Đổi giao diện sáng/tối** bằng nút trên thanh tiêu đề (tự nhớ lựa chọn).
- **Đọc tài liệu**: `.html` mở trực tiếp; `.md` được render qua `doc-viewer.html` (markdown + highlight code).
- **Cài đặt thư mục (⚙️)**: thêm / xóa / kéo ☰ để sắp xếp các folder hiển thị trên trang, chọn icon cho từng folder.
  - Thêm folder bên trong dự án: nhập đường dẫn tương đối (ví dụ `docs/huong-dan/`).
  - Thêm **thư mục ngoài** (bất kỳ đâu trên máy): bấm nút 📂 chọn thư mục trên máy chạy server — server mount thư mục đó qua `mounts.json` và phục vụ tại `_ext/<id>/...`.
  - ⚠️ Thư mục ngoài **chỉ truy cập được từ localhost** (máy chạy server); máy khác trong LAN không xem được.
  - Cấu hình folder lưu trong `localStorage` của trình duyệt, không nằm trong repo.
- Tính năng chọn thư mục bằng hộp thoại có thể tắt bằng `"allowLocalPicker": false` trong `config.json` (nên tắt khi mở server cho máy khác truy cập).

## Quản lý server (`manage.cmd`)

Double-click `manage.cmd` để mở menu, đầu menu luôn hiện trạng thái (đang chạy / đã dừng, PID, địa chỉ, auto start):

| Phím | Chức năng |
| ---- | ----------- |
| 1 | Khởi động, chạy nền (ẩn cửa sổ) |
| 2 | Khởi động, chạy console (xem log trực tiếp, Ctrl+C để dừng) |
| 3 | Dừng |
| 4 | Khởi động lại (chọn lại chế độ) |
| 5 / 6 | Bật / tắt tự chạy cùng Windows |
| 7 | Xem log (`server.log`, chỉ có khi chạy nền) |
| 8 | Gỡ cài đặt: dừng server, tắt auto start, xóa file log/pid/trạng thái và (tùy chọn) `mounts.json` (giữ nguyên tài liệu và cấu hình) |

Dùng dòng lệnh (không menu):

```text
manage.cmd status | start [--background|--console] | stop | restart | autostart-on | autostart-off | uninstall [-y]
```

- Nếu di chuyển thư mục sang chỗ khác, chọn lại mục 5 để cập nhật auto start (menu sẽ cảnh báo khi cấu hình cũ).
- `start_server_doc_hub.vbs` vẫn dùng được: double-click để chạy nền nhanh, không hiện cửa sổ.

## Đổi port

1. Mở `config.json` bằng Notepad, sửa số trong `"port"` (ví dụ `8080`).
2. Khởi động lại server (`manage.cmd` → `4`).
3. Mở `http://localhost:<port mới>`.

Muốn máy khác trong mạng LAN truy cập: dùng `http://<IP máy chạy server>:<port>` (có thể cần cho phép port trong Windows Firewall). Lưu ý: tài liệu trong `docs/` vẫn chia sẻ được cho LAN, nhưng **thư mục mount ngoài** (`_ext/`) chỉ dùng được trên localhost.

## Xử lý sự cố

- **Không mở được trang:** kiểm tra server đang chạy, port đúng như trong `config.json`.
- **"Port ... đang bận":** port đã bị chương trình khác dùng → đổi port trong `config.json`.
- **Danh sách trống:** folder đó chưa có file `.html` / `.md` nào.
- **Nút 📂 không mở hộp thoại:** server thiếu `tkinter` → cài lại Python (thành phần mặc định, đủ dùng).
- **Lệnh `python` không chạy:** cài Python 3 và tick "Add Python to PATH" khi cài.

## Cấu trúc thư mục

| Thư mục / File | Vai trò |
| ---------------- | --------- |
| `docs/` | Tài liệu HTML mặc định của bạn |
| `docs/md/` | Tài liệu Markdown mặc định của bạn |
| `config.json` | Cấu hình `port`, `host`, `allowLocalPicker` (bật/tắt chọn thư mục từ trình duyệt) |
| `mounts.json` | Danh sách thư mục ngoài đã mount (tự sinh, không cần sửa tay) |
| `manage.cmd` / `manage.py` | Menu quản lý server: chạy, dừng, restart, auto start, gỡ cài đặt |
| `start_server_doc_hub.vbs` | Chạy nhanh server nền, ẩn cửa sổ |
| `server.py` | Server HTTP (UTF-8, mount thư mục ngoài `/api/pick-folder`) |
| `index.html` | Trang chính: danh sách tài liệu, tìm kiếm, cài đặt folder |
| `doc-viewer.html` | Trang đọc `.md` (render markdown, highlight code) |
| `assets/css/` | CSS dùng chung và theme |
