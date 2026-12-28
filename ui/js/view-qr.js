/* ==========================================================================
   view-qr.js — thẻ Mã QR trong hub Dịch vụ.

   Quét: ảnh vào từ kéo-thả, dán clipboard, chọn tệp hoặc nhập chuỗi — tất cả đi
   qua đúng một hàm ingest() để chip trạng thái luôn nói được ảnh đến từ đâu.
   Tạo: xem qr-art.js. Ảnh không rời máy: chỉ đi qua canvas trong bộ nhớ.
   ========================================================================== */
import { openExternal, openNlsWindow, saveQrPng } from "./api.js";
import {
    ECC_LEVELS,
    MAX_MODULES,
    V9_BYTES,
    armQrFlush,
    classify,
    flushQr,
    hexDump,
    loadQr,
    newSeed,
    pushHistory,
    pushSaved,
    qr as store,
    removeSaved,
    saveQr,
} from "./qr-core.js";
import { EYES, LOGO_SPAN, PALETTES, SHAPES, SIZES, difficulty, logoSpan, paintArt, resolveEcc } from "./qr-art.js";
import { decode, loadVendor } from "./qr-vendor.js";
import { copyText, openSheet, toast } from "./ui.js";
import { html, icon } from "./util.js";

const PROBE = "Nguyễn Văn Lễ — MSSV 20150123";
const MAX_BYTES = 12 * 1024 * 1024;
const MIN_SIDE = 320;
const BIG_SIDE = 2000;
const SHOW_TEXT = 1200;

/** Trạng thái nạp thư viện — tách riêng vì màn QR vẫn phải vẽ được khung khi lib lỗi. */
const lib = { libs: null, grid: null, error: "" };

/** Trạng thái lượt quét hiện tại. `run` là token: ảnh cũ không được ghi đè ảnh mới. */
const scan = { run: 0, busy: false, source: "", note: "", dims: "", passes: 0, hits: [], preview: "", error: "" };

/* ------------------------------ Nạp thư viện ------------------------------ */

export async function ensureQr() {
    await loadQr();
    armQrFlush();
    if (lib.libs) return lib.libs;
    const libs = {};
    for (const name of ["jsQR", "qrcode"]) {
        try {
            await loadVendor(name);
            libs[name] = { ok: true };
        } catch (error) {
            libs[name] = { ok: false, error: error.message };
        }
    }
    lib.libs = libs;
    if (libs.jsQR.ok && libs.qrcode.ok) {
        try {
            lib.grid = matrixOf(PROBE);
        } catch (error) {
            lib.error = error.message;
        }
    }
    return libs;
}

/** Ma trận thô từ qrcode-generator — 1 là ô tối. typeNumber 0: tự chọn version. */
export function matrixOf(text, ecc = "M") {
    const qr = window.qrcode(0, ecc);
    qr.addData(String(text), "Byte");
    qr.make();
    const count = qr.getModuleCount();
    const grid = [];
    for (let r = 0; r < count; r += 1) {
        const row = new Uint8Array(count);
        for (let c = 0; c < count; c += 1) row[c] = qr.isDark(r, c) ? 1 : 0;
        grid.push(row);
    }
    return grid;
}

/** Vẽ ma trận lên canvas theo cell/quiet, trả {size, ctx2d}. */
export function paintGrid(canvas, grid, cell, quiet) {
    const count = grid.length;
    const size = (count + quiet * 2) * cell;
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("Canvas 2d không khả dụng trong webview");
    g.globalAlpha = 1;
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, size, size);
    g.fillStyle = "#000000";
    for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
            if (grid[r][c]) g.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
        }
    }
    return { size, g };
}

/* --------------------------------- Pipeline --------------------------------- */

const beat = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

let workCanvas = null;
const canvasFor = () => workCanvas || (workCanvas = document.createElement("canvas"));

/** Chuyển ảnh thành RGBA đã chuẩn bị theo lối `adjust` — chính là thứ jsQR cần. */
function raster(img, side, adjust, invert) {
    const long = Math.max(img.naturalWidth, img.naturalHeight) || 1;
    let scale = Math.min(1, side / long);
    let w = Math.max(1, Math.round(img.naturalWidth * scale));
    let h = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = canvasFor();
    g.width = w;
    g.height = h;
    const ctx = g.getContext("2d");
    if (Math.max(w, h) < MIN_SIDE) {
        // Ảnh nhỏ: phóng ×2 không làm mượt để cạnh ô vẫn sắc — scanner đọc cạnh, không đọc nét mờ.
        w *= 2;
        h *= 2;
        g.width = w;
        g.height = h;
        ctx.imageSmoothingEnabled = false;
    } else {
        ctx.imageSmoothingEnabled = true;
    }
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    if (adjust === "stretch") stretchContrast(data.data);
    if (adjust === "otsu") binarizeOtsu(data.data);
    return { data, w, h, ctx };
}

/** Kéo dải sáng theo phân vị p2/p98 — cứu ảnh chụp thiếu sáng hoặc chói. */
function stretchContrast(px) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) hist[luma(px, i)] += 1;
    const total = px.length / 4;
    const pick = (q) => {
        let acc = 0;
        for (let v = 0; v < 256; v += 1) {
            acc += hist[v];
            if (acc >= total * q) return v;
        }
        return 255;
    };
    const lo = pick(0.02);
    const hi = Math.max(lo + 16, pick(0.98));
    const span = 255 / (hi - lo);
    for (let i = 0; i < px.length; i += 4) {
        px[i] = clamp8((px[i] - lo) * span);
        px[i + 1] = clamp8((px[i + 1] - lo) * span);
        px[i + 2] = clamp8((px[i + 2] - lo) * span);
    }
}

const luma = (px, i) => Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
const clamp8 = (value) => (value < 0 ? 0 : value > 255 ? 255 : value);

