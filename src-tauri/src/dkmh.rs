use crate::error::{AppError, Result};
use chrono::{DateTime, FixedOffset, Local, NaiveDate};
use serde_json::{json, Value};
use std::time::Duration;

pub const DEFAULT_BASE_URL: &str = "https://dkmh.hcmuaf.edu.vn";

/// Múi giờ đào tạo — mọi so sánh ngày trong học vụ đều theo giờ Việt Nam,
/// không phụ thuộc máy người dùng đặt ở múi nào.
pub fn vn_offset() -> FixedOffset {
    FixedOffset::east_opt(7 * 3600).expect("UTC+7 is valid")
}

pub fn vn_now() -> DateTime<FixedOffset> {
    Local::now().with_timezone(&vn_offset())
}

/// Cổng DKMH dùng định dạng dd/MM/yyyy cho mọi mốc thời gian học vụ.
pub fn parse_vn_date(value: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(value.trim(), "%d/%m/%Y").ok()
}

/// Một lời gọi POST tới cổng DKMH, dựng sẵn để tầng command chỉ việc gửi.
/// Dùng kiểu owned thay vì closure async để tránh ràng buộc vòng đời lồng nhau.
#[derive(Debug, Clone)]
pub enum Req {
    Json { path: String, body: Value },
    /// Body rỗng, content-type text/plain — đúng cách endpoint điểm số nhận request.
    Empty { path: String },
}

#[derive(Debug, Clone)]
pub struct TokenSet {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub name: Option<String>,
    pub username: Option<String>,
    pub expires_in: Option<i64>,
}

/// Client HTTP cho cổng đào tạo. Toàn bộ network đi qua đây để UI không phải
/// giữ credential và để việc đổi schema tập trung một chỗ.
pub struct Dkmh {
    http: reqwest::Client,
    base: String,
}

impl Dkmh {
    pub fn new(base: &str) -> Self {
        let base = base.trim_end_matches('/').to_string();
        let http = reqwest::Client::builder()
            // Cổng đào tạo đứng sau WAF chặn UA mặc định của thư viện HTTP.
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
            .timeout(Duration::from_secs(25))
            .connect_timeout(Duration::from_secs(12))
            .build()
            .expect("reqwest client");
        Self { http, base }
    }

    pub fn base_url(&self) -> &str {
        &self.base
    }

    fn url(&self, path: &str) -> String {
        format!("{}/api/{}", self.base, path.trim_start_matches('/'))
    }

