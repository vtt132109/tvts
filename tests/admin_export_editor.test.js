/**
 * ============================================================================
 * AUTOMATED TEST SUITE: BẢNG XUẤT & BẢNG CA RẢNH CTV THEO ĐÚNG KỲ
 * ============================================================================
 * Khoá lại bốn lỗi của bảng điều hành sau thay đổi tháng 4|5 tuần:
 *
 *  1. Nút "Copy (Ctrl+V)" nhanh của bảng HCM-UTE đọc ô "Ngày Bắt Đầu" mà chỉ
 *     hộp thoại mới điền -> giá trị gốc 2026-07-01 (hoặc đầu kỳ trước) làm cả
 *     tờ thành "Không thuộc kỳ", không một cái tên nào.
 *  2. CSV một tuần in hai ca 01/01 (ngày lễ) thành ca trống cần 2 người.
 *  3. Bảng ca rảnh trong hồ sơ CTV bị cache theo SỐ TUẦN: mọi tháng 4 tuần
 *     hiện ngày của 10/2026; nhảy 12/2026 -> 04/2027 giữ ô 01/01 bị vô hiệu.
 *  4. Lưu hồ sơ CTV khi đang xem tháng 4 tuần xoá ca rảnh tuần 5 của tháng
 *     đăng ký 5 tuần.
 *
 * Dữ liệu trong file này là GIẢ (tên và MSSV bịa). Không có lệnh mạng nào.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

// 1. Môi trường giả lập ------------------------------------------------------
class MockStorage {
  constructor() { this.store = {}; }
  getItem(k) { return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null; }
  setItem(k, v) { this.store[k] = String(v); }
  removeItem(k) { delete this.store[k]; }
  clear() { this.store = {}; }
}

const LS = new MockStorage();
const SS = new MockStorage();
const els = {};

function mockEl(id = '', tag = 'div') {
  const e = {
    id, tagName: tag.toUpperCase(), style: {}, dataset: {}, attrs: {},
    classList: {
      _c: new Set(),
      add(c) { this._c.add(c); }, remove(c) { this._c.delete(c); },
      contains(c) { return this._c.has(c); },
      toggle(c, f) { if (f === undefined) f = !this._c.has(c); if (f) this._c.add(c); else this._c.delete(c); return f; }
    },
    value: '', textContent: '', innerHTML: '', checked: false, disabled: false, listeners: {},
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
    dispatchEvent(ev) { (this.listeners[ev.type || ev] || []).forEach(fn => fn(ev)); },
    appendChild(c) { return c; }, removeChild(c) { return c; }, remove() {},
    contains() { return true; },
    querySelector() { return null; }, querySelectorAll() { return []; }, closest() { return null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    focus() {}, scrollIntoView() {}, scrollTo() {},
    click() { (this.listeners.click || []).forEach(fn => fn({ type: 'click', target: this })); }
  };
  if (id) els[id] = e;
  return e;
}

const weekButtons = [1, 2, 3, 4, 5].map((w) => {
  const btn = mockEl(`btn-admin-week-${w}`, 'button');
  btn.setAttribute('data-week', String(w));
  if (w === 5) btn.setAttribute('hidden', '');
  return btn;
});
mockEl('admin-week-selector');
mockEl('weekly-availability-editor');
mockEl('student-shift-summary');
// Giá trị gốc của ô ngày trong admin.html (export-start-date value="2026-07-01").
mockEl('export-start-date', 'input').value = '2026-07-01';
mockEl('export-range-select', 'select').value = '30days_month';

// Bắt nội dung của file CSV được tải xuống.
const blobs = [];
global.Blob = class {
  constructor(parts) { this.parts = parts || []; this.size = 0; blobs.push(this); }
};

global.localStorage = LS;
global.sessionStorage = SS;
global.confirm = () => true;
global.prompt = (m, d) => d;
global.alert = () => {};
global.URL = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
global.Event = class { constructor(t) { this.type = t; } };
global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } };
global.FileReader = class { readAsText() {} };
global.setInterval = () => 1;
global.clearInterval = () => {};

global.window = {
  __TVTS_AUTH_TEST__: true,
  addEventListener: () => {}, dispatchEvent: () => {},
  matchMedia: () => ({ matches: false }),
  localStorage: LS, sessionStorage: SS,
  confirm: global.confirm, prompt: global.prompt, alert: global.alert,
  setInterval: () => 1, clearInterval: () => {}, scrollY: 0, print() {},
  requestAnimationFrame: (cb) => { cb(); return 1; },
  location: { href: '' }
};

let fakeCheckboxes = null;
global.document = {
  readyState: 'complete',
  documentElement: mockEl('html', 'html'),
  body: mockEl('body', 'body'),
  getElementById: (id) => els[id] || mockEl(id),
  querySelector: () => null,
  querySelectorAll: (sel) => {
    if (typeof sel === 'string' && sel.indexOf('#admin-week-selector') === 0) return weekButtons;
    if (sel === '.admin-slot-cb' && fakeCheckboxes) return fakeCheckboxes;
    return [];
  },
  createElement: (t) => mockEl('', t),
  addEventListener: () => {}
};

// 2. Dữ liệu GIẢ -------------------------------------------------------------
const FAKE_STUDENTS = [
  {
    id: 'g_1', studentId: '9800001', fullName: 'Tran Thi Gia Dinh', role: 'old', phone: '0900000001',
    availableShifts: ['T2_S', 'T4_C'],
    monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: ['T4_C'], 4: [], 5: ['T2_S', 'T4_C'] }
  }
];

function seed(month, year, availabilityKey) {
  LS.clear();
  SS.clear();
  LS.setItem('ts_scheduler_students', JSON.stringify(FAKE_STUDENTS));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month, year }));
  LS.setItem('ts_scheduler_availability_month_v1',
    availabilityKey || `${year}-${String(month).padStart(2, '0')}`);
  LS.setItem('ts_scheduler_admin_users', JSON.stringify([
    { id: 'u1', username: 'admin', fullName: 'TB Gia Lap', role: 'admin', password: 'x', pin: '1234' }
  ]));
  SS.setItem('ts_admin_authenticated', 'true');
  SS.setItem('ts_admin_user_data', JSON.stringify({ id: 'u1', username: 'admin', fullName: 'TB Gia Lap', role: 'admin' }));
}

seed(10, 2026);

require(path.join(ROOT, 'js', 'month_calendar.js'));
require(path.join(ROOT, 'js', 'scheduler.js'));
require(path.join(ROOT, 'js', 'common.js'));
require(path.join(ROOT, 'js', 'audit.js'));
require(path.join(ROOT, 'js', 'store.js'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'payroll_events.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'web_backup.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8'));

const H = global.window.adminTestHelper;
const CAL = global.window.MonthCalendarHelper;
assert.ok(H, 'admin.js phải export window.adminTestHelper');
assert.ok(CAL, 'month_calendar.js phải export window.MonthCalendarHelper');

// 3. Test runner -------------------------------------------------------------
let passed = 0;
let total = 0;

function runTest(name, fn) {
  total++;
  try {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ [FAIL] ${name}: ${err.message}`);
    console.error(err.stack);
  }
}

function group(title) {
  console.log(`\n▶ ${title}`);
}

function fakeSchedule(month, year, weekCount) {
  const calendar = CAL.getMonthWeeks(month, year);
  const weeks = [];
  for (let w = 1; w <= weekCount; w++) {
    const cal = calendar[w - 1] || null;
    const closed = cal ? CAL.getHolidayShiftIds(cal) : [];
    const scheduleTable = {};
    global.window.SchedulerEngine.SHIFTS.forEach((shift) => {
      const isClosed = closed.indexOf(shift.id) !== -1;
      scheduleTable[shift.id] = {
        shiftId: shift.id, shiftInfo: shift, capacity: isClosed ? 0 : 2,
        oldMember: null, newMember: null, thirdMember: null,
        status: isClosed ? 'closed' : 'empty', manuallyEdited: false
      };
    });
    scheduleTable.T2_S.oldMember = { id: `w${w}`, fullName: `Nguoi Tuan ${w}`, studentId: `98010${w}` };
    weeks.push({ weekNumber: w, month, year, scheduleTable, calendarInfo: cal });
  }
  return { month, year, totalWeeks: weekCount, weeks, calendarWeeks: calendar };
}

function seedMonth(month, year, availabilityKey) {
  seed(month, year, availabilityKey);
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const sched = fakeSchedule(month, year, CAL.getWeekCount(month, year));
  LS.setItem('ts_scheduler_month_result', JSON.stringify(sched));
  LS.setItem('ts_scheduler_all_months_v1', JSON.stringify({ [key]: sched }));
  H.loadData();
  H.updateMonthNavigatorUI();
}

/** Ô tick giả dựng từ chính HTML của bảng ca rảnh (id + disabled). */
function checkboxesFromEditorHtml() {
  const html = els['weekly-availability-editor'].innerHTML;
  const list = [];
  const re = /<input type="checkbox" id="admin-cb-w(\d+)-(T\d_[SC])"[^>]*>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    list.push({
      id: `admin-cb-w${m[1]}-${m[2]}`, value: m[2], dataset: { week: m[1] },
      checked: false, disabled: / disabled[ >]/.test(m[0])
    });
  }
  return list;
}

