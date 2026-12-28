/* ==========================================================================
   view-games.js — Trò chơi nhóm: bánh xe may mắn, chia nhóm, chia việc, bốc thăm.
   Chạy hoàn toàn máy cục bộ, không cần đăng nhập DKMH. Logic + lưu ở games-core.js.
   ========================================================================== */
import { dialog, openSheet, toast } from "./ui.js";
import { audioOutput, hasBridge } from "./api.js";
import { avatar, CAST_SIZE, castOf, castSrc } from "./cast.js";
import { html, icon, reduceMotion, safe, subjectStyle } from "./util.js";
import { sfx } from "./sfx.js";
import {
    addList,
    assignTasks,
    bumpPlay,
    coinToss,
    currentList,
    flushHub,
    hub,
    loadHub,
    MAX_ITEMS,
    MAX_LISTS,
    parseList,
    prettyRoster,
    randInt,
    removeActive,
    renameActive,
    rollDice,
    saveHub,
    shuffle,
    sortRoster,
    splitBySize,
    splitGroups,
    useList,
} from "./games-core.js";

const GAMES = [
    { sub: "wheel", title: "Bánh xe may mắn", desc: "Quay gọi tên, bốc đề tài", icon: "wheel", art: "hero-wheel" },
    { sub: "groups", title: "Chia nhóm ngẫu nhiên", desc: "Chia lớp thành các nhóm đều nhau", icon: "users", art: "hero-groups" },
    { sub: "tasks", title: "Chia việc cho nhóm", desc: "Phát đầu việc cân bằng cho từng người", icon: "list", art: "hero-tasks" },
    { sub: "draw", title: "Bốc thăm · đồng xu · xúc xắc", desc: "Thứ tự thuyết trình, sấp/ngửa, N mặt", icon: "dice", art: "hero-draw" },
];

/** Trạng thái trong phiên — sống dai qua ctx.reload() vì ES module là singleton. */
const g = {
    sub: "home",
    editing: false,
    run: 0,
    angle: 0,
    spinning: false,
    wheel: { excluded: [], winner: "", face: 1 },
    groups: { result: null, note: "", at: 0 },
    tasks: { result: null, at: 0 },
    draw: { order: [], shown: 0, step: 1, coin: "", coinLog: [], dice: [], orderAt: 0, coinAt: 0, diceAt: 0 },
};

const stamp = () => performance.now();

/**
 * Hiệu ứng chỉ chạy lần đầu sau khi có kết quả: mọi thao tác khác cũng vẽ lại
 * cả màn, nếu không kẹp thời gian thì đồng xu lật lại mỗi lần gieo xúc xắc.
 */
const fresh = (at) => at > 0 && performance.now() - at < 2600;

/* Máy không có đường ra âm thanh thì nói rõ ở nút loa thay vì để người dùng đoán mò.
   Probe một lần mỗi phiên: `gst-inspect-1.0` chạy ~50 ms, gọi lại mỗi lần vẽ là lãng phí. */
let audioProbed = false;
let audioBlocked = false;

function probeAudio(ctx) {
    if (audioProbed || !hasBridge) return;
    audioProbed = true;
    audioOutput()
        .then((state) => {
            if (state !== "missing") return;
            audioBlocked = true;
            ctx.reload({ transition: "none" });
        })
        .catch(() => {
            audioProbed = false;
        });
}

const RADIUS = 146;
const CX = 150;
const CY = 150;

