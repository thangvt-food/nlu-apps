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
- Trước mỗi cú click/phím: xác nhận `hyprctl activewindow` đúng là cửa sổ app, sai thì dừng,
  không gửi input. Không dùng `hyprctl dispatch focuswindow address:...` — Hyprland 0.57 cần
  `hl.dsp.focus({window = hl.get_windows({class = "<class của app>"})[1]})`, và `class` đổi theo
  tên tệp nhị phân đang chạy.
- Bấm và chụp phải ở **cùng một tiến trình** (animation ~0.4–1.2 s, tách tiến trình là lỡ).
- Test xong thì khôi phục: trả window focus về chỗ cũ, khôi phục `~/.local/share/vn.hcmuaf.nluhub/data/`
  nếu đã ghi dữ liệu demo vào đó.

## Âm thanh

- WebKitGTK chỉ phát được khi có GStreamer `autoaudiosink` (thuộc `gst-plugins-good`).
  Thiếu thì app im lặng và in `GStreamer element autoaudiosink not found.` ra stderr — không phải
  lỗi code. Muốn cài/upgrade gói hệ thống: hỏi trước, không tự chạy `sudo`.
