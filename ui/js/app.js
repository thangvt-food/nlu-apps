/* ==========================================================================
   app.js — vỏ ứng dụng: điều hướng, phiên đăng nhập, chế độ dữ liệu mẫu.
   Mọi lời gọi mạng đi qua api.js → Rust; ở đây chỉ quản lý giao diện.
   ========================================================================== */
import { appStatus, data, forgetAll, hasBridge, login, logout, openExternal, restartApp, updateCheck, updaterCheck, updaterInstall } from "./api.js";
import { sampleExams, sampleGrades, sampleRegistration, sampleStatus, sampleTkb } from "./sample.js";
import { closeSheet, dialog, initRipple, openSheet, toast } from "./ui.js";
import { $, $$, html, icon, initials, render } from "./util.js";
import home from "./view-home.js";
import tkb from "./view-tkb.js";
import grades from "./view-grades.js";
import exams from "./view-exams.js";
import dkmh from "./view-dkmh.js";
import evaluation from "./view-evaluation.js";
import services from "./view-services.js";
import academics from "./view-academics.js";
import games from "./view-games.js";

const VIEWS = {
    [home.id]: home,
    [tkb.id]: tkb,
    [grades.id]: grades,
    [exams.id]: exams,
    [dkmh.id]: dkmh,
    [evaluation.id]: evaluation,
    [services.id]: services,
    [academics.id]: academics,
    [games.id]: games,
};
const ORDER = [home.id, tkb.id, grades.id, exams.id, dkmh.id, evaluation.id, services.id, academics.id, games.id];
const ACADEMIC = [tkb, grades, exams, dkmh, evaluation, services, academics, games];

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
/** Kết quả kiểm tra bản mới gần nhất; null khi đang là bản mới nhất hoặc chưa kiểm tra. */
let updateInfo = null;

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
    initRipple();
    await navigate(home.id);
    // Kiểm tra bản mới sau khi màn đầu đã vẽ xong — không được chậm vì GitHub chậm.
    setTimeout(() => checkUpdates(false), 4000);
}

function bindShell() {
    $("#nav").onclick = handleShellAction;
    $("#view-actions").onclick = handleShellAction;
    $("#side-foot").onclick = handleShellAction;

    document.addEventListener("click", (event) => {
        const link = event.target.closest(".rich-html a, [data-external]");
        if (!link) return;
        event.preventDefault();
        const href = link.dataset.external || link.getAttribute("href") || "";
        if (/^https?:\/\//i.test(href)) {
            openExternal(href).catch((error) => toast(error.message || "Không mở được liên kết.", "danger"));
        }
    });

    // Window đặt dragDropEnabled:false để DOM nhận được dataTransfer.files, hệ quả là WebKit
    // quay lại hành vi cổ điển: thả tệp vào chỗ trống sẽ điều hướng webview sang ảnh. Chặn lại,
    // khu thả thật (.qr-drop) tự xử lý trước khi event bubbling lên tới đây.
    document.addEventListener("dragover", (event) => event.preventDefault());
    document.addEventListener("drop", (event) => {
        event.preventDefault();
        if (!event.target.closest(".qr-drop")) toast("Thả ảnh mã QR vào thẻ Mã QR, mục Dịch vụ.", "", 2800);
    });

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
            if (event.code === "KeyM" && state.active === "tkb") {
                event.preventDefault();
                const other = [...document.querySelectorAll("#content [data-act='mode']")].find(
                    (button) => button.dataset.active !== "1",
                );
                other?.click();
                return;
            }
            const digit = /^Digit([1-9])$/.exec(event.code || "");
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
    } else if (act === "demo-toggle") {
        if (state.demo) exitDemo();
        else enableDemo();
    } else if (act === "update") {
        if (updateInfo?.available) openUpdateSheet();
        else checkUpdates(true);
    } else if (act === "help") {
        openHelp();
    }
}

