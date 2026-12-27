/* ==========================================================================
   view-exams.js — lịch thi: chọn học kỳ, chuyển giữa kỳ / cuối kỳ,
   nhóm theo tháng kèm đếm ngược ngày.
   ========================================================================== */
import { fetchExams, data, remember } from "./api.js";
import { openSheet } from "./ui.js";
import { sampleExams } from "./sample.js";
import { html, icon, countdownLabel, daysUntil, hhmm, parseVn } from "./util.js";

const view = { loading: true, error: "", midterm: false };

export default {
    id: "lich-thi",
    label: "Lịch thi",
    icon: "exam",
    title: "Lịch thi",
    async render(ctx) {
        if (!ctx.session.demo && (view.loading || !data.exams)) await load(ctx);
        const payload = data.exams || { data: null, ds_hoc_ky: [] };
        const exams = (payload.data?.ds_lich_thi || []).slice().sort(byDate);
        const terms = payload.ds_hoc_ky || [];

        ctx.subtitle = exams.length
            ? `${exams.length} môn · ${view.midterm ? "giữa kỳ" : "cuối kỳ"}`
            : "";

        if (view.error && !exams.length) {
            return html`<div class="card"><div class="empty">
                ${icon("alert", 26)}<h4>Chưa lấy được lịch thi</h4><div>${view.error}</div>
                <button class="btn btn-primary" data-act="retry">${icon("refresh", 15)}Thử lại</button>
            </div></div>`;
        }

        const nearest = exams.find((e) => (daysUntil(e.ngay_thi) ?? -1) >= 0);
        const months = groupByMonth(exams);

        return html`
            ${payload.source === "cache"
                ? html`<div class="banner" style="margin-bottom:11px">${icon("info", 15)}Đang xem bản lưu — ${payload.stale_message}</div>`
                : ""}
            <div class="tkb-toolbar">
                ${terms.length
                    ? html`<select class="input" data-act="term">
                          ${terms
                              .slice()
                              .sort((a, b) => b.hoc_ky - a.hoc_ky)
                              .map(
                                  (term) => html`<option value="${term.hoc_ky}" ${String(term.hoc_ky) === String(payload.hoc_ky_da_chon) ? "selected" : ""}>
                                      ${term.ten_hoc_ky || `Học kỳ ${term.hoc_ky}`}
                                  </option>`,
                              )}
                      </select>`
                    : ""}
                <div class="segmented">
                    <button data-act="kind" data-mid="${""}" data-active="${view.midterm ? "" : "1"}">Cuối kỳ</button>
                    <button data-act="kind" data-mid="1" data-active="${view.midterm ? "1" : ""}">Giữa kỳ</button>
                </div>
                <div class="spacer"></div>
                <button class="btn btn-icon" data-act="refresh" title="Tải lại">${icon("refresh", 15)}</button>
            </div>

            ${exams.length
                ? html`<div class="grid grid-4" style="margin-bottom:12px">
                      ${statCard("Môn thi", exams.length, "")}
                      ${statCard(
                          "Sớm nhất",
                          nearest ? `${daysUntil(nearest.ngay_thi)} ngày` : "--",
                          nearest ? `${nearest.ngay_thi} · ${hhmm(nearest.gio_bat_dau)}` : "Không còn kỳ thi nào",
                      )}
                      ${statCard("Phòng thi", new Set(exams.map((e) => e.ma_phong).filter(Boolean)).size, "địa điểm khác nhau")}
                      ${statCard(
                          "Hình thức",
                          new Set(exams.map((e) => e.hinh_thuc_thi).filter(Boolean)).size,
                          [...new Set(exams.map((e) => e.hinh_thuc_thi).filter(Boolean))].slice(0, 2).join(" · ") || "chưa rõ",
                      )}
                  </div>`
                : ""}

            ${months.length
                ? months.map(([label, items]) =>
                      html`<div class="card" style="margin-bottom:11px">
                          <div class="card-head">${icon("calendar", 15)}<h3>${label}</h3>
                              <span class="right chip">${items.length} môn</span></div>
                          <div class="list">
                              ${items.map((exam) => examRow(exam, exams.indexOf(exam)))}
                          </div>
                      </div>`,
                  )
                : html`<div class="card"><div class="empty">${icon("exam", 26)}
                      <h4>Học kỳ này chưa có lịch thi</h4>
                      <div class="muted">Cổng đào tạo thường công bố lịch trước kỳ thi khoảng 2–3 tuần.</div>
                  </div></div>`}`;
    },
    wire(ctx) {
        const root = ctx.content;
        root.onclick = (event) => {
            const kind = event.target.closest("[data-act='kind']");
            if (kind) {
                view.midterm = kind.dataset.mid === "1";
                view.loading = true;
                if (ctx.session.demo) {
                    data.exams = sampleExams(data.exams?.hoc_ky_da_chon ?? 20262, view.midterm);
                } else {
                    data.exams = null;
                }
                ctx.reload(true);
                return;
            }
            if (event.target.closest("[data-act='refresh']") || event.target.closest("[data-act='retry']")) {
                view.loading = true;
                ctx.reload(true);
                return;
            }
            const row = event.target.closest("[data-exam]");
            if (row) {
                const exams = ((data.exams?.data?.ds_lich_thi) || []).slice().sort(byDate);
                const index = Number(row.dataset.exam);
                if (exams[index]) openExam(exams[index]);
            }
        };
        root.onchange = (event) => {
            if (event.target.dataset.act === "term") {
                view.loading = true;
                data.exams = null;
                ctx.reload(true);
            }
        };
    },
};

