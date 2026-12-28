use crate::dkmh::{self, Dkmh, HocKyInfo, Req, TokenSet};
use crate::error::{AppError, Result};
use crate::services::{self, Services};
use crate::store::{Credentials, Session, Store};
use chrono::{Local, TimeZone};
use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// Còn dưới 2 phút thì coi như hết hạn và xoay token trước khi gọi API.
const REFRESH_LEAD_SECS: i64 = 120;

pub struct AppState {
    pub client: Dkmh,
    pub store: Store,
    pub session: tokio::sync::Mutex<Option<Session>>,
    pub services: Services,
    pub drl_cookie: tokio::sync::Mutex<Option<String>>,
}

impl AppState {
    pub fn build(app: &AppHandle) -> Result<Self> {
        let root = app
            .path()
            .app_data_dir()
            .map_err(|e| AppError::new("storage", format!("Không mở được thư mục dữ liệu: {e}")))?;
        let store = Store::new(root)
            .map_err(|e| AppError::new("storage", format!("Không tạo được thư mục dữ liệu: {e}")))?;
        let base =
            std::env::var("NLU_BASE_URL").unwrap_or_else(|_| dkmh::DEFAULT_BASE_URL.to_string());
        let client = Dkmh::new(&base);
        let session = store.load_session();
        Ok(Self {
            client,
            store,
            session: tokio::sync::Mutex::new(session),
            services: Services::new(),
            drl_cookie: tokio::sync::Mutex::new(None),
        })
    }
}

fn now_secs() -> i64 {
    dkmh::vn_now().timestamp()
}

fn near_expiry(session: &Session) -> bool {
    if session.token.trim().is_empty() {
        return true;
    }
    session
        .expires_at
        .map(|expires_at| now_secs() + REFRESH_LEAD_SECS >= expires_at)
        .unwrap_or(false)
}

fn persist(state: &AppState, username: &str, set: TokenSet) -> Session {
    let session = Session {
        token: set.access_token,
        refresh_token: set.refresh_token,
        // Cổng DKMH trả MSSV chuẩn hoá trong userName — giữ bản khớp với cái người dùng gõ.
        username: set
            .username
            .filter(|value| value.trim() == username.trim())
            .unwrap_or_else(|| username.to_string()),
        name: set.name,
        expires_at: set.expires_in.map(|secs| now_secs() + secs),
    };
    let _ = state.store.save_session(&session);
    session
}

/// Đảm bảo có access token còn sống: dùng token hiện tại → refresh → đăng nhập lại
/// bằng tài khoản đã lưu. Mutex gộp nhiều request mở cùng lúc thành một lần kết nối.
async fn ensure_token(state: &AppState) -> Result<String> {
    let mut guard = state.session.lock().await;
    if let Some(session) = guard.as_ref() {
        if !near_expiry(session) {
            return Ok(session.token.clone());
        }
    }

    let refresh_token = guard.as_ref().and_then(|s| s.refresh_token.clone());
    let username = guard
        .as_ref()
        .map(|s| s.username.clone())
        .or_else(|| state.store.load_credentials().map(|c| c.username))
        .unwrap_or_default();

    if let Some(refresh_token) = refresh_token.filter(|t| !t.trim().is_empty()) {
        match state.client.refresh(&refresh_token).await {
            Ok(set) => {
                let session = persist(state, &username, set);
                *guard = Some(session.clone());
                return Ok(session.token);
            }
            // Phiên chết hẳn mới rơi xuống đăng nhập lại bằng tài khoản đã lưu;
            // lỗi mạng phải báo thật để không xoá oan một phiên còn dùng được.
            Err(error) if error.is_expired() || error.code == "auth" => {}
            Err(error) => return Err(error),
        }
    }

    if let Some(cred) = state.store.load_credentials() {
        let set = state.client.login(&cred.username, &cred.password).await?;
        let session = persist(state, &cred.username, set);
        *guard = Some(session.clone());
        return Ok(session.token);
    }

    Err(AppError::no_session())
}

async fn invalidate(state: &AppState) {
    let mut guard = state.session.lock().await;
    if let Some(session) = guard.as_mut() {
        session.token.clear();
    }
}