console.log('================================================================');
console.log('📤 BẮT ĐẦU KIỂM THỬ - BẢNG XUẤT & BẢNG CA RẢNH CTV THEO ĐÚNG KỲ');
console.log('================================================================');

// ============================================================================
group('GROUP 1: NÚT SAO CHÉP NHANH HCM-UTE KHÔNG MỞ HỘP THOẠI');
// ============================================================================

runTest('1.1: Ô ngày còn giá trị gốc 2026-07-01 -> vẫn xuất đúng kỳ 12/2026, có tên', () => {
  seedMonth(12, 2026);
  els['export-start-date'].value = '2026-07-01';
  els['export-range-select'].value = '30days_month';
  const rows = H.generateUteExportData(); // KHÔNG gọi openExcelModal
  assert.strictEqual(rows.length, 33, `Phải có 33 dòng, thực tế ${rows.length}`);
  assert.strictEqual(rows[0].dateStr, '30/11/2026', `Dòng đầu phải là 30/11/2026, thực tế ${rows[0].dateStr}`);
  assert.strictEqual(rows.filter(r => r.outOfRange).length, 0, 'Không dòng nào được "Không thuộc kỳ"');
  assert.ok(rows.filter(r => /Nguoi Tuan/.test(r.morningText)).length >= 5,
    'Mỗi thứ 2 của 5 tuần phải có tên người trực');
});

