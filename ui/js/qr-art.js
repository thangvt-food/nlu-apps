/* ==========================================================================
   qr-art.js — vẽ QR nghệ thuật từ ma trận thô + tham số. Chỉ vẽ, không tự quét:
   giải mã là việc của view-qr.js để tệp này không phụ thuộc lib vendor.

   Ba bất biến:
   1. Cùng (ma trận, tham số, seed) → ra từng điểm ảnh giống hệt nhau. Không Math.random,
      không Date.now: người dùng lưu seed thì phải dựng lại được đúng tác phẩm.
   2. Finder / timing / alignment không được biến dạng — scanner đọc clock ở đó trước khi
      đọc dữ liệu. Jitter chỉ chạm vào ô dữ liệu, và giữ nguyên tỉ lệ 1:1:3:1:1 của ô định vị.
   3. Màu bao giờ cũng bị cổng tương phản ép trước khi vẽ. Mắt người thấy được mà module đen
      chỉ "hơi xám" là lý do số 1 khiến QR art thất bại.
   ========================================================================== */
import { hash32, rng } from "./qr-core.js";

export const SHAPES = [
    { key: "square", label: "Vuông" },
    { key: "rounded", label: "Bo góc" },
    { key: "dot", label: "Tròn" },
    { key: "diamond", label: "Thoi" },
    { key: "ring", label: "Vành" },
];

export const EYES = [
    { key: "square", label: "Vuông" },
    { key: "round", label: "Bo" },
    { key: "leaf", label: "Lá" },
    { key: "dot", label: "Tròn" },
];

export const SIZES = [256, 512, 1024];

/** Cặp mực/nền. `accent` là điểm dừng thứ hai của gradient — phải cùng phe sáng/tối với bg. */
export const PALETTES = [
    { key: "ink", label: "Mực", ink: "#14171c", bg: "#f6f7fb", accent: "#e6ebf7" },
    { key: "night", label: "Đêm", ink: "#0b1020", bg: "#dbe4ff", accent: "#b9c8f5" },
    { key: "leaf", label: "Lá", ink: "#123d24", bg: "#e7f6e4", accent: "#c9ebcd" },
    { key: "sea", label: "Biển", ink: "#04323f", bg: "#dff4f7", accent: "#b3e0ea" },
    { key: "plum", label: "Mận", ink: "#3a1042", bg: "#fbe6f3", accent: "#f0cfe6" },
    { key: "sand", label: "Cát", ink: "#4a3312", bg: "#fbf1dd", accent: "#f0dcb4" },
    { key: "clay", label: "Đất", ink: "#4c1d16", bg: "#fdeae2", accent: "#f4d0c1" },
    { key: "mono", label: "Đơn sắc", ink: "#000000", bg: "#ffffff", accent: "#ececec" },
];

/** Số ô cạnh mà logo che mất, theo cỡ người dùng chọn. */
export const LOGO_SPAN = { sm: 5, md: 7, lg: 9 };

/** % diện tích mã được phép che ở từng mức ECC — vượt là scanner thật ăn đòn. */
export const LOGO_BUDGET = { L: 8, M: 12, Q: 16, H: 22 };

/** Hiệu số độ sáng tương đối (thang WCAG) tối thiểu giữa mực và nền. */
export const CONTRAST_MIN = 0.30;

const ECC_ORDER = ["L", "M", "Q", "H"];

/** Tâm alignment pattern cho version 1..9 — ISO/IEC 18004 phụ lục E. */
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 42]];

/* --------------------------------- Màu & tương phản --------------------------------- */

