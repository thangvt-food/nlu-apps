/* ==========================================================================
   view-services.js — Dịch vụ sinh viên (NLS): hub chung cho các tiện ích.
   - Công khai: Việc làm, Đồ thất lạc, GPLX 2 bánh (port native, không cần login).
   - Cần phiên NLS Online (Google): Nhà trọ, Giấy xác nhận, Cập nhật thông tin,
     Lịch sử đăng ký → mở cửa sổ NLS ngay trong app để giữ cookie đăng nhập.
   ========================================================================== */
import { nlsFetch, openExternal, openNlsWindow } from "./api.js";
import { openSheet, toast } from "./ui.js";
import { html, icon } from "./util.js";
import { ensureQr, qrBody, wireQr } from "./view-qr.js";

const NLS = "https://nlsonline.hcmuaf.edu.vn";
const VIECLAM = "https://vieclam.hcmuaf.edu.vn";
const GPLX_ORIGIN = "https://nls.hcmuaf.edu.vn";
const GPLX_PATH = "/contents.php?ids=43718&ur=nls&lng=vn&title=dang-ky-thi-giay-phep-lai-xe-2-banh";
const TYPE_FILTERS = ["Tất cả", "Thực tập", "Toàn thời gian", "Bán thời gian"];

const SERVICES = [
    { key: "nhatro", title: "Nhà trọ", desc: "Giá, phòng trống, SĐT, chi tiết", icon: "pin", kind: "nls", path: "/nhatro/danhsach" },
    { key: "giay", title: "Giấy xác nhận", desc: "Xác nhận SV, vay vốn, hoãn NVQS", icon: "doc", kind: "nls", path: "/dangky/giayxacnhan" },
    { key: "capnhat", title: "Cập nhật thông tin", desc: "Họ tên, CCCD, hộ khẩu, liên hệ", icon: "user", kind: "nls", path: "/nguoidung/capnhatthongtin" },
    { key: "lichsu", title: "Lịch sử đăng ký", desc: "Phiếu đã nộp, mã biên nhận", icon: "clock", kind: "nls", path: "/dangky/lichsu" },
    { key: "vieclam", title: "Việc làm", desc: "Thực tập, part-time, tuyển dụng", icon: "briefcase", kind: "internal", sub: "viec-lam" },
    { key: "thatlac", title: "Đồ thất lạc", desc: "CCCD, thẻ SV, ví, chìa khóa đang giữ", icon: "search", kind: "internal", sub: "that-lac" },
    { key: "gplx", title: "Thi GPLX 2 bánh", desc: "Thông báo đợt thi, hồ sơ, lịch sát hạch", icon: "exam", kind: "internal", sub: "gplx" },
    { key: "qr", title: "Mã QR", desc: "Quét ảnh kéo-thả / dán · tạo QR nghệ thuật", icon: "qr", kind: "internal", sub: "qr", badge: "Offline" },
    { key: "dhnn", title: "Định hướng nghề nghiệp", desc: "Trắc nghiệm, tư vấn chọn ngành", icon: "spark", kind: "external", url: "https://dhnn.nlu.edu.vn/" },
];

const sv = {
    sub: "home",
    vl: { loaded: false, loading: false, error: "", items: [], pages: [], page: "/tintuyendung/danhsach", query: "", type: "Tất cả", searched: false },
    dtl: { loaded: false, loading: false, error: "", rows: [], pages: [], page: "/dtl/", query: "", onlyPending: true },
    gplx: { loaded: false, loading: false, error: "", html: "" },
};

