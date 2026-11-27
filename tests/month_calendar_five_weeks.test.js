/**
 * ============================================================================
 * AUTOMATED TEST SUITE: LỊCH 4|5 TUẦN & CHUYỂN KỲ (js/month_calendar.js)
 * ============================================================================
 * Khoá chặt phần NỀN của việc chuyển hệ thống từ "tháng luôn 4 tuần" sang
 * "tuần thuộc tháng chứa ngày THỨ NĂM của nó" (4 hoặc 5 tuần):
 *
 *  1. Cổng thời kỳ: mọi tháng TRƯỚC 12/2026 giữ NGUYÊN quy tắc cũ (thứ 2 đầu
 *     tiên trong tháng, đúng 4 tuần) — lịch đã chốt của 10/2026 và 11/2026
 *     không được dịch một ngày nào.
 *  2. Quy tắc mới: 12/2026 có 5 tuần (30/11 → 01/01/2027), 01/2027 có 4 tuần,
 *     04/2027 có 5 tuần; nhãn và fullDate phải đúng NĂM khi vắt qua giao niên.
 *  3. getWeekCount là CỬA DUY NHẤT để biết N; không suy ra từ hôm nay.
 *  4. Ngày nghỉ lễ 01/01 (Tết Dương lịch) là ngày đóng cửa.
 *  5. Hình dạng dữ liệu { 1..N } và các hàm tra cứu ngày -> tuần.
 *  6. Lịch ĐÃ LƯU là nguồn sự thật cho chính nó (không đọc vượt weeks.length).
 *  7. Chuyển kỳ một lần: hàm THUẦN, giữ ca gán tay theo NGÀY THẬT, idempotent.
 *
 * Toàn bộ dữ liệu trong bộ test này là dữ liệu GIẢ (MSSV/tên không thật).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const SRC_PATH = path.resolve(__dirname, '../js/month_calendar.js');
const SRC = fs.readFileSync(SRC_PATH, 'utf8');

// Nạp đúng như trình duyệt: file tự gắn vào window.
const sandbox = {};
// eslint-disable-next-line no-new-func
new Function('window', 'module', SRC)(sandbox, { exports: {} });
const H = sandbox.MonthCalendarHelper;

// Bản require() phải là CÙNG một định nghĩa (một nguồn sự thật duy nhất).
const HNode = require('../js/month_calendar.js');

let passedTests = 0;
let totalTests = 0;

function runTest(testName, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✓ [PASS] ${testName}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ [FAIL] ${testName}: ${err.message}`);
    console.error(err.stack);
  }
}

/** Mảng 'DD/MM-DD/MM' của từng tuần, để so sánh gọn một lượt. */
function weekRanges(month, year) {
  return H.getMonthWeeks(month, year).map(w => `${w.startDateStr}-${w.endDateStr}`);
}

console.log('\n================================================================');
console.log('🗓️  KIỂM THỬ LỊCH 4|5 TUẦN, NGÀY LỄ & CHUYỂN KỲ');
console.log('================================================================\n');

// ===========================================================================
// NHÓM 1: CỔNG THỜI KỲ — THÁNG CŨ KHÔNG ĐƯỢC DỊCH
// ===========================================================================
console.log('--- NHÓM 1: Cổng thời kỳ (mốc 12/2026) ---');

runTest('1.1: Tháng 10/2026 giữ nguyên 4 tuần 05/10 → 30/10 (dù 01/10 là Thứ 5)', () => {
  assert.strictEqual(H.getWeekCount(10, 2026), 4, '10/2026 phải vẫn là 4 tuần');
  assert.deepStrictEqual(weekRanges(10, 2026),
    ['05/10-09/10', '12/10-16/10', '19/10-23/10', '26/10-30/10'],
    '10/2026 là tháng ĐÃ CHỐT: không được dịch sang 28/09 theo quy tắc thứ Năm');
});

runTest('1.2: Tháng 11/2026 giữ nguyên 4 tuần 02/11 → 27/11', () => {
  assert.strictEqual(H.getWeekCount(11, 2026), 4, '11/2026 phải vẫn là 4 tuần');
  assert.deepStrictEqual(weekRanges(11, 2026),
    ['02/11-06/11', '09/11-13/11', '16/11-20/11', '23/11-27/11'],
    '11/2026 là tháng ĐÃ CHỐT: lịch phải trùng khít bản cũ');
});

runTest('1.3: Tháng mở đầu bằng Thứ 5 TRƯỚC mốc vẫn dùng quy tắc cũ (01/2026)', () => {
  // 01/01/2026 là Thứ 5. Quy tắc mới sẽ cho 5 tuần bắt đầu 29/12/2025;
  // quy tắc cũ cho 4 tuần bắt đầu 05/01. Trước mốc phải là quy tắc cũ.
  assert.strictEqual(H.isNewRuleMonth(1, 2026), false, '01/2026 phải ở thời kỳ CŨ');
  assert.strictEqual(H.getWeekCount(1, 2026), 4, '01/2026 phải là 4 tuần');
  assert.deepStrictEqual(weekRanges(1, 2026),
    ['05/01-09/01', '12/01-16/01', '19/01-23/01', '26/01-30/01'],
    '01/2026 phải bắt đầu từ Thứ 2 đầu tiên NẰM TRONG tháng (05/01)');
});

runTest('1.4: isNewRuleMonth bật đúng tại mốc 12/2026, không sớm không muộn', () => {
  assert.strictEqual(H.isNewRuleMonth(11, 2026), false, '11/2026 chưa đổi quy tắc');
  assert.strictEqual(H.isNewRuleMonth(12, 2026), true, '12/2026 là tháng đầu tiên đổi');
  assert.strictEqual(H.isNewRuleMonth(1, 2027), true, '01/2027 đã đổi');
  assert.strictEqual(H.isNewRuleMonth(12, 2025), false, '12/2025 không được bật theo tháng');
  assert.deepStrictEqual(H.NEW_RULE_FIRST_MONTH, { year: 2026, month: 12 },
    'Mốc chuyển kỳ phải là 12/2026');
});

runTest('1.5: Cổng thời kỳ tính trên KẾT QUẢ parseMonthYear — 3 dạng gọi phải trùng', () => {
  assert.strictEqual(H.getWeekCount('2026-12'), 5, "getWeekCount('2026-12') phải là 5");
  assert.strictEqual(H.getWeekCount(12, 2026), 5, 'getWeekCount(12, 2026) phải là 5');
  assert.strictEqual(H.getWeekCount(2026, 12), 5, 'getWeekCount(2026, 12) phải là 5');
  assert.strictEqual(H.getWeekCount('12/2026'), 5, "getWeekCount('12/2026') phải là 5");
  assert.deepStrictEqual(
    H.getMonthWeeks('2026-12').map(w => w.startDateStr),
    H.getMonthWeeks(12, 2026).map(w => w.startDateStr),
    'Dạng chuỗi và dạng số phải cho CÙNG một lịch'
  );
});

