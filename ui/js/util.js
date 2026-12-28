/* ==========================================================================
   util.js — hyperscript tối giản + escape mặc định, icon nét, date Việt.
   ========================================================================== */

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

/**
 * Tagged template tự escape mọi nội suy. Kết quả là object {__html} —
 * lồng template này vào template kia hoặc mảng các template đều an toàn.
 */
export function html(strings, ...values) {
    let out = "";
    strings.forEach((part, i) => {
        out += part;
        const value = values[i];
        if (value === null || value === undefined || value === false) return;
        if (value.__html !== undefined) out += value.__html;
        else if (Array.isArray(value)) out += value.map((v) => (v?.__html !== undefined ? v.__html : esc(v))).join("");
        else out += esc(value);
    });
    return { __html: out };
}

/** Đánh dấu chuỗi đã tự xử lý an toàn (dùng cho style/attr dựng sẵn). */
export const safe = (value) => ({ __html: String(value ?? "") });

export function render(target, content) {
    const el = typeof target === "string" ? document.querySelector(target) : target;
    if (el) el.innerHTML = content?.__html !== undefined ? content.__html : String(content ?? "");
    return el;
}

export const $ = (selector, scope = document) => scope.querySelector(selector);
export const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

/** CSS có @media kill animation, còn JS rAF thì phải tự hỏi. */
export const reduceMotion = () =>
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);

/** Uỷ quyền sự kiện: gắn một lần cho cả danh sách render lại. */
export function onClick(root, selector, handler) {
    root.addEventListener("click", (event) => {
        const match = event.target.closest(selector);
        if (match && root.contains(match)) handler(event, match);
    });
}

/* ------------------------------- Icons nét ------------------------------- */