/// Gửi request, kèm một lần xoay phiên khi cổng DKMH thu hồi token sớm hơn hạn.
async fn guarded(state: &AppState, req: &Req) -> Result<Value> {
    let token = ensure_token(state).await?;
    match state.client.send(req, &token).await {
        Err(error) if error.is_expired() => {
            invalidate(state).await;
            let token = ensure_token(state).await?;
            state.client.send(req, &token).await
        }
        other => other,
    }
}

fn session_view(state: &AppState, session: Option<&Session>) -> Value {
    let cred = state.store.load_credentials();
    json!({
        "logged_in": session.map(|s| !s.token.trim().is_empty()).unwrap_or(false),
        "username": session.map(|s| s.username.clone()).unwrap_or_default(),
        "name": session.and_then(|s| s.name.clone()),
        "expires_at": session.and_then(|s| s.expires_at),
        "auto_relogin": cred.is_some(),
        "saved_username": cred.map(|c| c.username).unwrap_or_default(),
        "base_url": state.client.base_url(),
        "cache_dir": state.store.cache_dir().display().to_string(),
    })
}

fn data_of(value: Value) -> Value {
    match value.get("data") {
        Some(data) if !data.is_null() => data.clone(),
        _ => value,
    }
}

fn hoc_ky_json(list: &[HocKyInfo]) -> Value {
    Value::Array(
        list.iter()
            .map(|hk| {
                json!({
                    "hoc_ky": hk.value,
                    "ten_hoc_ky": hk.label,
                    "ngay_bat_dau_hk": hk.start,
                    "ngay_ket_thuc_hk": hk.end,
                })
            })
            .collect(),
    )
}

/// Payload sống thất bại thì trả bản lưu gần nhất kèm lý do, để UI đánh dấu "dữ liệu cũ"
/// thay vì báo lỗi khi cổng đào tạo bảo trì.
fn live_or_cache(state: &AppState, key: &str, live: Result<Value>) -> Result<Value> {
    match live {
        Ok(payload) => {
            state.store.write_cache(key, &payload);
            Ok(with_source(payload, "live", None))
        }
        Err(error) => match state.store.read_cache(key) {
            Some((payload, cached_at)) => {
                Ok(with_source(payload, "cache", Some((error.message, cached_at))))
            }
            None => Err(error),
        },
    }
}

fn with_source(mut payload: Value, source: &str, stale: Option<(String, i64)>) -> Value {
    let Some(object) = payload.as_object_mut() else {
        return payload;
    };
    object.insert("source".into(), json!(source));
    if let Some((message, cached_at)) = stale {
        object.insert("stale_message".into(), json!(message));
        object.insert("cached_at".into(), json!(cached_at));
        if let Some(label) = Local
            .timestamp_opt(cached_at, 0)
            .single()
            .map(|t| t.format("%H:%M %d/%m/%Y").to_string())
        {
            object.insert("cached_at_label".into(), json!(label));
        }
    }
    payload
}

/* ============================ Phiên đăng nhập ============================ */

#[tauri::command]
pub async fn app_status(state: tauri::State<'_, AppState>) -> Result<Value> {
    let guard = state.session.lock().await;
    Ok(session_view(&state, guard.as_ref()))
}

/// WebKitGTK chỉ phát được âm thanh khi GStreamer có `autoaudiosink` (thuộc
/// `gst-plugins-good`). Thiếu thì mọi hiệu ứng trò chơi im lặng mà webview không báo lỗi,
/// nên hỏi thẳng registry một lần để UI gợi ý đúng gói thay vì để người dùng đoán.
#[tauri::command]
pub async fn audio_output() -> String {
    if !cfg!(target_os = "linux") {
        return "ok".to_string();
    }
    let probe = tokio::task::spawn_blocking(|| {
        std::process::Command::new("gst-inspect-1.0")
            .arg("autoaudiosink")
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
    })
    .await;
    match probe {
        Ok(Ok(status)) if status.success() => "ok",
        Ok(Ok(_)) => "missing",
        // Không có `gst-inspect-1.0` thì chịu, đừng báo sai là thiếu gói.
        _ => "unknown",
    }
    .to_string()
}