runTest('1.6: Đầu vào rác/thiếu vẫn về 10/2026 (thời kỳ cũ, 4 tuần) — không ném lỗi', () => {
  assert.strictEqual(H.getWeekCount(), 4, 'Không tham số: mặc định 10/2026 = 4 tuần');
  assert.strictEqual(H.getWeekCount('xyz'), 4, 'Chuỗi rác: mặc định 10/2026 = 4 tuần');
  assert.strictEqual(H.getMonthWeeks(2026).length, 4, 'getMonthWeeks(2026) = 10/2026 = 4 tuần');
});

// ===========================================================================
// NHÓM 2: QUY TẮC MỚI — 4 HOẶC 5 TUẦN, ĐÚNG NGÀY, ĐÚNG NĂM
// ===========================================================================
console.log('\n--- NHÓM 2: Quy tắc "tuần thuộc tháng chứa ngày Thứ 5" ---');

runTest('2.1: Tháng 12/2026 có 5 tuần: 30/11, 07/12, 14/12, 21/12, 28/12', () => {
  assert.strictEqual(H.getWeekCount(12, 2026), 5, '12/2026 phải là 5 tuần');
  assert.deepStrictEqual(weekRanges(12, 2026),
    ['30/11-04/12', '07/12-11/12', '14/12-18/12', '21/12-25/12', '28/12-01/01'],
    '12/2026 phải là 5 tuần bắt đầu 30/11 và kết thúc 01/01');
  const weeks = H.getMonthWeeks(12, 2026);
  assert.strictEqual(weeks.length, H.getWeekCount(12, 2026),
    'getMonthWeeks().length phải luôn khớp getWeekCount()');
});

runTest('2.2: fullDate của 12/2026 đúng NĂM ở cả hai biên 30/11/2026 và 01/01/2027', () => {
  const weeks = H.getMonthWeeks(12, 2026);
  assert.strictEqual(weeks[0].days.T2.fullDate, '2026-11-30', 'Tuần 1 Thứ 2 = 2026-11-30');
  assert.strictEqual(weeks[0].startFullDate, '2026-11-30', 'startFullDate tuần 1 = 2026-11-30');
  assert.strictEqual(weeks[0].days.T6.fullDate, '2026-12-04', 'Tuần 1 Thứ 6 = 2026-12-04');
  assert.strictEqual(weeks[4].days.T2.fullDate, '2026-12-28', 'Tuần 5 Thứ 2 = 2026-12-28');
  assert.strictEqual(weeks[4].days.T6.fullDate, '2027-01-01',
    'Tuần 5 Thứ 6 phải là 2027-01-01, KHÔNG phải 2026-01-01');
  assert.strictEqual(weeks[4].endFullDate, '2027-01-01', 'endFullDate tuần 5 = 2027-01-01');
});

runTest('2.3: Nhãn tuần mang đúng năm của Thứ 6 (tuần 5 kết thúc /2027)', () => {
  const weeks = H.getMonthWeeks(12, 2026);
  assert.strictEqual(weeks[0].label, 'Tuần 1 (30/11 - 04/12/2026)', 'Nhãn tuần 1 sai');
  assert.strictEqual(weeks[4].label, 'Tuần 5 (28/12 - 01/01/2027)',
    'Nhãn tuần 5 phải kết thúc /2027');
});

runTest('2.4: 01/2027 = 4 tuần (04/01 → 29/01)', () => {
  assert.strictEqual(H.getWeekCount(1, 2027), 4, '01/2027 phải là 4 tuần');
  assert.deepStrictEqual(weekRanges(1, 2027),
    ['04/01-08/01', '11/01-15/01', '18/01-22/01', '25/01-29/01'],
    '01/2027 phải là 4 tuần bắt đầu 04/01');
});

runTest('2.5: 02–03/2027 = 4 tuần, 04/2027 = 5 tuần (bắt đầu 29/03)', () => {
  assert.deepStrictEqual(weekRanges(2, 2027),
    ['01/02-05/02', '08/02-12/02', '15/02-19/02', '22/02-26/02'], '02/2027 phải là 4 tuần');
  assert.deepStrictEqual(weekRanges(3, 2027),
    ['01/03-05/03', '08/03-12/03', '15/03-19/03', '22/03-26/03'], '03/2027 phải là 4 tuần');
  assert.deepStrictEqual(weekRanges(4, 2027),
    ['29/03-02/04', '05/04-09/04', '12/04-16/04', '19/04-23/04', '26/04-30/04'],
    '04/2027 phải là 5 tuần, tuần 1 bắt đầu 29/03 (01/04 là Thứ 5)');
  assert.strictEqual(H.getWeekCount(4, 2027), 5, 'getWeekCount(4, 2027) phải là 5');
});

runTest('2.6: Tháng 1 có thể lấn sang NĂM TRƯỚC (01/2032 tuần 1 = 29/12/2031)', () => {
  const weeks = H.getMonthWeeks(1, 2032);
  assert.strictEqual(weeks.length, 5, '01/2032 phải là 5 tuần');
  assert.strictEqual(weeks[0].days.T2.fullDate, '2031-12-29',
    'Tuần 1 của 01/2032 bắt đầu 29/12/2031 — biên năm y-1 là hợp lệ');
  assert.strictEqual(weeks[0].label, 'Tuần 1 (29/12 - 02/01/2032)', 'Nhãn tuần 1 của 01/2032 sai');
});

runTest('2.7: Bất biến quy tắc — mọi tháng 12/2026..12/2030 có 4|5 tuần, Thứ 5 nằm TRONG tháng', () => {
  for (let i = 0; i < 49; i++) {
    const total = 2026 * 12 + 12 + i;
    const year = Math.floor((total - 1) / 12);
    const month = total - year * 12;
    const weeks = H.getMonthWeeks(month, year);
    const n = H.getWeekCount(month, year);
    assert.strictEqual(weeks.length, n, `${month}/${year}: length phải khớp getWeekCount`);
    assert.ok(n === 4 || n === 5, `${month}/${year}: N phải là 4 hoặc 5, thực tế ${n}`);
    weeks.forEach((w, idx) => {
      assert.strictEqual(w.weekNumber, idx + 1,
        `${month}/${year}: weekNumber phải dày và 1-based`);
      H.DAY_KEYS.forEach(k => {
        assert.ok(w.days[k] && /^\d{4}-\d{2}-\d{2}$/.test(w.days[k].fullDate),
          `${month}/${year} tuần ${idx + 1}: thiếu/sai fullDate của ${k}`);
      });
      // Thứ 5 của tuần phải thuộc đúng tháng đang xét — đó LÀ quy tắc.
      const thu = w.days.T5.fullDate;
      assert.strictEqual(thu.slice(0, 7), `${year}-${String(month).padStart(2, '0')}`,
        `${month}/${year} tuần ${idx + 1}: Thứ 5 (${thu}) phải nằm trong tháng`);
      // Thứ 2 đến Thứ 6 phải là 5 ngày liên tiếp.
      const mon = new Date(w.days.T2.fullDate + 'T00:00:00Z').getTime();
      const fri = new Date(w.days.T6.fullDate + 'T00:00:00Z').getTime();
      assert.strictEqual(fri - mon, 4 * 86400000,
        `${month}/${year} tuần ${idx + 1}: T2→T6 phải cách đúng 4 ngày`);
      if (idx > 0) {
        const prev = new Date(weeks[idx - 1].days.T2.fullDate + 'T00:00:00Z').getTime();
        assert.strictEqual(mon - prev, 7 * 86400000,
          `${month}/${year} tuần ${idx + 1}: phải cách tuần trước đúng 7 ngày`);
      }
    });
  }
});

