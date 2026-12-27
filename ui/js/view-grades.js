/* ==========================================================================
   view-grades.js — bảng điểm theo học kỳ, mở rộng được từng học kỳ,
   bấm vào một môn để xem các đầu điểm thành phần.
   ========================================================================== */
import { fetchGrades, data, remember } from "./api.js";
import { openSheet } from "./ui.js";
import { html, icon, gpaTone } from "./util.js";

const view = { open: {}, loading: true, error: "" };

export default {
    id: "bang-diem",
    label: "Bảng điểm",
    icon: "doc",
    title: "Bảng điểm",
    async render(ctx) {
        if (!ctx.session.demo && (view.loading || !data.grades)) await load(ctx);
        const terms = data.grades?.ds_diem_hocky || [];
        const tally = summarise(terms);

        ctx.subtitle = terms.length
            ? `${terms.length} học kỳ · ${tally.credits} tín chỉ đạt`
            : view.error || "";

        if (view.error && !terms.length) {
            return html`<div class="card"><div class="empty">
                ${icon("alert", 26)}<h4>Chưa lấy được bảng điểm</h4><div>${view.error}</div>
                <button class="btn btn-primary" data-act="retry">${icon("refresh", 15)}Thử lại</button>
            </div></div>`;
        }
        if (!terms.length) {
            return html`<div class="card"><div class="empty">${icon("doc", 26)}<h4>Chưa có học kỳ nào có điểm</h4></div></div>`;
        }

        return html`
            ${data.grades.source === "cache"
                ? html`<div class="banner" style="margin-bottom:11px">${icon("info", 15)}Đang xem bản lưu — ${data.grades.stale_message}</div>`
                : ""}
            <div class="grid grid-4" style="margin-bottom:12px">
                ${stat("Tích luỹ (thang 10)", tally.gpa10, "Điểm trung bình toàn khoá")}
                ${stat("Tích luỹ (thang 4)", tally.gpa4, "")}
                ${stat("Tín chỉ đạt", tally.credits, `${terms.length} học kỳ đã có điểm`)}
                ${stat("Xếp loại gần nhất", tally.rank, tally.term || "", tally.rank === "--" ? "muted" : "ok")}
            </div>
            <div class="card">
                <div class="card-head">${icon("doc", 15)}<h3>Điểm theo học kỳ</h3>
                    <span class="right muted" style="font-size:11.5px">Bấm vào một môn để xem đầu điểm</span>
                </div>
                ${terms.map((term) => termBlock(term))}
            </div>`;
    },
    wire(ctx) {
        const root = ctx.content;
        root.onclick = (event) => {
            if (event.target.closest("[data-act='retry']")) {
                view.loading = true;
                ctx.reload(true);
                return;
            }
            const row = event.target.closest("[data-subject]");
            if (row) {
                const found = findSubject(row.dataset.subject);
                if (found) openSubject(found.subject, found.term);
                return;
            }
            const head = event.target.closest("[data-term]");
            if (head) {
                view.open[head.dataset.term] = !view.open[head.dataset.term];
                ctx.reload();
            }
        };
    },
};

/** `data-subject` mang "hocKy::index" nên không phụ thuộc thứ tự render. */
function findSubject(key) {
    const [hocKy, index] = String(key).split("::");
    const term = terms().find((item) => String(item.hoc_ky) === hocKy);
    const subject = term?.ds_diem_mon_hoc?.[Number(index)];
    return subject ? { subject, term } : null;
}

const terms = () => data.grades?.ds_diem_hocky || [];

async function load(ctx) {
    try {
        view.error = "";
        remember("grades", await fetchGrades());
        const list = data.grades?.ds_diem_hocky || [];
        if (list.length && view.open[list[0].hoc_ky] === undefined) view.open[list[0].hoc_ky] = true;
    } catch (error) {
        view.error = error.message;
        if (error.code === "no_session" || error.code === "expired") ctx.openLogin(error.message);
    } finally {
        view.loading = false;
    }
}

function summarise(list) {
    const latest = list[0];
    // Học kỳ đang học có thể chưa có xếp loại; lấy xếp loại của học kỳ gần nhất đã có.
    const ranked = list.find((term) => term.xep_loai_tkb_hk);
    return {
        gpa10: latest?.dtb_tich_luy_he_10 || "--",
        gpa4: latest?.dtb_tich_luy_he_4 || "--",
        credits: latest?.so_tin_chi_dat_tich_luy || "--",
        rank: ranked?.xep_loai_tkb_hk || "--",
        term: ranked?.ten_hoc_ky || latest?.ten_hoc_ky || "",
    };
}

const letterOf = (subject) => String(subject.diem_tk_chu || "").trim();

/** Cổng trả điểm rỗng (ket_qua -1 hoặc 0) cho môn chưa nhập điểm / môn cải thiện điểm. */
function notGraded(subject) {
    return !letterOf(subject) && !String(subject.diem_tk || "").trim();
}

/** Chưa đạt khi điểm chữ là F. */
function isFailed(subject) {
    return letterOf(subject).toUpperCase().startsWith("F");
}

