/* ==========================================================================
   api.js — cầu nối sang Rust. Webview không tự gọi cổng DKMH: mọi network,
   token và cache nằm trong nhân Rust để UI không bao giờ chạm mật khẩu.
   ========================================================================== */

const bridge = window.__TAURI__?.core?.invoke;

export const hasBridge = Boolean(bridge);

export class ApiError extends Error {
    constructor(code, message) {
        super(message || "Lỗi không xác định.");
        this.code = code || "unknown";
    }
}

async function call(command, args) {
    if (!bridge) {
        throw new ApiError("bridge", "Cầu nối Tauri chưa sẵn sàng — chạy `cargo tauri dev` hoặc mở bản build.");
    }
    try {
        return await bridge(command, args ?? {});
    } catch (error) {
        if (error && typeof error === "object" && error.code) throw new ApiError(error.code, error.message);
        throw new ApiError("unknown", typeof error === "string" ? error : error?.message || "Lỗi không xác định.");
    }
}

export const appStatus = () => call("app_status");
export const login = (username, password, remember) => call("login", { username, password, remember });
export const logout = () => call("logout");
export const setAutoRelogin = (enabled) => call("set_auto_relogin", { enabled });
export const fetchTkb = (hocKy) => call("fetch_tkb", { hocKy: hocKy ?? null });
export const fetchGrades = () => call("fetch_grades");
export const fetchExams = (hocKy, isMidterm) => call("fetch_exams", { hocKy: hocKy ?? null, isMidterm });
export const fetchRegistration = () => call("fetch_registration");
export const exportIcs = (hocKy) => call("export_ics", { hocKy: hocKy ?? null });
export const clearCache = () => call("clear_cache");

/** Kho payload đã tải để các màn dùng lại, không gọi lại cổng DKMH mỗi lần chuyển trang. */
export const data = {
    tkb: null,
    grades: null,
    exams: null,
    registration: null,
};

export function remember(key, payload) {
    data[key] = payload;
    return payload;
}

export function forgetAll() {
    data.tkb = null;
    data.grades = null;
    data.exams = null;
    data.registration = null;
}
