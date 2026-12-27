/* ==========================================================================
   sample.js — dữ liệu MẪU tự sinh để xem thử giao diện khi chưa đăng nhập.
   Toàn bộ tên môn/tên giảng viên ở đây là giả định, không lấy từ tài khoản
   thật nào, nên bản release public không kèm dữ liệu cá nhân của ai.
   ========================================================================== */
import { addDays, startOfWeek, toVn } from "./util.js";

const SLOTS = [
    ["07:00", "07:50"], ["07:50", "08:40"], ["08:40", "09:30"], ["09:35", "10:25"],
    ["10:25", "11:15"], ["11:15", "12:05"], ["12:15", "13:05"], ["13:05", "13:55"],
    ["13:55", "14:45"], ["14:50", "15:40"], ["15:40", "16:30"], ["16:30", "17:20"],
    ["17:30", "18:20"], ["18:20", "19:10"], ["19:10", "20:00"],
].map(([start, end], i) => ({ tiet: i + 1, gio_bat_dau: start, gio_ket_thuc: end, so_phut: 50 }));

const SUBJECTS = [
    { ma: "200301", ten: "Hoá sinh thực phẩm", tc: "3", gv: "Nguyễn Văn An", phong: "A203-Khu Điều" },
    { ma: "200418", ten: "Vi sinh vật công nghiệp", tc: "3", gv: "Trần Thị Bình", phong: "B105-Khu Phượng Vỹ" },
    { ma: "200522", ten: "Quản lý chất lượng thực phẩm", tc: "2", gv: "Lê Văn Cường", phong: "C310-Khu Tường Vi" },
    { ma: "200610", ten: "Phân tích cảm quan", tc: "2", gv: "Phạm Thị Dung", phong: "LAB2-Khu Thí nghiệm" },
    { ma: "200703", ten: "Thiết bị chế biến nông sản", tc: "3", gv: "Hoàng Minh Đức", phong: "D101-Khu Điều" },
    { ma: "200245", ten: "Tiếng Anh chuyên ngành CNTP", tc: "4", gv: "Vũ Thu Hà", phong: "E204-Khu Ngoại ngữ" },
    { ma: "200111", ten: "Phương pháp nghiên cứu KH", tc: "2", gv: "Đặng Quốc Khải", phong: "A405-Khu Điều" },
    { ma: "200999", ten: "Giáo dục thể chất 3", tc: "1", gv: "Bùi Văn Long", phong: "Sân TD" },
];

/** Lịch phân bổ theo thứ (2..7) — mỗi môn chiếm 3 tiết liên tiếp. */
const PLAN = [
    { day: 2, tiet: 1, idx: 0, nhom: "01" },
    { day: 2, tiet: 10, idx: 2, nhom: "02" },
    { day: 3, tiet: 4, idx: 1, nhom: "01" },
    { day: 3, tiet: 13, idx: 5, nhom: "04" },
    { day: 4, tiet: 1, idx: 3, nhom: "01" },
    { day: 4, tiet: 7, idx: 4, nhom: "02" },
    { day: 5, tiet: 4, idx: 6, nhom: "01" },
    { day: 5, tiet: 10, idx: 0, nhom: "02" },
    { day: 6, tiet: 1, idx: 7, nhom: "12" },
    { day: 6, tiet: 7, idx: 2, nhom: "01" },
    { day: 7, tiet: 4, idx: 5, nhom: "02" },
];

