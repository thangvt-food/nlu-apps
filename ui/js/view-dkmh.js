/* ==========================================================================
   view-dkmh.js — đăng ký môn học: trạng thái cửa sổ đăng ký, danh sách đã
   ghi danh và nhóm tổ đang mở kèm sĩ số. Bản này chỉ đọc — thao tác ghi
   (w-xulydkmhsinhvien) cố tình chưa mở để tránh ghi nhầm lên cổng đào tạo.
   ========================================================================== */
import { fetchRegistration, data, remember } from "./api.js";
import { toast } from "./ui.js";
import { html, icon, number, pct } from "./util.js";

const view = { loading: true, error: "", query: "", filter: "all" };

export default {
    id: "dang-ky-mon",
    label: "Đăng ký môn",
    icon: "book",
    title: "Đăng ký môn học",
    async render(ctx) {
        if (!ctx.session.demo && (view.loading || !data.registration)) await load(ctx);
        const payload = data.registration || {};
        const student = payload.student || {};
        const sections = payload.sections || {};
        const nameByCode = new Map(
            (sections.ds_mon_hoc || [])
                .filter((mon) => mon.ma && mon.ten)
                .map((mon) => [String(mon.ma), String(mon.ten)]),
        );
        const rows = (sections.ds_nhom_to || []).map((row) => normalize(row, nameByCode));
        const registered = (payload.registered?.ds_kqdkmh || []).map((item) => normalizeResult(item, nameByCode));

        const term = hocKyLabel(sections.hoc_ky_dang_ky);
        ctx.subtitle = term ? `${term} · ${rows.length} nhóm tổ` : "";

        if (view.error && !rows.length && !registered.length) {
            return html`<div class="card"><div class="empty">
                ${icon("alert", 26)}<h4>Chưa lấy được dữ liệu đăng ký</h4><div>${view.error}</div>
                <button class="btn btn-primary" data-act="retry">${icon("refresh", 15)}Thử lại</button>
            </div></div>`;
        }

        const open = truthy(sections.trong_thoi_gian_dang_ky);
        const credits = registered.reduce((sum, item) => sum + item.so_tc, 0);
        const fee = registered.reduce((sum, item) => sum + item.hoc_phi, 0);
        const chosen = new Set(registered.map((item) => item.id_to_hoc));

        return html`
            <div class="banner ${open ? "banner-ok" : "banner-danger"}" style="margin-bottom:12px">
                ${icon(open ? "check" : "alert", 15)}
                <div>
                    <b>${open ? "Đang trong thời gian đăng ký" : "Ngoài thời gian đăng ký"}</b>
                    ${sections.dien_giai_enable_chung ? html`<div class="muted" style="font-size:11.5px">${sections.dien_giai_enable_chung}</div>` : ""}
                </div>
            </div>

            <div class="grid grid-2">
                <div class="card">
                    <div class="card-head">${icon("user", 15)}<h3>Sinh viên</h3></div>
                    <div class="card-body">
                        <div class="kv">
                            <dt>MSSV</dt><dd class="num">${student.ma_sv || ctx.session.username || "--"}</dd>
                            <dt>Họ tên</dt><dd>${student.ten_day_du || ctx.session.name || "--"}</dd>
                            <dt>Lớp</dt><dd>${student.lop || "--"}</dd>
                            <dt>Ngành</dt><dd>${student.nganh || student.khoa || "--"}</dd>
                            <dt>Email</dt><dd>${student.email || "--"}</dd>
                        </div>
                    </div>
                </div>
                <div class="card">
                    <div class="card-head">${icon("check", 15)}<h3>Đã ghi danh</h3>
                        <span class="right chip chip-tint">${registered.length} môn</span></div>
                    <div class="grid grid-3 card-body" style="gap:10px">
                        ${mini("Tổng tín chỉ", credits)}
                        ${mini("Học phí tạm tính", fee ? formatVnd(fee) : "--")}
                        ${mini("Nhóm còn chỗ", rows.filter((r) => r.con_cho > 0).length)}
                    </div>
                    ${registered.length
                        ? html`<div class="list">${registered.slice(0, 8).map((item) => html`
                              <div class="row">
                                  <div class="grow">
                                      <div class="t1">${item.ten_mon}</div>
                                      <div class="t2">${item.nhom_to ? `Nhóm ${item.nhom_to}` : ""}${item.lop ? ` · ${item.lop}` : ""}</div>
                                  </div>
                                  <span class="chip num">${item.so_tc} TC</span>
                              </div>`)}</div>`
                        : html`<div class="empty" style="padding:22px">Chưa ghi danh môn nào trong học kỳ này.</div>`}
                </div>
            </div>

            <div class="card" style="margin-top:12px">
                <div class="card-head">
                    ${icon("list", 15)}<h3>Nhóm tổ đang mở</h3>
                    <div class="right">
                        <input class="input" data-act="search" placeholder="Tìm môn, nhóm, phòng…" value="${view.query}" style="width:210px" />
                    </div>
                </div>
                <div class="filter-row">
                    ${[
                        ["all", "Tất cả"],
                        ["open", "Còn chỗ"],
                        ["mine", "Đã ghi danh"],
                        ["class", "Cùng lớp"],
                    ].map(([key, label]) =>
                        html`<button class="fbtn" data-act="filter" data-filter="${key}" data-active="${view.filter === key ? "1" : ""}">${label}</button>`,
                    )}
                    <span class="muted" style="margin-left:auto;font-size:11.5px">${chosen.size} nhóm đã chọn</span>
                </div>
                ${table(rows, chosen, student.lop)}
            </div>

            <div class="muted" style="margin-top:11px;font-size:11.5px;display:flex;gap:6px;align-items:center">
                ${icon("info", 14)} Bản demo chỉ tra cứu. Ghi đăng ký cần cổng mở và xác nhận tường minh trước khi gửi.
            </div>`;
    },
    wire(ctx) {
        const root = ctx.content;
        root.onclick = (event) => {
            const filter = event.target.closest("[data-act='filter']");
            if (filter) {
                view.filter = filter.dataset.filter;
                ctx.reload();
                return;
            }
            if (event.target.closest("[data-act='retry']")) {
                view.loading = true;
                ctx.reload(true);
            }
        };
        const search = root.querySelector("[data-act='search']");
        if (search) {
            search.oninput = () => {
                view.query = search.value;
                applyFilter(root);
            };
            search.onkeydown = (event) => {
                if (event.key === "Escape") {
                    search.value = "";
                    view.query = "";
                    ctx.reload();
                }
            };
        }
    },
};