/** Bảng phím tắt (cheatsheet). */
function openHelp() {
    const rows = [
        [["Alt", "1"], "Tổng quan"],
        [["Alt", "2"], "Thời khóa biểu"],
        [["Alt", "3"], "Bảng điểm"],
        [["Alt", "4"], "Lịch thi"],
        [["Alt", "5"], "Đăng ký môn"],
        [["Alt", "6"], "Đánh giá: Khảo sát giảng viên & Điểm rèn luyện"],
        [["Alt", "7"], "Dịch vụ sinh viên (NLS, việc làm, đồ thất lạc…)"],
        [["Alt", "8"], "Học vụ: học phí, CTĐT, thông báo, lý lịch, góp ý"],
        [["Alt", "9"], "Trò chơi nhóm: bánh xe, chia nhóm, chia việc"],
        [["Alt", "D"], "Bật / tắt dữ liệu mẫu"],
        [["Alt", "M"], "Đổi Lưới / Danh sách trong Thời khóa biểu"],
        [["Esc"], "Đóng panel chi tiết"],
        [["Tab"], "Di chuyển giữa các điều khiển"],
        [["Enter"], "Mở buổi học đang focus trong Thời khóa biểu"],
    ];
    openSheet(
        "Phím tắt",
        "Điều hướng không cần chuột",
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

/* ------------------------------ Kiểm tra bản mới ------------------------------ */

async function checkUpdates(force) {
    if (!hasBridge) return;
    try {
        const info = await updateCheck(force);
        updateInfo = info && info.available ? info : null;
        renderTopActions();
        renderFoot();
        if (!force) return;
        if (updateInfo) return openUpdateSheet();
        toast(`Bạn đang dùng bản mới nhất (${info?.current || "?"}).`, "ok", 2800);
    } catch (error) {
        if (force) toast(error?.message || "Không kiểm tra được bản mới.", "danger", 4600);
    }
}

/** Bỏ ký hiệu markdown thô để đọc sạch trong sheet; mọi ký tự vẫn được escape khi render. */
function releaseNotes(text) {
    const blocks = [];
    let bullets = [];
    const flush = () => {
        if (bullets.length) blocks.push(html`<ul>${bullets.map((item) => html`<li>${item}</li>`)}</ul>`);
        bullets = [];
    };
    for (const raw of String(text || "").split(/\r?\n/)) {
        const line = raw
            .trim()
            .replace(/\*\*(.+?)\*\*/g, "$1")
            .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
            .replace(/`([^`]+)`/g, "$1");
        if (!line) {
            flush();
            continue;
        }
        const heading = /^#{1,4}\s+(.+)$/.exec(line);
        if (heading) {
            flush();
            blocks.push(html`<h4>${heading[1]}</h4>`);
            continue;
        }
        const bullet = /^[-*+]\s+(.+)$/.exec(line);
        if (bullet) {
            bullets.push(bullet[1]);
            continue;
        }
        flush();
        blocks.push(html`<p>${line}</p>`);
    }
    flush();
    return blocks.length ? blocks : html`<p>Không có ghi chú phát hành.</p>`;
}

function openUpdateSheet() {
    const info = updateInfo;
    openSheet(
        `NLU Hub ${info.tag}`,
        `Bản đang dùng ${info.current} · phát hành trên GitHub`,
        html`<div class="rich-html">${releaseNotes(info.notes)}</div>
            <div class="banner" style="margin-top:12px">
                ${icon("info", 15)}<span data-up-note>App tự tải và cài bản mới — bản ký trên GitHub nên không có tệp lạ cài vào máy.</span>
            </div>
            <div class="filter-row" style="padding-top:12px">
                <button class="btn btn-primary" data-up-install>${icon("download", 15)}Cập nhật lên ${info.tag}</button>
                <a class="btn btn-quiet" data-external="${info.url}" href="${info.url}">Mở trang tải</a>
                <button class="btn btn-quiet" data-sheet-close>Đóng</button>
            </div>`,
    );

    const sheet = $("#sheet");
    const note = sheet?.querySelector("[data-up-note]");
    const button = sheet?.querySelector("[data-up-install]");
    if (!note || !button) return;

    button.onclick = async () => {
        button.disabled = true;
        let got = 0;
        let total = 0;
        try {
            const update = await updaterCheck();
            if (!update) {
                note.textContent = "Không còn bản mới nào để tải — bạn đang dùng bản mới nhất.";
                button.disabled = false;
                return;
            }
            note.textContent = "Đang tải bản mới…";
            await updaterInstall(update.rid, (event) => {
                if (event.event === "Started") total = event.data?.contentLength || 0;
                else if (event.event === "Progress") {
                    got += event.data?.chunkLength || 0;
                    note.textContent = total
                        ? `Đang tải bản mới — ${Math.min(99, Math.round((got / total) * 100))}%`
                        : `Đang tải bản mới — ${(got / 1048576).toFixed(1)} MB`;
                } else if (event.event === "Finished") note.textContent = "Đang cài bản mới…";
            });
            note.textContent = "Đã cài xong. Mở lại app để dùng bản mới.";
            render(button, html`${icon("refresh", 15)}Mở lại ngay`);
            button.disabled = false;
            button.onclick = () => restartApp();
        } catch (error) {
            note.textContent = `Không cập nhật tự động được: ${error?.message || error}. Bạn mở trang tải rồi cài tay nhé.`;
            button.disabled = false;
        }
    };
}

/* -------------------------------- Điều hướng -------------------------------- */

async function navigate(id, opts = {}) {
    const view = VIEWS[id] || home;
    const switching = state.active !== view.id;
    const prevIndex = ORDER.indexOf(state.active);
    const nextIndex = ORDER.indexOf(view.id);
    const direction = nextIndex >= prevIndex ? "forward" : "back";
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
    const transition = opts && typeof opts === "object" && opts.transition ? opts.transition : switching ? "view" : "update";
    content.dataset.transition = transition;
    content.dataset.dir = direction;
    if (switching) content.scrollTop = 0;
    render(content, html`<div class="loading-strip"><span></span><span></span><span></span></div>`);

    const ctx = {
        session: { ...state.session, demo: state.demo },
        content,
        subtitle: "",
        openLogin,
        enableDemo,
        go: (target) => navigate(target),
        reload: (arg) => navigate(state.active, arg && typeof arg === "object" ? arg : {}),
    };

    try {
        const body = await view.render(ctx);
        if (token !== navToken) return;
        render(content, body);
        stagger(content);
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

/** Gán chỉ số stagger cho các khối nội dung trực tiếp để chuyển cảnh nhịp nhàng. */
function stagger(content) {
    [...content.children].forEach((child, index) => child.style.setProperty("--i", String(index)));
}

/* --------------------------------- Navigation rail --------------------------------- */

function navButton(view, index) {
    return html`<button class="nav-item" data-nav="${view.id}" data-act="nav" title="${view.title} (Alt+${index + 1})">
        <span class="nav-icon">${icon(view.icon, 22, 1.8)}</span>
        <span>${view.label}</span>
    </button>`;
}

function renderNav() {
    render($("#nav"), html`${[home, ...ACADEMIC].map((view, index) => navButton(view, index))}`);
}

function renderTopActions() {
    render($("#view-actions"), html`
        ${updateInfo?.available
            ? html`<button class="btn btn-sm btn-update" data-act="update" title="Xem có gì mới trong ${updateInfo.tag}">
                  ${icon("download", 14)}Bản mới ${updateInfo.tag}
              </button>`
            : ""}
        ${state.demo
            ? html`<span class="chip chip-warn">${icon("spark", 13)}Dữ liệu mẫu</span>
                  <button class="btn btn-sm" data-act="exit-demo">${icon("x", 14)}Thoát demo</button>`
            : state.session.logged_in
              ? html`<span class="chip chip-ok">${icon("check", 13)}Đã kết nối cổng DKMH</span>`
              : html`<button class="btn btn-primary btn-sm" data-act="login">${icon("key", 15)}Đăng nhập</button>`}
    `);
}

function renderFoot() {
    const demo = state.demo;
    const logged = state.session.logged_in;
    const name = demo ? sampleStatus.name : state.session.name || state.session.username || "Chưa đăng nhập";
    const who = demo ? "Dữ liệu mẫu" : logged ? `MSSV ${state.session.username}` : "Chưa kết nối";
    const avatar = initials(demo || logged ? name : "", "NL");

    render($("#side-foot"), html`
        <div class="rail-avatar" title="${name} · ${who}">${avatar}</div>
        <button class="icon-btn" data-act="demo-toggle" data-on="${demo ? "1" : ""}" title="Dữ liệu mẫu (Alt+D)">
            ${icon("spark", 20)}
        </button>
        <button class="icon-btn" data-act="help" title="Phím tắt (F1)">${icon("keyboard", 20)}</button>
        <button class="icon-btn" data-act="update" data-on="${updateInfo?.available ? "1" : ""}" title="Kiểm tra phiên bản mới">
            ${icon("download", 20)}
        </button>
        ${logged
            ? html`<button class="icon-btn" data-act="logout" title="Đăng xuất">${icon("logout", 20)}</button>`
            : html`<button class="icon-btn" data-act="login" title="Đăng nhập">${icon("key", 20)}</button>`}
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
