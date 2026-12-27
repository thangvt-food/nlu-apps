/* ==========================================================================
   view-evaluation.js — nhóm "Đánh giá": Khảo sát giảng viên (zms) và Điểm
   rèn luyện (dgrl.hcmuaf.edu.vn). Hai công cụ tự động hoá dùng chung bố cục
   cấu hình + nhật ký chạy + xác nhận trước khi ghi.
   ========================================================================== */
import {
    drlClassGrades,
    drlClassList,
    drlLogin,
    drlLogout,
    drlSaveStudent,
    drlStatus,
    drlStudentDetail,
    openExternal,
    surveyForms,
    surveyQuestions,
    surveySubmit,
} from "./api.js";
import { closeSheet, confirmAction, openSheet, toast } from "./ui.js";
import { html, icon } from "./util.js";

const SCORE_CONFIG = {
    groups: [
        {
            name: "I. Ý thức học tập",
            items: [
                { id: "diemlop1", label: "NCKH, CLB học thuật", max: 5, default: 0 },
                { id: "diemlop2", label: "Đi học đúng giờ, nghiêm túc", max: 5, default: 5 },
                { id: "diemlop3", label: "Không bị cấm thi, bỏ thi", max: 5, default: 5 },
                { id: "diemlop4", label: "Kết quả học tập >= 2.5", max: 5, default: 0 },
            ],
        },
        {
            name: "II. Chấp hành quy định, nội quy",
            items: [
                { id: "diemlop6", label: "Vệ sinh, bảo vệ tài sản", max: 5, default: 5 },
                { id: "diemlop7", label: "Nội quy KTX, nơi cư trú", max: 5, default: 0 },
                { id: "diemlop8", label: "Sinh hoạt lớp đầy đủ", max: 10, default: 0 },
                { id: "diemlop9", label: "Nếp sống văn hóa", max: 5, default: 5 },
            ],
        },
        {
            name: "III. Hoạt động CT-XH, Văn-Thể",
            items: [
                { id: "diemlop11", label: "Hoạt động Chính trị - Xã hội", max: 5, default: 5 },
                { id: "diemlop12", label: "Công ích, tình nguyện", max: 10, default: 5 },
                { id: "diemlop13", label: "Phòng chống tệ nạn", max: 5, default: 5 },
            ],
        },
        {
            name: "IV. Phẩm chất công dân",
            items: [
                { id: "diemlop15", label: "Chủ trương, chính sách", max: 5, default: 5 },
                { id: "diemlop16", label: "Ứng xử văn hóa", max: 5, default: 5 },
                { id: "diemlop17", label: "An ninh trật tự, giao thông", max: 5, default: 5 },
                { id: "diemlop18", label: "Giúp đỡ bạn bè", max: 10, default: 0 },
            ],
        },
        {
            name: "V. Ý thức cán bộ, thành tích ĐB",
            items: [
                { id: "diemlop20", label: "Thành tích đặc biệt", max: 5, default: 0 },
                { id: "diemlop21", label: "Cán bộ lớp, Đoàn, Hội", max: 5, default: 0 },
            ],
        },
    ],
};
const SCORE_ITEMS = SCORE_CONFIG.groups.flatMap((group) => group.items);

const defaultScores = () => Object.fromEntries(SCORE_ITEMS.map((item) => [item.id, item.default]));

const ev = {
    tab: "survey",
    survey: {
        loaded: false,
        loading: false,
        error: "",
        forms: [],
        formId: "",
        selected: new Set(),
        score: 5,
        random45: false,
        textGv: "",
        textTruong: "",
        skipDone: true,
        running: false,
        stop: false,
        logs: [],
    },
    drl: {
        checking: true,
        loggedIn: false,
        username: "",
        loginError: "",
        listState: "idle",
        listError: "",
        students: [],
        scores: defaultScores(),
        running: false,
        stop: false,
        logs: [],
        subTab: "mass",
        gradesState: "idle",
        gradesError: "",
        grades: [],
        search: "",
        graderMssv: "",
        graderError: "",
        graderBucket: null,
        graderIds: null,
    },
};

export default {
    id: "danh-gia",
    label: "Đánh giá",
    icon: "star",
    title: "Đánh giá",
    async render(ctx) {
        if (ctx.session.demo) {
            ctx.subtitle = "Cần đăng nhập thật";
            return gateCard("Tính năng cần cổng đào tạo thật", "Khảo sát và Điểm rèn luyện đọc/ghi trực tiếp lên hệ thống của trường nên không có dữ liệu mẫu.");
        }
        if (!ctx.session.logged_in) {
            ctx.subtitle = "Chưa đăng nhập";
            return gateCard("Cần đăng nhập cổng đào tạo", "Đăng nhập DKMH để dùng Khảo sát giảng viên; phần Rèn luyện dùng tài khoản riêng của hệ thống DRL.");
        }
        if (ev.tab === "survey") {
            await ensureSurvey(ctx);
            ctx.subtitle = "Khảo sát giảng viên & Điểm rèn luyện";
            return evaluationShell(ctx, surveyTab(ctx));
        }
        await ensureDrl(ctx);
        ctx.subtitle = "Khảo sát giảng viên & Điểm rèn luyện";
        return evaluationShell(ctx, drlTab(ctx));
    },
    wire(ctx) {
        const root = ctx.content;
        root.onclick = async (event) => {
            const element = event.target.closest("[data-act]");
            if (!element) return;
            const act = element.dataset.act;
            if (act === "login") return ctx.openLogin();
            if (act === "ev-tab") {
                ev.tab = element.dataset.tab;
                return ctx.reload({ transition: "none" });
            }
            if (ev.tab === "survey") return wireSurvey(ctx, root, act, element);
            return wireDrl(ctx, root, act, element, event);
        };
        root.onchange = async (event) => {
            const target = event.target;
            if (target.dataset.field === "survey-form") {
                ev.survey.formId = target.value;
                syncSurveySelection();
                await ctx.reload({ transition: "none" });
            } else if (target.dataset.check === "random45") {
                ev.survey.random45 = target.checked;
                await ctx.reload({ transition: "none" });
            } else if (target.dataset.check === "skipDone") {
                ev.survey.skipDone = target.checked;
                syncSurveySelection();
                await ctx.reload({ transition: "none" });
            }
        };
        root.oninput = (event) => {
            const target = event.target;
            if (target.dataset.surveyText) {
                ev.survey[target.dataset.surveyText] = target.value;
            } else if (target.dataset.scoreInput) {
                ev.drl.scores[target.dataset.scoreInput] = target.value;
            } else if (target.dataset.field === "drl-search") {
                filterDrlRows(root, target.value);
            }
        };
    },
};

