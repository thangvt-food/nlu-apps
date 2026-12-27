use crate::error::{AppError, Result};
use reqwest::redirect::Policy;
use serde_json::{json, Value};
use std::process::Command;
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DRL_ORIGIN: &str = "https://dgrl.hcmuaf.edu.vn";
const DRL_BASE: &str = "https://dgrl.hcmuaf.edu.vn/index.php/ketquadanhgia";
const NLS_ORIGIN: &str = "https://nlsonline.hcmuaf.edu.vn";
const NLS_ALLOW: [&str; 3] = [
    "https://nlsonline.hcmuaf.edu.vn",
    "https://vieclam.hcmuaf.edu.vn",
    "https://nls.hcmuaf.edu.vn",
];

/// Client cho các hệ thống trường ngoài cổng DKMH: DRL (đánh giá rèn luyện) và NLS.
pub struct Services {
    drl: reqwest::Client,
    web: reqwest::Client,
}

impl Services {
    pub fn new() -> Self {
        let drl = reqwest::Client::builder()
            .user_agent(UA)
            // DRL trả 302 khi thành công hoặc khi hết phiên → không tự đi theo redirect.
            .redirect(Policy::none())
            .timeout(Duration::from_secs(25))
            .connect_timeout(Duration::from_secs(12))
            .build()
            .expect("drl client");
        let web = reqwest::Client::builder()
            .user_agent(UA)
            .redirect(Policy::limited(6))
            .timeout(Duration::from_secs(25))
            .connect_timeout(Duration::from_secs(12))
            .build()
            .expect("nls client");
        Self { drl, web }
    }

    /* ------------------------------ DRL ------------------------------ */

    pub async fn drl_login(&self, username: &str, password: &str) -> Result<String> {
        let res = self
            .drl
            .post(format!("{DRL_ORIGIN}/index.php/nguoidung/dangnhap"))
            .header("origin", DRL_ORIGIN)
            .header("referer", format!("{DRL_ORIGIN}/index.php/nguoidung/dangnhap"))
            .form(&[("tendangnhap", username), ("matkhau", password)])
            .send()
            .await
            .map_err(|e| net_error(&e, "Không kết nối được hệ thống DRL."))?;

        let status = res.status();
        let mut cookies = Vec::new();
        for value in res.headers().get_all("set-cookie").iter() {
            if let Ok(text) = value.to_str() {
                if let Some(pair) = text.split(';').next() {
                    let pair = pair.trim();
                    if !pair.is_empty() {
                        cookies.push(pair.to_string());
                    }
                }
            }
        }
        let location = res
            .headers()
            .get("location")
            .and_then(|value| value.to_str().ok())
            .unwrap_or("")
            .to_lowercase();
        // Sai tài khoản: DRL vẫn set ci_session mới nhưng redirect quay lại trang đăng nhập.
        let bounced_to_login = location.contains("dangnhap");
        let ok = (status == reqwest::StatusCode::FOUND
            || status == reqwest::StatusCode::SEE_OTHER
            || cookies.iter().any(|c| c.starts_with("ci_session")))
            && !cookies.is_empty()
            && !bounced_to_login;
        if ok {
            Ok(cookies.join("; "))
        } else {
            Err(AppError::auth(
                "Đăng nhập DRL thất bại. Kiểm tra MSSV / mật khẩu DRL (có thể khác mật khẩu DKMH).",
            ))
        }
    }