export default {
    id: "dich-vu",
    label: "Dịch vụ",
    icon: "life",
    title: "Dịch vụ sinh viên",
    async render(ctx) {
        if (sv.sub === "viec-lam") {
            ctx.subtitle = "Việc làm · vieclam.hcmuaf.edu.vn";
            await ensureVieclam(ctx);
            return subShell("Việc làm", vieclamBody(ctx), ctx, { refresh: "vl-reload", external: `${VIECLAM}/tintuyendung/danhsach` });
        }
        if (sv.sub === "that-lac") {
            ctx.subtitle = "Đồ thất lạc · nlsonline.hcmuaf.edu.vn";
            await ensureDtl(ctx);
            return subShell("Đồ thất lạc", dtlBody(ctx), ctx, { refresh: "dtl-reload", external: `${NLS}/dtl/` });
        }
        if (sv.sub === "gplx") {
            ctx.subtitle = "Thi giấy phép lái xe 2 bánh · nls.hcmuaf.edu.vn";
            await ensureGplx();
            return subShell("GPLX 2 bánh", gplxBody(ctx), ctx, { refresh: "gplx-reload", external: GPLX_ORIGIN + GPLX_PATH });
        }
        if (sv.sub === "qr") {
            ctx.subtitle = "Mã QR · chạy ngoại tuyến, không gửi ảnh đi đâu";
            await ensureQr();
            return subShell("Mã QR", qrBody(), ctx, { refresh: "qr-reload" });
        }
        ctx.subtitle = "NLS Online · việc làm · đồ thất lạc · GPLX";
        return servicesHome();
    },
    wire(ctx) {
        // Màn QR tự giành toàn bộ sự kiện trên #content: app.js chỉ null hoá
        // onclick/onchange/oninput/onkeydown nên handler ở đây sẽ chồng lên nhau giữa các sub.
        if (sv.sub === "qr") {
            return wireQr(ctx, {
                back: () => {
                    sv.sub = "home";
                    return ctx.reload();
                },
            });
        }
        const root = ctx.content;
        root.onclick = async (event) => {
            const element = event.target.closest("[data-act]");
            if (!element) return;
            const act = element.dataset.act;
            if (act === "svc-open") {
                const kind = element.dataset.kind;
                try {
                    if (kind === "nls") await openNlsWindow(element.dataset.path || null);
                    else if (kind === "external") await openExternal(element.dataset.url);
                    else if (kind === "internal") {
                        sv.sub = element.dataset.sub;
                        await ctx.reload();
                    }
                } catch (error) {
                    showError(error);
                }
                return;
            }
            if (act === "nls-window") {
                try {
                    await openNlsWindow(element.dataset.path || null);
                } catch (error) {
                    showError(error);
                }
                return;
            }
            if (act === "svc-back") {
                sv.sub = "home";
                return ctx.reload();
            }
            if (act === "svc-external") {
                try {
                    await openExternal(element.dataset.url);
                } catch (error) {
                    showError(error);
                }
                return;
            }
            if (act === "vl-reload") {
                sv.vl.loaded = false;
                sv.vl.searched = false;
                sv.vl.query = "";
                return ctx.reload({ transition: "none" });
            }
            if (act === "vl-search") {
                const input = root.querySelector("[data-field='vl-query']");
                sv.vl.query = input?.value.trim() || "";
                sv.vl.page = sv.vl.query ? "search" : "/tintuyendung/danhsach";
                sv.vl.searched = Boolean(sv.vl.query);
                sv.vl.loaded = false;
                return ctx.reload({ transition: "none" });
            }
            if (act === "vl-type") {
                sv.vl.type = element.dataset.type;
                return ctx.reload({ transition: "none" });
            }
            if (act === "vl-page") {
                sv.vl.page = element.dataset.path;
                sv.vl.searched = false;
                sv.vl.loaded = false;
                return ctx.reload({ transition: "none" });
            }
            if (act === "vl-open") return openVieclamDetail(element.dataset.id);
            if (act === "dtl-reload") {
                sv.dtl.loaded = false;
                return ctx.reload({ transition: "none" });
            }
            if (act === "dtl-page") {
                sv.dtl.page = element.dataset.path;
                sv.dtl.loaded = false;
                return ctx.reload({ transition: "none" });
            }
            if (act === "dtl-pending") {
                sv.dtl.onlyPending = !sv.dtl.onlyPending;
                return ctx.reload({ transition: "none" });
            }
            if (act === "gplx-reload") {
                sv.gplx.loaded = false;
                return ctx.reload({ transition: "none" });
            }
        };
        root.oninput = (event) => {
            const target = event.target;
            if (target.dataset.field === "vl-query") sv.vl.query = target.value;
            if (target.dataset.field === "dtl-query") {
                sv.dtl.query = target.value;
                filterDtlRows(root, target.value);
            }
        };
        root.onkeydown = (event) => {
            if (event.key === "Enter" && event.target.dataset.field === "vl-query") {
                root.querySelector("[data-act='vl-search']")?.click();
            }
        };
    },
};