runTest('2.8: Các tháng khớp nhau không hở không chồng (kể cả giao thời kỳ 11→12/2026)', () => {
  // 11/2026 (quy tắc cũ) kết thúc 27/11, 12/2026 (quy tắc mới) bắt đầu 30/11.
  const nov = H.getMonthWeeks(11, 2026);
  const dec = H.getMonthWeeks(12, 2026);
  assert.strictEqual(nov[nov.length - 1].endFullDate, '2026-11-27', '11/2026 kết thúc 27/11');
  assert.strictEqual(dec[0].startFullDate, '2026-11-30',
    'Tuần đầu 12/2026 phải tiếp ngay sau tuần cuối 11/2026 (không hở tuần nào)');

  for (let i = 0; i < 36; i++) {
    const total = 2026 * 12 + 12 + i;
    const y = Math.floor((total - 1) / 12);
    const m = total - y * 12;
    const cur = H.getMonthWeeks(m, y);
    const nextTotal = total + 1;
    const ny = Math.floor((nextTotal - 1) / 12);
    const nm = nextTotal - ny * 12;
    const next = H.getMonthWeeks(nm, ny);
    const lastFri = new Date(cur[cur.length - 1].endFullDate + 'T00:00:00Z').getTime();
    const nextMon = new Date(next[0].startFullDate + 'T00:00:00Z').getTime();
    assert.strictEqual(nextMon - lastFri, 3 * 86400000,
      `${m}/${y} → ${nm}/${ny}: tuần cuối và tuần đầu phải liền kề (không hở, không chồng)`);
  }
});

// ===========================================================================
// NHÓM 3: MỐC NEO — getFirstMonday KHÔNG ĐƯỢC ĐỔI NGỮ NGHĨA
// ===========================================================================
console.log('\n--- NHÓM 3: Mốc neo cũ & mốc neo mới sống song song ---');

runTest('3.1: getFirstMonday vẫn là "Thứ 2 đầu tiên NẰM TRONG tháng"', () => {
  const dec = H.getFirstMonday(2026, 12);
  assert.strictEqual(dec.getFullYear(), 2026, 'getFirstMonday(2026,12) năm 2026');
  assert.strictEqual(dec.getMonth(), 11, 'getFirstMonday(2026,12) phải vẫn ở trong tháng 12');
  assert.strictEqual(dec.getDate(), 7,
    'getFirstMonday(2026,12) phải là 07/12 — KHÔNG được đổi thành 30/11');
  const alias = H.getFirstMondayOfMonth(2026, 12);
  assert.strictEqual(alias.getTime(), dec.getTime(), 'Bí danh phải trùng getFirstMonday');
});

runTest('3.2: getMonthWeekStart mới cho 30/11/2026, getFirstThursday/getLastThursday đúng', () => {
  const start = H.getMonthWeekStart(12, 2026);
  assert.strictEqual(start.getFullYear(), 2026, 'Tuần 1 của 12/2026 bắt đầu trong 2026');
  assert.strictEqual(start.getMonth(), 10, 'Tuần 1 của 12/2026 bắt đầu ở tháng 11');
  assert.strictEqual(start.getDate(), 30, 'Tuần 1 của 12/2026 bắt đầu ngày 30');
  const first = H.getFirstThursday(12, 2026);
  const last = H.getLastThursday(12, 2026);
  assert.strictEqual(first.getDate(), 3, 'Thứ 5 đầu tiên của 12/2026 là 03/12');
  assert.strictEqual(last.getDate(), 31, 'Thứ 5 cuối cùng của 12/2026 là 31/12');
  // Tháng thời kỳ cũ: getMonthWeekStart phải trả về đúng getFirstMonday.
  assert.strictEqual(H.getMonthWeekStart(11, 2026).getTime(), H.getFirstMonday(2026, 11).getTime(),
    'Thời kỳ cũ: getMonthWeekStart phải dùng getFirstMonday');
});

runTest('3.3: getLegacyMonthWeeks dựng lại ĐÚNG lịch cũ của 12/2026 (07/12, 4 tuần)', () => {
  const legacy = H.getLegacyMonthWeeks(12, 2026);
  assert.strictEqual(legacy.length, 4, 'Lịch cũ của 12/2026 là 4 tuần');
  assert.deepStrictEqual(legacy.map(w => `${w.startDateStr}-${w.endDateStr}`),
    ['07/12-11/12', '14/12-18/12', '21/12-25/12', '28/12-01/01'],
    'Lịch cũ phải là 07/12 → 01/01 để đọc lại dữ liệu đã lưu');
  assert.strictEqual(legacy[3].days.T6.fullDate, '2027-01-01', 'Lịch cũ cũng vắt sang 2027');
});

runTest('3.4: getShiftDate chặn theo SỐ TUẦN THẬT, tuần 5 không còn trả về ngày tuần 4', () => {
  const w5 = H.getShiftDate(12, 2026, 5, 'T6');
  assert.ok(w5, 'getShiftDate tuần 5 của 12/2026 phải có kết quả');
  assert.strictEqual(w5.fullDate, '2027-01-01', 'Tuần 5 Thứ 6 của 12/2026 là 2027-01-01');
  const byShiftId = H.getShiftDate(12, 2026, 5, 'T6_C');
  assert.strictEqual(byShiftId.fullDate, '2027-01-01', 'Nhận cả mã ca T6_C');
  // Tháng 4 tuần: yêu cầu tuần 5 phải kẹp về tuần 4, không ném lỗi.
  const nov5 = H.getShiftDate(11, 2026, 5, 'T2');
  assert.strictEqual(nov5.fullDate, '2026-11-23',
    'Tháng 4 tuần: tuần 5 phải kẹp về tuần cuối (23/11), không được undefined');
  assert.strictEqual(H.getShiftDate(12, 2026, 1, 'T2').fullDate, '2026-11-30',
    'Tuần 1 của 12/2026 Thứ 2 là 2026-11-30');
});

// ===========================================================================
// NHÓM 4: NGÀY NGHỈ LỄ
// ===========================================================================
console.log('\n--- NHÓM 4: Ngày nghỉ lễ (đóng cửa) ---');

