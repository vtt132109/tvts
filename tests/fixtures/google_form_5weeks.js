/**
 * ==========================================================================
 * FIXTURE GIẢ LẬP: PHẢN HỒI GOOGLE FORM MẪU MỚI (5 CỘT TUẦN) — CHỈ DÙNG TEST
 * ==========================================================================
 * KHÔNG được nạp vào trang web. KHÔNG chứa dữ liệu CTV thật: tên đều là
 * "Mẫu Giả Lập …", MSSV nằm trong dải synthetic 990000{31,32,33,99}, không có
 * email / SĐT / số tài khoản.
 *
 * Fixture là CHUỖI CSV (không phải file .csv) vì .gitignore chặn mọi *.csv để
 * không bao giờ commit lẫn file khảo sát thật. Nội dung mô phỏng ĐÚNG mẫu mới
 * của Google Form cho tháng 12/2026 (5 tuần, 30/11 → 01/01/2027):
 *
 *  - 5 cột tiêu đề "Đăng ký ca: Tuần N (dd/mm - dd/mm)" (chữ "Đ" có nét gạch,
 *    NFD không tách được — xem normalizeCsvText trong js/csv_import.js)
 *  - ô dạng "Thứ Tư (02/12) - Ca Chiều": tên thứ ĐỨNG TRƯỚC ngày, có chữ "Ca"
 *  - ngày biên 30/11 (tuần 1, thuộc tháng 11) và 31/12 (tuần 5)
 *  - ngày nghỉ lễ 01/01 (phải bị bỏ qua, đếm riêng)
 *  - một ô TRỐNG (tuần 3 của dòng đầu)
 *  - một ô thiếu chữ "Ca": "Thứ Sáu (25/12) - Chiều"
 *  - gạch ngang dài "—" và thừa khoảng trắng
 *  - MSSV trùng (2 phản hồi, bản mới nhất phải thắng)
 *  - MSSV có khoảng trắng + NBSP ở cuối, và MSSV có zero-width space (U+200B)
 *    mà String.trim() KHÔNG gỡ được
 *  - một MSSV chưa có trong danh sách CTV (99000099)
 *  - một lựa chọn ngoài các tuần của tháng (23/11) và một token rác ("Chưa chọn")
 * ==========================================================================
 */

const GOOGLE_FORM_5WEEKS_ROWS = [
  [
    'Dấu thời gian', 'Họ và tên', 'Mã số sinh viên',
    'Đăng ký ca: Tuần 1 (30/11 - 04/12)',
    'Đăng ký ca: Tuần 2 (07/12 - 11/12)',
    'Đăng ký ca: Tuần 3 (14/12 - 18/12)',
    'Đăng ký ca: Tuần 4 (21/12 - 25/12)',
    'Đăng ký ca: Tuần 5 (28/12 - 01/01)'
  ],
  [
    '2026/11/20 9:00:00 SA GMT+7', 'Mẫu Giả Lập 31', '99000031',
    'Thứ Hai (30/11) - Ca Sáng;Thứ Tư (02/12) - Ca Chiều',
    'Thứ Ba (08/12) - Ca Sáng',
    '',
    'Thứ Sáu (25/12) - Chiều',
    'Thứ Năm (31/12) - Ca Sáng;Thứ Sáu (01/01) - Ca Chiều'
  ],
  [
    '2026/11/18 8:00:00 SA GMT+7', 'Mẫu Giả Lập 31', '99000031',
    'Thứ Sáu (04/12) - Ca Sáng', '', '', '', ''
  ],
  [
    '2026/11/21 10:30:00 SA GMT+7', 'Mẫu Giả Lập 32', '99000032  ',
    '', '', 'Thứ Năm (17/12) — Ca Chiều', '', 'Thứ Hai (28/12) -  Ca  Sáng'
  ],
  [
    '2026/11/21 11:00:00 SA GMT+7', 'Mẫu Giả Lập Lạ', '99000099',
    'Thứ Hai (30/11) - Ca Sáng', '', '', '', ''
  ],
  [
    '2026/11/22 7:15:00 SA GMT+7', 'Mẫu Giả Lập 33', '99000033​',
    'Thứ Hai (23/11) - Ca Sáng;Chưa chọn', '', '', '', ''
  ]
];

/** Dựng chuỗi CSV đúng như Google Sheets xuất ra: BOM, bọc nháy, CRLF. */
function buildGoogleForm5WeeksCsv(rows = GOOGLE_FORM_5WEEKS_ROWS) {
  const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
  return '﻿' + rows.map(r => r.map(quote).join(',')).join('\r\n') + '\r\n';
}

const GOOGLE_FORM_5WEEKS_CSV = buildGoogleForm5WeeksCsv();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GOOGLE_FORM_5WEEKS_ROWS,
    GOOGLE_FORM_5WEEKS_CSV,
    buildGoogleForm5WeeksCsv
  };
}
