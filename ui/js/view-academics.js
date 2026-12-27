/* ==========================================================================
   view-academics.js — nhóm "Học vụ" port từ cổng DKMH chính thức:
   Học phí, Chương trình đào tạo, Môn tiên quyết, Thông báo, Lý lịch, Góp ý.
   Các tab dùng chung khung segmented + card + sheet chi tiết.
   ========================================================================== */
import {
    data,
    feedbackCategories,
    feedbackCreate,
    feedbackList,
    fetchAddressInfo,
    fetchCurriculum,
    fetchNotices,
    fetchPrerequisites,
    studentDashboard,
    tuitionDetail,
    tuitionSummary,
} from "./api.js";
import { confirmAction, openSheet, toast } from "./ui.js";
import { html, icon } from "./util.js";

const ac = {
    tab: "tuition",
    tuition: { loaded: false, loading: false, error: "", data: null },
    ctdt: { loaded: false, loading: false, error: "", data: null, open: {} },
    prereq: { loaded: false, loading: false, error: "", data: null },
    notices: { loaded: false, loading: false, error: "", data: null },
    profile: { loaded: false, loading: false, error: "", dash: null, address: null, addressMessage: "" },
    feedback: { loaded: false, loading: false, error: "", items: [], categories: [], errorSend: "" },
};

const TABS = [
    ["tuition", "Học phí"],
    ["ctdt", "CTĐT"],
    ["prereq", "Môn tiên quyết"],
    ["notices", "Thông báo"],
    ["profile", "Lý lịch"],
    ["feedback", "Góp ý"],
];

export default {
    id: "hoc-vu",
    label: "Học vụ",
    icon: "cap",
    title: "Học vụ",
    async render(ctx) {
        if (ctx.session.demo) {
            ctx.subtitle = "Cần đăng nhập thật";
            return gateCard(
                "Tính năng cần cổng đào tạo thật",
                "Học phí, CTĐT, thông báo, lý lịch và góp ý đọc trực tiếp từ cổng dkmh.hcmuaf.edu.vn nên không có dữ liệu mẫu.",
            );
        }
        if (!ctx.session.logged_in) {
            ctx.subtitle = "Chưa đăng nhập";
            return gateCard("Cần đăng nhập cổng đào tạo", "Đăng nhập DKMH để xem học phí, CTĐT, thông báo, lý lịch và gửi góp ý.");
        }
        await ensureAc(ctx);
        ctx.subtitle = TAB_SUBTITLE[ac.tab] || "";
        return html`
            <div class="tkb-toolbar">
                <div class="segmented">
                    ${TABS.map(
                        ([key, label]) => html`<button data-act="ac-tab" data-tab="${key}" data-active="${ac.tab === key ? "1" : ""}">${label}</button>`,
                    )}
                </div>
                <div class="spacer"></div>
                <button class="btn btn-sm" data-act="ac-reload" data-tab="${ac.tab}">${icon("refresh", 14)}Tải lại</button>
            </div>
            ${bodyFor(ctx)}`;
    },
    wire(ctx) {
        const root = ctx.content;
        root.onclick = async (event) => {
            const element = event.target.closest("[data-act]");
            if (!element) return;
            const act = element.dataset.act;
            if (act === "login") return ctx.openLogin();
            if (act === "ac-tab") {
                ac.tab = element.dataset.tab;
                return ctx.reload({ transition: "none" });
            }
            if (act === "ac-reload") {
                resetTab(element.dataset.tab || ac.tab);
                return ctx.reload({ transition: "none" });
            }
            if (act === "ac-tuition-open") return openTuitionDetail(element.dataset.hk);
            if (act === "ac-ctdt-toggle") {
                const key = element.dataset.key;
                const current = ac.ctdt.open[key];
                const sem = (ac.ctdt.data?.ds_CTDT_hocky || []).find((item) => String(item.hoc_ky) === String(key));
                ac.ctdt.open[key] = current === undefined ? !(sem && sem === ac.ctdt.data?.ds_CTDT_hocky?.[0]) : !current;
                return ctx.reload({ transition: "none" });
            }
            if (act === "ac-notice-open") {
                const item = (ac.notices.data?.ds_thong_bao || [])[Number(element.dataset.index)];
                if (item) openNotice(item);
                return;
            }
            if (act === "ac-feedback-send") return sendFeedback(ctx, root);
        };
    },
};

