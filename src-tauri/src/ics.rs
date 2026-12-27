use crate::error::{AppError, Result};
use chrono::Utc;
use serde_json::Value;
use std::collections::BTreeMap;

/// Xuất thời khóa biểu sang ICS để đồng bộ Google Calendar / Outlook.
/// Bản port từ logic web, bổ sung VTIMEZONE và gấp dòng theo RFC 5545
/// (bản web thiếu cả hai nên một số client từ chối nhập lịch).
pub fn build_ics(tkb_data: &Value) -> Result<String> {
    let slots = read_slots(tkb_data);
    if slots.is_empty() {
        return Err(AppError::api("Dữ liệu thời khóa biểu không có tiết học nào."));
    }

    let mut lines: Vec<String> = vec![
        "BEGIN:VCALENDAR".into(),
        "VERSION:2.0".into(),
        "PRODID:-//NLU Apps//NLU Hub//VN".into(),
        "CALSCALE:GREGORIAN".into(),
        "METHOD:PUBLISH".into(),
        "X-WR-CALNAME:Thời khóa biểu NLU".into(),
        "X-WR-TIMEZONE:Asia/Ho_Chi_Minh".into(),
        "BEGIN:VTIMEZONE".into(),
        "TZID:Asia/Ho_Chi_Minh".into(),
        "BEGIN:STANDARD".into(),
        "DTSTART:19700101T000000".into(),
        "TZOFFSETFROM:+0700".into(),
        "TZOFFSETTO:+0700".into(),
        "TZNAME:+07".into(),
        "END:STANDARD".into(),
        "END:VTIMEZONE".into(),
    ];

    let stamp = Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    let weeks = tkb_data
        .get("ds_tuan_tkb")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut events = 0usize;
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

    for week in &weeks {
        let Some(classes) = week.get("ds_thoi_khoa_bieu").and_then(Value::as_array) else {
            continue;
        };
        for item in classes {
            if is_true(item, "is_nghi_day") {
                continue;
            }
            let Some(day) = item
                .get("ngay_hoc")
                .and_then(Value::as_str)
                .map(|s| s.split('T').next().unwrap_or("").replace('-', ""))
                .filter(|s| s.len() == 8)
            else {
                continue;
            };
            let start_tiet = number(item, "tiet_bat_dau");
            let count = number(item, "so_tiet").max(1);
            let end_tiet = start_tiet + count - 1;
            let (Some(start), Some(end)) = (slots.get(&start_tiet), slots.get(&end_tiet)) else {
                continue;
            };

            let uid = format!(
                "{}_{}_{}@nluhub",
                text(item, "id_tkb"),
                day,
                start_tiet
            );
            if !seen.insert(uid.clone()) {
                continue;
            }

            let subject = text(item, "ten_mon");
            let teacher = text(item, "ten_giang_vien");
            let room = text(item, "ma_phong");
            let group = text(item, "ma_nhom");
            let class = text(item, "ma_lop");

            lines.push("BEGIN:VEVENT".into());
            lines.push(format!("UID:{uid}"));
            lines.push(format!("DTSTAMP:{stamp}"));
            lines.push(format!(
                "DTSTART;TZID=Asia/Ho_Chi_Minh:{day}T{}",
                hhmm(start.0.as_str())
            ));
            lines.push(format!(
                "DTEND;TZID=Asia/Ho_Chi_Minh:{day}T{}",
                hhmm(end.1.as_str())
            ));
            lines.push(format!("SUMMARY:{}", escape(&subject)));
            if !room.is_empty() {
                lines.push(format!("LOCATION:{}", escape(&room)));
            }
            let mut description = Vec::new();
            if !teacher.is_empty() {
                description.push(format!("GV: {teacher}"));
            }
            if !group.is_empty() {
                description.push(format!("Nhóm: {group}"));
            }
            if !class.is_empty() {
                description.push(format!("Lớp: {class}"));
            }
            description.push(format!("Tiết {start_tiet}–{end_tiet}"));
            lines.push(format!("DESCRIPTION:{}", escape(&description.join("\n"))));
            lines.push("BEGIN:VALARM".into());
            lines.push("TRIGGER:-PT30M".into());
            lines.push("ACTION:DISPLAY".into());
            lines.push(format!(
                "DESCRIPTION:{}",
                escape(&format!("Nhắc lịch học: {subject}"))
            ));
            lines.push("END:VALARM".into());
            lines.push("END:VEVENT".into());
            events += 1;
        }
    }

    lines.push("END:VCALENDAR".into());

    if events == 0 {
        return Err(AppError::api(
            "Học kỳ này chưa có tiết học nào để xuất lịch.",
        ));
    }

    Ok(fold(lines).join("\r\n") + "\r\n")
}

/// Tên tiết → (giờ bắt đầu, giờ kết thúc). lấy từ ds_tiet_trong_ngay của cổng DKMH.
fn read_slots(data: &Value) -> BTreeMap<i64, (String, String)> {
    let mut map = BTreeMap::new();
    let Some(rows) = data.get("ds_tiet_trong_ngay").and_then(Value::as_array) else {
        return map;
    };
    for row in rows {
        let tiet = number(row, "tiet");
        let start = text(row, "gio_bat_dau");
        let end = text(row, "gio_ket_thuc");
        if tiet > 0 && !start.is_empty() && !end.is_empty() {
            map.insert(tiet, (start, end));
        }
    }
    map
}