runTest('1.2: Đổi tháng mà không mở lại hộp thoại -> xuất theo kỳ MỚI', () => {
  seedMonth(12, 2026);
  H.openExcelModal();
  assert.strictEqual(els['export-start-date'].value, '2026-11-30', 'Tiền đề: hộp thoại điền 30/11');
  seedMonth(1, 2027);
  // Mô phỏng ô ngày vẫn giữ đầu kỳ cũ (trường hợp UI chưa kịp đồng bộ).
  els['export-start-date'].value = '2026-11-30';
  const rows = H.generateUteExportData();
  assert.strictEqual(rows[0].dateStr, '04/01/2027', `Kỳ 01/2027 bắt đầu 04/01, thực tế ${rows[0].dateStr}`);
  assert.strictEqual(rows.filter(r => r.outOfRange).length, 0, 'Không dòng nào ngoài kỳ');
});

runTest('1.3: updateMonthNavigatorUI kéo ô ngày về đầu kỳ đang xem', () => {
  seedMonth(12, 2026);
  els['export-start-date'].value = '2026-07-01';
  H.updateMonthNavigatorUI();
  assert.strictEqual(els['export-start-date'].value, '2026-11-30',
    `Ô ngày phải về 30/11/2026, thực tế "${els['export-start-date'].value}"`);
  // Ngày tự chọn NẰM TRONG kỳ thì được giữ.
  els['export-start-date'].value = '2026-12-07';
  H.updateMonthNavigatorUI();
  assert.strictEqual(els['export-start-date'].value, '2026-12-07', 'Ngày trong kỳ phải được giữ');
  const rows = H.generateUteExportData();
  assert.strictEqual(rows[0].dateStr, '07/12/2026', 'Ngày bắt đầu tự chọn trong kỳ vẫn có hiệu lực');
});

