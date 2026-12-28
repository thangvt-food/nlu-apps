# Quy tắc làm việc với repo NLU Hub

## Build & test

- **Không build bằng cargo ở máy local.** Mọi lượt thử đều đi qua GitHub Actions
  (`gh workflow run release.yml --ref main`), tải artifact `nlu-hub-linux-test-build` về chạy.
  UI được nhúng vào binary (`frontendDist: "../ui"`) nên sửa `ui/` mà không build lại là vô nghĩa.
- Artifact tải về để trong một thư mục mới, trống, chỉ chứa nó.

## Test giao diện trên máy của thangvt-food (Hyprland + XWayland)

- Chạy app với `WAYLAND_DISPLAY` bị bỏ trống để nó rơi về XWayland.
- **Luôn mở app ở workspace trống/workspace mới**, không đặt đè lên workspace đang có cửa sổ
  khác (trình duyệt, WPS, chat). Lý do: input giả lập (XTEST) bắn theo toạ độ màn hình, nếu
  cửa sổ khác đang chiếm vùng đó thì click rơi vào app của người dùng.
  Công thức focus **theo address** (đọc `address` từ `hyprctl clients -j`) — đáng tin cả khi có cửa sổ
  khác cùng workspace:
  ```bash
  hyprctl dispatch 'hl.dsp.focus({window = (function() for _,w in ipairs(hl.get_windows()) do if w.address == "0xADDR" then return w end end end)()})'
  hyprctl dispatch 'hl.dsp.window.move({workspace = 5, follow = false})'          # không cắt màn user
  hyprctl dispatch 'hl.dsp.focus({window = hl.get_windows({workspace = 1})[1]})'  # trả lại ws user
  ```
  `hl.get_windows({workspace = <id>})[1]` hợp lệ nhưng chỉ an toàn khi app nằm một mình trong ws đó.
- **`hl.get_windows` không nhận bộ lọc `class`, `title`, `address` hay `pid`.** Gọi kiểu đó không báo
  lỗi mà trả về *mọi* cửa sổ, nên `[1]` là cửa sổ bất kỳ — đã hai lần đẩy nhầm kitty của người dùng
  sang workspace khác. Muốn chắc thì so `address` trong `hyprctl activewindow -j` sau mỗi dispatch.
- **Mọi `hyprctl dispatch` đều in `ok` kể cả khi không làm gì** — đừng tin stdout, luôn xác minh
  bằng `activewindow`/`clients`. `hl.dsp.workspace` là table (gọi dạng hàm báo
  `attempt to call a table value`); `hl.dsp.exec` không tồn tại (xem `hl.exec_cmd`).
- Trước mỗi cú click/phím: xác nhận `hyprctl activewindow` đúng là cửa sổ app, sai thì dừng,
  không gửi input. Không dùng `hyprctl dispatch focuswindow address:...` hay `movetoworkspace` —
  Hyprland 0.57 (config Lua) parse tham số thành biểu thức Lua nên các cú pháp cũ báo
  `')' expected`; phải dùng dạng `hl.dsp.*({ ... })` như trên. `hyprctl keyword` cũng bị từ chối.
- Bấm và chụp phải ở **cùng một tiến trình** (animation ~0.4–1.2 s, tách tiến trình là lỡ).
- Test xong thì khôi phục: trả window focus về chỗ cũ, khôi phục `~/.local/share/vn.hcmuaf.nluhub/data/`
  nếu đã ghi dữ liệu demo vào đó. **Chạy lại app bằng `setsid`/`start_new_session`** và tìm tiến trình
  bằng `pgrep -x nlu-hub-linux-x` — binary chạy bằng đường dẫn tương đối nên `pgrep -f tb5/nlu-hub`
  không khớp, để sót instance cũ mở song song.

## Âm thanh

- WebKitGTK chỉ phát được khi có GStreamer `autoaudiosink`; gói cung cấp đã xác minh bằng cách giải
  nén package: `gst-plugins-good` → `usr/lib/gstreamer-1.0/libgstautodetect.so`.
  Thiếu thì app im lặng và in `GStreamer element autoaudiosink not found. Please install it` ra
  stderr — không phải lỗi code.
- Máy dev cũng **không có decoder audio nào** (`vorbisdec`, `mpg123audiodec`, `wavparse` đều missing),
  nên đừng đổ lỗi âm thanh cho việc thiếu asset; âm tổng hợp Web Audio chỉ cần đúng một gói trên.
  App tự probe `gst-inspect-1.0 autoaudiosink` và hiện chip "Thiếu bộ phát âm thanh" cạnh nút loa.
- Muốn cài/upgrade gói hệ thống: hỏi trước, không tự chạy `sudo`.
- Cài `gst-plugins-good` thất bại với `failed to retrieve ... 404` là bình thường: DB cục bộ còn trỏ
  bản `1.28.10-2` (mirror đã gỡ, chỉ còn `1.28.10-3`), và tệp trong `/home/pacman-cache` không kèm
  `.sig` trong khi `SigLevel = Required`. Lệnh đúng: `sudo pacman -Sy extra && sudo pacman -S gst-plugins-good`
  (gói này chốt phiên bản `gstreamer=1.28.10-3` nên sẽ kéo theo cả họ gstreamer).
- Cách chứng minh âm thanh ra loa, không đoán: `pactl list sink-inputs` phải còn một stream có
  `media.role = webaudio`, `application.process.binary = WebKitWebProcess`, `Corked: no`, `Mute: no`.
  Log app không còn dòng `autoaudiosink not found` và chip cạnh nút loa biến mất là đủ kết luận.
- **Đừng nghe bằng `pw-record --target <monitor>`:** nó bỏ qua `--target`, ghi nhầm nguồn mặc định
  (kiểm tra bằng `pactl list source-outputs` — `Source:` trỏ mic chứ không phải sink). Tín hiệu thu
  được là mic bắt loa, nên luôn có nền ~-20 dBFS; muốn chắc thì ghi một tệp toàn số 0 rồi chạy lại
  bộ phân tích (rms phải ra 0.0000) trước khi kết luận "app tự phát tiếng".
- **Không mute stream của người dùng để thử.** Script mute-test có `set -e` chết giữa chừng đã để lại
  `Mute: yes` trên stream webaudio và người dùng mất tiếng thật; nếu buộc phải mute thì gỡ trong cùng
  một lệnh và in trạng thái xác nhận. `pgrep -x WebKitWebProcess` không bao giờ khớp (tên >15 ký tự)
  nên phép SIGSTOP "đóng băng app" coi như vô nghĩa — dùng `pgrep -f`.