function weekPayload(monday, index) {
    const sunday = addDays(monday, 6);
    const classes = PLAN.map((plan, i) => {
        const subject = SUBJECTS[plan.idx];
        const dayDate = addDays(monday, plan.day - 2);
        // Một tuần chèn lớp bù và một tiết nghỉ để thấy cả hai trạng thái trên lưới.
        const isBu = index === 1 && i === 3;
        const isNghi = index === 2 && i === 8;
        return {
            thu_kieu_so: plan.day,
            tiet_bat_dau: plan.tiet,
            so_tiet: subject.tc === "1" ? 2 : 3,
            ma_mon: subject.ma,
            ten_mon: subject.ten,
            so_tin_chi: subject.tc,
            ma_nhom: plan.nhom,
            ma_to_th: "",
            ma_giang_vien: `GV${100 + plan.idx}`,
            ten_giang_vien: subject.gv,
            ma_lop: "DH23DEMO",
            ma_phong: subject.phong,
            ngay_hoc: `${dayDate.getFullYear()}-${String(dayDate.getMonth() + 1).padStart(2, "0")}-${String(dayDate.getDate()).padStart(2, "0")}T00:00:00`,
            id_tkb: `demo-${index}-${i}`,
            is_day_bu: isBu,
            is_nghi_day: isNghi,
        };
    });

    return {
        tuan_hoc_ky: index + 1,
        tuan_tuyet_doi: 1340 + index,
        thong_tin_tuan: `Tuần ${index + 1} [từ ngày ${toVn(monday)} đến ngày ${toVn(sunday)}]`,
        ngay_bat_dau: toVn(monday),
        ngay_ket_thuc: toVn(sunday),
        ds_thoi_khoa_bieu: classes,
    };
}

export function sampleTkb(hocKy = 20262) {
    const firstMonday = addDays(startOfWeek(new Date()), -3 * 7);
    const weeks = Array.from({ length: 12 }, (_, i) => weekPayload(addDays(firstMonday, i * 7), i));
    return {
        data: { ds_tiet_trong_ngay: SLOTS, ds_tuan_tkb: weeks },
        hoc_ky_da_chon: hocKy,
        ds_hoc_ky: [
            { hoc_ky: 20261, ten_hoc_ky: "Học kỳ 1 - Năm học 2025 - 2026" },
            { hoc_ky: hocKy, ten_hoc_ky: "Học kỳ 2 - Năm học 2025 - 2026" },
        ],
        source: "sample",
    };
}

export function sampleGrades() {
    const terms = [
        { hk: "20252", ten: "Học kỳ 2 - Năm học 2025 - 2026", tk: "3.45", tl: "3.41" },
        { hk: "20251", ten: "Học kỳ 1 - Năm học 2025 - 2026", tk: "3.28", tl: "3.38" },
        { hk: "20243", ten: "Học kỳ 3 - Năm học 2024 - 2025", tk: "3.52", tl: "3.42" },
        { hk: "20242", ten: "Học kỳ 2 - Năm học 2024 - 2025", tk: "3.11", tl: "3.38" },
    ];
    const chu = (n) => (n >= 9 ? "A" : n >= 8 ? "B+" : n >= 7 ? "B" : n >= 6 ? "C+" : n >= 5 ? "C" : "F");
    return {
        ds_diem_hocky: terms.map((term, t) => ({
            loai_nganh: 1,
            hoc_ky: term.hk,
            ten_hoc_ky: term.ten,
            dtb_hk_he10: (term.tk * 2.5).toFixed(2),
            dtb_hk_he4: term.tk,
            dtb_tich_luy_he_10: (term.tl * 2.5).toFixed(2),
            dtb_tich_luy_he_4: term.tl,
            so_tin_chi_dat_hk: "19",
            so_tin_chi_dat_tich_luy: String(62 - t * 17),
            xep_loai_tkb_hk: term.tk >= 3.4 ? "Giỏi" : "Khá",
            ds_diem_mon_hoc: SUBJECTS.slice((t * 2) % 4, ((t * 2) % 4) + 5).map((s, i) => {
                const gk = 6 + ((i + t) % 4);
                const thi = Math.min(10, gk + 1.5);
                const tk = Number(((gk * 0.3 + thi * 0.7)).toFixed(1));
                return {
                    ma_mon: s.ma,
                    ten_mon: s.ten,
                    nhom_to: `0${(i % 6) + 1}`,
                    so_tin_chi: s.tc,
                    mon_hoc_nganh: i % 3 !== 2,
                    diem_giua_ky: gk.toFixed(1),
                    diem_thi: thi.toFixed(1),
                    diem_tk: tk.toFixed(1),
                    diem_tk_chu: chu(tk),
                    ket_qua: 1,
                    ds_diem_thanh_phan: [
                        { ky_hieu: "K1", ten_thanh_phan: "Giữa kỳ", trong_so: "30", diem_thanh_phan: gk.toFixed(1) },
                        { ky_hieu: "T1", ten_thanh_phan: "Cuối kỳ", trong_so: "70", diem_thanh_phan: thi.toFixed(1) },
                    ],
                };
            }),
        })),
        source: "sample",
    };
}