/** Nhị phân hoá Otsu — mức cuối trước khi chịu thua. */
function binarizeOtsu(px) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) hist[luma(px, i)] += 1;
    const total = px.length / 4;
    let sum = 0;
    for (let v = 0; v < 256; v += 1) sum += v * hist[v];
    let sumB = 0;
    let wB = 0;
    let best = 0;
    let threshold = 128;
    for (let v = 0; v < 256; v += 1) {
        wB += hist[v];
        if (!wB) continue;
        const wF = total - wB;
        if (!wF) break;
        sumB += v * hist[v];
        const mB = sumB / wB;
        const mF = (sum - sumB) / wF;
        const between = wB * wF * (mB - mF) * (mB - mF);
        if (between > best) {
            best = between;
            threshold = v;
        }
    }
    for (let i = 0; i < px.length; i += 4) {
        const value = luma(px, i) > threshold ? 255 : 0;
        px[i] = px[i + 1] = px[i + 2] = value;
    }
}

const read = (img, side, adjust, invert) => {
    const shot = raster(img, side, adjust, invert);
    const hit = decode(shot.data.data, shot.w, shot.h, invert);
    return hit ? { ...hit, shot } : null;
};

/**
 * Đọc một ảnh. Bốn lượt thử theo thứ tự rẻ → đắt, dừng ngay ở lượt trúng.
 * Mọi bước kiểm tra token vì người dùng có thể thả ảnh khác giữa chừng.
 */
async function scanImage(img, token) {
    const side = store.opts.maxSide;
    const passes = [
        { side, adjust: "none", invert: "attemptBoth" },
        { side, adjust: "stretch", invert: "attemptBoth" },
        { side, adjust: "otsu", invert: "attemptBoth" },
        { side: BIG_SIDE, adjust: "none", invert: "attemptBoth" },
    ];
    for (let i = 0; i < passes.length; i += 1) {
        if (token !== scan.run) return { stale: true };
        scan.passes = i + 1;
        await beat();
        const hit = read(img, passes[i].side, passes[i].adjust, passes[i].invert);
        if (hit) return { hit };
    }
    return { hit: null };
}

/**
 * Thêm mã trong ảnh: khoanh vùng đã đọc, tẩy trắng vùng đó trên bản copie rồi quét lại.
 * jsQR chỉ trả một mã nên đây là cách duy nhất mà không phải tự viết trình dò finder.
 */
function findExtra(img, first) {
    const base = raster(img, store.opts.maxSide, "none", "attemptBoth");
    const px = base.data.data;
    const found = [first.location];
    const out = [];
    for (let round = 0; round < 2; round += 1) {
        for (const loc of found.slice(round ? 1 : 0)) erase(px, base.w, base.h, loc);
        const hit = decode(px, base.w, base.h, "attemptBoth");
        if (!hit) break;
        const dup = out.some((item) => item.data === hit.data) || hit.data === first.data;
        found.push(hit.location);
        if (!dup) out.push(hit);
    }
    return out;
}

/** Tô trắng (kèm nới 10%) vùng quanh một mã để lượt quét sau không thấy lại nó. */
function erase(px, w, h, loc) {
    if (!loc) return;
    const pts = [loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner].filter(Boolean);
    if (pts.length < 3) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const padX = (Math.max(...xs) - Math.min(...xs)) * 0.1 + 2;
    const padY = (Math.max(...ys) - Math.min(...ys)) * 0.1 + 2;
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - padX));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(...xs) + padX));
    const y0 = Math.max(0, Math.floor(Math.min(...ys) - padY));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(...ys) + padY));
    for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
            const i = (y * w + x) * 4;
            px[i] = px[i + 1] = px[i + 2] = 255;
        }
    }
}

/** % toạ độ trong khung nhìn svg (viewBox 0 0 100 100, preserveAspectRatio none). */
function boxOf(loc, shot) {
    const pts = [loc?.topLeftCorner, loc?.topRightCorner, loc?.bottomRightCorner, loc?.bottomLeftCorner];
    if (pts.some((p) => !p)) return null;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return {
        x: (Math.min(...xs) / shot.w) * 100,
        y: (Math.min(...ys) / shot.h) * 100,
        w: ((Math.max(...xs) - Math.min(...xs)) / shot.w) * 100,
        h: ((Math.max(...ys) - Math.min(...ys)) / shot.h) * 100,
    };
}

/** Đường vào duy nhất cho ảnh. `source` ∈ drop | paste | picker. */
async function ingest(file, source, ctx) {
    const token = ++scan.run;
    scan.busy = true;
    scan.source = source;
    scan.note = "Đang đọc ảnh…";
    scan.hits = [];
    scan.error = "";
    scan.passes = 0;
    scan.preview = "";
    if (file.size > MAX_BYTES) {
        finish(token, ctx, { error: `Ảnh ${Math.round(file.size / 1024 / 1024)} MB vượt 12 MB — chụp gần hơn rồi thử lại.` });
        return;
    }
    try {
        const dataUrl = await readFile(file);
        if (token !== scan.run) return;
        const img = await loadImg(dataUrl);
        if (token !== scan.run) return;
        scan.preview = dataUrl;
        scan.dims = `${img.naturalWidth}×${img.naturalHeight}`;
        scan.note = `Ảnh ${scan.dims} px · đang quét lượt ${scan.passes || 1}/4…`;
        paintStage(ctx);
        const result = await scanImage(img, token);
        if (result.stale) return;
        let hits = [];
        if (result.hit) {
            hits = [result.hit];
            if (store.opts.multi && img.naturalWidth >= 600 && img.naturalHeight >= 600) {
                try {
                    hits = hits.concat(findExtra(img, result.hit));
                } catch {
                    /* quét thêm thất bại thì giữ đúng một mã, không báo lỗi cho người dùng */
                }
            }
        }
        finish(token, ctx, { hits });
    } catch (error) {
        finish(token, ctx, { error: error.message || "Ảnh lỗi" });
    }
}

function finish(token, ctx, payload) {
    if (token !== scan.run) return;
    scan.busy = false;
    if (payload.error) {
        scan.error = payload.error;
        scan.note = "";
    } else {
        scan.hits = (payload.hits || []).map((hit) => ({
            text: String(hit.data ?? ""),
            version: hit.version,
            box: hit.shot ? boxOf(hit.location, hit.shot) : null,
        }));
        scan.hits.forEach((hit) => pushHistory({ data: hit.text }));
        scan.note = "";
    }
    ctx.reload({ transition: "none" });
}

const readFile = (file) =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Không đọc được tệp ảnh"));
        reader.readAsDataURL(file);
    });

