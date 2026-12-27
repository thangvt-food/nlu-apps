# NLU Hub

Ứng dụng desktop (Rust + Tauri 2) tổng hợp thời khóa biểu và các dịch vụ học vụ của
**Trường Đại học Nông Lâm TP.HCM (HCMUAF)** trên cổng đào tạo `dkmh.hcmuaf.edu.vn`.

Thay thế bản web Next.js cũ bằng một app native: toàn bộ kết nối, phiên đăng nhập, cache
và xuất lịch nằm trong nhân Rust; giao diện là HTML/CSS/JS thuần nhúng trong binary, **không
cần Node/npm khi build**.

Giao diện theo **Material 3 Expressive (Android native)**: nền tối tonal, màu nhấn
lavender, navigation rail kiểu Android tablet, bo góc lớn, pill buttons, ripple và
chuyển động shared-axis/spring; vẫn ưu tiên bàn phím (`Alt+1…5` chuyển mục, `Alt+D` dữ
liệu mẫu, `F1` mở bảng phím tắt kiểu cheatsheet).

![Tổng quan](docs/screenshots/home.png)

## Tính năng

| Màn hình | Nội dung |
| --- | --- |
| **Tổng quan** | Lớp tiếp theo, lịch hôm nay, ĐTB tích luỹ, kỳ thi gần nhất, trạng thái đăng ký. |
| **Thời khóa biểu** | Lưới tuần theo tiết + chế độ danh sách theo ngày, chọn học kỳ/tuần, chi tiết buổi học, xuất `.ics`. |
| **Bảng điểm** | Điểm theo học kỳ, đầu điểm thành phần, ĐTB tích luỹ hệ 10/hệ 4, xếp loại. |
| **Lịch thi** | Giữa kỳ / cuối kỳ, theo tháng, đếm ngược ngày thi, chi tiết phòng thi. |
| **Đăng ký môn** | Cửa sổ đăng ký, thông tin sinh viên, môn đã ghi danh, tìm/lọc nhóm tổ theo sĩ số. |

| Thời khóa biểu | Bảng điểm |
| --- | --- |
| ![](docs/screenshots/tkb-grid.png) | ![](docs/screenshots/grades.png) |
| **Lịch thi** | **Đăng ký môn** |
| ![](docs/screenshots/exams.png) | ![](docs/screenshots/dang-ky-mon.png) |

Thời khóa biểu dạng danh sách: [`docs/screenshots/tkb-agenda.png`](docs/screenshots/tkb-agenda.png).

## Kiến trúc

```
src-tauri/            Nhân Rust (không có Node ở bất kỳ bước build nào)
  src/dkmh.rs         Client HTTP tới cổng DKMH: đăng nhập, refresh token, các endpoint
  src/commands.rs     #[tauri::command], quản lý phiên, cache khi mất mạng, xuất .ics
  src/store.rs        Lưu phiên/tài khoản (quyền 0600) và cache trong thư mục dữ liệu app
  src/ics.rs          Dựng file iCalendar (RFC 5545, VTIMEZONE Asia/Ho_Chi_Minh, gấp dòng 74 byte)
  src/error.rs        AppError { code, message } trả về cho webview
ui/                   Giao diện: HTML + CSS + ES module thuần (không bundler)
  js/api.js           Cầu nối duy nhất sang Rust qua window.__TAURI__.core.invoke
  js/sample.js        Dữ liệu mẫu tự sinh (tên môn/giảng viên đều giả định)
  js/view-*.js        Năm màn hình
.github/workflows/    Build đa nền tảng + phát hành GitHub Release công khai
```

- **Mạng & TLS**: `reqwest` + `rustls` (không cần OpenSSL, không tắt kiểm tra chứng chỉ).
  Mọi request đi qua `Bearer` token; khi gặp 401/403 sẽ tự refresh rồi thử lại một lần.
- **Offline**: mỗi payload thành công được ghi vào `cache/<khoá>.json`; khi cổng đào tạo
  lỗi hoặc bảo trì, màn hình hiển thị bản lưu kèm thời điểm.
