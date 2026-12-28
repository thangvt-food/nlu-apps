/* ==========================================================================
   view-games.js — Trò chơi nhóm: bánh xe may mắn, chia nhóm, chia việc, bốc thăm.
   Chạy hoàn toàn máy cục bộ, không cần đăng nhập DKMH. Logic + lưu ở games-core.js.
   ========================================================================== */
import { dialog, openSheet, toast } from "./ui.js";
import { html, icon, safe, subjectStyle } from "./util.js";
import {
    addList,
    assignTasks,
    coinToss,
    currentList,
    flushHub,
    hub,
    loadHub,
    MAX_ITEMS,
    MAX_LISTS,
    parseList,
    randInt,
    removeActive,
    renameActive,
    rollDice,
    saveHub,
    shuffle,
    splitBySize,
    splitGroups,
    useList,
} from "./games-core.js";

const GAMES = [
    { sub: "wheel", title: "Bánh xe may mắn", desc: "Quay gọi tên, bốc đề tài", icon: "wheel" },
    { sub: "groups", title: "Chia nhóm ngẫu nhiên", desc: "Chia lớp thành các nhóm đều nhau", icon: "users" },
    { sub: "tasks", title: "Chia việc cho nhóm", desc: "Phát đầu việc cân bằng cho từng người", icon: "list" },
    { sub: "draw", title: "Bốc thăm · đồng xu · xúc xắc", desc: "Thứ tự thuyết trình, sấp/ngửa, N mặt", icon: "dice" },
];