function gateCard(title, desc) {
    return html`<div class="card"><div class="empty">
        ${icon("key", 26)}<h4>${title}</h4>
        <div style="max-width:440px">${desc}</div>
        <button class="btn btn-primary" data-act="login">${icon("key", 15)}Đăng nhập cổng DKMH</button>
    </div></div>`;
}

function evaluationShell(ctx, body) {
    return html`
        <div class="tkb-toolbar">
            <div class="segmented">
                <button data-act="ev-tab" data-tab="survey" data-active="${ev.tab === "survey" ? "1" : ""}">${icon("star", 14)}Khảo sát giảng viên</button>
                <button data-act="ev-tab" data-tab="drl" data-active="${ev.tab === "drl" ? "1" : ""}">${icon("doc", 14)}Điểm rèn luyện</button>
            </div>
            <div class="spacer"></div>
            ${ev.tab === "drl" && ev.drl.loggedIn
                ? html`<button class="btn btn-sm" data-act="drl-logout">${icon("logout", 14)}Đăng xuất DRL</button>`
                : ""}
        </div>
        ${body}`;
}

/* ============================ Khảo sát giảng viên ============================ */

async function ensureSurvey(ctx) {
    const s = ev.survey;
    if (s.loading || (s.loaded && !s.error)) return;
    s.loading = true;
    try {
        const res = await surveyForms();
        const list = res?.data?.ds_form_danh_gia || [];
        s.forms = list;
        s.error = "";
        if (list.length && !list.some((form) => form.id_form_danh_gia === s.formId)) {
            s.formId = list[0].id_form_danh_gia;
        }
        syncSurveySelection();
    } catch (error) {
        s.error = error.message || "Không tải được danh sách khảo sát.";
        if (error.code === "no_session" || error.code === "expired") ctx.openLogin(error.message);
    } finally {
        s.loading = false;
        s.loaded = true;
    }
}

function currentSurveyForm() {
    return ev.survey.forms.find((form) => form.id_form_danh_gia === ev.survey.formId) || null;
}

function syncSurveySelection() {
    const s = ev.survey;
    const form = currentSurveyForm();
    const pending = (form?.ds_doi_tuong || []).filter((item) => !item.is_tra_loi).map((item) => item.id_ds_doi_tuong);
    s.selected = new Set(pending);
}

function surveyTab(ctx) {
    const s = ev.survey;
    if (s.error && !s.forms.length) return errorCard(s.error, "survey-reload");
    if (!s.forms.length) {
        return html`<div class="card"><div class="empty">${icon("star", 26)}<h4>Chưa có đợt khảo sát nào</h4>
            <div>Học kỳ này chưa mở phiếu đánh giá giảng viên.</div>
            <button class="btn" data-act="survey-reload">${icon("refresh", 15)}Tải lại</button>
        </div></div>`;
    }
    const form = currentSurveyForm();
    const items = form?.ds_doi_tuong || [];
    const done = items.filter((item) => item.is_tra_loi).length;
    const pending = items.length - done;
    const pool = s.skipDone ? items.filter((item) => !item.is_tra_loi) : items;
    const allSelected = pool.length > 0 && pool.every((item) => s.selected.has(item.id_ds_doi_tuong));
    const chosen = items.filter((item) => s.selected.has(item.id_ds_doi_tuong)).length;

    return html`
        <div class="banner" style="margin-bottom:14px">
            ${icon("info", 15)}
            <div class="grow">Phiếu khảo sát được gửi trực tiếp lên cổng DKMH và tính vào tiến độ đánh giá. Kiểm tra kỹ mức điểm và góp ý trước khi gửi hàng loạt.</div>
        </div>
        <div class="grid grid-4" style="margin-bottom:14px">
            <div class="stat"><span class="k">Đợt khảo sát</span><span class="v">${s.forms.length}</span><span class="f">${form?.ma_form_danh_gia || "--"}</span></div>
            <div class="stat"><span class="k">Tổng môn / GV</span><span class="v">${items.length}</span><span class="f">${form?.ten_form_danh_gia || ""}</span></div>
            <div class="stat"><span class="k">Đã làm</span><span class="v" data-tone="ok">${done}</span><span class="f">Đã nộp trên hệ thống</span></div>
            <div class="stat"><span class="k">Chưa làm</span><span class="v" data-tone="warn">${pending}</span><span class="f">Đang chọn ${chosen} mục</span></div>
        </div>
        <div class="eval-cols">
            <div class="eval-col">
                <div class="card">
                    <div class="card-head">${icon("star", 15)}<h3>Đợt khảo sát & môn / giảng viên</h3>
                        <div class="right">
                            <button class="btn btn-sm" data-act="survey-reload">${icon("refresh", 14)}Tải lại</button>
                        </div>
                    </div>
                    <div class="card-body" style="padding-bottom:6px">
                        <select class="input" data-field="survey-form" style="width:100%" ${s.running ? "disabled" : ""}>
                            ${s.forms.map((item) => html`<option value="${item.id_form_danh_gia}" ${item.id_form_danh_gia === s.formId ? "selected" : ""}>
                                ${item.ma_form_danh_gia} — ${item.ten_form_danh_gia} (${(item.ds_doi_tuong || []).length})
                            </option>`)}
                        </select>
                    </div>
                    <div class="filter-row" style="padding-top:8px">
                        <button class="btn btn-sm" data-act="survey-toggle-all" ${s.running ? "disabled" : ""}>
                            ${icon(allSelected ? "x" : "check", 13)}${allSelected ? "Bỏ chọn" : "Chọn tất cả"}
                        </button>
                        <span class="muted" style="margin-left:auto;font-size:12px">${pool.length} mục khả dụng</span>
                    </div>
                    <div class="list eval-scroll">
                        ${items.map((item) => {
                            const active = s.selected.has(item.id_ds_doi_tuong);
                            const locked = s.skipDone && item.is_tra_loi;
                            return html`<div class="row" data-clickable="${locked || s.running ? "0" : "1"}"
                                data-act="${locked || s.running ? "none" : "survey-toggle"}" data-id="${item.id_ds_doi_tuong}"
                                style="${locked ? "opacity:.45" : ""}">
                                <span class="select-dot" data-on="${active ? "1" : ""}">${active ? icon("check", 12, 2.4) : ""}</span>
                                <div class="grow">
                                    <div class="t1">${item.ten_doi_tuong || item.ma_doi_tuong}</div>
                                    <div class="t2">${item.ten_bo_sung || ""} · ${item.ma_doi_tuong || ""}</div>
                                </div>
                                <span class="chip ${item.is_tra_loi ? "chip-ok" : "chip-warn"}">${item.is_tra_loi ? "Đã làm" : "Chưa làm"}</span>
                            </div>`;
                        })}
                    </div>
                </div>
            </div>
            <div class="eval-col">
                <div class="card">
                    <div class="card-head">${icon("edit", 15)}<h3>Cấu hình tự động điền</h3></div>
                    <div class="card-body" style="display:flex;flex-direction:column;gap:14px">
                        <div>
                            <div class="field-label">Mức đánh giá cho câu Likert</div>
                            <div class="segmented">
                                ${[1, 2, 3, 4, 5].map((value) => html`<button data-act="survey-score" data-value="${value}"
                                    data-active="${s.score === value && !s.random45 ? "1" : ""}" ${s.random45 || s.running ? "disabled" : ""}>${value}</button>`)}
                            </div>
                            <div class="muted" style="font-size:12px;margin-top:6px">
                                ${s.random45 ? "Đang trộn ngẫu nhiên mức 4 và 5." : s.score === 5 ? "Rất đồng ý / Tốt nhất" : s.score === 4 ? "Đồng ý" : `Mức ${s.score} trên 5`}
                            </div>
                        </div>
                        <label class="check"><input type="checkbox" data-check="random45" ${s.random45 ? "checked" : ""} ${s.running ? "disabled" : ""} />
                            <span>Ngẫu nhiên 4 – 5 điểm cho tự nhiên</span></label>
                        <label class="check"><input type="checkbox" data-check="skipDone" ${s.skipDone ? "checked" : ""} ${s.running ? "disabled" : ""} />
                            <span>Bỏ qua môn đã làm, chỉ gửi môn còn thiếu</span></label>
                        <div class="field">
                            <label for="survey-gv">Góp ý cho giảng viên (câu tự luận)</label>
                            <textarea class="input textarea" id="survey-gv" data-survey-text="textGv" placeholder="Để trống nếu không góp ý" ${s.running ? "disabled" : ""}>${s.textGv}</textarea>
                        </div>
                        <div class="field">
                            <label for="survey-truong">Góp ý cho nhà trường (câu tự luận)</label>
                            <textarea class="input textarea" id="survey-truong" data-survey-text="textTruong" placeholder="Để trống nếu không góp ý" ${s.running ? "disabled" : ""}>${s.textTruong}</textarea>
                        </div>
                        <div class="run-actions">
                            <button class="btn btn-primary" data-act="survey-run" ${s.running || chosen === 0 ? "disabled" : ""}>
                                ${icon(s.running ? "clock" : "check", 15)}${s.running ? "Đang nộp…" : `Gửi ${chosen} khảo sát`}
                            </button>
                            <button class="btn" data-act="survey-preview" ${s.running || chosen === 0 ? "disabled" : ""}>${icon("search", 14)}Xem trước</button>
                            ${s.running ? html`<button class="btn" data-act="survey-stop">${icon("x", 14)}Dừng</button>` : ""}
                        </div>
                    </div>
                </div>
                ${runConsole("survey-log", s.logs, "survey-clear-log")}
            </div>
        </div>`;
}