const PATHS = {
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
    calendar:
        '<rect x="3.5" y="5" width="17" height="15.5" rx="2.2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.2l3.4 2"/>',
    doc: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M9 12h7M9 15.5h7M9 8.5h3.5"/>',
    exam: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 3.5h6v2.5H9z"/><path d="M8.8 12.4l2 2 4-4.2"/>',
    book: '<path d="M4.5 5.2A1.7 1.7 0 0 1 6.2 3.5H19v17H6.2a1.7 1.7 0 0 1-1.7-1.7z"/><path d="M4.5 18.8h14.3M9.5 8h5m0 0v5l-2.5-1.6L9.5 13V8z"/>',
    life: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.4"/><path d="M6 6l3.6 3.6M18 6l-3.6 3.6M6 18l3.6-3.6M18 18l-3.6-3.6"/>',
    download: '<path d="M12 3.8v11"/><path d="M7.6 10.6L12 15l4.4-4.4"/><path d="M4.5 19.5h15"/>',
    refresh:
        '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20.4 4.2v4.4H16"/>',
    chevronL: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    chevronR: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
    chevronD: '<path d="M5.5 9 12 15.5 18.5 9"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="M15.4 15.4 20 20"/>',
    logout: '<path d="M14.5 4.5H6.2A1.7 1.7 0 0 0 4.5 6.2v11.6a1.7 1.7 0 0 0 1.7 1.7h8.3"/><path d="M17 8.5 20.5 12 17 15.5M20 12h-8"/>',
    user: '<circle cx="12" cy="8.4" r="3.7"/><path d="M4.8 20.2c1.2-3.6 3.9-5.4 7.2-5.4s6 1.8 7.2 5.4"/>',
    pin: '<path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
    users: '<circle cx="9.4" cy="8.6" r="3.4"/><path d="M3.5 20c1-3.3 3.3-5 5.9-5s4.9 1.7 5.9 5"/><path d="M16 5.6a3.4 3.4 0 0 1 0 6.4M18 15.4c1.4.7 2.3 2.2 2.8 4.1"/>',
    check: '<path d="M5 12.8 9.6 17.4 19 6.6"/>',
    alert: '<path d="M12 4.2 21 19.6H3z"/><path d="M12 10v4.2M12 17.2v.1"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11.2v5M12 8v.1"/>',
    list: '<path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20"/><path d="M4.4 6.5h.1M4.4 12h.1M4.4 17.5h.1"/>',
    spark: '<path d="M12 3.5 13.9 9 19.5 11 13.9 13 12 18.5 10.1 13 4.5 11 10.1 9z"/>',
    key: '<circle cx="8.2" cy="12" r="4.2"/><path d="M12.4 12H21l-1.6 2.6M17.2 12v2.8"/>',
    building:
        '<path d="M4.5 20.5V6.2L12 3.5l7.5 2.7v14.3"/><path d="M9.5 20.5v-5.2h5v5.2M8.5 9h1.2M14.3 9h1.2M8.5 12.2h1.2M14.3 12.2h1.2"/>',
    wallet:
        '<rect x="3.5" y="6" width="17" height="13.5" rx="2.4"/><path d="M3.5 10.5h17M16.5 15.2h1.5"/>',
    keyboard:
        '<rect x="2.5" y="5.5" width="19" height="13" rx="3"/><path d="M6.2 9.6h.1M9.8 9.6h.1M13.4 9.6h.1M17 9.6h.1M6.2 12.6h.1M9.8 12.6h.1M13.4 12.6h.1M17 12.6h.1M8 15.6h8"/>',
    star: '<path d="M12 3.6l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.8 1-5.9L3.5 9.8l5.9-.8z"/>',
    edit: '<path d="M4.5 19.5h4l10-10-4-4-10 10z"/><path d="M12.5 5.5l4 4"/>',
    briefcase:
        '<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M8.5 7.5V5.8a1.8 1.8 0 0 1 1.8-1.8h3.4a1.8 1.8 0 0 1 1.8 1.8v1.7M3.5 12.4h17"/>',
    cap: '<path d="M12 4.2 2.7 8.8 12 13.4l9.3-4.6z"/><path d="M6.3 11v4.5c1.4 1.5 3.4 2.3 5.7 2.3s4.3-.8 5.7-2.3V11M20.6 9.6v5.1"/>',
    bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.6 1.7H4.9z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
    wheel:
        '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.4"/><path d="M12 3.5v6.2M12 14.3v6.2M3.5 12h6.2M14.3 12h6.2M6 6l4.1 4.1M13.9 13.9 18 18M18 6l-4.1 4.1M10.1 13.9 6 18"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3.4"/><path d="M8.6 8.6h.1M15.4 8.6h.1M12 12h.1M8.6 15.4h.1M15.4 15.4h.1"/>',
    coin: '<ellipse cx="12" cy="8.4" rx="7.4" ry="3.6"/><path d="M4.6 8.4v7.2c0 2 3.3 3.6 7.4 3.6s7.4-1.6 7.4-3.6V8.4"/>',
    shuffle:
        '<path d="M3.5 6.5h3.2c1.8 0 2.8 1.1 3.9 2.9M3.5 17.5h3.2c1.8 0 2.8-1.1 3.9-2.9M14.1 14.6c1.1-1.8 2.1-2.9 3.9-2.9h2.5"/><path d="M17.4 4.6 20.6 7.4 17.4 10.2M17.4 13.8 20.6 16.6 17.4 19.4"/>',
    vol: '<path d="M4.5 9.4v5.2h3.1l4.3 3.6V5.8l-4.3 3.6z"/><path d="M15.4 9.2a4.1 4.1 0 0 1 0 5.6M18 6.6a7.6 7.6 0 0 1 0 10.8"/>',
    volOff: '<path d="M4.5 9.4v5.2h3.1l4.3 3.6V5.8l-4.3 3.6z"/><path d="M15.6 9.8 20 14.2M20 9.8l-4.4 4.4"/>',
    qr: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.3"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.3"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.3"/><path d="M6.2 6.2h1.6v1.6H6.2zM16.2 6.2h1.6v1.6h-1.6zM6.2 16.2h1.6v1.6H6.2z"/><path d="M13.5 13.5h3.2v3.2h-3.2zM20.5 13.5v.1M20.5 20.5v.1M16.7 20.5h3.8v-3.8"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.6"/><circle cx="9" cy="10" r="1.7"/><path d="M4.6 17.6 9.8 12.6 14 16.6l2.6-2.4 3.6 3.4"/>',
};