runTest('4.1: Bảng ngày lễ có 01-01 và nhãn dùng chung "Nghỉ lễ"', () => {
  assert.ok(Array.isArray(H.HOLIDAYS), 'HOLIDAYS phải là mảng');
  assert.ok(H.HOLIDAYS.indexOf('01-01') >= 0, "HOLIDAYS phải chứa '01-01'");
  assert.strictEqual(H.HOLIDAY_LABEL, 'Nghỉ lễ', 'Nhãn dùng chung phải là "Nghỉ lễ"');
  assert.strictEqual(H.HOLIDAY_NAMES['01-01'], 'Tết Dương lịch', 'Tên ngày 01/01 phải có');
});

runTest('4.2: isHoliday đúng với mọi năm và không vỡ với đầu vào rác', () => {
  assert.strictEqual(H.isHoliday('2027-01-01'), true, '01/01/2027 là ngày lễ');
  assert.strictEqual(H.isHoliday('2032-01-01'), true, '01/01/2032 cũng là ngày lễ (MM-DD)');
  assert.strictEqual(H.isHoliday('2026-12-31'), false, '31/12 không phải ngày lễ');
  assert.strictEqual(H.isHoliday(''), false, 'Chuỗi rỗng không phải ngày lễ');
  assert.strictEqual(H.isHoliday(null), false, 'null không phải ngày lễ');
  assert.strictEqual(H.isHoliday('01/01'), false, 'Chỉ nhận dạng YYYY-MM-DD');
  assert.strictEqual(H.getHolidayName('2027-01-01'), 'Tết Dương lịch', 'Tên ngày lễ sai');
  assert.strictEqual(H.getHolidayName('2026-12-31'), '', 'Ngày thường trả về chuỗi rỗng');
});

runTest('4.3: day.holiday = true chỉ ở 01/01/2027 (tuần 5 của 12/2026)', () => {
  const weeks = H.getMonthWeeks(12, 2026);
  assert.strictEqual(weeks[4].days.T6.holiday, true, 'Thứ 6 tuần 5 (01/01) phải holiday = true');
  assert.strictEqual(weeks[4].days.T6.holidayName, 'Tết Dương lịch', 'Thiếu tên ngày lễ');
  assert.strictEqual(weeks[4].days.T5.holiday, false, '31/12 không phải ngày lễ');
  assert.deepStrictEqual(weeks.map(w => w.hasHoliday), [false, false, false, false, true],
    'Chỉ tuần 5 của 12/2026 có ngày lễ');
  // 11/2026 không có ngày lễ nào.
  assert.deepStrictEqual(H.getMonthWeeks(11, 2026).map(w => w.hasHoliday),
    [false, false, false, false], '11/2026 không có ngày lễ');
});

runTest('4.4: getHolidayShiftIds trả về đúng các ca bị đóng của tuần', () => {
  const weeks = H.getMonthWeeks(12, 2026);
  assert.deepStrictEqual(H.getHolidayShiftIds(weeks[4]), ['T6_S', 'T6_C'],
    'Tuần 5 của 12/2026 đóng cả 2 ca Thứ 6');
  assert.deepStrictEqual(H.getHolidayShiftIds(weeks[0]), [], 'Tuần 1 không có ca bị đóng');
  assert.deepStrictEqual(H.getHolidayShiftIds(null), [], 'Đầu vào null phải trả mảng rỗng');
  assert.deepStrictEqual(H.getHolidayShiftIds({}), [], 'Đầu vào thiếu days phải trả mảng rỗng');
});

// ===========================================================================
// NHÓM 5: HÌNH DẠNG DỮ LIỆU { 1..N } & TRA CỨU NGÀY → TUẦN
// ===========================================================================
console.log('\n--- NHÓM 5: Hình dạng { 1..N } & tra cứu ngày → tuần ---');

runTest('5.1: emptyWeeklyShape(N) dựng đúng { 1..N }, không có khoá thừa', () => {
  const five = H.emptyWeeklyShape(H.getWeekCount(12, 2026));
  assert.deepStrictEqual(Object.keys(five), ['1', '2', '3', '4', '5'], 'Phải có đúng 5 khoá 1..5');
  Object.keys(five).forEach(k => assert.deepStrictEqual(five[k], [], `Khoá ${k} phải là mảng rỗng`));
  assert.deepStrictEqual(Object.keys(H.emptyWeeklyShape(4)), ['1', '2', '3', '4'], '4 tuần = 4 khoá');
  // Đầu vào không hợp lệ (0, NaN, undefined) rơi về 4 tuần — đường dữ liệu
  // kiểu cũ không biết tháng nào; N thật luôn phải lấy từ getWeekCount().
  assert.deepStrictEqual(Object.keys(H.emptyWeeklyShape(0)), ['1', '2', '3', '4'],
    'Đầu vào không hợp lệ phải rơi về 4 tuần kiểu cũ, không được rỗng');
  assert.deepStrictEqual(Object.keys(H.emptyWeeklyShape()), ['1', '2', '3', '4'],
    'Không tham số phải rơi về 4 tuần kiểu cũ');
  // Mỗi tuần là MỘT mảng riêng, không chung tham chiếu.
  five['1'].push('T2_S');
  assert.deepStrictEqual(five['5'], [], 'Các tuần không được dùng chung tham chiếu mảng');
});

runTest('5.2: createEmptyMonthlyShifts là bí danh của emptyWeeklyShape', () => {
  assert.deepStrictEqual(H.createEmptyMonthlyShifts(5), H.emptyWeeklyShape(5),
    'Bí danh phải cho cùng kết quả');
});

runTest('5.3: weekKeys(N) và MAX_WEEKS', () => {
  assert.deepStrictEqual(H.weekKeys(5), ['1', '2', '3', '4', '5'], 'weekKeys(5) sai');
  assert.deepStrictEqual(H.weekKeys(4), ['1', '2', '3', '4'], 'weekKeys(4) sai');
  assert.strictEqual(H.MAX_WEEKS, 5, 'MAX_WEEKS phải là 5 (chặn weekNum 1..5)');
});

runTest('5.4: cloneWeekToMonth nhân đúng N tuần và deep copy', () => {
  const cloned = H.cloneWeekToMonth(['T2_S', 'T4_C'], H.getWeekCount(12, 2026));
  assert.deepStrictEqual(Object.keys(cloned), ['1', '2', '3', '4', '5'], 'Phải nhân ra 5 tuần');
  cloned['1'].push('T6_S');
  assert.deepStrictEqual(cloned['5'], ['T2_S', 'T4_C'], 'Phải deep copy, không chung mảng');
});