    async fn read_response(&self, res: reqwest::Response) -> Result<Value> {
        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|e| AppError::network(format!("Không đọc được phản hồi: {e}")))?;

        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(AppError::expired());
        }
        if !status.is_success() {
            return Err(AppError::api(format!("Cổng DKMH trả lỗi HTTP {status}.")));
        }
        let value: Value = serde_json::from_str(&text)
            .map_err(|_| AppError::api("Phản hồi từ cổng DKMH không phải JSON hợp lệ."))?;

        // Khảo sát (zms) trả HTTP 200 kèm result=false/code 404 khi token hết hạn → coi như expired
        // để guarded() tự refresh rồi thử lại một lần.
        if value.get("result").and_then(Value::as_bool) == Some(false) {
            let code = value.get("code").and_then(Value::as_i64).unwrap_or(0);
            let message = value
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_lowercase();
            let auth_like = ["đăng nhập", "dang nhap", "login", "expired", "unauthorized", "token"]
                .iter()
                .any(|needle| message.contains(needle));
            if [400, 401, 403, 404].contains(&code) && auth_like {
                return Err(AppError::expired());
            }
        }

        // Một số endpoint báo lỗi trong body với code != 200 dù HTTP 200.
        if let Some(code) = value.get("code").and_then(Value::as_i64) {
            if code != 200 && value.get("data").map(Value::is_null).unwrap_or(true) {
                let message = value
                    .get("message")
                    .and_then(Value::as_str)
                    .filter(|m| !m.trim().is_empty())
                    .unwrap_or("Cổng DKMH từ chối yêu cầu.");
                return Err(AppError::api(message.to_string()));
            }
        }
        Ok(value)
    }

    async fn post(&self, path: &str, body: &Value, token: Option<&str>) -> Result<Value> {
        let mut req = self
            .http
            .post(self.url(path))
            .header("accept", "application/json, text/plain, */*")
            .header("referer", format!("{}/", self.base));
        if let Some(token) = token {
            req = req.header("authorization", format!("Bearer {}", token.trim()));
        }
        let res = req
            .json(body)
            .send()
            .await
            .map_err(|e| network_error(&e))?;
        self.read_response(res).await
    }

    /// Body rỗng, content-type text/plain — endpoint điểm số chỉ nhận đúng dạng này.
    async fn post_empty(&self, path: &str, token: &str) -> Result<Value> {
        let res = self
            .http
            .post(self.url(path))
            .header("accept", "application/json, text/plain, */*")
            .header("referer", format!("{}/", self.base))
            .header("authorization", format!("Bearer {}", token.trim()))
            .header("content-type", "text/plain;charset=UTF-8")
            // Hyper không tự thêm Content-Length cho body rỗng; cổng DKMH trả HTTP 411 nếu thiếu.
            .header("content-length", "0")
            .body("")
            .send()
            .await
            .map_err(|e| network_error(&e))?;
        self.read_response(res).await
    }

    async fn grant(&self, form: &[(&str, String)]) -> Result<TokenSet> {
        let res = self
            .http
            .post(self.url("auth/login"))
            .header("accept", "application/json, text/plain, */*")
            .header("referer", format!("{}/", self.base))
            .form(form)
            .send()
            .await
            .map_err(|e| network_error(&e))?;

        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|e| AppError::network(format!("Không đọc được phản hồi: {e}")))?;
        let value: Value = if text.trim().starts_with('{') {
            serde_json::from_str(&text).unwrap_or(Value::Null)
        } else {
            Value::Null
        };

        let token = value
            .get("access_token")
            .and_then(Value::as_str)
            .filter(|t| !t.trim().is_empty())
            .map(str::to_string);

        let token = match token {
            Some(token) => token,
            None => {
                let detail = value
                    .get("error_description")
                    .or_else(|| value.get("message"))
                    .and_then(Value::as_str)
                    .filter(|m| !m.trim().is_empty());
                let message = match detail {
                    Some(detail) => format!("Đăng nhập DKMH thất bại: {detail}"),
                    None if status == reqwest::StatusCode::UNAUTHORIZED => {
                        "MSSV hoặc mật khẩu không đúng.".to_string()
                    }
                    None => format!("Đăng nhập DKMH thất bại (HTTP {})", status.as_u16()),
                };
                return Err(AppError::auth(message));
            }
        };

        Ok(TokenSet {
            access_token: token,
            refresh_token: value
                .get("refresh_token")
                .and_then(Value::as_str)
                .map(str::to_string),
            name: value.get("name").and_then(Value::as_str).map(str::to_string),
            username: value.get("userName").and_then(Value::as_str).map(str::to_string),
            expires_in: value
                .get("expires_in")
                .and_then(Value::as_i64)
                .filter(|s| *s > 0),
        })
    }

    pub async fn login(&self, username: &str, password: &str) -> Result<TokenSet> {
        self.grant(&[
            ("grant_type", "password".to_string()),
            ("username", username.trim().to_string()),
            ("password", password.to_string()),
        ])
        .await
    }

    pub async fn refresh(&self, refresh_token: &str) -> Result<TokenSet> {
        self.grant(&[
            ("grant_type", "refresh_token".to_string()),
            ("refresh_token", refresh_token.trim().to_string()),
        ])
        .await
    }

    pub async fn send(&self, req: &Req, token: &str) -> Result<Value> {
        match req {
            Req::Json { path, body } => self.post(path, body, Some(token)).await,
            Req::Empty { path } => self.post_empty(path, token).await,
        }
    }

    /* ---------------- Thời khóa biểu ---------------- */

    pub fn hoc_ky_tkb() -> Req {
        Req::Json {
            path: "sch/w-locdshockytkbuser".into(),
            body: json!({
                "filter": { "is_tieng_anh": null },
                "additional": {
                    "paging": { "limit": 100, "page": 1 },
                    "ordering": [{ "name": "hoc_ky", "order_type": 1 }]
                }
            }),
        }
    }

    pub fn tkb_theo_hoc_ky(hoc_ky: u32) -> Req {
        Req::Json {
            path: "sch/w-locdstkbtuanusertheohocky".into(),
            body: json!({
                "filter": { "hoc_ky": hoc_ky, "ten_hoc_ky": "" },
                "additional": {
                    "paging": { "limit": 100, "page": 1 },
                    "ordering": [{ "name": null, "order_type": null }]
                }
            }),
        }
    }

    /* ---------------- Bảng điểm ---------------- */

    pub fn diem_sinh_vien() -> Req {
        Req::Empty {
            path: "srm/w-locdsdiemsinhvien?hien_thi_mon_theo_hkdk=false".into(),
        }
    }

    /* ---------------- Lịch thi ---------------- */

    pub fn hoc_ky_lich_thi() -> Req {
        Req::Json {
            path: "report/w-locdshockylichthisinhvien".into(),
            body: json!({
                "filter": { "is_tieng_anh": null },
                "additional": {
                    "paging": { "limit": 100, "page": 1 },
                    "ordering": [{ "name": null, "order_type": 1 }]
                }
            }),
        }
    }

    pub fn lich_thi_theo_hoc_ky(hoc_ky: u32, is_midterm: bool) -> Req {
        Req::Json {
            path: "epm/w-locdslichthisvtheohocky".into(),
            body: json!({
                "filter": { "hoc_ky": hoc_ky, "is_giua_ky": is_midterm },
                "additional": {
                    "paging": { "limit": 100, "page": 1 },
                    "ordering": [{ "name": null, "order_type": null }]
                }
            }),
        }
    }

    /* ---------------- Đăng ký môn học ---------------- */

    pub fn sinh_vien_info() -> Req {
        Req::Json {
            path: "dkmh/w-locsinhvieninfo".into(),
            body: json!({}),
        }
    }

    /// Toàn bộ nhóm tổ đang mở đăng ký — cổng trả một lần cho cả khoá.
    pub fn danh_sach_nhom_to() -> Req {
        Req::Json {
            path: "dkmh/w-locdsnhomto".into(),
            body: json!({
                "is_CVHT": false,
                "additional": {
                    "paging": { "limit": 99999, "page": 1 },
                    "ordering": [{ "name": "", "order_type": "" }]
                }
            }),
        }
    }

    pub fn ket_qua_dang_ky() -> Req {
        Req::Json {
            path: "dkmh/w-locdskqdkmhsinhvien".into(),
            body: json!({ "is_CVHT": false, "is_Clear": false }),
        }
    }

    /// Ghi danh / huỷ ghi danh một nhóm tổ (chỉ gọi khi cổng đang mở).
    pub fn register_section(id_to_hoc: &str, checked: bool) -> Req {
        Req::Json {
            path: "dkmh/w-xulydkmhsinhvien".into(),
            body: json!({
                "filter": { "id_to_hoc": id_to_hoc, "is_checked": checked, "sv_nganh": 1 }
            }),
        }
    }

    /* ---------------- Khảo sát giảng viên (zms) ---------------- */

    pub fn survey_forms() -> Req {
        Req::Json {
            path: "zms/w-locdsformdanhgia".into(),
            body: json!({
                "filter": {
                    "hoc_ky": 0,
                    "is_english": false,
                    "ma_form_danh_gia": null,
                    "ten_form_danh_gia": null
                },
                "additional": {
                    "paging": { "limit": 99999, "page": 1 },
                    "ordering": [{ "name": null, "order_type": null }]
                }
            }),
        }
    }

    pub fn survey_questions(id_form: &str, id_doi_tuong: &str) -> Req {
        Req::Json {
            path: "zms/w-locdscauhoidanhgia".into(),
            body: json!({
                "filter": {
                    "is_english": true,
                    "id_form_danh_gia": id_form,
                    "id_ds_doi_tuong": id_doi_tuong,
                    "id_ds_dap_vien": null
                },
                "additional": {
                    "paging": { "limit": 99999, "page": 1 },
                    "ordering": [{ "name": "", "order_type": 2 }]
                }
            }),
        }
    }

    pub fn survey_submit(id_form: &str, id_doi_tuong: &str, answers: &Value) -> Req {
        Req::Json {
            path: "zms/w-luutraloidanhgia".into(),
            body: json!({
                "filter": {
                    "is_tieng_anh": true,
                    "id_form_danh_gia": id_form,
                    "id_ds_doi_tuong": id_doi_tuong,
                    "id_ds_dap_vien": null
                },
                "ds_tra_loi": answers
            }),
        }
    }

    /* ---------------- Cổng DKMH chính thức: học vụ & tiện ích ---------------- */

    pub fn dashboard() -> Req {
        Req::Json {
            path: "dashboard/w-dashboardsinhvien".into(),
            body: json!({}),
        }
    }

    pub fn notices() -> Req {
        Req::Json {
            path: "web/w-locdsthongbao".into(),
            body: json!({
                "filter": { "id": null, "is_noi_dung": true, "is_web": true },
                "additional": {
                    "paging": { "limit": 50, "page": 1 },
                    "ordering": [{ "name": "ngay_gui", "order_type": 1 }]
                }
            }),
        }
    }

    pub fn tuition_summary() -> Req {
        Req::Json {
            path: "rms/w-locdstonghophocphisv".into(),
            body: json!({}),
        }
    }

    pub fn tuition_detail(hoc_ky: i64) -> Req {
        Req::Json {
            path: "rms/w-locdschitiethocphisvtheohocky".into(),
            body: json!({
                "filter": { "hoc_ky": hoc_ky },
                "additional": { "paging": { "limit": 100, "page": 1 }, "ordering": [] }
            }),
        }
    }

    pub fn curriculum() -> Req {
        Req::Json {
            path: "sch/w-locdsctdtsinhvien".into(),
            body: json!({
                "filter": {},
                "additional": { "paging": { "limit": 100, "page": 1 }, "ordering": [] }
            }),
        }
    }

    pub fn prerequisites() -> Req {
        Req::Json {
            path: "rms/w-locdsmontienquyet".into(),
            body: json!({
                "filter": {},
                "additional": { "paging": { "limit": 100, "page": 1 }, "ordering": [] }
            }),
        }
    }

    pub fn address_info() -> Req {
        Req::Json {
            path: "sms/w-locthongtindiachimoisv".into(),
            body: json!({}),
        }
    }

    pub fn feedback_list() -> Req {
        Req::Json {
            path: "web/w-locdsykien".into(),
            body: json!({
                "filter": {
                    "id": null,
                    "is_noi_dung_tra_loi": true,
                    "id_phan_loai": null,
                    "is_tra_loi": null
                },
                "additional": {
                    "paging": { "limit": 100, "page": 1 },
                    "ordering": [{ "name": "ngay_gui", "order_type": 1 }]
                }
            }),
        }
    }

    pub fn feedback_categories() -> Req {
        Req::Json {
            path: "web/w-locdsphanloaiykien".into(),
            body: json!({
                "filter": { "id": null },
                "additional": {
                    "paging": { "limit": 100, "page": 1 },
                    "ordering": [{ "name": null, "order_type": null }]
                }
            }),
        }
    }

    pub fn feedback_create(
        chu_de: &str,
        noi_dung: &str,
        id_phan_loai: &str,
        ma_nguoi_gui: &str,
        ten_nguoi_gui: &str,
        ngay_gui: &str,
    ) -> Req {
        Req::Json {
            path: "web/w-luuykien".into(),
            body: json!({
                "filter": {
                    "id_phan_loai": id_phan_loai,
                    "chu_de": chu_de,
                    "noi_dung": noi_dung,
                    "ma_nguoi_gui": ma_nguoi_gui,
                    "ten_nguoi_gui": ten_nguoi_gui,
                    "ngay_gui": ngay_gui,
                    "is_noi_dung_tra_loi": true,
                    "is_danh_sach": true
                },
                "additional": {
                    "paging": { "limit": 100, "page": 1 },
                    "ordering": [{ "name": "ngay_gui", "order_type": 1 }]
                }
            }),
        }
    }
}

