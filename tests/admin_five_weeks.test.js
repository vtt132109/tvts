/**
 * ============================================================================
 * AUTOMATED TEST SUITE: BẢNG ĐIỀU HÀNH VỚI THÁNG 5 TUẦN & NGÀY NGHỈ LỄ
 * ============================================================================
 * Từ 12/2026, một tuần T2–T6 thuộc tháng chứa ngày THỨ NĂM của nó, nên một
 * tháng có 4 HOẶC 5 tuần (12/2026 = 30/11 → 01/01/2027, tuần 5 có ngày lễ
 * 01/01). Bộ test này khoá lại phần QUẢN TRỊ của thay đổi đó:
 *
 *  1. Số tuần luôn đi qua MonthCalendarHelper.getWeekCount, không ghim 4.
 *  2. ensureBlankMonthSchedule dựng N tuần và KHÔNG BAO GIỜ cắt bớt tuần
 *     (bản cũ `slice(0, 4)`: chỉ mở hộp thoại gán tay là tuần 5 bị xoá, rồi
 *     saveSchedule ghi luôn bản đã mất dữ liệu).
 *  3. Chuyển kỳ một lần (D4): tháng 12/2026 đã lưu theo quy tắc 4 tuần được
 *     dựng lại thành 5 tuần, ca "gán tay" được dời theo NGÀY THẬT, chạy hai
 *     lần không đổi gì, và tháng trước mốc (11/2026) không bị đụng tới.
 *  4. Nút "Tuần 5", bảng ca rảnh, bảng Thống Kê Số Ca, lưới Toàn Cảnh 1 Tháng
 *     và các bản xuất đều theo N.
 *  5. Ngày nghỉ lễ: ô tick bị vô hiệu + ghi "Nghỉ lễ", ô ca không bấm được,
 *     bảng xuất ghi rõ "Nghỉ lễ".
 *
 * Dữ liệu trong file này là GIẢ (tên và MSSV bịa).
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

// Năm nút chọn tuần phải tồn tại TRƯỚC khi nạp admin.js (nút Tuần 5 nằm sẵn
// trong admin.html và chỉ được bỏ `hidden` ở tháng 5 tuần).
const weekButtons = [1, 2, 3, 4, 5].map((w) => {
  const btn = mockEl(`btn-admin-week-${w}`, 'button');
  btn.setAttribute('data-week', String(w));
  if (w === 5) btn.setAttribute('hidden', '');
  return btn;
});
mockEl('admin-week-selector');
mockEl('weekly-availability-editor');
mockEl('student-shift-summary');
mockEl('admin-timetable-grid');
mockEl('admin-master-month-container');
mockEl('master-nav-chips');
mockEl('fairness-list-old');
mockEl('count-filled-shifts');
mockEl('sticky-stat-filled');

global.localStorage = LS;
global.sessionStorage = SS;
global.confirm = () => true;
global.prompt = (m, d) => d;
global.alert = () => {};
global.Blob = class { constructor() { this.size = 0; } };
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

global.document = {
  readyState: 'complete',
  documentElement: mockEl('html', 'html'),
  body: mockEl('body', 'body'),
  getElementById: (id) => els[id] || mockEl(id),
  querySelector: () => null,
  querySelectorAll: (sel) => {
    if (typeof sel === 'string' && sel.indexOf('#admin-week-selector') === 0) return weekButtons;
    return [];
  },
  createElement: (t) => mockEl('', t),
  addEventListener: () => {}
};

// 2. Dữ liệu GIẢ -------------------------------------------------------------
const FAKE_STUDENTS = [
  {
    id: 'f_1', studentId: '9900001', fullName: 'Le Thi Gia Lap', role: 'old',
    availableShifts: ['T2_S', 'T3_C'],
    monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: ['T3_C'], 4: [], 5: ['T2_S'] }
  },
  {
    id: 'f_2', studentId: '9900002', fullName: 'Pham Van Bia Dat', role: 'new',
    availableShifts: ['T2_S'],
    monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: ['T2_S'], 5: ['T2_S'] }
  }
];

function seed(month, year) {
  LS.clear();
  SS.clear();
  LS.setItem('ts_scheduler_students', JSON.stringify(FAKE_STUDENTS));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month, year }));
  LS.setItem('ts_scheduler_availability_month_v1', `${year}-${String(month).padStart(2, '0')}`);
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

const adminJs = fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8');
const adminHtml = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');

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

/** Lịch tháng GIẢ theo đúng số tuần truyền vào, mọi ô trống. */
function fakeSchedule(month, year, weekCount, options) {
  const opts = options || {};
  const weeks = [];
  for (let w = 1; w <= weekCount; w++) {
    const scheduleTable = {};
    global.window.SchedulerEngine.SHIFTS.forEach((shift) => {
      scheduleTable[shift.id] = {
        shiftId: shift.id, shiftInfo: shift, capacity: 2,
        oldMember: null, newMember: null, thirdMember: null,
        status: 'empty', manuallyEdited: false
      };
    });
    const week = { weekNumber: w, month, year, scheduleTable };
    if (opts.calendar) week.calendarInfo = opts.calendar[w - 1] || null;
    weeks.push(week);
  }
  const sched = { month, year, totalWeeks: weekCount, weeks };
  if (opts.calendar) sched.calendarWeeks = opts.calendar;
  return sched;
}

/** Nạp một tháng vào storage như khi mở lại trang. */
function seedMonth(month, year, schedule, manualSlots) {
  seed(month, year);
  const key = `${year}-${String(month).padStart(2, '0')}`;
  if (schedule) {
    LS.setItem('ts_scheduler_month_result', JSON.stringify(schedule));
    LS.setItem('ts_scheduler_all_months_v1', JSON.stringify({ [key]: schedule }));
  }
  if (manualSlots) {
    LS.setItem('ts_scheduler_manual_slots', JSON.stringify({ [key]: manualSlots }));
  }
}

function manualMap() {
  return JSON.parse(LS.getItem('ts_scheduler_manual_slots') || '{}');
}

console.log('================================================================');
console.log('🗓️  BẮT ĐẦU KIỂM THỬ - QUẢN TRỊ THÁNG 5 TUẦN & NGÀY NGHỈ LỄ');
console.log('================================================================');

// ============================================================================
group('GROUP 1: SỐ TUẦN LUÔN LẤY TỪ HELPER, KHÔNG GHIM 4');
// ============================================================================

runTest('1.1: getWeekCount của admin đi qua MonthCalendarHelper (4 / 5 / 4)', () => {
  assert.strictEqual(H.getWeekCount(10, 2026), 4, '10/2026 giữ quy tắc cũ: 4 tuần');
  assert.strictEqual(H.getWeekCount(11, 2026), 4, '11/2026: 4 tuần');
  assert.strictEqual(H.getWeekCount(12, 2026), 5, '12/2026: 5 tuần (30/11 → 01/01)');
  assert.strictEqual(H.getWeekCount(1, 2027), 4, '01/2027: 4 tuần');
  assert.strictEqual(H.getWeekCount(4, 2027), 5, '04/2027: 5 tuần');
});

runTest('1.2: Lịch đã lưu là nguồn sự thật cho SỐ TUẦN của chính nó', () => {
  // Tháng 10/2026 đã chốt 4 tuần: dù helper có đổi quy tắc thì vẫn là 4.
  seedMonth(10, 2026, fakeSchedule(10, 2026, 4));
  H.loadData();
  assert.strictEqual(H.getCurrentWeekCount(), 4, 'Tháng đã chốt 4 tuần phải vẫn là 4');

  seedMonth(12, 2026, fakeSchedule(12, 2026, 5));
  H.loadData();
  assert.strictEqual(H.getCurrentWeekCount(), 5, 'Tháng 12/2026 đã lưu 5 tuần');
});