const TAB_SUBTITLE = {
    tuition: "Học phí theo học kỳ · rms/w-locdstonghophocphisv",
    ctdt: "Chương trình đào tạo · sch/w-locdsctdtsinhvien",
    prereq: "Môn học tiên quyết · rms/w-locdsmontienquyet",
    notices: "Thông báo từ ban quản trị · web/w-locdsthongbao",
    profile: "Thông tin lý lịch · dashboard/w-dashboardsinhvien",
    feedback: "Gửi ý kiến · web/w-locdsykien, web/w-luuykien",
};

function gateCard(title, desc) {
    return html`<div class="card"><div class="empty">
        ${icon("key", 26)}<h4>${title}</h4>
        <div style="max-width:440px">${desc}</div>
        <button class="btn btn-primary" data-act="login">${icon("key", 15)}Đăng nhập cổng DKMH</button>
    </div></div>`;
}

function resetTab(tab) {
    if (tab === "profile") {
        ac.profile = { loaded: false, loading: false, error: "", dash: data.dashboard || null, address: null, addressMessage: "" };
        return;
    }
    if (tab === "feedback") {
        ac.feedback.loaded = false;
        ac.feedback.error = "";
        ac.feedback.errorSend = "";
        return;
    }
    if (ac[tab]) {
        ac[tab].loaded = false;
        ac[tab].error = "";
    }
}

async function ensureAc(ctx) {
    if (ac.tab === "tuition" && needs(ac.tuition)) {
        ac.tuition.loading = true;
        try {
            ac.tuition.data = await tuitionSummary();
            ac.tuition.error = "";
        } catch (error) {
            ac.tuition.error = error.message || "Không tải được học phí.";
            if (isAuth(error)) ctx.openLogin(error.message);
        } finally {
            ac.tuition.loading = false;
            ac.tuition.loaded = true;
        }
    } else if (ac.tab === "ctdt" && needs(ac.ctdt)) {
        ac.ctdt.loading = true;
        try {
            ac.ctdt.data = await fetchCurriculum();
            ac.ctdt.error = "";
        } catch (error) {
            ac.ctdt.error = error.message || "Không tải được chương trình đào tạo.";
            if (isAuth(error)) ctx.openLogin(error.message);
        } finally {
            ac.ctdt.loading = false;
            ac.ctdt.loaded = true;
        }
    } else if (ac.tab === "prereq" && needs(ac.prereq)) {
        ac.prereq.loading = true;
        try {
            ac.prereq.data = await fetchPrerequisites();
            ac.prereq.error = "";
        } catch (error) {
            ac.prereq.error = error.message || "Không tải được môn tiên quyết.";
            if (isAuth(error)) ctx.openLogin(error.message);
        } finally {
            ac.prereq.loading = false;
            ac.prereq.loaded = true;
        }
    } else if (ac.tab === "notices" && needs(ac.notices)) {
        ac.notices.loading = true;
        try {
            ac.notices.data = await fetchNotices();
            ac.notices.error = "";
        } catch (error) {
            ac.notices.error = error.message || "Không tải được thông báo.";
            if (isAuth(error)) ctx.openLogin(error.message);
        } finally {
            ac.notices.loading = false;
            ac.notices.loaded = true;
        }
    } else if (ac.tab === "profile" && needs(ac.profile)) {
        ac.profile.loading = true;
        try {
            ac.profile.dash = data.dashboard || (await studentDashboard());
            data.dashboard = ac.profile.dash;
            try {
                const addr = await fetchAddressInfo();
                ac.profile.address = addr?.data || null;
                ac.profile.addressMessage = addr?.result === false ? addr.message || "" : "";
            } catch {
                ac.profile.address = null;
            }
            ac.profile.error = "";
        } catch (error) {
            ac.profile.error = error.message || "Không tải được lý lịch.";
            if (isAuth(error)) ctx.openLogin(error.message);
        } finally {
            ac.profile.loading = false;
            ac.profile.loaded = true;
        }
    } else if (ac.tab === "feedback" && needs(ac.feedback)) {
        ac.feedback.loading = true;
        try {
            const [listRes, catRes] = await Promise.allSettled([feedbackList(), feedbackCategories()]);
            if (listRes.status === "fulfilled") ac.feedback.items = listRes.value?.ds_y_kien || [];
            if (catRes.status === "fulfilled") ac.feedback.categories = catRes.value?.ds_phan_loai || [];
            const failed = listRes.status === "rejected" ? listRes.reason : catRes.status === "rejected" ? catRes.reason : null;
            ac.feedback.error = failed ? failed.message || "Không tải được góp ý." : "";
            if (failed && isAuth(failed)) ctx.openLogin(failed.message);
        } finally {
            ac.feedback.loading = false;
            ac.feedback.loaded = true;
        }
    }
}