runTest('5.5: prepareStudentRegistration dựng { 1..5 } khi biết tháng 12/2026', () => {
  const blank = H.prepareStudentRegistration(
    { mssv: '99000001', fullName: 'Nguyen Test Mot' }, { month: 12, year: 2026 }
  );
  assert.deepStrictEqual(Object.keys(blank.monthlyAvailableShifts), ['1', '2', '3', '4', '5'],
    'Hồ sơ rỗng của 12/2026 phải có 5 khoá tuần');
  const legacy = H.prepareStudentRegistration({ mssv: '99000002', fullName: 'Tran Test Hai' });
  assert.deepStrictEqual(Object.keys(legacy.monthlyAvailableShifts), ['1', '2', '3', '4'],
    'Không truyền tháng: đường dữ liệu kiểu cũ vẫn 4 khoá');
  const byTotal = H.prepareStudentRegistration(
    { mssv: '99000003', fullName: 'Le Test Ba', availableShifts: ['T3_S'] }, { totalWeeks: 5 }
  );
  assert.deepStrictEqual(Object.keys(byTotal.monthlyAvailableShifts), ['1', '2', '3', '4', '5'],
    'totalWeeks = 5 phải nhân ca kiểu cũ ra 5 tuần');
});

runTest('5.6: mergeMonthlyShifts hợp nhất cả tuần 5 và khử trùng lặp', () => {
  const merged = H.mergeMonthlyShifts({ 1: ['T2_S'], 3: ['T2_S', 'T4_C'], 5: ['T6_S'] });
  assert.deepStrictEqual(merged.sort(), ['T2_S', 'T4_C', 'T6_S'],
    'Phải hợp nhất tuần 5 và khử trùng lặp');
  assert.deepStrictEqual(H.mergeMonthlyShifts(null), [], 'null phải trả mảng rỗng');
});

runTest('5.7: weekForDate quy ngày thật về tuần (kể cả khi chỉ có DD/MM)', () => {
  const t1 = H.weekForDate('2026-11-30', 12, 2026);
  assert.strictEqual(t1 && t1.week, 1, '2026-11-30 thuộc tuần 1 của 12/2026');
  assert.strictEqual(t1.weekNumber, 1, 'weekNumber phải trùng week');
  assert.strictEqual(t1.dayKey, 'T2', '30/11/2026 là Thứ 2');

  const dm = H.weekForDate('30/11', 12, 2026);
  assert.strictEqual(dm && dm.fullDate, '2026-11-30',
    "'30/11' phải suy ra NĂM 2026 vì đó là năm lịch 12/2026 dùng");

  const nye = H.weekForDate('01/01', 12, 2026);
  assert.strictEqual(nye && nye.week, 5, "'01/01' phải thuộc tuần 5 của 12/2026");
  assert.strictEqual(nye.fullDate, '2027-01-01', "'01/01' phải suy ra NĂM 2027");
  assert.strictEqual(nye.holiday, true, '01/01 phải được đánh dấu ngày lễ');
  assert.strictEqual(nye.holidayName, 'Tết Dương lịch', 'Thiếu tên ngày lễ');

  assert.strictEqual(H.weekForDate('2027-01-01', 12, 2026).week, 5, 'Dạng ISO phải khớp');
  assert.strictEqual(H.weekForDate('01/01/2027', 12, 2026).week, 5, 'Dạng DD/MM/YYYY phải khớp');
  assert.strictEqual(H.weekForDate('15/12', 12, 2026).week, 3, '15/12 thuộc tuần 3');
});

runTest('5.8: weekForDate trả null cho ngày ngoài lịch tháng (T7/CN hoặc tháng khác)', () => {
  assert.strictEqual(H.weekForDate('2026-12-05', 12, 2026), null, 'Thứ 7 không có trong lịch');
  assert.strictEqual(H.weekForDate('2026-10-05', 12, 2026), null, 'Ngày của tháng khác');
  assert.strictEqual(H.weekForDate('', 12, 2026), null, 'Chuỗi rỗng phải trả null');
  assert.strictEqual(H.weekForDate(null, 12, 2026), null, 'null phải trả null');
  assert.strictEqual(H.weekForDate('bừa', 12, 2026), null, 'Chuỗi rác phải trả null');
});

runTest('5.9: weekForDate dùng được danh sách tuần ĐÃ LƯU thay vì lịch hiện hành', () => {
  const legacy = H.getLegacyMonthWeeks(12, 2026);
  const hit = H.weekForDate('2026-12-07', 12, 2026, legacy);
  assert.strictEqual(hit && hit.week, 1, 'Theo lịch CŨ, 07/12 là tuần 1');
  const current = H.weekForDate('2026-12-07', 12, 2026);
  assert.strictEqual(current.week, 2, 'Theo lịch MỚI, 07/12 là tuần 2');
});

runTest('5.10: buildDateIndex khoá cả YYYY-MM-DD và DD/MM', () => {
  const idx = H.buildDateIndex(12, 2026);
  assert.strictEqual(Object.keys(idx.byFullDate).length, 25, '5 tuần × 5 ngày = 25 ngày');
  assert.strictEqual(idx.byFullDate['2027-01-01'].week, 5, 'byFullDate thiếu 2027-01-01');
  assert.strictEqual(idx.byFullDate['2027-01-01'].holiday, true, 'Ngày lễ phải được đánh dấu');
  assert.strictEqual(idx.byDayMonth['30/11'].fullDate, '2026-11-30', "byDayMonth thiếu '30/11'");
  assert.strictEqual(idx.byDayMonth['01/01'].fullDate, '2027-01-01', "byDayMonth thiếu '01/01'");
});

// ===========================================================================
// NHÓM 6: LỊCH ĐÃ LƯU LÀ NGUỒN SỰ THẬT CHO CHÍNH NÓ (D3)
// ===========================================================================
console.log('\n--- NHÓM 6: Lịch đã lưu là nguồn sự thật cho chính nó ---');

/** Lịch 12/2026 kiểu CŨ đã lưu: 4 tuần 07/12 → 01/01, dữ liệu GIẢ. */
function storedOldDecember() {
  const weeks = H.getLegacyMonthWeeks(12, 2026);
  return {
    success: true,
    month: 12,
    year: 2026,
    totalWeeks: 4,
    calendarWeeks: weeks,
    peoplePerShift: 2,
    weeks: weeks.map(w => ({
      weekNumber: w.weekNumber,
      month: 12,
      year: 2026,
      calendarInfo: w,
      scheduleTable: {
        T2_S: { shiftId: 'T2_S', oldMember: { mssv: '99000001' }, manuallyEdited: false }
      }
    }))
  };
}

runTest('6.1: getStoredWeeks ưu tiên calendarWeeks, rồi weeks[].calendarInfo', () => {
  const stored = storedOldDecember();
  assert.strictEqual(H.getStoredWeeks(stored).length, 4, 'Phải lấy 4 tuần đã lưu');
  assert.strictEqual(H.getStoredWeeks(stored)[0].startDateStr, '07/12',
    'Phải trả lịch ĐÃ LƯU (07/12), không phải lịch mới (30/11)');

  const noCalendarWeeks = Object.assign({}, stored);
  delete noCalendarWeeks.calendarWeeks;
  assert.strictEqual(H.getStoredWeeks(noCalendarWeeks).length, 4,
    'Thiếu calendarWeeks thì lấy từ weeks[].calendarInfo');

  assert.deepStrictEqual(H.getStoredWeeks(null), [], 'null phải trả mảng rỗng');
  assert.deepStrictEqual(H.getStoredWeeks({ weeks: [{ weekNumber: 1 }] }), [],
    'Không có thông tin lịch nào thì trả mảng rỗng');
});