runTest('1.3: Mẫu số "X/N ca" là số ca PHẢI LẤP, đã trừ ngày lễ', () => {
  // 12/2026 có 5 tuần × 10 = 50 ô, nhưng Thứ Sáu 01/01/2027 là ngày lễ nên
  // T6_S và T6_C của tuần 5 đóng (capacity 0) và KHÔNG BAO GIỜ lấp được.
  // Nếu mẫu số là 50 thì tháng xếp đủ người vẫn hiện "48/50 ca" — trông như
  // thiếu 2 ca trong khi không thiếu gì. Mẫu số phải khớp
  // `totalShiftsInMonth` của js/scheduler.js, cũng đã trừ ngày lễ (48).
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5));
  H.loadData();
  assert.strictEqual(H.getMonthShiftTotal(), 48, 'Tháng 5 tuần trừ 2 ca nghỉ lễ = 48 ca');
  H.renderSummary();
  assert.ok(/\/48 ca$/.test(els['count-filled-shifts'].textContent),
    `KPI phải ghi "/48 ca", thực tế: ${els['count-filled-shifts'].textContent}`);

  // Tháng không có ngày lễ thì mẫu số vẫn đúng bằng số tuần × 10.
  seedMonth(11, 2026, fakeSchedule(11, 2026, 4));
  H.loadData();
  assert.strictEqual(H.getMonthShiftTotal(), 40, 'Tháng 4 tuần, không ngày lễ = 40 ca');
});

runTest('1.4: Không còn chỗ nào ghim "/40 ca" hay totalWeeks: 4 trong admin.js', () => {
  // Tách theo /\r?\n/: trong JS, `.` KHÔNG khớp \r, nên nếu còn \r ở cuối dòng
  // thì regex bỏ comment không khớp gì cả và phép quét thành vô nghĩa.
  const codeOnly = adminJs
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map(l => l.replace(/(^|[^:])\/\/.*$/, '$1'))
    .join('\n');
  assert.ok(!/\/40 ca/.test(codeOnly), 'Không được ghim mẫu số 40 ca');
  assert.ok(!/totalWeeks:\s*4\b/.test(codeOnly), 'Không được ghi cứng totalWeeks: 4');
  assert.ok(!/weeks\.slice\(0,\s*4\)/.test(codeOnly),
    'Không được cắt mảng tuần về 4 — đó là đường làm mất tuần 5');
});

// ============================================================================
group('GROUP 2: ensureBlankMonthSchedule DỰNG N TUẦN VÀ KHÔNG CẮT BỚT');
// ============================================================================

runTest('2.1: Tháng 12/2026 chưa có lịch -> dựng đúng 5 tuần × 10 ca', () => {
  seed(12, 2026);
  H.loadData();
  const sched = H.ensureBlankMonthSchedule();
  assert.strictEqual(sched.weeks.length, 5, 'Phải có 5 tuần');
  assert.strictEqual(sched.totalWeeks, 5, 'totalWeeks phải khớp');
  sched.weeks.forEach((w, i) => {
    assert.strictEqual(w.weekNumber, i + 1, `Tuần ${i + 1} phải mang weekNumber đúng`);
    assert.strictEqual(Object.keys(w.scheduleTable).length, 10, `Tuần ${i + 1} phải có 10 ô ca`);
  });
});

runTest('2.2: Gọi lại ensureBlankMonthSchedule KHÔNG được cắt tuần 5', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5));
  H.loadData();
  const before = H.getState().monthSchedule.weeks.length;
  assert.strictEqual(before, 5, 'Tiền đề: đã có 5 tuần');
  H.ensureBlankMonthSchedule();
  assert.strictEqual(H.getState().monthSchedule.weeks.length, 5,
    'Tuần 5 bị cắt mất — đây đúng là bug slice(0, 4) cũ');
});

runTest('2.3: Mở hộp thoại gán tay ở TUẦN 5 không làm mất tuần 5', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5));
  H.loadData();
  global.window.adminOpenReassignModal('T2_S', 'old', 5);
  const st = H.getState();
  assert.strictEqual(st.monthSchedule.weeks.length, 5, 'Vẫn phải còn 5 tuần');
  assert.strictEqual(st.reassignModalData.weekNumber, 5, 'Hộp thoại phải nhắm đúng tuần 5');
  const saved = JSON.parse(LS.getItem('ts_scheduler_month_result') || 'null');
  if (saved) {
    assert.strictEqual(saved.weeks.length, 5, 'Bản đã lưu cũng phải còn 5 tuần');
  }
});

runTest('2.4: Tuần vượt số tuần của tháng bị từ chối, không rơi vào tuần khác', () => {
  seedMonth(11, 2026, fakeSchedule(11, 2026, 4));
  H.loadData();
  // Mở một tuần hợp lệ trước, để thấy rõ yêu cầu tuần 5 KHÔNG ghi đè được nó.
  global.window.adminOpenReassignModal('T2_S', 'old', 2);
  assert.strictEqual(H.getState().reassignModalData.weekNumber, 2, 'Tiền đề: đang ở tuần 2');

  global.window.adminOpenReassignModal('T2_S', 'old', 5);
  const st = H.getState();
  assert.strictEqual(st.reassignModalData.weekNumber, 2,
    'Tháng 4 tuần không được mở hộp thoại cho tuần 5');
  assert.strictEqual(st.monthSchedule.weeks.length, 4, 'Không được tự dựng thêm tuần');
});

// ============================================================================
group('GROUP 3: CHUYỂN KỲ MỘT LẦN 4 -> 5 TUẦN (D4)');
// ============================================================================

runTest('3.1: Tháng 12/2026 lưu 4 tuần -> dựng lại 5 tuần khi mở admin', () => {
  const legacy = fakeSchedule(12, 2026, 4, { calendar: CAL.getLegacyMonthWeeks(12, 2026) });
  seedMonth(12, 2026, legacy);
  H.loadData();

  const st = H.getState();
  assert.strictEqual(st.monthSchedule.weeks.length, 5,
    `Phải dựng lại thành 5 tuần, thực tế ${st.monthSchedule.weeks.length}`);
  const weeks = CAL.getStoredWeeks(st.monthSchedule);
  assert.strictEqual(weeks.length, 5, 'Lịch mới phải mang calendarWeeks 5 tuần');
  assert.strictEqual(weeks[0].startDateStr, '30/11', 'Tuần 1 bắt đầu 30/11');
  assert.strictEqual(weeks[4].endFullDate, '2027-01-01', 'Tuần 5 kết thúc 01/01/2027');
  // Khung vừa dựng lại phải được bù đủ ô trống để gán tay được ngay.
  assert.strictEqual(Object.keys(st.monthSchedule.weeks[4].scheduleTable).length, 10,
    'Tuần 5 phải có đủ 10 ô ca trống');
});

runTest('3.2: Ca gán tay được dời theo NGÀY THẬT, không theo số tuần', () => {
  // Dưới lịch CŨ, tuần 2 của 12/2026 là 14/12 – 18/12 (tuần 1 = 07/12).
  // Dưới lịch MỚI, 14/12 nằm ở TUẦN 3. Ca gán tay phải đi theo ngày.
  const legacy = fakeSchedule(12, 2026, 4, { calendar: CAL.getLegacyMonthWeeks(12, 2026) });
  seedMonth(12, 2026, legacy, { '2': { T2_S: { oldId: 'f_1', newId: null, thirdId: null, at: 1 } } });
  H.loadData();

  const map = manualMap()['2026-12'] || {};
  assert.ok(!map['2'] || !map['2'].T2_S, 'Khoá tuần cũ phải được dời đi');
  assert.ok(map['3'] && map['3'].T2_S, 'Ca gán tay phải nằm ở tuần 3 của lịch mới');
  assert.strictEqual(map['3'].T2_S.oldId, 'f_1', 'Phải giữ đúng người đã gán tay');
});