const isAuth = (error) => error?.code === "no_session" || error?.code === "expired";
const needs = (state) => !state.loading && (!state.loaded || Boolean(state.error));

function bodyFor(ctx) {
    if (ac.tab === "tuition") return tuitionBody();
    if (ac.tab === "ctdt") return ctdtBody();
    if (ac.tab === "prereq") return prereqBody();
    if (ac.tab === "notices") return noticesBody();
    if (ac.tab === "profile") return profileBody();
    return feedbackBody(ctx);
}

/* --------------------------------- Học phí --------------------------------- */

function tuitionBody() {
    const t = ac.tuition;
    if (t.error && !t.data) return errorCard(t.error, "ac-reload");
    const d = t.data || {};
    const list = d.ds_hoc_phi_hoc_ky || [];
    const totalPhai = list.reduce((sum, item) => sum + num(item.phai_thu), 0);
    const totalDa = list.reduce((sum, item) => sum + num(item.da_thu), 0);
    const totalNo = list.reduce((sum, item) => sum + num(item.con_no), 0);
    const openPay = Boolean(d.is_tg_dong_hoc_phi) && d.url_edubill_gateway;
    return html`
        ${t.error ? html`<div class="banner" style="margin-bottom:12px">${icon("info", 15)}${t.error}</div>` : ""}
        <div class="grid grid-4" style="margin-bottom:14px">
            <div class="stat"><span class="k">Tổng phải thu</span><span class="v">${formatVnd(totalPhai)}</span><span class="f">${list.length} học kỳ</span></div>
            <div class="stat"><span class="k">Đã đóng</span><span class="v" data-tone="ok">${formatVnd(totalDa)}</span><span class="f">Tất cả các kỳ</span></div>
            <div class="stat"><span class="k">Còn nợ</span><span class="v" data-tone="${totalNo > 0 ? "warn" : "muted"}">${formatVnd(totalNo)}</span><span class="f">${totalNo > 0 ? "Cần thanh toán" : "Đã hoàn tất"}</span></div>
            <div class="stat"><span class="k">Đóng học phí</span><span class="v" style="font-size:20px">${d.is_tg_dong_hoc_phi ? "Đang mở" : "Đã đóng"}</span><span class="f">${d.ngay_gia_han ? `Hạn: ${formatDate(d.ngay_gia_han)}` : "Theo thông báo trường"}</span></div>
        </div>
        ${totalNo > 0
            ? html`<div class="banner" style="margin-bottom:14px">
                  ${icon("wallet", 15)}
                  <div class="grow"><b>Còn nợ ${formatVnd(totalNo)}.</b> ${d.noi_dung_gia_han || "Thanh toán học phí trực tiếp trên cổng DKMH, mục Đóng học phí."}</div>
                  ${openPay ? html`<a class="btn btn-sm" data-external href="${d.url_edubill_gateway}">${icon("wallet", 14)}Đóng học phí</a>` : ""}
              </div>`
            : ""}
        <div class="card">
            <div class="card-head">${icon("wallet", 15)}<h3>Học phí theo học kỳ</h3>
                <span class="right muted" style="font-size:12px">Bấm một dòng để xem các khoản</span></div>
            ${list.length
                ? html`<div class="table-wrap"><table>
                      <thead><tr><th>Học kỳ</th><th class="r">Phải thu</th><th class="r">Đã thu</th><th class="r">Miễn giảm</th><th class="r">Còn nợ</th></tr></thead>
                      <tbody>
                          ${list.map((item) => html`<tr data-clickable="1" data-act="ac-tuition-open" data-hk="${item.nhhk}">
                              <td><div class="sub-name">${item.ten_hoc_ky || item.nhhk}</div><div class="sub-sub">${item.ten_nhom_ct || ""}</div></td>
                              <td class="r num">${formatVnd(item.phai_thu)}</td>
                              <td class="r num">${formatVnd(item.da_thu)}</td>
                              <td class="r num">${formatVnd(item.mien_giam)}</td>
                              <td class="r">${num(item.con_no) > 0 ? html`<span class="chip chip-warn">${formatVnd(item.con_no)}</span>` : html`<span class="chip chip-ok">0 ₫</span>`}</td>
                          </tr>`)}
                      </tbody>
                  </table></div>`
                : html`<div class="empty">${icon("wallet", 24)}<h4>Chưa có dữ liệu học phí</h4></div>`}
        </div>`;
}