function showError(error) {
    toast(error?.message || "Thao tác thất bại.", "danger", 4200);
}

function servicesHome() {
    return html`
        <div class="banner" style="margin-bottom:14px">
            ${icon("life", 15)}
            <div class="grow">
                <b>NLS Online</b> (cổng dịch vụ một cửa) cần đăng nhập Google bằng email sinh viên. Các mục đánh dấu <b>NLS</b> sẽ mở cửa sổ NLS ngay trong app và giữ phiên đăng nhập cho các lần sau.
            </div>
            <button class="btn btn-sm" data-act="nls-window">${icon("key", 14)}Mở NLS Online</button>
        </div>
        <div class="svc-grid">
            ${SERVICES.map(
                (item) => html`<button class="svc-card" data-act="svc-open" data-kind="${item.kind}" data-sub="${item.sub || ""}"
                    data-path="${item.path || ""}" data-url="${item.url || ""}">
                    <span class="svc-icon">${icon(item.icon, 22)}</span>
                    <span class="svc-text">
                        <b>${item.title}</b>
                        <i>${item.desc}</i>
                    </span>
                    <span class="chip ${item.kind === "nls" ? "chip-tint" : "chip-ok"}">${item.badge || (item.kind === "nls" ? "NLS" : item.kind === "external" ? "Ngoài" : "Công khai")}</span>
                </button>`,
            )}
        </div>
        <div class="muted" style="margin-top:14px;font-size:12px;line-height:1.5">
            Nguồn dữ liệu: nlsonline.hcmuaf.edu.vn · vieclam.hcmuaf.edu.vn · nls.hcmuaf.edu.vn.
            Liên hệ hỗ trợ người học: hotro.nguoihoc@hcmuaf.edu.vn — 028.3897.4560.
        </div>`;
}

function subShell(title, body, ctx, actions) {
    return html`
        <div class="tkb-toolbar">
            <button class="btn" data-act="svc-back">${icon("chevronL", 15)}Dịch vụ</button>
            <div class="week-label" style="align-items:flex-start;min-width:0;padding-left:6px">
                <b style="font-size:15px">${title}</b>
                <span class="muted" style="font-size:11.5px">${ctx.subtitle || ""}</span>
            </div>
            <div class="spacer"></div>
            <button class="btn btn-sm" data-act="${actions.refresh}">${icon("refresh", 14)}Tải lại</button>
            ${actions.external
                ? html`<button class="btn btn-sm" data-act="svc-external" data-url="${actions.external}">${icon("life", 14)}Mở bản gốc</button>`
                : ""}
        </div>
        ${body}`;
}

/* ------------------------------- Việc làm ------------------------------- */

async function ensureVieclam(ctx) {
    const vl = sv.vl;
    if (vl.loaded || vl.loading) return;
    vl.loading = true;
    try {
        let res;
        if (vl.searched && vl.query) {
            res = await nlsFetch(VIECLAM, "/tintuyendung/timkiem", "POST", { keyword: vl.query });
        } else {
            res = await nlsFetch(VIECLAM, vl.page || "/tintuyendung/danhsach", "GET");
        }
        const parsed = parseVieclamList(res?.body || "");
        vl.items = parsed.items;
        vl.pages = vl.searched ? [] : parsed.pages;
        vl.error = "";
        vl.loaded = true;
    } catch (error) {
        vl.error = error.message || "Không tải được tin tuyển dụng.";
        vl.loaded = true;
    } finally {
        vl.loading = false;
    }
}