runTest('3.3: Chạy lại lần hai KHÔNG đổi gì (idempotent)', () => {
  const legacy = fakeSchedule(12, 2026, 4, { calendar: CAL.getLegacyMonthWeeks(12, 2026) });
  seedMonth(12, 2026, legacy, { '2': { T2_S: { oldId: 'f_1', newId: null, thirdId: null, at: 1 } } });
  H.loadData();
  const manualAfterFirst = LS.getItem('ts_scheduler_manual_slots');
  const calAfterFirst = CAL.getStoredWeeks(H.getState().monthSchedule)
    .map(w => w.startFullDate).join(',');

  const second = H.migrateStoredMonthsToCurrentCalendar();
  assert.strictEqual(second.changed, false, 'Lần hai không được báo có thay đổi');
  assert.deepStrictEqual(second.messages, [], 'Lần hai không được sinh thông báo');

  H.loadData();
  assert.strictEqual(LS.getItem('ts_scheduler_manual_slots'), manualAfterFirst,
    'Sổ tay gán ca không được đổi ở lần mở thứ hai');
  assert.strictEqual(
    CAL.getStoredWeeks(H.getState().monthSchedule).map(w => w.startFullDate).join(','),
    calAfterFirst,
    'Lịch tuần không được dựng lại lần nữa'
  );
  assert.strictEqual(H.getState().monthSchedule.weeks.length, 5, 'Vẫn đúng 5 tuần');
});

runTest('3.4: Tháng TRƯỚC mốc (11/2026) không bị đụng tới', () => {
  const nov = fakeSchedule(11, 2026, 4, { calendar: CAL.getMonthWeeks(11, 2026) });
  seedMonth(11, 2026, nov, { '2': { T2_S: { oldId: 'f_1', newId: null, thirdId: null, at: 1 } } });
  const beforeManual = LS.getItem('ts_scheduler_manual_slots');
  const res = H.migrateStoredMonthsToCurrentCalendar();
  assert.strictEqual(res.changed, false, 'Tháng trước mốc không được coi là cần chuyển kỳ');
  assert.strictEqual(LS.getItem('ts_scheduler_manual_slots'), beforeManual,
    'Sổ tay gán ca của tháng trước mốc phải y nguyên từng ký tự');

  H.loadData();
  assert.strictEqual(H.getState().monthSchedule.weeks.length, 4, '11/2026 vẫn 4 tuần');
  assert.strictEqual(CAL.getStoredWeeks(H.getState().monthSchedule)[0].startDateStr, '02/11',
    'Tuần 1 của 11/2026 vẫn bắt đầu 02/11');
  const map = manualMap()['2026-11'] || {};
  assert.ok(map['2'] && map['2'].T2_S, 'Ca gán tay của tháng cũ phải ở nguyên tuần 2');
});

runTest('3.5: Thông báo chuyển kỳ nói rõ 5 tuần, khoảng ngày và số ca giữ lại', () => {
  const legacy = fakeSchedule(12, 2026, 4, { calendar: CAL.getLegacyMonthWeeks(12, 2026) });
  seedMonth(12, 2026, legacy, { '2': { T2_S: { oldId: 'f_1', newId: null, thirdId: null, at: 1 } } });
  const res = H.migrateStoredMonthsToCurrentCalendar();
  assert.strictEqual(res.changed, true, 'Phải báo có chuyển kỳ');
  const msg = res.messages.join(' ');
  assert.ok(/Tháng 12\/2026/.test(msg), 'Thông báo phải nêu tháng');
  assert.ok(/5 tuần/.test(msg), 'Thông báo phải nêu 5 tuần');
  assert.ok(/30\/11/.test(msg) && /01\/01/.test(msg), 'Thông báo phải nêu khoảng ngày mới');
  assert.ok(/gán tay/.test(msg), 'Thông báo phải nói về ca gán tay được giữ');
});

// ============================================================================
group('GROUP 4: NÚT CHỌN TUẦN 1..N');
// ============================================================================

runTest('4.1: Tháng 5 tuần hiện nút "Tuần 5" kèm khoảng ngày 28/12 - 01/01', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  H.updateMonthNavigatorUI();
  const btn5 = els['btn-admin-week-5'];
  assert.strictEqual(btn5.hasAttribute('hidden'), false, 'Nút Tuần 5 phải hiện');
  assert.ok(/Tuần 5/.test(btn5.innerHTML), 'Nhãn phải là Tuần 5');
  assert.ok(/28\/12/.test(btn5.innerHTML) && /01\/01/.test(btn5.innerHTML),
    `Nút phải mang khoảng ngày thật, thực tế: ${btn5.innerHTML}`);
  assert.ok(!/style="/.test(btn5.innerHTML),
    'Khoảng ngày phải dùng class .admin-week-tab-range, không style inline');
});

runTest('4.2: Tháng 4 tuần ẨN nút "Tuần 5"', () => {
  seedMonth(11, 2026, fakeSchedule(11, 2026, 4, { calendar: CAL.getMonthWeeks(11, 2026) }));
  H.loadData();
  H.updateMonthNavigatorUI();
  assert.strictEqual(els['btn-admin-week-5'].hasAttribute('hidden'), true,
    'Tháng 4 tuần không được hiện nút Tuần 5');
  assert.strictEqual(els['btn-admin-week-1'].hasAttribute('hidden'), false, 'Tuần 1 vẫn hiện');
});

runTest('4.3: switchAdminWeek(5) ở tháng 5 tuần mở ĐÚNG dữ liệu tuần 5', () => {
  const sched = fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) });
  sched.weeks[4].scheduleTable.T2_S.oldMember = { id: 'f_1', fullName: 'Le Thi Gia Lap', studentId: '9900001' };
  seedMonth(12, 2026, sched);
  H.loadData();
  H.switchAdminWeek(5);
  const st = H.getState();
  assert.strictEqual(st.viewWeek, 5, 'viewWeek phải là 5');
  assert.strictEqual(st.currentSchedule, st.monthSchedule.weeks[4], 'Phải trỏ vào tuần 5');
  assert.strictEqual(st.currentSchedule.scheduleTable.T2_S.oldMember.id, 'f_1',
    'Phải thấy người của tuần 5, không phải tuần 4');
});

runTest('4.4: switchAdminWeek(5) ở tháng 4 tuần kẹp về tuần 4 (không hiện sai nhãn)', () => {
  seedMonth(11, 2026, fakeSchedule(11, 2026, 4));
  H.loadData();
  H.switchAdminWeek(5);
  assert.strictEqual(H.getState().viewWeek, 4, 'Phải kẹp về tuần cuối cùng thật');
});

runTest('4.5: Chuyển từ tháng 5 tuần sang tháng 4 tuần đưa viewWeek về hợp lệ', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5));
  H.loadData();
  H.switchAdminWeek(5);
  assert.strictEqual(H.getState().viewWeek, 5);

  seedMonth(11, 2026, fakeSchedule(11, 2026, 4));
  H.loadData();
  H.updateMonthNavigatorUI();
  assert.ok(H.getState().viewWeek <= 4, 'Tháng 4 tuần không được giữ viewWeek = 5');
});