function stat(label, value, foot, tone = gpaTone(value)) {
    return html`<div class="stat">
        <span class="k">${label}</span>
        <span class="v" data-tone="${tone}">${value}</span>
        ${foot ? html`<span class="f">${foot}</span>` : ""}
    </div>`;
}

function termBlock(term) {
    const subjects = term.ds_diem_mon_hoc || [];
    const open = view.open[term.hoc_ky] !== undefined ? Boolean(view.open[term.hoc_ky]) : term === terms()[0];
    const failed = subjects.filter(isFailed).length;
    const pending = subjects.filter(notGraded).length;

    return html`<div class="term">
        <div class="term-head" data-term="${term.hoc_ky}" data-open="${open ? "1" : ""}">
            ${icon("chevronR", 15, 2)}
            <span class="name">${term.ten_hoc_ky || `Học kỳ ${term.hoc_ky}`}</span>
            ${failed ? html`<span class="chip chip-danger">${failed} môn chưa đạt</span>` : ""}
            ${pending ? html`<span class="chip">${pending} môn chưa có điểm</span>` : ""}
            <span class="chip">${subjects.length} môn</span>
            <span class="score" data-tone="${gpaTone(term.dtb_hk_he10)}">${term.dtb_hk_he10 || "--"}</span>
            <span class="muted" style="font-size:10.5px;white-space:nowrap">thang 10</span>
        </div>
        ${open
            ? html`<div class="table-wrap">
                  <table>
                      <thead><tr>
                          <th>Môn học</th><th class="r" style="width:52px">TC</th>
                          <th class="r" style="width:62px"> GK</th><th class="r" style="width:62px">Thi</th>
                          <th class="r" style="width:62px">TK</th><th class="r" style="width:54px">Chữ</th>
                      </tr></thead>
                      <tbody>
                          ${subjects.map((subject, i) => row(subject, i, term))}
                      </tbody>
                  </table>
              </div>`
            : ""}
    </div>`;
}

function row(subject, index, term) {
    const graded = !notGraded(subject);
    const pass = graded && !isFailed(subject);
    const gradeChip = !graded
        ? html`<span class="chip" title="Cổng chưa nhập điểm môn này">Chưa có</span>`
        : html`<span class="chip ${pass ? "chip-ok" : "chip-danger"}">${letterOf(subject) || (pass ? "Đạt" : "Chưa đạt")}</span>`;
    return html`<tr data-clickable="1" data-subject="${`${term.hoc_ky}::${index}`}">
        <td>
            <div class="sub-name">${subject.ten_mon}</div>
            <div class="sub-sub">${subject.nhom_to ? `Nhóm ${subject.nhom_to}` : ""}${subject.mon_hoc_nganh ? " · môn ngành" : ""}</div>
        </td>
        <td class="r num">${subject.so_tin_chi || "--"}</td>
        <td class="r num">${subject.diem_giua_ky || "--"}</td>
        <td class="r num">${subject.diem_thi || "--"}</td>
        <td class="r num"><b>${subject.diem_tk || "--"}</b></td>
        <td class="r">${gradeChip}</td>
    </tr>`;
}

function openSubject(subject, term) {
    const parts = subject.ds_diem_thanh_phan || [];
    openSheet(
        subject.ten_mon,
        `${term.ten_hoc_ky || ""}${subject.nhom_to ? ` · nhóm ${subject.nhom_to}` : ""}`,
        html`<div class="kv">
            <dt>Mã môn</dt><dd class="num">${subject.ma_mon || "--"}</dd>
            <dt>Số tín chỉ</dt><dd class="num">${subject.so_tin_chi || "--"}</dd>
            <dt>Điểm tổng kết</dt><dd class="num">${subject.diem_tk || "--"} · ${subject.diem_tk_chu || "--"}</dd>
            <dt>Kết quả</dt><dd>${notGraded(subject) ? "Chưa có điểm" : isFailed(subject) ? "Chưa đạt" : "Đạt"}</dd>
        </div>
        ${parts.length
            ? html`<div style="margin-top:14px">
                  <div class="nav-label" style="padding:0 0 6px">Đầu điểm thành phần</div>
                  <div class="table-wrap card">
                      <table>
                          <thead><tr><th>Thành phần</th><th class="r">Trọng số</th><th class="r">Điểm</th></tr></thead>
                          <tbody>
                              ${parts.map((part) => html`<tr>
                                  <td>${part.ten_thanh_phan || part.ky_hieu}</td>
                                  <td class="r num">${part.trong_so ? `${part.trong_so}%` : "--"}</td>
                                  <td class="r num"><b>${part.diem_thanh_phan || "--"}</b></td>
                              </tr>`)}
                          </tbody>
                      </table>
                  </div>
              </div>`
            : html`<div class="muted" style="margin-top:12px;font-size:12px">Cổng DKMH chưa chi tiết hoá đầu điểm cho môn này.</div>`}
        ${subject.ly_do_khong_tinh_diem_tbtl
            ? html`<div class="banner" style="margin-top:12px">${icon("info", 15)}${subject.ly_do_khong_tinh_diem_tbtl}</div>`
            : ""}`,
    );
}