#[tauri::command]
pub async fn login(
    state: tauri::State<'_, AppState>,
    username: String,
    password: String,
    remember: bool,
) -> Result<Value> {
    let username = username.trim().to_string();
    if username.is_empty() || password.is_empty() {
        return Err(AppError::auth("Thiếu MSSV hoặc mật khẩu."));
    }
    let set = state.client.login(&username, &password).await?;
    let session = persist(&state, &username, set);
    {
        let mut guard = state.session.lock().await;
        *guard = Some(session.clone());
    }

    if remember {
        state
            .store
            .save_credentials(&Credentials {
                username: username.clone(),
                password,
            })
            .map_err(|e| AppError::new("storage", format!("Không lưu được tài khoản: {e}")))?;
    }
    let guard = state.session.lock().await;
    Ok(session_view(&state, guard.as_ref()))
}

#[tauri::command]
pub async fn logout(state: tauri::State<'_, AppState>) -> Result<Value> {
    *state.session.lock().await = None;
    state.store.clear_session();
    state.store.clear_credentials();
    state.store.clear_cache();
    Ok(session_view(&state, None))
}

#[tauri::command]
pub async fn set_auto_relogin(
    state: tauri::State<'_, AppState>,
    enabled: bool,
) -> Result<Value> {
    if enabled {
        let password = state
            .store
            .load_credentials()
            .map(|c| c.password)
            .ok_or_else(|| {
                AppError::auth("Cần đăng nhập lại một lần để lưu tài khoản tự kết nối.")
            })?;
        let username = {
            let guard = state.session.lock().await;
            guard
                .as_ref()
                .map(|s| s.username.clone())
                .ok_or_else(AppError::no_session)?
        };
        state
            .store
            .save_credentials(&Credentials { username, password })
            .map_err(|e| AppError::new("storage", format!("Không lưu được tài khoản: {e}")))?;
    } else {
        state.store.clear_credentials();
    }
    let guard = state.session.lock().await;
    Ok(session_view(&state, guard.as_ref()))
}

/* ============================== Dữ liệu ============================== */

async fn load_tkb(state: &AppState, hoc_ky: Option<u32>) -> Result<Value> {
    let list = match guarded(state, &Dkmh::hoc_ky_tkb()).await {
        Ok(value) => dkmh::read_hoc_ky_list(&data_of(value)),
        Err(_) => Vec::new(),
    };
    let chosen = hoc_ky.or_else(|| dkmh::pick_current_hoc_ky(&list, dkmh::vn_now().date_naive()));
    let Some(chosen) = chosen else {
        return Err(AppError::api("Không xác định được học kỳ đang chạy."));
    };

    let data = data_of(guarded(state, &Dkmh::tkb_theo_hoc_ky(chosen)).await?);
    if data.get("ds_tuan_tkb").and_then(Value::as_array).is_none() {
        return Err(AppError::api("Không lấy được dữ liệu thời khóa biểu."));
    }
    Ok(json!({
        "data": data,
        "hoc_ky_da_chon": chosen,
        "ds_hoc_ky": hoc_ky_json(&list),
    }))
}

