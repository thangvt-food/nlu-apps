/* ==========================================================================
   view-home.js — tổng quan: lớp tiếp theo, lịch hôm nay, kết quả tích luỹ,
   kỳ thi gần nhất và trạng thái đăng ký. Chưa đăng nhập thì là màn chào.
   ========================================================================== */
import { data, fetchExams, fetchGrades, fetchRegistration, fetchTkb, remember, studentDashboard } from "./api.js";
import { html, icon, DAY_LABELS, countdownLabel, dayNumber, daysUntil, gpaTone, hhmm, parseVn, subjectStyle, toVn } from "./util.js";

const view = { error: "" };

export default {
    id: "tong-quan",
    label: "Tổng quan",
    icon: "grid",
    title: "Tổng quan",
    async render(ctx) {
        if (!ctx.session.demo && !ctx.session.logged_in) {
            ctx.subtitle = "Chưa đăng nhập";
            return welcome();
        }
        if (!ctx.session.demo && ctx.session.logged_in && hasMissing()) await load(ctx);

        ctx.subtitle = ctx.session.demo
            ? "Đang xem dữ liệu mẫu"
            : termLabel() || view.error || "";

        if (isEmpty()) return errorCard(view.error);
        return overview(ctx);
    },
    wire(ctx) {
        const root = ctx.content;
        root.onclick = (event) => {
            const go = event.target.closest("[data-act='go']");
            if (go) {
                ctx.go(go.dataset.go);
                return;
            }
            if (event.target.closest("[data-act='login']")) {
                ctx.openLogin();
                return;
            }
            if (event.target.closest("[data-act='demo']")) {
                ctx.enableDemo();
                return;
            }
            if (event.target.closest("[data-act='retry']")) {
                ctx.reload(true);
            }
        };
    },
};

const hasMissing = () => !data.tkb || !data.grades || !data.exams || !data.registration;

const isEmpty = () => !data.tkb && !data.grades && !data.exams && !data.registration;

async function load(ctx) {
    view.error = "";
    const jobs = [
        ["tkb", () => fetchTkb(null)],
        ["grades", () => fetchGrades()],
        ["exams", () => fetchExams(null, false)],
        ["registration", () => fetchRegistration()],
        ["dashboard", () => studentDashboard()],
    ];
    const results = await Promise.allSettled(jobs.map(([, run]) => run()));
    const errors = [];
    results.forEach((result, index) => {
        if (result.status === "fulfilled") remember(jobs[index][0], result.value);
        else if (jobs[index][0] !== "dashboard") errors.push(result.reason);
    });
    if (errors.length) {
        view.error = errors[0]?.message || "Không tải được dữ liệu.";
        const auth = errors.find((error) => error?.code === "no_session" || error?.code === "expired");
        if (auth) ctx.openLogin(auth.message);
    }
}

function termLabel() {
    const term = (data.tkb?.ds_hoc_ky || []).find(
        (item) => String(item.hoc_ky) === String(data.tkb?.hoc_ky_da_chon),
    );
    return term?.ten_hoc_ky || "";
}