const loadImg = (src) =>
    new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Tệp không phải ảnh mà WebKit đọc được"));
        img.src = src;
    });

/** Vẽ preview sớm (trước khi reload) để ảnh hiện tức thì, không chờ chu trình render. */
function paintStage(ctx) {
    const img = ctx.content.querySelector(".qr-img");
    if (img && scan.preview) img.src = scan.preview;
    const note = ctx.content.querySelector('[data-role="scan-note"]');
    if (note) note.textContent = scan.note;
}

/* --------------------------------- Clipboard --------------------------------- */

/** Một listener duy nhất cho cả app, tự tắt khi không còn màn QR — không lo rò rỉ qua các màn. */
let pasteBound = false;
let liveCtx = null;
export function bindQrGlobal() {
    if (pasteBound) return;
    pasteBound = true;
    document.addEventListener("paste", (event) => {
        if (!liveCtx || !document.querySelector("#content .qr-drop")) return;
        const file = fileFromTransfer(event.clipboardData);
        if (file) {
            event.preventDefault();
            ingest(file, "paste", liveCtx);
        }
    });
}

function fileFromTransfer(transfer) {
    const items = transfer?.items || [];
    for (const item of items) {
        if (item.kind === "file" || /^image\//.test(item.type || "")) {
            const file = item.getAsFile();
            if (file) return file;
        }
    }
    return transfer?.files?.[0] || null;
}

/** Nút "Dán ảnh": đọc thẳng clipboard khi event paste không bắt được (con trỏ ngoài vùng nhập). */
async function pasteFromApi(ctx) {
    if (!navigator.clipboard?.read) {
        toast("WebKit không cho đọc clipboard bằng script — hãy nhấn Ctrl+C rồi Ctrl+V.", "warn", 4200);
        return;
    }
    try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
            const type = (item.types || []).find((t) => t.startsWith("image/"));
            if (!type) continue;
            const blob = await item.getType(type);
            ingest(new File([blob], `clipboard.${type.split("/")[1] || "png"}`, { type }), "paste", ctx);
            return;
        }
        toast(" Clipboard không có ảnh.", "warn", 3200);
    } catch (error) {
        toast(`Không đọc được clipboard: ${error.message}. Thử Ctrl+V.`, "danger", 4200);
    }
}

/* --------------------------------- Nhập chuỗi --------------------------------- */

function ingestText(raw, ctx) {
    const text = String(raw || "").trim();
    if (!text) {
        toast("Chưa có nội dung để quét.", "warn", 2400);
        return;
    }
    const token = ++scan.run;
    scan.busy = false;
    scan.source = "text";
    scan.preview = "";
    scan.dims = "";
    scan.passes = 0;
    scan.error = "";
    scan.hits = [{ text, version: null, box: null }];
    pushHistory({ data: text });
    if (token !== scan.run) return;
    ctx.reload({ transition: "none" });
}

/* --------------------------------- Markup --------------------------------- */

const libChip = (name, info) =>
    html`<span class="chip ${info?.ok ? "chip-ok" : "chip-danger"}">${icon(info?.ok ? "check" : "alert", 13)}${name} ${info?.ok ? "✓" : "✗"}</span>`;

const errorBanner = (text) =>
    html`<div class="banner banner-danger">${icon("alert", 15)}<div class="grow">${text}</div></div>`;

export function qrBody() {
    const libs = lib.libs || {};
    return html`
        <div class="qr-cols">
            <div class="qr-col">${scanCard()}${historyCard()}</div>
            <div class="qr-col">${artCard()}${savedCard()}${probeCard(libs)}${aboutCard()}</div>
        </div>`;
}

function scanCard() {
    const busy = scan.busy;
    return html`
        <div class="card">
            <div class="card-head">${icon("qr", 15)}<h3>Quét mã</h3>
                <span class="right">
                    ${scan.source ? html`<span class="chip chip-tint">${sourceLabel(scan.source)}</span>` : ""}
                    ${busy ? html`<span class="chip">Đang quét…</span>` : ""}
                    ${!busy && scan.hits.length > 1 ? html`<span class="chip chip-ok">${scan.hits.length} mã</span>` : ""}
                </span></div>
            <div class="card-body">
                <div class="qr-drop" data-role="drop" tabindex="0">
                    ${icon("image", 26)}
                    <div class="grow">
                        <div class="t1">Kéo ảnh QR vào đây</div>
                        <div class="t2">Ảnh chụp màn hình, ảnh tải về, ảnh quét bằng điện thoại — không cần đúng định dạng</div>
                    </div>
                    <div class="qr-drop-actions">
                        <button class="btn btn-sm" data-act="qr-pick">${icon("download", 14)}Chọn tệp</button>
                        <button class="btn btn-sm" data-act="qr-paste">${icon("keyboard", 14)}Dán (Ctrl+V)</button>
                    </div>
                    <input type="file" accept="image/*" hidden data-role="file" />
                </div>
                <div class="filter-row qr-textrow">
                    <input class="input" data-field="qr-text" placeholder="…hoặc dán nội dung/lien kết đã biết vào đây" />
                    <button class="btn btn-sm" data-act="qr-text">${icon("list", 14)}Đọc chuỗi</button>
                    ${scan.hits.length ? html`<button class="btn btn-sm" data-act="qr-clear">${icon("x", 14)}Xoá</button>` : ""}
                </div>
                ${busy || scan.preview
                    ? html`<div class="qr-stage">
                          <img class="qr-img" alt="" />
                          ${scan.hits.length
                              ? html`<svg class="qr-boxes" viewBox="0 0 100 100" preserveAspectRatio="none">
                                    ${scan.hits.map((hit) =>
                                        hit.box
                                            ? html`<rect x="${hit.box.x}%" y="${hit.box.y}%" width="${hit.box.w}%" height="${hit.box.h}%" />`
                                            : "")}
                                </svg>`
                              : ""}
                      </div>`
                    : ""}
                ${busy || scan.note ? html`<div class="qr-note" data-role="scan-note">${scan.note}</div>` : ""}
                ${scan.error
                    ? html`<div style="margin-top:12px">${errorBanner(scan.error)}${tipList()}</div>`
                    : !busy && !scan.hits.length && scan.source
                      ? html`<div style="margin-top:12px">${errorBanner(`Không tìm thấy mã QR trong ảnh${scan.dims ? ` (${scan.dims} px, đã thử ${scan.passes} lượt)` : ""}.`)}${tipList()}</div>`
                      : ""}
                ${scan.hits.map((hit, index) => hitCard(hit, index))}
            </div>
        </div>`;
}