export function sampleExams(hocKy = 20262, isMidterm = false) {
    const today = new Date();
    const rows = isMidterm
        ? [
              { offset: 2, slot: 4, idx: 1, hinh: "Trắc nghiệm", nhom: "01" },
              { offset: 4, slot: 10, idx: 3, hinh: "Thực hành", nhom: "02" },
              { offset: 6, slot: 1, idx: 5, hinh: "Vấn đáp", nhom: "03" },
          ]
        : [
              { offset: 5, slot: 1, idx: 0, hinh: "Tự luận", nhom: "01" },
              { offset: 9, slot: 7, idx: 1, hinh: "Trắc nghiệm", nhom: "01" },
              { offset: 14, slot: 4, idx: 2, hinh: "Báo cáo", nhom: "02" },
              { offset: 21, slot: 10, idx: 4, hinh: "Tự luận", nhom: "01" },
              { offset: 26, slot: 1, idx: 5, hinh: "Vấn đáp", nhom: "04" },
              { offset: 33, slot: 13, idx: 3, hinh: "Thực hành", nhom: "01" },
          ];
    return {
        data: {
            ds_lich_thi: rows.map((row, i) => {
                const day = addDays(today, row.offset);
                const subject = SUBJECTS[row.idx];
                return {
                    ma_mon: subject.ma,
                    ten_mon: subject.ten,
                    ngay_thi: toVn(day),
                    gio_bat_dau: SLOTS[row.slot - 1].gio_bat_dau,
                    so_tiet: 3,
                    ma_phong: subject.phong.split("-")[0],
                    dia_diem_thi: subject.phong,
                    nhom_thi: row.nhom,
                    hinh_thuc_thi: row.hinh,
                    si_so: 38 + i * 2,
                };
            }),
        },
        hoc_ky_da_chon: hocKy,
        is_giua_ky: isMidterm,
        ds_hoc_ky: [{ hoc_ky: hocKy, ten_hoc_ky: "Học kỳ 2 - Năm học 2025 - 2026" }],
        source: "sample",
    };
}

export function sampleRegistration() {
    return {
        student: {
            ma_sv: "23000000",
            ten_day_du: "Sinh Viên Demo",
            lop: "DH23DEMO",
            ten_lop: "Lớp minh hoạ cho bản demo",
            khoa: "Công nghệ Sinh học - Thực phẩm",
            email: "demo@local",
        },
        sections: {
            hoc_ky_dang_ky: "20262",
            trong_thoi_gian_dang_ky: true,
            dien_giai_enable_chung: "Cửa sổ đăng ký mô phỏng luôn mở.",
            ghi_chu_dkmh: "",
            ds_nhom_to: SUBJECTS.slice(0, 6).map((s, i) => ({
                id_to_hoc: `demo-${s.ma}-${i}`,
                ma_mon: s.ma,
                ten_mon: s.ten,
                nhom_to: `0${(i % 5) + 1}`,
                to: `0${(i % 3) + 1}`,
                lop: "DH23DEMO",
                so_tc: s.tc,
                sl_dk: 40 + i * 3,
                sl_cp: 50,
                is_dk: i < 3,
                tkb: `Thứ ${i + 2} tiết ${i + 1}-${i + 3}`,
                ds_khoa: ["Công nghệ Thực phẩm"],
            })),
        },
        registered: {
            ds_kqdkmh: SUBJECTS.slice(0, 4).map((s, i) => ({
                to_hoc: {
                    id_to_hoc: `demo-${s.ma}-${i}`,
                    ma_mon: s.ma,
                    ten_mon: s.ten,
                    so_tc: s.tc,
                    nhom_to: `0${(i % 5) + 1}`,
                    lop: "DH23DEMO",
                },
                ngay_dang_ky: toVn(addDays(new Date(), -(20 + i))),
                hoc_phi_tam_tinh: Number(s.tc) * 420000,
            })),
        },
        source: "sample",
    };
}

export const sampleStatus = {
    logged_in: false,
    username: "23000000",
    name: "Sinh Viên Demo",
    auto_relogin: false,
    base_url: "dữ liệu mẫu",
    cache_dir: "",
    demo: true,
};