export default {
    id: "tro-choi",
    label: "Trò chơi",
    icon: "wheel",
    title: "Trò chơi nhóm",
    async render(ctx) {
        // rAF đang quay mà đổi màn thì huỷ, tránh ghi vào node đã gỡ khỏi DOM.
        g.run += 1;
        g.spinning = false;
        await loadHub();
        sfx.setEnabled(hub.settings.sound !== false);
        flushHub();
        armExitFlush();
        ctx.subtitle = "Bánh xe · chia nhóm · chia việc — chạy offline";
        probeAudio(ctx);
        if (g.sub === "wheel") return subShell("Bánh xe may mắn", wheelPage());
        if (g.sub === "groups") return subShell("Chia nhóm ngẫu nhiên", groupsPage());
        if (g.sub === "tasks") return subShell("Chia việc cho nhóm", tasksPage());
        if (g.sub === "draw") return subShell("Bốc thăm · đồng xu · xúc xắc", drawPage());
        return gamesHome();
    },
    wire(ctx) {
        const root = ctx.content;
        if (g.sub === "wheel") paintWheel(root);

        root.onclick = async (event) => {
            const element = event.target.closest("[data-act]");
            if (!element) return;
            const act = element.dataset.act;
            // WebKitGTK chỉ cho phát âm thanh nếu AudioContext dựng trong một thao tác thật.
            sfx.prime();

            if (act === "gc-sound") return toggleSound(ctx);
            if (act === "gc-roster-fix") return fixRoster(root, element.dataset.kind);
            if (act === "gc-open") {
                sfx.tap();
                return go(ctx, element.dataset.sub);
            }
            if (act === "gc-back") {
                sfx.tap();
                return go(ctx, "home");
            }
            if (act === "gc-edit") {
                g.editing = !g.editing;
                sfx.tap();
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-list-use") {
                useList(element.dataset.name);
                resetResults();
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-list-new") return newList(ctx);
            if (act === "gc-list-rename") return renameList(ctx);
            if (act === "gc-list-delete") return deleteList(ctx);

            if (act === "gc-spin") return doSpin(ctx, root);
            if (act === "gc-unpick") {
                g.wheel.excluded = g.wheel.excluded.filter((name) => name !== element.dataset.name);
                sfx.remove();
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-reset-picked") {
                g.wheel.excluded = [];
                sfx.shuffle();
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-option") {
                const raw = element.dataset.value;
                hub.settings[element.dataset.key] = element.dataset.numeric ? Number(raw) : raw;
                saveHub();
                sfx.tap();
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-step") return stepNumber(ctx, element.dataset.key, Number(element.dataset.by));
            if (act === "gc-split") return makeGroups(ctx, root);
            if (act === "gc-clear-groups") {
                g.groups.result = null;
                g.groups.note = "";
                sfx.remove();
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-copy-groups") return copyBlock(groupText(g.groups.result));
            if (act === "gc-split-tasks") return makeTasks(ctx, root);
            if (act === "gc-copy-tasks") return copyBlock(taskText(g.tasks.result));
            if (act === "gc-order") return makeOrder(ctx, root);
            if (act === "gc-reveal") {
                g.draw.step = 1;
                g.draw.shown = Math.min(g.draw.order.length, g.draw.shown + 1);
                g.draw.orderAt = stamp();
                sfx.deal(g.draw.shown - 1);
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-reveal-all") {
                g.draw.step = g.draw.order.length - g.draw.shown;
                g.draw.shown = g.draw.order.length;
                g.draw.orderAt = stamp();
                sfx.stagger(g.draw.step, 90);
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-coin") {
                const face = coinToss();
                g.draw.coin = face;
                g.draw.coinLog = [face, ...g.draw.coinLog].slice(0, 20);
                g.draw.coinAt = stamp();
                bumpPlay();
                sfx.coin(face);
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-roll") {
                g.draw.dice = rollDice(hub.settings.diceCount, hub.settings.diceSides);
                g.draw.diceAt = stamp();
                bumpPlay();
                sfx.dice(g.draw.dice);
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-copy") return copyBlock(element.dataset.text || "");
        };

        root.oninput = (event) => {
            const field = event.target.dataset.field;
            if (!field) return;
            // Checkbox: đọc `checked`, đổi lựa chọn thì vẽ lại vì số ô trên bánh xe thay đổi.
            if (field === "excludePicked") {
                hub.settings.excludePicked = event.target.checked;
                saveHub();
                return ctx.reload({ transition: "none" });
            }
            const value = event.target.value;
            if (field === "roster" || field === "tasks") {
                currentList()[field] = value;
                saveHub();
                // Rời ô nhập (change) là lúc chắc chắn xong việc gõ — ghi ngay thay vì chờ hẹn giờ.
                if (event.type === "change") flushHub();
                if (field === "roster") {
                    paintCounts(root, value);
                    if (g.sub === "wheel" && !g.spinning) paintWheel(root);
                }
                return;
            }
            if (field === "groups" || field === "perGroup" || field === "diceSides" || field === "diceCount") {
                hub.settings[field] = Number(value) || 0;
                saveHub();
            }
        };
        root.onchange = root.oninput;
    },
};

/** Lần gõ cuối nằm trong hẹn giờ 400 ms; webview có thể hoãn nó nên phải chốt khi ẩn/tắt cửa sổ. */
let exitArmed = false;
function armExitFlush() {
    if (exitArmed) return;
    exitArmed = true;
    const flush = () => flushHub();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
}

function resetResults() {
    g.groups = { result: null, note: "", at: 0 };
    g.tasks = { result: null, at: 0 };
    g.wheel = { excluded: [], winner: "", face: 1 };
    g.draw = { order: [], shown: 0, step: 1, coin: "", coinLog: [], dice: [], orderAt: 0, coinAt: 0, diceAt: 0 };
    g.angle = 0;
}

const go = async (ctx, sub) => {
    flushHub();
    g.sub = sub;
    if (sub === "wheel") g.wheel.winner = "";
    await ctx.reload({ transition: "none" });
};

function toggleSound(ctx) {
    hub.settings.sound = hub.settings.sound === false;
    sfx.setEnabled(hub.settings.sound);
    saveHub();
    flushHub();
    // Bật tiếng thì cho nghe thử một cái — im lặng là dấu hiệu máy thiếu bộ giải mã âm.
    if (hub.settings.sound) sfx.add();
    return ctx.reload({ transition: "none" });
}

/** Nút loa: mặc định bật, lưu cùng các thiết kế khác của hub. */
const AUDIO_HINT =
    "Máy thiếu GStreamer autoaudiosink (gói gst-plugins-good trên Arch) nên trò chơi không kêu, dù nút loa đang bật.";

function soundButton() {
    const on = hub.settings.sound !== false;
    const label = on ? "Tắt âm thanh" : "Bật âm thanh";
    return html`<span class="snd-wrap">
        <button class="btn btn-sm ${on ? "" : "btn-quiet"}" data-act="gc-sound"
            title="${audioBlocked ? AUDIO_HINT : label}" aria-label="${label}">${icon(on ? "vol" : "volOff", 15)}<span>Âm thanh</span></button>
        ${on && audioBlocked
            ? html`<span class="sfx-hint" title="${AUDIO_HINT}">${icon("alert", 13)}<span>Thiếu bộ phát âm thanh</span></span>`
            : ""}
    </span>`;
}

/* ----------------------------------- Hub ----------------------------------- */

function gamesHome() {
    const { items } = parseList(currentList().roster);
    return stage(
        html`
        <div class="banner" style="margin-bottom:14px">
            ${icon("spark", 15)}
            <div class="grow">
                Bấm <b>Chỉnh danh sách</b> rồi dán tên từng thành viên (mỗi người một dòng, hoặc cách
                nhau bằng dấu phẩy). Danh sách dùng chung cho cả bốn trò và được <b>lưu trên máy</b>,
                không cần đăng nhập cổng đào tạo.
            </div>
            <button class="btn btn-sm ${items.length ? "" : "btn-primary"}" data-act="gc-edit">
                ${icon("edit", 14)}${g.editing ? "Ẩn" : "Chỉnh danh sách"}
            </button>
            ${soundButton()}
        </div>
        ${g.editing ? rosterCard() : ""}
        ${badgeRow()}
        <div class="svc-grid game-grid">
            ${GAMES.map(
                (game) => html`<button class="svc-card game-card" data-act="gc-open" data-sub="${game.sub}">
                    <img class="gc-art" src="assets/${game.art}.webp" alt="" width="640" height="480" />
                    <span class="gc-shade"></span>
                    <span class="gc-head">
                        <span class="svc-icon">${icon(game.icon, 22)}</span>
                        <span class="chip ${items.length ? "chip-ok" : "chip-warn"}" data-count="%d người">${items.length} người</span>
                    </span>
                    <span class="svc-text"><b>${game.title}</b><i>${game.desc}</i></span>
                </button>`,
            )}
        </div>
        ${listSwitcher()}`,
    );
}

/** Phông phòng thí nghiệm nằm sau toàn bộ nội dung màn chơi, mờ dần xuống đáy. */
function stage(body) {
    return html`<div class="gstage">
        <img class="stage-bg" src="assets/stage-lab.webp" alt="" width="1200" height="686" />
        <div class="stage-in">${body}</div>
    </div>`;
}

const BADGES = [
    { at: 10, label: "Làm quen", icon: "spark" },
    { at: 50, label: "Nghiện quay", icon: "wheel" },
    { at: 150, label: "Chủ nhiệm", icon: "star" },
    { at: 400, label: "Phòng lab", icon: "cap" },
];

/** Dải huy hiệu + chuỗi ngày — chỉ để vui, không ảnh hưởng kết quả chia. */
function badgeRow() {
    const stats = hub.stats || {};
    const earned = BADGES.filter((badge) => (stats.plays || 0) >= badge.at);
    const next = BADGES.find((badge) => (stats.plays || 0) < badge.at);
    return html`<div class="badge-row">
        <span class="chip ${stats.streak > 1 ? "chip-tint" : ""}">${icon("spark", 12)}Chuỗi ${stats.streak || 0} ngày</span>
        <span class="chip">${stats.plays || 0} lượt chơi</span>
        ${BADGES.map(
            (badge) => html`<span class="badge ${earned.includes(badge) ? "badge-on" : ""}"
                title="${badge.label} — ${badge.at} lượt chơi">${icon(badge.icon, 14)}</span>`,
        )}
        ${next ? html`<span class="grow t2" style="font-size:12px">Còn ${next.at - (stats.plays || 0)} lượt để mở “${next.label}”</span>` : ""}
    </div>`;
}

function subShell(title, body) {
    const { items } = parseList(currentList().roster);
    return stage(html`
        <div class="tkb-toolbar">
            <button class="btn" data-act="gc-back">${icon("chevronL", 15)}Trò chơi</button>
            <div class="week-label" style="min-width:0;padding-left:6px">
                <b style="font-size:15px">${title}</b>
            </div>
            <div class="spacer"></div>
            ${soundButton()}
            <button class="btn btn-sm" data-act="gc-edit" data-active="${g.editing ? "1" : ""}">
                ${icon("edit", 14)}<span data-count="Danh sách · %d">Danh sách · ${items.length}</span>
            </button>
        </div>
        ${g.editing ? rosterCard() : ""}
        ${body}`);
}

/* ------------------------------ Danh sách dùng chung ------------------------------ */

function rosterCard() {
    const list = currentList();
    const people = parseList(list.roster);
    const needsTasks = g.sub === "tasks";
    return html`
        <div class="card" style="margin-bottom:12px">
            <div class="card-head">${icon("users", 15)}<h3>Thành viên</h3>
                <span class="right chip ${people.items.length ? "chip-ok" : "chip-warn"}" data-count="%d người">${people.items.length} người</span>
            </div>
            <div class="card-body">
                <textarea class="input textarea" data-field="roster" rows="${needsTasks ? 5 : 7}"
                    placeholder="Nguyễn Văn An&#10;Trần Thị Bình&#10;23000123 - Lê Văn Cường - CNTT — dán thẳng từ Excel/Google Sheets/PDF cũng được">${list.roster}</textarea>
                <div data-notes>${rosterBoard(people, list.roster)}</div>
                ${needsTasks ? html`
                    <div class="field-label" style="margin-top:12px">Đầu việc</div>
                    <textarea class="input textarea" data-field="tasks" rows="5"
                        placeholder="Làm slide&#10;Tìm tài liệu&#10;Đo thí nghiệm">${list.tasks}</textarea>`
                : ""}
            </div>
            <div class="card-foot">${listSwitcher()}</div>
        </div>`;
}

const SAMPLE = ["Nguyễn Văn An", "Trần Thị Bình", "Lê Văn Cường", "Phạm Thị Dung", "Hoàng Văn Em",
    "Vũ Thị Giang", "Đặng Văn Hà", "Bùi Thị Kim", "Đỗ Văn Lan", "Ngô Thị Mai"];

const ISSUE_KIND = {
    dup: ["chip-warn", "trùng tên đã có"],
    code: ["chip-info", "mã số / không phải tên"],
    upper: ["", "đang in hoa hết"],
    long: ["chip-warn", "dài bất thường"],
    rescued: ["chip-ok", "tách tên từ bảng nhiều cột"],
    cap: ["chip-danger", `vượt ${MAX_ITEMS} người`],
};

/**
 * Bảng phân tích sống ngay dưới ô nhập: dán gì cũng thấy app hiểu ra sao, chỉ đích danh
 * dòng hỏng (chứ không chỉ đếm) và gợi ý đúng nút sửa cần bấm.
 */
function rosterBoard(people, text) {
    const lines = String(text ?? "").split("\n").filter((line) => line.trim()).length;
    const stats = [html`<span class="chip ${people.items.length ? "chip-ok" : "chip-warn"}">${people.items.length} tên hợp lệ</span>`];
    if (people.dropped) stats.push(html`<span class="chip chip-warn">${people.dropped} trùng</span>`);
    if (people.skipped) stats.push(html`<span class="chip chip-info">${people.skipped} dòng mã</span>`);
    if (people.upper) stats.push(html`<span class="chip">${people.upper} tên in hoa</span>`);
    if (people.rescued) stats.push(html`<span class="chip">${people.rescued} dòng bảng</span>`);
    if (people.long) stats.push(html`<span class="chip chip-warn">${people.long} dòng dài</span>`);
    if (people.capped) stats.push(html`<span class="chip chip-danger">Chỉ lấy ${MAX_ITEMS} đầu</span>`);

    const preview = people.items.slice(0, 8).map(
        (name) => html`<span class="chip chip-tint chip-av">${avatar(name, "cast-xs")}${name}</span>`,
    );
    if (people.items.length > 8) preview.push(html`<span class="chip">+${people.items.length - 8}</span>`);

    const issues = people.issues.slice(0, 3).map((issue) => {
        const [tone, label] = ISSUE_KIND[issue.kind] || ISSUE_KIND.dup;
        return html`<div class="rb-line"><span class="chip ${tone}">${label}</span>
            <span class="grow t1">${clip(issue.value, 44)}</span></div>`;
    });
    if (people.issues.length > 3) {
        issues.push(html`<div class="rb-line muted">còn ${people.issues.length - 3} dòng khác cần xem</div>`);
    }

    const actions = [];
    if (people.upper) {
        actions.push(html`<button class="btn btn-sm" data-act="gc-roster-fix" data-kind="case">
            ${icon("spark", 13)}Viết hoa kiểu tên</button>`);
    }
    if (people.dropped || people.skipped || people.rescued) {
        actions.push(html`<button class="btn btn-sm" data-act="gc-roster-fix" data-kind="prune">
            ${icon("list", 13)}Chỉ giữ ${people.items.length} tên</button>`);
    }
    if (people.items.length > 1) {
        actions.push(html`<button class="btn btn-sm" data-act="gc-roster-fix" data-kind="sort">
            ${icon("chevronD", 13)}Sắp xếp A→Z</button>`);
    }
    if (!people.items.length) {
        actions.push(html`<button class="btn btn-sm" data-act="gc-roster-fix" data-kind="sample">
            ${icon("users", 13)}Thử với 10 tên mẫu</button>`);
    }

    return html`<div class="roster-board">
        <div class="meta-chips">${stats}</div>
        ${preview.length ? html`<div class="meta-chips rb-preview">${preview}</div>` : ""}
        ${issues.length ? html`<div class="rb-issues">${issues}</div>` : ""}
        ${actions.length ? html`<div class="rb-actions">${actions}</div>` : ""}
        <div class="rb-hint">${lines
            ? `Nhận ${people.items.length} tên từ ${lines} dòng — mỗi dòng một người, cách nhau bằng dấu phẩy cũng được.`
            : "Dán danh sách vào ô trên; tên trùng, mã số học phần và số thứ tự sẽ được nhận ra ngay."}</div>
    </div>`;
}

function fixRoster(root, kind) {
    const box = root.querySelector("[data-field='roster']");
    if (!box) return;
    const before = box.value;
    const after = kind === "case" ? prettyRoster(before)
        : kind === "sort" ? sortRoster(before)
            : kind === "sample" ? SAMPLE.join("\n")
                : parseList(before).items.join("\n");
    if (after === before) {
        sfx.warn();
        toast("Danh sách không có gì để sửa.", "", 2400);
        return;
    }
    box.value = after;
    currentList().roster = after;
    saveHub();
    flushHub();
    paintCounts(root, after);
    if (g.sub === "wheel" && !g.spinning) paintWheel(root);
    box.focus();
    box.setSelectionRange(after.length, after.length);
    sfx.add();
    toast(
        kind === "sample" ? "Đã nhập danh sách mẫu — sửa lại tên lớp bạn rồi quay."
            : `Đã ${kind === "case" ? "viết hoa lại tên" : kind === "sort" ? "sắp xếp A→Z" : "gọn danh sách"}.`,
        "ok",
        2400,
    );
}

// Gõ/dán thì không reload (mất con trỏ), nên số đếm và cảnh báo phải vẽ tay.
function paintCounts(root, roster) {
    const people = parseList(roster);
    const n = people.items.length;
    root.querySelectorAll("[data-count]").forEach((el) => {
        el.textContent = el.dataset.count.replace("%d", String(n));
        if (!el.classList.contains("chip")) return;
        el.classList.toggle("chip-ok", n > 0);
        el.classList.toggle("chip-warn", n === 0);
    });
    root.querySelectorAll("[data-notes]").forEach((el) => {
        el.innerHTML = rosterBoard(people, roster).__html;
    });
}

function listSwitcher() {
    return html`<div class="filter-row" style="padding:0">
        <div class="segmented">
            ${hub.lists.map(
                (item) => html`<button data-act="gc-list-use" data-name="${item.name}"
                    data-active="${item.name === hub.active ? "1" : ""}"
                    title="${parseList(item.roster).items.length} người">${item.name}</button>`,
            )}
        </div>
        <div class="spacer"></div>
        <button class="btn btn-sm" data-act="gc-list-new">${icon("spark", 14)}Thêm</button>
        <button class="btn btn-sm" data-act="gc-list-rename">${icon("edit", 14)}Đổi tên</button>
        <button class="btn btn-sm" data-act="gc-list-delete">${icon("x", 14)}Xoá</button>
    </div>`;
}

async function newList(ctx) {
    if (hub.lists.length >= MAX_LISTS) {
        toast(`Chỉ lưu tối đa ${MAX_LISTS} danh sách trên máy.`, "warn", 3600);
        return;
    }
    const values = await dialog({
        title: "Danh sách mới",
        desc: "Đặt tên theo lớp hoặc môn học để lần sau dùng lại.",
        fields: [{ name: "name", label: "Tên danh sách", placeholder: "Ví dụ: CNTP — lớp 21DNTP01" }],
        confirm: "Tạo",
    });
    if (!values) return;
    addList(values.name);
    g.editing = true;
    resetResults();
    await ctx.reload({ transition: "none" });
}

async function renameList(ctx) {
    const values = await dialog({
        title: "Đổi tên danh sách",
        desc: "Tên này hiện trên nút chọn danh sách.",
        fields: [{ name: "name", label: "Tên mới", value: hub.active }],
        confirm: "Lưu",
    });
    if (!values) return;
    if (!renameActive(values.name)) toast("Tên đó đã dùng rồi.", "warn", 2600);
    await ctx.reload({ transition: "none" });
}

async function deleteList(ctx) {
    const ok = await dialog({
        title: "Xoá danh sách",
        desc: `“${hub.active}” sẽ bị gỡ khỏi máy. Các danh sách khác không đổi.`,
        fields: [],
        confirm: "Xoá",
        tone: "danger",
    });
    if (!ok) return;
    removeActive();
    resetResults();
    await ctx.reload({ transition: "none" });
}

/* -------------------------------- Bánh xe -------------------------------- */

function wheelPool() {
    const { items } = parseList(currentList().roster);
    return hub.settings.excludePicked ? items.filter((name) => !g.wheel.excluded.includes(name)) : items;
}

function wheelPage() {
    const pool = wheelPool();
    const all = parseList(currentList().roster).items;
    if (!all.length) {
        return html`<div class="card"><div class="empty">${icon("wheel", 26)}
            <h4>Chưa có danh sách</h4>
            <div>Bấm <b>Chỉnh danh sách</b> ở trên và dán tên các bạn trong nhóm để bắt đầu.</div>
            <button class="btn btn-primary" data-act="gc-edit">${icon("edit", 15)}Nhập danh sách</button>
        </div></div>`;
    }
    return html`
        <div class="grid grid-2" style="align-items:start">
            <div class="card">
                <div class="card-head">${icon("wheel", 15)}<h3>Bánh xe</h3>
                    <span class="right chip">${pool.length} ô</span></div>
                <div class="card-body wheel-wrap" data-shake="${fresh(g.wheel.winAt) && !reduceMotion() ? "1" : ""}">
                    <div class="wheel-mount" aria-live="polite"></div>
                    <div class="wheel-controls">
                        <button class="btn btn-primary btn-block" data-act="gc-spin"
                            ${pool.length < 2 ? safe("disabled") : safe("")}>
                            ${icon("refresh", 15)}${g.spinning ? "Đang quay…" : pool.length ? "Quay" : "Cần thêm ít nhất 2 người"}
                        </button>
                        <label class="check" style="margin-top:10px" title="Bỏ chọn nếu muốn một người trúng nhiều lần">
                            <input type="checkbox" data-field="excludePicked" ${hub.settings.excludePicked ? safe("checked") : safe("")} />
                            <span>Đã quay thì loại khỏi lần sau</span>
                        </label>
                    </div>
                    ${fresh(g.wheel.winAt) && !reduceMotion() ? confettiLayer() : ""}
                </div>
            </div>
            <div>
                ${g.wheel.winner
                    ? html`<div class="card gcard win-card" data-pop="${fresh(g.wheel.winAt) ? "1" : ""}" style="${subjectStyle(g.wheel.winner)}">
                          <div class="card-head">${icon("star", 15)}<h3>Kết quả</h3>
                              <span class="right chip chip-ok">Vừa quay</span></div>
                          <div class="card-body win-body">
                              <img class="win-art" src="assets/win-cheer.webp" alt="" width="512" height="512" />
                              ${avatar(g.wheel.winner, "cast-xl")}
                              <div class="wheel-winner selectable">${g.wheel.winner}</div>
                          </div>
                          <div class="card-foot">
                              <button class="btn btn-sm" data-act="gc-copy" data-text="${g.wheel.winner}">${icon("doc", 14)}Chép tên</button>
                              <button class="btn btn-sm" data-act="gc-spin">${icon("refresh", 14)}Quay lại</button>
                          </div>
                      </div>`
                    : html`<div class="card"><div class="empty" style="padding:22px">${icon("wheel", 22)}
                          <div>Bánh xe sẽ dừng ở một tên ngẫu nhiên, mỗi tên xác suất như nhau.</div></div></div>`}
                ${g.wheel.excluded.length
                    ? html`<div class="card" style="margin-top:12px">
                          <div class="card-head">${icon("users", 15)}<h3>Đã quay</h3>
                              <span class="right chip">${g.wheel.excluded.length}</span></div>
                          <div class="card-body meta-chips">
                              ${g.wheel.excluded.map(
                                  (name) => html`<button class="chip chip-tint chip-av" data-act="gc-unpick" data-name="${name}"
                                      title="Cho quay lại">${avatar(name, "cast-xs")}${name} ${icon("x", 11)}</button>`,
                              )}
                          </div>
                          <div class="card-foot">
                              <button class="btn btn-sm" data-act="gc-reset-picked">${icon("refresh", 14)}Chơi lại từ đầu (${all.length - g.wheel.excluded.length} còn lại)</button>
                          </div>
                      </div>`
                    : ""}
                ${pool.length > 14
                    ? html`<div class="card" style="margin-top:12px">
                          <div class="card-head">${icon("list", 15)}<h3>Ô trên bánh xe</h3>
                              <span class="right chip">${pool.length}</span></div>
                          <div class="list">
                              ${pool.map(
                                  (name) => html`<div class="row">
                                      <img class="cast-av cast-xs" src="${castSrc(name)}" alt="" />
                                      <span class="grow t1 selectable" style="font-size:13px">${name}</span>
                                  </div>`,
                              )}
                          </div>
                      </div>`
                    : ""}
            </div>
        </div>`;
}

/** Vẽ lại riêng bánh xe để gõ/dán tên không làm mất focus ô textarea. */
function paintWheel(root) {
    const mount = root.querySelector(".wheel-mount");
    if (!mount) return;
    const items = wheelPool();
    mount.innerHTML = wheelSvg(items).__html;
    const pot = mount.querySelector(".wheel-pot");
    if (pot) pot.setAttribute("transform", `rotate(${g.angle.toFixed(2)} ${CX} ${CY})`);
}

function wheelSvg(items) {
    const n = items.length;
    if (!n) {
        return html`<div class="empty" style="padding:18px">${icon("users", 22)}
            <div>Danh sách này đã quay hết. Bấm <b>Chơi lại từ đầu</b>.</div></div>`;
    }
    const seg = 360 / n;
    const showLabels = seg >= 25;
    const labelChars = n <= 12 ? 12 : 9;
    const wedges = items.map((name, index) => {
        const a0 = ((index * seg - 90) * Math.PI) / 180;
        const a1 = (((index + 1) * seg - 90) * Math.PI) / 180;
        const x0 = CX + RADIUS * Math.cos(a0);
        const y0 = CY + RADIUS * Math.sin(a0);
        const x1 = CX + RADIUS * Math.cos(a1);
        const y1 = CY + RADIUS * Math.sin(a1);
        // n = 1 thì cung tròn suy biến (điểm đầu = điểm cuối) → vẽ hình tròn đầy.
        const path = n === 1
            ? `M${CX},${CY - RADIUS} A${RADIUS},${RADIUS} 0 1 1 ${CX - 0.01},${CY - RADIUS} Z`
            : `M${CX},${CY} L${x0.toFixed(2)},${y0.toFixed(2)} A${RADIUS},${RADIUS} 0 ${seg > 180 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)} Z`;
        const mid = ((index + 0.5) * seg - 90) * (Math.PI / 180);
        const lx = CX + RADIUS * 0.58 * Math.cos(mid);
        const ly = CY + RADIUS * 0.58 * Math.sin(mid);
        const tone = index % 5;
        // Nhãn chạy dọc bán kính: nằm ngang thì hai ô kề nhau đè chữ ở 10 phần.
        let tilt = (index + 0.5) * seg - 90;
        if (tilt > 90 || tilt < -90) tilt += 180;
        const spin = `rotate(${tilt.toFixed(1)} ${lx.toFixed(1)} ${ly.toFixed(1)})`;
        return html`<g>
            <path class="wheel-seg" style="${safe(`fill:var(--sub-${tone + 1}-soft)`)}" d="${path}"></path>
            ${showLabels
                ? html`<text class="wheel-label" style="${safe(`fill:var(--sub-${tone + 1})`)}" transform="${safe(spin)}"
                      x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${clip(name, labelChars)}</text>`
                : ""}
        </g>`;
    });
    // Mặt ở tâm: tên trúng thì ra avatar của bạn đó, chưa quay thì luân phiên cả dàn.
    const face = g.wheel.winner ? castOf(g.wheel.winner) : g.wheel.face || 1;
    const flash = fresh(g.wheel.winAt) && !reduceMotion();
    return html`<svg class="wheel-svg" viewBox="0 0 300 300" role="img" aria-label="Bánh xe ${n} phần">
        <defs><clipPath id="gc-face"><circle cx="${CX}" cy="${CY}" r="30"></circle></clipPath></defs>
        <g class="wheel-pot">${wedges}</g>
        <circle class="wheel-rim" cx="${CX}" cy="${CY}" r="${RADIUS}"></circle>
        ${flash ? safe(`<circle class="wheel-flash" cx="${CX}" cy="${CY}" r="${RADIUS - 4}"></circle>`) : ""}
        <path class="wheel-needle" d="M${CX - 9},2 L${CX + 9},2 L${CX},26 Z"></path>
        <circle class="wheel-hub" cx="${CX}" cy="${CY}" r="34"></circle>
        <image class="wheel-face" href="assets/cast-${face}.webp" x="120" y="120" width="60" height="60"
            clip-path="url(#gc-face)" preserveAspectRatio="xMidYMid slice"></image>
        <circle class="wheel-face-ring" cx="${CX}" cy="${CY}" r="31"></circle>
    </svg>`;
}

const clip = (value, max) => {
    const chars = [...String(value).trim()];
    return chars.length > max ? `${chars.slice(0, max).join("")}…` : chars.join("");
};

function doSpin(ctx, root) {
    if (g.spinning) return;
    const items = wheelPool();
    if (!items.length) {
        sfx.warn();
        toast("Danh sách đã quay hết — bấm Chơi lại từ đầu.", "warn", 3200);
        return;
    }
    if (items.length === 1) {
        finishSpin(items[0], ctx, false);
        return;
    }

    // Chọn người trước rồi mới tính góc đích: phân phối đều và không bao giờ dừng vào vạch chia.
    const winner = randInt(items.length);
    const seg = 360 / items.length;
    const mid = winner * seg + seg / 2;
    const jitter = (randInt(Math.max(1, Math.floor(seg * 0.6))) - seg * 0.3) * (items.length > 24 ? 0.5 : 1);
    const target = ((360 - mid + jitter) % 360 + 360) % 360;
    const from = ((g.angle % 360) + 360) % 360;
    const turns = 4 + randInt(3);
    const delta = (target - from + 360) % 360;
    const finish = g.angle + turns * 360 + delta;

    paintWheel(root);
    const mount = root.querySelector(".wheel-mount");
    const pot = root.querySelector(".wheel-pot");
    const needle = root.querySelector(".wheel-needle");
    const face = root.querySelector(".wheel-face");
    if (!pot) return;

    const token = ++g.run;
    g.spinning = true;
    if (reduceMotion()) {
        g.angle = target;
        pot.setAttribute("transform", `rotate(${target.toFixed(2)} ${CX} ${CY})`);
        g.spinning = false;
        if (mount) delete mount.dataset.spin;
        finishSpin(items[winner], ctx, token !== g.run || !pot.isConnected);
        return;
    }

    if (mount) mount.dataset.spin = "1";
    sfx.wheelBegin();
    const start = performance.now();
    const duration = 3400;
    // Đạo hàm của easing bậc 4: tốc độ (deg/ms) ở đầu vòng quay, dùng cho kim + tick.
    const speed0 = ((finish - g.angle) * 4) / duration;
    let lastFace = 0;
    let nearFired = false;
    const step = (now) => {
        if (token !== g.run || !pot.isConnected) {
            g.spinning = false;
            return;
        }
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - (1 - t) ** 4;
        const angle = g.angle + (finish - g.angle) * eased;
        pot.setAttribute("transform", `rotate(${angle.toFixed(2)} ${CX} ${CY})`);
        // Mặt ở tâm đảo liên tục như máy slot, chậm dần rồi khớp hẳn vào tên trúng.
        if (face && now - lastFace > (t < 0.72 ? 90 : 250)) {
            lastFace = now;
            g.wheel.face = 1 + randInt(CAST_SIZE);
            face.setAttribute("href", `assets/cast-${g.wheel.face}.webp`);
        }
        const bend = Math.min(12, speed0 * (1 - t) ** 3 * 6);
        needle?.setAttribute("transform", `rotate(${(-bend).toFixed(1)} ${CX} 1)`);
        if (!nearFired && t > 0.78) {
            nearFired = true;
            sfx.near();
        }
        sfx.tick(angle, seg);
        if (t < 1) {
            requestAnimationFrame(step);
            return;
        }
        if (mount) delete mount.dataset.spin;
        needle?.removeAttribute("transform");
        g.angle = ((finish % 360) + 360) % 360;
        g.spinning = false;
        finishSpin(items[winner], ctx, false);
    };
    requestAnimationFrame(step);
}

function finishSpin(name, ctx, aborted) {
    if (aborted) return;
    g.wheel.winner = name;
    g.wheel.winAt = stamp();
    g.wheel.face = castOf(name);
    bumpPlay("spin");
    if (hub.settings.excludePicked && !g.wheel.excluded.includes(name)) g.wheel.excluded.push(name);
    sfx.win();
    toast(`Bánh xe gọi: ${name}`, "ok", 2600);
    ctx.reload({ transition: "none" });
}

/**
 * Giấy bắn thuần CSS: không hẹn giờ, không rAF, node chết cùng lần vẽ lại kế tiếp.
 * Random chỉ ở số đo nên mới ghép chuỗi thẳng — không có chữ nào của người dùng rơi vào đây.
 */
function confettiLayer() {
    const bits = [];
    for (let i = 0; i < 34; i += 1) {
        const angle = (i / 34) * Math.PI * 2 + Math.random() * 0.3;
        const reach = 70 + Math.random() * 95;
        const dx = Math.round(Math.cos(angle) * reach);
        const dy = Math.round(Math.sin(angle) * reach * 0.65 + 110 + Math.random() * 70);
        const size = 5 + Math.round(Math.random() * 4);
        bits.push(`<i style="--dx:${dx}px;--dy:${dy}px;--rot:${Math.round(200 + Math.random() * 420)}deg;`
            + `--d:${Math.round(Math.random() * 150)}ms;width:${size}px;height:${size + 4}px;background:var(--sub-${i % 5 + 1})"></i>`);
    }
    return safe(`<div class="fx-confetti">${bits.join("")}</div>`);
}

/* -------------------------------- Chia nhóm -------------------------------- */

function groupsPage() {
    const people = parseList(currentList().roster).items;
    const settings = hub.settings;
    const size = settings.groupMode === "count" ? settings.groups : settings.perGroup;
    const deal = fresh(g.groups.at) && !reduceMotion();
    return html`
        <div class="card" style="margin-bottom:12px">
            <div class="card-body">
                <div class="filter-row" style="padding:0">
                    <div class="segmented">
                        <button data-act="gc-option" data-key="groupMode" data-value="count"
                            data-active="${settings.groupMode === "count" ? "1" : ""}">Số nhóm</button>
                        <button data-act="gc-option" data-key="groupMode" data-value="size"
                            data-active="${settings.groupMode === "size" ? "1" : ""}">Mỗi nhóm</button>
                    </div>
                    <div class="stepper">
                        <button class="btn btn-icon btn-sm" data-act="gc-step" data-key="${settings.groupMode === "count" ? "groups" : "perGroup"}" data-by="-1">${icon("chevronD", 14)}</button>
                        <input class="input" type="number" min="1" max="60"
                            data-field="${settings.groupMode === "count" ? "groups" : "perGroup"}"
                            value="${settings.groupMode === "count" ? settings.groups : settings.perGroup}" />
                        <button class="btn btn-icon btn-sm" data-act="gc-step" data-key="${settings.groupMode === "count" ? "groups" : "perGroup"}" data-by="1">${icon("chevronR", 14)}</button>
                    </div>
                    <div class="spacer"></div>
                    <button class="btn btn-primary" data-act="gc-split" ${people.length < 2 ? safe("disabled") : safe("")}>
                        ${icon("shuffle", 15)}Chia nhóm
                    </button>
                </div>
                <div class="muted" style="margin-top:8px;font-size:12px">
                    ${people.length
                        ? `${people.length} bạn · ${settings.groupMode === "count" ? `chia ${Math.min(size, people.length)} nhóm` : `mỗi nhóm ${Math.min(size, people.length)} bạn`}`
                        : "Chưa có danh sách — chỉnh danh sách ở trên."}
                </div>
            </div>
        </div>
        ${g.groups.note ? html`<div class="banner" style="margin-bottom:12px">${icon("info", 15)}<div class="grow">${g.groups.note}</div></div>` : ""}
        ${g.groups.result
            ? html`
                <div class="grid grid-2">
                    ${g.groups.result.map(
                        (group, index) => html`<div class="card gcard" data-in="${deal ? "1" : ""}"
                            style="${subjectStyle(`nhom-${index + 1}`)};--i:${Math.min(index, 12)}">
                            <div class="card-head">${icon("users", 15)}<h3>Nhóm ${index + 1}</h3>
                                <span class="right chip">${group.length} bạn</span></div>
                            <div class="list">
                                ${group.map(
                                    (name, slot) => html`<div class="row" style="--j:${Math.min(slot, 10)}">
                                        ${avatar(name)}<span class="grow t1 selectable">${name}</span></div>`,
                                )}
                            </div>
                        </div>`,
                    )}
                </div>
                <div class="filter-row" style="padding-top:12px">
                    <button class="btn" data-act="gc-split">${icon("shuffle", 14)}Đổi lại</button>
                    <button class="btn" data-act="gc-copy-groups">${icon("doc", 14)}Sao chép</button>
                    <div class="spacer"></div>
                    <button class="btn btn-quiet" data-act="gc-clear-groups">${icon("x", 14)}Xoá kết quả</button>
                </div>`
            : html`<div class="card"><div class="empty">${icon("users", 24)}<h4>Chưa chia nhóm</h4>
                  <div>Kết quả là ngẫu nhiên thật (Fisher–Yates), bấm lại sẽ ra cách chia khác.</div></div></div>`}`;
}

function makeGroups(ctx, root) {
    const people = parseList(root.querySelector("[data-field='roster']")?.value ?? currentList().roster).items;
    const settings = hub.settings;
    if (people.length < 2) {
        sfx.warn();
        toast("Cần ít nhất 2 bạn trong danh sách.", "warn", 3000);
        return;
    }
    let note = "";
    let result;
    if (settings.groupMode === "count") {
        const want = Math.max(1, settings.groups || 1);
        if (want > people.length) {
            note = `Lớp chỉ có ${people.length} bạn nên mình chia thành ${people.length} nhóm.`;
        }
        result = splitGroups(people, want);
    } else {
        const per = Math.max(1, settings.perGroup || 1);
        result = splitBySize(people, per);
        const last = result[result.length - 1];
        if (last.length < per) note = `Nhóm ${result.length} lẻ ${last.length} bạn.`;
    }
    g.groups.result = result;
    g.groups.note = note;
    g.groups.at = stamp();
    bumpPlay();
    sfx.shuffle();
    sfx.stagger(result.length, 110);
    return ctx.reload({ transition: "none" });
}

const groupText = (result) =>
    !result ? "" : result.map((group, index) => `Nhóm ${index + 1}: ${group.join(", ")}`).join("\n");

/* -------------------------------- Chia việc -------------------------------- */

function tasksPage() {
    const people = parseList(currentList().roster).items;
    const tasks = parseList(currentList().tasks, false).items;
    const result = g.tasks.result;
    const deal = fresh(g.tasks.at) && !reduceMotion();
    const heaviest = result ? Math.max(...result.map((row) => row.tasks.length)) : 0;
    return html`
        <div class="card" style="margin-bottom:12px">
            <div class="card-body">
                <div class="filter-row" style="padding:0">
                    <div class="segmented">
                        <button data-act="gc-option" data-key="taskMode" data-value="even"
                            data-active="${hub.settings.taskMode === "even" ? "1" : ""}">Chia đều</button>
                        <button data-act="gc-option" data-key="taskMode" data-value="one"
                            data-active="${hub.settings.taskMode === "one" ? "1" : ""}">Mỗi người 1 việc</button>
                    </div>
                    <div class="spacer"></div>
                    <button class="btn btn-primary" data-act="gc-split-tasks"
                        ${people.length && tasks.length ? safe("") : safe("disabled")}>${icon("shuffle", 15)}Chia việc</button>
                </div>
                <div class="muted" style="margin-top:8px;font-size:12px">
                    ${tasks.length} đầu việc · ${people.length} người
                    ${tasks.length && people.length && hub.settings.taskMode === "one" && tasks.length !== people.length
                        ? html`<span class="chip chip-warn">Việc ${tasks.length > people.length ? "thừa" : "thiếu"} ${Math.abs(tasks.length - people.length)}</span>`
                        : ""}
                </div>
            </div>
        </div>
        ${result
            ? html`<div class="card" data-pop="${deal ? "1" : ""}">
                  <div class="card-head">${icon("list", 15)}<h3>Phân công</h3>
                      <span class="right chip">Nhiều nhất ${heaviest} việc</span></div>
                  <div class="list">
                      ${result.map(
                          (row, index) => html`<div class="row" data-in="${deal ? "1" : ""}" style="--i:${Math.min(index, 14)}">
                              ${avatar(row.name, "cast-md")}
                              <div class="grow">
                                  <div class="t1 selectable">${row.name}</div>
                                  <div class="t2 selectable" style="white-space:normal">${row.tasks.join(" · ") || "Không có việc"}</div>
                              </div>
                              <span class="chip">${row.tasks.length}</span>
                          </div>`,
                      )}
                  </div>
                  <div class="card-foot">
                      <button class="btn btn-sm" data-act="gc-split-tasks">${icon("shuffle", 14)}Đổi lại</button>
                      <button class="btn btn-sm" data-act="gc-copy-tasks">${icon("doc", 14)}Sao chép</button>
                  </div>
              </div>`
            : html`<div class="card"><div class="empty">${icon("list", 24)}<h4>Chưa chia việc</h4>
                  <div>Nhập đầu việc ở khung <b>Đầu việc</b> (bấm Chỉnh danh sách) rồi bấm Chia việc.</div></div></div>`}`;
}

function makeTasks(ctx, root) {
    const people = parseList(root.querySelector("[data-field='roster']")?.value ?? currentList().roster).items;
    const tasks = parseList(root.querySelector("[data-field='tasks']")?.value ?? currentList().tasks, false).items;
    if (!people.length || !tasks.length) {
        sfx.warn();
        toast("Cần cả danh sách người và danh sách việc.", "warn", 3000);
        return;
    }
    const pool = hub.settings.taskMode === "one" ? tasks.slice(0, people.length) : tasks;
    g.tasks.result = assignTasks(pool, people);
    g.tasks.at = stamp();
    bumpPlay();
    sfx.shuffle();
    sfx.stagger(g.tasks.result.length, 70, 6);
    return ctx.reload({ transition: "none" });
}

const taskText = (result) =>
    !result ? "" : result.map((row) => `${row.name}: ${row.tasks.join(", ") || "—"}`).join("\n");

/* --------------------------- Bốc thăm · đồng xu · xúc xắc --------------------------- */

function drawPage() {
    const people = parseList(currentList().roster).items;
    const order = g.draw.order;
    const motion = !reduceMotion();
    const reveal = fresh(g.draw.orderAt) && motion;
    const flip = fresh(g.draw.coinAt) && motion;
    const tumble = fresh(g.draw.diceAt) && motion;
    return html`
        <div class="grid grid-3" style="align-items:start">
            <div class="card">
                <div class="card-head">${icon("shuffle", 15)}<h3>Thứ tự thuyết trình</h3></div>
                <div class="card-body">
                    <button class="btn btn-primary btn-block" data-act="gc-order" ${people.length < 2 ? safe("disabled") : safe("")}>
                        ${icon("shuffle", 15)}Bốc${order.length ? " lại" : ""}
                    </button>
                    ${order.length
                        ? html`<ol class="list pill-list">
                                  ${order.slice(0, g.draw.shown).map(
                                      (name, index) => html`<li class="row" data-in="${reveal && index >= g.draw.shown - g.draw.step ? "1" : ""}"
                                          style="--i:${Math.max(0, Math.min(index - (g.draw.shown - g.draw.step), 9))}">
                                          <span class="chip chip-tint">${index + 1}</span>
                                          ${avatar(name)}<span class="grow t1 selectable">${name}</span></li>`,
                                  )}
                              </ol>
                              <div class="filter-row" style="padding-top:10px">
                                  ${g.draw.shown < order.length
                                      ? html`<button class="btn btn-sm" data-act="gc-reveal">${icon("chevronD", 14)}Lộ tiếp (${g.draw.shown}/${order.length})</button>
                                            <button class="btn btn-sm" data-act="gc-reveal-all">Hiện hết</button>`
                                      : html`<button class="btn btn-sm" data-act="gc-copy" data-text="${order.map((name, index) => `${index + 1}. ${name}`).join("\n")}">${icon("doc", 14)}Sao chép</button>`}
                              </div>`
                        : html`<div class="muted" style="margin-top:10px;font-size:12px">Bốc một lượt rồi lộ từng người để cả lớp hồi hộp.</div>`}
                </div>
            </div>

            <div class="card">
                <div class="card-head">${icon("coin", 15)}<h3>Đồng xu</h3></div>
                <div class="card-body">
                    <button class="btn btn-block" data-act="gc-coin">${icon("refresh", 15)}Tung</button>
                    ${g.draw.coin ? html`<div class="coin-flip" data-flip="${flip ? "1" : ""}" data-face="${g.draw.coin}"
                            aria-label="Đồng xu ra ${g.draw.coin}">
                          <div class="coin-in">
                              <span class="coin-face coin-a">Sấp</span>
                              <span class="coin-face coin-b">Ngửa</span>
                          </div>
                      </div>` : ""}
                    ${g.draw.coinLog.length
                        ? html`<div class="meta-chips">${g.draw.coinLog.map((face) => html`<span class="chip ${face === "Sấp" ? "chip-tint" : ""}">${face}</span>`)}</div>`
                        : ""}
                </div>
            </div>

            <div class="card">
                <div class="card-head">${icon("dice", 15)}<h3>Xúc xắc</h3></div>
                <div class="card-body">
                    <div class="filter-row" style="padding:0 0 10px">
                        <div class="segmented">
                            ${[4, 6, 12].map(
                                (faces) => html`<button data-act="gc-option" data-key="diceSides" data-numeric="1" data-value="${faces}"
                                    data-active="${Number(hub.settings.diceSides) === faces ? "1" : ""}">${faces} mặt</button>`,
                            )}
                        </div>
                        <div class="stepper">
                            <button class="btn btn-icon btn-sm" data-act="gc-step" data-key="diceCount" data-by="-1">${icon("chevronD", 14)}</button>
                            <input class="input" type="number" min="1" max="20" data-field="diceCount" value="${hub.settings.diceCount}" />
                            <button class="btn btn-icon btn-sm" data-act="gc-step" data-key="diceCount" data-by="1">${icon("chevronR", 14)}</button>
                        </div>
                    </div>
                    <button class="btn btn-primary btn-block" data-act="gc-roll">${icon("dice", 15)}Gieo</button>
                    ${g.draw.dice.length
                        ? html`<div class="meta-chips" style="margin-top:10px">
                                  ${g.draw.dice.map(
                                      (face, index) => html`<span class="chip chip-ok die-face" data-tumble="${tumble ? "1" : ""}"
                                          style="--i:${Math.min(index, 12)}">${face}</span>`,
                                  )}
                                  <span class="chip">Tổng ${g.draw.dice.reduce((sum, face) => sum + face, 0)}</span>
                              </div>`
                        : ""}
                </div>
            </div>
        </div>`;
}

function makeOrder(ctx, root) {
    const people = parseList(root.querySelector("[data-field='roster']")?.value ?? currentList().roster).items;
    if (people.length < 2) {
        sfx.warn();
        toast("Cần ít nhất 2 bạn trong danh sách.", "warn", 3000);
        return;
    }
    g.draw.order = shuffle(people);
    g.draw.shown = 1;
    g.draw.step = 1;
    g.draw.orderAt = stamp();
    bumpPlay();
    sfx.shuffle();
    sfx.deal(0);
    return ctx.reload({ transition: "none" });
}

async function stepNumber(ctx, key, by) {
    const limits = { groups: [1, 60], perGroup: [1, 60], diceCount: [1, 20] };
    const [min, max] = limits[key] || [1, 60];
    hub.settings[key] = Math.min(max, Math.max(min, (Number(hub.settings[key]) || min) + by));
    saveHub();
    if (key === "diceCount") g.draw.dice = [];
    return ctx.reload({ transition: "none" });
}

/* --------------------------------- Sao chép --------------------------------- */

function copyBlock(text) {
    const value = String(text || "").trim();
    if (!value) {
        sfx.warn();
        toast("Chưa có gì để sao chép.", "warn", 2600);
        return;
    }
    const fallback = () => {
        const hidden = document.createElement("textarea");
        hidden.value = value;
        hidden.setAttribute("readonly", "");
        hidden.style.position = "fixed";
        hidden.style.top = "-1000px";
        document.body.appendChild(hidden);
        hidden.select();
        let ok = false;
        try {
            ok = document.execCommand("copy");
        } catch {
            ok = false;
        }
        hidden.remove();
        if (ok) toast("Đã sao chép vào clipboard.", "ok", 2200);
        else openCopySheet(value);
    };
    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(value).then(() => toast("Đã sao chép vào clipboard.", "ok", 2200)).catch(fallback);
        return;
    }
    fallback();
}

/** Phương án chắc chắn thắng: sheet có textarea bôi đen sẵn, người dùng Ctrl+C. */
function openCopySheet(value) {
    openSheet(
        "Kết quả",
        "Bôi đen sẵn — nhấn Ctrl+C để sao chép",
        html`<textarea class="input textarea" id="gc-copy-block" rows="${Math.min(18, value.split("\n").length + 2)}">${value}</textarea>`,
    );
    requestAnimationFrame(() => {
        const box = document.getElementById("gc-copy-block");
        box?.focus();
        box?.select();
    });
    toast("Không dùng clipboard được — đã bôi đen để bạn Ctrl+C.", "", 3600);
}