async function load(ctx) {
    try {
        view.error = "";
        remember("registration", await fetchRegistration());
    } catch (error) {
        view.error = error.message;
        if (error.code === "no_session" || error.code === "expired") ctx.openLogin(error.message);
        else toast(error.message, "danger", 4200);
    } finally {
        view.loading = false;
    }
}

function normalize(row, nameByCode) {
    const slDk = number(row.sl_dk);
    const slCp = number(row.sl_cp);
    const maMon = String(row.ma_mon || "");
    const lop = String(row.lop || "").trim();
    return {
        ...row,
        id_to_hoc: String(row.id_to_hoc || ""),
        ma_mon: maMon,
        ten_mon: row.ten_mon || nameByCode.get(maMon) || "",
        ds_lop: Array.isArray(row.ds_lop) && row.ds_lop.length ? row.ds_lop.map(String) : lop ? [lop] : [],
        tkb: tkbText(row.tkb),
        so_tc: number(row.so_tc),
        sl_dk: slDk,
        sl_cp: slCp,
        con_cho: Math.max(0, slCp - slDk),
        is_dk: truthy(row.is_dk),
    };
}

function normalizeResult(item, nameByCode) {
    const toHoc = item.to_hoc || {};
    const maMon = String(toHoc.ma_mon || "");
    return {
        id_to_hoc: String(toHoc.id_to_hoc || ""),
        ten_mon: toHoc.ten_mon || nameByCode.get(maMon) || maMon,
        nhom_to: toHoc.nhom_to || "",
        lop: toHoc.lop || "",
        so_tc: number(toHoc.so_tc),
        hoc_phi: number(item.hoc_phi_tam_tinh),
    };
}

