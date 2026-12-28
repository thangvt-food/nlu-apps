/* ==========================================================================
   games-core.js — logic thuần cho màn Trò chơi: tách danh sách, ngẫu nhiên đều,
   chia nhóm/việc và lưu trạng thái vào thư mục dữ liệu app.
   Không chạm DOM, nên chạy được cả khi mở ui/index.html ngoài Tauri.
   ========================================================================== */
import { hasBridge, hubGet, hubSet } from "./api.js";
import { normalizeVi } from "./util.js";

const KEY = "games-v1";
const BROWSER_KEY = "nluhub:games-v1";
export const MAX_ITEMS = 200;
export const MAX_LISTS = 6;

export const DEFAULT_SETTINGS = {
    excludePicked: true,
    groupMode: "count",
    groups: 4,
    perGroup: 3,
    taskMode: "even",
    diceSides: 6,
    diceCount: 1,
    sound: true,
};

/** Thống kê nhỏ cho huy hiệu + chuỗi ngày; không ảnh hưởng kết quả chia. */
const DEFAULT_STATS = { plays: 0, spins: 0, day: "", streak: 0, best: 0 };

/** Tài liệu lưu trên đĩa. Kết quả đang hiển thị cố ý không nằm ở đây. */
export const hub = {
    loaded: false,
    version: 1,
    active: "Danh sách của tôi",
    lists: [{ name: "Danh sách của tôi", roster: "", tasks: "" }],
    settings: { ...DEFAULT_SETTINGS },
    stats: { ...DEFAULT_STATS },
};

