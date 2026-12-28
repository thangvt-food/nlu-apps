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
  Trình tự đã kiểm chứng (đọc `class` từ `hyprctl clients -j`, đừng hardcode):
  ```bash
  hyprctl dispatch "hl.dsp.focus({window = hl.get_windows({class = \"$CLS\"})[1]})"
  hyprctl dispatch 'hl.dsp.window.move({workspace = 4, follow = true})'   # đưa sang ws trống
  hyprctl dispatch 'hl.dsp.focus({workspace = 1})'                        # trả lại màn của user
  ```
- Trước mỗi cú click/phím: xác nhận `hyprctl activewindow` đúng là cửa sổ app, sai thì dừng,
  không gửi input. Không dùng `hyprctl dispatch focuswindow address:...` hay `movetoworkspace` —
  Hyprland 0.57 (config Lua) parse tham số thành biểu thức Lua nên các cú pháp cũ báo
  `')' expected`; phải dùng dạng `hl.dsp.*({ ... })` như trên. `hyprctl keyword` cũng bị từ chối.
- Bấm và chụp phải ở **cùng một tiến trình** (animation ~0.4–1.2 s, tách tiến trình là lỡ).
- Test xong thì khôi phục: trả window focus về chỗ cũ, khôi phục `~/.local/share/vn.hcmuaf.nluhub/data/`
  nếu đã ghi dữ liệu demo vào đó.

## Âm thanh

- WebKitGTK chỉ phát được khi có GStreamer `autoaudiosink`; gói cung cấp đã xác minh bằng cách giải
  nén package: `gst-plugins-good` → `usr/lib/gstreamer-1.0/libgstautodetect.so`.
  Thiếu thì app im lặng và in `GStreamer element autoaudiosink not found. Please install it` ra
  stderr — không phải lỗi code.
- Máy dev cũng **không có decoder audio nào** (`vorbisdec`, `mpg123audiodec`, `wavparse` đều missing),
  nên đừng đổ lỗi âm thanh cho việc thiếu asset; âm tổng hợp Web Audio chỉ cần đúng một gói trên.
  App tự probe `gst-inspect-1.0 autoaudiosink` và hiện chip "Thiếu bộ phát âm thanh" cạnh nút loa.
- Muốn cài/upgrade gói hệ thống: hỏi trước, không tự chạy `sudo`. Lệnh cho máy dev:
  `sudo pacman -S gst-plugins-good` (gói thường đã nằm sẵn trong `/home/pacman-cache`).