function overview(ctx) {
    const demo = ctx.session.demo;
    const { weeks, slots } = tkbParts();
    const currentWeek = weeks.find(isCurrentWeek);
    const week = currentWeek || weeks[0];
    const classes = week?.ds_thoi_khoa_bieu || [];
    const active = classes.filter((item) => !item.is_nghi_day);
    const todayNum = dayNumber(new Date());
    const todayList = currentWeek
        ? active
              .filter((item) => Number(item.thu_kieu_so) === todayNum)
              .sort((a, b) => Number(a.tiet_bat_dau) - Number(b.tiet_bat_dau))
        : [];
    const next = currentWeek ? nextLesson(active, slots) : null;
    const weekCount = new Set(active.map((item) => item.ma_mon)).size;

    const dash = data.dashboard || null;
    const latest = data.grades?.ds_diem_hocky?.[0];
    const rankedTerm = (data.grades?.ds_diem_hocky || []).find((term) => term.xep_loai_tkb_hk);
    const upcoming = (data.exams?.data?.ds_lich_thi || [])
        .slice()
        .sort(byExamDate)
        .filter((exam) => (daysUntil(exam.ngay_thi) ?? -1) >= 0);

    const sections = data.registration?.sections || {};
    const registered = data.registration?.registered?.ds_kqdkmh || [];
    const regCredits = registered.reduce((sum, row) => sum + Number(row.to_hoc?.so_tc || 0), 0);
    const openReg = truthy(sections.trong_thoi_gian_dang_ky);
    const rows = sections.ds_nhom_to || [];

    return html`
        ${demo
            ? html`<div class="banner" style="margin-bottom:12px">
                  ${icon("spark", 15)}
                  <div class="grow"><b>Đang xem dữ liệu mẫu.</b> Tên môn, giảng viên và điểm đều là giả định — không lấy từ tài khoản thật.</div>
                  <button class="btn btn-sm" data-act="login">${icon("key", 13)}Đăng nhập thật</button>
              </div>`
            : ""}
        ${view.error && !isEmpty()
            ? html`<div class="banner" style="margin-bottom:12px">${icon("info", 15)}Một phần dữ liệu chưa tải được: ${view.error}</div>`
            : ""}

        <div class="grid grid-4" style="margin-bottom:12px">
            ${statCard(
                "ĐTB tích luỹ (hệ 10)",
                latest?.dtb_tich_luy_he_10 || "--",
                `Hệ 4: ${latest?.dtb_tich_luy_he_4 || "--"}`,
                gpaTone(latest?.dtb_tich_luy_he_10),
            )}
            ${statCard(
                "Tín chỉ tích luỹ",
                latest?.so_tin_chi_dat_tich_luy || "--",
                rankedTerm?.xep_loai_tkb_hk ? `Xếp loại: ${rankedTerm.xep_loai_tkb_hk}` : "",
            )}
            ${statCard("Môn trong tuần", weekCount || "--", `${active.length} tiết · ${todayList.length} tiết hôm nay`)}
            ${statCard(
                "Kỳ thi sắp tới",
                upcoming.length,
                upcoming[0] ? `Gần nhất: ${upcoming[0].ngay_thi}` : "Chưa có lịch thi nào",
            )}
        </div>

        <div class="home-cols">
            <div class="home-col">
                ${nextCard(next, slots)}
                ${todayCard(todayList, slots, todayNum)}
            </div>
            <div class="home-col">
                ${dashboardCard(dash)}
                ${studyCard(latest, rankedTerm)}
                ${examCard(upcoming)}
                ${registrationCard(sections, registered, regCredits, openReg, rows.length)}
            </div>
        </div>`;
}

function nextCard(next, slots) {
    if (!next) {
        return html`<div class="card">
            <div class="card-head">${icon("clock", 15)}<h3>Lớp tiếp theo</h3></div>
            <div class="empty" style="padding:24px">${icon("check", 24)}<h4>Tuần này không còn tiết nào</h4></div>
        </div>`;
    }
    const { item, span, state } = next;
    return html`<div class="card">
        <div class="card-head">
            ${icon("clock", 15)}<h3>Lớp tiếp theo</h3>
            <span class="right chip ${state === "now" ? "chip-danger" : state === "later" ? "" : "chip-tint"}">${classCountdown(next)}</span>
        </div>
        <div class="card-body next-body">
            <div class="next-time">
                <b class="num">${span.start}</b><i>–</i><b class="num">${span.end}</b>
            </div>
            <div class="next-info">
                <div class="t1">${item.ten_mon}</div>
                <div class="t2">${DAY_LABELS[Number(item.thu_kieu_so) - 1] || ""} · Phòng ${item.ma_phong || "--"}</div>
                <div class="t2">${item.ten_giang_vien || "Chưa phân công giảng viên"}</div>
            </div>
        </div>
    </div>`;
}

function todayCard(list, slots, todayNum) {
    return html`<div class="card">
        <div class="card-head">
            ${icon("calendar", 15)}<h3>Hôm nay · ${DAY_LABELS[todayNum - 1]}</h3>
            <span class="right muted num">${toVn(new Date())}</span>
        </div>
        ${list.length
            ? html`<div class="list">
                  ${list.map((item) => {
                      const span = lessonSpan(item, slots);
                      const lastTiet = Number(item.tiet_bat_dau) + (Number(item.so_tiet) || 1) - 1;
                      return html`<div class="row">
                          <span class="sdot" style="${subjectStyle(item.ma_mon)}"></span>
                          <div class="grow">
                              <div class="t1">${item.ten_mon}</div>
                              <div class="t2">${span.start}–${span.end} · ${item.ma_phong || "--"}${item.ten_giang_vien ? ` · ${item.ten_giang_vien}` : ""}</div>
                          </div>
                          <span class="chip num">T${item.tiet_bat_dau}–${lastTiet}</span>
                      </div>`;
                  })}
              </div>`
            : html`<div class="empty" style="padding:24px">${icon("check", 24)}<h4>Hôm nay không có tiết học</h4></div>`}
        <div class="card-foot">
            <button class="btn btn-sm" data-act="go" data-go="tkb">Mở thời khóa biểu ${icon("chevronR", 13)}</button>
        </div>
    </div>`;
}

