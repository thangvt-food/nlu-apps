/* ==========================================================================
   sfx.js — âm thanh cho Trò chơi, tổng hợp 100% bằng Web Audio nên repo không
   phải chứa file .wav/.mp3 và không thêm dependency giải mã nào.
   WebKitGTK chỉ cho phát sau thao tác thật đầu tiên: engine() tạo AudioContext
   chậm, và nếu dựng không được (không có API, bị chặn) thì im lặng vĩnh viễn —
   tuyệt đối không throw vì âm thanh chỉ là phần phụ của UI.
   ========================================================================== */

let ac = null;
let out = null;
let send = null; // ngõ vào reverb — null nếu máy không dựng được convolver
let noiseBuffer = null;
let broken = false;
let enabled = true;
let tickPhase = -1;
let tickAt = 0;

/** Cung ngũ cung sáng, dùng cho chuỗi nốt lộ dần. */
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
const FANFARE = [523.25, 659.25, 783.99, 1046.5];

/** Impulse response tự sinh: ồn suy mũ, nghe như phòng nhỏ chứ không như tiếng vọng số. */
function impulse(c, seconds, decay) {
    const n = Math.ceil(c.sampleRate * seconds);
    const buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
        const data = buf.getChannelData(ch);
        for (let i = 0; i < n; i += 1) {
            const t = i / n;
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
        }
    }
    return buf;
}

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
        // Nén nhẹ ở đầu ra: tiếng trúng có cả trầm + chuông + đám đông, để tự do là rè.
        const limiter = ac.createDynamicsCompressor();
        limiter.threshold.value = -13;
        limiter.knee.value = 9;
        limiter.ratio.value = 4;
        limiter.attack.value = 0.004;
        limiter.release.value = 0.2;
        out = ac.createGain();
        out.gain.value = 0.75;
        out.connect(limiter);
        limiter.connect(ac.destination);
    } catch {
        broken = true;
        ac = null;
        return null;
    }
    try {
        const verb = ac.createConvolver();
        verb.buffer = impulse(ac, 1.25, 3.6);
        send = ac.createGain();
        const wet = ac.createGain();
        wet.gain.value = 0.34;
        send.connect(verb);
        verb.connect(wet);
        wet.connect(out);
    } catch {
        send = null; // mất buồng vọng thì chơi khô, không có lý do gì tắt tiếng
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

function route(c, node, wet) {
    node.connect(out);
    if (!send || !wet) return;
    const g = c.createGain();
    g.gain.value = wet;
    node.connect(g);
    g.connect(send);
}

/** Một nốt: attack rất nhanh rồi xả mũ, nghe "đồ chơi" thay vì tiếng còi. */
function tone(c, { freq, to = 0, type = "sine", at = 0, dur = 0.16, peak = 0.18, wet = 0 }) {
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
    route(c, gain, wet);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
}

function noiseData(c) {
    if (!noiseBuffer) {
        noiseBuffer = c.createBuffer(1, Math.ceil(c.sampleRate * 0.5), c.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
}

/** Tiếng lọc qua băng thông — dùng cho tích tắc, xu chạm, xúc xắc lạo xạo. */
function noise(c, { at = 0, dur = 0.08, peak = 0.14, band = "bandpass", freq = 2400, to = 0, q = 7, wet = 0 }) {
    const t0 = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = noiseData(c);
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
    route(c, gain, wet);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
}

/** Cú trầm có "head" — trống bật hơn là tiếng ù. */
function thump(c, { at = 0, freq = 130, to = 46, dur = 0.26, peak = 0.2, wet = 0.15 }) {
    tone(c, { freq, to, at, dur, peak, type: "sine", wet });
    noise(c, { at, dur: 0.02, peak: peak * 0.35, band: "lowpass", freq: 900, q: 0.9 });
}

/** Chuông kim loại: hoạ âm bội không hài hoà, kiểu đồng xu chạm mặt bàn. */
function metal(c, { at = 0, base = 900, dur = 0.5, peak = 0.12, wet = 0.4 }) {
    [1, 2.76, 5.4].forEach((mul, i) =>
        tone(c, {
            freq: base * mul,
            at: at + i * 0.006,
            dur: Math.max(0.08, dur - i * 0.12),
            peak: peak / (i + 1.5),
            type: "sine",
            wet,
        })
    );
}

/** Đám đông "ồ" — ồn qua dải giọng nói, rung 8 Hz cho có người thay vì xả khí. */
function cheer(c, { at = 0, dur = 1.15, peak = 0.07 }) {
    const t0 = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = noiseData(c);
    src.loop = true;
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 1.1;
    band.frequency.setValueAtTime(620, t0);
    band.frequency.exponentialRampToValueAtTime(1150, t0 + dur * 0.45);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(peak, t0 + 0.13);
    env.gain.exponentialRampToValueAtTime(peak * 0.5, t0 + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfo.frequency.value = 8 + Math.random() * 4;
    lfoGain.gain.value = peak * 0.32;
    lfo.connect(lfoGain);
    lfoGain.connect(env.gain);
    lfo.start(t0);
    lfo.stop(t0 + dur);
    src.connect(band);
    band.connect(env);
    route(c, env, 0.55);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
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

    tap: play((c) => tone(c, { freq: 880, to: 1250, dur: 0.07, peak: 0.08, type: "triangle", wet: 0.08 })),
    add: play((c) => {
        tone(c, { freq: 740, to: 1180, dur: 0.11, peak: 0.1, type: "sine", wet: 0.15 });
        tone(c, { freq: 1480, to: 2360, at: 0.02, dur: 0.09, peak: 0.04, type: "sine", wet: 0.2 });
    }),
    remove: play((c) => {
        tone(c, { freq: 720, to: 320, dur: 0.14, peak: 0.09, type: "sine" });
        noise(c, { dur: 0.05, peak: 0.05, band: "lowpass", freq: 1400, to: 400, q: 1.2 });
    }),
    warn: play((c) => {
        tone(c, { freq: 300, dur: 0.1, peak: 0.11, type: "square" });
        tone(c, { freq: 226, at: 0.12, dur: 0.16, peak: 0.1, type: "square", wet: 0.1 });
    }),

    wheelBegin: play((c) => {
        tickPhase = -1;
        tickAt = 0;
        noise(c, { dur: 0.6, peak: 0.07, band: "lowpass", freq: 520, to: 5200, q: 1, wet: 0.2 });
        tone(c, { freq: 170, to: 540, dur: 0.32, peak: 0.07, type: "triangle", wet: 0.15 });
    }),

    /**
     * Một khung quay: chỉ kêu khi bánh xe đi qua một vách ngăn, kẹp 55 ms nên
     * tốc độ cao không biến thành tiếng rè. Càng quay chậm tiếng càng trầm và tắt dần.
     */
    tick(angle, seg) {
        if (!enabled) return;
        const phase = Math.floor(angle / Math.max(0.001, seg));
        if (phase === tickPhase) return;
        tickPhase = phase;
        const now = performance.now();
        const gap = now - tickAt;
        if (tickAt && gap < 55) return;
        tickAt = now;
        const snap = Math.min(1, 240 / Math.max(55, gap));
        play((c) => {
            noise(c, {
                dur: 0.045,
                peak: 0.08 + 0.05 * snap,
                freq: 2000 + 1500 * snap + Math.random() * 260,
                q: 9,
                wet: 0.07,
            });
            tone(c, { freq: 1320 + 520 * snap, to: 880, dur: 0.05, peak: 0.045, type: "triangle" });
        })();
    },

    /** Bánh xe vào đoạn cuối: hai nhịp tim báo sắp có kết quả. */
    near: play((c) => {
        thump(c, { freq: 92, to: 38, dur: 0.24, peak: 0.16 });
        thump(c, { at: 0.21, freq: 112, to: 42, dur: 0.2, peak: 0.11 });
    }),

    win: play((c) => {
        thump(c, { freq: 140, to: 50, dur: 0.34, peak: 0.24, wet: 0.2 });
        FANFARE.forEach((freq, i) => {
            tone(c, { freq, at: i * 0.075, dur: 0.55, peak: 0.14, type: "triangle", wet: 0.4 });
            tone(c, { freq: freq * 2.01, at: i * 0.075 + 0.012, dur: 0.32, peak: 0.045, type: "sine", wet: 0.4 });
        });
        tone(c, { freq: 1568, to: 2637, at: 0.3, dur: 0.6, peak: 0.055, type: "sine", wet: 0.55 });
        cheer(c, { at: 0.05, dur: 1.2 });
        noise(c, { at: 0.34, dur: 0.5, peak: 0.05, band: "highpass", freq: 4200, q: 0.7, wet: 0.45 });
    }),

    coin: (face) =>
        play((c) => {
            // đồng xu lật giữa không trung rồi đáp xuống
            tone(c, { freq: 880, to: 1760, dur: 0.2, peak: 0.08, type: "triangle", wet: 0.25 });
            for (let i = 0; i < 3; i += 1) {
                metal(c, { at: 0.1 + i * 0.12, base: 1500 + i * 320, dur: 0.22, peak: 0.05, wet: 0.35 });
            }
            const at = 0.62;
            noise(c, { at, dur: 0.06, peak: 0.1, freq: 3000, q: 9 });
            metal(c, { at, base: face === "Ngửa" ? 784 : 1046.5, dur: 0.62, peak: 0.14, wet: 0.5 });
        })(),

    dice: (rolls = []) =>
        play((c) => {
            for (let i = 0; i < 7; i += 1) {
                const at = i * 0.062 + Math.random() * 0.028;
                noise(c, {
                    at,
                    dur: 0.05,
                    peak: 0.05 + Math.random() * 0.05,
                    freq: 900 + Math.random() * 2200,
                    q: 4 + Math.random() * 4,
                    wet: 0.1,
                });
                thump(c, { at, freq: 150 + Math.random() * 90, to: 70, dur: 0.09, peak: 0.07, wet: 0.05 });
            }
            const total = rolls.reduce((sum, face) => sum + face, 0) || 1;
            thump(c, { at: 0.5, freq: 126, to: 50, dur: 0.24, peak: 0.16 });
            tone(c, { freq: 300 + Math.min(1200, total * 95), at: 0.52, dur: 0.32, peak: 0.1, type: "triangle", wet: 0.35 });
        })(),

    shuffle: play((c) => {
        noise(c, { dur: 0.5, peak: 0.07, band: "lowpass", freq: 500, to: 5600, q: 1, wet: 0.25 });
        noise(c, { at: 0.02, dur: 0.42, peak: 0.035, band: "highpass", freq: 2600, to: 520, q: 0.8 });
        [0, 0.07, 0.14].forEach((at, i) =>
            tone(c, { freq: 420 + i * 170, at, dur: 0.09, peak: 0.06, type: "square", wet: 0.12 })
        );
    }),

    /** Nốt cao dần cho mỗi thẻ/dòng lộ dần — tối đa 8 nốt để đừng thành nhạc. */
    deal: (index = 0) =>
        play((c) => {
            const freq = SCALE[Math.min(SCALE.length - 1, Math.max(0, index))];
            noise(c, { dur: 0.04, peak: 0.05, freq: 2600 + index * 120, q: 7 });
            tone(c, { freq, dur: 0.2, peak: 0.1, type: "triangle", wet: 0.3 });
            tone(c, { freq: freq * 1.5, at: 0.012, dur: 0.12, peak: 0.03, type: "sine", wet: 0.3 });
        })(),

    /** Chuỗi nốt hẹn giờ sẵn — view chỉ việc gọi một lần khi vẽ kết quả. */
    stagger(count, step = 90, cap = 8) {
        if (!enabled) return;
        const n = Math.min(cap, Math.max(1, count));
        for (let i = 0; i < n; i += 1) setTimeout(() => sfx.deal(i), i * step);
    },
};