runTest('4.6: Bộ chọn tuần dùng uỷ quyền sự kiện (nút Tuần 5 không phải nút chết)', () => {
  const codeOnly = adminJs.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(/getElementById\('admin-week-selector'\)[\s\S]{0,400}addEventListener\('click'/.test(codeOnly),
    'Phải gắn listener trên #admin-week-selector, không gắn từng nút một lần ở init');
  assert.ok(/id="btn-admin-week-5"[^>]*hidden/.test(adminHtml),
    'admin.html phải có nút btn-admin-week-5 đặt hidden sẵn');
});

// ============================================================================
group('GROUP 5: BẢNG CA RẢNH TRONG HỒ SƠ CTV (N THẺ TUẦN + NGÀY LỄ)');
// ============================================================================

runTest('5.1: Tháng 5 tuần dựng 5 thẻ tuần và 50 ô tick', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  H.buildWeeklyAvailabilityEditor();
  const html = els['weekly-availability-editor'].innerHTML;
  assert.strictEqual((html.match(/class="week-slot-card"/g) || []).length, 5, 'Phải có 5 thẻ tuần');
  assert.strictEqual((html.match(/class="admin-slot-cb"/g) || []).length, 50, 'Phải có 50 ô tick');
  assert.ok(html.includes('id="admin-cb-w5-T2_S"'), 'Phải có ô tick của tuần 5');
  assert.ok(html.includes('id="admin-week-count-5"'), 'Phải có chip đếm của tuần 5');
  // Hàng tiêu đề phải giữ nguyên chuỗi mà e2e đọc.
  assert.ok(html.includes('<th>Ca</th><th>T2</th><th>T3</th><th>T4</th><th>T5</th><th>T6</th>'),
    'Hàng tiêu đề Ca,T2..T6 phải giữ nguyên');
});

runTest('5.2: Ngày nghỉ lễ 01/01: ô tick bị vô hiệu và ghi rõ "Nghỉ lễ"', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  H.buildWeeklyAvailabilityEditor();
  const html = els['weekly-availability-editor'].innerHTML;
  assert.ok(/id="admin-cb-w5-T6_S"[^>]*disabled/.test(html),
    'Ô tick T6 sáng của tuần 5 phải bị vô hiệu (01/01 là ngày lễ)');
  assert.ok(/id="admin-cb-w5-T6_C"[^>]*disabled/.test(html),
    'Ô tick T6 chiều của tuần 5 phải bị vô hiệu');
  assert.ok(html.includes('week-slot-holiday'), 'Phải ghi nhãn Nghỉ lễ cạnh ô');
  assert.ok(html.includes(CAL.HOLIDAY_LABEL), `Phải dùng đúng chuỗi "${CAL.HOLIDAY_LABEL}"`);
  assert.ok(!/id="admin-cb-w4-T6_S"[^>]*disabled/.test(html),
    'Tuần 4 (25/12) KHÔNG phải ngày lễ, không được vô hiệu');
});

runTest('5.3: Tháng 4 tuần vẫn đúng 4 thẻ / 40 ô tick', () => {
  seedMonth(10, 2026, fakeSchedule(10, 2026, 4, { calendar: CAL.getMonthWeeks(10, 2026) }));
  H.loadData();
  H.buildWeeklyAvailabilityEditor();
  const html = els['weekly-availability-editor'].innerHTML;
  assert.strictEqual((html.match(/class="week-slot-card"/g) || []).length, 4, 'Phải có 4 thẻ tuần');
  assert.strictEqual((html.match(/class="admin-slot-cb"/g) || []).length, 40, 'Phải có 40 ô tick');
  assert.ok(!html.includes('admin-cb-w5-'), 'Không được có ô tick tuần 5');
});

runTest('5.4: Bảng ca rảnh được dựng LẠI khi số tuần đổi (không bị khoá dataset.built)', () => {
  seedMonth(10, 2026, fakeSchedule(10, 2026, 4));
  H.loadData();
  H.buildWeeklyAvailabilityEditor();
  assert.strictEqual((els['weekly-availability-editor'].innerHTML.match(/class="week-slot-card"/g) || []).length, 4);

  seedMonth(12, 2026, fakeSchedule(12, 2026, 5));
  H.loadData();
  H.buildWeeklyAvailabilityEditor();
  assert.strictEqual((els['weekly-availability-editor'].innerHTML.match(/class="week-slot-card"/g) || []).length, 5,
    'Đổi sang tháng 5 tuần phải dựng lại đủ 5 thẻ');
});

// ============================================================================
group('GROUP 6: BẢNG THỐNG KÊ SỐ CA — N CỘT TUẦN');
// ============================================================================

runTest('6.1: Chưa có lịch: số cột tuần lấy theo tháng đang mở', () => {
  const people = [{ id: 'p1', fullName: 'A Gia Lap', studentId: '9900003', role: 'new' }];
  const four = H.buildFairnessStatsModel(people, []);
  assert.deepStrictEqual(four.weekNumbers, [1, 2, 3, 4], 'Mặc định vẫn 4 cột');

  const five = H.buildFairnessStatsModel(people, [], { weekNumbers: [1, 2, 3, 4, 5] });
  assert.deepStrictEqual(five.weekNumbers, [1, 2, 3, 4, 5], 'Tháng 5 tuần phải có 5 cột');
  assert.deepStrictEqual(five.rows[0].weekCounts, [0, 0, 0, 0, 0]);
});

runTest('6.2: Lịch 5 tuần -> bảng có 12 ô tiêu đề, tfoot khớp số ô', () => {
  const sched = fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) });
  sched.weeks[4].scheduleTable.T2_S.oldMember = { id: 'f_1', fullName: 'Le Thi Gia Lap', studentId: '9900001' };
  seedMonth(12, 2026, sched);
  H.loadData();
  H.renderFairness();
  const html = els['fairness-list-old'].innerHTML;
  const headHtml = html.split('<thead>')[1].split('</thead>')[0];
  const headCells = headHtml.match(/<th[^>]*>/g) || [];
  assert.strictEqual(headCells.length, 12,
    `6 cột lõi + 5 tuần + chênh lệch = 12 cột, thực tế ${headCells.length}`);
  assert.ok(headHtml.includes('Tuần 5'), 'Phải có cột Tuần 5');

  const footHtml = html.split('<tfoot>')[1].split('</tfoot>')[0];
  const footCells = (footHtml.match(/<t[hd][^>]*>/g) || []).length;
  assert.strictEqual(footCells, 10,
    `Hàng tổng: nhãn(colspan 3) + ô giữ chỗ + 2 + 5 tuần + trung bình = 10 ô, thực tế ${footCells}`);

  const bodyHtml = html.split('<tbody>')[1].split('</tbody>')[0];
  const firstRow = bodyHtml.split('</tr>')[0];
  assert.strictEqual((firstRow.match(/<td[^>]*>/g) || []).length, 12,
    'Mỗi hàng dữ liệu cũng phải có 12 ô');
});

runTest('6.3: Tháng 4 tuần vẫn 11 ô tiêu đề (không tụt lùi)', () => {
  seedMonth(10, 2026, fakeSchedule(10, 2026, 4, { calendar: CAL.getMonthWeeks(10, 2026) }));
  H.loadData();
  H.renderFairness();
  const headHtml = els['fairness-list-old'].innerHTML.split('<thead>')[1].split('</thead>')[0];
  assert.strictEqual((headHtml.match(/<th[^>]*>/g) || []).length, 11,
    '6 cột lõi + 4 tuần + chênh lệch = 11 cột');
});

// ============================================================================
group('GROUP 7: TOÀN CẢNH 1 THÁNG — N TUẦN, NGÀY LỄ, ĐÚNG NĂM');
// ============================================================================

