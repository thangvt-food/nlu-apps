/* ==========================================================================
   view-tkb.js — thời khoá biểu: lưới theo tiết, danh sách theo ngày,
   chọn học kỳ/tuần, xuất ICS. Dữ liệu luôn lấy qua nhân Rust.
   ========================================================================== */
import { fetchTkb, exportIcs, data, remember } from "./api.js";
import { openSheet, toast, toastCode } from "./ui.js";
import { sampleTkb } from "./sample.js";
import {
    $, DAY_LABELS, addDays, dayNumber, html, icon, hhmm, parseVn,
    safe, startOfWeek, subjectStyle, toVn,
} from "./util.js";

const SLOT_H = 46;
const view = { week: 0, mode: "grid", hocKy: null, selected: null, loading: true, error: "", key: null, slide: null, stripScroll: null };

export default {
    id: "tkb",
    label: "TKB",
    icon: "calendar",
    title: "Thời khóa biểu",
    async render(ctx) {
        if (!ctx.session.demo && (view.loading || !data.tkb)) await load(ctx);
        if (data.tkb) {
            // Đổi học kỳ hoặc đổi giữa dữ liệu mẫu / dữ liệu thật thì nhảy về tuần hiện tại.
            const key = `${payload().hoc_ky_da_chon ?? ""}|${payload().source || "live"}`;
            if (view.key !== key) {
                view.key = key;
                view.week = currentWeekIndex();
                view.selected = null;
                view.stripScroll = null;
            }
        }
        const slide = view.slide;
        view.slide = null;
        return content(ctx, slide);
    },
    wire(ctx) {
        const root = ctx.content;
        revealWeekStrip(root);
        root.onclick = (event) => {
            const target = event.target.closest("[data-act]");
            if (!target) return;
            const act = target.dataset.act;
            if (act === "prev") setWeek(view.week - 1, ctx);
            if (act === "next") setWeek(view.week + 1, ctx);
            if (act === "today") setWeek(currentWeekIndex(), ctx);
            if (act === "mode") {
                view.mode = target.dataset.mode;
                ctx.reload();
            }
            if (act === "refresh") {
                if (ctx.session.demo) {
                    toast("Đang xem dữ liệu mẫu — không có gì để tải lại.", "", 1800);
                    return;
                }
                view.loading = true;
                ctx.reload(true);
            }
            if (act === "term") return;
            if (act === "export") doExport(ctx);
            if (act === "weekJump") setWeek(Number(target.dataset.index), ctx);
            if (act === "slot") openDetail(findClass(target.dataset.slot), ctx);
        };
        root.onchange = (event) => {
            if (event.target.dataset.act === "term") {
                view.hocKy = Number(event.target.value) || null;
                view.loading = true;
                if (ctx.session.demo) {
                    data.tkb = sampleTkb(view.hocKy ?? undefined);
                } else {
                    data.tkb = null;
                }
                ctx.reload(true);
            }
        };
        root.onkeydown = (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            const slot = event.target.closest(".tkb-slot[data-act='slot']");
            if (!slot) return;
            event.preventDefault();
            openDetail(findClass(slot.dataset.slot), ctx);
        };
    },
};

async function load(ctx) {
    try {
        view.error = "";
        remember("tkb", await fetchTkb(view.hocKy));
    } catch (error) {
        view.error = error.message;
        if (error.code === "no_session" || error.code === "expired") ctx.openLogin(error.message);
    } finally {
        view.loading = false;
    }
}

function payload() {
    return data.tkb || { data: null, ds_hoc_ky: [], hoc_ky_da_chon: null, source: "sample" };
}

function setWeek(index, ctx) {
    const weeks = payload().data?.ds_tuan_tkb || [];
    if (!weeks.length) return;
    const next = Math.min(Math.max(index, 0), weeks.length - 1);
    if (next === view.week) return;
    const strip = $(".week-strip");
    view.stripScroll = strip ? strip.scrollLeft : null;
    view.slide = next > view.week ? "next" : "prev";
    view.week = next;
    view.selected = null;
    ctx.reload({ transition: "none" });
}