function studyCard(latest, rankedTerm) {
    return html`<div class="card">
        <div class="card-head">
            ${icon("doc", 15)}<h3>Kết quả học tập</h3>
            <span class="right chip ${rankedTerm?.xep_loai_tkb_hk ? "chip-ok" : ""}">${rankedTerm?.xep_loai_tkb_hk || "Chưa có"}</span>
        </div>
        <div class="card-body">
            <div class="grid grid-3" style="gap:8px">
                ${mini("Hệ 10", latest?.dtb_tich_luy_he_10 || "--")}
                ${mini("Hệ 4", latest?.dtb_tich_luy_he_4 || "--")}
                ${mini("Tín chỉ", latest?.so_tin_chi_dat_tich_luy || "--")}
            </div>
            <div class="muted" style="font-size:11.5px;margin-top:9px">${latest?.ten_hoc_ky || "Chưa có học kỳ nào có điểm"}</div>
        </div>
        <div class="card-foot">
            <button class="btn btn-sm" data-act="go" data-go="bang-diem">Xem bảng điểm ${icon("chevronR", 13)}</button>
        </div>
    </div>`;
}

function examCard(upcoming) {
    return html`<div class="card">
        <div class="card-head">
            ${icon("exam", 15)}<h3>Thi sắp tới</h3>
            <span class="right chip">${upcoming.length} môn</span>
        </div>
        ${upcoming.length
            ? html`<div class="list">
                  ${upcoming.slice(0, 3).map((exam) => {
                      const date = parseVn(exam.ngay_thi);
                      const cd = countdownLabel(exam.ngay_thi);
                      return html`<div class="row" data-clickable="1" data-act="go" data-go="lich-thi">
                          <div class="exam-date" style="width:44px;padding-right:8px">
                              <b class="num" style="font-size:16px">${date ? date.getDate() : "--"}</b>
                              <span>${date ? `T${date.getMonth() + 1}` : ""}</span>
                          </div>
                          <div class="grow">
                              <div class="t1">${exam.ten_mon}</div>
                              <div class="t2">${hhmm(exam.gio_bat_dau)} · ${exam.dia_diem_thi || exam.ma_phong || "chưa có phòng"}</div>
                          </div>
                          <span class="chip ${cd.tone ? `chip-${cd.tone}` : ""}">${cd.label}</span>
                      </div>`;
                  })}
              </div>`
            : html`<div class="empty" style="padding:22px">${icon("exam", 22)}<h4>Chưa có lịch thi nào</h4></div>`}
        <div class="card-foot">
            <button class="btn btn-sm" data-act="go" data-go="lich-thi">Xem lịch thi ${icon("chevronR", 13)}</button>
        </div>
    </div>`;
}

function registrationCard(sections, registered, regCredits, openReg, sectionCount) {
    return html`<div class="card">
        <div class="card-head">
            ${icon("book", 15)}<h3>Đăng ký môn</h3>
            <span class="right chip ${openReg ? "chip-ok" : "chip-danger"}">${openReg ? "Đang mở" : "Đang đóng"}</span>
        </div>
        <div class="card-body">
            <div class="grid grid-3" style="gap:8px">
                ${mini("Đã ghi danh", registered.length)}
                ${mini("Tín chỉ", regCredits)}
                ${mini("Nhóm tổ mở", sectionCount)}
            </div>
            ${sections.hoc_ky_dang_ky
                ? html`<div class="muted" style="font-size:11.5px;margin-top:9px">
                      ${hocKyLabel(sections.hoc_ky_dang_ky)}${sections.dien_giai_enable_chung ? ` · ${sections.dien_giai_enable_chung}` : ""}
                  </div>`
                : ""}
        </div>
        <div class="card-foot">
            <button class="btn btn-sm" data-act="go" data-go="dang-ky-mon">Xem nhóm tổ ${icon("chevronR", 13)}</button>
        </div>
    </div>`;
}