runTest('7.1: Lưới cả tháng vẽ 5 khối tuần và 5 chip chuyển nhanh', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  H.renderMasterMonthGrid();
  const html = els['admin-master-month-container'].innerHTML;
  assert.strictEqual((html.match(/class="master-week-section"/g) || []).length, 5, 'Phải có 5 khối tuần');
  assert.ok(html.includes('id="master-week-section-5"'), 'Phải có khối tuần 5');
  const chips = els['master-nav-chips'].innerHTML;
  assert.strictEqual((chips.match(/data-jump-week="/g) || []).length, 5, 'Phải có 5 chip tuần');
  assert.ok(chips.includes('data-jump-week="5"'), 'Phải có chip Tuần 5');
});

runTest('7.2: Tuần 5 của 12/2026 ghi đúng NĂM 2027 ở khoảng ngày', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  H.renderMasterMonthGrid();
  const html = els['admin-master-month-container'].innerHTML;
  assert.ok(html.includes('28/12 - 01/01/2027'),
    'Tuần 5 phải ghi "28/12 - 01/01/2027" (dán /2026 là sai năm trên bản in)');
  assert.ok(html.includes('30/11 - 04/12/2026'), 'Tuần 1 phải ghi "30/11 - 04/12/2026"');
});

runTest('7.3: Ô ca của ngày lễ không bấm được và ghi "Nghỉ lễ"', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  H.renderMasterMonthGrid();
  const html = els['admin-master-month-container'].innerHTML;
  const week5 = html.split('id="master-week-section-5"')[1] || '';
  assert.ok(week5.includes(CAL.HOLIDAY_LABEL), 'Khối tuần 5 phải ghi Nghỉ lễ');
  assert.ok(week5.includes('duty-holiday-card'), 'Phải dùng thẻ ca nghỉ lễ riêng');
  // Hai ca của ngày lễ (T6_S, T6_C) không được sinh điểm bấm gán tay.
  const openCalls = (week5.match(/adminOpenReassignModal\(/g) || []).length;
  assert.strictEqual(openCalls, 32,
    `8 ca mở × 4 điểm bấm = 32 (2 ca nghỉ lễ không có điểm bấm), thực tế ${openCalls}`);
  assert.ok(week5.includes('8 Ca Trực'), 'Tiêu đề tuần phải nói 8 ca mở, không phải 10');
});

runTest('7.4: Tháng 5 tuần CHƯA có lịch vẫn vẽ đủ 5 khối để gán tay', () => {
  seed(12, 2026);
  H.loadData();
  H.renderMasterMonthGrid();
  const html = els['admin-master-month-container'].innerHTML;
  assert.strictEqual((html.match(/class="master-week-section"/g) || []).length, 5,
    'Tháng trống 5 tuần phải có 5 khối bấm được');
  assert.ok(html.includes('admin-blank-month-notice'), 'Phải có dải nhắc gán tay');
});

runTest('7.5: Lưới tuần (chế độ Từng Tuần) hiển thị Nghỉ lễ ở tuần 5', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  H.switchAdminWeek(5);
  H.renderTimetable();
  const html = els['admin-timetable-grid'].innerHTML;
  assert.ok(html.includes(CAL.HOLIDAY_LABEL), 'Lưới tuần 5 phải ghi Nghỉ lễ');
  assert.ok(html.includes('28/12'), 'Tiêu đề phải mang ngày của tuần 5');
  assert.ok(html.includes('01/01'), 'Phải có ngày 01/01 của tuần 5');
});

// ============================================================================
group('GROUP 8: XOÁ TUẦN & BẢN XUẤT THEO N');
// ============================================================================

runTest('8.1: Xoá "tuần này" khi đang ở tuần 5 chỉ xoá tuần 5', () => {
  const sched = fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) });
  sched.weeks[3].scheduleTable.T2_S.oldMember = { id: 'f_1', fullName: 'Le Thi Gia Lap', studentId: '9900001' };
  sched.weeks[4].scheduleTable.T2_S.oldMember = { id: 'f_2', fullName: 'Pham Van Bia Dat', studentId: '9900002' };
  seedMonth(12, 2026, sched);
  H.loadData();

  const res = H.clearWeekAssignmentsForTest(5, 12, 2026);
  assert.strictEqual(res.success, true, 'Phải xoá được tuần 5');
  const st = H.getState();
  assert.strictEqual(st.monthSchedule.weeks[4].scheduleTable.T2_S.oldMember, null, 'Tuần 5 phải trống');
  assert.ok(st.monthSchedule.weeks[3].scheduleTable.T2_S.oldMember, 'Tuần 4 phải còn nguyên');
});

runTest('8.2: Bảng xuất HCM-UTE có phạm vi 5 tuần (25 ngày hành chính)', () => {
  assert.ok(adminHtml.includes('value="25days_5weeks"'), 'Phải có tuỳ chọn 25 ngày / 5 tuần');
  assert.ok(adminHtml.includes('value="5days_w5"'), 'Phải có tuỳ chọn riêng cho Tuần 5');
  assert.ok(adminHtml.includes('value="20days_4weeks"'), 'Vẫn giữ tuỳ chọn 4 tuần cho dữ liệu cũ');

  assert.ok(els['export-range-select'], 'Phải có ô chọn phạm vi xuất trong DOM giả');
});

runTest('8.3: Bản xuất lấy tuần theo NGÀY THẬT và ghi "Nghỉ lễ" ở 01/01', () => {
  const sched = fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) });
  // Mỗi tuần một người khác nhau ở ca T2 sáng để nhận ra tuần nào được dùng.
  ['w1', 'w2', 'w3', 'w4', 'w5'].forEach((tag, i) => {
    sched.weeks[i].scheduleTable.T2_S.oldMember = { id: tag, fullName: `Nguoi ${tag}`, studentId: `990000${i}` };
  });
  seedMonth(12, 2026, sched);
  H.loadData();

  // PHẢI dùng lại đúng đối tượng đã được cache lúc nạp admin.js: tạo mới sẽ
  // thay chỗ trong `els` mà elements.* vẫn trỏ vào bản cũ.
  els['export-start-date'].value = '2026-11-30';   // thứ 2 của TUẦN 1 lịch mới
  els['export-range-select'].value = '25days_5weeks';
  const rows = H.generateUteExportData();
  assert.strictEqual(rows.length, 25, `25 ngày hành chính, thực tế ${rows.length}`);

  const byDate = {};
  rows.forEach(r => { byDate[r.dateStr] = r; });
  assert.ok(byDate['30/11/2026'], 'Phải có ngày 30/11/2026 (thứ 2 của tuần 1)');
  assert.ok(/w1/.test(byDate['30/11/2026'].morningText), '30/11 phải lấy người của tuần 1');
  assert.ok(/w5/.test(byDate['28/12/2026'].morningText),
    `28/12 phải lấy người của tuần 5, thực tế: ${byDate['28/12/2026'].morningText}`);
  assert.ok(byDate['01/01/2027'], 'Phải có ngày 01/01/2027');
  assert.ok(byDate['01/01/2027'].morningText.includes(CAL.HOLIDAY_LABEL),
    `01/01 phải ghi Nghỉ lễ, thực tế: ${byDate['01/01/2027'].morningText}`);
});

// ============================================================================
group('GROUP 9: VĂN BẢN GIAO DIỆN KHÔNG CÒN HỨA "4 TUẦN"');
// ============================================================================

runTest('9.1: admin.html không còn nhãn nào ghim "4 tuần" cho cả tháng', () => {
  const stripped = adminHtml.replace(/<!--[\s\S]*?-->/g, '');
  const offenders = [
    'Cả 4 tuần',
    'toàn cảnh cả 4 tuần',
    'Tổng Ca Trực VP (4 tuần)',
    'Các Ca Trực Văn Phòng (4 Tuần)',
    '(4 cột ngày)'
  ].filter(s => stripped.includes(s));
  assert.deepStrictEqual(offenders, [], `Còn nhãn ghim 4 tuần: ${offenders.join(' | ')}`);
});

runTest('9.2: Nhãn do JS dựng nội suy số tuần thật', () => {
  const codeOnly = adminJs.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(/áp dụng cho cả \$\{getWeekCount\(month, year\)\} tuần/.test(codeOnly),
    'Nhãn 1/2 người-ca phải nội suy số tuần');
  assert.ok(/Trực Văn Phòng \(\$\{payrollWeeks\} Tuần\)/.test(codeOnly),
    'Thẻ KPI chấm công phải nội suy số tuần');
  assert.ok(/Ca Trực VP \(\$\{payrollWeeks\} Tuần\)/.test(codeOnly),
    'Tiêu đề cột .xls chấm công phải nội suy số tuần');
});

// ============================================================================
group('GROUP 10: NGÀY LỄ ĐÓNG HẲN Ô CA (SỨC CHỨA 0, KHÔNG TÍNH LÀ CA TRỐNG)');
// ============================================================================

