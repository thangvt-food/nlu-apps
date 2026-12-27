/* ==========================================================================
   app.js — vỏ ứng dụng: điều hướng, phiên đăng nhập, chế độ dữ liệu mẫu.
   Mọi lời gọi mạng đi qua api.js → Rust; ở đây chỉ quản lý giao diện.
   ========================================================================== */
import { appStatus, data, forgetAll, hasBridge, login, logout } from "./api.js";
import { sampleExams, sampleGrades, sampleRegistration, sampleStatus, sampleTkb } from "./sample.js";
import { closeSheet, dialog, openSheet, toast } from "./ui.js";
import { $, $$, html, icon, initials, render, safe } from "./util.js";
import home from "./view-home.js";
import tkb from "./view-tkb.js";
import grades from "./view-grades.js";
import exams from "./view-exams.js";
import dkmh from "./view-dkmh.js";

const VIEWS = {
    [home.id]: home,
    [tkb.id]: tkb,
    [grades.id]: grades,
    [exams.id]: exams,
    [dkmh.id]: dkmh,
};
const ORDER = [home.id, tkb.id, grades.id, exams.id, dkmh.id];
const ACADEMIC = [tkb, grades, exams, dkmh];

const state = {
    session: {
        logged_in: false,
        username: "",
        name: null,
        auto_relogin: false,
        saved_username: "",
        base_url: "",
        cache_dir: "",
    },
    demo: false,
    active: home.id,
    loginOpen: false,
};

let navToken = 0;

/* ------------------------------- Khởi động ------------------------------- */

async function init() {
    render($("#brand-mark"), html`<span class="mark">${icon("building", 17, 1.8)}</span>`);

    if (hasBridge) {
        try {
            state.session = await appStatus();
        } catch (error) {
            toast(error?.message || "Không đọc được trạng thái phiên.", "danger", 4200);
        }
    } else {
        // Mở thẳng file HTML ngoài Tauri: vẫn cho xem giao diện bằng dữ liệu mẫu.
        state.demo = true;
        fillSamples();
    }

    renderNav();
    renderFoot();
    renderTopActions();
    bindShell();
    await navigate(home.id);
}

function bindShell() {
    $("#nav").onclick = handleShellAction;
    $("#view-actions").onclick = handleShellAction;
    $("#keyhints").onclick = handleShellAction;
    const foot = $("#side-foot");
    foot.onclick = handleShellAction;
    foot.onchange = (event) => {
        const toggle = event.target.closest("[data-act='demo-toggle']");
        if (!toggle) return;
        if (toggle.checked) enableDemo();
        else exitDemo();
    };

    window.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            const sheet = $("#sheet");
            if (sheet && !sheet.hidden) closeSheet();
            return;
        }
        if (event.key === "F1" && !state.loginOpen) {
            event.preventDefault();
            openHelp();
            return;
        }
        if (event.altKey && !event.ctrlKey && !event.metaKey) {
            if (event.code === "KeyD") {
                event.preventDefault();
                if (state.demo) exitDemo();
                else enableDemo();
                return;
            }
            const digit = /^Digit([1-5])$/.exec(event.code || "");
            if (digit) {
                event.preventDefault();
                navigate(ORDER[Number(digit[1]) - 1]);
            }
        }
    });
}

function handleShellAction(event) {
    const target = event.target.closest("[data-act]");
    if (!target) return;
    const act = target.dataset.act;
    if (act === "nav") {
        const item = target.closest("[data-nav]");
        if (item) navigate(item.dataset.nav);
    } else if (act === "login") {
        openLogin();
    } else if (act === "logout") {
        doLogout();
    } else if (act === "exit-demo") {
        exitDemo();
    } else if (act === "help") {
        openHelp();
    }
}