async function openTuitionDetail(hk) {
    openSheet("Chi tiết học phí", `Học kỳ ${hk}`, html`<div class="empty">Đang tải chi tiết…</div>`);
    try {
        const d = (await tuitionDetail(Number(hk))) || {};
        const phai = d.ds_phai_thu || [];
        const thu = d.ds_da_thu || [];
        const totalPhai = phai.reduce((sum, item) => sum + num(item.phai_thu), 0);
        const totalThu = thu.reduce((sum, item) => sum + num(item.da_thu), 0);
        const mien = d.ds_mien_giam || [];
        openSheet(
            "Chi tiết học phí",
            `Học kỳ ${hk}`,
            html`
                <div class="grid grid-3" style="gap:10px;margin-bottom:14px">
                    ${mini("Phải thu", formatVnd(totalPhai))}
                    ${mini("Đã thu", formatVnd(totalThu))}
                    ${mini("Còn nợ", formatVnd(Math.max(0, totalPhai - totalThu)))}
                </div>
                <div class="field-label">Các khoản phải thu (${phai.length})</div>
                ${phai.length
                    ? html`<div class="table-wrap" style="border-radius:12px;overflow:hidden;background:var(--md-surface-container-highest)">
                          <table><thead><tr><th>Diễn giải</th><th class="r">TC</th><th class="r">Học phí</th><th class="r">Phải thu</th></tr></thead>
                              <tbody>${phai.map((item) => html`<tr>
                                  <td>${item.dien_giai || item.ma_mon || "--"}</td>
                                  <td class="r num">${item.so_tin_chi || "--"}</td>
                                  <td class="r num">${formatVnd(item.hoc_phi)}</td>
                                  <td class="r num"><b>${formatVnd(item.phai_thu)}</b></td>
                              </tr>`)}</tbody></table>
                      </div>`
                    : html`<div class="muted" style="font-size:12.5px">Không có khoản phải thu.</div>`}
                <div class="field-label" style="margin-top:16px">Đã thanh toán (${thu.length})</div>
                ${thu.length
                    ? html`<div class="list" style="border-radius:12px;overflow:hidden;background:var(--md-surface-container-highest)">
                          ${thu.map((item) => html`<div class="row">
                              <div class="grow"><div class="t1">${item.noi_dung_thu || item.dien_giai || "Thanh toán"}</div><div class="t2">${formatDate(item.ngay_thu)}</div></div>
                              <span class="chip chip-ok">${formatVnd(item.da_thu)}</span>
                          </div>`)}
                      </div>`
                    : html`<div class="muted" style="font-size:12.5px">Chưa có giao dịch thanh toán.</div>`}
                ${mien.length ? html`<div class="field-label" style="margin-top:16px">Miễn giảm (${mien.length})</div>` : ""}
                ${d.is_tg_dong_hoc_phi
                    ? html`<div class="banner" style="margin-top:14px">${icon("info", 15)}Học kỳ này đang trong thời gian đóng học phí. Thanh toán online trên cổng DKMH (mục Đóng học phí).</div>`
                    : ""}`,
        );
    } catch (error) {
        openSheet("Chi tiết học phí", "Lỗi tải chi tiết", html`<div class="banner banner-danger">${icon("alert", 15)}${error.message}</div>`);
    }
}

/* ---------------------------------- CTĐT ---------------------------------- */

function ctdtBody() {
    const state = ac.ctdt;
    if (state.error && !state.data) return errorCard(state.error, "ac-reload");
    const d = state.data || {};
    const semesters = d.ds_CTDT_hocky || [];
    const all = semesters.flatMap((sem) => sem.ds_CTDT_mon_hoc || []);
    const totalTc = all.reduce((sum, item) => sum + num(item.so_tin_chi), 0);
    const doneCourses = all.filter((item) => isX(item.mon_da_dat));
    const doneTc = doneCourses.reduce((sum, item) => sum + num(item.so_tin_chi), 0);
    const major = (d.ds_nganh_sinh_vien || [])[0]?.ten_nganh || "";
    return html`
        ${state.error ? html`<div class="banner" style="margin-bottom:12px">${icon("info", 15)}${state.error}</div>` : ""}
        <div class="grid grid-4" style="margin-bottom:14px">
            <div class="stat"><span class="k">Ngành</span><span class="v" style="font-size:20px">${major || "CTĐT"}</span><span class="f">${semesters.length} học kỳ</span></div>
            <div class="stat"><span class="k">Tín chỉ CTĐT</span><span class="v">${totalTc}</span><span class="f">${all.length} môn học</span></div>
            <div class="stat"><span class="k">Đã đạt</span><span class="v" data-tone="ok">${doneTc}</span><span class="f">${doneCourses.length} môn</span></div>
            <div class="stat"><span class="k">Còn lại</span><span class="v" data-tone="warn">${Math.max(0, totalTc - doneTc)}</span><span class="f">${all.length - doneCourses.length} môn</span></div>
        </div>
        <div class="card">
            <div class="card-head">${icon("book", 15)}<h3>Chương trình đào tạo</h3>
                <span class="right chip">${all.length} môn · ${totalTc} TC</span></div>
            ${semesters.length
                ? semesters.map((sem, index) => ctdtSemester(sem, index === 0))
                : html`<div class="empty">${icon("book", 24)}<h4>Chưa có dữ liệu chương trình đào tạo</h4></div>`}
        </div>`;
}