runTest('1.4: Phạm vi "Tuần 5" còn sót ở kỳ 4 tuần -> xuất trọn kỳ, không ra 5 ngày ngoài kỳ', () => {
  seedMonth(11, 2026);
  els['export-start-date'].value = '2026-11-02';
  els['export-range-select'].value = '5days_w5';
  const rows = H.generateUteExportData();
  const span = H.getExportMonthSpan();
  assert.strictEqual(rows.length, span.dayCount, `Phải xuất trọn kỳ (${span.dayCount} ngày), thực tế ${rows.length}`);
  assert.strictEqual(rows.filter(r => r.outOfRange).length, 0, 'Không dòng nào ngoài kỳ');
  els['export-range-select'].value = '30days_month';
});

runTest('1.5: Gõ ngày ngoài kỳ vào ô ngày -> ô nhập được kéo về đầu kỳ, khớp bảng xuất', () => {
  seedMonth(12, 2026);
  const input = els['export-start-date'];
  assert.ok((input.listeners.change || []).length > 0, 'Tiền đề: ô ngày có listener "change"');
  const span = H.getExportMonthSpan();
  input.value = '2026-11-23'; // tuần trước kỳ 12/2026
  input.dispatchEvent(new global.Event('change'));
  assert.strictEqual(input.value, span.startIso,
    `Ô ngày phải về ${span.startIso}, thực tế "${input.value}"`);
  const rows = H.generateUteExportData();
  assert.strictEqual(rows[0].dateStr, '30/11/2026', 'Bảng xuất bắt đầu đúng ngày ô nhập đang hiện');
  // Ngày trong kỳ: giữ nguyên.
  input.value = '2026-12-14';
  input.dispatchEvent(new global.Event('change'));
  assert.strictEqual(input.value, '2026-12-14', 'Ngày trong kỳ phải được giữ');
  assert.strictEqual(H.generateUteExportData()[0].dateStr, '14/12/2026', 'Bảng xuất theo ngày trong kỳ');
});

// ============================================================================
group('GROUP 2: CSV MỘT TUẦN GHI "NGHỈ LỄ" CHO CA 01/01');
// ============================================================================

function exportCsvText() {
  blobs.length = 0;
  els['btn-export-csv'].click();
  assert.ok(blobs.length > 0, 'Bấm CSV phải tạo file');
  return blobs[blobs.length - 1].parts.join('');
}