async function wireSurvey(ctx, root, act, element) {
    const s = ev.survey;
    if (act === "none") return;
    if (act === "survey-reload") {
        s.loaded = false;
        return ctx.reload({ transition: "none" });
    }
    if (act === "survey-score") {
        s.score = Number(element.dataset.value);
        s.random45 = false;
        return ctx.reload({ transition: "none" });
    }
    if (act === "survey-toggle") {
        if (s.running) return;
        const id = element.dataset.id;
        if (s.selected.has(id)) s.selected.delete(id);
        else s.selected.add(id);
        return ctx.reload({ transition: "none" });
    }
    if (act === "survey-toggle-all") {
        if (s.running) return;
        const form = currentSurveyForm();
        const pool = s.skipDone ? (form?.ds_doi_tuong || []).filter((item) => !item.is_tra_loi) : form?.ds_doi_tuong || [];
        const allSelected = pool.length > 0 && pool.every((item) => s.selected.has(item.id_ds_doi_tuong));
        s.selected = allSelected ? new Set() : new Set(pool.map((item) => item.id_ds_doi_tuong));
        return ctx.reload({ transition: "none" });
    }
    if (act === "survey-clear-log") {
        s.logs = [];
        return ctx.reload({ transition: "none" });
    }
    if (act === "survey-stop") {
        s.stop = true;
        toast("Sẽ dừng sau phiếu hiện tại…", "", 1800);
        return;
    }
    if (act === "survey-preview") return previewSurvey(ctx);
    if (act === "survey-run") return runSurvey(ctx);
}

function buildAnswers(questionData) {
    const s = ev.survey;
    const groups = questionData?.ds_nhom_cau_hoi || [];
    const out = [];
    for (const group of groups) {
        for (const question of group.ds_cau_hoi || []) {
            if (question.is_hien_thi === false) continue;
            if (question.kieu_tra_loi === 5) {
                const score = s.random45 ? (Math.random() < 0.5 ? 4 : 5) : s.score;
                out.push({ thu_tu_cau_hoi: question.thu_tu_cau_hoi, tra_loi_danh_gia: String(score), tra_loi_khac: "" });
            } else if (question.kieu_tra_loi === 6) {
                const isGv = String(question.noi_dung_cau_hoi || "").toLowerCase().includes("giảng viên");
                out.push({ thu_tu_cau_hoi: question.thu_tu_cau_hoi, tra_loi_danh_gia: isGv ? s.textGv : s.textTruong, tra_loi_khac: "" });
            } else {
                out.push({ thu_tu_cau_hoi: question.thu_tu_cau_hoi, tra_loi_danh_gia: "", tra_loi_khac: "" });
            }
        }
    }
    return out;
}