runTest('6.2: getStoredWeekCount lấy độ dài ĐÃ LƯU, không tính lại theo lịch mới', () => {
  assert.strictEqual(H.getStoredWeekCount(storedOldDecember()), 4,
    'Lịch 12/2026 đã lưu có 4 tuần: phải trả 4 để không đọc vượt weeks.length');
  assert.strictEqual(H.getStoredWeekCount(null, 12, 2026), 5,
    'Không có bản lưu thì mới dùng lịch hiện hành (5)');
  assert.strictEqual(H.getStoredWeekCount(null), 0, 'Không có bản lưu và không có tháng: 0');
});

runTest('6.3: compareStoredCalendar phát hiện lệch số tuần và lệch ngày bắt đầu', () => {
  const old = H.compareStoredCalendar(storedOldDecember(), 12, 2026);
  assert.strictEqual(old.matches, false, 'Lịch 12/2026 kiểu cũ phải bị coi là LỆCH');
  assert.strictEqual(old.reason, 'week-count', 'Nguyên nhân phải là lệch số tuần');
  assert.strictEqual(old.storedCount, 4, 'storedCount = 4');
  assert.strictEqual(old.expectedCount, 5, 'expectedCount = 5');

  const fresh = {
    month: 12, year: 2026, calendarWeeks: H.getMonthWeeks(12, 2026),
    weeks: H.getMonthWeeks(12, 2026).map(w => ({ weekNumber: w.weekNumber, calendarInfo: w }))
  };
  assert.strictEqual(H.compareStoredCalendar(fresh, 12, 2026).matches, true,
    'Lịch mới đã lưu phải KHỚP');

  const nov = {
    month: 11, year: 2026, calendarWeeks: H.getMonthWeeks(11, 2026),
    weeks: H.getMonthWeeks(11, 2026).map(w => ({ weekNumber: w.weekNumber, calendarInfo: w }))
  };
  assert.strictEqual(H.compareStoredCalendar(nov, 11, 2026).matches, true,
    'Lịch lưu trữ 11/2026 phải KHỚP (tháng cũ không được coi là lệch)');

  const empty = H.compareStoredCalendar(null, 12, 2026);
  assert.strictEqual(empty.matches, true, 'Không có bản lưu thì không kết luận lệch');
  assert.strictEqual(empty.reason, 'empty', "Nguyên nhân phải là 'empty'");
});

runTest('6.4: isStoredCalendarStale — cổng sinh viên coi bản công bố cũ là CHƯA công bố', () => {
  assert.strictEqual(H.isStoredCalendarStale(storedOldDecember(), 12, 2026), true,
    'Bản công bố 12/2026 kiểu cũ phải bị coi là stale');
  assert.strictEqual(H.isStoredCalendarStale({
    month: 11, year: 2026, calendarWeeks: H.getMonthWeeks(11, 2026)
  }, 11, 2026), false, 'Bản công bố 11/2026 không được coi là stale');
  assert.strictEqual(H.isStoredCalendarStale(null, 12, 2026), false,
    'Không có bản công bố thì không gọi là stale (đã là "chưa công bố")');
});

// ===========================================================================
// NHÓM 7: CHUYỂN KỲ MỘT LẦN (D4) — HÀM THUẦN, GIỮ CA GÁN TAY THEO NGÀY
// ===========================================================================
console.log('\n--- NHÓM 7: Chuyển kỳ một lần (hàm thuần, idempotent) ---');

/** Ô gán tay GIẢ của 12/2026 theo lịch CŨ (tuần 1 = 07/12 … tuần 4 = 28/12). */
function manualOldDecember() {
  return {
    1: { T2_S: { mssv: '99000001', fullName: 'Nguyen Test Mot' } },
    3: { T4_C: { mssv: '99000002', fullName: 'Tran Test Hai' } },
    4: {
      T2_S: { mssv: '99000003', fullName: 'Le Test Ba' },
      T6_S: { mssv: '99000004', fullName: 'Pham Test Bon' }
    }
  };
}

runTest('7.1: planMonthMigration dựng lại khung 5 tuần cho 12/2026 và BỎ lịch tự động', () => {
  const plan = H.planMonthMigration({
    month: 12, year: 2026, schedule: storedOldDecember(), manualSlots: manualOldDecember()
  });
  assert.strictEqual(plan.needed, true, 'Phải nhận ra cần chuyển kỳ');
  assert.strictEqual(plan.reason, 'rebuilt', "reason phải là 'rebuilt'");
  assert.strictEqual(plan.monthKey, '2026-12', 'monthKey phải là 2026-12');
  assert.strictEqual(plan.weekCount, 5, 'weekCount mới = 5');
  assert.strictEqual(plan.previousWeekCount, 4, 'previousWeekCount = 4');
  assert.strictEqual(plan.schedule.totalWeeks, 5, 'Khung mới phải ghi totalWeeks = 5');
  assert.strictEqual(plan.schedule.weeks.length, 5, 'Khung mới phải có 5 tuần');
  assert.strictEqual(plan.schedule.calendarWeeks[0].startDateStr, '30/11',
    'Khung mới phải bắt đầu 30/11');
  assert.strictEqual(plan.schedule.peoplePerShift, 2, 'Phải giữ cấu hình peoplePerShift');
  plan.schedule.weeks.forEach(w => {
    assert.deepStrictEqual(w.scheduleTable, {},
      'Phân công tự động phải bị bỏ sạch — tháng cần xếp lại');
  });
});

runTest('7.2: Ca gán tay được giữ theo NGÀY THẬT, không theo số tuần cũ', () => {
  const plan = H.planMonthMigration({
    month: 12, year: 2026, schedule: storedOldDecember(), manualSlots: manualOldDecember()
  });
  // Lịch cũ: tuần 1 = 07/12 → lịch mới: tuần 2.
  assert.ok(plan.manualSlots[2] && plan.manualSlots[2].T2_S, 'T2_S 07/12 phải sang tuần 2');
  assert.strictEqual(plan.manualSlots[2].T2_S.mssv, '99000001', 'Giữ nguyên người được gán');
  // Lịch cũ: tuần 3 = 21/12 → lịch mới: tuần 4.
  assert.ok(plan.manualSlots[4] && plan.manualSlots[4].T4_C, 'T4_C 23/12 phải sang tuần 4');
  assert.strictEqual(plan.manualSlots[4].T4_C.mssv, '99000002', 'Giữ nguyên người được gán');
  // Lịch cũ: tuần 4 = 28/12 → lịch mới: tuần 5.
  assert.ok(plan.manualSlots[5] && plan.manualSlots[5].T2_S, 'T2_S 28/12 phải sang tuần 5');
  assert.strictEqual(plan.manualSlots[5].T2_S.mssv, '99000003', 'Giữ nguyên người được gán');
  // Không còn ô nào ở tuần 1 hoặc tuần 3 của lịch mới.
  assert.strictEqual(plan.manualSlots[1], undefined, 'Tuần 1 mới (30/11) không có ô gán tay nào');
  assert.strictEqual(plan.manualSlots[3], undefined, 'Tuần 3 mới (14/12) không có ô gán tay nào');
  assert.strictEqual(plan.kept, 3, 'Phải giữ 3 ca gán tay');
  assert.strictEqual(plan.manualChanged, true, 'Phải báo là ô gán tay đã thay đổi');
  assert.strictEqual(plan.moved.length, 3, 'Cả 3 ca đều đổi tuần');
  const mv = plan.moved.find(m => m.fullDate === '2026-12-28');
  assert.deepStrictEqual(
    { fromWeek: mv.fromWeek, toWeek: mv.toWeek, fromShiftId: mv.fromShiftId, toShiftId: mv.toShiftId },
    { fromWeek: 4, toWeek: 5, fromShiftId: 'T2_S', toShiftId: 'T2_S' },
    'Báo cáo "moved" phải nêu rõ tuần cũ → tuần mới'
  );
});