    async fn drl_call(
        &self,
        cookie: &str,
        method: reqwest::Method,
        path: &str,
        form: Option<Vec<(String, String)>>,
    ) -> Result<String> {
        let url = format!("{DRL_BASE}/{path}");
        let mut req = self
            .drl
            .request(method, &url)
            .header("cookie", cookie)
            .header("referer", format!("{DRL_BASE}/lop"))
            .header("origin", DRL_ORIGIN);
        if let Some(fields) = form {
            req = req.form(&fields);
        }
        let res = req
            .send()
            .await
            .map_err(|e| net_error(&e, "Không kết nối được hệ thống DRL."))?;
        let status = res.status();
        if status.is_redirection() {
            return Err(AppError::auth(
                "Phiên DRL đã hết hạn. Vui lòng đăng nhập lại.",
            ));
        }
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err(AppError::auth(
                "Phiên DRL không hợp lệ. Vui lòng đăng nhập lại.",
            ));
        }
        if !status.is_success() {
            return Err(AppError::api(format!("DRL trả lỗi HTTP {status}.")));
        }
        res.text()
            .await
            .map_err(|e| AppError::network(format!("Không đọc được phản hồi DRL: {e}")))
    }

    pub async fn drl_class_list(&self, cookie: &str) -> Result<String> {
        self.drl_call(cookie, reqwest::Method::GET, "lop", None).await
    }

    pub async fn drl_class_grades(&self, cookie: &str) -> Result<String> {
        self.drl_call(cookie, reqwest::Method::GET, "lop_bangdiem", None)
            .await
    }

    pub async fn drl_student_detail(&self, cookie: &str, id: &str) -> Result<String> {
        self.drl_call(
            cookie,
            reqwest::Method::POST,
            "lop",
            Some(vec![("masinhvien".to_string(), id.to_string())]),
        )
        .await
    }

    pub async fn drl_save(
        &self,
        cookie: &str,
        id: &str,
        scores: &serde_json::Map<String, Value>,
    ) -> Result<()> {
        // Bước 1: chọn sinh viên trên form lớp, bước 2: lưu toàn bộ điểm.
        self.drl_call(
            cookie,
            reqwest::Method::POST,
            "lop",
            Some(vec![("masinhvien".to_string(), id.to_string())]),
        )
        .await?;
        let mut fields = vec![("masinhvien".to_string(), id.to_string())];
        for (key, value) in scores {
            let text = match value {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            fields.push((key.clone(), text));
        }
        fields.push(("luudanhgia".to_string(), "Lưu Đánh Giá".to_string()));
        self.drl_call(cookie, reqwest::Method::POST, "lop_luudanhgia", Some(fields))
            .await?;
        Ok(())
    }

    /* ------------------------------ NLS ------------------------------ */

    pub async fn nls_fetch(
        &self,
        origin: &str,
        path: &str,
        method: &str,
        form: Option<&Value>,
    ) -> Result<Value> {
        if !NLS_ALLOW.contains(&origin) {
            return Err(AppError::api("Nguồn NLS không được phép."));
        }
        let clean = sanitize_nls_path(path)
            .ok_or_else(|| AppError::api("Đường dẫn NLS không hợp lệ."))?;
        let url = format!("{origin}{clean}");
        let is_post = method.eq_ignore_ascii_case("POST");
        let mut req = if is_post {
            self.web.post(&url)
        } else {
            self.web.get(&url)
        };
        req = req
            .header("referer", format!("{origin}/"))
            .header("accept", "text/html,application/xhtml+xml,*/*");
        if is_post {
            let mut fields: Vec<(String, String)> = Vec::new();
            if let Some(Value::Object(map)) = form {
                for (key, value) in map {
                    let text = match value {
                        Value::String(s) => s.clone(),
                        Value::Null => continue,
                        other => other.to_string(),
                    };
                    fields.push((key.clone(), text));
                }
            }
            req = req.form(&fields);
        }
        let res = req
            .send()
            .await
            .map_err(|e| net_error(&e, "Không kết nối được trang NLS."))?;
        let final_url = res.url().clone();
        if !NLS_ALLOW.iter().any(|allowed| final_url.as_str().starts_with(allowed)) {
            return Err(AppError::api("NLS chuyển hướng ra ngoài trang của trường."));
        }
        let status = res.status();
        if !status.is_success() {
            return Err(AppError::api(format!("Trang NLS trả lỗi HTTP {status}.")));
        }
        let body = res
            .text()
            .await
            .map_err(|e| AppError::network(format!("Không đọc được trang NLS: {e}")))?;
        Ok(json!({ "status": status.as_u16(), "body": body }))
    }
}

fn net_error(error: &reqwest::Error, context: &str) -> AppError {
    if error.is_connect() || error.is_timeout() {
        AppError::network(context.to_string())
    } else {
        AppError::network(error.to_string())
    }
}

fn sanitize_nls_path(path: &str) -> Option<&str> {
    let path = path.trim();
    if !path.starts_with('/') || path.len() > 500 {
        return None;
    }
    if path.contains("..") || path.contains('\\') || path.contains('\r') || path.contains('\n') {
        return None;
    }
    if path.starts_with("/auth/google_callback") || path.starts_with("/nguoidung/dangxuat") {
        return None;
    }
    Some(path)
}

/// Mở liên kết ngoài bằng trình duyệt hệ thống (chỉ http/https).
pub fn open_url_external(url: &str) -> Result<bool> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|_| AppError::api("URL không hợp lệ."))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(AppError::api("Chỉ mở được liên kết http/https."));
    }

    #[cfg(target_os = "linux")]
    let spawned = Command::new("xdg-open").arg(parsed.as_str()).spawn();
    #[cfg(target_os = "macos")]
    let spawned = Command::new("open").arg(parsed.as_str()).spawn();
    #[cfg(target_os = "windows")]
    let spawned = Command::new("cmd")
        .args(["/C", "start", "", parsed.as_str()])
        .spawn();

    spawned
        .map(|_| true)
        .map_err(|e| AppError::api(format!("Không mở được trình duyệt: {e}")))
}

/// Cửa sổ NLS Online ngay trong app (giữ phiên đăng nhập Google trong cookie của webview).
pub fn open_nls_window(app: &AppHandle, path: Option<&str>) -> Result<()> {
    let target = path.and_then(sanitize_nls_path).unwrap_or("/auth/login");
    let url = format!("{NLS_ORIGIN}{target}");
    let parsed: tauri::Url = url
        .parse()
        .map_err(|_| AppError::api("URL NLS không hợp lệ."))?;

    if let Some(window) = app.get_webview_window("nls") {
        let _ = window.navigate(parsed);
        let _ = window.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(app, "nls", WebviewUrl::External(parsed))
        .title("NLS Online — Đại học Nông Lâm TP.HCM")
        .inner_size(1120.0, 780.0)
        .min_inner_size(760.0, 560.0)
        .build()
        .map_err(|e| AppError::api(format!("Không mở được cửa sổ NLS: {e}")))?;
    Ok(())
}