async function previewSurvey(ctx) {
    const s = ev.survey;
    const form = currentSurveyForm();
    const firstId = [...s.selected][0];
    const dt = form?.ds_doi_tuong?.find((item) => item.id_ds_doi_tuong === firstId);
    if (!form || !dt) return;
    openSheet("Bộ câu hỏi khảo sát", `${dt.ten_doi_tuong} · ${dt.ten_bo_sung || ""}`, html`<div class="empty">Đang tải câu hỏi…</div>`);
    try {
        const res = await surveyQuestions(form.id_form_danh_gia, dt.id_ds_doi_tuong);
        const groups = res?.data?.ds_nhom_cau_hoi || [];
        const answerLabel = (question) => {
            if (question.kieu_tra_loi === 5) return s.random45 ? "4 – 5" : `${s.score}/5`;
            if (question.kieu_tra_loi === 6) return "Tự luận";
            return "—";
        };
        openSheet(
            "Bộ câu hỏi khảo sát",
            `${dt.ten_doi_tuong} · ${dt.ten_bo_sung || ""}`,
            html`<div class="eval-preview">
                ${groups.map((group) => html`<div class="preview-group">
                    <h4>${group.nhom?.thu_tu_nhom_form || ""}. ${group.nhom?.noi_dung_nhom || "Nhóm câu hỏi"}</h4>
                    ${(group.ds_cau_hoi || []).map((question) => html`<div class="preview-q">
                        <span class="num muted">${question.thu_tu_cau_hoi}.</span>
                        <span class="grow">${question.noi_dung_cau_hoi}</span>
                        <span class="chip chip-tint">${answerLabel(question)}</span>
                    </div>`)}
                </div>`)}
            </div>`,
        );
    } catch (error) {
        openSheet("Bộ câu hỏi khảo sát", "Lỗi tải câu hỏi", html`<div class="banner banner-danger">${icon("alert", 15)}${error.message}</div>`);
    }
}

async function runSurvey(ctx) {
    const s = ev.survey;
    if (s.running) return;
    const form = currentSurveyForm();
    const targets = (form?.ds_doi_tuong || []).filter((item) => s.selected.has(item.id_ds_doi_tuong));
    if (!form || !targets.length) {
        toast("Chưa chọn môn / giảng viên nào.", "danger");
        return;
    }
    const level = s.random45 ? "Ngẫu nhiên 4 – 5 điểm" : `${s.score} điểm`;
    const ok = await confirmAction({
        title: `Gửi ${targets.length} khảo sát?`,
        desc: `Mức đánh giá: ${level}. Dữ liệu được ghi thật vào hệ thống DKMH và không thể hoàn tác; ước tính ~${Math.ceil(targets.length * 1.5)} giây.`,
        confirm: "Gửi khảo sát",
        tone: "danger",
    });
    if (!ok) return;

    s.running = true;
    s.stop = false;
    s.logs = [];
    await ctx.reload({ transition: "none" });
    const root = ctx.content;
    let done = 0;
    let failed = 0;
    addLog(s.logs, root, `Bắt đầu gửi ${targets.length} khảo sát (${level}).`, "info");

    for (const dt of targets) {
        if (s.stop) {
            addLog(s.logs, root, "Đã dừng theo yêu cầu.", "warn");
            break;
        }
        addLog(s.logs, root, `Đang xử lý: ${dt.ten_doi_tuong} (${dt.ten_bo_sung || ""})`, "info");
        try {
            const questions = await surveyQuestions(form.id_form_danh_gia, dt.id_ds_doi_tuong);
            const answers = buildAnswers(questions?.data);
            const result = await surveySubmit(form.id_form_danh_gia, dt.id_ds_doi_tuong, answers);
            if (result?.result === false) throw new Error(result.message || "Cổng DKMH từ chối phiếu.");
            done += 1;
            s.selected.delete(dt.id_ds_doi_tuong);
            addLog(s.logs, root, `Gửi thành công ${done}/${targets.length}: ${dt.ma_doi_tuong} — ${dt.ten_bo_sung || ""}`, "ok");
            markSurveyRow(root, dt.id_ds_doi_tuong);
        } catch (error) {
            failed += 1;
            addLog(s.logs, root, `Lỗi ${dt.ma_doi_tuong || dt.ten_doi_tuong}: ${error.message}`, "err");
            if (error.code === "no_session" || error.code === "expired" || error.code === "auth") break;
        }
        await sleep(1200 + Math.random() * 600);
    }

    s.running = false;
    s.loaded = false;
    addLog(s.logs, root, `Hoàn tất: ${done}/${targets.length} thành công${failed ? `, ${failed} lỗi` : ""}.`, failed ? "warn" : "ok");
    toast(done ? `Đã gửi ${done} khảo sát.` : "Không gửi được khảo sát nào.", done ? "ok" : "danger", 3600);
    await ctx.reload({ transition: "none" });
    scrollLogToEnd(ctx.content);
}

function markSurveyRow(root, id) {
    const row = root.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!row) return;
    row.style.opacity = ev.survey.skipDone ? "0.45" : "";
    const chip = row.querySelector(".chip");
    if (chip) {
        chip.className = "chip chip-ok";
        chip.textContent = "Đã làm";
    }
}

/* ============================= Điểm rèn luyện (DRL) ============================= */

async function ensureDrl(ctx) {
    const d = ev.drl;
    if (d.checking) {
        try {
            const status = await drlStatus();
            d.loggedIn = Boolean(status?.logged_in);
        } catch {
            d.loggedIn = false;
        }
        d.checking = false;
        if (d.loggedIn) d.username = d.username || ctx.session.username || "";
    }
    if (!d.loggedIn) return;
    if (d.listState === "idle" || d.listState === "loading") {
        if (d.listState === "loading") return;
        d.listState = "loading";
        try {
            const raw = await drlClassList();
            d.students = parseDrlClassList(String(raw || "")).map((student) => ({
                ...student,
                status: "pending",
            }));
            d.listState = "done";
            d.listError = "";
        } catch (error) {
            d.listState = "error";
            d.listError = error.message || "Không tải được danh sách lớp.";
            if (error.code === "auth") {
                d.loggedIn = false;
                d.loginError = error.message;
                d.listState = "idle";
            }
        }
    }
    if (d.subTab === "grades" && d.loggedIn && d.gradesState === "idle") {
        d.gradesState = "loading";
        try {
            const raw = await drlClassGrades();
            d.grades = parseDrlClassGrades(String(raw || ""));
            d.gradesState = "done";
            d.gradesError = "";
        } catch (error) {
            d.gradesState = "error";
            d.gradesError = error.message || "Không tải được bảng điểm lớp.";
            if (error.code === "auth") {
                d.loggedIn = false;
                d.loginError = error.message;
            }
        }
    }
}

