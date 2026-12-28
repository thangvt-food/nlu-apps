/* ==========================================================================
   ui.js — toast, sheet trượt phải, modal hội thoại. Không phụ thuộc view.
   ========================================================================== */
import { $, html, icon, render, safe } from "./util.js";

let toastTimer = 0;

export function toast(message, tone = "", ms = 3200) {
    const host = $("#toasts");
    if (!host) return;
    const mark = tone === "ok" ? "check" : tone === "danger" ? "alert" : "info";
    render(
        host,
        html`<div class="toast" data-tone="${tone}">${icon(mark, 15)}<span>${message}</span></div>`,
    );
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        host.innerHTML = "";
    }, ms);
}

/** Toast hiển thị đường dẫn file dài dạng monospace. */
export function toastCode(lead, code, tone = "ok") {
    const host = $("#toasts");
    if (!host) return;
    render(
        host,
        html`<div class="toast" data-tone="${tone}">
            ${icon("check", 15)}<span>${lead}<code>${code}</code></span>
        </div>`,
    );
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        host.innerHTML = "";
    }, 5200);
}

export function openSheet(title, badge, body) {
    const backdrop = $("#sheet-backdrop");
    const sheet = $("#sheet");
    render(
        sheet,
        html`<div class="sheet-head">
                <div style="flex:1;min-width:0">
                    <h3>${title}</h3>
                    ${badge ? html`<div class="muted" style="font-size:11.5px;margin-top:2px">${badge}</div>` : ""}
                </div>
                <button class="btn btn-quiet btn-icon" data-sheet-close aria-label="Đóng">${icon("x", 18)}</button>
            </div>
            <div class="sheet-body">${body}</div>`,
    );
    backdrop.hidden = false;
    sheet.hidden = false;
    requestAnimationFrame(() => {
        backdrop.dataset.show = "1";
        sheet.dataset.show = "1";
    });
}

export function closeSheet() {
    const backdrop = $("#sheet-backdrop");
    const sheet = $("#sheet");
    delete backdrop.dataset.show;
    delete sheet.dataset.show;
    setTimeout(() => {
        if (!backdrop.dataset.show) {
            backdrop.hidden = true;
            sheet.hidden = true;
        }
    }, 210);
}

$("#sheet-backdrop")?.addEventListener("click", closeSheet);
$("#sheet")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-sheet-close]")) closeSheet();
});

/**
 * Modal dựng từ khai báo {title, desc, fields[], confirm, tone}.
 * Trả về Promise<values|null> — null khi người dùng huỷ.
 */
export function dialog(config) {
    return new Promise((resolve) => {
        const backdrop = $("#modal-backdrop");
        const modal = $("#modal");
        const fields = config.fields || [];
        render(
            modal,
            html`<div class="modal-head">
                    <h3>${config.title}</h3>
                    ${config.desc ? html`<p>${config.desc}</p>` : ""}
                </div>
                <div class="modal-body">
                    ${fields.map((f) =>
                        f.type === "checkbox"
                            ? html`<label class="check" for="mf-${f.name}">
                                  <input type="checkbox" id="mf-${f.name}" name="${f.name}" ${f.value ? safe("checked") : safe("")} />
                                  <span>${f.label}</span>
                              </label>`
                            : html`<div class="field">
                                  <label for="mf-${f.name}">${f.label}</label>
                                  <input
                                      class="input"
                                      id="mf-${f.name}"
                                      name="${f.name}"
                                      type="${f.type || "text"}"
                                      placeholder="${f.placeholder || ""}"
                                      autocomplete="off"
                                      spellcheck="false"
                                      value="${f.value || ""}"
                                  />
                                  ${f.hint ? html`<span class="muted" style="font-size:11px">${f.hint}</span>` : ""}
                              </div>`,
                    )}
                    ${config.body || safe("")}
                    ${config.error ? html`<div class="banner banner-danger">${icon("alert", 15)}${config.error}</div>` : ""}
                </div>
                <div class="modal-foot">
                    <button class="btn" data-modal="cancel">${config.cancel || "Huỷ"}</button>
                    <button class="btn ${config.tone === "danger" ? "" : "btn-primary"}" data-modal="ok">${config.confirm || "Đồng ý"}</button>
                </div>`,
        );
        backdrop.hidden = false;
        const first = modal.querySelector("input");
        first?.focus();

        const finish = (value) => {
            backdrop.hidden = true;
            modal.innerHTML = "";
            resolve(value);
        };
        const submit = () => {
            const values = {};
            for (const f of fields) {
                const el = modal.querySelector(`#mf-${f.name}`);
                values[f.name] = f.type === "checkbox" ? Boolean(el?.checked) : el?.value ?? "";
            }
            finish(values);
        };
        modal.onclick = (event) => {
            const action = event.target.closest("[data-modal]")?.dataset.modal;
            if (action === "cancel") finish(null);
            if (action === "ok") submit();
        };
        modal.onkeydown = (event) => {
            if (event.key === "Enter") submit();
            if (event.key === "Escape") finish(null);
        };
        backdrop.onclick = (event) => {
            if (event.target === backdrop) finish(null);
        };
    });
}

/** Hộp thoại xác nhận gọn (không có field nhập liệu), trả về true/false. */
export function confirmAction(config) {
    return dialog({ fields: [], cancel: config.cancel || "Huỷ", ...config }).then(Boolean);
}

/** Gắn ripple Material kiểu Android cho mọi phần tử tương tác (một lần cho cả app). */
export function initRipple() {
    const SELECTOR =
        ".btn, .icon-btn, .nav-item, .fbtn, .segmented button, .wk, .term-head, .row[data-clickable='1'], .exam, .tkb-slot";
    const spawn = (event) => {
        if (event.button !== 0) return;
        const host = event.target.closest?.(SELECTOR);
        if (!host) return;
        const rect = host.getBoundingClientRect();
        const size = Math.max(rect.width, rect.height) * 1.9;
        // WebKitGTK bắn cả pointerdown lẫn mousedown cho một lần bấm: thay cái cũ thay vì xếp chồng.
        host.querySelector(":scope > .m3-ripple")?.remove();
        const ripple = document.createElement("div");
        ripple.className = "m3-ripple";
        ripple.style.width = `${size}px`;
        ripple.style.height = `${size}px`;
        ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
        ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
        host.appendChild(ripple);
        const remove = () => ripple.remove();
        ripple.addEventListener("animationend", remove, { once: true });
        setTimeout(remove, 700);
    };
    document.addEventListener("pointerdown", spawn);
    document.addEventListener("mousedown", spawn);
}