/** Trạng thái trong phiên — sống dai qua ctx.reload() vì ES module là singleton. */
const g = {
    sub: "home",
    editing: false,
    run: 0,
    angle: 0,
    spinning: false,
    wheel: { excluded: [], winner: "" },
    groups: { result: null, note: "" },
    tasks: { result: null },
    draw: { order: [], shown: 0, coin: "", coinLog: [], dice: [] },
};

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
        flushHub();
        armExitFlush();
        ctx.subtitle = "Bánh xe · chia nhóm · chia việc — chạy offline";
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

            if (act === "gc-open") return go(ctx, element.dataset.sub);
            if (act === "gc-back") return go(ctx, "home");
            if (act === "gc-edit") {
                g.editing = !g.editing;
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
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-reset-picked") {
                g.wheel.excluded = [];
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-option") {
                const raw = element.dataset.value;
                hub.settings[element.dataset.key] = element.dataset.numeric ? Number(raw) : raw;
                saveHub();
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-step") return stepNumber(ctx, element.dataset.key, Number(element.dataset.by));
            if (act === "gc-split") return makeGroups(ctx, root);
            if (act === "gc-clear-groups") {
                g.groups.result = null;
                g.groups.note = "";
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-copy-groups") return copyBlock(groupText(g.groups.result));
            if (act === "gc-split-tasks") return makeTasks(ctx, root);
            if (act === "gc-copy-tasks") return copyBlock(taskText(g.tasks.result));
            if (act === "gc-order") return makeOrder(ctx, root);
            if (act === "gc-reveal") {
                g.draw.shown = Math.min(g.draw.order.length, g.draw.shown + 1);
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-reveal-all") {
                g.draw.shown = g.draw.order.length;
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-coin") {
                const face = coinToss();
                g.draw.coin = face;
                g.draw.coinLog = [face, ...g.draw.coinLog].slice(0, 20);
                return ctx.reload({ transition: "none" });
            }
            if (act === "gc-roll") {
                g.draw.dice = rollDice(hub.settings.diceCount, hub.settings.diceSides);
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
    g.groups.result = null;
    g.groups.note = "";
    g.tasks.result = null;
    g.wheel = { excluded: [], winner: "" };
    g.draw = { order: [], shown: 0, coin: "", coinLog: [], dice: [] };
    g.angle = 0;
}

const go = async (ctx, sub) => {
    flushHub();
    g.sub = sub;
    if (sub === "wheel") g.wheel.winner = "";
    await ctx.reload({ transition: "none" });
};

/* ----------------------------------- Hub ----------------------------------- */

function gamesHome() {
    const { items } = parseList(currentList().roster);
    return html`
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
        </div>
        ${g.editing ? rosterCard() : ""}
        <div class="svc-grid">
            ${GAMES.map(
                (game) => html`<button class="svc-card" data-act="gc-open" data-sub="${game.sub}">
                    <span class="svc-icon">${icon(game.icon, 22)}</span>
                    <span class="svc-text"><b>${game.title}</b><i>${game.desc}</i></span>
                    <span class="chip ${items.length ? "chip-ok" : "chip-warn"}" data-count="%d người">${items.length} người</span>
                </button>`,
            )}
        </div>
        ${listSwitcher()}`;
}

function subShell(title, body) {
    const { items } = parseList(currentList().roster);
    return html`
        <div class="tkb-toolbar">
            <button class="btn" data-act="gc-back">${icon("chevronL", 15)}Trò chơi</button>
            <div class="week-label" style="min-width:0;padding-left:6px">
                <b style="font-size:15px">${title}</b>
            </div>
            <div class="spacer"></div>
            <button class="btn btn-sm" data-act="gc-edit" data-active="${g.editing ? "1" : ""}">
                ${icon("edit", 14)}<span data-count="Danh sách · %d">Danh sách · ${items.length}</span>
            </button>
        </div>
        ${g.editing ? rosterCard() : ""}
        ${body}`;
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
                    placeholder="Nguyễn Văn An&#10;Trần Thị Bình&#10;Lê Văn Cường — dán từ Excel/Google Sheets cũng được">${list.roster}</textarea>
                <div data-notes>${rosterNote(people)}</div>
                ${needsTasks ? html`
                    <div class="field-label" style="margin-top:12px">Đầu việc</div>
                    <textarea class="input textarea" data-field="tasks" rows="5"
                        placeholder="Làm slide&#10;Tìm tài liệu&#10;Đo thí nghiệm">${list.tasks}</textarea>`
                : ""}
            </div>
            <div class="card-foot">${listSwitcher()}</div>
        </div>`;
}

function rosterNote(people) {
    if (!people.dropped && !people.skipped && !people.capped) return html``;
    return html`<div class="banner" style="margin-top:10px">${icon("info", 15)}
        <div class="grow">${people.dropped ? `Đã bỏ ${people.dropped} tên trùng. ` : ""}
        ${people.skipped ? `Bỏ ${people.skipped} dòng mã số/không phải tên. ` : ""}
        ${people.capped ? `Chỉ giữ ${MAX_ITEMS} người đầu tiên mỗi danh sách.` : ""}</div></div>`;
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
        el.innerHTML = rosterNote(people).__html;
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
                <div class="card-body wheel-wrap">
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
                </div>
            </div>
            <div>
                ${g.wheel.winner
                    ? html`<div class="card gcard" style="${subjectStyle(g.wheel.winner)}">
                          <div class="card-head">${icon("star", 15)}<h3>Kết quả</h3>
                              <span class="right chip chip-ok">Vừa quay</span></div>
                          <div class="card-body">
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
                                  (name) => html`<button class="chip chip-tint" data-act="gc-unpick" data-name="${name}"
                                      title="Cho quay lại">${name} ${icon("x", 11)}</button>`,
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
                                  (name, index) => html`<div class="row">
                                      <span class="dot" style="${safe(`background:var(--sub-${index % 5 + 1}-soft)}`)}"></span>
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
    return html`<svg class="wheel-svg" viewBox="0 0 300 300" role="img" aria-label="Bánh xe ${n} phần">
        <g class="wheel-pot">${wedges}</g>
        <circle class="wheel-rim" cx="${CX}" cy="${CY}" r="${RADIUS}"></circle>
        <path class="wheel-needle" d="M${CX - 9},2 L${CX + 9},2 L${CX},26 Z"></path>
        <circle class="wheel-hub" cx="${CX}" cy="${CY}" r="17"></circle>
        <circle class="wheel-hub-dot" cx="${CX}" cy="${CY}" r="3.4"></circle>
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
    const pot = root.querySelector(".wheel-pot");
    if (!pot) return;

    const token = ++g.run;
    g.spinning = true;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
        g.angle = target;
        pot.setAttribute("transform", `rotate(${target.toFixed(2)} ${CX} ${CY})`);
        g.spinning = false;
        finishSpin(items[winner], ctx, token !== g.run || !pot.isConnected);
        return;
    }

    const start = performance.now();
    const duration = 3400;
    const step = (now) => {
        if (token !== g.run || !pot.isConnected) {
            g.spinning = false;
            return;
        }
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - (1 - t) ** 4;
        const angle = g.angle + (finish - g.angle) * eased;
        pot.setAttribute("transform", `rotate(${angle.toFixed(2)} ${CX} ${CY})`);
        if (t < 1) {
            requestAnimationFrame(step);
            return;
        }
        g.angle = ((finish % 360) + 360) % 360;
        g.spinning = false;
        finishSpin(items[winner], ctx, false);
    };
    requestAnimationFrame(step);
}