function dashboardCard(dash) {
    if (!dash) return html``;
    const info = dash.thong_tin || {};
    const sum = dash.tong_hop || {};
    const fee = dash.hoc_phi || {};
    const debt = Number(fee.con_no || 0);
    const latestGrades = data.grades?.ds_diem_hocky?.[0];
    const earned = Number(latestGrades?.so_tin_chi_dat_tich_luy || sum.so_tc_tich_luy || 0);
    const totalTc = Number(sum.tong_tc_ctdt || 0);
    const credits = totalTc ? `${earned} / ${totalTc} TC` : earned ? `${earned} TC` : "--";
    const drl = sum.diem_ren_luyen
        ? `${sum.diem_ren_luyen}${sum.xep_loai_ren_luyen ? ` · ${sum.xep_loai_ren_luyen}` : ""}`
        : "--";
    const termCode = Number(sum.nhhk_hien_tai) > 0 ? sum.nhhk_hien_tai : Number(sum.nhhk_ra_ke_hoach) > 0 ? sum.nhhk_ra_ke_hoach : "";
    const termName =
        (data.tkb?.ds_hoc_ky || []).find((item) => String(item.hoc_ky) === String(termCode))?.ten_hoc_ky ||
        (termCode ? `Học kỳ ${termCode}` : "--");
    const warnRaw = info.hoc_vu_canh_bao;
    const warn = !warnRaw || /^(false|none|null|0)$/i.test(String(warnRaw).trim()) ? "Không" : String(warnRaw);
    return html`<div class="card">
        <div class="card-head">${icon("cap", 15)}<h3>Học vụ & học phí</h3>
            <span class="right chip ${debt > 0 ? "chip-warn" : "chip-ok"}">${debt > 0 ? `Còn nợ ${formatVnd(debt)}` : "Đã đóng học phí"}</span>
        </div>
        <div class="card-body">
            <div class="kv">
                <dt>Học kỳ chính thức</dt><dd>${termName}</dd>
                <dt>Tín chỉ tích luỹ</dt><dd class="num">${credits}</dd>
                <dt>Điểm rèn luyện</dt><dd>${drl}</dd>
                <dt>Cố vấn học tập</dt><dd>${info.co_van_hoc_tap || "--"}</dd>
                <dt>Cảnh báo học vụ</dt><dd>${warn}</dd>
            </div>
        </div>
        <div class="card-foot">
            <button class="btn btn-sm" data-act="go" data-go="hoc-vu">Mở Học vụ ${icon("chevronR", 13)}</button>
        </div>
    </div>`;
}

const formatVnd = (value) =>
    new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Math.round(Number(value) || 0)) + " ₫";

function welcome() {
    const feats = [
        ["calendar", "Thời khóa biểu", "Lưới tuần theo tiết, chế độ danh sách theo ngày và xuất file .ics để đồng bộ lịch."],
        ["doc", "Bảng điểm", "Điểm từng học kỳ, đầu điểm thành phần, điểm trung bình tích luỹ hệ 10 và hệ 4."],
        ["exam", "Lịch thi", "Lịch thi giữa kỳ và cuối kỳ theo tháng, kèm đếm ngược ngày thi."],
        ["book", "Đăng ký môn", "Trạng thái cửa sổ đăng ký, nhóm tổ còn chỗ và các môn đã ghi danh."],
    ];
    return html`<div class="card hero">
        <div class="hero-body">
            <span class="hero-mark">${icon("building", 26, 1.6)}</span>
            <h2>Học kỳ của bạn, gọn trong một ứng dụng</h2>
            <p class="muted">Kết nối thẳng cổng đào tạo Đại học Nông Lâm TP.HCM. Dữ liệu được lưu lại trên máy để vẫn xem được khi mất mạng hoặc cổng đang bảo trì.</p>
            <div class="hero-actions">
                <button class="btn btn-primary" data-act="login">${icon("key", 15)}Đăng nhập cổng DKMH</button>
                <button class="btn" data-act="demo">${icon("spark", 15)}Xem bản demo với dữ liệu mẫu</button>
            </div>
            <div class="hero-feats">
                ${feats.map(
                    ([glyph, title, desc]) => html`<div class="feat">
                        <span class="feat-icon">${icon(glyph, 17)}</span>
                        <div><b>${title}</b><p class="muted">${desc}</p></div>
                    </div>`,
                )}
            </div>
        </div>
    </div>`;
}