- **Cổng mặc định**: `https://dkmh.hcmuaf.edu.vn`; có thể đổi bằng biến môi trường
  `NLU_BASE_URL` khi cần thử với cổng khác.
- **Bảo mật**: webview không bao giờ nhận mật khẩu; mật khẩu chỉ được lưu (nếu người dùng
  chọn "Lưu tài khoản") trong thư mục dữ liệu ứng dụng với quyền `0600` trên Unix/macOS.
  Đăng xuất xoá phiên, tài khoản đã lưu và toàn bộ cache.

## Chạy thử

Yêu cầu: Rust (stable) và các thư viện hệ thống của Tauri.

```bash
# Linux (Ubuntu/Debian)
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev \
  libayatana-appindicator3-dev librsvg2-dev patchelf

# Chạy thẳng từ mã nguồn (UI đã nhúng sẵn, không cần Node)
cargo run --manifest-path src-tauri/Cargo.toml
```

Muốn tạo gói cài đặt cục bộ:

```bash
cargo install tauri-cli --version "^2" --locked
cargo tauri build        # kết quả trong src-tauri/target/release/bundle/
```

### Phím tắt

| Phím | Tác dụng |
| --- | --- |
| `Alt+1` … `Alt+5` | Chuyển nhanh Tổng quan / TKB / Bảng điểm / Lịch thi / Đăng ký môn |
| `Alt+D` | Bật/tắt chế độ dữ liệu mẫu |
| `Esc` | Đóng panel chi tiết |
| `F1` | Mở bảng phím tắt (cheatsheet) |
| `Tab` / `Enter` | Focus các ô môn học trong TKB và mở chi tiết bằng bàn phím |

## Chế độ dữ liệu mẫu

Chưa có tài khoản vẫn xem được toàn bộ giao diện: bật công tắc **Xem dữ liệu mẫu**
(hoặc `Alt+D`). Toàn bộ tên môn, giảng viên, điểm trong chế độ này là dữ liệu giả định
sinh tại `ui/js/sample.js` — **bản phát hành công khai không kèm dữ liệu cá nhân hay tài
khoản của bất kỳ ai.**

## Phát hành công khai qua GitHub Actions

Workflow `.github/workflows/release.yml`:

- **Chạy thử** (`workflow_dispatch` hoặc bấm *Run workflow* trên tab Actions): chạy
  `cargo test`, chỉ build **Linux** rồi upload **Artifacts** của run (không tạo release).
  Artifact `nlu-hub-linux-test-build` gọn nhẹ gồm:
  - `nlu-hub-linux-x86_64` (~6.5 MB): binary release, chạy trực tiếp nếu máy có `webkit2gtk-4.1`.
  - `arch-package/`: `PKGBUILD`, `.SRCINFO`, `*.tar.gz` (~2.7 MB) — dựng gói pacman bằng
    `makepkg -si` trên CachyOS/Arch.
- **Phát hành chính thức** (push tag `v*`): build thêm Windows (`.msi`, `.exe`) và
  macOS (`.dmg`), cùng đủ gói Linux (`.deb`, `.rpm`, `.AppImage`, gói pacman), sau đó đăng
  tất cả lên **GitHub Release công khai**:

```bash
# Cập nhật version trong src-tauri/tauri.conf.json + src-tauri/Cargo.toml, sau đó:
git tag v0.1.0
git push origin v0.1.0
```

## Phạm vi bản demo

- Đăng ký môn hiện **chỉ tra cứu** (nhóm tổ, sĩ số, môn đã ghi danh); thao tác ghi
  `w-xulydkmhsinhvien` chưa được mở để tránh gửi nhầm lên cổng đào tạo.
- Quá trình build và kiểm thử demo dùng dữ liệu mẫu; chưa đăng nhập bằng tài khoản thật
  nên đường đăng nhập/refresh với cổng DKMH cần được kiểm chứng thêm khi bạn đăng nhập.
- NLU Hub là ứng dụng ngoài, không phải sản phẩm chính thức của nhà trường.
