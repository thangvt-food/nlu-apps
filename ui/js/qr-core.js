/* ==========================================================================
   qr-core.js — logic thuần cho thẻ Mã QR: bảng dung lượng, phân loại payload,
   RNG theo seed và kho lưu qr-v1.
   Không chạm DOM nên sửa/kiểm tra độc lập với view-qr.js được.
   ========================================================================== */
import { hasBridge, hubGet, hubSet } from "./api.js";

const KEY = "qr-v1";
const BROWSER_KEY = "nluhub:qr-v1";

/** v9 = 53 ô: vượt mức này thì QR nghệ thuật vỡ nát, chặn ở app còn hơn để scanner tự chịu. */
export const MAX_MODULES = 53;

/** Dung lượng chế độ Byte của bản v9 theo từng mức ECC — chữ ký hiệu, không phải giới hạn cứng. */
export const V9_BYTES = { L: 295, M: 233, Q: 166, H: 127 };
export const ECC_LEVELS = ["L", "M", "Q", "H"];
export const MAX_HISTORY = 40;
export const MAX_SAVED = 12;
export const HISTORY_TEXT = 400;

const DEFAULT_ART = {
    payload: "",
    ecc: "M",
    shape: "rounded",
    eye: "square",
    palette: "ink",
    gradient: false,
    quiet: 4,
    logo: 0,
    logoSize: "md",
    jitter: 12,
    size: 512,
    seed: "",
};

const DEFAULT_OPTS = { multi: true, maxSide: 1200, autoOpen: false };

/** Tài liệu trên đĩa. Không bao giờ chứa ảnh — chỉ tham số + seed để vẽ lại được. */
export const qr = {
    loaded: false,
    version: 1,
    history: [],
    art: { ...DEFAULT_ART },
    saved: [],
    opts: { ...DEFAULT_OPTS },
};

/* ----------------------------------- RNG ----------------------------------- */