export function icon(name, size = 17, stroke = 1.75) {
    const body = PATHS[name] || PATHS.info;
    return safe(
        `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`,
    );
}

/* -------------------------------- Ngày giờ -------------------------------- */

/** dd/MM/yyyy → Date theo giờ máy, hoặc null. */
export function parseVn(value) {
    if (!value) return null;
    const text = String(value).trim();
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]);
    const parts = text.split(/[/\-]/).map(Number);
    if (parts.length < 3 || parts.some(isNaN)) return null;
    return new Date(parts[2], parts[1] - 1, parts[0]);
}

export const toVn = (date) =>
    `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;

export const addDays = (date, days) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
};

/** Thứ trong hệ đánh giá của cổng DKMH: 2 = Thứ 2 … 8 = Chủ nhật. */
export const DAY_LABELS = ["", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
export const dayNumber = (date) => (date.getDay() === 0 ? 8 : date.getDay() + 1);

const MONTHS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
export const monthName = (date) => MONTHS[date.getMonth()];

export function startOfWeek(date) {
    const d = new Date(date);
    const shift = (d.getDay() + 6) % 7; // lấy Thứ 2 làm đầu tuần
    return addDays(d, -shift);
}

export function daysUntil(value) {
    const target = parseVn(value);
    if (!target) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    target.setHours(0, 0, 0, 0);
    return Math.round((target - today) / 86400000);
}

export function countdownLabel(value) {
    const diff = daysUntil(value);
    if (diff === null) return { label: "Chưa xác định", tone: "" };
    if (diff < 0) return { label: `Qua ${Math.abs(diff)} ngày`, tone: "" };
    if (diff === 0) return { label: "Hôm nay", tone: "danger" };
    if (diff === 1) return { label: "Ngày mai", tone: "danger" };
    if (diff <= 7) return { label: `Còn ${diff} ngày`, tone: "warn" };
    if (diff <= 30) return { label: `Còn ${diff} ngày`, tone: "info" };
    return { label: `Còn ${diff} ngày`, tone: "" };
}

export const hhmm = (value) => {
    if (!value) return "--:--";
    const digits = String(value).replace(/\D/g, "");
    if (digits.length >= 4) return `${digits.slice(0, -2).padStart(2, "0")}:${digits.slice(-2)}`;
    return String(value);
};

/* ------------------------------ Màu môn học ------------------------------ */

const PALETTE = [
    ["var(--sub-1)", "var(--sub-1-soft)"],
    ["var(--sub-2)", "var(--sub-2-soft)"],
    ["var(--sub-3)", "var(--sub-3-soft)"],
    ["var(--sub-4)", "var(--sub-4-soft)"],
    ["var(--sub-5)", "var(--sub-5-soft)"],
];

/** Cùng một mã môn ra cùng màu ở mọi màn — khớp bảng màu app Android. */
export function subjectStyle(code) {
    let hash = 0;
    const key = String(code || "");
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    const [line, soft] = PALETTE[hash % PALETTE.length];
    return safe(`--sc:${line};--sc-soft:${soft}`);
}

export const initials = (name, fallback = "SV") => {
    const words = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return fallback;
    return (words[words.length - 2]?.[0] ?? words[0][0]) + (words[words.length - 1]?.[0] ?? "");
};

export const normalizeVi = (value) =>
    String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d");

export const number = (value, fallback = 0) => {
    const n = typeof value === "number" ? value : parseFloat(String(value ?? "").replace(",", "."));
    return Number.isFinite(n) ? n : fallback;
};

export const gpaTone = (value) => {
    const n = number(value, NaN);
    if (!Number.isFinite(n) || n <= 0) return "muted";
    if (n >= 8) return "ok";
    if (n >= 6.5) return "";
    if (n >= 5) return "warn";
    return "danger";
};

export const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
