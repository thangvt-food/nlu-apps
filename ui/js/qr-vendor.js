/* ==========================================================================
   qr-vendor.js — nạp hai thư viện QR vendor bằng <script> classic.

   Không import ES module được: jsQR là UMD nhét kết quả vào window, còn
   qrcode-generator chỉ có nhánh AMD/CommonJS nên module hoá sẽ ra undefined.
   CSP "script-src 'self'" cũng bắt buộc tệp nằm trong ui/, không dùng CDN.
   ========================================================================== */

const FILES = {
    jsQR: "js/vendor/jsQR-1.4.0.js",
    qrcode: "js/vendor/qrcode-generator-1.4.4.js",
};

/** Memo hoá theo tên. Lỗi bị xoá khỏi cache để lần bấm sau còn cơ hội nạp lại. */
const pending = new Map();

export function loadVendor(name) {
    if (!pending.has(name)) pending.set(name, inject(name));
    return pending.get(name);
}

function inject(name) {
    const src = FILES[name];
    const job = new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = src;
        el.addEventListener("error", () =>
            reject(new Error(`Không đọc được ${src} — kiểm tra tệp trong ui/js/vendor/`)));
        el.addEventListener("load", () => {
            const lib = window[name];
            if (typeof lib !== "function") {
                reject(new Error(`${src} nạp xong nhưng không có window.${name} (CSP chặn?)`));
                return;
            }
            if (name === "qrcode") {
                // Mặc định cắt byte cao → tiếng Việt thành rác. Phải gán một lần sau khi nạp.
                lib.stringToBytes = lib.stringToBytesFuncs["UTF-8"];
            }
            resolve(lib);
        });
        document.head.appendChild(el);
    });
    job.catch(() => pending.delete(name));
    return job;
}

/** Tình trạng từng lib để in chip, không bắt màn hình chờ cả hai cùng xong. */
export async function vendorStatus() {
    const out = {};
    for (const name of Object.keys(FILES)) {
        out[name] = await loadVendor(name).then(() => true).catch(() => false);
    }
    return out;
}

/**
 * jsQR giữ nguyên options giữa các lần gọi nên phải truyền đủ bộ mỗi lượt.
 * Trả `null` khi không đọc được mã, kèm thông điệp nếu ảnh không hợp lệ.
 */
export function decode(imgData, width, height, inversionAttempts = "attemptBoth") {
    try {
        return window.jsQR(imgData, width, height, { inversionAttempts }) || null;
    } catch (err) {
        throw new Error(`jsQR: ${err.message}`);
    }
}