runTest('7.3: Ca gán tay rơi vào ngày nghỉ lễ 01/01 bị BỎ và được báo cáo', () => {
  const plan = H.planMonthMigration({
    month: 12, year: 2026, schedule: storedOldDecember(), manualSlots: manualOldDecember()
  });
  assert.strictEqual(plan.dropped.length, 1, 'Phải bỏ đúng 1 ca');
  assert.deepStrictEqual(plan.dropped[0],
    { week: 4, shiftId: 'T6_S', fullDate: '2027-01-01', cause: 'holiday' },
    'Ca Thứ 6 01/01 phải bị bỏ với nguyên nhân holiday');
  const hasNye = Object.keys(plan.manualSlots).some(w => plan.manualSlots[w].T6_S);
  assert.strictEqual(hasNye, false, 'Không được còn ô gán tay nào vào 01/01');
});

runTest('7.4: Ô gán tay ở tuần không tồn tại trong bản lưu bị bỏ với nguyên nhân rõ ràng', () => {
  const plan = H.planMonthMigration({
    month: 12,
    year: 2026,
    schedule: storedOldDecember(),
    manualSlots: { 7: { T3_S: { mssv: '99000009' } }, abc: { T3_C: { mssv: '99000010' } } }
  });
  assert.strictEqual(plan.kept, 0, 'Không giữ được ô nào');
  assert.strictEqual(plan.dropped.length, 1, 'Chỉ khoá tuần dạng số mới được xét');
  assert.strictEqual(plan.dropped[0].cause, 'no-date',
    'Tuần 7 không có trong lịch cũ 4 tuần → no-date');
});

runTest('7.5: planMonthMigration là HÀM THUẦN — không đụng vào dữ liệu đầu vào', () => {
  const schedule = storedOldDecember();
  const manual = manualOldDecember();
  const scheduleBefore = JSON.stringify(schedule);
  const manualBefore = JSON.stringify(manual);
  const plan = H.planMonthMigration({ month: 12, year: 2026, schedule, manualSlots: manual });
  assert.strictEqual(JSON.stringify(schedule), scheduleBefore, 'Lịch đầu vào không được bị sửa');
  assert.strictEqual(JSON.stringify(manual), manualBefore, 'Ô gán tay đầu vào không được bị sửa');
  assert.notStrictEqual(plan.manualSlots, manual, 'Phải trả về object MỚI, không phải cùng tham chiếu');
});

runTest('7.6: Thông báo cho admin nêu đúng tháng, số tuần, khoảng ngày và số ca giữ lại', () => {
  const plan = H.planMonthMigration({
    month: 12, year: 2026, schedule: storedOldDecember(), manualSlots: manualOldDecember()
  });
  assert.ok(plan.message.includes('Tháng 12/2026 đã chuyển sang 5 tuần'),
    `Thông báo phải nêu tháng và số tuần, thực tế: ${plan.message}`);
  assert.ok(plan.message.includes('30/11 → 01/01'),
    `Thông báo phải nêu khoảng ngày 30/11 → 01/01, thực tế: ${plan.message}`);
  assert.ok(plan.message.includes('Lịch tự động cần xếp lại'),
    `Thông báo phải nói lịch tự động cần xếp lại, thực tế: ${plan.message}`);
  assert.ok(plan.message.includes('3 ca gán tay đã được giữ theo ngày'),
    `Thông báo phải nêu số ca gán tay giữ lại, thực tế: ${plan.message}`);
  assert.ok(/1 ca gán tay không còn ngày hợp lệ/.test(plan.message),
    `Thông báo phải nêu số ca bị bỏ, thực tế: ${plan.message}`);
});

runTest('7.7: Chạy lần hai KHÔNG đổi gì (idempotent)', () => {
  const first = H.planMonthMigration({
    month: 12, year: 2026, schedule: storedOldDecember(), manualSlots: manualOldDecember()
  });
  const second = H.planMonthMigration({
    month: 12, year: 2026, schedule: first.schedule, manualSlots: first.manualSlots
  });
  assert.strictEqual(second.needed, false, 'Lần hai không được cần chuyển kỳ nữa');
  assert.strictEqual(second.reason, 'already-current', "reason phải là 'already-current'");
  assert.strictEqual(second.manualChanged, false, 'Lần hai không được sửa ô gán tay');
  assert.deepStrictEqual(second.manualSlots, first.manualSlots, 'Ô gán tay phải y nguyên');
  assert.strictEqual(second.schedule, null, 'Lần hai không dựng lại khung lịch');
  assert.strictEqual(second.message, '', 'Lần hai không có thông báo nào');
});

runTest('7.8: Tháng thời kỳ CŨ không bao giờ bị chuyển kỳ', () => {
  const nov = H.planMonthMigration({
    month: 11,
    year: 2026,
    schedule: { month: 11, year: 2026, calendarWeeks: H.getMonthWeeks(11, 2026) },
    manualSlots: { 1: { T2_S: { mssv: '99000001' } } }
  });
  assert.strictEqual(nov.needed, false, '11/2026 không được chuyển kỳ');
  assert.strictEqual(nov.reason, 'legacy-era', "reason phải là 'legacy-era'");
  assert.deepStrictEqual(nov.manualSlots, { 1: { T2_S: { mssv: '99000001' } } },
    'Ô gán tay của tháng cũ phải y nguyên');
});

runTest('7.9: Tháng chưa có lịch lưu nào thì không có gì để chuyển kỳ', () => {
  const plan = H.planMonthMigration({ month: 12, year: 2026, schedule: null, manualSlots: {} });
  assert.strictEqual(plan.needed, false, 'Không có bản lưu thì không cần chuyển kỳ');
  assert.strictEqual(plan.reason, 'no-stored-schedule', "reason phải là 'no-stored-schedule'");
  assert.strictEqual(plan.weekCount, 5, 'Vẫn báo đúng số tuần hiện hành của tháng');
});