/** Giữ vị trí cuộn của dải tuần và tự cuộn để tuần đang chọn luôn lộ ra. */
function revealWeekStrip(root) {
    const strip = root.querySelector(".week-strip");
    if (!strip) return;
    if (view.stripScroll != null) {
        strip.scrollLeft = view.stripScroll;
        view.stripScroll = null;
    }
    const active = strip.querySelector(".wk.on");
    if (!active) return;
    const box = strip.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.left >= box.left - 1 && item.right <= box.right + 1) return;
    const target = strip.scrollLeft + (item.left - box.left) - (box.width - item.width) / 2;
    smoothScrollLeft(strip, Math.max(0, target));
}

function smoothScrollLeft(el, target) {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        el.scrollLeft = target;
        return;
    }
    const start = el.scrollLeft;
    const delta = target - start;
    if (Math.abs(delta) < 1) return;
    const run = (el._scrollRun = (el._scrollRun || 0) + 1);
    const t0 = performance.now();
    const duration = 260;
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const step = (now) => {
        if (el._scrollRun !== run) return;
        const p = Math.min(1, (now - t0) / duration);
        el.scrollLeft = start + delta * ease(p);
        if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}

function currentWeekIndex() {
    const weeks = payload().data?.ds_tuan_tkb || [];
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const found = weeks.findIndex((week) => {
        const start = parseVn(week.ngay_bat_dau);
        const end = parseVn(week.ngay_ket_thuc);
        if (!start || !end) return false;
        end.setHours(23, 59, 59);
        return now >= start && now <= end;
    });
    return found === -1 ? 0 : found;
}

function slotsOf(body) {
    return (body?.ds_tiet_trong_ngay || [])
        .filter((slot) => slot.gio_bat_dau && slot.gio_ket_thuc)
        .sort((a, b) => a.tiet - b.tiet);
}

function findClass(id) {
    const week = (payload().data?.ds_tuan_tkb || [])[view.week];
    return week?.ds_thoi_khoa_bieu?.find((item, i) => classKey(item, i) === id);
}

const classKey = (item, index) => `${item.id_tkb || "c"}-${index}`;

function content(ctx, slide) {
    const body = payload().data;
    const terms = payload().ds_hoc_ky || [];
    const weeks = body?.ds_tuan_tkb || [];
    const slots = slotsOf(body);

    if (view.error && !body) {
        return html`<div class="card"><div class="empty">
            ${icon("alert", 26)}<h4>Chưa lấy được thời khoá biểu</h4>
            <div>${view.error}</div>
            <button class="btn btn-primary" data-act="refresh">${icon("refresh", 15)}Thử lại</button>
        </div></div>`;
    }
    if (!weeks.length) {
        return html`<div class="card"><div class="empty">${icon("calendar", 26)}<h4>Học kỳ này chưa có thời khoá biểu</h4></div></div>`;
    }

    const active = weeks[view.week] || weeks[0];
    // Khoá gắn theo vị trí trong danh sách gốc để findClass tra lại đúng lớp.
    const classes = (active.ds_thoi_khoa_bieu || [])
        .map((item, index) => ({ item, key: classKey(item, index) }))
        .filter(({ item }) => !item.is_nghi_day);

    return html`
        ${payload().source === "cache"
            ? html`<div class="banner" style="margin-bottom:11px">${icon("info", 15)}
                  Đang xem bản lưu ${payload().cached_at_label ? html`lúc ${payload().cached_at_label}` : ""} — ${payload().stale_message}
              </div>`
            : ""}
        ${toolbar(active, weeks, terms, ctx, slide)}
        ${view.mode === "grid" ? grid(active, classes, slots, slide) : agenda(active, classes, slide)}`;
}