function ctdtSemester(sem, first) {
    const key = String(sem.hoc_ky);
    const open = ac.ctdt.open[key] !== undefined ? Boolean(ac.ctdt.open[key]) : first;
    const list = sem.ds_CTDT_mon_hoc || [];
    const passed = list.filter((item) => isX(item.mon_da_dat));
    const tc = list.reduce((sum, item) => sum + num(item.so_tin_chi), 0);
    return html`<div class="term">
        <div class="term-head" data-act="ac-ctdt-toggle" data-key="${sem.hoc_ky}" data-open="${open ? "1" : ""}">
            ${icon("chevronR", 15, 2)}
            <span class="name">${sem.ten_hoc_ky || `Học kỳ ${sem.hoc_ky}`}</span>
            <span class="chip chip-ok">${passed.length}/${list.length} đạt</span>
            <span class="chip">${tc} TC</span>
        </div>
        ${open
            ? html`<div class="table-wrap"><table>
                  <thead><tr><th>Môn học</th><th class="r" style="width:52px">TC</th><th style="width:130px">Khối kiến thức</th><th class="r" style="width:120px">Trạng thái</th></tr></thead>
                  <tbody>
                      ${list.map((item) => {
                          const passedItem = isX(item.mon_da_dat);
                          const studying = !passedItem && isX(item.mon_da_hoc);
                          return html`<tr>
                              <td>
                                  <div class="sub-name">${item.ten_mon || item.ma_mon}${isX(item.mon_cot_loi) ? html` <span class="muted" style="font-size:11px">· cốt lõi</span>` : ""}</div>
                                  <div class="sub-sub">${item.ma_mon || ""}${item.ten_mon_eg ? ` · ${item.ten_mon_eg}` : ""}</div>
                              </td>
                              <td class="r num">${item.so_tin_chi || "--"}</td>
                              <td class="muted">${item.nhom_tc || "--"}</td>
                              <td class="r">${passedItem
                                  ? html`<span class="chip chip-ok">Đã đạt</span>`
                                  : studying
                                    ? html`<span class="chip chip-tint">Đang học</span>`
                                    : isX(item.mon_bat_buoc)
                                      ? html`<span class="chip">Bắt buộc</span>`
                                      : html`<span class="chip">Tự chọn</span>`}</td>
                          </tr>`;
                      })}
                  </tbody>
              </table></div>`
            : ""}
    </div>`;
}

/* ------------------------------ Môn tiên quyết ------------------------------ */

function prereqBody() {
    const state = ac.prereq;
    if (state.error && !state.data) return errorCard(state.error, "ac-reload");
    const rows = state.data?.ds_mon_tien_quyet || [];
    if (!rows.length) {
        return html`<div class="card"><div class="empty">${icon("book", 24)}<h4>Chưa có môn học tiên quyết nào</h4>
            <div>Dữ liệu môn tiên quyết/học trước của chương trình bạn chưa được công bố hoặc học kỳ này không có.</div></div></div>`;
    }
    return html`<div class="card">
        <div class="card-head">${icon("book", 15)}<h3>Môn học tiên quyết</h3><span class="right chip">${rows.length} mục</span></div>
        <div class="table-wrap"><table>
            <thead><tr><th>Môn học</th><th>Môn tiên quyết / học trước</th><th>Loại</th></tr></thead>
            <tbody>
                ${rows.map((item) => {
                    const subject = item.ten_mon || item.ten_mon_hoc || item.ma_mon || item.ma_mon_hoc || "--";
                    const pre = item.ten_mon_tien_quyet || item.mon_tien_quyet || item.ten_mon_truoc || item.ma_mon_tien_quyet || "--";
                    const kind = item.ten_loai || item.loai_tien_quyet || item.mieu_ta || item.loai || "--";
                    return html`<tr><td><div class="sub-name">${subject}</div><div class="sub-sub">${item.ma_mon || ""}</div></td><td>${pre}</td><td class="muted">${kind}</td></tr>`;
                })}
            </tbody>
        </table></div>
    </div>`;
}