const dayKey = (back = 0) => {
    const d = new Date(Date.now() - back * 86400000);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/**
 * Ghi nhận một lượt có kết quả. Chuỗi tính theo ngày dương lịch: hôm qua có chơi
 * thì nối tiếp, nghỉ hôm qua thì bắt đầu lại từ 1.
 */
export function bumpPlay(kind) {
    const stats = hub.stats;
    stats.plays += 1;
    if (kind === "spin") stats.spins += 1;
    const today = dayKey();
    if (stats.day !== today) {
        stats.streak = stats.day === dayKey(1) ? (stats.streak || 0) + 1 : 1;
        stats.day = today;
        stats.best = Math.max(stats.best || 0, stats.streak);
    }
    saveHub();
    return stats;
}

export const currentList = () =>
    hub.lists.find((item) => item.name === hub.active) || hub.lists[0];

/* --------------------------------- Ngẫu nhiên --------------------------------- */

const clampInt = (value, min, max) => {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
};

/** Số nguyên đều trong [0, max) — rejection sampling để không thiên lệch modulo. */
export function randInt(max) {
    if (!(max > 0)) return 0;
    const random = globalThis.crypto?.getRandomValues;
    if (!random) return Math.floor(Math.random() * max);
    const limit = Math.floor(0x100000000 / max) * max;
    const buffer = new Uint32Array(1);
    for (let guard = 0; guard < 64; guard += 1) {
        globalThis.crypto.getRandomValues(buffer);
        if (buffer[0] < limit) return buffer[0] % max;
    }
    return Math.floor(Math.random() * max);
}

/** Fisher–Yates, trả mảng mới. */
export function shuffle(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = randInt(i + 1);
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

export const coinToss = () => (randInt(2) === 0 ? "Sấp" : "Ngửa");

export function rollDice(count, sides) {
    const n = clampInt(count, 1, 20);
    const faces = clampInt(sides, 2, 120);
    return Array.from({ length: n }, () => randInt(faces) + 1);
}

/* ------------------------------- Tách danh sách ------------------------------- */

const STRIP_PREFIX = /^\s*(?:[-*•]|\d{1,3}[.)\]]|\d{1,3}\s)\s*/;
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\uFEFF\u00A0]/g;
const QUOTES = /^[“”"']+|[“”"']+$/g;
/** Dòng chỉ toàn số (MSSV, năm học) hoặc mã lớp/danh hiệu viết liền có chữ + số. */
const ID_LIKE = /^[\d.\-\s/]{5,}$/;
const CODE_LIKE = /^(?=[A-Za-z0-9-]+$)(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9-]{3,14}$/;
/** Tên in hoa hết (dán từ PDF/bảng điểm) — chữ thường và số không lọt vào đây. */
const ALL_CAPS = /^[\p{Lu}\p{M}][\p{Lu}\p{M}'’.\-() ]{1,}$/u;

/**
 * Dán kiểu gì cũng ra tên: mỗi dòng một người, hoặc ngăn nhau bằng dấu phẩy/chấm phẩy/tab,
 * có số thứ tự đầu dòng cũng được. Dòng nhiều cột kiểu "23000123 - Nguyễn Văn An - CNTT"
 * giữ đoạn dài nhất; dòng chỉ toàn số hay mã lớp thì bỏ hẳn.
 * `loose = false` chỉ tách theo dòng — dùng cho đầu việc vì mô tả hay có dấu phẩy.
 * `issues` + `upper`/`rescued`/`long` phục vụ bảng phân tích; các con đếm cũ giữ nguyên nghĩa.
 */
export function parseList(text, loose = true) {
    const raw = String(text ?? "").replace(/\r/g, "").replace(INVISIBLE, " ");
    const lines = raw
        .split(loose ? /[\n;,]+/ : /\n+/)
        .map((line) => line.split(/\t+/))
        .flat();
    const items = [];
    const seen = new Set();
    const issues = [];
    const note = (kind, value) => {
        if (issues.length < 40) issues.push({ kind, value });
    };
    let dropped = 0;
    let skipped = 0;
    let upper = 0;
    let rescued = 0;
    let long = 0;
    let capped = false;

    for (const line of lines) {
        let name = line.trim().replace(QUOTES, "").trim();
        name = name.replace(STRIP_PREFIX, "").trim();
        if (!name) continue;
        // "23000123 - NGUYEN VAN AN - CNTT" → giữ đoạn dài nhất, bỏ mã số.
        const columns = name.split(/\s*[-–]\s*/);
        if (columns.length > 2) {
            const best = columns.reduce((a, b) => (b.length > a.length ? b : a), "");
            if (best.trim() && best.trim() !== name) {
                rescued += 1;
                note("rescued", name);
            }
            if (best.trim()) name = best.trim();
        }
        if (ID_LIKE.test(name) || (loose && CODE_LIKE.test(name))) {
            skipped += 1;
            note("code", name);
            continue;
        }
        const fingerprint = normalizeVi(name);
        if (seen.has(fingerprint)) {
            dropped += 1;
            note("dup", name);
            continue;
        }
        if (items.length >= MAX_ITEMS) {
            capped = true;
            note("cap", name);
            break;
        }
        if (loose && ALL_CAPS.test(name)) {
            upper += 1;
            note("upper", name);
        }
        // Tên thật của người Việt hiếm khi dài quá 48 ký tự — dòng dài thường là cả đoạn dán nhầm.
        if (loose && name.length > 48) {
            long += 1;
            note("long", name);
        }
        seen.add(fingerprint);
        items.push(name);
    }
    return { items, dropped, skipped, capped, upper, rescued, long, issues };
}

/** Viết hoa lại tên in hoa cho cả danh sách, giữ nguyên dòng không phải tên. */
export function prettyRoster(text) {
    const word = (chunk) => chunk.charAt(0).toUpperCase() + chunk.slice(1).toLowerCase();
    return String(text ?? "")
        .split("\n")
        .map((line) => (ALL_CAPS.test(line.trim()) ? line.trim().split(/\s+/).map(word).join(" ") : line))
        .join("\n");
}

/** Sắp xếp theo bảng chữ cái Việt Nam, giữ nguyên ngắt dòng. */
export function sortRoster(text) {
    return String(text ?? "")
        .split("\n")
        .filter((line) => line.trim())
        .sort((a, b) => a.trim().localeCompare(b.trim(), "vi", { sensitivity: "base" }))
        .join("\n");
}

/* -------------------------------- Chia nhóm/việc -------------------------------- */

/** Chia thành `count` nhóm đều nhau (tự kẹp theo số người). */
export function splitGroups(members, count) {
    const n = members.length;
    if (!n) return [];
    const k = Math.min(Math.max(1, clampInt(count, 1, MAX_ITEMS)), n);
    const deck = shuffle(members);
    const groups = Array.from({ length: k }, () => []);
    deck.forEach((member, index) => groups[index % k].push(member));
    return groups;
}

/** Mỗi nhóm `size` người — nhóm cuối nhận phần dư. */
export function splitBySize(members, size) {
    const n = members.length;
    if (!n) return [];
    const per = clampInt(size, 1, n);
    const deck = shuffle(members);
    const groups = [];
    for (let i = 0; i < deck.length; i += per) groups.push(deck.slice(i, i + per));
    return groups;
}

/**
 * Phát đầu việc round-robin cho danh sách người đã shuffle → lệch nhau tối đa 1 việc.
 * Trả [{ name, tasks: [] }] theo thứ tự đã bốc.
 */
export function assignTasks(tasks, members) {
    if (!tasks.length || !members.length) return [];
    const order = shuffle(members);
    const deck = shuffle(tasks);
    const bags = new Map(order.map((member) => [member, []]));
    deck.forEach((task, index) => bags.get(order[index % order.length]).push(task));
    return order.map((name) => ({ name, tasks: bags.get(name) }));
}

/* ----------------------------------- Lưu trữ ----------------------------------- */

let saveTimer = 0;
let warnedFailure = false;

function applyState(loaded) {
    if (loaded && typeof loaded === "object") {
        if (Array.isArray(loaded.lists)) {
            hub.lists = loaded.lists
                .filter((item) => item && typeof item.roster === "string")
                .slice(0, MAX_LISTS)
                .map((item) => ({
                    name: String(item.name || "Danh sách").slice(0, 40),
                    roster: item.roster,
                    tasks: String(item.tasks || ""),
                }));
        }
        if (typeof loaded.active === "string" && loaded.active.trim()) hub.active = loaded.active.slice(0, 40);
        if (loaded.settings && typeof loaded.settings === "object") {
            hub.settings = { ...DEFAULT_SETTINGS, ...loaded.settings };
        }
        if (loaded.stats && typeof loaded.stats === "object") {
            const raw = loaded.stats;
            const num = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0);
            hub.stats = {
                plays: num(raw.plays),
                spins: num(raw.spins),
                streak: num(raw.streak),
                best: num(raw.best),
                day: typeof raw.day === "string" ? raw.day : "",
            };
        }
    }
    if (!hub.lists.length) hub.lists = [{ name: hub.active, roster: "", tasks: "" }];
    if (!hub.lists.some((item) => item.name === hub.active)) hub.active = hub.lists[0].name;
    hub.loaded = true;
    return hub;
}

/** Đọc từ nhân Rust; mở ngoài Tauri thì thế chỗ bằng localStorage của trình duyệt. */
export async function loadHub() {
    if (hub.loaded) return hub;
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
    const payload = {
        version: hub.version,
        active: hub.active,
        lists: hub.lists.slice(0, MAX_LISTS),
        settings: hub.settings,
        stats: hub.stats,
    };
    if (!hasBridge) {
        try {
            localStorage.setItem(BROWSER_KEY, JSON.stringify(payload));
        } catch {
            /* hết chỗ lưu thì bỏ qua — người dùng vẫn dùng được trong phiên này */
        }
        return;
    }
    hubSet(KEY, payload).catch(() => {
        if (warnedFailure) return;
        warnedFailure = true;
        import("./ui.js").then(({ toast }) => toast("Không lưu được danh sách vào máy.", "danger", 4200));
    });
}

/** Gộp nhiều lần gõ liên tiếp thành một lần ghi đĩa. */
export function saveHub() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = 0;
        writeNow();
    }, 400);
}