const sourceLabel = (source) =>
    ({ drop: "kéo-thả", paste: "clipboard", picker: "chọn tệp", text: "nhập tay" })[source] || source;

const tipList = () => html`
    <ul class="qr-tips">
        <li>Ảnh phải đủ nét: zoom sát mã hoặc chụp lại trong ánh sáng đều.</li>
        <li>Mã quá nhỏ trong ảnh lớn → cắt bớt quanh mã rồi thả lại.</li>
        <li>Ảnh nền tối chữ sáng vẫn đọc được, nhưng mã mờ/nhoè thì không.</li>
    </ul>`;

function hitCard(hit, index) {
    const info = classify(hit.text);
    const long = hit.text.length > SHOW_TEXT;
    const shown = long ? hit.text.slice(0, SHOW_TEXT) : hit.text;
    return html`
        <div class="qr-hit" data-index="${index}">
            <div class="qr-hit-head">
                <span class="chip chip-ok">${info.label}</span>
                ${hit.version ? html`<span class="chip">v${hit.version}</span>` : ""}
                ${info.meta?.school ? html`<span class="chip chip-tint">Trường mình</span>` : ""}
                <span class="spacer"></span>
                ${hit.text.length > SHOW_TEXT ? html`<span class="chip">${hit.text.length} ký tự</span>` : ""}
            </div>
            ${hitBody(info, hit)}
            <div class="qr-hit-text">${shown}${long ? html`<i class="muted">… còn ${hit.text.length - SHOW_TEXT} ký tự — bấm Xem hết</i>` : ""}</div>
            <div class="filter-row">
                ${info.kind === "url"
                    ? html`<button class="btn btn-sm" data-act="qr-open" data-i="${index}">${icon("life", 14)}Mở liên kết</button>`
                    : ""}
                ${info.kind === "url" && info.meta?.host?.endsWith("nlsonline.hcmuaf.edu.vn")
                    ? html`<button class="btn btn-sm" data-act="qr-nls" data-i="${index}">${icon("key", 14)}Mở bằng phiên NLS</button>`
                    : ""}
                <button class="btn btn-sm" data-act="qr-copy" data-i="${index}">${icon("doc", 14)}Copy</button>
                ${long ? html`<button class="btn btn-sm" data-act="qr-view" data-i="${index}">${icon("list", 14)}Xem hết</button>` : ""}
                ${info.kind === "control" ? html`<span class="chip chip-warn">hex ${hexDump(hit.text, 64)}</span>` : ""}
            </div>
        </div>`;
}

function hitBody(info, hit) {
    if (info.kind === "wifi") {
        return html`<div class="qr-facts">
            <div><span class="muted">Tên mạng</span><b>${info.meta.ssid || "(trống)"}</b></div>
            <div><span class="muted">Kiểu</span><b>${info.meta.type || "open"}</b></div>
            <div><span class="muted">Mật khẩu</span><b data-role="wifi-pass" data-real="${info.meta.password}">${info.meta.password ? "•".repeat(Math.min(16, info.meta.password.length)) : "(không có)"}</b></div>
            ${info.meta.password ? html`<button class="btn btn-sm" data-act="qr-showpw">Hiện</button>` : ""}
        </div>`;
    }
    if (info.kind === "vcard" || info.kind === "mecard") {
        const rows = [
            ["Tên", info.meta.fn],
            ["Đơn vị", info.meta.org],
            ["Điện thoại", (info.meta.tel || []).join(" · ")],
            ["Email", (info.meta.email || []).join(" · ")],
        ].filter((row) => row[1]);
        return html`<div class="qr-facts">${rows.map((row) => html`<div><span class="muted">${row[0]}</span><b>${row[1]}</b></div>`)}</div>`;
    }
    if (info.kind === "vietqr") {
        const rows = [
            ["Số tài khoản", info.meta.account],
            ["Ngân hàng", info.meta.bank],
            ["Số tiền", info.meta.amount],
            ["Nội dung", info.meta.addInfo],
        ].filter((row) => row[1]);
        return html`<div class="qr-facts">${rows.map((row) => html`<div><span class="muted">${row[0]}</span><b>${row[1]}</b></div>`)}</div>`;
    }
    if (info.kind === "binary") return html`<div class="qr-facts"><div><span class="muted">Byte</span><b>${hexDump(hit.text, 96)}</b></div></div>`;
    return "";
}

function historyCard() {
    if (!store.history.length) return "";
    return html`
        <div class="card">
            <div class="card-head">${icon("clock", 15)}<h3>Lịch sử quét</h3>
                <span class="right chip">${store.history.length} mục</span></div>
            <div class="list">
                ${store.history.slice(0, 12).map((item, index) => html`
                    <div class="row" data-clickable="1" data-act="qr-use" data-i="${index}">
                        <div class="grow">
                            <div class="t1" style="white-space:normal">${clip(item.text, 90)}</div>
                            <div class="t2" style="white-space:normal">${item.title || classify(item.text).label} · ${formatWhen(item.t)}</div>
                        </div>
                        <span class="chip">${classify(item.text).label}</span>
                    </div>`)}
            </div>
            <div class="card-foot"><button class="btn btn-sm" data-act="qr-clear-history">${icon("x", 14)}Xoá lịch sử</button></div>
        </div>`;
}

function probeCard() {
    const libs = lib.libs || {};
    return html`
        <div class="card">
            <div class="card-head">${icon("qr", 15)}<h3>Tự thử thư viện</h3>
                <span class="right">${libChip("jsQR", libs.jsQR)}${libChip("qrcode", libs.qrcode)}</span></div>
            <div class="card-body">
                <div class="qr-probe">
                    <canvas class="qr-probe-canvas"></canvas>
                    <div class="grow">
                        <div class="t1">Mã hoá rồi giải lại một chuỗi có dấu</div>
                        <div class="t2" data-role="probe-note">Đang vẽ…</div>
                    </div>
                    <span class="chip" data-role="probe-chip">…</span>
                </div>
                ${libs.jsQR && !libs.jsQR.ok ? errorBanner(`jsQR: ${libs.jsQR.error}`) : ""}
                ${libs.qrcode && !libs.qrcode.ok ? errorBanner(`qrcode: ${libs.qrcode.error}`) : ""}
                ${lib.error ? errorBanner(`Mã hoá thất bại: ${lib.error}`) : ""}
            </div>
        </div>`;
}