runTest('10.1: Khung trống của tháng 12/2026 đặt ca 01/01 ở sức chứa 0', () => {
  seed(12, 2026);
  H.loadData();
  const sched = H.ensureBlankMonthSchedule();
  const w5 = sched.weeks[4];
  assert.strictEqual(w5.scheduleTable.T6_S.capacity, 0, 'T6 sáng của tuần 5 phải có sức chứa 0');
  assert.strictEqual(w5.scheduleTable.T6_C.capacity, 0, 'T6 chiều của tuần 5 phải có sức chứa 0');
  assert.strictEqual(w5.scheduleTable.T6_S.status, 'closed', 'Trạng thái phải là closed, không phải empty');
  assert.strictEqual(w5.scheduleTable.T5_S.capacity, 2, 'Ngày thường vẫn giữ sức chứa của tháng');
  assert.strictEqual(sched.weeks[3].scheduleTable.T6_S.capacity, 2,
    'T6 của tuần 4 (25/12) KHÔNG phải ngày lễ');
});

runTest('10.2: Ca ngày lễ không bị đếm là "ca còn trống"', () => {
  seed(12, 2026);
  H.loadData();
  const sched = H.ensureBlankMonthSchedule();
  const w5 = sched.weeks[4];
  assert.strictEqual(w5.summary.totalShifts, 8, 'Tuần 5 chỉ có 8 ca phải lấp');
  assert.strictEqual(w5.summary.closedShifts, 2, 'Phải ghi nhận 2 ca đóng');
  assert.strictEqual(w5.summary.emptyShifts, 8, 'Tám ô trống, không phải mười');
  assert.strictEqual(sched.weeks[0].summary.totalShifts, 10, 'Tuần không có lễ vẫn 10 ca');
});

runTest('10.3: Người bị xếp nhầm vào ngày lễ được gỡ khi nạp lại dữ liệu', () => {
  const sched = fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) });
  sched.weeks[4].scheduleTable.T6_S.oldMember = { id: 'f_1', fullName: 'Le Thi Gia Lap', studentId: '9900001' };
  sched.weeks[4].scheduleTable.T6_S.status = 'partial';
  seedMonth(12, 2026, sched);
  H.loadData();
  const slot = H.getState().monthSchedule.weeks[4].scheduleTable.T6_S;
  assert.strictEqual(slot.oldMember, null, 'Không ai được đứng ca ngày lễ');
  assert.strictEqual(slot.capacity, 0, 'Sức chứa phải về 0');
  assert.strictEqual(slot.status, 'closed', 'Trạng thái phải là closed');
});

runTest('10.4: Số chỗ trực cơ bản của tháng không tính ca ngày lễ', () => {
  seed(12, 2026);
  H.loadData();
  H.ensureBlankMonthSchedule();
  const coverage = H.getMonthCoverage();
  // 5 tuần × 10 ca × 2 người = 100, trừ 2 ca nghỉ lễ × 2 người = 96.
  assert.strictEqual(coverage.basePlaces, 96,
    `Phải là 96 chỗ (bỏ 2 ca nghỉ lễ), thực tế ${coverage.basePlaces}`);
});

// ============================================================================
group('GROUP 11: CẢNH BÁO ĐĂNG KÝ THIẾU TUẦN (D3)');
// ============================================================================

runTest('11.1: Đăng ký 4 tuần trong tháng 5 tuần -> cảnh báo riêng, nêu rõ Tuần 5', () => {
  const people = [
    { id: 'm1', fullName: 'Bui Gia Lap Nam', studentId: '9900005', role: 'new',
      monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] } },
    { id: 'm2', fullName: 'Do Gia Lap Sau', studentId: '9900006', role: 'old',
      monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: [] } }
  ];
  const found = H.findMissingWeekRegistrations(people, 5);
  assert.strictEqual(found.count, 1, 'Chỉ m1 thiếu khoá tuần');
  assert.deepStrictEqual(found.weeks, [5], 'Tuần thiếu phải là tuần 5');
  assert.ok(found.names[0].includes('Bui'), 'Phải nêu tên người thiếu');
});

runTest('11.2: Người CHƯA đăng ký gì không bị tính vào cảnh báo này', () => {
  const people = [
    { id: 'm3', fullName: 'Chua Dang Ky', studentId: '9900007', role: 'new',
      monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [] } }
  ];
  assert.strictEqual(H.findMissingWeekRegistrations(people, 5).count, 0,
    'Chưa đăng ký gì thuộc mục "chưa đăng ký ca rảnh", không phải mục thiếu tuần');
});

runTest('11.3: Tháng 4 tuần không sinh cảnh báo thiếu tuần', () => {
  const people = [
    { id: 'm4', fullName: 'Du Bon Tuan', studentId: '9900008', role: 'new',
      monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] } }
  ];
  assert.strictEqual(H.findMissingWeekRegistrations(people, 4).count, 0);
});

runTest('11.4: Cảnh báo hiện ra ở ô "Việc cần xử lý" của tháng 5 tuần', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  // Một CTV gửi theo mẫu 4 tuần.
  const students = JSON.parse(LS.getItem('ts_scheduler_students'));
  students[0].monthlyAvailableShifts = { 1: ['T2_S'], 2: [], 3: [], 4: [] };
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  H.loadData();
  H.renderNeedsAction();
  const el = els['need-count-missing-week'];
  assert.ok(el, 'Phải có ô #need-count-missing-week trong admin.html');
  assert.ok(/Tuần 5/.test(el.textContent), `Phải nêu Tuần 5, thực tế: "${el.textContent}"`);
  assert.ok(/0 ca rảnh/.test(el.textContent), 'Phải nói rõ hệ quả: tuần đó bị tính 0 ca');
  assert.strictEqual(el.hidden, false, 'Ô cảnh báo phải hiện');
  assert.ok(adminHtml.includes('id="need-count-missing-week"'),
    'admin.html phải có ô số liệu cho cảnh báo này');
});

// ============================================================================
group('GROUP 12: BẢNG XUẤT HCM-UTE NEO VÀO NGÀY THẬT CỦA KỲ');
// ============================================================================

/** Lịch 5 tuần của 12/2026 với mỗi tuần một người khác nhau ở ca T2 sáng. */
function taggedDecemberSchedule() {
  const sched = fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) });
  ['w1', 'w2', 'w3', 'w4', 'w5'].forEach((tag, i) => {
    sched.weeks[i].scheduleTable.T2_S.oldMember =
      { id: tag, fullName: `Nguoi ${tag}`, studentId: `990100${i}` };
  });
  return sched;
}

function rowsByDate(rows) {
  const map = {};
  rows.forEach(r => { map[r.dateStr] = r; });
  return map;
}

runTest('12.1: getExportMonthSpan trả về khoảng NGÀY THẬT của kỳ 12/2026', () => {
  seedMonth(12, 2026, taggedDecemberSchedule());
  H.loadData();
  const span = H.getExportMonthSpan();
  assert.ok(span, 'Phải tính được khoảng ngày của kỳ');
  assert.strictEqual(span.weekCount, 5, 'Kỳ 12/2026 có 5 tuần');
  assert.strictEqual(span.startIso, '2026-11-30', 'Bắt đầu 30/11/2026 (thứ 2 tuần 1)');
  assert.strictEqual(span.endIso, '2027-01-01', 'Kết thúc 01/01/2027 (thứ 6 tuần 5)');
  assert.strictEqual(span.dayCount, 33, `33 ngày liên tục, thực tế ${span.dayCount}`);
});

runTest('12.2: openExcelModal điền ngày bắt đầu = 30/11/2026, KHÔNG phải 01/12', () => {
  seedMonth(12, 2026, taggedDecemberSchedule());
  H.loadData();
  els['export-start-date'].value = '';
  H.openExcelModal();
  assert.strictEqual(els['export-start-date'].value, '2026-11-30',
    `Phải neo vào thứ 2 của tuần 1, thực tế "${els['export-start-date'].value}"`);
});

