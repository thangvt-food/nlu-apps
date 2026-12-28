use crate::error::{AppError, Result};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;

/// PNG duy nhất app này xuất, nên chặn sớm thay vì ghi một tệp rác xuống đĩa người dùng.
const PNG_MAGIC: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_PNG_BYTES: usize = 8 * 1024 * 1024;

/// Tên tệp do webview đặt. Ký tự chữ/số của mọi ngôn ngữ được giữ nguyên (Windows lẫn
/// Linux/macOS đều cho phép), mọi thứ còn lại — đường dẫn, `<>:"\|?*`, khoảng trắng —
/// gấp lại thành một dấu `-`. Không bao giờ trả về tên rỗng hay tên tuyệt đối.
pub fn safe_name(raw: &str) -> String {
    let mut slug = String::new();
    let mut pending_dash = false;
    for ch in raw.chars() {
        if ch.is_alphanumeric() {
            if pending_dash && !slug.is_empty() {
                slug.push('-');
            }
            pending_dash = false;
            slug.extend(ch.to_lowercase());
        } else if !slug.is_empty() {
            pending_dash = true;
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    let body = slug.strip_prefix("qr-").unwrap_or(&slug);
    let body = if body.is_empty() { "ma-qr" } else { body };
    let mut stem: String = format!("qr-{body}").chars().take(40).collect();
    while stem.ends_with('-') {
        stem.pop();
    }
    format!("{stem}.png")
}

/// Giải `data:image/png;base64,…` (hoặc chuỗi base64 thô) thành nhị phân PNG đã soi magic.
pub fn decode_png(text: &str) -> Result<Vec<u8>> {
    let payload = match text.find("base64,") {
        Some(index) => &text[index + "base64,".len()..],
        None => text,
    };
    let compact: String = payload.chars().filter(|c| !c.is_whitespace()).collect();
    // base64 phình 4/3 — chặn từ lúc còn là chuỗi để không cấp phát vô hạn.
    if compact.len() > MAX_PNG_BYTES / 3 * 4 + 8 {
        return Err(AppError::new(
            "storage",
            "Ảnh lớn hơn 8 MB — chọn cỡ nhỏ hơn rồi lưu lại.",
        ));
    }
    let bytes = B64.decode(&compact).map_err(|error| {
        AppError::new(
            "storage",
            format!("Dữ liệu ảnh không phải base64 hợp lệ: {error}"),
        )
    })?;
    if bytes.len() > MAX_PNG_BYTES {
        return Err(AppError::new(
            "storage",
            "Ảnh lớn hơn 8 MB — chọn cỡ nhỏ hơn rồi lưu lại.",
        ));
    }
    if !bytes.starts_with(PNG_MAGIC) {
        return Err(AppError::new(
            "storage",
            "Dữ liệu không phải ảnh PNG.",
        ));
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ten_tieng_viet_giu_dau_con_duong_dan_bi_loai() {
        assert_eq!(
            safe_name("Nguyễn Văn Lễ — MSSV 20150123"),
            "qr-nguyễn-văn-lễ-mssv-20150123.png"
        );
        assert_eq!(safe_name("../../etc/passwd"), "qr-etc-passwd.png");
    }

    #[test]
    fn ten_luon_co_duoi_png_va_khong_qua_44_ky_tu() {
        assert_eq!(safe_name("  !!!  "), "qr-ma-qr.png");
        assert_eq!(safe_name("qr-7kq2fa9"), "qr-7kq2fa9.png");
        let long = "a".repeat(200);
        let name = safe_name(&long);
        assert!(name.starts_with("qr-"));
        assert!(name.ends_with(".png"));
        assert!(name.len() <= 44, "tên quá dài: {name}");
    }

    #[test]
    fn chan_du_lieu_khong_phai_png() {
        let png = format!("data:image/png;base64,{}", B64.encode(PNG_MAGIC));
        assert_eq!(decode_png(&png).unwrap().len(), PNG_MAGIC.len());

        let jpeg = format!("data:image/png;base64,{}", B64.encode([0xff, 0xd8, 0xff, 0xe0]));
        assert!(decode_png(&jpeg).unwrap_err().message.contains("PNG"));
        assert!(decode_png("khong phai base64 @@").is_err());
    }
}