function aboutCard() {
    return html`
        <div class="card">
            <div class="card-head">${icon("info", 15)}<h3>QR hoạt động thế nào</h3></div>
            <div class="card-body">
                <div class="qr-text">
                    <p>Toàn bộ việc đọc/xuất ảnh chạy trong máy. Không có yêu cầu mạng nào được gửi khi quét, và ảnh không ghi xuống đĩa — chỉ chuỗi giải được mới vào lịch sử.</p>
                    <p>Một mã QR chứa tối đa ${MAX_MODULES} × ${MAX_MODULES} ô ở version 9. Chuỗi càng dài thì ô càng dày, ảnh càng phải nét.</p>
                </div>
            </div>
        </div>`;
}

const clip = (value, max) => (value.length > max ? `${value.slice(0, max)}…` : value);

function formatWhen(ts) {
    const date = new Date(ts);
    if (!Number.isFinite(ts) || !Number.isFinite(date.getTime())) return "gần đây";
    const diff = (Date.now() - ts) / 1000;
    if (diff < 60) return "vừa xong";
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

/* -------------------------------- QR nghệ thuật -------------------------------- */

/** Trạng thái vẽ. `token` chặn ảnh nhân vật tải về đè lên tham số đã đổi giữa chừng. */
const art = { token: 0, timer: 0, logoKey: -1, logoImg: null, report: null, check: "", note: "", eccUsed: "M" };
const logoCache = new Map();

const artText = () => (store.art.payload || "").trim() || PROBE;

function loadLogo(index) {
    if (!index) return Promise.resolve(null);
    if (logoCache.has(index)) return Promise.resolve(logoCache.get(index));
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            logoCache.set(index, img);
            resolve(img);
        };
        img.onerror = () => resolve(null);
        img.src = `assets/cast-${index}.webp`;
    });
}

/**
 * Ma trận thật để vẽ. ECC có thể bị nâng lên vì logo: che quá ngân sách thì mức sửa lỗi
 * phải gánh thêm, thà nâng còn hơn vẽ ra mã mà scanner ngoài hàng không đọc nổi.
 */
function buildMatrix() {
    const text = artText();
    const bytes = new TextEncoder().encode(text).length;
    let ecc = ECC_LEVELS.includes(store.art.ecc) ? store.art.ecc : "M";
    if (bytes > V9_BYTES[ecc]) {
        return {
            error: `Chuỗi ${bytes} byte vượt sức chứa v9 ở ECC ${ecc} (${V9_BYTES[ecc]} byte). Chọn ECC thấp hơn hoặc bớt ký tự.`,
        };
    }
    let grid;
    try {
        grid = matrixOf(text, ecc);
    } catch (error) {
        return { error: `Không mã hoá được: ${error.message}` };
    }
    let bumped = false;
    if (Number(store.art.logo) > 0) {
        const span = logoSpan(grid.length, store.art.logoSize);
        const coverage = span ? ((span / grid.length) ** 2) * 100 : 0;
        const next = resolveEcc(ecc, coverage);
        if (next.ecc !== ecc) {
            ecc = next.ecc;
            bumped = true;
            try {
                grid = matrixOf(text, ecc);
            } catch (error) {
                return { error: `Không mã hoá được ở ECC ${ecc}: ${error.message}` };
            }
        }
    }
    if (grid.length > MAX_MODULES) return { error: `Mã ra ${grid.length} ô, vượt ${MAX_MODULES} ô của version 9.` };
    return { grid, ecc, bytes, bumped };
}

/** Vẽ + tự quét lại. Mọi con số báo trên chip đều lấy từ đây, không tính ở markup. */
async function renderArt(root) {
    const canvas = root.querySelector(".qr-canvas");
    if (!canvas) return;
    const token = ++art.token;
    const built = buildMatrix();
    if (built.error) {
        art.report = null;
        art.check = "";
        art.note = built.error;
        drawArtStatus(root);
        canvas.dataset.check = "off";
        return;
    }
    let logoImg = null;
    art.eccUsed = built.ecc;
    const wantLogo = Number(store.art.logo) | 0;
    if (wantLogo > 0) {
        if (art.logoKey !== wantLogo) {
            art.logoImg = await loadLogo(wantLogo);
            art.logoKey = wantLogo;
        }
        logoImg = art.logoImg;
        if (token !== art.token || !root.isConnected) return;
    }
    const live = root.querySelector(".qr-canvas");
    if (!live) return;
    let report;
    try {
        report = paintArt(live, built.grid, { ...store.art, ecc: built.ecc }, logoImg);
    } catch (error) {
        art.report = null;
        art.check = "bad";
        art.note = error.message || "Vẽ thất bại";
        drawArtStatus(root);
        return;
    }
    let hit = null;
    try {
        const ctx2d = live.getContext("2d");
        hit = decode(ctx2d.getImageData(0, 0, live.width, live.height).data, live.width, live.height, "attemptBoth");
    } catch (error) {
        // Canvas nhiễm ảnh cross-origin → getImageData ném SecurityError.
        art.note = `Không tự kiểm tra được: ${error.message}`;
        art.check = "";
        art.report = report;
        drawArtStatus(root);
        return;
    }
    const text = artText();
    const ok = Boolean(hit && String(hit.data).normalize("NFC") === text.normalize("NFC"));
    art.report = report;
    art.check = ok ? "ok" : "bad";
    art.note = ok
        ? ""
        : hit
          ? `Đọc lại ra ${JSON.stringify(String(hit.data).slice(0, 40))} — không khớp.`
          : "jsQR không thấy mã nào trong ảnh vừa vẽ. Mã đang quá cách điệu hoặc tương phản thấp.";
    if (built.bumped) art.note = `Logo che ${report.logo.coverage}% → nâng ECC lên ${built.ecc}. ${art.note}`;
    drawArtStatus(root);
}