function drlTab(ctx) {
    const d = ev.drl;
    if (!d.loggedIn) return drlLoginCard(ctx);
    if (d.listState === "error" && !d.students.length) {
        return html`<div class="card"><div class="empty">${icon("alert", 26)}<h4>Không tải được danh sách lớp DRL</h4>
            <div>${d.listError}</div>
            <button class="btn btn-primary" data-act="drl-reload">${icon("refresh", 15)}Thử lại</button>
        </div></div>`;
    }
    if (d.listState === "loading" || d.listState === "idle") {
        return html`<div class="loading-strip"><span></span><span></span><span></span></div>`;
    }
    const done = d.students.filter((student) => student.status === "done").length;
    const failed = d.students.filter((student) => student.status === "error").length;
    return html`
        <div class="tkb-toolbar">
            <div class="segmented">
                <button data-act="drl-sub" data-sub="mass" data-active="${d.subTab === "mass" ? "1" : ""}">Cấp điểm nhanh</button>
                <button data-act="drl-sub" data-sub="grades" data-active="${d.subTab === "grades" ? "1" : ""}">Bảng điểm chi tiết</button>
                <button data-act="drl-sub" data-sub="mssv" data-active="${d.subTab === "mssv" ? "1" : ""}">Chấm theo MSSV</button>
            </div>
            <div class="spacer"></div>
            <span class="chip">Lớp ${d.students.length} SV</span>
            <span class="chip chip-ok">Xong ${done}</span>
            ${failed ? html`<span class="chip chip-danger">Lỗi ${failed}</span>` : ""}
            <button class="btn btn-sm" data-act="drl-reload">${icon("refresh", 14)}Tải lại lớp</button>
        </div>
        ${d.subTab === "mass" ? drlMassTab(ctx) : d.subTab === "grades" ? drlGradesTab(ctx) : drlMssvTab(ctx)}`;
}

function drlLoginCard(ctx) {
    const d = ev.drl;
    return html`<div class="grid grid-2">
        <div class="card">
            <div class="card-head">${icon("doc", 15)}<h3>Đăng nhập Đánh giá rèn luyện</h3></div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:12px">
                <div class="banner">${icon("info", 15)}DRL là hệ thống riêng (dgrl.hcmuaf.edu.vn), dùng MSSV và mật khẩu trường. App chỉ giữ cookie phiên trong bộ nhớ tạm.</div>
                <div class="field">
                    <label for="drl-user">MSSV</label>
                    <input class="input" id="drl-user" value="${d.username || ctx.session.username || ""}" placeholder="Ví dụ 23000000" autocomplete="off" />
                </div>
                <div class="field">
                    <label for="drl-pass">Mật khẩu</label>
                    <input class="input" id="drl-pass" type="password" placeholder="Mật khẩu cổng trường" autocomplete="off" />
                </div>
                ${d.loginError ? html`<div class="banner banner-danger">${icon("alert", 15)}${d.loginError}</div>` : ""}
                <div class="run-actions">
                    <button class="btn btn-primary" data-act="drl-login">${icon("key", 15)}Đăng nhập DRL</button>
                </div>
            </div>
        </div>
        <div class="card">
            <div class="card-head">${icon("clock", 15)}<h3>Lưu ý khi chấm điểm</h3></div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:10px;font-size:13px;color:var(--text-2)">
                <div>• Cấp điểm nhanh ghi điểm thật cho toàn bộ sinh viên còn chờ, mỗi em cách nhau ~1,5 giây.</div>
                <div>• Bảng điểm chi tiết xem minh chứng và sửa điểm từng sinh viên.</div>
                <div>• Chấm theo MSSV chia lớp thành 7 nhóm cố định theo hàm băm MSSV; nhập MSSV của bạn để nhận đúng phần được chia (không bao giờ chứa chính bạn).</div>
            </div>
        </div>
    </div>`;
}

function drlMassTab(ctx) {
    const d = ev.drl;
    const total = SCORE_ITEMS.reduce((sum, item) => sum + Number(item.default || 0), 0);
    return html`<div class="eval-cols">
        <div class="eval-col">
            <div class="card">
                <div class="card-head">${icon("users", 15)}<h3>Danh sách lớp</h3>
                    <div class="right"><span class="chip">${d.students.length} SV</span></div>
                </div>
                <div class="list eval-scroll-lg">
                    ${d.students.map((student) => html`<div class="row" data-drl-student="${student.id}">
                        <div class="grow">
                            <div class="t1">${student.name || student.id}</div>
                            <div class="t2 num">${student.id}</div>
                        </div>
                        <span class="chip ${statusChipCls(student.status)}">${statusLabel(student.status)}</span>
                    </div>`)}
                </div>
            </div>
            ${runConsole("drl-mass-log", d.logs, "drl-clear-log")}
        </div>
        <div class="eval-col">
            <div class="card">
                <div class="card-head">${icon("edit", 15)}<h3>Thang điểm rèn luyện</h3>
                    <div class="right chip">${total} điểm mặc định</div>
                </div>
                <div class="card-body" style="display:flex;flex-direction:column;gap:14px">
                    ${SCORE_CONFIG.groups.map((group) => html`<div class="score-group">
                        <div class="field-label">${group.name}</div>
                        <div class="score-grid">
                            ${group.items.map((item) => html`<label class="score-item">
                                <span>${item.label}</span>
                                <input type="number" class="input score-input" data-score-input="${item.id}"
                                    min="0" max="${item.max}" value="${d.scores[item.id] ?? item.default}" ${d.running ? "disabled" : ""} />
                            </label>`)}
                        </div>
                    </div>`)}
                    <div class="run-actions">
                        <button class="btn btn-primary" data-act="drl-run" ${d.running || !d.students.length ? "disabled" : ""}>
                            ${icon(d.running ? "clock" : "check", 15)}${d.running ? "Đang chấm…" : "Bắt đầu chấm"}
                        </button>
                        ${d.running ? html`<button class="btn" data-act="drl-stop">${icon("x", 14)}Dừng</button>` : ""}
                    </div>
                </div>
            </div>
        </div>
    </div>`;
}