function finishSpin(name, ctx, aborted) {
    if (aborted) return;
    g.wheel.winner = name;
    if (hub.settings.excludePicked && !g.wheel.excluded.includes(name)) g.wheel.excluded.push(name);
    toast(`Bánh xe gọi: ${name}`, "ok", 2600);
    ctx.reload({ transition: "none" });
}

/* -------------------------------- Chia nhóm -------------------------------- */

function groupsPage() {
    const people = parseList(currentList().roster).items;
    const settings = hub.settings;
    const size = settings.groupMode === "count" ? settings.groups : settings.perGroup;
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
                        (group, index) => html`<div class="card gcard" style="${subjectStyle(`nhom-${index + 1}`)}">
                            <div class="card-head">${icon("users", 15)}<h3>Nhóm ${index + 1}</h3>
                                <span class="right chip">${group.length} bạn</span></div>
                            <div class="list">
                                ${group.map(
                                    (name) => html`<div class="row"><span class="grow t1 selectable">${name}</span></div>`,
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
    return ctx.reload({ transition: "none" });
}

const groupText = (result) =>
    !result ? "" : result.map((group, index) => `Nhóm ${index + 1}: ${group.join(", ")}`).join("\n");

/* -------------------------------- Chia việc -------------------------------- */

function tasksPage() {
    const people = parseList(currentList().roster).items;
    const tasks = parseList(currentList().tasks, false).items;
    const result = g.tasks.result;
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
            ? html`<div class="card">
                  <div class="card-head">${icon("list", 15)}<h3>Phân công</h3>
                      <span class="right chip">Nhiều nhất ${heaviest} việc</span></div>
                  <div class="list">
                      ${result.map(
                          (row) => html`<div class="row">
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
        toast("Cần cả danh sách người và danh sách việc.", "warn", 3000);
        return;
    }
    const pool = hub.settings.taskMode === "one" ? tasks.slice(0, people.length) : tasks;
    g.tasks.result = assignTasks(pool, people);
    return ctx.reload({ transition: "none" });
}

const taskText = (result) =>
    !result ? "" : result.map((row) => `${row.name}: ${row.tasks.join(", ") || "—"}`).join("\n");

/* --------------------------- Bốc thăm · đồng xu · xúc xắc --------------------------- */

function drawPage() {
    const people = parseList(currentList().roster).items;
    const order = g.draw.order;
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
                                      (name, index) => html`<li class="row"><span class="chip chip-tint">${index + 1}</span>
                                          <span class="grow t1 selectable">${name}</span></li>`,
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
                    ${g.draw.coin ? html`<div class="draw-big selectable">${g.draw.coin}</div>` : ""}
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
                                  ${g.draw.dice.map((face) => html`<span class="chip chip-ok die-face">${face}</span>`)}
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
        toast("Cần ít nhất 2 bạn trong danh sách.", "warn", 3000);
        return;
    }
    g.draw.order = shuffle(people);
    g.draw.shown = 1;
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