/** Bảng phím tắt kiểu cheatsheet (SUPER+/) của Hyprland. */
function openHelp() {
    const rows = [
        [["Alt", "1"], "Tổng quan"],
        [["Alt", "2"], "Thời khóa biểu"],
        [["Alt", "3"], "Bảng điểm"],
        [["Alt", "4"], "Lịch thi"],
        [["Alt", "5"], "Đăng ký môn"],
        [["Alt", "D"], "Bật / tắt dữ liệu mẫu"],
        [["Esc"], "Đóng panel chi tiết"],
        [["Tab"], "Di chuyển giữa các điều khiển"],
        [["Enter"], "Mở buổi học đang focus trong Thời khóa biểu"],
    ];
    openSheet(
        "Phím tắt",
        "Điều hướng kiểu Hyprland — không cần chuột",
        html`<div class="help-grid">
                ${rows.map(
                    ([keys, desc]) => html`<div class="help-row">
                        <span class="help-keys">${keys.map((key) => html`<kbd>${key}</kbd>`)}</span>
                        <span>${desc}</span>
                    </div>`,
                )}
            </div>
            <div class="banner" style="margin-top:12px">
                ${icon("info", 15)}Mẹo: trong Thời khóa biểu, dùng Tab để focus từng ô môn học rồi nhấn Enter để xem chi tiết.
            </div>`,
    );
}

/* -------------------------------- Điều hướng -------------------------------- */

async function navigate(id) {
    const view = VIEWS[id] || home;
    const switching = state.active !== view.id;
    if (switching) closeSheet();
    state.active = view.id;
    const token = ++navToken;

    $$("#nav .nav-item").forEach((el) => {
        if (el.dataset.nav === view.id) el.dataset.active = "1";
        else delete el.dataset.active;
    });
    $("#view-title").textContent = view.title;
    $("#view-sub").textContent = "";

    const content = $("#content");
    content.onclick = content.onchange = content.oninput = content.onkeydown = null;
    if (switching) content.scrollTop = 0;
    render(content, html`<div class="loading-strip"><span></span><span></span><span></span></div>`);

    const ctx = {
        session: { ...state.session, demo: state.demo },
        content,
        subtitle: "",
        openLogin,
        enableDemo,
        go: (target) => navigate(target),
        reload: () => navigate(state.active),
    };

    try {
        const body = await view.render(ctx);
        if (token !== navToken) return;
        render(content, body);
        if (ctx.subtitle) $("#view-sub").textContent = ctx.subtitle;
        view.wire?.(ctx);
    } catch (error) {
        if (token !== navToken) return;
        console.error(error);
        render(
            content,
            html`<div class="card"><div class="empty">
                ${icon("alert", 26)}<h4>Màn hình này gặp lỗi</h4>
                <div>${error?.message || String(error)}</div>
                <button class="btn btn-primary" data-act="reload">${icon("refresh", 15)}Tải lại</button>
            </div></div>`,
        );
        content.onclick = (event) => {
            if (event.target.closest("[data-act='reload']")) navigate(state.active);
        };
    }
}

/* --------------------------------- Sidebar --------------------------------- */

const workspace = (n) => html`<span class="ws" aria-hidden="true">${n}</span>`;

function renderNav() {
    render($("#nav"), html`
        <button class="nav-item" data-nav="${home.id}" data-act="nav" title="${home.title} (Alt+1)">
            ${workspace(1)}${icon(home.icon, 17)}<span>${home.label}</span>
        </button>
        <div class="nav-label">Học vụ</div>
        ${ACADEMIC.map(
            (view, index) => html`<button class="nav-item" data-nav="${view.id}" data-act="nav" title="${view.title} (Alt+${index + 2})">
                ${workspace(index + 2)}${icon(view.icon, 17)}<span>${view.label}</span>
                ${state.demo ? html`<span class="tag">mẫu</span>` : ""}
            </button>`,
        )}
    `);
}

function renderTopActions() {
    render($("#view-actions"), html`
        ${state.demo
            ? html`<span class="chip chip-warn">${icon("spark", 12)}Dữ liệu mẫu</span>
                  <button class="btn btn-sm" data-act="exit-demo">${icon("x", 13)}Thoát demo</button>`
            : state.session.logged_in
              ? html`<span class="chip chip-ok">${icon("check", 12)}Đã kết nối cổng DKMH</span>`
              : html`<button class="btn btn-primary btn-sm" data-act="login">${icon("key", 14)}Đăng nhập</button>`}
    `);
}