/// Gấp dòng dài theo RFC 5545: tối đa 74 octet, dòng nối bắt đầu bằng một dấu cách.
fn fold(lines: Vec<String>) -> Vec<String> {
    const LIMIT: usize = 74;
    let mut out = Vec::with_capacity(lines.len());
    for line in lines {
        if line.len() <= LIMIT {
            out.push(line);
            continue;
        }
        let mut chunk = String::new();
        let mut len = 0usize;
        for ch in line.chars() {
            let size = ch.len_utf8();
            if len + size > LIMIT {
                out.push(std::mem::take(&mut chunk));
                chunk.push(' ');
                len = 1;
            }
            chunk.push(ch);
            len += size;
        }
        if !chunk.is_empty() {
            out.push(chunk);
        }
    }
    out
}

fn escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            ';' => out.push_str("\\;"),
            ',' => out.push_str("\\,"),
            '\n' | '\r' => out.push_str("\\n"),
            _ => out.push(ch),
        }
    }
    out
}

/// "07:00" → "070000" cho trường DTSTART/DTEND.
fn hhmm(value: &str) -> String {
    let digits: String = value.chars().filter(|c| c.is_ascii_digit()).collect();
    match digits.len() {
        4 => format!("{digits}00"),
        6 => digits,
        _ => "000000".to_string(),
    }
}

fn text(obj: &Value, key: &str) -> String {
    obj.get(key)
        .and_then(|v| match v {
            Value::String(s) => Some(s.clone()),
            Value::Number(n) => Some(n.to_string()),
            _ => None,
        })
        .unwrap_or_default()
        .trim()
        .to_string()
}

fn number(obj: &Value, key: &str) -> i64 {
    obj.get(key)
        .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
        .unwrap_or(0)
}

/// Cổng DKMH trộn boolean thật với cờ 0/1 kiểu Java.
fn is_true(obj: &Value, key: &str) -> bool {
    match obj.get(key) {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64().map(|v| v != 0).unwrap_or(false),
        Some(Value::String(s)) => matches!(s.trim(), "1" | "true" | "True"),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample() -> Value {
        json!({
            "ds_tiet_trong_ngay": [
                { "tiet": 1, "gio_bat_dau": "07:00", "gio_ket_thuc": "07:50" },
                { "tiet": 2, "gio_bat_dau": "07:50", "gio_ket_thuc": "08:40" },
                { "tiet": 3, "gio_bat_dau": "08:40", "gio_ket_thuc": "09:30" }
            ],
            "ds_tuan_tkb": [{
                "ds_thoi_khoa_bieu": [
                    {
                        "id_tkb": "a1",
                        "ten_mon": "Hoá sinh, thực phẩm",
                        "ten_giang_vien": "Nguyễn Văn An",
                        "ma_phong": "A203",
                        "ma_nhom": "02",
                        "ma_lop": "DH23DEMO",
                        "ngay_hoc": "2026-03-02T00:00:00",
                        "tiet_bat_dau": 1,
                        "so_tiet": 3
                    },
                    {
                        "id_tkb": "a2",
                        "ten_mon": "Lớp nghỉ",
                        "ngay_hoc": "2026-03-03T00:00:00",
                        "tiet_bat_dau": 1,
                        "so_tiet": 2,
                        "is_nghi_day": true
                    }
                ]
            }]
        })
    }

    #[test]
    fn builds_calendar_with_one_event_and_vietnam_timezone() {
        let ics = build_ics(&sample()).unwrap();
        assert!(ics.starts_with("BEGIN:VCALENDAR\r\n"));
        assert!(ics.ends_with("END:VCALENDAR\r\n"));
        assert!(ics.contains("BEGIN:VTIMEZONE\r\nTZID:Asia/Ho_Chi_Minh"));
        assert_eq!(ics.matches("BEGIN:VEVENT").count(), 1);
        assert!(ics.contains("DTSTART;TZID=Asia/Ho_Chi_Minh:20260302T070000"));
        assert!(ics.contains("DTEND;TZID=Asia/Ho_Chi_Minh:20260302T093000"));
        assert!(ics.contains("SUMMARY:Hoá sinh\\, thực phẩm"));
        assert!(ics.contains("DESCRIPTION:GV: Nguyễn Văn An\\n"));
        assert!(!ics.contains("Lớp nghỉ"));
    }

    #[test]
    fn folds_lines_over_limit_without_splitting_utf8() {
        let long = format!("SUMMARY:{}", "Thời khóa biểu ".repeat(10));
        let folded = fold(vec![long.clone()]);
        assert!(folded.len() > 1);
        for line in &folded {
            assert!(line.len() <= 74, "dòng quá dài: {line}");
        }
        assert!(folded[1].starts_with(' '));
        let rebuilt: String = std::iter::once(folded[0].as_str())
            .chain(folded[1..].iter().map(|line| line.strip_prefix(' ').unwrap()))
            .collect();
        assert_eq!(rebuilt, long);
    }

    #[test]
    fn keeps_every_calendar_line_within_74_octets() {
        let ics = build_ics(&sample()).unwrap();
        for line in ics.split("\r\n") {
            assert!(line.len() <= 74, "dòng quá dài: {line}");
        }
    }

    #[test]
    fn rejects_timetable_without_slots() {
        assert!(build_ics(&json!({})).is_err());
    }
}