runTest('7.10: migrateStoredMonths chỉ chạm tháng cần chuyển, giữ nguyên tháng lưu trữ', () => {
  const octStored = {
    month: 10, year: 2026, calendarWeeks: H.getMonthWeeks(10, 2026),
    weeks: H.getMonthWeeks(10, 2026).map(w => ({ weekNumber: w.weekNumber, calendarInfo: w }))
  };
  const novStored = {
    month: 11, year: 2026, calendarWeeks: H.getMonthWeeks(11, 2026),
    weeks: H.getMonthWeeks(11, 2026).map(w => ({ weekNumber: w.weekNumber, calendarInfo: w }))
  };
  const store = {
    allMonths: { '2026-10': octStored, '2026-11': novStored, '2026-12': storedOldDecember() },
    manualSlots: { '2026-10': { 1: { T2_S: { mssv: '99000001' } } }, '2026-12': manualOldDecember() }
  };
  const out = H.migrateStoredMonths(store);
  assert.strictEqual(out.changed, true, 'Phải báo có thay đổi');
  assert.strictEqual(out.plans.length, 1, 'Chỉ 2026-12 được chuyển kỳ');
  assert.strictEqual(out.plans[0].monthKey, '2026-12', 'Đúng tháng được chuyển kỳ');
  assert.strictEqual(out.allMonths['2026-10'], octStored, '2026-10 phải giữ nguyên tham chiếu');
  assert.strictEqual(out.allMonths['2026-11'], novStored, '2026-11 phải giữ nguyên tham chiếu');
  assert.strictEqual(out.allMonths['2026-12'].weeks.length, 5, '2026-12 phải thành 5 tuần');
  assert.deepStrictEqual(out.manualSlots['2026-10'], { 1: { T2_S: { mssv: '99000001' } } },
    'Ô gán tay của 2026-10 phải y nguyên');
  assert.ok(out.manualSlots['2026-12'][5] && out.manualSlots['2026-12'][5].T2_S,
    'Ô gán tay 28/12 của 2026-12 phải sang tuần 5');
  assert.strictEqual(out.messages.length, 1, 'Phải có đúng 1 thông báo cho admin');

  // Idempotent ở cấp kho lịch.
  const again = H.migrateStoredMonths({ allMonths: out.allMonths, manualSlots: out.manualSlots });
  assert.strictEqual(again.changed, false, 'Chạy lần hai trên kho đã chuyển phải không đổi gì');
  assert.strictEqual(again.plans.length, 0, 'Không còn tháng nào cần chuyển kỳ');
});

runTest('7.11: migrateStoredMonths an toàn với kho rỗng / khoá sai định dạng', () => {
  assert.strictEqual(H.migrateStoredMonths().changed, false, 'Không tham số: không đổi gì');
  assert.strictEqual(H.migrateStoredMonths({}).changed, false, 'Kho rỗng: không đổi gì');
  const bad = H.migrateStoredMonths({ allMonths: { 'thang-12': storedOldDecember() } });
  assert.strictEqual(bad.changed, false, 'Khoá sai định dạng phải bị bỏ qua, không ném lỗi');
});

// ===========================================================================
// NHÓM 8: MỘT NGUỒN SỰ THẬT & KHÔNG TÁC DỤNG PHỤ
// ===========================================================================
console.log('\n--- NHÓM 8: Một nguồn sự thật & không tác dụng phụ ---');

runTest('8.1: window và require() cùng trả về MỘT định nghĩa API đầy đủ', () => {
  const api = [
    'getWeekCount', 'getMonthWeeks', 'getLegacyMonthWeeks', 'getMonthWeekStart',
    'getFirstMonday', 'getFirstMondayOfMonth', 'getFirstThursday', 'getLastThursday',
    'isNewRuleMonth', 'getShiftDate', 'parseMonthYear', 'monthKeyOf',
    'isHoliday', 'getHolidayName', 'getHolidayShiftIds', 'holidayKeyOf',
    'emptyWeeklyShape', 'createEmptyMonthlyShifts', 'weekKeys', 'cloneWeekToMonth',
    'mergeMonthlyShifts', 'prepareStudentRegistration', 'buildWeeks', 'buildDateIndex',
    'weekForDate', 'getStoredWeeks', 'getStoredWeekCount', 'compareStoredCalendar',
    'isStoredCalendarStale', 'planMonthMigration', 'migrateStoredMonths'
  ];
  api.forEach(name => {
    assert.strictEqual(typeof H[name], 'function', `window.MonthCalendarHelper.${name} phải có`);
    assert.strictEqual(typeof HNode[name], 'function', `module.exports.${name} phải có`);
  });
  assert.strictEqual(HNode.getWeekCount(12, 2026), 5, 'Bản require() phải cho cùng kết quả');
  assert.deepStrictEqual(HNode.HOLIDAYS, H.HOLIDAYS, 'Bảng ngày lễ phải giống nhau');
});

runTest('8.2: month_calendar.js không đọc DOM, localStorage, mạng hay thời gian hiện tại', () => {
  // Chỉ xét MÃ THỰC THI: chú thích có quyền nhắc tên "localStorage"/"Date.now"
  // để giải thích rằng module này KHÔNG dùng chúng.
  const code = SRC
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^[ \t]*\/\/.*$/gm, ' ')
    .replace(/[ \t]+\/\/[^'"`\r\n]*$/gm, ' ');
  assert.ok(/getWeekCount\(arg1, arg2\)/.test(code),
    'Bộ lọc chú thích phải giữ nguyên mã thực thi (kiểm tra lại cách lọc)');
  ['localStorage', 'sessionStorage', 'document.', 'fetch(', 'XMLHttpRequest',
    'Date.now', 'new Date()'].forEach(bad => {
    assert.ok(!code.includes(bad),
      `month_calendar.js phải là module thuần: mã không được chứa "${bad}"`);
  });
});

runTest('8.3: Không còn chỗ nào ghim cứng "4 tuần" hay hình dạng { 1,2,3,4 }', () => {
  assert.ok(!/\{\s*1:\s*\[\]\s*,\s*2:\s*\[\]\s*,\s*3:\s*\[\]\s*,\s*4:\s*\[\]\s*\}/.test(SRC),
    'Không được còn literal { 1: [], 2: [], 3: [], 4: [] } — phải dựng từ N');
  assert.ok(!/w\s*<=\s*4\b/.test(SRC), 'Không được còn vòng lặp ghim cứng w <= 4');
  assert.ok(/getWeekCount/.test(SRC), 'Phải có getWeekCount — cửa duy nhất cho số tuần');
  assert.ok(/Math\.min\(weeks\.length - 1/.test(SRC),
    'getShiftDate phải kẹp theo weeks.length, không phải Math.min(3, ...)');
});

// ===========================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests / (totalTests || 1)) * 100)}%)`);
console.log('================================================================\n');

if (passedTests !== totalTests) process.exit(1);