runTest('2.1: Tuần 5 của 12/2026: hai ca thứ 6 ghi Nghỉ lễ, mức nền 0', () => {
  seedMonth(12, 2026);
  H.switchAdminWeek(5);
  const csv = exportCsvText();
  const lines = csv.replace(/^﻿/, '').split('\r\n').filter(Boolean);
  assert.strictEqual(lines.length, 11, `1 dòng tiêu đề + 10 ca, thực tế ${lines.length}`);
  const fridays = lines.slice(1).filter(l => l.split(',')[1] === '"Thứ 6"');
  assert.strictEqual(fridays.length, 2, `Phải có 2 dòng thứ 6, thực tế ${fridays.length}`);
  fridays.forEach((line) => {
    const cols = line.split(',');
    assert.ok(cols[4].includes(CAL.HOLIDAY_LABEL), `Cột người trực 1 phải ghi Nghỉ lễ: ${line}`);
    assert.ok(cols[6].includes(CAL.HOLIDAY_LABEL), `Cột người trực 2 phải ghi Nghỉ lễ: ${line}`);
    assert.strictEqual(cols[10], '"0"', `Mức nền phải là 0: ${line}`);
    assert.ok(cols[11].includes(CAL.HOLIDAY_LABEL), `Trạng thái phải ghi Nghỉ lễ: ${line}`);
    assert.ok(!/Chưa có|Trống ca/.test(line), `Không được ghi như ca trống: ${line}`);
  });
  // Ca thường của tuần 5 vẫn xuất như cũ.
  assert.ok(lines[1].includes('Nguoi Tuan 5'), 'T2 sáng tuần 5 vẫn mang người trực');
});

runTest('2.2: Tuần không có ngày lễ không có dòng Nghỉ lễ', () => {
  seedMonth(12, 2026);
  H.switchAdminWeek(4);
  const csv = exportCsvText();
  assert.ok(!csv.includes(CAL.HOLIDAY_LABEL), 'Tuần 4 (21/12-25/12) không có ngày lễ');
});

// ============================================================================
group('GROUP 3: BẢNG CA RẢNH CTV DỰNG LẠI THEO LỊCH CỦA THÁNG');
// ============================================================================

function editorHtml() { return els['weekly-availability-editor'].innerHTML; }

runTest('3.1: 01/2027 -> 02/2027 (cùng 4 tuần): tiêu đề thẻ đổi sang ngày tháng 2', () => {
  seedMonth(1, 2027);
  H.buildWeeklyAvailabilityEditor();
  assert.ok(editorHtml().includes('04/01'), 'Tháng 01/2027 phải ghi 04/01');
  assert.ok(!editorHtml().includes('05/10'), 'Không được còn ngày của 10/2026');
  seedMonth(2, 2027);
  H.buildWeeklyAvailabilityEditor();
  assert.ok(editorHtml().includes('01/02'), 'Tháng 02/2027 phải ghi 01/02');
  assert.ok(!editorHtml().includes('04/01'), 'Không được còn ngày của 01/2027');
});

runTest('3.2: 12/2026 -> 04/2027 (cùng 5 tuần): ô 01/01 không còn bị vô hiệu', () => {
  seedMonth(12, 2026);
  H.buildWeeklyAvailabilityEditor();
  assert.ok(/id="admin-cb-w5-T6_S"[^>]*disabled/.test(editorHtml()), 'Tiền đề: 01/01 bị vô hiệu');
  seedMonth(4, 2027);
  H.buildWeeklyAvailabilityEditor();
  const html = editorHtml();
  assert.ok(html.includes('29/03'), 'Tháng 04/2027 bắt đầu 29/03');
  assert.ok(!html.includes('28/12'), 'Không được còn ngày của 12/2026');
  assert.strictEqual((html.match(/ disabled /g) || []).length, 0, 'Tháng 04/2027 không có ô nào bị vô hiệu');
});

runTest('3.3: 04/2027 -> 12/2026: ô 01/01 bị vô hiệu trở lại', () => {
  seedMonth(11, 2026);
  H.buildWeeklyAvailabilityEditor(); // 4 thẻ: buộc lần dựng kế tiếp là của 04/2027
  seedMonth(4, 2027);
  H.buildWeeklyAvailabilityEditor();
  assert.ok(editorHtml().includes('29/03'), 'Tiền đề: đang là bảng của 04/2027');
  seedMonth(12, 2026);
  H.buildWeeklyAvailabilityEditor();
  assert.ok(/id="admin-cb-w5-T6_S"[^>]*disabled/.test(editorHtml()), '01/01 phải bị vô hiệu ở 12/2026');
  assert.ok(/id="admin-cb-w5-T6_C"[^>]*disabled/.test(editorHtml()), '01/01 chiều phải bị vô hiệu');
});

