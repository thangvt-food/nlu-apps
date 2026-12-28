/* ==========================================================================
   sfx.js — âm thanh cho Trò chơi, tổng hợp 100% bằng Web Audio nên repo không
   phải chứa file .wav hay crate audio nào.
   WebKitGTK chỉ cho phát sau thao tác thật đầu tiên: engine() tạo AudioContext
   chậm, và nếu dựng không được (không có API, bị chặn) thì im lặng vĩnh viễn —
   tuyệt đối không throw vì âm thanh chỉ là phần phụ của UI.
   ========================================================================== */

let ac = null;
let out = null;
let noiseBuffer = null;
let broken = false;
let enabled = true;
let tickPhase = -1;
let tickAt = 0;

/** Cung ngũ cung sáng, dùng cho chuỗi nốt lộ dần. */
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
const FANFARE = [523.25, 659.25, 783.99, 1046.5];

function engine() {
    if (broken) return null;
    if (ac) return ac;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) {
        broken = true;
        return null;
    }
    try {
        ac = new Ctor();
        out = ac.createGain();
        out.gain.value = 0.85;
        out.connect(ac.destination);
    } catch {
        broken = true;
        ac = null;
        return null;
    }
    return ac;
}

function channel() {
    if (!enabled) return null;
    const c = engine();
    if (!c) return null;
    // Bị tạm dừng khi mất focus là bình thường — gọi lại mỗi lần phát cho chắc.
    if (c.state === "suspended") c.resume().catch(() => {});
    return c;
}

/** Một nốt: attack rất nhanh rồi xả mũ, nghe "đồ chơi" thay vì tiếng còi. */
function tone(c, { freq, to = 0, type = "sine", at = 0, dur = 0.16, peak = 0.18 }) {
    const t0 = c.currentTime + at;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freq), t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.02, dur * 0.3));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(out);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
}

/** Tiếng lọc qua băng thông — dùng cho tích tắc, xu chạm, xúc xắc lạo xạo. */
function noise(c, { at = 0, dur = 0.08, peak = 0.14, band = "bandpass", freq = 2400, to = 0, q = 7 }) {
    if (!noiseBuffer) {
        noiseBuffer = c.createBuffer(1, Math.ceil(c.sampleRate * 0.5), c.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    const t0 = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true; // buffer ngắn hơn một số hiệu ứng dài → cho lặp thay vì cắt
    const filter = c.createBiquadFilter();
    filter.type = band;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freq), t0);
    if (to) filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + dur);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.012, dur * 0.35));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
}

/** Mọi tiếng đều đi qua đây: hỏng tai nghe/permissions thì làm thinh. */
const play = (fn) => () => {
    const c = channel();
    if (!c) return;
    try {
        fn(c);
    } catch {
        /* bỏ qua — không có giọng thì UI vẫn chạy */
    }
};

export const sfx = {
    setEnabled(value) {
        enabled = Boolean(value);
        tickPhase = -1;
    },
    isEnabled: () => enabled,

    /** Gọi trong handler bấm đầu tiên của phiên để mở khoá quyền phát. */
    prime: play(() => {}),

    tap: play((c) => tone(c, { freq: 880, to: 1250, dur: 0.07, peak: 0.08, type: "triangle" })),
    add: play((c) => {
        tone(c, { freq: 740, to: 1180, dur: 0.11, peak: 0.1, type: "sine" });
        tone(c, { freq: 1480, to: 2360, at: 0.02, dur: 0.09, peak: 0.04, type: "sine" });
    }),
    remove: play((c) => tone(c, { freq: 720, to: 320, dur: 0.14, peak: 0.09, type: "sine" })),
    warn: play((c) => {
        tone(c, { freq: 300, dur: 0.1, peak: 0.11, type: "square" });
        tone(c, { freq: 226, at: 0.12, dur: 0.16, peak: 0.1, type: "square" });
    }),

    wheelBegin: play((c) => {
        tickPhase = -1;
        noise(c, { dur: 0.55, peak: 0.07, band: "lowpass", freq: 600, to: 4800, q: 1 });
        tone(c, { freq: 180, to: 520, dur: 0.3, peak: 0.07, type: "triangle" });
    }),

    /**
     * Một khung quay: chỉ kêu khi bánh xe đi qua một vách ngăn, kẹp 55 ms nên
     * tốc độ cao không biến thành tiếng rè.
     */
    tick(angle, seg) {
        if (!enabled) return;
        const phase = Math.floor(angle / Math.max(0.001, seg));
        if (phase === tickPhase) return;
        tickPhase = phase;
        const now = performance.now();
        if (now - tickAt < 55) return;
        tickAt = now;
        play((c) => {
            noise(c, { dur: 0.05, peak: 0.12, freq: 2600, q: 8 });
            tone(c, { freq: 1500, to: 1050, dur: 0.05, peak: 0.05, type: "triangle" });
        })();
    },

    win: play((c) => {
        FANFARE.forEach((freq, i) => tone(c, { freq, at: i * 0.085, dur: 0.5, peak: 0.15, type: "triangle" }));
        tone(c, { freq: 1568, to: 2093, at: 0.32, dur: 0.55, peak: 0.07, type: "sine" });
        noise(c, { at: 0.3, dur: 0.5, peak: 0.05, band: "highpass", freq: 4200, q: 0.7 });
    }),

    coin: (face) =>
        play((c) => {
            tone(c, { freq: 880, to: 1760, dur: 0.2, peak: 0.09, type: "triangle" });
            tone(c, { freq: 1320, to: 2640, at: 0.03, dur: 0.18, peak: 0.05, type: "sine" });
            const at = 0.62;
            noise(c, { at, dur: 0.07, peak: 0.12, freq: 3000, q: 9 });
            tone(c, { freq: face === "Ngửa" ? 784 : 1046.5, at, dur: 0.26, peak: 0.11, type: "triangle" });
        })(),

    dice: (rolls = []) =>
        play((c) => {
            for (let i = 0; i < 3; i += 1) {
                noise(c, { at: i * 0.085, dur: 0.06, peak: 0.1, freq: 1400 + i * 800, q: 5 });
                tone(c, { freq: 210 + i * 45, at: i * 0.085, dur: 0.05, peak: 0.05, type: "square" });
            }
            const total = rolls.reduce((sum, face) => sum + face, 0) || 1;
            tone(c, { freq: 300 + Math.min(1200, total * 95), at: 0.28, dur: 0.3, peak: 0.11, type: "triangle" });
        })(),

    shuffle: play((c) => {
        noise(c, { dur: 0.42, peak: 0.06, band: "lowpass", freq: 700, to: 5200, q: 1 });
        [0, 0.07, 0.14].forEach((at, i) => tone(c, { freq: 420 + i * 170, at, dur: 0.09, peak: 0.07, type: "square" }));
    }),

    /** Nốt cao dần cho mỗi thẻ/dòng lộ ra — tối đa 8 nốt để đừng thành nhạc. */
    deal: (index = 0) =>
        play((c) => {
            const freq = SCALE[Math.min(SCALE.length - 1, Math.max(0, index))];
            tone(c, { freq, dur: 0.18, peak: 0.11, type: "triangle" });
            noise(c, { dur: 0.05, peak: 0.05, freq: 2600, q: 7 });
        })(),

    /** Chuỗi nốt hẹn giờ sẵn — view chỉ việc gọi một lần khi vẽ kết quả. */
    stagger(count, step = 90, cap = 8) {
        if (!enabled) return;
        const n = Math.min(cap, Math.max(1, count));
        for (let i = 0; i < n; i += 1) setTimeout(() => sfx.deal(i), i * step);
    },
};