function vieclamBody() {
    const vl = sv.vl;
    if (vl.error && !vl.items.length) {
        return html`<div class="card"><div class="empty">${icon("alert", 26)}<h4>Không tải được tin tuyển dụng</h4>
            <div>${vl.error}</div>
            <button class="btn btn-primary" data-act="vl-reload">${icon("refresh", 15)}Thử lại</button>
        </div></div>`;
    }
    const filtered = vl.type === "Tất cả" ? vl.items : vl.items.filter((item) => item.type === vl.type);
    return html`
        <div class="filter-row" style="padding:0 0 12px">
            <input class="input" data-field="vl-query" placeholder="Vị trí, môn học, kỹ năng, từ khoá…" value="${vl.query}" style="flex:1;min-width:200px;max-width:420px" />
            <button class="btn btn-primary" data-act="vl-search">${icon("search", 15)}Tìm</button>
            <div class="spacer"></div>
            <div class="segmented">
                ${TYPE_FILTERS.map((type) => html`<button data-act="vl-type" data-type="${type}" data-active="${vl.type === type ? "1" : ""}">${type}</button>`)}
            </div>
        </div>
        ${filtered.length
            ? html`<div class="card"><div class="card-head">${icon("briefcase", 15)}<h3>${vl.searched ? `Kết quả cho “${vl.query}”` : "Tin tuyển dụng"}</h3>
                  <span class="right chip">${filtered.length} tin</span></div>
                  <div class="list">
                      ${filtered.map((item) => html`<div class="row" data-clickable="1" data-act="vl-open" data-id="${item.id}">
                          <div class="grow">
                              <div class="t1" style="white-space:normal">${item.title}</div>
                              <div class="t2" style="white-space:normal">${[item.location, item.type].filter(Boolean).join(" · ") || "Xem chi tiết"}</div>
                          </div>
                          <span class="chip">${icon("chevronR", 12)}</span>
                      </div>`)}
                  </div>
              </div>`
            : html`<div class="card"><div class="empty">${icon("briefcase", 24)}<h4>Không có tin nào phù hợp</h4>
                  <div>Đổi từ khoá hoặc chọn loại công việc khác.</div></div></div>`}
        ${!vl.searched && vl.pages.length
            ? html`<div class="filter-row" style="padding:12px 0 0">
                  ${["/tintuyendung/danhsach", ...vl.pages]
                      .filter((value, index, array) => array.indexOf(value) === index)
                      .slice(0, 6)
                      .map((path) => html`<button class="fbtn" data-act="vl-page" data-path="${path}" data-active="${vl.page === path ? "1" : ""}">
                          ${path === "/tintuyendung/danhsach" ? "Mới nhất" : "Xem thêm"}
                      </button>`)}
              </div>`
            : ""}
        <div class="muted" style="margin-top:12px;font-size:12px">Nguồn: vieclam.hcmuaf.edu.vn</div>`;
}

async function openVieclamDetail(id) {
    const url = `${VIECLAM}/tintuyendung/chitiet/${id}`;
    openSheet("Tin tuyển dụng", "Đang tải…", html`<div class="empty">Đang tải chi tiết…</div>`);
    try {
        const res = await nlsFetch(VIECLAM, `/tintuyendung/chitiet/${id}`, "GET");
        const detail = parseVieclamDetail(res?.body || "");
        openSheet(
            detail.title || "Tin tuyển dụng",
            [detail.meta[0], detail.meta[1]].filter(Boolean).join(" · ") || "vieclam.hcmuaf.edu.vn",
            html`
                ${detail.meta.length ? html`<div class="meta-chips">${detail.meta.map((line) => html`<span class="chip">${line}</span>`)}</div>` : ""}
                <div class="rich-html" style="margin-top:12px">${safeHtml(detail.html)}</div>
                <div style="margin-top:16px;display:flex;justify-content:flex-end">
                    <a class="btn btn-primary" data-external href="${url}">${icon("life", 15)}Mở bản gốc</a>
                </div>`,
        );
    } catch (error) {
        openSheet("Tin tuyển dụng", "Lỗi tải chi tiết", html`<div class="banner banner-danger">${icon("alert", 15)}${error.message}</div>`);
    }
}

