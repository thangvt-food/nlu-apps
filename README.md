# NLU Hub

Ứng dụng desktop (Rust + Tauri 2) tổng hợp thời khóa biểu và các dịch vụ học vụ của
**Trường Đại học Nông Lâm TP.HCM (HCMUAF)** trên cổng đào tạo `dkmh.hcmuaf.edu.vn`.

Thay thế bản web Next.js cũ bằng một app native: toàn bộ kết nối, phiên đăng nhập, cache
và xuất lịch nằm trong nhân Rust; giao diện là HTML/CSS/JS thuần nhúng trong binary, **không
cần Node/npm khi build**.

Giao diện theo **Material 3 Expressive (Android native)**: nền tối tonal, màu nhấn
lavender, navigation rail kiểu Android tablet, bo góc lớn, pill buttons, ripple và
chuyển động shared-axis/spring; vẫn ưu tiên bàn phím (`Alt+1…9` chuyển mục, `Alt+D` dữ
liệu mẫu, `F1` mở bảng phím tắt kiểu cheatsheet).

![Tổng quan](docs/screenshots/home.png)

## Tính năng

| Màn hình | Nội dung |
| --- | --- |
| **Tổng quan** | Lớp tiếp theo, lịch hôm nay, ĐTB tích luỹ, kỳ thi gần nhất, trạng thái đăng ký. |
| **Thời khóa biểu** | Lưới tuần theo tiết + chế độ danh sách theo ngày, chọn học kỳ/tuần, chi tiết buổi học, xuất `.ics`. |
| **Bảng điểm** | Điểm theo học kỳ, đầu điểm thành phần, ĐTB tích luỹ hệ 10/hệ 4, xếp loại. |
| **Lịch thi** | Giữa kỳ / cuối kỳ, theo tháng, đếm ngược ngày thi, chi tiết phòng thi. |
| **Đăng ký môn** | Cửa sổ đăng ký, thông tin sinh viên, môn đã ghi danh, tìm/lọc nhóm tổ theo sĩ số; **ghi danh / huỷ ghi danh** khi cổng mở (có xác nhận). |
| **Đánh giá** | **Khảo sát giảng viên** (đợt khảo sát, bộ câu hỏi, tự điền điểm & nộp hàng loạt có xác nhận, xem trước) và **Điểm rèn luyện DRL** (đăng nhập riêng, cấp điểm nhanh, bảng điểm chi tiết + sửa điểm, chấm theo MSSV chia 7 nhóm). |
| **Dịch vụ** | **NLS**: Việc làm, Đồ thất lạc, GPLX 2 bánh (native, công khai); Nhà trọ, Giấy xác nhận, Cập nhật thông tin, Lịch sử đăng ký mở trong cửa sổ NLS ngay trong app để giữ phiên Google. |
| **Học vụ** | Port từ cổng DKMH chính thức: **Học phí** (tổng hợp + chi tiết từng kỳ), **CTĐT** (môn theo học kỳ, đã đạt/đang học), **Môn tiên quyết**, **Thông báo**, **Lý lịch** (kèm địa chỉ), **Góp ý kiến** (xem + gửi). Tổng quan cũng có thẻ tín chỉ tích luỹ/tổng CTĐT, ĐRL, học phí còn nợ, cố vấn học tập, cảnh báo học vụ. |
| **Trò chơi** | Mini-game cho làm việc nhóm, chạy offline không cần đăng nhập: **Bánh xe may mắn** (quay có kết quả thật, loại người đã trúng), **Chia nhóm ngẫu nhiên** (theo số nhóm hoặc sĩ số mỗi nhóm), **Chia việc** (phát round-robin, lệch tối đa 1 việc), **Bốc thăm / đồng xu / xúc xắc**. Có âm thanh tổng hợp + hiệu ứng quay/lật/giấy bắn (tắt bằng nút loa, tự tôn trọng `prefers-reduced-motion`). Dán danh sách kiểu gì cũng tách được (một dòng/người, dấu phẩy, số thứ tự, bản xuất CSV/DRL) và bảng phân tích ngay dưới ô nhập chỉ đúng dòng trùng/dòng mã số/tên in hoa rồi sửa hộ một click; lưu tối đa 6 danh sách theo lớp. Mỗi bạn trong danh sách được gắn một nhân vật chibi (9 tạo hình,
cùng tên luôn ra cùng hình) hiển thị ở tâm bánh xe, trong danh sách nhóm/việc và thẻ kết quả. |
| **Mã QR** | Nằm trong **Dịch vụ**, chạy 100% ngoại tuyến. **Quét**: kéo-thả ảnh vào thẻ, Ctrl+V ảnh từ clipboard, chọn tệp, hoặc dán chuỗi — bốn lượt thử (gốc → giãn tương phản → Otsu → ảnh lớn) và tách tối đa 3 mã trong một ảnh. Nhận diện liên kết (đánh dấu domain trường mình), Wi-Fi (che mật khẩu), vCard/MeCard, VietQR, dữ liệu nhị phân; **không bao giờ tự mở** link vừa quét. **Tạo**: QR nghệ thuật theo seed — kiểu ô, kiểu ô định vị, 8 bảng màu có cổng tương phản, viền, độ cách điệu, chèn ảnh nhân vật (tự nâng ECC nếu logo che nhiều). Mỗi ảnh vẽ đều được jsQR đọc lại tại chỗ, chip báo *Tự quét lại: khớp*, xuất PNG qua Rust. |