/* -------------------------------- Thông báo -------------------------------- */

function noticesBody() {
    const state = ac.notices;
    if (state.error && !state.data) return errorCard(state.error, "ac-reload");
    const list = state.data?.ds_thong_bao || [];
    if (!list.length) {
        return html`<div class="card"><div class="empty">${icon("bell", 26)}<h4>Chưa có thông báo nào</h4>
            <div>Hiện không có thông báo mới từ ban quản trị cổng đào tạo.</div></div></div>`;
    }
    return html`<div class="card">
        <div class="card-head">${icon("bell", 15)}<h3>Thông báo từ ban quản trị</h3><span class="right chip">${list.length}</span></div>
        <div class="list">
            ${list.map((item, index) => html`<div class="row" data-clickable="1" data-act="ac-notice-open" data-index="${index}">
                <div class="grow">
                    <div class="t1" style="white-space:normal">${item.tieu_de || item.chu_de || "(không tiêu đề)"}</div>
                    <div class="t2">${formatDate(item.ngay_gui)}${item.nguoi_gui || item.ten_nguoi_gui ? ` · ${item.nguoi_gui || item.ten_nguoi_gui}` : ""}</div>
                </div>
                <span class="chip">${icon("chevronR", 12)}</span>
            </div>`)}
        </div>
    </div>`;
}

function openNotice(item) {
    const meta = [formatDate(item.ngay_gui), item.nguoi_gui || item.ten_nguoi_gui].filter(Boolean).join(" · ");
    openSheet(item.tieu_de || item.chu_de || "Thông báo", meta, html`<div class="rich-html">${safeHtml(sanitizeRich(item.noi_dung || item.noidung || ""))}</div>`);
}

/* --------------------------------- Lý lịch --------------------------------- */

function profileBody() {
    const p = ac.profile;
    if (p.error && !p.dash) return errorCard(p.error, "ac-reload");
    const dash = p.dash || {};
    const info = dash.thong_tin || {};
    const sum = dash.tong_hop || {};
    const addr = p.address || {};
    const latestGrades = data.grades?.ds_diem_hocky?.[0];
    const earned = Number(latestGrades?.so_tin_chi_dat_tich_luy || sum.so_tc_tich_luy || 0);
    const totalTc = Number(sum.tong_tc_ctdt || 0);
    const termCode = Number(sum.nhhk_hien_tai) > 0 ? sum.nhhk_hien_tai : Number(info.hk_chinh_thu) > 0 ? info.hk_chinh_thu : "";
    const warnRaw = info.hoc_vu_canh_bao;
    const warn = !warnRaw || /^(false|none|null|0)$/i.test(String(warnRaw).trim()) ? "Không" : String(warnRaw);
    return html`
        <div class="grid grid-2">
            <div class="card">
                <div class="card-head">${icon("user", 15)}<h3>Thông tin sinh viên</h3></div>
                <div class="card-body">
                    <div class="kv">
                        <dt>Họ tên</dt><dd>${info.ho_ten || "--"}</dd>
                        <dt>MSSV</dt><dd class="num">${info.ma_sv || "--"}</dd>
                        <dt>Ngày sinh</dt><dd class="num">${formatDate(info.ngay_sinh) || "--"}</dd>
                        <dt>Giới tính</dt><dd>${info.gioi_tinh || "--"}</dd>
                        <dt>CCCD</dt><dd class="num">${info.cccd || "--"}</dd>
                        <dt>Email</dt><dd>${info.email || "--"}</dd>
                        <dt>Điện thoại</dt><dd class="num">${info.dien_thoai || "--"}</dd>
                        <dt>Lớp</dt><dd>${info.lop || "--"}</dd>
                        <dt>Khoa</dt><dd>${info.khoa || "--"}</dd>
                        <dt>Ngành</dt><dd>${info.nganh || "--"}</dd>
                        <dt>Niên khoá</dt><dd>${info.nien_khoa || "--"}</dd>
                        <dt>Bậc / hệ</dt><dd>${info.bac_he || "--"}</dd>
                        <dt>Chương trình</dt><dd>${info.chuong_trinh || "--"}</dd>
                    </div>
                </div>
            </div>
            <div class="eval-col">
                <div class="card">
                    <div class="card-head">${icon("cap", 15)}<h3>Học vụ</h3></div>
                    <div class="card-body">
                        <div class="kv">
                            <dt>Học kỳ chính thức</dt><dd>${termCode ? `Học kỳ ${termCode}` : "--"}</dd>
                            <dt>Số năm / học kỳ</dt><dd class="num">${info.so_nam || "--"} năm · ${info.so_hk_chinh || "--"} HK</dd>
                            <dt>Tín chỉ tích luỹ</dt><dd class="num">${totalTc ? `${earned}/${totalTc} TC` : earned ? `${earned} TC` : "--"}</dd>
                            <dt>Điểm rèn luyện</dt><dd>${sum.diem_ren_luyen ? `${sum.diem_ren_luyen}${sum.xep_loai_ren_luyen ? ` · ${sum.xep_loai_ren_luyen}` : ""}` : "--"}</dd>
                            <dt>Cảnh báo học vụ</dt><dd>${warn}</dd>
                            <dt>Tình trạng</dt><dd>${info.hien_dien || "--"}</dd>
                            <dt>Cố vấn học tập</dt><dd>${info.co_van_hoc_tap || "--"}</dd>
                            <dt>Email cố vấn</dt><dd>${info.email_co_van || "--"}</dd>
                        </div>
                    </div>
                </div>
                <div class="card">
                    <div class="card-head">${icon("pin", 15)}<h3>Địa chỉ</h3></div>
                    <div class="card-body">
                        <div class="kv">
                            <dt>Nơi sinh</dt><dd>${addr.noi_sinh || "--"}</dd>
                            <dt>Địa chỉ liên lạc</dt><dd>${addr.dia_chi_ll || "--"}</dd>
                            <dt>Địa chỉ hộ khẩu</dt><dd>${addr.dia_chi_hk || "--"}</dd>
                        </div>
                        ${p.addressMessage ? html`<div class="banner" style="margin-top:12px">${icon("info", 15)}${p.addressMessage}</div>` : ""}
                        <div class="muted" style="margin-top:12px;font-size:12px;line-height:1.5">
                            Việc chỉnh sửa lý lịch và địa chỉ mới thực hiện trên cổng DKMH (Cập nhật thông tin lý lịch / Cập nhật địa chỉ mới).
                        </div>
                    </div>
                </div>
            </div>
        </div>`;
}