function drlGradesTab(ctx) {
    const d = ev.drl;
    if (d.gradesState === "loading" || d.gradesState === "idle") {
        return html`<div class="loading-strip"><span></span><span></span><span></span></div>`;
    }
    if (d.gradesState === "error" && !d.grades.length) {
        return html`<div class="card"><div class="empty">${icon("alert", 26)}<h4>Không tải được bảng điểm lớp</h4>
            <div>${d.gradesError}</div>
            <button class="btn btn-primary" data-act="drl-reload-grades">${icon("refresh", 15)}Thử lại</button>
        </div></div>`;
    }
    const query = d.search.trim().toLowerCase();
    const rows = d.grades.filter((student) => !query || student.id.toLowerCase().includes(query) || student.name.toLowerCase().includes(query));
    return html`
        <div class="card">
            <div class="card-head">${icon("doc", 15)}<h3>Bảng điểm lớp</h3>
                <div class="right">
                    <input class="input" data-field="drl-search" placeholder="Tìm MSSV hoặc họ tên…" value="${d.search}" style="width:230px" />
                    <button class="btn btn-sm" data-act="drl-reload-grades">${icon("refresh", 14)}Tải lại</button>
                </div>
            </div>
            ${rows.length
                ? html`<div class="table-wrap"><table>
                      <thead><tr><th>MSSV</th><th>Họ tên</th><th>Lớp</th><th>Khoa</th><th>Minh chứng</th><th class="r">Điểm SV</th><th class="r">Trường</th></tr></thead>
                      <tbody>
                          ${rows.map((student) => {
                              const url = proofUrl(student.proof);
                              return html`<tr data-clickable="1" data-act="drl-edit" data-id="${student.id}">
                                  <td class="num">${student.id}</td>
                                  <td>${student.name}</td>
                                  <td>${student.lop || "--"}</td>
                                  <td>${student.khoa || "--"}</td>
                                  <td>${url
                                      ? html`<button class="btn btn-sm" data-act="drl-proof" data-url="${url}">${icon("download", 13)}Folder</button>`
                                      : html`<span class="muted">—</span>`}</td>
                                  <td class="r num">${student.sv || "--"}</td>
                                  <td class="r num">${student.truong || "--"}</td>
                              </tr>`;
                          })}
                      </tbody>
                  </table></div>`
                : html`<div class="empty">${icon("doc", 24)}<h4>Không có sinh viên khớp tìm kiếm</h4></div>`}
        </div>
        <div class="muted" style="margin-top:10px;font-size:12px">Bấm một dòng để xem / sửa điểm chi tiết của sinh viên.</div>`;
}

function drlMssvTab() {
    const d = ev.drl;
    let listHtml = "";
    if (d.graderIds) {
        const assigned = d.students.filter((student) => d.graderIds.includes(student.id));
        listHtml = assigned.length
            ? html`<div class="card" style="margin-top:14px">
                  <div class="card-head">${icon("users", 15)}<h3>Phần được chia — nhóm ${d.graderBucket + 1}/7</h3>
                      <div class="right"><span class="chip">${assigned.length} SV</span></div>
                  </div>
                  <div class="list eval-scroll-lg">
                      ${assigned.map((student) => html`<div class="row">
                          <div class="grow">
                              <div class="t1">${student.name}</div>
                              <div class="t2 num">${student.id}</div>
                          </div>
                          <button class="btn btn-sm" data-act="drl-edit" data-id="${student.id}">${icon("edit", 13)}Chấm điểm</button>
                      </div>`)}
                  </div>
              </div>`
            : html`<div class="card" style="margin-top:14px"><div class="empty">${icon("users", 24)}<h4>Nhóm này chưa có sinh viên</h4></div></div>`;
    }
    return html`
        <div class="card">
            <div class="card-head">${icon("users", 15)}<h3>Chấm theo MSSV</h3></div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:10px">
                <div class="muted" style="font-size:13px;line-height:1.5">
                    Lớp được chia ổn định thành 7 nhóm theo hàm băm MSSV. Nhập MSSV của chấm viên để nhận phần được chia; MSSV của chính bạn luôn bị loại khỏi danh sách chấm.
                </div>
                <div class="filter-row" style="padding:0;gap:8px;align-items:center">
                    <input class="input" id="drl-grader-mssv" placeholder="Nhập MSSV chấm viên" value="${d.graderMssv || ev.drl.username || ""}" style="width:230px" autocomplete="off" />
                    <button class="btn btn-primary" data-act="drl-grader-load">${icon("users", 14)}Nhận danh sách</button>
                </div>
                ${d.graderError ? html`<div class="banner banner-danger">${icon("alert", 15)}${d.graderError}</div>` : ""}
            </div>
        </div>
        ${listHtml}`;
}

async function wireDrl(ctx, root, act, element, event) {
    const d = ev.drl;
    if (act === "drl-login") {
        const username = root.querySelector("#drl-user")?.value.trim() || "";
        const password = root.querySelector("#drl-pass")?.value || "";
        if (!username || !password) {
            d.loginError = "Nhập đủ MSSV và mật khẩu DRL.";
            return ctx.reload({ transition: "none" });
        }
        d.loginError = "";
        toast("Đang đăng nhập DRL…", "", 1500);
        try {
            await drlLogin(username, password);
            d.loggedIn = true;
            d.username = username;
            d.checking = false;
            d.listState = "idle";
            d.gradesState = "idle";
            d.students = [];
            d.grades = [];
            toast("Đã đăng nhập hệ thống DRL.", "ok");
            return ctx.reload({ transition: "none" });
        } catch (error) {
            d.loginError = error.message || "Đăng nhập DRL thất bại.";
            return ctx.reload({ transition: "none" });
        }
    }
    if (act === "drl-logout") {
        try {
            await drlLogout();
        } catch {
            /* bỏ qua */
        }
        Object.assign(d, {
            loggedIn: false,
            loginError: "",
            listState: "idle",
            listError: "",
            students: [],
            scores: defaultScores(),
            grades: [],
            gradesState: "idle",
            subTab: "mass",
            logs: [],
            graderMssv: "",
            graderBucket: null,
            graderIds: null,
            graderError: "",
            running: false,
            stop: false,
        });
        return ctx.reload({ transition: "none" });
    }
    if (act === "drl-sub") {
        d.subTab = element.dataset.sub;
        return ctx.reload({ transition: "none" });
    }
    if (act === "drl-reload") {
        d.listState = "idle";
        d.gradesState = "idle";
        d.grades = [];
        return ctx.reload({ transition: "none" });
    }
    if (act === "drl-reload-grades") {
        d.gradesState = "idle";
        return ctx.reload({ transition: "none" });
    }
    if (act === "drl-clear-log") {
        d.logs = [];
        return ctx.reload({ transition: "none" });
    }
    if (act === "drl-stop") {
        d.stop = true;
        toast("Sẽ dừng sau sinh viên hiện tại…", "", 1800);
        return;
    }
    if (act === "drl-run") return runDrlMass(ctx);
    if (act === "drl-proof") {
        event?.preventDefault();
        event?.stopPropagation();
        try {
            await openExternal(element.dataset.url);
        } catch (error) {
            toast(error.message, "danger");
        }
        return;
    }
    if (act === "drl-edit") {
        event?.stopPropagation();
        return openDrlEdit(ctx, element.dataset.id);
    }
    if (act === "drl-grader-load") {
        const mssv = root.querySelector("#drl-grader-mssv")?.value.trim() || "";
        if (!mssv) {
            d.graderError = "Nhập MSSV chấm viên.";
            return ctx.reload({ transition: "none" });
        }
        d.graderMssv = mssv;
        d.graderBucket = bucketOf(mssv);
        d.graderIds = d.students
            .filter((student) => bucketOf(student.id) === d.graderBucket && student.id !== mssv)
            .map((student) => student.id);
        d.graderError = d.graderIds.length ? "" : `Nhóm ${d.graderBucket + 1}/7 chưa có sinh viên nào.`;
        return ctx.reload({ transition: "none" });
    }
}