function toolbar(active, weeks, terms, ctx, slide) {
    const selectedTerm = payload().hoc_ky_da_chon;
    const termOptions = terms.length
        ? terms
              .slice()
              .sort((a, b) => b.hoc_ky - a.hoc_ky)
              .map(
                  (term) => html`<option value="${term.hoc_ky}" ${String(term.hoc_ky) === String(selectedTerm) ? safe("selected") : safe("")}>
                      ${term.ten_hoc_ky || `Học kỳ ${term.hoc_ky}`}
                  </option>`,
              )
        : "";
    const range = activeWeekRange(weeks[view.week]);

    return html`<div class="tkb-toolbar">
        ${terms.length
            ? html`<select class="input" data-act="term" title="Chọn học kỳ">${termOptions}</select>`
            : ""}
        <div class="week-nav">
            <button class="btn btn-icon btn-quiet" data-act="prev" title="Tuần trước">${icon("chevronL", 16)}</button>
            <div class="week-label" data-slide="${slide || ""}">
                <b>Tuần ${active.tuan_hoc_ky ?? view.week + 1}</b>
                <span class="muted num">${range}</span>
            </div>
            <button class="btn btn-icon btn-quiet" data-act="next" title="Tuần sau">${icon("chevronR", 16)}</button>
            <button class="btn btn-sm" data-act="today">Tuần này</button>
        </div>
        <div class="week-strip">
            ${weeks.map((week, index) =>
                html`<button
                    class="wk ${index === view.week ? "on" : ""} ${index === currentWeekIndex() ? "now" : ""}"
                    data-week-active="${index === view.week ? "1" : safe("")}"
                    data-act="weekJump"
                    data-index="${index}"
                    title="${week.thong_tin_tuan || ""}"
                >${week.tuan_hoc_ky ?? index + 1}</button>`,
            )}
        </div>
        <div class="spacer"></div>
        <div class="segmented">
            <button data-act="mode" data-mode="grid" data-active="${view.mode === "grid" ? "1" : ""}">${icon("grid", 14)}Lưới</button>
            <button data-act="mode" data-mode="agenda" data-active="${view.mode === "agenda" ? "1" : ""}">${icon("list", 14)}Danh sách</button>
        </div>
        <button class="btn" data-act="export" title="Xuất file .ics để đồng bộ lịch" ${ctx.session.demo ? safe("disabled") : safe("")}>${icon("download", 15)}.ics</button>
        <button class="btn btn-icon" data-act="refresh" title="Tải lại">${icon("refresh", 15)}</button>
    </div>`;
}

function activeWeekRange(week) {
    if (!week) return "";
    const start = parseVn(week.ngay_bat_dau);
    const end = parseVn(week.ngay_ket_thuc) || addDays(start || new Date(), 6);
    if (!start) return "";
    return `${start.getDate()}/${start.getMonth() + 1} – ${end.getDate()}/${end.getMonth() + 1}`;
}

function grid(week, classes, slots, slide) {
    const monday = parseVn(week.ngay_bat_dau) || startOfWeek(new Date());
    const today = dayNumber(new Date());
    const inThisWeek = isCurrentWeek(week);

    const timeColumn = html`<div class="tkb-timecol">
        ${slots.map((slot, index) =>
            html`<div class="tkb-time" style="height:${SLOT_H}px">
                <b>${slot.tiet}</b>
                <span class="num">${hhmm(slot.gio_bat_dau)}</span>
                ${index === 0 || isBreak(slots, index) ? html`<span class="brk"></span>` : ""}
            </div>`,
        )}
    </div>`;

    const columns = DAY_LABELS.slice(1).map((_, i) => {
        const dayNum = i + 2;
        const dayDate = addDays(monday, i);
        const isToday = inThisWeek && dayNumber(new Date()) === dayNum;
        const items = classes.filter(({ item }) => Number(item.thu_kieu_so) === dayNum);

        return html`<div class="tkb-col ${isToday ? "today" : ""}" data-day="${dayNum}">
            ${slots.map(() => html`<div class="slot-line" style="height:${SLOT_H}px"></div>`)}
            ${items.map(({ item, key }) => block(item, key, slots))}
            ${isToday ? nowLine() : ""}
        </div>`;
    });

    return html`<div class="tkb-wrap" data-slide="${slide || ""}">
        <div class="tkb-grid" style="--slot-h:${SLOT_H}px">
            <div class="tkb-corner">${icon("clock", 13)}</div>
            ${DAY_LABELS.slice(1).map((label, i) => {
                const dayDate = addDays(monday, i);
                const isToday = inThisWeek && today === i + 2;
                return html`<div class="tkb-day" data-today="${isToday ? "1" : ""}">
                    ${label}<small class="num">${dayDate.getDate()}/${dayDate.getMonth() + 1}</small>
                </div>`;
            })}
            ${timeColumn}
            ${columns}
        </div>
    </div>`;
}