/* ------------------------------ Đồ thất lạc ------------------------------ */

async function ensureDtl(ctx) {
    const dtl = sv.dtl;
    if (dtl.loaded || dtl.loading) return;
    dtl.loading = true;
    try {
        const res = await nlsFetch(NLS, dtl.page || "/dtl/", "GET");
        const parsed = parseDtlList(res?.body || "");
        dtl.rows = parsed.rows;
        dtl.pages = parsed.pages;
        dtl.error = "";
    } catch (error) {
        dtl.error = error.message || "Không tải được danh sách đồ thất lạc.";
    } finally {
        dtl.loading = false;
        dtl.loaded = true;
    }
}

function dtlBody(ctx) {
    const dtl = sv.dtl;
    if (dtl.error && !dtl.rows.length) {
        return html`<div class="card"><div class="empty">${icon("alert", 26)}<h4>Không tải được đồ thất lạc</h4>
            <div>${dtl.error}</div>
            <button class="btn btn-primary" data-act="dtl-reload">${icon("refresh", 15)}Thử lại</button>
        </div></div>`;
    }
    const needle = dtl.query.trim().toLowerCase();
    const filtered = dtl.rows.filter((row) => {
        if (dtl.onlyPending && row.datra) return false;
        if (!needle) return true;
        return `${row.ten} ${row.maso} ${row.noitra}`.toLowerCase().includes(needle);
    });
    return html`
        <div class="banner" style="margin-bottom:12px">${icon("info", 15)}
            <div class="grow">CCCD, thẻ sinh viên, ví, chìa khóa đang được giữ tại thư viện hoặc Phòng Hỗ trợ người học. Nhận đồ tại quầy, đối chiếu mã số.</div>
        </div>
        <div class="filter-row" style="padding:0 0 12px">
            <input class="input" data-field="dtl-query" placeholder="Tên, mã số (LF-SV-…), nơi trả…" value="${dtl.query}" style="flex:1;min-width:200px;max-width:420px" />
            <button class="fbtn" data-act="dtl-pending" data-active="${dtl.onlyPending ? "1" : ""}" style="height:40px">Chưa trả</button>
        </div>
        ${filtered.length
            ? html`<div class="card"><div class="card-head">${icon("search", 15)}<h3>Đồ đang giữ</h3>
                  <span class="right chip">${filtered.length} món</span></div>
                  <div class="list">
                      ${filtered.map((row) => html`<div class="row">
                          <div class="grow">
                              <div class="t1">${row.ten || "(chưa rõ vật dụng)"}</div>
                              <div class="t2"><span class="num">${row.maso}</span> · ${row.noitra}</div>
                          </div>
                          <span class="chip ${row.datra ? "chip-ok" : "chip-warn"}">${row.datra ? "Đã trả" : "Chưa trả"}</span>
                      </div>`)}
                  </div>
              </div>`
            : html`<div class="card"><div class="empty">${icon("search", 24)}<h4>Không tìm thấy món nào phù hợp</h4>
                  <div>Thử đổi từ khoá hoặc tắt bộ lọc Chưa trả.</div></div></div>`}
        ${dtl.pages.length
            ? html`<div class="filter-row" style="padding:12px 0 0">
                  ${["/dtl/", ...dtl.pages]
                      .filter((value, index, array) => array.indexOf(value) === index)
                      .slice(0, 8)
                      .map((path) => html`<button class="fbtn" data-act="dtl-page" data-path="${path}" data-active="${dtl.page === path ? "1" : ""}">
                          ${path === "/dtl/" ? "Mới nhất" : "Xem thêm"}
                      </button>`)}
              </div>`
            : ""}
        <div class="muted" style="margin-top:12px;font-size:12px">Nguồn: nlsonline.hcmuaf.edu.vn/dtl · hotro.nguoihoc@hcmuaf.edu.vn — 028.3897.4560</div>`;
}