function readScoreInputs(root) {
    for (const input of root.querySelectorAll("[data-score-input]")) {
        ev.drl.scores[input.dataset.scoreInput] = input.value;
    }
}

async function runDrlMass(ctx) {
    const d = ev.drl;
    if (d.running) return;
    readScoreInputs(ctx.content);
    const targets = d.students.filter((student) => student.status === "pending");
    if (!targets.length) {
        toast("Không còn sinh viên chờ chấm.", "");
        return;
    }
    const ok = await confirmAction({
        title: `Chấm điểm ${targets.length} sinh viên?`,
        desc: "Điểm rèn luyện theo cấu hình hiện tại sẽ được ghi thật lên dgrl.hcmuaf.edu.vn, mỗi sinh viên cách nhau ~1,5 giây. Không thể hoàn tác.",
        confirm: "Bắt đầu chấm",
        tone: "danger",
    });
    if (!ok) return;

    d.running = true;
    d.stop = false;
    d.logs = [];
    await ctx.reload({ transition: "none" });
    const root = ctx.content;
    let done = 0;
    let failed = 0;
    addLog(d.logs, root, `Bắt đầu chấm ${targets.length} sinh viên.`, "info");

    for (const student of targets) {
        if (d.stop) {
            addLog(d.logs, root, "Đã dừng theo yêu cầu.", "warn");
            break;
        }
        student.status = "working";
        addLog(d.logs, root, `Đang xử lý: ${student.id} — ${student.name}`, "info");
        setStudentChip(root, student.id, "Đang lưu", "chip-tint");
        try {
            await drlSaveStudent(student.id, d.scores);
            student.status = "done";
            done += 1;
            addLog(d.logs, root, `[DONE] ${student.id}: ${student.name}`, "ok");
            setStudentChip(root, student.id, "Đã chấm", "chip-ok");
        } catch (error) {
            student.status = "error";
            failed += 1;
            addLog(d.logs, root, `[LỖI] ${student.id}: ${error.message}`, "err");
            setStudentChip(root, student.id, "Lỗi", "chip-danger");
            if (error.code === "auth") {
                d.loggedIn = false;
                d.loginError = error.message;
                break;
            }
        }
        await sleep(1500 + Math.random() * 500);
    }

    d.running = false;
    addLog(d.logs, root, `Kết thúc: ${done} thành công${failed ? `, ${failed} lỗi` : ""}.`, failed ? "warn" : "ok");
    toast(done ? `Đã chấm ${done} sinh viên.` : "Không lưu được điểm nào.", done ? "ok" : "danger", 3600);
    await ctx.reload({ transition: "none" });
    scrollLogToEnd(ctx.content);
}

function setStudentChip(root, id, text, cls) {
    const row = root.querySelector(`[data-drl-student="${CSS.escape(id)}"]`);
    const chip = row?.querySelector(".chip");
    if (!chip) return;
    chip.className = `chip ${cls}`;
    chip.textContent = text;
}

async function openDrlEdit(ctx, studentId) {
    const student = ev.drl.students.find((item) => item.id === studentId) || { id: studentId, name: studentId };
    openSheet(student.name, `MSSV ${student.id}`, html`<div class="empty">Đang tải điểm hiện có…</div>`);
    let scores;
    try {
        const raw = await drlStudentDetail(student.id);
        scores = parseDrlDetailScores(String(raw || ""));
    } catch (error) {
        if (error.code === "auth") {
            ev.drl.loggedIn = false;
            ev.drl.loginError = error.message;
        }
        openSheet(student.name, `MSSV ${student.id}`, html`<div class="banner banner-danger">${icon("alert", 15)}${error.message}</div>`);
        return;
    }
    const total = SCORE_ITEMS.reduce((sum, item) => sum + Number(scores[item.id] || 0), 0);
    openSheet(
        student.name,
        `MSSV ${student.id} · tổng tạm tính ${total} điểm`,
        html`<div class="drl-edit">
            ${SCORE_CONFIG.groups.map((group) => html`<div class="score-group">
                <div class="field-label">${group.name}</div>
                <div class="score-grid">
                    ${group.items.map((item) => html`<label class="score-item">
                        <span>${item.label}</span>
                        <input type="number" class="input score-input" data-drl-edit="${item.id}"
                            min="0" max="${item.max}" value="${scores[item.id] ?? item.default}" />
                    </label>`)}
                </div>
            </div>`)}
            <div class="run-actions" style="margin-top:14px">
                <button class="btn" data-act="drl-edit-cancel">Huỷ</button>
                <button class="btn btn-primary" data-act="drl-save-detail" data-id="${student.id}">${icon("check", 15)}Lưu điểm</button>
            </div>
        </div>`,
    );
    const sheet = document.querySelector("#sheet");
    if (!sheet) return;
    sheet.onclick = async (event) => {
        if (event.target.closest("[data-act='drl-edit-cancel']")) {
            closeSheet();
            return;
        }
        const save = event.target.closest("[data-act='drl-save-detail']");
        if (!save) return;
        const values = {};
        for (const item of SCORE_ITEMS) {
            const input = sheet.querySelector(`[data-drl-edit="${item.id}"]`);
            const value = Math.max(0, Math.min(item.max, Number(input?.value || 0)));
            values[item.id] = String(Number.isFinite(value) ? value : item.default);
        }
        save.disabled = true;
        try {
            await drlSaveStudent(student.id, values);
            const existing = ev.drl.students.find((item) => item.id === student.id);
            if (existing && existing.status !== "done") existing.status = "done";
            if (ev.drl.subTab === "grades") ev.drl.gradesState = "idle";
            toast(`Đã lưu điểm cho ${student.name}.`, "ok");
            closeSheet();
            await ctx.reload({ transition: "none" });
        } catch (error) {
            save.disabled = false;
            if (error.code === "auth") {
                ev.drl.loggedIn = false;
                ev.drl.loginError = error.message;
                closeSheet();
                await ctx.reload({ transition: "none" });
            } else {
                toast(error.message || "Lưu điểm thất bại.", "danger", 4200);
            }
        }
    };
}