// ============================================================================
group('GROUP 4: LƯU HỒ SƠ CTV KHI ĐANG XEM THÁNG KHÁC THÁNG ĐĂNG KÝ');
// ============================================================================

runTest('4.1: Xem 11/2026, đăng ký 12/2026: bảng ca rảnh có 5 thẻ theo ngày tháng 12', () => {
  seedMonth(11, 2026, '2026-12');
  H.buildWeeklyAvailabilityEditor();
  const html = editorHtml();
  assert.strictEqual((html.match(/class="week-slot-card"/g) || []).length, 5, 'Phải có 5 thẻ của tháng 12');
  assert.ok(html.includes('30/11') && html.includes('28/12'), 'Thẻ phải ghi ngày của kỳ 12/2026');
  assert.ok(!html.includes('02/11'), 'Không được ghi ngày của 11/2026');
  H.updateStudentModalShiftSummary();
  assert.ok(/^Tháng 12\/2026: .*đang xem 11\/2026/.test(els['student-shift-summary'].textContent),
    `Dòng tổng phải nói ca rảnh là của 12/2026, thực tế "${els['student-shift-summary'].textContent}"`);
});

runTest('4.2: Sửa SĐT rồi Lưu khi đang xem 11/2026 KHÔNG xoá ca rảnh tuần 5', () => {
  seedMonth(11, 2026, '2026-12');
  H.buildWeeklyAvailabilityEditor();
  fakeCheckboxes = checkboxesFromEditorHtml();
  try {
    global.window.adminEditStudent('g_1');
    els['admin-input-phone'].value = '0900000009';
    els['admin-student-form'].dispatchEvent({ type: 'submit', preventDefault() {} });
  } finally {
    fakeCheckboxes = null;
  }
  const saved = JSON.parse(LS.getItem('ts_scheduler_students')).find(s => s.id === 'g_1');
  assert.strictEqual(saved.phone, '0900000009', 'Tiền đề: đã lưu SĐT mới');
  assert.deepStrictEqual(Object.keys(saved.monthlyAvailableShifts).sort(), ['1', '2', '3', '4', '5'],
    'Phải giữ đủ 5 tuần của tháng đăng ký');
  assert.deepStrictEqual(saved.monthlyAvailableShifts[5].slice().sort(), ['T2_S', 'T4_C'],
    'Ca rảnh tuần 5 (28/12-31/12) phải còn nguyên');
  assert.deepStrictEqual(saved.monthlyAvailableShifts[1], ['T2_S'], 'Tuần 1 giữ nguyên');
});

runTest('4.3: Cùng tháng đăng ký và tháng xem: khung vẫn theo tháng đang xem', () => {
  seedMonth(11, 2026);
  H.buildWeeklyAvailabilityEditor();
  fakeCheckboxes = checkboxesFromEditorHtml();
  try {
    const weekly = H.collectWeeklyShiftsFromCheckboxes();
    assert.deepStrictEqual(Object.keys(weekly).sort(), ['1', '2', '3', '4'], 'Tháng 11/2026 có 4 tuần');
  } finally {
    fakeCheckboxes = null;
  }
  assert.ok(/^Tháng 11\/2026: /.test(els['student-shift-summary'].textContent), 'Dòng tổng ghi tháng 11/2026');
});

// -----------------------------------------------------------------------------
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passed}/${total} TESTS ĐẠT CHUẨN (${Math.round(passed / (total || 1) * 100)}%)`);
console.log('================================================================\n');

if (passed === total) {
  console.log('🎉 BẢNG XUẤT & BẢNG CA RẢNH CTV ĐÃ THEO ĐÚNG KỲ!');
  process.exit(0);
} else {
  console.error(`⚠️ CÓ ${total - passed} TEST THẤT BẠI`);
  process.exit(1);
}