/// Cache theo học kỳ thực sự đã chọn để "tự động" và chọn tay cùng một bản ghi.
fn resolved_hoc_ky(payload: &std::result::Result<Value, AppError>) -> String {
    payload
        .as_ref()
        .ok()
        .and_then(|value| value.get("hoc_ky_da_chon"))
        .and_then(Value::as_u64)
        .map(|value| value.to_string())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn fetch_tkb(state: tauri::State<'_, AppState>, hoc_ky: Option<u32>) -> Result<Value> {
    let live = load_tkb(&state, hoc_ky).await;
    let key = format!("tkb.{}", resolved_hoc_ky(&live));
    live_or_cache(&state, &key, live)
}

#[tauri::command]
pub async fn fetch_grades(state: tauri::State<'_, AppState>) -> Result<Value> {
    let live = guarded(&state, &Dkmh::diem_sinh_vien())
        .await
        .map(data_of);
    live_or_cache(&state, "grades", live)
}

async fn load_exams(state: &AppState, hoc_ky: Option<u32>, is_midterm: bool) -> Result<Value> {
    let list = match guarded(state, &Dkmh::hoc_ky_lich_thi()).await {
        Ok(value) => dkmh::read_hoc_ky_list(&data_of(value)),
        Err(_) => Vec::new(),
    };
    let chosen = hoc_ky.or_else(|| dkmh::pick_current_hoc_ky(&list, dkmh::vn_now().date_naive()));
    let Some(chosen) = chosen else {
        return Err(AppError::api("Không có học kỳ nào có lịch thi."));
    };
    let data = data_of(guarded(state, &Dkmh::lich_thi_theo_hoc_ky(chosen, is_midterm)).await?);
    Ok(json!({
        "data": data,
        "hoc_ky_da_chon": chosen,
        "is_giua_ky": is_midterm,
        "ds_hoc_ky": hoc_ky_json(&list),
    }))
}

#[tauri::command]
pub async fn fetch_exams(
    state: tauri::State<'_, AppState>,
    hoc_ky: Option<u32>,
    is_midterm: bool,
) -> Result<Value> {
    let live = load_exams(&state, hoc_ky, is_midterm).await;
    let key = format!("exams.{}.{}", resolved_hoc_ky(&live), is_midterm);
    live_or_cache(&state, &key, live)
}

/// Thông tin cá nhân + trạng thái cửa sổ đăng ký + kết quả đã ghi danh + nhóm tổ đang mở.
/// Ba endpoint độc lập nên một cái lỗi vẫn còn dữ liệu để hiển thị.
#[tauri::command]
pub async fn fetch_registration(state: tauri::State<'_, AppState>) -> Result<Value> {
    let info = guarded(&state, &Dkmh::sinh_vien_info())
        .await
        .map(data_of);
    let sections_data = guarded(&state, &Dkmh::danh_sach_nhom_to())
        .await
        .map(data_of);
    let registered = guarded(&state, &Dkmh::ket_qua_dang_ky())
        .await
        .map(data_of);

    let mut first_error: Option<AppError> = None;
    let mut take = |result: Result<Value>| {
        match result {
            Ok(value) => value,
            Err(error) => {
                first_error.get_or_insert(error);
                Value::Null
            }
        }
    };
    let student = take(info);
    let sections = take(sections_data);
    let registered = take(registered);
    if student.is_null() && sections.is_null() && registered.is_null() {
        return Err(first_error.unwrap_or_else(AppError::no_session));
    }

    let payload = json!({
        "student": student,
        "sections": sections,
        "registered": registered,
    });
    live_or_cache(&state, "registration", Ok(payload))
}

#[tauri::command]
pub async fn export_ics(state: tauri::State<'_, AppState>, hoc_ky: Option<u32>) -> Result<Value> {
    let payload = load_tkb(&state, hoc_ky).await?;
    let data = payload
        .get("data")
        .cloned()
        .filter(|value| !value.is_null())
        .ok_or_else(|| AppError::api("Chưa có dữ liệu thời khóa biểu để xuất."))?;

    let content = crate::ics::build_ics(&data)?;
    let label = payload
        .get("hoc_ky_da_chon")
        .and_then(Value::as_u64)
        .map(|value| value.to_string())
        .unwrap_or_else(|| "hien-tai".to_string());

    let path = export_path(&state.store, &label)?;
    std::fs::write(&path, content)
        .map_err(|e| AppError::new("storage", format!("Không ghi được file: {e}")))?;

    Ok(json!({ "path": path.display().to_string() }))
}

#[tauri::command]
pub async fn clear_cache(state: tauri::State<'_, AppState>) -> Result<bool> {
    state.store.clear_cache();
    Ok(true)
}

/// Khoá chung cho dữ liệu người dùng tự tạo trong app. Schema nằm hết bên UI nên thêm trường
/// mới không cần bản phát hành Rust.
const HUB_MAX_BYTES: usize = 256 * 1024;

#[tauri::command]
pub async fn hub_get(state: tauri::State<'_, AppState>, key: String) -> Result<Value> {
    let value = state
        .store
        .read_data(&key)
        .map_err(|e| AppError::new("storage", format!("Không đọc được dữ liệu: {e}")))?;
    Ok(value.unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn hub_set(
    state: tauri::State<'_, AppState>,
    key: String,
    value: Value,
) -> Result<bool> {
    let size = serde_json::to_string(&value)
        .map(|text| text.len())
        .unwrap_or(usize::MAX);
    if size > HUB_MAX_BYTES {
        return Err(AppError::new(
            "storage",
            "Dữ liệu tự lưu vượt quá 256 KB — hãy bớt mục trong danh sách đã lưu.",
        ));
    }
    state
        .store
        .write_data(&key, &value)
        .map_err(|e| AppError::new("storage", format!("Không lưu được dữ liệu: {e}")))?;
    Ok(true)
}

/// Ảnh QR app vừa vẽ. `data` là data URL PNG từ canvas. Không dùng `<a download>` vì
/// WebKitGTK không tin cậy đường đó và CSP chặn điều hướng top-level tới `data:`.
#[tauri::command]
pub async fn save_qr_png(
    state: tauri::State<'_, AppState>,
    name: String,
    data: String,
) -> Result<Value> {
    let bytes = crate::qr::decode_png(&data)?;
    let path = download_dir()
        .unwrap_or_else(|| state.store.cache_dir().to_path_buf())
        .join(crate::qr::safe_name(&name));
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&path, &bytes)
        .map_err(|e| AppError::new("storage", format!("Không ghi được file: {e}")))?;
    Ok(json!({ "path": path.display().to_string(), "bytes": bytes.len() }))
}

/// Bản mới trên GitHub Releases. `force = false` là lượt kiểm tra nền lúc khởi động
/// (đọc cache, im lặng khi mạng lỗi); `true` là người dùng bấm tay nên phải báo rõ.
#[tauri::command]
pub async fn update_check(
    state: tauri::State<'_, AppState>,
    force: bool,
) -> Result<Value> {
    crate::update::check(&state.store, force).await
}

/// Linux và macOS không tự mở lại sau khi cài bản mới, nên UI cần lệnh này để khởi động lại.
#[tauri::command]
pub fn restart_app(app: tauri::AppHandle) {
    app.restart()
}

fn export_path(store: &Store, hoc_ky: &str) -> Result<PathBuf> {
    let target = download_dir().unwrap_or_else(|| store.cache_dir().to_path_buf());
    let _ = std::fs::create_dir_all(&target);
    Ok(target.join(format!("thoi-khoa-bieu-{hoc_ky}.ics")))
}

/// Không thêm crate dirs chỉ để lấy ~/Downloads — đọc env là đủ trên cả ba hệ.
fn download_dir() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("XDG_DOWNLOAD_DIR") {
        let path = PathBuf::from(path);
        if path.is_dir() {
            return Some(path);
        }
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)?;
    ["Downloads", "Tải về", "Download"]
        .iter()
        .map(|name| home.join(name))
        .find(|path| path.is_dir())
}

/* ========================== Đăng ký môn: ghi danh ========================== */

#[tauri::command]
pub async fn register_section(
    state: tauri::State<'_, AppState>,
    id_to_hoc: String,
    checked: bool,
) -> Result<Value> {
    let id = id_to_hoc.trim();
    if id.is_empty() {
        return Err(AppError::api("Thiếu mã nhóm tổ để đăng ký."));
    }
    let value = guarded(&state, &Dkmh::register_section(id, checked)).await?;
    if value.get("result").and_then(Value::as_bool) == Some(false) {
        let message = value
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("Cổng DKMH từ chối thao tác đăng ký.");
        return Err(AppError::api(message.to_string()));
    }
    if let Some(code) = value.get("code").and_then(Value::as_i64) {
        if code != 200 {
            let message = value
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("Cổng DKMH từ chối thao tác đăng ký.");
            return Err(AppError::api(message.to_string()));
        }
    }
    Ok(value)
}

/* ========================= Khảo sát giảng viên (zms) ========================= */

#[tauri::command]
pub async fn survey_forms(state: tauri::State<'_, AppState>) -> Result<Value> {
    guarded(&state, &Dkmh::survey_forms()).await
}

#[tauri::command]
pub async fn survey_questions(
    state: tauri::State<'_, AppState>,
    id_form: String,
    id_doi_tuong: String,
) -> Result<Value> {
    if id_form.trim().is_empty() || id_doi_tuong.trim().is_empty() {
        return Err(AppError::api("Thiếu thông tin đợt khảo sát hoặc đối tượng."));
    }
    guarded(&state, &Dkmh::survey_questions(id_form.trim(), id_doi_tuong.trim())).await
}

#[tauri::command]
pub async fn survey_submit(
    state: tauri::State<'_, AppState>,
    id_form: String,
    id_doi_tuong: String,
    ds_tra_loi: Value,
) -> Result<Value> {
    if id_form.trim().is_empty() || id_doi_tuong.trim().is_empty() {
        return Err(AppError::api("Thiếu thông tin đợt khảo sát hoặc đối tượng."));
    }
    if !ds_tra_loi.is_array() {
        return Err(AppError::api("Danh sách câu trả lời không hợp lệ."));
    }
    let value = guarded(
        &state,
        &Dkmh::survey_submit(id_form.trim(), id_doi_tuong.trim(), &ds_tra_loi),
    )
    .await?;
    if value.get("result").and_then(Value::as_bool) == Some(false) {
        let message = value
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("Cổng DKMH từ chối bài khảo sát.");
        return Err(AppError::api(message.to_string()));
    }
    Ok(value)
}

/* ========================= Điểm rèn luyện (DRL) ========================= */

async fn drl_cookie(state: &AppState) -> Result<String> {
    state
        .drl_cookie
        .lock()
        .await
        .clone()
        .ok_or_else(|| AppError::auth("Chưa đăng nhập hệ thống Đánh giá rèn luyện."))
}

#[tauri::command]
pub async fn drl_status(state: tauri::State<'_, AppState>) -> Result<Value> {
    let logged = state.drl_cookie.lock().await.is_some();
    Ok(json!({ "logged_in": logged }))
}

#[tauri::command]
pub async fn drl_login(
    state: tauri::State<'_, AppState>,
    username: String,
    password: String,
) -> Result<Value> {
    let username = username.trim().to_string();
    if username.is_empty() || password.is_empty() {
        return Err(AppError::auth("Nhập đủ MSSV và mật khẩu DRL."));
    }
    let cookie = state.services.drl_login(&username, &password).await?;
    *state.drl_cookie.lock().await = Some(cookie);
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub async fn drl_logout(state: tauri::State<'_, AppState>) -> Result<Value> {
    *state.drl_cookie.lock().await = None;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub async fn drl_class_list(state: tauri::State<'_, AppState>) -> Result<String> {
    let cookie = drl_cookie(&state).await?;
    state.services.drl_class_list(&cookie).await
}

#[tauri::command]
pub async fn drl_class_grades(state: tauri::State<'_, AppState>) -> Result<String> {
    let cookie = drl_cookie(&state).await?;
    state.services.drl_class_grades(&cookie).await
}

#[tauri::command]
pub async fn drl_student_detail(
    state: tauri::State<'_, AppState>,
    student_id: String,
) -> Result<String> {
    let cookie = drl_cookie(&state).await?;
    let id = student_id.trim();
    if id.is_empty() {
        return Err(AppError::api("Thiếu MSSV sinh viên."));
    }
    state.services.drl_student_detail(&cookie, id).await
}

#[tauri::command]
pub async fn drl_save_student(
    state: tauri::State<'_, AppState>,
    student_id: String,
    scores: Value,
) -> Result<Value> {
    let cookie = drl_cookie(&state).await?;
    let id = student_id.trim();
    if id.is_empty() {
        return Err(AppError::api("Thiếu MSSV sinh viên."));
    }
    let map = scores
        .as_object()
        .ok_or_else(|| AppError::api("Dữ liệu điểm không hợp lệ."))?;
    state.services.drl_save(&cookie, id, map).await?;
    Ok(json!({ "ok": true }))
}

/* ========================= Dịch vụ NLS & tiện ích ========================= */

#[tauri::command]
pub async fn nls_fetch(
    state: tauri::State<'_, AppState>,
    origin: String,
    path: String,
    method: Option<String>,
    form: Option<Value>,
) -> Result<Value> {
    let method = method.unwrap_or_else(|| "GET".to_string());
    state
        .services
        .nls_fetch(origin.trim(), &path, &method, form.as_ref())
        .await
}

#[tauri::command]
pub async fn open_external(url: String) -> Result<bool> {
    services::open_url_external(&url)
}

#[tauri::command]
pub async fn open_nls_window(app: AppHandle, path: Option<String>) -> Result<bool> {
    services::open_nls_window(&app, path.as_deref())?;
    Ok(true)
}

/* ========================= Cổng DKMH: học vụ & tiện ích ========================= */

#[tauri::command]
pub async fn student_dashboard(state: tauri::State<'_, AppState>) -> Result<Value> {
    let live = guarded(&state, &Dkmh::dashboard()).await.map(data_of);
    live_or_cache(&state, "dashboard", live)
}

#[tauri::command]
pub async fn notices(state: tauri::State<'_, AppState>) -> Result<Value> {
    let live = guarded(&state, &Dkmh::notices()).await.map(data_of);
    live_or_cache(&state, "notices", live)
}

#[tauri::command]
pub async fn tuition_summary(state: tauri::State<'_, AppState>) -> Result<Value> {
    let live = guarded(&state, &Dkmh::tuition_summary()).await.map(data_of);
    live_or_cache(&state, "tuition", live)
}

#[tauri::command]
pub async fn tuition_detail(state: tauri::State<'_, AppState>, hoc_ky: i64) -> Result<Value> {
    let live = guarded(&state, &Dkmh::tuition_detail(hoc_ky)).await.map(data_of);
    live_or_cache(&state, &format!("tuition.{hoc_ky}"), live)
}

#[tauri::command]
pub async fn curriculum(state: tauri::State<'_, AppState>) -> Result<Value> {
    let live = guarded(&state, &Dkmh::curriculum()).await.map(data_of);
    live_or_cache(&state, "curriculum", live)
}

#[tauri::command]
pub async fn prerequisites(state: tauri::State<'_, AppState>) -> Result<Value> {
    let live = guarded(&state, &Dkmh::prerequisites()).await.map(data_of);
    live_or_cache(&state, "prerequisites", live)
}

#[tauri::command]
pub async fn address_info(state: tauri::State<'_, AppState>) -> Result<Value> {
    guarded(&state, &Dkmh::address_info()).await
}

#[tauri::command]
pub async fn feedback_list(state: tauri::State<'_, AppState>) -> Result<Value> {
    let live = guarded(&state, &Dkmh::feedback_list()).await.map(data_of);
    live_or_cache(&state, "feedback", live)
}

#[tauri::command]
pub async fn feedback_categories(state: tauri::State<'_, AppState>) -> Result<Value> {
    let live = guarded(&state, &Dkmh::feedback_categories()).await.map(data_of);
    live_or_cache(&state, "feedback_categories", live)
}

#[tauri::command]
pub async fn feedback_create(
    state: tauri::State<'_, AppState>,
    chu_de: String,
    noi_dung: String,
    id_phan_loai: String,
    ma_nguoi_gui: String,
    ten_nguoi_gui: String,
    ngay_gui: String,
) -> Result<Value> {
    if chu_de.trim().is_empty() || noi_dung.trim().is_empty() {
        return Err(AppError::api("Nhập đủ chủ đề và nội dung góp ý."));
    }
    let value = guarded(
        &state,
        &Dkmh::feedback_create(
            chu_de.trim(),
            noi_dung.trim(),
            id_phan_loai.trim(),
            ma_nguoi_gui.trim(),
            ten_nguoi_gui.trim(),
            ngay_gui.trim(),
        ),
    )
    .await?;
    if value.get("result").and_then(Value::as_bool) == Some(false) {
        let message = value
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("Cổng DKMH từ chối góp ý.");
        return Err(AppError::api(message.to_string()));
    }
    Ok(data_of(value))
}