function filterDtlRows(root, value) {
    const query = String(value || "").trim().toLowerCase();
    for (const row of root.querySelectorAll(".list .row")) {
        row.hidden = query ? !row.textContent.toLowerCase().includes(query) : false;
    }
}

/* --------------------------------- GPLX --------------------------------- */

async function ensureGplx() {
    const g = sv.gplx;
    if (g.loaded || g.loading) return;
    g.loading = true;
    try {
        const res = await nlsFetch(GPLX_ORIGIN, GPLX_PATH, "GET");
        g.html = extractMainContent(res?.body || "", GPLX_ORIGIN);
        g.error = "";
    } catch (error) {
        g.error = error.message || "Không tải được thông báo GPLX.";
    } finally {
        g.loading = false;
        g.loaded = true;
    }
}

function gplxBody() {
    const g = sv.gplx;
    if (g.error && !g.html) {
        return html`<div class="card"><div class="empty">${icon("alert", 26)}<h4>Không tải được thông báo</h4>
            <div>${g.error}</div>
            <button class="btn btn-primary" data-act="gplx-reload">${icon("refresh", 15)}Thử lại</button>
        </div></div>`;
    }
    if (!g.html.trim()) {
        return html`<div class="card"><div class="empty">${icon("doc", 24)}<h4>Chưa có thông báo đợt thi</h4></div></div>`;
    }
    return html`<div class="card"><div class="card-body">
        <div class="rich-html">${safeHtml(g.html)}</div>
    </div></div>`;
}

/* ------------------------------- Parser HTML ------------------------------- */

const safeHtml = (value) => ({ __html: String(value || "") });

