/* ==========================================================================
   cast.js — dàn nhân vật phòng thí nghiệm cho hub Trò chơi.
   Tên → avatar theo hash ổn định: cùng một bạn luôn ra cùng một hình, không
   cần lưu ánh xạ vào đĩa. Ảnh ở ui/assets/, nhúng thẳng vào binary.
   ========================================================================== */
import { html, normalizeVi } from "./util.js";

export const CAST_SIZE = 9;

/** Số 1..9 — băm như subjectStyle, không dùng Math.random. */
export function castOf(name) {
    const key = normalizeVi(name) || String(name ?? "");
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    return (hash % CAST_SIZE) + 1;
}

export const castSrc = (name) => `assets/cast-${castOf(name)}.webp`;

/** Avatar vuông bo góc. `cls` thêm vào để chỗ dùng tự chỉnh cỡ. */
export const avatar = (name, cls = "") =>
    html`<img class="cast-av ${cls}" src="${castSrc(name)}" alt="" width="30" height="30" />`;
