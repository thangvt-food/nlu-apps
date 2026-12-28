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
/** "ok" | "missing" | "unknown" — máy thiếu GStreamer autoaudiosink thì trò chơi không kêu. */
export const audioOutput = () => call("audio_output");
export const login = (username, password, remember) => call("login", { username, password, remember });
export const logout = () => call("logout");
export const setAutoRelogin = (enabled) => call("set_auto_relogin", { enabled });
export const fetchTkb = (hocKy) => call("fetch_tkb", { hocKy: hocKy ?? null });
export const fetchGrades = () => call("fetch_grades");
export const fetchExams = (hocKy, isMidterm) => call("fetch_exams", { hocKy: hocKy ?? null, isMidterm });
export const fetchRegistration = () => call("fetch_registration");
export const exportIcs = (hocKy) => call("export_ics", { hocKy: hocKy ?? null });
export const clearCache = () => call("clear_cache");

/* Đăng ký môn (ghi) */
export const registerSection = (idToHoc, checked) => call("register_section", { idToHoc, checked });

/* Khảo sát giảng viên (zms) */
export const surveyForms = () => call("survey_forms");
export const surveyQuestions = (idForm, idDoiTuong) => call("survey_questions", { idForm, idDoiTuong });
export const surveySubmit = (idForm, idDoiTuong, dsTraLoi) => call("survey_submit", { idForm, idDoiTuong, dsTraLoi });

/* Điểm rèn luyện (DRL) */
export const drlStatus = () => call("drl_status");
export const drlLogin = (username, password) => call("drl_login", { username, password });
export const drlLogout = () => call("drl_logout");
export const drlClassList = () => call("drl_class_list");
export const drlClassGrades = () => call("drl_class_grades");
export const drlStudentDetail = (studentId) => call("drl_student_detail", { studentId });
export const drlSaveStudent = (studentId, scores) => call("drl_save_student", { studentId, scores });

/* Dịch vụ NLS & tiện ích */
export const nlsFetch = (origin, path, method, form) => call("nls_fetch", { origin, path, method: method ?? "GET", form: form ?? null });
export const openExternal = (url) => call("open_external", { url });
export const openNlsWindow = (path) => call("open_nls_window", { path: path ?? null });

/* Dữ liệu do người dùng tạo trong app (danh sách lớp, cấu hình trò chơi) — sống độc lập
   với phiên DKMH, đăng xuất không xoá. */
export const hubGet = (key) => call("hub_get", { key });
export const hubSet = (key, value) => call("hub_set", { key, value });

/** Xuất PNG: canvas.toDataURL → Rust giải base64 và ghi vào ~/Downloads. */
export const saveQrPng = (name, data) => call("save_qr_png", { name, data });

/* Bản mới trên GitHub Releases — request đi từ Rust nên CSP của webview không liên quan. */
export const updateCheck = (force) => call("update_check", { force: Boolean(force) });

/* Tự cập nhật: plugin `updater` của Tauri. Repo không có bundler JS nên gọi thẳng lệnh IPC.
   `rid` là handle phía Rust cho bản cập nhật mà `check` vừa trả về. */
const core = window.__TAURI__?.core;

function eventChannel(handler) {
    if (core?.Channel) return new core.Channel(handler);
    return core?.transformCallback ? core.transformCallback(handler) : handler;
}

export const updaterCheck = () => call("plugin:updater|check", {});
export const updaterInstall = (rid, onEvent) => call("plugin:updater|download_and_install", { rid, onEvent: eventChannel(onEvent) });
export const restartApp = () => call("restart_app");

/* Cổng DKMH chính thức: học vụ & tiện ích */
export const studentDashboard = () => call("student_dashboard");
export const fetchNotices = () => call("notices");
export const tuitionSummary = () => call("tuition_summary");
export const tuitionDetail = (hocKy) => call("tuition_detail", { hocKy });
export const fetchCurriculum = () => call("curriculum");
export const fetchPrerequisites = () => call("prerequisites");
export const fetchAddressInfo = () => call("address_info");
export const feedbackList = () => call("feedback_list");
export const feedbackCategories = () => call("feedback_categories");
export const feedbackCreate = (payload) => call("feedback_create", payload);

/** Kho payload đã tải để các màn dùng lại, không gọi lại cổng DKMH mỗi lần chuyển trang. */
export const data = {
    tkb: null,
    grades: null,
    exams: null,
    registration: null,
    dashboard: null,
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
    data.dashboard = null;
}