/* --------------------------------- Góp ý --------------------------------- */

function feedbackBody(ctx) {
    const f = ac.feedback;
    const categories = f.categories || [];
    return html`<div class="eval-cols">
        <div class="eval-col">
            <div class="card">
                <div class="card-head">${icon("edit", 15)}<h3>Gửi ý kiến</h3></div>
                <div class="card-body" style="display:flex;flex-direction:column;gap:12px">
                    <div class="field">
                        <label for="fb-cat">Phân loại</label>
                        <select class="input" id="fb-cat">
                            ${categories.length
                                ? categories.map((cat) => html`<option value="${cat.id_phan_loai ?? cat.id ?? ""}">${cat.ten_phan_loai || cat.ten || cat.mo_ta || cat.noi_dung || "Phân loại"}</option>`)
                                : html`<option value="">Khác</option>`}
                        </select>
                    </div>
                    <div class="field">
                        <label for="fb-subject">Chủ đề</label>
                        <input class="input" id="fb-subject" placeholder="Ví dụ: Đề nghị mở thêm lớp học phần…" maxlength="200" />
                    </div>
                    <div class="field">
                        <label for="fb-content">Nội dung</label>
                        <textarea class="input textarea" id="fb-content" placeholder="Nội dung góp ý gửi ban quản trị cổng đào tạo"></textarea>
                    </div>
                    ${f.errorSend ? html`<div class="banner banner-danger">${icon("alert", 15)}${f.errorSend}</div>` : ""}
                    <div class="run-actions">
                        <button class="btn btn-primary" data-act="ac-feedback-send">${icon("check", 15)}Gửi ý kiến</button>
                    </div>
                </div>
            </div>
        </div>
        <div class="eval-col">
            <div class="card">
                <div class="card-head">${icon("list", 15)}<h3>Ý kiến đã gửi</h3><span class="right chip">${f.items.length}</span></div>
                ${f.items.length
                    ? html`<div class="list eval-scroll-lg">
                          ${f.items.map((item) => html`<div class="row" style="align-items:flex-start;flex-direction:column;gap:6px">
                              <div style="display:flex;width:100%;gap:8px;align-items:center">
                                  <div class="grow"><div class="t1" style="white-space:normal">${item.chu_de || "(không chủ đề)"}</div>
                                      <div class="t2">${formatDate(item.ngay_gui)}</div></div>
                                  <span class="chip ${item.noi_dung_tra_loi ? "chip-ok" : "chip-warn"}">${item.noi_dung_tra_loi ? "Đã trả lời" : "Chờ trả lời"}</span>
                              </div>
                              <div class="rich-html" style="font-size:12.5px">${safeHtml(sanitizeRich(item.noi_dung || ""))}</div>
                              ${item.noi_dung_tra_loi
                                  ? html`<div class="banner banner-ok" style="width:100%;align-items:flex-start;font-size:12px">${icon("info", 14)}<div>${safeHtml(sanitizeRich(item.noi_dung_tra_loi))}</div></div>`
                                  : ""}
                          </div>`)}
                      </div>`
                    : html`<div class="empty" style="padding:28px">${icon("edit", 24)}<h4>Chưa gửi ý kiến nào</h4>
                          <div>Ý kiến đã gửi sẽ hiện ở đây kèm phản hồi từ nhà trường.</div></div>`}
            </div>
        </div>
    </div>`;
}