/** mulberry32: nhỏ, đủ tốt, cho ra chuỗi cố định khi seed cố định. */
export function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** FNV-1a trên UTF-16 code unit — đủ cho việc băm tên bảng màu/seed. */
export function hash32(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

/** Seed hiển thị cho người dùng: 7 ký tự base36, đọc lại được bằng mắt. */
export function newSeed() {
    const bytes = new Uint32Array(2);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else bytes[0] = Math.floor(Math.random() * 0xffffffff);
    return ((bytes[0] >>> 0).toString(36) + (bytes[1] >>> 0).toString(36)).padEnd(7, "x").slice(0, 7);
}

export const seedToInt = (seed) => hash32(String(seed || "nlu"));

/* ------------------------------- Phân loại payload ------------------------------- */

const PRINTABLE = /^[\x20-\x7e\s¡-￿]+$/;

/**
 * Một payload QR là chuỗi thô — quyết định này chọn bộ nút hành động, không mở gì hộ người dùng.
 * Trả them `meta` để màn hình khỏi phải parse lại.
 */
export function classify(payload) {
    const text = String(payload ?? "");
    const head = text.slice(0, 400);
    const lower = head.toLowerCase().replace(/^\s+/, "");
    if (!text.trim()) return { kind: "empty", label: "Trống", meta: {} };
    if (/^[\x00-\x08\x0e-\x1f\x7f]/.test(head)) return { kind: "control", label: "Điều khiển", meta: {} };
    if (lower.startsWith("http://") || lower.startsWith("https://")) {
        let url = null;
        try {
            url = new URL(text.trim());
        } catch {
            url = null;
        }
        const host = url?.hostname || "";
        return {
            kind: "url",
            label: "Liên kết",
            meta: { url, host, path: url?.pathname || "", school: /\.hcmuaf\.edu\.vn$/i.test(host) },
        };
    }
    if (lower.startsWith("wifi:")) return { kind: "wifi", label: "Mạng Wi-Fi", meta: parseWifi(head) };
    if (lower.startsWith("begin:vcard")) return { kind: "vcard", label: "Danh thiếp", meta: parseVcard(head) };
    if (lower.startsWith("mecard:")) return { kind: "mecard", label: "Danh thiếp", meta: parseMecard(head) };
    if (lower.startsWith("mailto:")) return { kind: "mailto", label: "Thư", meta: { to: head.slice(7).split("?")[0] } };
    if (lower.startsWith("smsto:") || lower.startsWith("sms:")) return { kind: "sms", label: "Tin nhắn", meta: {} };
    if (lower.startsWith("tel:")) return { kind: "tel", label: "Số điện thoại", meta: { number: head.slice(4) } };
    if (lower.startsWith("geo:")) return { kind: "geo", label: "Vị trí", meta: {} };
    if (lower.startsWith("bitpay:") || lower.startsWith("upi:")) return { kind: "payment", label: "Thanh toán", meta: {} };
    if (head.trimStart().startsWith("{") && head.includes("\"np/\"")) {
        return { kind: "vietqr", label: "Chuyển khoản VietQR", meta: parseVietqr(head) };
    }
    if (!PRINTABLE.test(head)) return { kind: "binary", label: "Dữ liệu nhị phân", meta: {} };
    return { kind: "text", label: "Văn bản", meta: {} };
}

/** WIFI:T:WPA;S:tên;P:mật khẩu;H:true;; */
function parseWifi(head) {
    const body = head.slice(5);
    const out = { ssid: "", password: "", type: "", hidden: false };
    for (const part of body.split(";")) {
        const key = part.slice(0, 1);
        const value = unescapeQr(part.slice(1));
        if (key === "S") out.ssid = value;
        else if (key === "P") out.password = value;
        else if (key === "T") out.type = value;
        else if (key === "H") out.hidden = value.toLowerCase() === "true";
    }
    return out;
}

function unescapeQr(value) {
    return String(value || "").replace(/\\([\\;:,"/])/g, "$1");
}

/** VCARD chỉ lấy vài trường đủ hiển thị; không dựng lại cả đối tượng. */
function parseVcard(head) {
    const out = { fn: "", tel: [], org: "", email: [] };
    for (const line of head.split(/\r?\n/)) {
        const [field, ...rest] = line.split(":");
        const value = rest.join(":").trim();
        const name = field.split(";")[0].toUpperCase();
        if (name === "FN") out.fn = value;
        else if (name === "TEL") out.tel.push(value);
        else if (name === "ORG") out.org = value;
        else if (name === "EMAIL") out.email.push(value);
    }
    return out;
}

function parseMecard(head) {
    const out = { fn: "", tel: [] };
    for (const part of head.slice(7).split(";")) {
        if (part.startsWith("N:")) out.fn = part.slice(2).split(",")[0];
        if (part.startsWith("TEL:")) out.tel.push(part.slice(4));
    }
    return out;
}

function parseVietqr(head) {
    try {
        const obj = JSON.parse(head);
        const np = String(obj?.np || "");
        return { account: np.split("/")[3] || "", bank: np.split("/")[1] || "", amount: obj?.amt || "", addInfo: obj?.addInfo || "" };
    } catch {
        return {};
    }
}

export const hexDump = (text, limit = 512) =>
    Array.from(new TextEncoder().encode(String(text).slice(0, limit)))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ");

/* ----------------------------------- Lưu trữ ----------------------------------- */

let saveTimer = 0;
let warnedFailure = false;

const clip = (value, max) => String(value ?? "").slice(0, max);
const num = (value, min, max, fallback) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
};

function clampArt(a) {
    return {
        payload: clip(a.payload, HISTORY_TEXT),
        ecc: ECC_LEVELS.includes(a.ecc) ? a.ecc : DEFAULT_ART.ecc,
        shape: clip(a.shape || DEFAULT_ART.shape, 12),
        eye: clip(a.eye || DEFAULT_ART.eye, 12),
        palette: clip(a.palette || DEFAULT_ART.palette, 16),
        gradient: Boolean(a.gradient),
        quiet: num(a.quiet, 2, 8, DEFAULT_ART.quiet),
        logo: num(a.logo, 0, 9, 0),
        logoSize: ["sm", "md", "lg"].includes(a.logoSize) ? a.logoSize : DEFAULT_ART.logoSize,
        jitter: num(a.jitter, 0, 30, DEFAULT_ART.jitter),
        size: [256, 512, 1024].includes(Number(a.size)) ? Number(a.size) : DEFAULT_ART.size,
        seed: clip(a.seed, 12) || newSeed(),
    };
}

function applyState(loaded) {
    if (loaded && typeof loaded === "object") {
        if (Array.isArray(loaded.history)) {
            qr.history = loaded.history
                .filter((item) => item && typeof item.text === "string" && item.text.trim())
                .slice(0, MAX_HISTORY)
                .map((item) => ({
                    t: num(item.t, 0, Number.MAX_SAFE_INTEGER, Date.now()),
                    kind: clip(item.kind || "text", 12),
                    text: clip(item.text, HISTORY_TEXT),
                    title: clip(item.title || "", 80),
                }));
        }
        if (loaded.art && typeof loaded.art === "object") qr.art = clampArt(loaded.art);
        if (Array.isArray(loaded.saved)) {
            // Mỗi bản lưu giữ trọn bộ tham số + seed: mở lại sau vẫn ra đúng tác phẩm cũ.
            qr.saved = loaded.saved
                .filter((item) => item && typeof item.id === "string")
                .slice(0, MAX_SAVED)
                .map((item) => ({
                    id: clip(item.id, 12),
                    name: clip(item.name, 40),
                    at: num(item.at, 0, Number.MAX_SAFE_INTEGER, 0),
                    art: clampArt(item.art || {}),
                }));
        }
        if (loaded.opts && typeof loaded.opts === "object") {
            qr.opts = {
                multi: loaded.opts.multi !== false,
                maxSide: num(loaded.opts.maxSide, 600, 2400, DEFAULT_OPTS.maxSide),
                autoOpen: Boolean(loaded.opts.autoOpen),
            };
        }
    }
    if (!qr.art.seed) qr.art.seed = newSeed();
    qr.loaded = true;
    return qr;
}

export async function loadQr() {
    if (qr.loaded) return qr;
    if (!hasBridge) {
        try {
            return applyState(JSON.parse(localStorage.getItem(BROWSER_KEY) || "null"));
        } catch {
            return applyState(null);
        }
    }
    try {
        return applyState(await hubGet(KEY));
    } catch {
        return applyState(null);
    }
}

function writeNow() {
    const payload = { version: qr.version, history: qr.history, art: qr.art, saved: qr.saved, opts: qr.opts };
    if (!hasBridge) {
        try {
            localStorage.setItem(BROWSER_KEY, JSON.stringify(payload));
        } catch {
            /* hết chỗ thì bỏ — người dùng vẫn quét được trong phiên này */
        }
        return;
    }
    hubSet(KEY, payload).catch(() => {
        if (warnedFailure) return;
        warnedFailure = true;
        import("./ui.js").then(({ toast }) => toast("Không lưu được lịch sử QR vào máy.", "danger", 4200));
    });
}

/** Gộp thao tác gõ/liên tiếp thành một lần ghi đĩa. */
export function saveQr() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = 0;
        writeNow();
    }, 400);
}

