"""Lời thoại chung cho các script tạo voiceover NLU Hub.

Cú pháp [en]...[/en] đánh dấu đoạn đọc bằng giọng tiếng Anh (tên riêng, tên công nghệ).
Các từ tiếng Anh không cần thiết được Việt hoá để giọng đọc tự nhiên:
app → ứng dụng, tab → giữ tiếng Anh ([en]tab[/en]), native → ứng dụng gốc,
file .ics → tệp ICS, link → đường dẫn.
"""
import re

LINES = [
    ("hook", "Mỗi kỳ học, bạn phải mở bao nhiêu [en]tab[/en]? Lịch học, điểm số, học phí… quên mất?"),
    ("reveal", "Đây rồi! [en]NLU Hub[/en] — ứng dụng máy tính cho sinh viên Đại học Nông Lâm thành phố Hồ Chí Minh. Gọn, nhanh, mượt như ứng dụng gốc."),
    ("overview", "Mở ứng dụng là thấy lớp sắp tới, lịch hôm nay, điểm tích luỹ, điểm rèn luyện và học phí còn nợ. Tất cả trong một màn hình."),
    ("tkb", "Thời khóa biểu lưới tuần hoặc danh sách. Chuyển tuần có hiệu ứng trượt, tự cuộn tới tuần đang chọn, và xuất tệp [en]ICS[/en] để đồng bộ [en]Google Calendar[/en]."),
    ("grades", "Bảng điểm từng học kỳ, thang mười và hệ bốn. Lịch thi đếm ngược từng môn — không bỏ sót kỳ nào."),
    ("dkmh", "Đăng ký môn ngay trong ứng dụng: xem nhóm tổ, sĩ số, lịch học; ghi danh hay huỷ chỉ một cú nhấp, có xác nhận rõ ràng."),
    ("hocvu", "Học phí từng kỳ, chương trình đào tạo, môn tiên quyết, thông báo, lý lịch và gửi góp ý — gọn trong mục Học vụ."),
    ("eval", "Khảo sát giảng viên tự động, gửi hàng loạt phiếu còn thiếu. Điểm rèn luyện có công cụ tính điểm và nhập liệu hàng loạt."),
    ("services", "Việc làm, nhà trọ, đồ thất lạc, thi giấy phép lái xe và cổng [en]NLS Online[/en] — mở ngay trong ứng dụng, không cần nhớ đường dẫn."),
    ("tech", "Viết bằng [en]Rust[/en] và [en]Tauri 2[/en] — nhẹ, bảo mật, bộ nhớ đệm xem được khi mất mạng. Miễn phí, mã nguồn mở, trên [en]Windows[/en], [en]Mac OS[/en] và [en]Linux[/en]."),
    ("cta", "[en]NLU Hub[/en] — học kỳ của bạn, gọn trong một ứng dụng. Tải ngay trên [en]GitHub[/en], đường dẫn ở phần mô tả. Nhớ để lại một ngôi sao nhé!"),
]

EN_TAG = re.compile(r"\[en\](.*?)\[/en\]")


def plain(text):
    return re.sub(r"\s+", " ", re.sub(r"\[/?en\]", "", text)).strip()


def split_lang(text):
    """Trả về [(lang, text), ...] đã tách theo thẻ [en]...[/en]."""
    out = []
    pos = 0
    for m in EN_TAG.finditer(text):
        before = text[pos:m.start()].strip()
        if before:
            out.append(("vi", before))
        inner = m.group(1).strip()
        if inner:
            out.append(("en", inner))
        pos = m.end()
    rest = text[pos:].strip()
    if rest:
        out.append(("vi", rest))
    return out