| Thời khóa biểu | Bảng điểm |
| --- | --- |
| ![](docs/screenshots/tkb-grid.png) | ![](docs/screenshots/grades.png) |
| **Lịch thi** | **Đăng ký môn** |
| ![](docs/screenshots/exams.png) | ![](docs/screenshots/dang-ky-mon.png) |
| **Học vụ & học phí** | **Đánh giá khảo sát** |
| ![](docs/screenshots/hoc-vu.png) | ![](docs/screenshots/danh-gia.png) |
| **Điểm rèn luyện (DRL)** | **Dịch vụ sinh viên** |
| ![](docs/screenshots/drl.png) | ![](docs/screenshots/dich-vu.png) |

> Ảnh minh hoạ dùng dữ liệu mẫu giả định, vẽ lại đồng nhất theo design system của app
> bằng `scripts/make-shots.py` (nguồn: `docs/promo/shots/`).


## Video giới thiệu

[![NLU Hub — video giới thiệu](docs/promo/poster.png)](docs/promo/nlu-hub-promo-1080p.mp4)

Video ~88 giây (1920×1080, 30fps, H.264 + AAC) có **lời thoại tiếng Việt (song ngữ cho
tên riêng/công nghệ), phụ đề khớp từng từ, nhạc nền và hiệu ứng âm thanh**; dựng hoàn toàn bằng Python (PIL + numpy) +
`ffmpeg`, không dùng template/CapCut.

- Ảnh sản phẩm chuẩn hoá (9 màn, 1680×1050): `docs/promo/shots/` — vẽ bởi
  `scripts/make-shots.py`, không còn banner demo.
- Kịch bản & storyboard: [`docs/promo/script.md`](docs/promo/script.md).
- Lời thoại + mốc từng từ: `docs/promo/voice/` (`timing.json` + mp3), sinh bởi
  `scripts/make-voice-gtts.py` (gTTS song ngữ vi + en, đã cắt khoảng lặng, cân RMS, EQ + nén) hoặc
  `scripts/make-voice.py` (Edge TTS neural `vi-VN-HoaiMyNeural` khi service không chặn).
- Dựng video: `scripts/make-promo.py` — camera pan/zoom bám callout, chuyển cảnh, dialog
  xác nhận, kinetic type, nhạc synth 112 BPM tự mix + ducking theo giọng nói.

Dựng lại toàn bộ:

```bash
python3 scripts/make-shots.py
python3 scripts/make-promo.py render   # đọc docs/promo/voice + shots
# (tuỳ chọn) tạo lại voiceover: xem docstring scripts/make-voice-gtts.py / make-voice.py
```

## Kiến trúc

```
src-tauri/            Nhân Rust (không có Node ở bất kỳ bước build nào)
  src/dkmh.rs         Client HTTP tới cổng DKMH: đăng nhập, refresh token, các endpoint
  src/commands.rs     #[tauri::command], quản lý phiên, cache khi mất mạng, xuất .ics
  src/update.rs       Kiểm tra GitHub Releases: so semver, cache mốc kiểm tra, báo người dùng
  src/store.rs        Lưu phiên/tài khoản (quyền 0600), cache offline trong `cache/` và dữ
                      liệu người dùng tạo trong `data/` — tất cả trong thư mục dữ liệu app
  src/ics.rs          Dựng file iCalendar (RFC 5545, VTIMEZONE Asia/Ho_Chi_Minh, gấp dòng 74 byte)
  src/qr.rs           Tên tệp PNG an toàn + giải data URL base64 (chặn >8 MB, soi magic PNG)
  src/error.rs        AppError { code, message } trả về cho webview
ui/                   Giao diện: HTML + CSS + ES module thuần (không bundler)
  js/api.js           Cầu nối duy nhất sang Rust qua window.__TAURI__.core.invoke
  js/sample.js        Dữ liệu mẫu tự sinh (tên môn/giảng viên đều giả định)
  js/games-core.js    Logic thuần của màn Trò chơi: tách danh sách, RNG đều, chia nhóm/việc, lưu đĩa
  js/cast.js          Dàn nhân vật chibi: tên → avatar theo hash ổn định (không phải ngẫu nhiên)
  js/sfx.js           Âm thanh màn Trò chơi tổng hợp bằng Web Audio (không có file .wav trong repo)
  js/view-qr.js       Thẻ Mã QR: quét ảnh (kéo-thả/dán/chọn tệp) + tạo QR nghệ thuật theo seed
  js/qr-core.js       Logic thuần thẻ QR: phân loại payload (url/wifi/vcard/vietqr…), RNG theo seed, kho qr-v1
  js/qr-art.js        Vẽ QR nghệ thuật lên canvas: cổng tương phản, ô định vị bất biến, nâng ECC vì logo
  js/qr-vendor.js     Nạp hai lib QR bằng <script> classic — CSP script-src 'self' chặn CDN
  js/vendor/          jsQR 1.4.0 (Apache-2.0) · qrcode-generator 1.4.4 (MIT), mã gốc không sửa
  assets/             Ảnh WebP cho màn Trò chơi (9 avatar, 4 áp phích, phông lab) — ~180 KB
  js/view-*.js        Chín màn hình
.github/workflows/    Build đa nền tảng + phát hành GitHub Release công khai
```

- **Mạng & TLS**: `reqwest` + `rustls` (không cần OpenSSL, không tắt kiểm tra chứng chỉ).
  Mọi request đi qua `Bearer` token; khi gặp 401/403 sẽ tự refresh rồi thử lại một lần.
- **Offline**: mỗi payload thành công được ghi vào `cache/<khoá>.json`; khi cổng đào tạo
  lỗi hoặc bảo trì, màn hình hiển thị bản lưu kèm thời điểm.
- **Dữ liệu tự tạo**: danh sách lớp + thống kê lượt chơi của màn Trò chơi nằm ở
  `data/games-v1.json` (ghi qua `hub_get`/`hub_set`, khoá bị chặn ký tự lạ), **đăng xuất không xoá**
  vì đăng xuất chỉ dọn `cache/`.