export function flushHub() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    writeNow();
}

/* ------------------------------- Danh sách đã lưu ------------------------------- */

const uniqueName = (base) => {
    let name = base;
    let index = 2;
    while (hub.lists.some((item) => item.name === name)) name = `${base} ${index++}`;
    return name;
};

export function renameActive(name) {
    const clean = String(name || "").trim().slice(0, 40);
    const entry = currentList();
    if (!clean) return false;
    if (hub.lists.some((item) => item.name === clean && item !== entry)) return false;
    entry.name = clean;
    hub.active = clean;
    saveHub();
    return true;
}

export function addList(name) {
    if (hub.lists.length >= MAX_LISTS) return false;
    const base = String(name || "").trim().slice(0, 32) || `Danh sách ${hub.lists.length + 1}`;
    const clean = uniqueName(base);
    hub.lists.push({ name: clean, roster: "", tasks: "" });
    hub.active = clean;
    saveHub();
    return true;
}

export function useList(name) {
    if (!hub.lists.some((item) => item.name === name)) return false;
    flushHub();
    hub.active = name;
    saveHub();
    return true;
}

export function removeActive() {
    if (hub.lists.length <= 1) {
        hub.lists = [{ name: "Danh sách của tôi", roster: "", tasks: "" }];
    } else {
        hub.lists = hub.lists.filter((item) => item.name !== hub.active);
    }
    hub.active = hub.lists[0].name;
    saveHub();
    return true;
}
