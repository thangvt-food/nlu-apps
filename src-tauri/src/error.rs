use serde::Serialize;

/// Lỗi trả sang webview. `code` để UI quyết định luồng (đóng form, hiện nút thử lại…),
/// `message` là câu tiếng Việt hiển thị trực tiếp.
#[derive(Debug, Clone)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
}

impl AppError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }
    pub fn network(message: impl Into<String>) -> Self {
        Self::new("network", message)
    }
    pub fn api(message: impl Into<String>) -> Self {
        Self::new("api", message)
    }
    pub fn no_session() -> Self {
        Self::new("no_session", "Chưa kết nối cổng đào tạo DKMH.")
    }
    pub fn expired() -> Self {
        Self::new(
            "expired",
            "Phiên đăng nhập hết hạn, vui lòng đăng nhập lại.",
        )
    }
    pub fn auth(message: impl Into<String>) -> Self {
        Self::new("auth", message)
    }
    pub fn is_expired(&self) -> bool {
        self.code == "expired"
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for AppError {}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(
        &self,
        serializer: S,
    ) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut s = serializer.serialize_struct("AppError", 2)?;
        s.serialize_field("code", self.code)?;
        s.serialize_field("message", &self.message)?;
        s.end()
    }
}

pub type Result<T> = std::result::Result<T, AppError>;