function toRgb(hex) {
    const value = String(hex || "").replace("#", "");
    const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
    const num = parseInt(full.slice(0, 6), 16);
    if (!Number.isFinite(num)) return [0, 0, 0];
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

const channel = (v) => Math.round(Math.min(255, Math.max(0, v)));
const toHex = (rgb) => `#${rgb.map((c) => channel(c).toString(16).padStart(2, "0")).join("")}`;

function relLum(rgb) {
    const [r, g, b] = rgb.map((c) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const contrastDelta = (ink, bg) => Math.abs(relLum(toRgb(ink)) - relLum(toRgb(bg)));

/** Ép cặp màu đạt ngưỡng: đẩy mực về phía tối, nền về phía sáng (hoặc ngược lại). */
function gateContrast(ink, bg, accent) {
    let a = toRgb(ink);
    let b = toRgb(bg);
    let c = toRgb(accent || bg);
    let moved = false;
    for (let i = 0; i < 240 && Math.abs(relLum(a) - relLum(b)) < CONTRAST_MIN; i += 1) {
        moved = true;
        if (relLum(b) >= relLum(a)) {
            a = a.map((v) => v * 0.88);
            b = b.map((v) => v + (255 - v) * 0.12);
            c = c.map((v) => v + (255 - v) * 0.12);
        } else {
            a = a.map((v) => v + (255 - v) * 0.12);
            b = b.map((v) => v * 0.88);
            c = c.map((v) => v * 0.88);
        }
    }
    return { ink: toHex(a), bg: toHex(b), accent: toHex(c), moved };
}

/* --------------------------------- Đường bao --------------------------------- */

function roundRect(g, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    g.moveTo(x + radius, y);
    g.lineTo(x + w - radius, y);
    g.quadraticCurveTo(x + w, y, x + w, y + radius);
    g.lineTo(x + w, y + h - radius);
    g.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    g.lineTo(x + radius, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - radius);
    g.lineTo(x, y + radius);
    g.quadraticCurveTo(x, y, x + radius, y);
    g.closePath();
}

/** Ô định vị kiểu "lá": bo hai góc đối (trên-trái, dưới-phải), hai góc còn lại vuông. */
function petal(g, x, y, w, r) {
    const radius = Math.min(r, w / 2);
    g.moveTo(x + radius, y);
    g.lineTo(x + w, y);
    g.lineTo(x + w, y + w - radius);
    g.quadraticCurveTo(x + w, y + w, x + w - radius, y + w);
    g.lineTo(x, y + w);
    g.lineTo(x, y + radius);
    g.quadraticCurveTo(x, y, x + radius, y);
    g.closePath();
}

/** Một ô dữ liệu. `pad` (0..0.34) là tỉ lệ chừa lề — chỗ duy nhất jitter tác động. */
function modulePath(g, shape, x, y, s, pad) {
    const inset = s * pad;
    const bx = x + inset;
    const by = y + inset;
    const bw = s - inset * 2;
    if (shape === "dot") {
        g.moveTo(bx + bw, by + bw / 2);
        g.arc(bx + bw / 2, by + bw / 2, bw / 2, 0, Math.PI * 2);
    } else if (shape === "diamond") {
        g.moveTo(bx + bw / 2, by);
        g.lineTo(bx + bw, by + bw / 2);
        g.lineTo(bx + bw / 2, by + bw);
        g.lineTo(bx, by + bw / 2);
        g.closePath();
    } else if (shape === "ring") {
        const cx = bx + bw / 2;
        const cy = by + bw / 2;
        g.moveTo(bx + bw, cy);
        g.arc(cx, cy, bw / 2, 0, Math.PI * 2);
        g.moveTo(cx + bw * 0.22, cy);
        g.arc(cx, cy, bw * 0.22, 0, Math.PI * 2, true);
    } else if (shape === "rounded") {
        roundRect(g, bx, by, bw, bw, bw * 0.34);
    } else {
        g.rect(bx, by, bw, bw);
    }
}

/**
 * Ô định vị: vòng ngoài dày đúng 1 ô + khối đặc 3×3. Bốn kiểu chỉ khác nhau ở hình bao;
 * dọc theo hàng/cột giữa thì tỉ lệ 1:1:3:1:1 luôn được giữ — đó là thứ jsQR dò finder.
 */
function eyePaths(style, x, y, s) {
    const ring = new Path2D();
    const core = new Path2D();
    const c = x + 3.5 * s;
    if (style === "dot") {
        ring.moveTo(x + 7 * s, y + 3.5 * s);
        ring.arc(c, y + 3.5 * s, 3.5 * s, 0, Math.PI * 2);
        ring.moveTo(x + 6 * s, y + 3.5 * s);
        ring.arc(c, y + 3.5 * s, 2.5 * s, 0, Math.PI * 2, true);
        core.moveTo(x + 5 * s, y + 3.5 * s);
        core.arc(c, y + 3.5 * s, 1.5 * s, 0, Math.PI * 2);
    } else if (style === "round") {
        roundRect(ring, x, y, 7 * s, 7 * s, 2.2 * s);
        roundRect(ring, x + s, y + s, 5 * s, 5 * s, 1.6 * s);
        roundRect(core, x + 2 * s, y + 2 * s, 3 * s, 3 * s, 1 * s);
    } else if (style === "leaf") {
        petal(ring, x, y, 7 * s, 3.5 * s);
        petal(ring, x + s, y + s, 5 * s, 2.5 * s);
        petal(core, x + 2 * s, y + 2 * s, 3 * s, 1.5 * s);
    } else {
        ring.rect(x, y, 7 * s, 7 * s);
        ring.rect(x + s, y + s, 5 * s, 5 * s);
        core.rect(x + 2 * s, y + 2 * s, 3 * s, 3 * s);
    }
    return { ring, core };
}

/* --------------------------------- Hình học ô --------------------------------- */

/** 0 = ô dữ liệu (được cách điệu), 1 = vùng finder, 2 = timing, 3 = alignment. */
function roleMask(n) {
    const mask = new Uint8Array(n * n);
    const set = (r, c, role) => {
        if (r >= 0 && r < n && c >= 0 && c < n) mask[r * n + c] = role;
    };
    for (let r = 0; r < 8; r += 1) {
        for (let c = 0; c < 8; c += 1) {
            set(r, c, 1);
            set(r, n - 1 - c, 1);
            set(n - 1 - r, c, 1);
        }
    }
    for (let i = 0; i < n; i += 1) {
        set(6, i, 2);
        set(i, 6, 2);
    }
    const version = Math.min(9, Math.max(1, Math.round((n - 17) / 4)));
    const coords = ALIGN[version - 1] || [];
    for (const r of coords) {
        for (const c of coords) {
            if ((r < 9 && c < 9) || (r < 9 && c > n - 9) || (r > n - 9 && c < 9)) continue;
            for (let dr = -2; dr <= 2; dr += 1) {
                for (let dc = -2; dc <= 2; dc += 1) set(r + dr, c + dc, 3);
            }
        }
    }
    return mask;
}

/* --------------------------------- ECC & logo --------------------------------- */

/** Nâng ECC lên mức thấp nhất còn đủ chỗ cho logo; trả cờ để UI toast. */
export function resolveEcc(want, coveragePct) {
    const from = Math.max(0, ECC_ORDER.indexOf(want));
    for (let i = from; i < ECC_ORDER.length; i += 1) {
        if (LOGO_BUDGET[ECC_ORDER[i]] >= coveragePct) {
            return { ecc: ECC_ORDER[i], bumped: ECC_ORDER[i] !== ECC_ORDER[from] };
        }
    }
    return { ecc: "H", bumped: from < ECC_ORDER.length - 1 };
}

/** Cạnh logo theo ô, trừ khoảng an toàn 8 ô mỗi phía để đừng cắt ngang đường timing. */
export function logoSpan(n, size) {
    const want = LOGO_SPAN[size] || LOGO_SPAN.md;
    const fits = n - 16;
    const span = Math.min(want, fits % 2 ? fits : fits - 1);
    return span >= 3 ? span : 0;
}

/* ---------------------------------- Vẽ chính ---------------------------------- */

/**
 * Vẽ ma trận `grid` lên canvas. `logoImg` có thể null (chưa tải xong ảnh nhân vật).
 * Trả bản chẩn đoán để view-qr in lên chip — app release không có devtools.
 */
export function paintArt(canvas, grid, opts, logoImg) {
    const n = grid.length;
    const quiet = Math.min(8, Math.max(2, opts.quiet | 0));
    const size = SIZES.includes(opts.size) ? opts.size : 512;
    const source = PALETTES.find((p) => p.key === opts.palette) || PALETTES[0];
    const palette = gateContrast(source.ink, source.bg, source.accent);
    const rand = rng(hash32(String(opts.seed || "nlu")));
    const angle = rand() * Math.PI * 2;
    const unit = size / (n + quiet * 2);
    const origin = quiet * unit;

    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("Canvas 2d không khả dụng trong webview");

    if (opts.gradient) {
        const dx = (Math.cos(angle) * size) / 2;
        const dy = (Math.sin(angle) * size) / 2;
        const grad = g.createLinearGradient(size / 2 - dx, size / 2 - dy, size / 2 + dx, size / 2 + dy);
        grad.addColorStop(0, palette.bg);
        grad.addColorStop(1, palette.accent);
        g.fillStyle = grad;
    } else {
        g.fillStyle = palette.bg;
    }
    g.fillRect(0, 0, size, size);

    const mask = roleMask(n);
    const jitter = Math.min(30, Math.max(0, opts.jitter | 0)) / 100;
    const styled = new Path2D();
    const rigid = new Path2D();
    for (let r = 0; r < n; r += 1) {
        for (let c = 0; c < n; c += 1) {
            if (!grid[r][c]) continue;
            const x = origin + c * unit;
            const y = origin + r * unit;
            const role = mask[r * n + c];
            if (role === 0) modulePath(styled, opts.shape, x, y, unit, jitter * rand() * 0.34);
            else if (role !== 1) rigid.rect(x, y, unit, unit);
        }
    }
    g.fillStyle = palette.ink;
    g.fill(styled, "evenodd");
    g.fill(rigid);
    for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
        const eye = eyePaths(opts.eye, origin + c * unit, origin + r * unit, unit);
        g.fill(eye.ring, "evenodd");
        g.fill(eye.core);
    }

    let logo = { span: 0, coverage: 0, drawn: false };
    if (logoImg && opts.logo > 0) {
        const span = logoSpan(n, opts.logoSize);
        if (span) {
            const box = { x: origin + ((n - span) / 2) * unit, y: origin + ((n - span) / 2) * unit, w: span * unit };
            g.save();
            g.fillStyle = palette.bg;
            const halo = new Path2D();
            roundRect(halo, box.x - unit * 0.6, box.y - unit * 0.6, box.w + unit * 1.2, box.w + unit * 1.2, unit * 0.9);
            g.fill(halo);
            const clip = new Path2D();
            roundRect(clip, box.x, box.y, box.w, box.w, unit * 0.8);
            g.clip(clip);
            g.drawImage(logoImg, box.x, box.y, box.w, box.w);
            g.restore();
            logo = { span, coverage: +(((span / n) ** 2) * 100).toFixed(1), drawn: true };
        }
    }

    return {
        grid: n,
        size,
        quiet,
        unit,
        palette,
        logo,
        shape: opts.shape,
        eye: opts.eye,
        contrast: { delta: +contrastDelta(palette.ink, palette.bg).toFixed(3), adjusted: palette.moved },
    };
}

/**
 * "Độ khó quét" — thang cảnh báo sớm cho người dùng, không phải phép đo thật.
 * Tự kiểm tra bằng jsQR (bên view-qr) mới là bằng chứng.
 */
export function difficulty(report, opts, ecc) {
    let score = (opts.jitter | 0) * 0.9;
    if (opts.shape === "dot" || opts.shape === "ring") score += 8;
    if (opts.shape === "diamond") score += 12;
    if (opts.eye === "dot") score += 6;
    score += report.logo.coverage * 1.1;
    score += Math.max(0, 0.6 - report.contrast.delta) * 60;
    if (opts.quiet <= 2) score += 10;
    score += Math.max(0, (report.grid - 33) / 2);
    score -= { L: 0, M: 3, Q: 7, H: 12 }[ecc] ?? 0;
    return Math.round(Math.min(100, Math.max(0, score)));
}