export function flushQr() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    writeNow();
}

/** Đẩy lịch sử khi người dùng rời màn hình hoặc ẩn cửa sổ (game dùng cùng khuôn). */
export function armQrFlush() {
    if (armQrFlush.done) return;
    armQrFlush.done = true;
    window.addEventListener("pagehide", flushQr);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flushQr();
    });
}

/** Thêm một kết quả vào lịch sử, khử trùng lặp liên tiếp. */
export function pushHistory(result) {
    const info = classify(result?.data);
    const text = clip(String(result?.data ?? ""), HISTORY_TEXT);
    if (!text.trim()) return null;
    if (qr.history[0]?.text === text) return qr.history[0];
    const entry = { t: Date.now(), kind: info.kind, text, title: clip(info.meta?.host || info.meta?.fn || info.meta?.ssid || "", 80) };
    qr.history.unshift(entry);
    qr.history = qr.history.slice(0, MAX_HISTORY);
    saveQr();
    return entry;
}

/** Lưu một tác phẩm: chỉ tham số + seed, không có ảnh — cap 256 KB là lý do. */
export function pushSaved(name) {
    const entry = {
        id: `s${Date.now().toString(36)}`,
        name: clip(name || `QR ${new Date().toLocaleDateString("vi-VN")}`, 40),
        at: Date.now(),
        art: clampArt(qr.art),
    };
    qr.saved.unshift(entry);
    qr.saved = qr.saved.slice(0, MAX_SAVED);
    flushQr();
    return entry;
}

export function removeSaved(id) {
    qr.saved = qr.saved.filter((item) => item.id !== id);
    flushQr();
}