runTest('12.3: Phạm vi mặc định phủ CẢ KỲ: 33 ngày từ 30/11 đến 01/01', () => {
  seedMonth(12, 2026, taggedDecemberSchedule());
  H.loadData();
  H.openExcelModal();
  els['export-range-select'].value = '30days_month';
  const rows = H.generateUteExportData();
  assert.strictEqual(rows.length, 33, `Phải có 33 dòng ngày, thực tế ${rows.length}`);
  assert.strictEqual(rows[0].dateStr, '30/11/2026', 'Dòng đầu là 30/11/2026');
  assert.strictEqual(rows[rows.length - 1].dateStr, '01/01/2027', 'Dòng cuối là 01/01/2027');
  const byDate = rowsByDate(rows);
  assert.ok(/w1/.test(byDate['30/11/2026'].morningText), '30/11 phải lấy người của tuần 1');
  assert.ok(byDate['31/12/2026'], '31/12/2026 phải có mặt (bản cũ cắt mất)');
  assert.strictEqual(byDate['31/12/2026'].outOfRange, false,
    '31/12 là thứ 5 của tuần 5, phải thuộc kỳ');
  assert.ok(/w5/.test(byDate['28/12/2026'].morningText),
    `28/12 phải lấy người của tuần 5, thực tế: ${byDate['28/12/2026'].morningText}`);
  assert.ok(byDate['01/01/2027'].morningText.includes(CAL.HOLIDAY_LABEL),
    '01/01 phải ghi Nghỉ lễ');
});

runTest('12.4: Kỳ 04/2027 neo vào 29/03/2027, không mất 3 ngày trực đầu kỳ', () => {
  seed(4, 2027);
  H.loadData();
  els['export-start-date'].value = '';
  H.openExcelModal();
  assert.strictEqual(els['export-start-date'].value, '2027-03-29',
    `Tuần 1 của 04/2027 bắt đầu 29/03, thực tế "${els['export-start-date'].value}"`);
  els['export-range-select'].value = '30days_month';
  const rows = H.generateUteExportData();
  assert.strictEqual(rows[0].dateStr, '29/03/2027', 'Dòng đầu là 29/03/2027');
  assert.ok(rowsByDate(rows)['30/04/2027'], '30/04/2027 (thứ 6 tuần cuối) phải có mặt');
});

runTest('12.5: Ngày ngoài kỳ để TRỐNG và ghi chú, không mượn người của tuần cuối', () => {
  seedMonth(12, 2026, taggedDecemberSchedule());
  H.loadData();
  // Cố tình giữ ngày bắt đầu cũ (01/12) để 25 ngày hành chính tràn sang 04/01.
  els['export-start-date'].value = '2026-12-01';
  els['export-range-select'].value = '25days_5weeks';
  const rows = H.generateUteExportData();
  const byDate = rowsByDate(rows);
  const overshoot = byDate['04/01/2027'];
  assert.ok(overshoot, '04/01/2027 phải nằm trong 25 ngày hành chính tính từ 01/12');
  assert.strictEqual(overshoot.morningText, '', 'Ca sáng phải TRỐNG, không phải người tuần 5');
  assert.strictEqual(overshoot.afternoonText, '', 'Ca chiều phải TRỐNG');
  assert.strictEqual(overshoot.outOfRange, true, 'Phải được đánh dấu ngoài kỳ');
  assert.ok(/Không thuộc kỳ 12\/2026/.test(overshoot.noteText),
    `Ghi chú phải nói rõ ngoài kỳ, thực tế: "${overshoot.noteText}"`);
  assert.notStrictEqual(overshoot.morningText, byDate['28/12/2026'].morningText,
    '04/01 không được sao y dòng 28/12 (tuần 5)');
});

runTest('12.6: "Tuần 5" neo vào thứ 2 của CHÍNH tuần 5 (28/12 → 01/01)', () => {
  seedMonth(12, 2026, taggedDecemberSchedule());
  H.loadData();
  els['export-start-date'].value = '2026-12-01'; // ô nhập cố tình sai kỳ
  els['export-range-select'].value = '5days_w5';
  const rows = H.generateUteExportData();
  assert.strictEqual(rows.length, 5, '5 ngày hành chính');
  assert.strictEqual(rows[0].dateStr, '28/12/2026', 'Phải bắt đầu ở thứ 2 của tuần 5');
  assert.strictEqual(rows[4].dateStr, '01/01/2027', 'Phải kết thúc ở thứ 6 của tuần 5');
  assert.ok(/w5/.test(rows[0].morningText),
    `28/12 phải lấy người của tuần 5, thực tế: ${rows[0].morningText}`);
  assert.ok(rows[4].morningText.includes(CAL.HOLIDAY_LABEL), '01/01 phải ghi Nghỉ lễ');
  // Bản cũ in bảng tuần 5 lên dãy 01/12–07/12 của tuần 1.
  assert.ok(!rowsByDate(rows)['01/12/2026'], 'Không được rơi về dãy ngày của tuần 1');
});

runTest('12.7: Cột GHI CHÚ của TSV/CSV mang theo lời ghi "Không thuộc kỳ"', () => {
  seedMonth(12, 2026, taggedDecemberSchedule());
  H.loadData();
  els['export-start-date'].value = '2026-12-01';
  els['export-range-select'].value = '25days_5weeks';
  const tsv = H.buildUteTsvString(H.generateUteExportData());
  const line = tsv.split('\r\n').find(l => l.indexOf('04/01/2027') !== -1);
  assert.ok(line, 'TSV phải có dòng 04/01/2027');
  const cols = line.split('\t');
  assert.strictEqual(cols.length, 9, `Bảng 9 cột, thực tế ${cols.length}`);
  assert.ok(/Không thuộc kỳ 12\/2026/.test(cols[8]),
    `Ghi chú phải nằm ở cột cuối, thực tế: "${cols[8]}"`);
  assert.ok(cols[8].indexOf('"') === 0,
    'Ghi chú phải bọc ngoặc kép, vì CSV đổi Tab thành dấu phẩy');
});

runTest('12.8: Tuỳ chọn "Tuần 5" bị vô hiệu ở kỳ 4 tuần, ghi khoảng ngày thật ở kỳ 5 tuần', () => {
  const select = els['export-range-select'];
  const makeOpts = () => ['30days_month', '20days_4weeks', '25days_5weeks', '5days_w4', '5days_w5']
    .map(v => { const o = mockEl('', 'option'); o.value = v; return o; });
  let opts = makeOpts();
  select.querySelectorAll = () => opts;

  seedMonth(12, 2026, taggedDecemberSchedule());
  H.loadData();
  select.value = '5days_w5';
  H.syncExcelRangeOptions();
  const byVal = {};
  opts.forEach(o => { byVal[o.value] = o; });
  assert.strictEqual(byVal['5days_w5'].disabled, false, 'Kỳ 5 tuần: Tuần 5 phải dùng được');
  assert.ok(/28\/12 - 01\/01/.test(byVal['5days_w5'].textContent),
    `Nhãn phải ghi khoảng ngày thật, thực tế: "${byVal['5days_w5'].textContent}"`);
  assert.ok(/33 ngày/.test(byVal['30days_month'].textContent),
    `Nhãn trọn kỳ phải ghi 33 ngày, thực tế: "${byVal['30days_month'].textContent}"`);

  opts = makeOpts();
  select.querySelectorAll = () => opts;
  seed(11, 2026);
  H.loadData();
  select.value = '5days_w5';
  H.syncExcelRangeOptions();
  const byVal4 = {};
  opts.forEach(o => { byVal4[o.value] = o; });
  assert.strictEqual(byVal4['5days_w5'].disabled, true, 'Kỳ 4 tuần: Tuần 5 phải bị vô hiệu');
  assert.strictEqual(byVal4['25days_5weeks'].disabled, true, 'Kỳ 4 tuần: không có 5 tuần hành chính');
  assert.strictEqual(byVal4['20days_4weeks'].disabled, false, 'Kỳ 4 tuần: 4 tuần vẫn dùng được');
  assert.strictEqual(select.value, '30days_month',
    'Lựa chọn đang chọn mà bị vô hiệu phải tự rơi về phạm vi trọn kỳ');
  select.querySelectorAll = () => [];
});