/** API trả lịch dạng nhiều dòng ngăn bởi thẻ <hr/>. */
function tkbText(value) {
    return String(value || "")
        .split(/<hr\s*\/?>/i)
        .map((line) => line.trim())
        .filter(Boolean)
        .join(" · ");
}

function table(rows, chosen, studentClass) {
    const list = rows
        .filter((row) => matches(row, chosen, studentClass))
        .sort((a, b) => Number(b.con_cho > 0) - Number(a.con_cho > 0) || String(a.nhom_to).localeCompare(String(b.nhom_to)))
        .slice(0, 200);

    if (!list.length) {
        return html`<div class="empty" style="padding:26px">${icon("search", 22)}<h4>Không có nhóm nào khớp bộ lọc</h4></div>`;
    }

    return html`<div class="table-wrap">
        <table>
            <thead><tr>
                <th>Môn học</th><th style="width:86px">Nhóm/tổ</th><th style="width:120px">Lịch</th>
                <th class="r" style="width:50px">TC</th><th style="width:132px">Sĩ số</th><th class="r" style="width:70px">Còn</th>
            </tr></thead>
            <tbody>
                ${list.map((row) => html`<tr>
                    <td>
                        <div class="sub-name">${row.ten_mon || row.ma_mon}</div>
                        <div class="sub-sub">${row.ma_mon} · ${row.lop || ""}</div>
                    </td>
                    <td class="num">${row.nhom_to || "--"}${row.to ? `/${row.to}` : ""}</td>
                    <td class="muted">${row.tkb || "--"}</td>
                    <td class="r num">${row.so_tc || "--"}</td>
                    <td>
                        <div class="seats">
                            <div class="bar"><i style="width:${pct(row.sl_dk, row.sl_cp)}%"></i></div>
                            <span class="num">${row.sl_dk}/${row.sl_cp}</span>
                        </div>
                    </td>
                    <td class="r">
                        ${row.is_dk || chosen.has(row.id_to_hoc)
                            ? html`<span class="chip chip-ok">Đã đăng ký</span>`
                            : row.con_cho > 0
                              ? html`<b class="num">${row.con_cho}</b>`
                              : html`<span class="chip chip-danger">Hết</span>`}
                    </td>
                </tr>`)}
            </tbody>
        </table>
    </div>`;
}

function matches(row, chosen, studentClass) {
    const query = view.query.trim().toLowerCase();
    if (query) {
        const hay = `${row.ten_mon} ${row.ma_mon} ${row.nhom_to} ${row.tkb}`.toLowerCase();
        if (!hay.includes(query)) return false;
    }
    if (view.filter === "open") return row.con_cho > 0;
    if (view.filter === "mine") return row.is_dk || chosen.has(row.id_to_hoc);
    if (view.filter === "class") {
        const target = String(studentClass || "").trim().toLowerCase();
        return Boolean(target) && row.ds_lop.some((name) => String(name).trim().toLowerCase() === target);
    }
    return true;
}

/** Lọc lại tại chỗ để gõ tìm kiếm không phải chờ render lại cả trang. */
function applyFilter(root) {
    const query = view.query.trim().toLowerCase();
    for (const tr of root.querySelectorAll("tbody tr")) {
        tr.hidden = query ? !tr.textContent.toLowerCase().includes(query) : false;
    }
}

function mini(label, value) {
    return html`<div class="mini">
        <span>${label}</span><b class="num">${value}</b>
    </div>`;
}

const truthy = (value) => value === true || value === 1 || value === "1" || value === "true";

/** Cổng thật trả sẵn "Học kỳ 2 - Năm học ..."; dữ liệu cũ chỉ trả mã số. */
const hocKyLabel = (value) => {
    const text = String(value || "").trim();
    if (!text) return "";
    return /^\d+$/.test(text) ? `Học kỳ ${text}` : text;
};

const formatVnd = (value) =>
    new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Math.round(value)) + " ₫";