function block(item, key, slots) {
    const start = Number(item.tiet_bat_dau) || 1;
    const count = Number(item.so_tiet) || 1;
    const first = slots.findIndex((s) => s.tiet === start);
    const last = slots.findIndex((s) => s.tiet === start + count - 1);
    if (first === -1) return html``;
    const spanRows = Math.max(1, (last === -1 ? slots.length - 1 : last) - first + 1);
    const top = first * SLOT_H + 2;
    const height = spanRows * SLOT_H - 4;
    const color = subjectStyle(item.ma_mon);
    const tight = height < 56;

    return html`<div class="tkb-slot ${item.is_day_bu ? "is-bu" : ""}"
        style="${color};top:${top}px;height:${height}px"
        tabindex="0"
        data-act="slot" data-slot="${key}" data-selected="${view.selected === key ? "1" : ""}">
        <b>${item.ten_mon}</b>
        ${tight ? "" : html`<span>${item.ten_giang_vien || ""}</span>`}
        <span class="room">${item.ma_phong || ""}</span>
    </div>`;
}

function nowLine() {
    const body = payload().data;
    const slots = slotsOf(body);
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    for (const slot of slots) {
        const [sh, sm] = hhmm(slot.gio_bat_dau).split(":").map(Number);
        const [eh, em] = hhmm(slot.gio_ket_thuc).split(":").map(Number);
        const s = sh * 60 + sm;
        const e = eh * 60 + em;
        if (minutes >= s && minutes <= e) {
            const ratio = (minutes - s) / Math.max(1, e - s);
            return html`<div class="now-line" style="top:${slot.tiet * SLOT_H - SLOT_H + ratio * SLOT_H}px"></div>`;
        }
    }
    return html``;
}

const isBreak = (slots, index) => {
    if (index === 0) return false;
    const prev = slots[index - 1];
    const gap =
        hhmmToMin(slots[index].gio_bat_dau) - hhmmToMin(prev.gio_ket_thuc);
    return gap >= 20;
};

const hhmmToMin = (value) => {
    const [h, m] = hhmm(value).split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
};

function isCurrentWeek(week) {
    const start = parseVn(week?.ngay_bat_dau);
    const end = parseVn(week?.ngay_ket_thuc);
    if (!start || !end) return false;
    const now = new Date();
    end.setHours(23, 59, 59);
    return now >= start && now <= end;
}

function agenda(week, classes, slide) {
    const monday = parseVn(week.ngay_bat_dau) || startOfWeek(new Date());
    const byDay = new Map();
    for (const entry of classes) {
        const day = Number(entry.item.thu_kieu_so);
        if (!byDay.has(day)) byDay.set(day, []);
        byDay.get(day).push(entry);
    }
    const today = dayNumber(new Date());
    const isNow = isCurrentWeek(week);

    const groups = [...byDay.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([day, items]) => {
            items.sort((a, b) => Number(a.item.tiet_bat_dau) - Number(b.item.tiet_bat_dau));
            const date = addDays(monday, day - 2);
            return html`<div class="card">
                <div class="card-head">
                    ${icon("calendar", 15)}
                    <h3>${DAY_LABELS[day - 1]}</h3>
                    <span class="muted num">${toVn(date)}</span>
                    ${isNow && today === day ? html`<span class="chip chip-tint">Hôm nay</span>` : ""}
                    <span class="right chip">${items.length} tiết</span>
                </div>
                <div class="list">
                    ${items.map(({ item, key }) => agendaRow(item, key))}
                </div>
            </div>`;
        });

    if (!groups.length) {
        return html`<div class="agenda" data-slide="${slide || ""}">
            <div class="card"><div class="empty">${icon("check", 24)}<h4>Tuần này không có tiết học</h4></div></div>
        </div>`;
    }
    return html`<div class="agenda" data-slide="${slide || ""}">${groups}</div>`;
}