- **Thẻ Mã QR**: hai lib QR được vendor nguyên văn trong `ui/js/vendor/` (jsQR 1.4.0 **Apache-2.0**,
  qrcode-generator 1.4.4 MIT) vì CSP `script-src 'self'` chặn CDN. Window đặt `dragDropEnabled: false`
  để DOM nhận được `dataTransfer.files` — hệ quả là app phải tự chặn thả tệp ở những chỗ khác, xem
  `bindShell()` trong `ui/js/app.js`. Library chỉ giải/mã hoá, phần art tự vẽ nên tái tạo được từ seed.
  Ảnh không ghi xuống đĩa và không rời máy; chỉ chuỗi giải được vào `data/qr-v1.json` (kèm tham số art).
- **Ảnh nhân vật Trò chơi**: PNG gốc 1024 px (ImageGen, chủ đề "nhà khoa học nhí") nằm ngoài repo;
  `python3 scripts/make-game-art.py` cắt lưới 3×3 thành 9 avatar, đổi nền navy sang tím sẫm cho khớp
  `--md-surface` rồi nén WebP vào `ui/assets/` (~180 KB, nhúng thẳng vào binary). Vì `frontendDist`
  sao chép toàn bộ `ui/`, sửa ảnh mà không build lại là vô nghĩa.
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
| `Alt+1` … `Alt+9` | Chuyển nhanh Tổng quan / TKB / Bảng điểm / Lịch thi / Đăng ký môn / Đánh giá / Dịch vụ / Học vụ / Trò chơi |
| `Alt+D` | Bật/tắt chế độ dữ liệu mẫu |
| `Alt+M` | Đổi Lưới / Danh sách trong Thời khóa biểu |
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
  - `nlu-hub-linux-x86_64` (~7.9 MB): binary release, chạy trực tiếp nếu máy có `webkit2gtk-4.1`.
  - `arch-package/`: `PKGBUILD`, `.SRCINFO`, `*.tar.gz` (~2.7 MB) — dựng gói pacman bằng
    `makepkg -si` trên CachyOS/Arch.
- **Phát hành chính thức** (push tag `v*`): build thêm Windows (`.msi`, `.exe`) và
  macOS (`.dmg`), cùng đủ gói Linux (`.deb`, `.rpm`, `.AppImage`, gói pacman), sau đó gom vào
  một **GitHub Release công khai** kèm `latest.json` — tệp manifest mà app đọc để tự cập nhật.

```bash
# Cập nhật version trong src-tauri/tauri.conf.json + src-tauri/Cargo.toml, sau đó:
git tag v0.2.3
git push origin v0.2.3
```

### Tự cập nhật từ GitHub Releases

Mỗi lần mở app (và tối đa một lần mỗi 24 giờ), nhân Rust gọi
`api.github.com/repos/thangvt-food/nlu-apps/releases/latest`, so `tag_name` với phiên bản đang chạy
rồi lưu mốc kiểm tra vào `data/update-check.json`. Có bản mới thì thanh trên cùng hiện nút
**Bản mới vX.Y.Z**; bấm vào sẽ xem ghi chú và cập nhật luôn trong app, không phải tải tay.

Bấm **Cập nhật lên vX.Y.Z** thì:

1. `plugin:updater|check` tải `latest.json` từ release mới nhất và đối chiếu chữ ký minisign của
   gói cài đặt với `pubkey` đã nhúng trong `src-tauri/tauri.conf.json`.
2. `download_and_install` tải theo `%` rồi ghi đè đúng các tệp của app; không chạy tệp nào khác.
3. Linux/macOS không tự mở lại sau khi cài, nên app gọi lệnh `restart_app` (`AppHandle::restart`).

Cần biết:

- **Trên Arch/CachyOS hãy chạy bản `.AppImage`.** Updater chỉ thay được tệp mà nó quản lý; nếu cài
  bằng `makepkg -si` thì vẫn nâng cấp như cũ (`git pull` + `makepkg -si`), app sẽ báo không cập nhật
  tự động được chứ không làm hỏng gói đang cài.