function cleanHtml(raw, origin) {
    const doc = new DOMParser().parseFromString(raw || "", "text/html");
    doc.querySelectorAll("script, style, iframe, object, embed, link, meta, form, input, button, select, textarea").forEach((node) => node.remove());
    doc.querySelectorAll("*").forEach((element) => {
        for (const attr of [...element.attributes]) {
            const name = attr.name.toLowerCase();
            if (name.startsWith("on") || name === "srcdoc") element.removeAttribute(attr.name);
            else if ((name === "href" || name === "src") && /^\s*javascript:/i.test(attr.value)) element.removeAttribute(attr.name);
        }
    });
    doc.querySelectorAll("a[href]").forEach((link) => {
        const href = link.getAttribute("href") || "";
        if (href.startsWith("/")) link.setAttribute("href", origin + href);
        else if (!/^https?:\/\//i.test(href) && !href.startsWith("#")) link.setAttribute("href", origin + "/" + href);
    });
    doc.querySelectorAll("img[src]").forEach((img) => {
        const src = img.getAttribute("src") || "";
        if (src.startsWith("/")) img.setAttribute("src", origin + src);
        img.setAttribute("loading", "lazy");
    });
    return doc.body.innerHTML;
}

function extractMainContent(raw, origin) {
    const doc = new DOMParser().parseFromString(raw || "", "text/html");
    doc.querySelectorAll("script, style, nav, header, footer, aside, iframe").forEach((node) => node.remove());
    doc.querySelectorAll(".main-header, .main-sidebar, .main-footer, .sidebar, .navbar, .breadcrumb, #titlebar").forEach((node) => node.remove());
    const root = doc.querySelector(".content-wrapper, .content, .container, .nlu-postcontent, article, main") || doc.body;
    if (!root) return "";
    return cleanHtml(root.innerHTML, origin);
}

function parseVieclamList(raw) {
    const doc = new DOMParser().parseFromString(raw || "", "text/html");
    const items = [];
    const pages = [];
    doc.querySelectorAll('a.utf-job-listing[href*="tintuyendung/chitiet/"]').forEach((link) => {
        const match = (link.getAttribute("href") || "").match(/chitiet\/(\d+)/);
        if (!match || items.some((item) => item.id === match[1])) return;
        const title = (link.querySelector(".utf-job-listing-title")?.textContent || "").replace(/\s+/g, " ").trim();
        if (!title) return;
        const parts = [...link.querySelectorAll(".utf-job-listing-footer li")]
            .map((li) => (li.textContent || "").replace(/\s+/g, " ").trim())
            .filter(Boolean);
        items.push({
            id: match[1],
            title,
            location: parts[0] || "",
            type: parts[1] || "",
            logo: link.querySelector("img")?.getAttribute("src") || "",
        });
    });
    doc.querySelectorAll('a[href*="tintuyendung/danhsach"]').forEach((link) => {
        const match = (link.getAttribute("href") || "").match(/danhsach(\/\d+)?/);
        if (!match) return;
        const path = "/tintuyendung/danhsach" + (match[1] || "");
        if (!pages.includes(path)) pages.push(path);
    });
    return { items, pages };
}

function parseVieclamDetail(raw) {
    const doc = new DOMParser().parseFromString(raw || "", "text/html");
    const section = doc.querySelector(".utf-single-page-section-aera");
    const titleEl = section?.querySelector(".utf-boxed-list-headline-item h3") || doc.querySelector("h3");
    const title = (titleEl?.textContent || "").replace(/\s+/g, " ").trim();
    const metaRe = /^(Loại tuyển dụng|Địa điểm làm việc|Hạn nộp|Số lượng|Mức lương)\s*:/;
    const meta = [];
    if (section) {
        section.querySelectorAll("div").forEach((div) => {
            const text = (div.textContent || "").replace(/\s+/g, " ").trim();
            if (metaRe.test(text) && text.length < 200 && !meta.includes(text)) meta.push(text);
        });
        section.querySelector(".utf-boxed-list-headline-item")?.remove();
        section.querySelectorAll("div").forEach((div) => {
            const text = (div.textContent || "").replace(/\s+/g, " ").trim();
            if (metaRe.test(text) && text.length < 200) div.remove();
        });
    }
    const source = section || doc.body;
    return { title, meta, html: cleanHtml(source.innerHTML, VIECLAM) };
}

function parseDtlList(raw) {
    const doc = new DOMParser().parseFromString(raw || "", "text/html");
    const rows = [];
    const pages = [];
    const textOf = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();
    doc.querySelectorAll("table").forEach((table) => {
        const head = textOf(table.querySelector("thead") || table.querySelector("tr") || table);
        if (!/thất lạc|mã số/i.test(head)) return;
        table.querySelectorAll("tbody tr").forEach((tr) => {
            const tds = [...tr.querySelectorAll("td")];
            if (tds.length < 4) return;
            const values = tds.map(textOf);
            const [ten, maso, noitra, trangthai] = values;
            if (!maso && !ten) return;
            rows.push({ ten, maso, noitra, datra: /đã trả/i.test(trangthai) });
        });
    });
    doc.querySelectorAll('a[href*="dothatlac/danhsach"]').forEach((link) => {
        const href = (link.getAttribute("href") || "").trim();
        if (href.startsWith("/")) {
            if (!pages.includes(href)) pages.push(href);
            return;
        }
        try {
            const url = new URL(href);
            if (url.hostname === "nlsonline.hcmuaf.edu.vn") {
                const path = url.pathname + url.search;
                if (!pages.includes(path)) pages.push(path);
            }
        } catch {
            /* bỏ qua */
        }
    });
    return { rows, pages };
}