/** Ghi kết quả vẽ lên chip/note mà không phải render lại cả màn. */
function drawArtStatus(root) {
    const canvas = root.querySelector(".qr-canvas");
    const report = art.report;
    const ver = root.querySelector('[data-role="art-ver"]');
    const chip = root.querySelector('[data-role="art-check"]');
    const note = root.querySelector('[data-role="art-note"]');
    const row = root.querySelector(".qr-diff");
    const diff = root.querySelector('[data-role="art-diff"]');
    const bar = root.querySelector('[data-role="art-bar"]');
    if (canvas) canvas.dataset.check = art.check || "off";
    if (ver) {
        ver.textContent = report ? `${report.grid} ô · ${store.art.size}px · ECC ${art.eccUsed}` : "—";
        ver.className = `chip ${report ? "chip-tint" : ""}`;
    }
    if (chip) {
        chip.textContent = art.check === "ok" ? "Tự quét lại: khớp" : art.check === "bad" ? "Tự quét lại: hỏng" : "Chưa kiểm tra";
        chip.className = `chip ${art.check === "ok" ? "chip-ok" : art.check === "bad" ? "chip-danger" : ""}`;
    }
    if (note) {
        note.textContent = art.note;
        note.hidden = !art.note;
    }
    if (report && diff && bar) {
        const score = difficulty(report, store.art, art.eccUsed);
        diff.textContent = `${score}/100`;
        bar.style.width = `${score}%`;
        if (row) row.dataset.tone = score > 60 ? "warn" : score > 35 ? "mid" : "ok";
    }
}

const seg = (act, items, active, cls = "") => html`
    <div class="segmented ${cls}">
        ${items.map((item) => html`<button data-act="${act}" data-key="${item.key}"
            data-active="${String(item.key) === String(active) ? "1" : ""}" title="${item.title || item.label}">${item.label}</button>`)}
    </div>`;