/* ============================== Tiện ích chung ============================== */

function runConsole(id, logs, clearAct) {
    return html`<div class="card" style="margin-top:14px">
        <div class="card-head">${icon("list", 15)}<h3>Nhật ký xử lý</h3>
            <div class="right"><button class="btn btn-sm" data-act="${clearAct}" ${logs.length ? "" : "disabled"}>Xoá</button></div>
        </div>
        <div class="card-body" style="padding-top:0">
            <div class="run-log" id="${id}">
                ${logs.length
                    ? logs.map((entry) => html`<div class="log-line" data-type="${entry.type}"><span class="log-time">${entry.time}</span><span>${entry.message}</span></div>`)
                    : html`<div class="muted" style="font-size:12.5px;padding:8px 0">Chưa có hoạt động nào.</div>`}
            </div>
        </div>
    </div>`;
}

function addLog(logs, root, message, type = "info") {
    const time = new Date().toLocaleTimeString("vi-VN", { hour12: false });
    logs.push({ time, message, type });
    if (logs.length > 150) logs.shift();
    const box = root?.querySelector(".run-log");
    if (!box) return;
    if (box.children.length === 1 && box.firstElementChild?.classList.contains("muted")) box.innerHTML = "";
    const line = document.createElement("div");
    line.className = "log-line";
    line.dataset.type = type;
    const timeEl = document.createElement("span");
    timeEl.className = "log-time";
    timeEl.textContent = time;
    const msgEl = document.createElement("span");
    msgEl.textContent = message;
    line.append(timeEl, msgEl);
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
}

function scrollLogToEnd(root) {
    const box = root?.querySelector(".run-log");
    if (box) box.scrollTop = box.scrollHeight;
}

function statusLabel(status) {
    if (status === "done") return "Đã chấm";
    if (status === "working") return "Đang lưu";
    if (status === "error") return "Lỗi";
    return "Chờ chấm";
}

function statusChipCls(status) {
    if (status === "done") return "chip-ok";
    if (status === "working") return "chip-tint";
    if (status === "error") return "chip-danger";
    return "";
}

function errorCard(message, act) {
    return html`<div class="card"><div class="empty">
        ${icon("alert", 26)}<h4>Không tải được dữ liệu</h4><div>${message}</div>
        <button class="btn btn-primary" data-act="${act}">${icon("refresh", 15)}Thử lại</button>
    </div></div>`;
}

function parseDrlClassList(htmlText) {
    const doc = new DOMParser().parseFromString(htmlText, "text/html");
    const options = doc.querySelectorAll('select[name="masinhvien"] option');
    const students = [];
    options.forEach((option) => {
        const id = (option.getAttribute("value") || "").trim();
        if (!id) return;
        const text = (option.textContent || "").replace(/\s+/g, " ").trim();
        const name = text.split(" - ")[0].trim().toUpperCase();
        students.push({ id, name: name || id });
    });
    return students;
}

function parseDrlClassGrades(htmlText) {
    const doc = new DOMParser().parseFromString(htmlText, "text/html");
    const rows = [];
    doc.querySelectorAll("table.table-bordered tbody tr").forEach((tr) => {
        const tds = tr.querySelectorAll("td");
        if (tds.length < 7) return;
        const text = (index) => (tds[index]?.textContent || "").replace(/\s+/g, " ").trim();
        rows.push({
            id: text(0),
            name: text(1),
            proof: tds[2]?.innerHTML || "",
            sv: text(3),
            lop: text(4),
            khoa: text(5),
            truong: text(6),
        });
    });
    return rows;
}

function parseDrlDetailScores(htmlText) {
    const doc = new DOMParser().parseFromString(htmlText, "text/html");
    const scores = {};
    for (const item of SCORE_ITEMS) {
        const input = doc.querySelector(`input[name="${item.id}"], select[name="${item.id}"]`);
        let value = item.default;
        if (input) {
            const tag = input.tagName.toLowerCase();
            if (tag === "select") {
                const selected = input.querySelector("option[selected]");
                value = parseInt(selected ? selected.value : input.value, 10);
            } else if (input.type === "radio" || input.type === "checkbox") {
                const checked = doc.querySelector(`input[name="${item.id}"]:checked`);
                value = checked ? parseInt(checked.value, 10) : item.default;
            } else {
                value = parseInt(input.value, 10);
            }
        }
        scores[item.id] = Number.isFinite(value) ? value : item.default;
    }
    return scores;
}

function proofUrl(proofHtml) {
    const clean = String(proofHtml || "").replace(/&nbsp;/g, "").trim();
    if (!clean || clean === "-" || clean === "..." || clean === "<br>") return null;
    try {
        const doc = new DOMParser().parseFromString(proofHtml, "text/html");
        const link = doc.querySelector("a");
        let rawUrl = link?.getAttribute("href") || "";
        if (!rawUrl) {
            const match = clean.match(/(https?:\/\/[^\s<"]+)/);
            if (match) rawUrl = match[0];
        }
        if (!rawUrl.startsWith("http")) return null;
        const isInternal = rawUrl.includes("dgrl.hcmuaf.edu.vn");
        const isDrive = rawUrl.includes("drive.google.com");
        if (!isInternal || isDrive) return rawUrl;
    } catch {
        /* bỏ qua */
    }
    return null;
}

function filterDrlRows(root, value) {
    ev.drl.search = value;
    const query = value.trim().toLowerCase();
    for (const tr of root.querySelectorAll("tr[data-act='drl-edit']")) {
        tr.hidden = query ? !tr.textContent.toLowerCase().includes(query) : false;
    }
}

function hashKey(value) {
    let hash = 5381;
    const text = String(value || "");
    for (let index = 0; index < text.length; index += 1) {
        hash = (hash << 5) + hash + text.charCodeAt(index);
        hash |= 0;
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85ebca6b);
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xc2b2ae35);
    hash ^= hash >>> 16;
    return hash;
}

function bucketOf(value) {
    return ((hashKey(value) % 7) + 7) % 7;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
