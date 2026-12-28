use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// Phiên DKMH đang dùng — access token kèm hạn dùng để xoay vòng.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    pub username: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// epoch giây — access_token chết lúc này
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Credentials {
    pub username: String,
    pub password: String,
}

/// Lưu trên đĩa: phiên đăng nhập, tài khoản tự kết nối, cache payload.
pub struct Store {
    root: PathBuf,
    cache: PathBuf,
    data: PathBuf,
}

impl Store {
    pub fn new(root: PathBuf) -> io::Result<Self> {
        let cache = root.join("cache");
        let data = root.join("data");
        fs::create_dir_all(&cache)?;
        fs::create_dir_all(&data)?;
        Ok(Self { root, cache, data })
    }

    fn write_private(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        // Ghi file tạm rồi đổi tên để không bao giờ để lại file cut giữa chừng.
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, bytes)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600))?;
        }
        fs::rename(&tmp, path)?;
        Ok(())
    }

    fn session_path(&self) -> PathBuf {
        self.root.join("session.json")
    }
    fn cred_path(&self) -> PathBuf {
        self.root.join("account.json")
    }

    fn data_path(&self, key: &str) -> io::Result<PathBuf> {
        if !is_safe_key(key) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Tên khoá dữ liệu không hợp lệ.",
            ));
        }
        Ok(self.data.join(format!("{key}.json")))
    }

    pub fn load_session(&self) -> Option<Session> {
        read_json(&self.session_path())
    }

    pub fn save_session(&self, session: &Session) -> io::Result<()> {
        self.write_private(&self.session_path(), &serde_json::to_vec_pretty(session).unwrap_or_default())
    }

    pub fn clear_session(&self) {
        let _ = fs::remove_file(self.session_path());
    }

    pub fn load_credentials(&self) -> Option<Credentials> {
        read_json(&self.cred_path())
    }

    pub fn save_credentials(&self, cred: &Credentials) -> io::Result<()> {
        self.write_private(&self.cred_path(), &serde_json::to_vec_pretty(cred).unwrap_or_default())
    }

    pub fn clear_credentials(&self) {
        let _ = fs::remove_file(self.cred_path());
    }

    /// Payload thành công gần nhất, dùng khi mạng lỗi hoặc cổng DKMH bảo trì.
    pub fn read_cache(&self, key: &str) -> Option<(Value, i64)> {
        let path = self.cache.join(format!("{key}.json"));
        let meta = fs::metadata(&path).ok()?;
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)?;
        read_json::<Value>(&path).map(|v| (v, modified))
    }

    pub fn write_cache(&self, key: &str, value: &Value) {
        let path = self.cache.join(format!("{key}.json"));
        let _ = self.write_private(&path, &serde_json::to_vec(value).unwrap_or_default());
    }

    pub fn clear_cache(&self) {
        if let Ok(entries) = fs::read_dir(&self.cache) {
            for entry in entries.flatten() {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    pub fn cache_dir(&self) -> &Path {
        &self.cache
    }

    /// Dữ liệu người dùng tạo trong app (danh sách lớp, cấu hình trò chơi) — **không** nằm
    /// trong `cache/` vì đăng xuất xoá toàn bộ cache.
    pub fn read_data(&self, key: &str) -> io::Result<Option<Value>> {
        Ok(read_json(&self.data_path(key)?))
    }

    pub fn write_data(&self, key: &str, value: &Value) -> io::Result<()> {
        let path = self.data_path(key)?;
        self.write_private(&path, &serde_json::to_vec(value).unwrap_or_default())
    }
}

/// Khoá đến từ webview nên phải chặn đường dẫn `../`; bảng từ [a-z0-9-] đủ cho mọi khoá cần dùng.
fn is_safe_key(key: &str) -> bool {
    let bytes = key.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 40
        && bytes.iter().enumerate().all(|(index, &byte)| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || (byte == b'-' && index > 0)
        })
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_store(tag: &str) -> Store {
        let root = std::env::temp_dir().join(format!("nlu-hub-store-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        Store::new(root.clone()).expect("tạo được thư mục dữ liệu tạm")
    }

    #[test]
    fn du_liu_tr_choi_song_sau_khi_xoa_cache() {
        let store = temp_store("keep");
        store
            .write_data("games-v1", &json!({ "roster": "Nguyễn Văn An" }))
            .unwrap();
        store.write_cache("tkb", &json!({ "ok": true }));

        store.clear_cache();

        let kept = store.read_data("games-v1").unwrap();
        assert_eq!(kept, Some(json!({ "roster": "Nguyễn Văn An" })));
        assert!(store.read_cache("tkb").is_none());
        let _ = fs::remove_dir_all(store.root);
    }

    #[test]
    fn khoa_xau_bi_tu_choi() {
        let store = temp_store("keys");
        for key in ["", "../session", "games v1", "GAMES", "a..b", "-lead", &"x".repeat(41)] {
            assert!(store.write_data(key, &json!(1)).is_err(), "phải chặn khoá {key:?}");
            assert!(store.read_data(key).is_err(), "phải chặn khoá {key:?}");
        }
        assert!(store.write_data("games-v2", &json!(1)).is_ok());
        let _ = fs::remove_dir_all(store.root);
    }

    #[test]
    fn file_hong_tra_ve_khong_khong_phai_loi() {
        let store = temp_store("corrupt");
        store.write_data("games-v1", &json!({ "a": 1 })).unwrap();
        fs::write(store.data.join("games-v1.json"), "{ không phải json").unwrap();
        assert_eq!(store.read_data("games-v1").unwrap(), None);
        let _ = fs::remove_dir_all(store.root);
    }
}