async function sendFeedback(ctx, root) {
    const f = ac.feedback;
    const idPhanLoai = root.querySelector("#fb-cat")?.value || "";
    const chuDe = root.querySelector("#fb-subject")?.value.trim() || "";
    const noiDung = root.querySelector("#fb-content")?.value.trim() || "";
    if (!chuDe || !noiDung) {
        f.errorSend = "Nhập đủ chủ đề và nội dung góp ý.";
        return ctx.reload({ transition: "none" });
    }
    f.errorSend = "";
    let info = data.dashboard?.thong_tin;
    if (!info) {
        try {
            const dash = await studentDashboard();
            data.dashboard = dash;
            info = dash?.thong_tin;
        } catch {
            info = null;
        }
    }
    const maNguoiGui = info?.ma_sv || ctx.session.username || "";
    const tenNguoiGui = info?.ho_ten || ctx.session.name || maNguoiGui;
    if (!maNguoiGui || !tenNguoiGui) {
        f.errorSend = "Không xác định được người gửi.";
        return ctx.reload({ transition: "none" });
    }
    const ok = await confirmAction({
        title: "Gửi ý kiến tới nhà trường?",
        desc: `Chủ đề: ${chuDe}. Góp ý được gửi tới ban quản trị cổng DKMH dưới tên ${tenNguoiGui} (${maNguoiGui}).`,
        confirm: "Gửi ý kiến",
    });
    if (!ok) return;
    try {
        const res = await feedbackCreate({
            chuDe,
            noiDung,
            idPhanLoai,
            maNguoiGui,
            tenNguoiGui,
            ngayGui: nowLocalIso(),
        });
        if (Array.isArray(res?.ds_y_kien)) ac.feedback.items = res.ds_y_kien;
        else ac.feedback.loaded = false;
        toast("Đã gửi ý kiến tới nhà trường.", "ok");
        await ctx.reload({ transition: "none" });
    } catch (error) {
        f.errorSend = error.message || "Không gửi được ý kiến.";
        await ctx.reload({ transition: "none" });
    }
}

/* -------------------------------- Tiện ích -------------------------------- */

function errorCard(message, act) {
    return html`<div class="card"><div class="empty">
        ${icon("alert", 26)}<h4>Không tải được dữ liệu</h4><div>${message}</div>
        <button class="btn btn-primary" data-act="${act}">${icon("refresh", 15)}Thử lại</button>
    </div></div>`;
}

function mini(label, value) {
    return html`<div class="mini"><span>${label}</span><b class="num">${value}</b></div>`;
}

const safeHtml = (value) => ({ __html: String(value || "") });

function sanitizeRich(raw) {
    const doc = new DOMParser().parseFromString(String(raw || ""), "text/html");
    doc.querySelectorAll("script, style, iframe, object, embed, link, meta, form, input, button, select, textarea").forEach((node) => node.remove());
    doc.querySelectorAll("*").forEach((element) => {
        for (const attr of [...element.attributes]) {
            const name = attr.name.toLowerCase();
            if (name.startsWith("on") || name === "srcdoc") element.removeAttribute(attr.name);
            else if ((name === "href" || name === "src") && /^\s*javascript:/i.test(attr.value)) element.removeAttribute(attr.name);
        }
    });
    return doc.body.innerHTML;
}

const num = (value) => {
    const parsed = Number(String(value ?? "").replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
};

const isX = (value) => {
    if (value === true || value === 1) return true;
    const text = String(value ?? "").trim().toLowerCase();
    return text === "x" || text === "1" || text === "true";
};

const formatVnd = (value) =>
    new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Math.round(num(value))) + " ₫";

function formatDate(value) {
    if (!value) return "";
    const text = String(value);
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[3]}/${match[2]}/${match[1]}`;
    return text;
}

function nowLocalIso() {
    const date = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