/// Phân loại lỗi mạng thành thông điệp đủ rõ cho người dùng phổ thông.
fn network_error(error: &reqwest::Error) -> AppError {
    if error.is_connect() || error.is_timeout() {
        return AppError::network(
            "Không kết nối được cổng đào tạo. Kiểm tra mạng rồi thử lại.",
        );
    }
    if error.is_decode() {
        return AppError::api("Dữ liệu trả về không đúng định dạng.");
    }
    AppError::network(error.to_string())
}

/// Học kỳ đang chứa hôm nay; không có thì lấy học kỳ mới nhất.
pub fn pick_current_hoc_ky(list: &[HocKyInfo], today: NaiveDate) -> Option<u32> {
    for hk in list {
        let (Some(start), Some(end)) = (
            hk.start.as_deref().and_then(parse_vn_date),
            hk.end.as_deref().and_then(parse_vn_date),
        ) else {
            continue;
        };
        if today >= start && today <= end {
            return Some(hk.value);
        }
    }
    list.iter().map(|hk| hk.value).max()
}

#[derive(Debug, Clone)]
pub struct HocKyInfo {
    pub value: u32,
    pub label: String,
    pub start: Option<String>,
    pub end: Option<String>,
}

/// Chuẩn hoá `ds_hoc_ky` từ các endpoint (schema hơi khác nhau giữa TKB và lịch thi).
pub fn read_hoc_ky_list(data: &Value) -> Vec<HocKyInfo> {
    let Some(rows) = data.get("ds_hoc_ky").and_then(Value::as_array) else {
        return Vec::new();
    };
    rows.iter()
        .filter_map(|row| {
            let value = row
                .get("hoc_ky")
                .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())))
                .map(|v| v as u32)?;
            let label = row
                .get("ten_hoc_ky")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Học kỳ")
                .to_string();
            Some(HocKyInfo {
                value,
                label,
                start: row
                    .get("ngay_bat_dau_hk")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                end: row
                    .get("ngay_ket_thuc_hk")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hk(value: u32, start: &str, end: &str) -> HocKyInfo {
        HocKyInfo {
            value,
            label: format!("HK {value}"),
            start: Some(start.into()),
            end: Some(end.into()),
        }
    }

    #[test]
    fn pick_current_prefers_term_containing_today() {
        let list = vec![
            hk(20251, "01/09/2025", "31/12/2025"),
            hk(20252, "05/01/2026", "30/05/2026"),
        ];
        let today = NaiveDate::from_ymd_opt(2026, 3, 2).unwrap();
        assert_eq!(pick_current_hoc_ky(&list, today), Some(20252));
    }

    #[test]
    fn pick_current_falls_back_to_newest() {
        let list = vec![
            hk(20251, "01/09/2025", "31/12/2025"),
            hk(20252, "05/01/2026", "30/05/2026"),
        ];
        let today = NaiveDate::from_ymd_opt(2026, 7, 1).unwrap();
        assert_eq!(pick_current_hoc_ky(&list, today), Some(20252));
    }

    #[test]
    fn read_hoc_ky_list_accepts_numeric_and_string_ids() {
        let data = json!({ "ds_hoc_ky": [
            { "hoc_ky": 20252, "ten_hoc_ky": "HK2", "ngay_bat_dau_hk": "05/01/2026", "ngay_ket_thuc_hk": "30/05/2026" },
            { "hoc_ky": "20251", "ten_hoc_ky": "HK1" }
        ]});
        let list = read_hoc_ky_list(&data);
        assert_eq!(list.iter().map(|h| h.value).collect::<Vec<_>>(), vec![20252, 20251]);
        assert_eq!(list[0].start.as_deref(), Some("05/01/2026"));
        assert!(list[1].start.is_none());
    }
}
