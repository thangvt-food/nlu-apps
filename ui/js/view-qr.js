/* ==========================================================================
   view-qr.js — thẻ Mã QR trong hub Dịch vụ: quét QR từ ảnh và tạo QR nghệ thuật.

   Ảnh vào theo ba đường (kéo-thả, dán, chọn tệp) rồi qua đúng một pipeline.
   Thư viện giải/mã hoá nằm ở ui/js/vendor/, nạp bằng <script> classic — xem
   qr-vendor.js. Bản release không có devtools nên mọi chẩn đoán phải in ra UI.
   ========================================================================== */
import { html, icon } from "./util.js";
import { decode, loadVendor } from "./qr-vendor.js";

/** Chuỗi thử có dấu và dấu gạch — đồng thời là phép nghiệm thu UTF-8. */
const PROBE = "Nguyễn Văn Lễ — MSSV 20150123";

const state = { libs: null, grid: null, error: "" };

/* ------------------------------ Nạp thư viện ------------------------------ */

export async function ensureQr() {
    if (state.libs) return state.libs;
    const libs = {};
    for (const name of ["jsQR", "qrcode"]) {
        try {
            await loadVendor(name);
            libs[name] = { ok: true };
        } catch (error) {
            libs[name] = { ok: false, error: error.message };
        }
    }
    state.libs = libs;
    if (libs.jsQR.ok && libs.qrcode.ok) {
        try {
            state.grid = matrixOf(PROBE);
        } catch (error) {
            state.error = error.message;
        }
    }
    return libs;
}

/** Ma trận thô từ qrcode-generator — 1 là ô tối. Tự chọn version, ECC M. */
function matrixOf(text, ecc = "M") {
    const qr = window.qrcode(0, ecc);
    qr.addData(text, "Byte");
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

/** Vẽ ma trận lên canvas theo cell/quiet cho trước, trả {size, ctx2d}. */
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

/* --------------------------------- Markup --------------------------------- */

const libChip = (name, info) =>
    html`<span class="chip ${info?.ok ? "chip-ok" : "chip-danger"}">${icon(info?.ok ? "check" : "alert", 13)}${name} ${info?.ok ? "✓" : "✗"}</span>`;

const errorBanner = (text) =>
    html`<div class="banner banner-danger" style="margin-top:12px">${icon("alert", 15)}
              <div class="grow">${text}</div></div>`;

export function qrBody() {
    const libs = state.libs || {};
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
                ${state.error ? errorBanner(`Mã hoá thất bại: ${state.error}`) : ""}
            </div>
        </div>`;
}

/* --------------------------------- Wiring --------------------------------- */

/** Quên mọi thứ đã nạp để nút Tải lại còn làm được việc thật. */
export function resetQr() {
    state.libs = null;
    state.grid = null;
    state.error = "";
}

export function wireQr(ctx, actions = {}) {
    const root = ctx.content;
    root.onclick = async (event) => {
        const el = event.target.closest("[data-act]");
        if (!el) return;
        const act = el.dataset.act;
        if (act === "svc-back") return actions.back?.();
        if (act === "qr-reload") {
            resetQr();
            return ctx.reload({ transition: "none" });
        }
    };
    paintProbe(root);
}

function paintProbe(root) {
    const canvas = root.querySelector(".qr-probe-canvas");
    const note = root.querySelector('[data-role="probe-note"]');
    const chip = root.querySelector('[data-role="probe-chip"]');
    if (!canvas || !note || !chip) return;
    if (!state.grid) {
        note.textContent = state.error || "Chưa có ma trận để vẽ.";
        chip.textContent = "Chưa đạt";
        chip.className = "chip chip-danger";
        return;
    }
    try {
        const cell = Math.max(4, Math.round(320 / (state.grid.length + 8)));
        const { size, g } = paintGrid(canvas, state.grid, cell, 4);
        const hit = decode(g.getImageData(0, 0, size, size).data, size, size, "attemptBoth");
        const got = hit?.data || "";
        const same = got.normalize("NFC") === PROBE.normalize("NFC");
        note.textContent = same
            ? `${state.grid.length} ô · v${hit.version} · ảnh ${size}px · đọc lại: ${got}`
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