function renderFoot() {
    const demo = state.demo;
    const logged = state.session.logged_in;
    const name = demo ? sampleStatus.name : state.session.name || state.session.username || "Chưa đăng nhập";
    const sub = demo ? "Đang xem dữ liệu mẫu" : logged ? `MSSV ${state.session.username}` : "Chưa kết nối cổng DKMH";

    render($("#side-foot"), html`
        <div class="session">
            <span class="avatar">${initials(name, "NL")}</span>
            <div class="grow">
                <div class="n">${name}</div>
                <div class="u">${sub}</div>
            </div>
        </div>
        <label class="switch" title="Xem giao diện với dữ liệu mẫu, không kết nối cổng đào tạo">
            <input type="checkbox" data-act="demo-toggle" ${demo ? safe("checked") : safe("")} />
            <span>Xem dữ liệu mẫu</span>
        </label>
        <div class="side-actions">
            ${demo
                ? html`<button class="btn btn-sm btn-block" data-act="exit-demo">${icon("x", 14)}Thoát demo</button>`
                : logged
                  ? html`<button class="btn btn-sm btn-block" data-act="logout">${icon("logout", 14)}Đăng xuất</button>`
                  : html`<button class="btn btn-primary btn-sm btn-block" data-act="login">${icon("key", 14)}Đăng nhập</button>`}
        </div>
    `);
}

/* ------------------------------ Chế độ dữ liệu mẫu ------------------------------ */

function fillSamples() {
    data.tkb = sampleTkb();
    data.grades = sampleGrades();
    data.exams = sampleExams(20262, false);
    data.registration = sampleRegistration();
}

function enableDemo() {
    if (state.demo) return;
    state.demo = true;
    fillSamples();
    renderNav();
    renderFoot();
    renderTopActions();
    toast("Đang xem dữ liệu mẫu — tên môn và giảng viên đều là giả định.", "", 3600);
    navigate(state.active);
}

function exitDemo() {
    if (!state.demo) return;
    state.demo = false;
    forgetAll();
    renderNav();
    renderFoot();
    renderTopActions();
    navigate(state.active);
}

/* ------------------------------ Đăng nhập / xuất ------------------------------ */

async function openLogin(reason) {
    if (state.loginOpen) return;
    state.loginOpen = true;
    let message = reason || "";
    try {
        while (true) {
            const saved = state.session.saved_username || state.session.username || "";
            const values = await dialog({
                title: "Đăng nhập cổng đào tạo",
                desc: "Dùng MSSV và mật khẩu tài khoản trường. Thông tin chỉ được gửi tới cổng DKMH và lưu trên máy này nếu bạn chọn ghi nhớ.",
                fields: [
                    { name: "username", label: "MSSV", placeholder: "Ví dụ: 23000000", value: saved },
                    { name: "password", label: "Mật khẩu", type: "password", placeholder: "Mật khẩu cổng DKMH" },
                    {
                        name: "remember",
                        label: "Lưu tài khoản trên máy này để tự kết nối lại khi hết phiên",
                        type: "checkbox",
                        value: Boolean(state.session.auto_relogin),
                    },
                ],
                confirm: "Đăng nhập",
                error: message,
            });
            if (!values) return;

            const username = String(values.username || "").trim();
            if (!username || !values.password) {
                message = "Nhập đủ MSSV và mật khẩu.";
                continue;
            }

            toast("Đang đăng nhập…", "", 1500);
            try {
                const session = await login(username, values.password, Boolean(values.remember));
                state.session = session;
                state.demo = false;
                forgetAll();
                renderNav();
                renderFoot();
                renderTopActions();
                toast(`Xin chào ${session.name || session.username}!`, "ok");
                await navigate(state.active);
                return;
            } catch (error) {
                message = error?.message || "Đăng nhập thất bại.";
                if (error?.code === "network") {
                    toast(message, "danger", 4200);
                    return;
                }
            }
        }
    } finally {
        state.loginOpen = false;
    }
}

async function doLogout() {
    const ok = await dialog({
        title: "Đăng xuất",
        desc: "Sẽ xoá phiên đăng nhập, tài khoản đã lưu và toàn bộ dữ liệu cache trên máy này.",
        fields: [],
        confirm: "Đăng xuất",
        tone: "danger",
    });
    if (!ok) return;
    try {
        state.session = await logout();
    } catch (error) {
        toast(error?.message || "Không đăng xuất được.", "danger", 4200);
        return;
    }
    state.demo = false;
    forgetAll();
    renderNav();
    renderFoot();
    renderTopActions();
    toast("Đã đăng xuất.", "", 2000);
    await navigate(state.active);
}

init().catch((error) => {
    console.error(error);
    toast("Khởi động thất bại: " + (error?.message || error), "danger", 6000);
});
