//! Tự kiểm tra bản mới trên GitHub Releases. App chỉ **báo** rồi mở trang tải:
//! không tải âm thầm, không tự ghi đè, nên không cần cặp khoá ký nào cả.

use crate::error::{AppError, Result};
use crate::store::Store;
use chrono::Local;
use serde_json::{json, Value};
use std::time::Duration;

const API: &str = "https://api.github.com/repos/thangvt-food/nlu-apps/releases/latest";
const FALLBACK_PAGE: &str = "https://github.com/thangvt-food/nlu-apps/releases/latest";
/// Khoá trong `data/` — nằm ngoài `cache/` để đăng xuất không xoá mất mốc kiểm tra.
const KEY: &str = "update-check";
const TTL: i64 = 24 * 3600;
const CURRENT: &str = env!("CARGO_PKG_VERSION");

/// "v0.1.1-rc1" → (0, 1, 1). Đủ cho so sánh semver mà không phải thêm crate.
fn version(value: &str) -> Option<(u64, u64, u64)> {
    let core = value
        .trim()
        .trim_start_matches('v')
        .split(['-', '+'])
        .next()?;
    let mut parts = core.split('.');
    // `?` chỉ ăn Option trong hàm trả Option, nên phần số nào hỏng là bỏ cả tag.
    let mut next = |fallback: u64| match parts.next() {
        Some(text) => text.parse::<u64>().ok(),
        None => Some(fallback),
    };
    Some((next(0)?, next(0)?, next(0)?))
}

fn is_newer(tag: &str) -> bool {
    match (version(tag), version(CURRENT)) {
        (Some(latest), Some(now)) => latest > now,
        _ => false,
    }
}

/// Ghi đè `available`/`current` tại chỗ đọc — số bản cài có thể đã đổi từ lần kiểm tra trước.
fn stamp(mut doc: Value) -> Value {
    let tag = doc
        .get("tag")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let available = is_newer(&tag);
    doc["available"] = json!(available);
    doc["current"] = json!(CURRENT);
    doc
}

fn fresh(cached: &Option<Value>) -> Option<Value> {
    let doc = cached.as_ref()?;
    let checked_at = doc.get("checked_at").and_then(Value::as_i64)?;
    let age = Local::now().timestamp() - checked_at;
    (0..TTL).contains(&age).then(|| doc.clone())
}

async fn fetch() -> Result<Value> {
    let client = reqwest::Client::builder()
        .user_agent(concat!("NLU-Hub/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(8))
        .connect_timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| AppError::new("network", e.to_string()))?;

    let response = client
        .get(API)
        .header("accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() || e.is_connect() {
                AppError::new("network", "Không kết nối được GitHub để kiểm tra bản mới.")
            } else {
                AppError::new("network", e.to_string())
            }
        })?;

    let status = response.status();
    if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::UNAUTHORIZED {
        return Err(AppError::new(
            "rate-limit",
            "GitHub chặn tạm yêu cầu kiểm tra bản mới (quá nhiều lượt từ mạng này).",
        ));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(AppError::new("network", "Chưa có bản phát hành nào trên GitHub."));
    }
    if !status.is_success() {
        return Err(AppError::new("network", format!("GitHub trả về HTTP {status}.")));
    }

    let body: Value = response
        .json()
        .await
        .map_err(|e| AppError::new("network", format!("Không đọc được phản hồi GitHub: {e}")))?;

    let tag = body
        .get("tag_name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if version(&tag).is_none() {
        return Err(AppError::new("network", "Không đọc được số phiên bản từ GitHub."));
    }

    let title = body
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .unwrap_or(&tag)
        .to_string();
    // Ghi chú release do GitHub tự sinh có thể rất dài; đủ hiển thị trong sheet.
    let notes = body
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or("")
        .chars()
        .take(4000)
        .collect::<String>();
    let url = body
        .get("html_url")
        .and_then(Value::as_str)
        .filter(|link| link.starts_with("https://"))
        .unwrap_or(FALLBACK_PAGE)
        .to_string();

    Ok(stamp(json!({
        "checked_at": Local::now().timestamp(),
        "tag": tag,
        "title": title,
        "notes": notes,
        "url": url,
    })))
}

/// `force = false` là lượt kiểm tra nền lúc khởi động: dùng kết quả đã lưu, lỗi thì im lặng.
pub async fn check(store: &Store, force: bool) -> Result<Value> {
    let cached = store.read_data(KEY).unwrap_or(None);
    if !force {
        if let Some(hit) = fresh(&cached) {
            return Ok(stamp(hit));
        }
    }

    match fetch().await {
        Ok(latest) => {
            let _ = store.write_data(KEY, &latest);
            Ok(latest)
        }
        Err(error) if force => Err(error),
        Err(_) => Ok(stamp(cached.unwrap_or_else(|| json!({ "tag": "" })))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so_sanh_dung_dinh_dang_tag() {
        assert_eq!(version("v0.1.1"), Some((0, 1, 1)));
        assert_eq!(version("0.2"), Some((0, 2, 0)));
        assert_eq!(version("v1.0.0-rc2"), Some((1, 0, 0)));
        assert_eq!(version(""), None);
        assert_eq!(version("beta"), None);
        assert!(is_newer("v9.9.9"));
        assert!(!is_newer(CURRENT));
        assert!(!is_newer("0.0.1"));
        assert!(!is_newer("rác"));
    }

    #[test]
    fn ket_qua_luu_van_tinh_lai_available() {
        let doc = stamp(json!({ "tag": "v99.0.0" }));
        assert_eq!(doc["available"], json!(true));
        assert_eq!(doc["current"], json!(CURRENT));
    }
}