async function load(ctx) {
    try {
        view.error = "";
        remember("exams", await fetchExams(null, view.midterm));
    } catch (error) {
        view.error = error.message;
        if (error.code === "no_session" || error.code === "expired") ctx.openLogin(error.message);
    } finally {
        view.loading = false;
    }
}

const byDate = (a, b) => {
    const da = parseVn(a.ngay_thi)?.getTime() ?? Infinity;
    const db = parseVn(b.ngay_thi)?.getTime() ?? Infinity;
    return da - db || String(a.gio_bat_dau).localeCompare(String(b.gio_bat_dau));
};

function groupByMonth(exams) {
    const map = new Map();
    for (const exam of exams) {
        const date = parseVn(exam.ngay_thi);
        const label = date ? `Tháng ${date.getMonth() + 1}/${date.getFullYear()}` : "Chưa rõ ngày";
        if (!map.has(label)) map.set(label, []);
        map.get(label).push(exam);
    }
    return [...map.entries()];
}

function statCard(label, value, foot) {
    return html`<div class="stat">
        <span class="k">${label}</span><span class="v">${value}</span>
        ${foot ? html`<span class="f">${foot}</span>` : ""}
    </div>`;
}

function examRow(exam, index) {
    const date = parseVn(exam.ngay_thi);
    const cd = countdownLabel(exam.ngay_thi);
    return html`<div class="exam" data-clickable="1" data-exam="${index}">
        <div class="exam-date">
            <b class="num">${date ? date.getDate() : "--"}</b>
            <span>${date ? `T${date.getMonth() + 1}` : ""}</span>
        </div>
        <div class="grow">
            <div class="t1">${exam.ten_mon}</div>
            <div class="t2">
                ${hhmm(exam.gio_bat_dau)}${exam.so_tiet ? ` · ${exam.so_tiet} tiết` : ""} ·
                ${exam.dia_diem_thi || exam.ma_phong || "chưa có phòng"}
            </div>
        </div>
        <div class="right-stack">
            ${exam.hinh_thuc_thi ? html`<span class="chip">${exam.hinh_thuc_thi}</span>` : ""}
            ${cd.label ? html`<span class="chip ${cd.tone ? `chip-${cd.tone}` : ""}">${cd.label}</span>` : ""}
        </div>
    </div>`;
}

function openExam(exam) {
    const cd = countdownLabel(exam.ngay_thi);
    openSheet(
        exam.ten_mon,
        `${exam.ngay_thi} · ${hhmm(exam.gio_bat_dau)}`,
        html`<div class="kv">
            <dt>Mã môn</dt><dd class="num">${exam.ma_mon || "--"}</dd>
            <dt>Ngày thi</dt><dd class="num">${exam.ngay_thi || "--"}</dd>
            <dt>Giờ bắt đầu</dt><dd class="num">${hhmm(exam.gio_bat_dau)}</dd>
            <dt>Thời gian làm bài</dt><dd class="num">${exam.so_tiet ? `${exam.so_tiet} tiết` : "--"}</dd>
            <dt>Phòng</dt><dd>${exam.ma_phong || "Chưa có"}</dd>
            <dt>Địa điểm</dt><dd>${exam.dia_diem_thi || "--"}</dd>
            <dt>Nhóm thi</dt><dd>${exam.nhom_thi || "--"}</dd>
            <dt>Hình thức</dt><dd>${exam.hinh_thuc_thi || "--"}</dd>
            <dt>Sĩ số</dt><dd class="num">${exam.si_so || "--"}</dd>
            ${exam.ghep_thi ? html`<dt>Ghép thi</dt><dd>${exam.ghep_thi}</dd>` : ""}
        </div>
        ${cd.tone
            ? html`<div class="banner ${cd.tone === "danger" ? "banner-danger" : ""}" style="margin-top:12px">
                  ${icon("clock", 15)}${cd.label} — nhớ có mặt trước 15 phút và mang theo thẻ sinh viên.
              </div>`
            : ""}`,
    );
}