function artCard() {
    const a = store.art;
    return html`
        <div class="card">
            <div class="card-head">${icon("spark", 15)}<h3>QR nghệ thuật</h3>
                <span class="right">
                    <span class="chip" data-role="art-ver">…</span>
                    <span class="chip" data-role="art-check">…</span>
                </span></div>
            <div class="card-body">
                <textarea class="input textarea" data-field="qr-payload" rows="2"
                    placeholder="Nội dung mã — liên kết, số điện thoại, tấm danh thiếp… Để trống thì app dùng chuỗi mẫu có dấu tiếng Việt.">${a.payload}</textarea>
                <div class="qr-grid">
                    <div class="qr-field qr-field-wide"><span class="qr-label">Nét ô</span>${seg("qr-shape", SHAPES, a.shape)}</div>
                    <div class="qr-field"><span class="qr-label">Ô định vị</span>${seg("qr-eye", EYES, a.eye)}</div>
                    <div class="qr-field"><span class="qr-label">Sửa lỗi</span>${seg("qr-ecc", ECC_LEVELS.map((key) => ({ key, label: key, title: `Mức sửa lỗi ${key}` })), a.ecc)}</div>
                    <div class="qr-field"><span class="qr-label">Cỡ ảnh</span>${seg("qr-size", SIZES.map((key) => ({ key, label: `${key}px` })), a.size)}</div>
                </div>
                <div class="qr-field">
                    <span class="qr-label">Bảng màu</span>
                    <div class="qr-swatches">
                        ${PALETTES.map((p) => html`
                            <button class="qr-swatch" data-act="qr-palette" data-key="${p.key}" data-on="${p.key === a.palette ? "1" : ""}" title="${p.label}">
                                <i style="background:${p.ink}"></i><b style="background:${p.bg}"></b>
                            </button>`)}
                        <button class="qr-swatch qr-swatch-grad" data-act="qr-gradient" data-on="${a.gradient ? "1" : ""}" title="Gradient theo seed">
                            <i></i><span>${icon("wheel", 13)}</span>
                        </button>
                    </div>
                </div>
                <div class="qr-field qr-logos-field">
                    <span class="qr-label">Ảnh giữa</span>
                    <div class="qr-logos">
                        <button class="qr-logo" data-act="qr-logo" data-key="0" data-on="${!a.logo ? "1" : ""}" title="Không chèn">${icon("x", 13)}</button>
                        ${Array.from({ length: 9 }, (_, i) => i + 1).map((i) => html`
                            <button class="qr-logo" data-act="qr-logo" data-key="${i}" data-on="${a.logo === i ? "1" : ""}" title="Nhân vật ${i}">
                                <img src="assets/cast-${i}.webp" alt="" width="26" height="26" />
                            </button>`)}
                        ${seg("qr-logosize", Object.keys(LOGO_SPAN).map((key) => ({ key, label: { sm: "S", md: "M", lg: "L" }[key], title: `${LOGO_SPAN[key]} ô` })), a.logoSize)}
                    </div>
                </div>
                <div class="qr-ranges">
                    <label class="qr-range"><span>Viền trắng <b data-role="quiet-val">${a.quiet}</b></span>
                        <input type="range" min="2" max="8" step="1" data-field="qr-quiet" value="${a.quiet}" /></label>
                    <label class="qr-range"><span>Cách điệu <b data-role="jitter-val">${a.jitter}%</b></span>
                        <input type="range" min="0" max="30" step="1" data-field="qr-jitter" value="${a.jitter}" /></label>
                </div>
                <div class="qr-stage-wrap">
                    <canvas class="qr-canvas" data-check="off"></canvas>
                    <div class="qr-side">
                        <div class="qr-note" data-role="art-note" hidden></div>
                        <div class="seats qr-diff" data-tone="ok">
                            <span class="muted">Độ khó quét</span>
                            <span class="bar"><i data-role="art-bar" style="width:0%"></i></span>
                            <span class="num" data-role="art-diff">—</span>
                        </div>
                        <div class="qr-seed-row filter-row">
                            <input class="input" data-field="qr-seed" value="${a.seed}" placeholder="seed" />
                            <button class="btn btn-sm" data-act="qr-seed-new" title="Đổi seed">${icon("shuffle", 14)}</button>
                            <button class="btn btn-sm" data-act="qr-seed-copy" title="Copy seed">${icon("doc", 14)}</button>
                        </div>
                        <div class="filter-row">
                            <button class="btn btn-sm" data-act="qr-save-png">${icon("download", 14)}Lưu PNG</button>
                            <button class="btn btn-sm" data-act="qr-save-work">${icon("star", 14)}Giữ tác phẩm</button>
                            <button class="btn btn-sm" data-act="qr-relax">${icon("check", 14)}Giảm cách điệu</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;
}

function savedCard() {
    if (!store.saved.length) return "";
    return html`
        <div class="card">
            <div class="card-head">${icon("star", 15)}<h3>Tác phẩm đã giữ</h3>
                <span class="right chip">${store.saved.length} mục</span></div>
            <div class="list">
                ${store.saved.map((item) => html`
                    <div class="row" data-clickable="1" data-act="qr-saved-use" data-id="${item.id}">
                        <div class="grow">
                            <div class="t1">${item.name}</div>
                            <div class="t2">${item.art.seed} · ${item.art.shape}/${item.art.eye} · ECC ${item.art.ecc} · ${new Date(item.at).toLocaleDateString("vi-VN")}</div>
                        </div>
                        <button class="icon-btn" data-act="qr-saved-del" data-id="${item.id}" title="Xoá">${icon("x", 14)}</button>
                    </div>`)}
            </div>
        </div>`;
}

/** Nút segmented → tên trường trong `store.art`. "logosize" ≠ "logoSize" nên không suy ra từ act. */
const ART_FIELD = {
    "qr-shape": "shape",
    "qr-eye": "eye",
    "qr-ecc": "ecc",
    "qr-size": "size",
    "qr-logo": "logo",
    "qr-logosize": "logoSize",
};

/** Debounce vẽ lại: kéo thanh trượt tạo hàng chục event/giây, vẽ+quét lại mỗi event là đứng hình. */
function scheduleArt(root, delay = 160) {
    clearTimeout(art.timer);
    art.timer = setTimeout(() => {
        art.timer = 0;
        renderArt(root);
    }, delay);
}

async function savePng(root) {
    const canvas = root.querySelector(".qr-canvas");
    if (!canvas || !canvas.width) {
        toast("Chưa có mã để lưu — sửa nội dung rồi thử lại.", "warn", 3000);
        return;
    }
    if (art.check === "bad") {
        toast("Mã đang không quét lại được. Giảm cách điệu trước khi lưu.", "danger", 4200);
        return;
    }
    let data;
    try {
        data = canvas.toDataURL("image/png");
    } catch (error) {
        toast(`Không xuất được ảnh: ${error.message}`, "danger", 4200);
        return;
    }
    try {
        const res = await saveQrPng(`qr-${store.art.seed}`, data);
        toast(`Đã lưu ${res?.path || "ảnh"} · ${store.art.size}px`, "ok", 4200);
    } catch (error) {
        toast(error?.message || "Lưu ảnh thất bại.", "danger", 4600);
    }
}

/* --------------------------------- Wiring --------------------------------- */

export function resetQr() {
    lib.libs = null;
    lib.grid = null;
    lib.error = "";
    art.token += 1;
    clearTimeout(art.timer);
    art.timer = 0;
    art.logoKey = -1;
    art.logoImg = null;
    art.report = null;
    art.check = "";
    art.note = "";
    scan.run += 1;
    scan.busy = false;
    scan.hits = [];
    scan.preview = "";
    scan.error = "";
    scan.source = "";
    scan.note = "";
}

export function wireQr(ctx, actions = {}) {
    const root = ctx.content;
    liveCtx = ctx;
    bindQrGlobal();
    attachDrop(root, ctx);

    root.onclick = async (event) => {
        const el = event.target.closest("[data-act]");
        if (!el) return;
        const act = el.dataset.act;
        const hit = scan.hits[Number(el.dataset.i || 0)];
        try {
            if (act === "svc-back") return actions.back?.();
            if (act === "qr-reload") {
                resetQr();
                return ctx.reload({ transition: "none" });
            }
            if (act === "qr-pick") return root.querySelector('[data-role="file"]')?.click();
            if (act === "qr-paste") return pasteFromApi(ctx);
            if (act === "qr-open") return openExternal(hit?.text || "");
            if (act === "qr-nls") {
                const url = new URL(hit.text);
                return openNlsWindow(`${url.pathname}${url.search}`);
            }
            if (act === "qr-copy") return copyText(hit?.text || "", { sheetTitle: "Nội dung mã QR" });
            if (act === "qr-view") {
                openSheet("Nội dung mã QR", `${hit.text.length} ký tự`,
                    html`<textarea class="input textarea" rows="10" readonly>${hit.text}</textarea>`);
                return;
            }
            if (act === "qr-showpw") {
                const box = el.closest(".qr-facts")?.querySelector('[data-role="wifi-pass"]');
                if (!box) return;
                const real = box.dataset.real || "";
                const shown = box.textContent !== real;
                box.textContent = shown ? real : "•".repeat(Math.min(16, real.length));
                el.textContent = shown ? "Ẩn" : "Hiện";
                return;
            }
            if (act === "qr-clear") return resetScan(ctx);
            if (act === "qr-clear-history") {
                store.history = [];
                flushQr();
                return ctx.reload({ transition: "none" });
            }
            if (act === "qr-use") {
                const item = store.history[Number(el.dataset.i || 0)];
                if (item) ingestText(item.text, ctx);
                return;
            }
            if (act === "qr-text") {
                const box = root.querySelector('[data-field="qr-text"]');
                return ingestText(box?.value, ctx);
            }

            /* ---- QR nghệ thuật: đổi tham số thì vẽ lại tại chỗ, không reload cả màn ---- */
            const key = el.dataset.key;
            const field = ART_FIELD[act];
            if (field) {
                store.art[field] = field === "size" || field === "logo" ? Number(key) : key;
                activate(root, act, key);
                saveQr();
                scheduleArt(root, 60);
                return;
            }
            if (act === "qr-palette") {
                store.art.palette = key;
                activate(root, act, key);
                saveQr();
                scheduleArt(root, 60);
                return;
            }
            if (act === "qr-gradient") {
                store.art.gradient = !store.art.gradient;
                el.dataset.on = store.art.gradient ? "1" : "";
                saveQr();
                scheduleArt(root, 60);
                return;
            }
            if (act === "qr-seed-new") {
                store.art.seed = newSeed();
                const box = root.querySelector('[data-field="qr-seed"]');
                if (box) box.value = store.art.seed;
                saveQr();
                scheduleArt(root, 0);
                return;
            }
            if (act === "qr-seed-copy") return copyText(store.art.seed, { sheetTitle: "Seed mã QR" });
            if (act === "qr-save-png") return savePng(root);
            if (act === "qr-relax") {
                Object.assign(store.art, { jitter: 0, shape: "square", logo: 0, quiet: Math.max(4, store.art.quiet) });
                saveQr();
                return ctx.reload({ transition: "none" });
            }
            if (act === "qr-save-work") {
                const entry = pushSaved((store.art.payload || "").trim().slice(0, 28) || `QR ${store.art.seed}`);
                toast(`Đã giữ "${entry.name}" — mở lại chỉ cần seed ${entry.art.seed}.`, "ok", 4200);
                return ctx.reload({ transition: "none" });
            }
            if (act === "qr-saved-use") {
                const item = store.saved.find((row) => row.id === el.dataset.id);
                if (item) {
                    store.art = { ...item.art };
                    saveQr();
                    ctx.reload({ transition: "none" });
                }
                return;
            }
            if (act === "qr-saved-del") {
                removeSaved(el.dataset.id);
                return ctx.reload({ transition: "none" });
            }
        } catch (error) {
            toast(error?.message || "Thao tác thất bại.", "danger", 4200);
        }
    };

    root.onchange = (event) => {
        const input = event.target;
        if (input.dataset.role === "file") {
            const file = input.files?.[0];
            input.value = "";
            if (file) ingest(file, "picker", ctx);
            return;
        }
        // range/textarea: 'change' là lúc người dùng thôi chỉnh → tự kiểm tra ngay.
        if (input.dataset?.field && input.dataset.field.startsWith("qr-")) scheduleArt(root, 0);
    };

    root.oninput = (event) => {
        const input = event.target;
        const field = input.dataset?.field;
        if (!field) return;
        if (field === "qr-payload") {
            store.art.payload = input.value;
            saveQr();
            scheduleArt(root, 420);
        } else if (field === "qr-quiet" || field === "qr-jitter") {
            const isQuiet = field === "qr-quiet";
            store.art[isQuiet ? "quiet" : "jitter"] = Number(input.value) || 0;
            const label = root.querySelector(isQuiet ? '[data-role="quiet-val"]' : '[data-role="jitter-val"]');
            if (label) label.textContent = isQuiet ? input.value : `${input.value}%`;
            saveQr();
            scheduleArt(root, 140);
        } else if (field === "qr-seed") {
            store.art.seed = input.value.slice(0, 12);
            saveQr();
            scheduleArt(root, 320);
        }
    };

    paintProbe(root);
    const stageImg = root.querySelector(".qr-img");
    if (stageImg && scan.preview) stageImg.src = scan.preview;
    renderArt(root);
}

/** Bật sáng nút đang chọn trong một nhóm segmented/swatch mà không phải render lại DOM. */
function activate(root, act, key) {
    root.querySelectorAll(`[data-act="${act}"]`).forEach((node) => {
        const on = String(node.dataset.key) === String(key);
        if (node.classList.contains("qr-swatch") || node.classList.contains("qr-logo")) node.dataset.on = on ? "1" : "";
        else node.dataset.active = on ? "1" : "";
    });
}

function resetScan(ctx) {
    scan.run += 1;
    scan.busy = false;
    scan.hits = [];
    scan.preview = "";
    scan.error = "";
    scan.source = "";
    scan.note = "";
    ctx.reload({ transition: "none" });
}

/** Khu kéo-thả: counter để dragleave không làm mất viền khi rê qua phần tử con. */
function attachDrop(root, ctx) {
    const zone = root.querySelector('[data-role="drop"]');
    if (!zone) return;
    let depth = 0;
    zone.addEventListener("dragenter", (event) => {
        event.preventDefault();
        depth += 1;
        zone.dataset.over = "1";
    });
    zone.addEventListener("dragover", (event) => {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    });
    zone.addEventListener("dragleave", () => {
        depth = Math.max(0, depth - 1);
        if (!depth) delete zone.dataset.over;
    });
    zone.addEventListener("drop", (event) => {
        event.preventDefault();
        depth = 0;
        delete zone.dataset.over;
        const file = event.dataTransfer?.files?.[0];
        if (!file) {
            toast("Không nhận được tệp từ lần thả này — thử kéo từ trình quản lý tệp.", "warn", 4200);
            return;
        }
        ingest(file, "drop", ctx);
    });
}

function paintProbe(root) {
    const canvas = root.querySelector(".qr-probe-canvas");
    const note = root.querySelector('[data-role="probe-note"]');
    const chip = root.querySelector('[data-role="probe-chip"]');
    if (!canvas || !note || !chip) return;
    if (!lib.grid) {
        note.textContent = lib.error || "Chưa có ma trận để vẽ.";
        chip.textContent = "Chưa đạt";
        chip.className = "chip chip-danger";
        return;
    }
    try {
        const cell = Math.max(4, Math.round(320 / (lib.grid.length + 8)));
        const { size, g } = paintGrid(canvas, lib.grid, cell, 4);
        const hit = decode(g.getImageData(0, 0, size, size).data, size, size, "attemptBoth");
        const got = hit?.data || "";
        const same = got.normalize("NFC") === PROBE.normalize("NFC");
        note.textContent = same
            ? `${lib.grid.length} ô · v${hit.version} · ảnh ${size}px · đọc lại: ${got}`
            : hit
              ? `Đọc ra ${JSON.stringify(got)} — không khớp bản gốc`
              : "jsQR không thấy mã nào trong ảnh vừa vẽ";
        chip.textContent = same ? "Khớp" : "Hỏng";
        chip.className = `chip ${same ? "chip-ok" : "chip-danger"}`;
    } catch (error) {
        note.textContent = `Lỗi: ${error.message}`;
        chip.textContent = "Lỗi";
        chip.className = "chip chip-danger";
    }
}