function agendaRow(item, key) {
    const slots = slotsOf(payload().data);
    const start = slots.find((s) => s.tiet === Number(item.tiet_bat_dau));
    const end = slots.find((s) => s.tiet === Number(item.tiet_bat_dau) + (Number(item.so_tiet) || 1) - 1);
    const range = start && end ? `${hhmm(start.gio_bat_dau)}–${hhmm(end.gio_ket_thuc)}` : `Tiết ${item.tiet_bat_dau}`;

    return html`<div class="row" data-clickable="1" data-act="slot" data-slot="${key}">
        <span class="sdot" style="${subjectStyle(item.ma_mon)}"></span>
        <div class="grow">
            <div class="t1">${item.ten_mon}</div>
            <div class="t2">${item.ten_giang_vien || ""} · ${item.ma_phong || ""}</div>
        </div>
        <span class="chip num">${range}</span>
        <span class="chip">T${item.tiet_bat_dau}–${Number(item.tiet_bat_dau) + (Number(item.so_tiet) || 1) - 1}</span>
        ${item.is_day_bu ? html`<span class="chip chip-warn">Bù</span>` : ""}
    </div>`;
}

function openDetail(item, ctx) {
    if (!item) return;
    const weekClasses = payload().data?.ds_tuan_tkb?.[view.week]?.ds_thoi_khoa_bieu || [];
    view.selected = classKey(item, weekClasses.indexOf(item));
    const slots = slotsOf(payload().data);
    const start = slots.find((s) => s.tiet === Number(item.tiet_bat_dau));
    const end = slots.find((s) => s.tiet === Number(item.tiet_bat_dau) + (Number(item.so_tiet) || 1) - 1);

    openSheet(
        item.ten_mon,
        `${DAY_LABELS[Number(item.thu_kieu_so) - 1] || ""} · ${item.tiet_bat_dau}–${Number(item.tiet_bat_dau) + (Number(item.so_tiet) || 1) - 1}`,
        html`<div class="kv">
            <dt>Mã môn</dt><dd class="num">${item.ma_mon || "--"}</dd>
            <dt>Nhóm / tổ</dt><dd>${item.ma_nhom || "--"}${item.ma_to_th ? ` · ${item.ma_to_th}` : ""}</dd>
            <dt>Giảng viên</dt><dd>${item.ten_giang_vien || "Chưa phân công"}</dd>
            <dt>Phòng</dt><dd>${item.ma_phong || "Chưa có"}</dd>
            <dt>Ngày học</dt><dd class="num">${formatNgayHoc(item.ngay_hoc)}</dd>
            <dt>Tiết</dt><dd class="num">${item.tiet_bat_dau}–${Number(item.tiet_bat_dau) + (Number(item.so_tiet) || 1) - 1} (${item.so_tiet || "?"} tiết)</dd>
            <dt>Giờ</dt><dd class="num">${start && end ? `${hhmm(start.gio_bat_dau)} – ${hhmm(end.gio_ket_thuc)}` : "--"}</dd>
            <dt>Số tín chỉ</dt><dd class="num">${item.so_tin_chi || "--"}</dd>
            <dt>Lớp</dt><dd>${item.ma_lop || "--"}</dd>
        </div>
        ${item.is_day_bu ? html`<div class="banner" style="margin-top:12px">${icon("info", 15)}Tiết học bù — có thể thay đổi so với lịch thường lệ.</div>` : ""}
        ${item.is_nghi_day ? html`<div class="banner banner-danger" style="margin-top:12px">${icon("alert", 15)}Lớp nghỉ hôm nay.</div>` : ""}`,
    );
}

/** API trả `2026-03-02T00:00:00` cho ngày học cụ thể của từng tuần. */
function formatNgayHoc(value) {
    const date = parseVn(value || "");
    return date ? toVn(date) : "--";
}

async function doExport(ctx) {
    if (ctx.session.demo) {
        toast("Xuất .ics cần đăng nhập cổng đào tạo thật.", "", 3200);
        return;
    }
    toast("Đang xuất thời khoá biểu…", "", 1400);
    try {
        const result = await exportIcs(view.hocKy);
        toastCode("Đã lưu ", result.path);
    } catch (error) {
        toast(error.message, "danger", 4200);
    }
}