- `cargo tauri build` cần hai GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY` và
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Thiếu là build dừng ngay ở bước ký (`createUpdaterArtifacts`
  đang bật). Job `build` truyền secret cho cả ba hệ điều hành, job `publish` gom `*.sig` và chạy
  `.github/scripts/updater-manifest.py` để sinh `latest.json`.
- Khoá ký nằm ở `~/.tauri/nlu-hub.key` cùng `~/.tauri/nlu-hub.password` (chmod 0600), public key
  tương ứng đã commit trong `tauri.conf.json`. **Mất private key thì các bản sau không cập nhật được
  trên máy đã cài bản cũ** — nhớ sao lưu; nếu buộc phải đổi khoá thì cập nhật `pubkey` và yêu cầu
  người dùng cài tay lại một lần.
- Tự cập nhật chạy với Windows `.msi`, Linux `.AppImage`, macOS `.app.tar.gz`; các gói còn lại
  (`.deb`, `.rpm`, `.dmg`, gói pacman) vẫn chỉ để tải tay từ trang phát hành.
- Mọi request cập nhật đi từ Rust nên CSP của webview không cần mở thêm nguồn nào; lỗi mạng thì im
  lặng, không báo gì.


## Phạm vi & lưu ý

- Chế độ demo chỉ có dữ liệu mẫu cho các màn học vụ; **Đánh giá** và **Dịch vụ cần kết nối thật**.
- Ngược lại, màn **Trò chơi** không gọi bất kỳ cổng nào: dùng được khi chưa đăng nhập, khi mất
  mạng, và cũng không gửi danh sách tên của lớp đi đâu cả.
- Âm thanh Trò chơi do webview tự tổng hợp (Web Audio) — repo không chứa file `.mp3`/`.ogg` nào.
  Trên Linux, WebKit phát qua GStreamer `autoaudiosink` (thuộc `gst-plugins-good`); máy thiếu gói
  này thì app vẫn chạy bình thường nhưng **không kêu**. Nhân Rust kiểm `gst-inspect-1.0 autoaudiosink`
  một lần rồi gắn bảng **Thiếu bộ phát âm thanh** cạnh nút loa, không để người dùng đoán.
  Không nhúng sample tải từ nguồn free vì máy đó cũng chưa có luôn bộ giải mã
  (`vorbisdec`, `mpg123audiodec`, `wavparse` đều không có) — âm tổng hợp chỉ cần đúng một gói.

  ```bash
  sudo pacman -S gst-plugins-good    # Arch/CachyOS
  sudo apt install libgstreamer-plugins-good1.0-0   # Debian/Ubuntu
  ```
- Ghi danh/huỷ môn (DKMH), nộp khảo sát (zms), lưu điểm rèn luyện (DRL) là thao tác **ghi thật** lên
  hệ thống của trường, luôn có hộp thoại xác nhận trước khi gửi.
- DRL dùng tài khoản riêng của `dgrl.hcmuaf.edu.vn`; phiên DRL chỉ lưu trong bộ nhớ tạm.
- "Chấm theo MSSV" chia lớp thành 7 nhóm cố định bằng hàm băm MSSV (không dùng danh sách
  chấm viên cứng), MSSV của chính bạn luôn bị loại khỏi danh sách chấm.
- NLS Online bảo vệ bằng Google OAuth, nên các mục cần phiên NLS mở trong cửa sổ NLS
  ngay trong app (cookie do webview giữ); các mục công khai được port native.
- Chưa port: gửi email nhắc nhở DRL (qua Google Apps Script) và thông báo kết quả khảo sát qua
  Telegram bot (cần secret phía server); cập nhật lý lịch/địa chỉ mới và đóng học phí online
  (mở cổng DKMH khi cần thanh toán); Hoá đơn điện tử & Chuẩn đầu ra CTĐT chưa có API trả dữ liệu
  ổn định cho tài khoản sinh viên.
- NLU Hub là ứng dụng ngoài, không phải sản phẩm chính thức của nhà trường.