function errorCard(error) {
    return html`<div class="card"><div class="empty">
        ${icon("alert", 26)}<h4>Chưa tải được dữ liệu tổng quan</h4>
        <div>${error || "Không kết nối được cổng đào tạo."}</div>
        <button class="btn btn-primary" data-act="retry">${icon("refresh", 15)}Thử lại</button>
    </div></div>`;
}

/* ------------------------------ Tính toán lịch ------------------------------ */

function tkbParts() {
    const body = data.tkb?.data;
    const weeks = body?.ds_tuan_tkb || [];
    const slots = (body?.ds_tiet_trong_ngay || [])
        .filter((slot) => slot.gio_bat_dau && slot.gio_ket_thuc)
        .sort((a, b) => a.tiet - b.tiet);
    return { weeks, slots };
}

function isCurrentWeek(week) {
    const start = parseVn(week?.ngay_bat_dau);
    const end = parseVn(week?.ngay_ket_thuc);
    if (!start || !end) return false;
    const now = new Date();
    end.setHours(23, 59, 59);
    return now >= start && now <= end;
}

function lessonSpan(item, slots) {
    const first = slots.find((slot) => Number(slot.tiet) === Number(item.tiet_bat_dau));
    const lastTiet = Number(item.tiet_bat_dau) + (Number(item.so_tiet) || 1) - 1;
    const last = slots.find((slot) => Number(slot.tiet) === lastTiet);
    return {
        start: first ? hhmm(first.gio_bat_dau) : "--:--",
        end: last ? hhmm(last.gio_ket_thuc) : "--:--",
    };
}

function toMin(value) {
    const [h, m] = hhmm(value).split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
}

function nextLesson(classes, slots) {
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    const today = dayNumber(now);
    const sorted = [...classes].sort((a, b) => Number(a.tiet_bat_dau) - Number(b.tiet_bat_dau));

    for (const item of sorted) {
        if (Number(item.thu_kieu_so) !== today) continue;
        const span = lessonSpan(item, slots);
        const start = toMin(span.start);
        const end = toMin(span.end);
        if (end > minutes) {
            return { item, span, state: start <= minutes ? "now" : "next", minutesTo: Math.max(0, start - minutes), daysAhead: 0 };
        }
    }
    for (let offset = 1; offset < 7; offset++) {
        const day = ((today - 2 + offset) % 7) + 2;
        const first = sorted.find((item) => Number(item.thu_kieu_so) === day);
        if (first) {
            return { item: first, span: lessonSpan(first, slots), state: "later", minutesTo: 0, daysAhead: offset };
        }
    }
    return null;
}

function classCountdown(next) {
    if (next.state === "now") return "Đang diễn ra";
    if (next.state === "later") return next.daysAhead === 1 ? "Ngày mai" : `Còn ${next.daysAhead} ngày`;
    if (next.minutesTo <= 0) return "Sắp bắt đầu";
    if (next.minutesTo < 60) return `Còn ${next.minutesTo} phút`;
    const hours = Math.floor(next.minutesTo / 60);
    const rest = next.minutesTo % 60;
    return `Còn ${hours} giờ${rest ? ` ${rest} phút` : ""}`;
}

function byExamDate(a, b) {
    const da = parseVn(a.ngay_thi)?.getTime() ?? Infinity;
    const db = parseVn(b.ngay_thi)?.getTime() ?? Infinity;
    return da - db || String(a.gio_bat_dau).localeCompare(String(b.gio_bat_dau));
}

const truthy = (value) => value === true || value === 1 || value === "1" || value === "true";

/** Cổng thật trả sẵn "Học kỳ 2 - Năm học ..."; dữ liệu mẫu chỉ trả mã số. */
const hocKyLabel = (value) => {
    const text = String(value || "").trim();
    if (!text) return "";
    return /^\d+$/.test(text) ? `Học kỳ ${text}` : text;
};

function statCard(label, value, foot, tone = "") {
    return html`<div class="stat">
        <span class="k">${label}</span>
        <span class="v" data-tone="${tone}">${value}</span>
        ${foot ? html`<span class="f">${foot}</span>` : ""}
    </div>`;
}

function mini(label, value) {
    return html`<div class="mini"><span>${label}</span><b class="num">${value}</b></div>`;
}