// ============================================================================
group('GROUP 13: SỔ TAY GÁN TAY DẠNG PHẲNG TỰ NÂNG CẤP ĐƯỢC');
// ============================================================================

runTest('13.1: Ghi ca gán tay trên sổ phẳng cũ giữ nguyên dữ liệu cũ VÀ lưu được ca mới', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  // Sổ tay kiểu cũ: khoá chỉ là số tuần, chưa có khoá tháng.
  LS.setItem('ts_scheduler_manual_slots', JSON.stringify({
    1: { T2_S: { oldId: 'f_1', newId: null, thirdId: null, at: 1 } },
    4: { T5_C: { oldId: 'f_2', newId: null, thirdId: null, at: 2 } }
  }));

  const ok = H.recordManualSlot(5, 'T2_C', { oldMember: { id: 'f_1' }, newMember: null }, 12, 2026);
  assert.strictEqual(ok, true, 'Phải ghi được (bản cũ quăng lỗi vòng tròn rồi nuốt)');

  const map = manualMap();
  assert.deepStrictEqual(Object.keys(map), ['2026-12'], 'Chỉ còn khoá tháng');
  const bucket = map['2026-12'];
  assert.ok(bucket['1'] && bucket['1'].T2_S, 'Ca tuần 1 của sổ cũ phải còn');
  assert.strictEqual(bucket['1'].T2_S.oldId, 'f_1', 'Giữ đúng người của ca cũ');
  assert.ok(bucket['4'] && bucket['4'].T5_C, 'Ca tuần 4 của sổ cũ phải còn');
  assert.ok(bucket['5'] && bucket['5'].T2_C, 'Ca tuần 5 vừa gán phải được lưu');
  assert.strictEqual(bucket['5'].T2_C.oldId, 'f_1', 'Lưu đúng người vừa gán');
});

runTest('13.2: Nâng cấp sổ phẳng chạy hai lần không mất gì', () => {
  const map = manualMap();
  H.recordManualSlot(2, 'T3_S', { oldMember: { id: 'f_2' }, newMember: null }, 12, 2026);
  const after = manualMap();
  assert.deepStrictEqual(Object.keys(after), ['2026-12'], 'Vẫn chỉ một khoá tháng');
  assert.ok(after['2026-12']['1'].T2_S, 'Ca tuần 1 vẫn còn sau lần ghi thứ hai');
  assert.ok(after['2026-12']['5'].T2_C, 'Ca tuần 5 vẫn còn');
  assert.ok(after['2026-12']['2'].T3_S, 'Ca tuần 2 vừa ghi phải có');
  assert.ok(map['2026-12'] !== map, 'Sổ không được tự trỏ vào chính nó');
});

// ============================================================================
group('GROUP 14: "CẢ THÁNG" KHÔNG TICK Ô NGÀY NGHỈ LỄ (D2)');
// ============================================================================

const SHIFT_IDS_14 = ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S', 'T2_C', 'T3_C', 'T4_C', 'T5_C', 'T6_C'];

/**
 * Bảng ô tick giả đúng như lưới do buildWeeklyAvailabilityEditor dựng: ô của
 * ngày nghỉ lễ (T6 của tuần 5 tháng 12/2026 = 01/01) mang disabled.
 */
function fakeSlotCheckboxes(weekCount, closedByWeek) {
  const list = [];
  for (let w = 1; w <= weekCount; w++) {
    const closed = (closedByWeek && closedByWeek[w]) || [];
    SHIFT_IDS_14.forEach((id) => {
      list.push({
        id: `admin-cb-w${w}-${id}`,
        value: id,
        dataset: { week: String(w) },
        checked: false,
        disabled: closed.indexOf(id) !== -1
      });
    });
  }
  return list;
}

function withFakeCheckboxes(cbs, fn) {
  const orig = global.document.querySelectorAll;
  global.document.querySelectorAll = (sel) =>
    (sel === '.admin-slot-cb' ? cbs : orig(sel));
  try { return fn(); } finally { global.document.querySelectorAll = orig; }
}

runTest('14.1: "Cả tháng" bỏ qua ô vô hiệu -> tuần 5 chỉ 8 ca, không phải 10', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  const closed = CAL.getHolidayShiftIds(CAL.getMonthWeeks(12, 2026)[4]);
  assert.deepStrictEqual(closed.slice().sort(), ['T6_C', 'T6_S'],
    'Tuần 5 của 12/2026 đóng hai ca thứ 6 (01/01)');
  const cbs = fakeSlotCheckboxes(5, { 5: closed });

  const weekly = withFakeCheckboxes(cbs, () => {
    H.setAllAdminSlotCheckboxes(true);
    return H.collectWeeklyShiftsFromCheckboxes();
  });

  assert.deepStrictEqual(cbs.filter(c => c.disabled && c.checked).map(c => c.id), [],
    'Không ô vô hiệu nào được tick');
  assert.strictEqual(weekly[5].length, 8, `Tuần 5 phải 8 ca, thực tế ${weekly[5].length}`);
  assert.ok(weekly[5].indexOf('T6_S') === -1 && weekly[5].indexOf('T6_C') === -1,
    'Hai ca 01/01 không được lưu');
  assert.strictEqual(weekly[1].length, 10, 'Tuần không có lễ vẫn đủ 10 ca');
  const total = Object.keys(weekly).reduce((s, k) => s + weekly[k].length, 0);
  assert.strictEqual(total, 48, `Tổng phải khớp 48 ca mở của kỳ, thực tế ${total}`);
});

runTest('14.2: Dữ liệu cũ đã tick sẵn ô vô hiệu cũng không được ghi lại', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  const cbs = fakeSlotCheckboxes(5, { 5: ['T6_S', 'T6_C'] });
  // Mô phỏng sổ cũ: ô 01/01 bị tick sẵn dù đang vô hiệu.
  cbs.forEach((cb) => { if (cb.disabled) cb.checked = true; });
  const weekly = withFakeCheckboxes(cbs, () => H.collectWeeklyShiftsFromCheckboxes());
  assert.strictEqual(weekly[5].length, 0, 'Không ca nào được ghi từ ô vô hiệu');
});

runTest('14.3: Bộ đếm "T1..TN" không cộng ô vô hiệu', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: CAL.getMonthWeeks(12, 2026) }));
  H.loadData();
  const cbs = fakeSlotCheckboxes(5, { 5: ['T6_S', 'T6_C'] });
  cbs.forEach((cb) => { cb.checked = true; });
  withFakeCheckboxes(cbs, () => H.updateStudentModalShiftSummary());
  assert.strictEqual(els['admin-week-count-5'].textContent, '8 ca',
    `Chip tuần 5 phải ghi 8 ca, thực tế "${els['admin-week-count-5'].textContent}"`);
  assert.ok(/48 lượt ca/.test(els['student-shift-summary'].textContent),
    `Dòng tổng phải là 48, thực tế "${els['student-shift-summary'].textContent}"`);
});

// -----------------------------------------------------------------------------
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passed}/${total} TESTS ĐẠT CHUẨN (${Math.round(passed / (total || 1) * 100)}%)`);
console.log('================================================================\n');

if (passed === total) {
  console.log('🎉 BẢNG ĐIỀU HÀNH ĐÃ SẴN SÀNG CHO THÁNG 5 TUẦN!');
  process.exit(0);
} else {
  console.error(`⚠️ CÓ ${total - passed} TEST THẤT BẠI`);
  process.exit(1);
}
