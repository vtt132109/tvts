/**
 * ============================================================================
 * AUTOMATED TEST SUITE: GIAO TUYẾN GIỮA CÁC MODULE CỦA THÁNG 4|5 TUẦN
 * ============================================================================
 * Năm làn phát triển song song (lịch nền, xếp ca, đồng bộ, nhập Google Form,
 * cổng sinh viên, bảng điều hành) mỗi làn đã tự test KỸ phần của mình, nhưng
 * mỗi làn chỉ test được FILE CỦA MÌNH với dữ liệu giả của mình. Bộ test này
 * khoá lại đúng những chỗ NỐI giữa hai làn — nơi mà cả hai bên đều "xanh" mà
 * ghép lại vẫn sai:
 *
 *  1. D5 công bằng liên tháng: js/scheduler.js có hàm quy về 4 tuần, nhưng chỉ
 *     có tác dụng khi js/admin.js GỌI nó (làn xếp ca không sửa được admin.js).
 *  2. Mẫu số "X/N ca" của admin phải khớp `totalShiftsInMonth` của scheduler —
 *     hai bên từng lệch 48 với 50 vì một bên trừ ngày lễ, bên kia không.
 *  3. D4 chuyển kỳ: dời ca gán tay theo NGÀY THẬT rồi đưa thẳng cho bộ xếp ca
 *     (chuỗi này nằm giữa hai làn nên chưa làn nào chạy trọn).
 *  4. Cổng sinh viên gửi {1…5} -> cloud_sync phải GIỮ tuần 5 (trước đây
 *     WEEK_KEYS 1..4 xoá im lặng ở biên hợp nhất).
 *  5. Nhập Google Form 5 cột tuần -> cũng phải qua được biên hợp nhất đó.
 *  6. Ngày nghỉ lễ 01/01: lịch, xếp ca và chấm công phải nói CÙNG một điều.
 *  7. Token ?v= và Rules weekNum: hai thứ phải đi cùng bản deploy.
 *
 * Dữ liệu trong file này là GIẢ (tên và MSSV bịa, không đọc data/ hay *.csv).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

// ============================================================================
// 1. MÔI TRƯỜNG GIẢ LẬP
// ============================================================================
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
['admin-week-selector', 'weekly-availability-editor', 'student-shift-summary',
  'admin-timetable-grid', 'admin-master-month-container', 'master-nav-chips',
  'fairness-list-old', 'count-filled-shifts', 'sticky-stat-filled'].forEach(id => mockEl(id));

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

// Dữ liệu GIẢ ----------------------------------------------------------------
const FAKE_STUDENTS = [
  { id: 'g_1', studentId: '9900101', fullName: 'Nguyen Gia Lap Mot', role: 'old', availableShifts: ['T2_S'], monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: ['T2_S'], 4: ['T2_S'], 5: ['T2_S'] } },
  { id: 'g_2', studentId: '9900102', fullName: 'Tran Gia Lap Hai', role: 'new', availableShifts: ['T2_S'], monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: ['T2_S'], 4: ['T2_S'], 5: ['T2_S'] } }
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
eval(fs.readFileSync(path.join(ROOT, 'js', 'csv_import.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'payroll_events.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'web_backup.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8'));

const H = global.window.adminTestHelper;
const CAL = global.window.MonthCalendarHelper;
const ENGINE = global.window.SchedulerEngine;
const PAYROLL = global.window.PayrollEvents || global.window.PayrollCalculator
  || (global.window.PayrollEventsManager || {});

assert.ok(H, 'js/admin.js phải export window.adminTestHelper');
assert.ok(CAL, 'js/month_calendar.js phải export window.MonthCalendarHelper');
assert.ok(ENGINE, 'js/scheduler.js phải export window.SchedulerEngine');

/** cloud_sync.js sống trong sandbox riêng (nó không chịu được DOM giả của admin). */
function createSyncSandbox() {
  const store = {};
  const mockLs = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  const mockWindow = {
    localStorage: mockLs,
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true,
    Event: function (t) { this.type = t; },
    CustomEvent: function (t, p) { this.type = t; this.detail = p ? p.detail : null; },
    fetch: null, setTimeout, clearTimeout, console,
    document: { readyState: 'complete', addEventListener: () => {} }
  };
  const sandbox = {
    window: mockWindow, localStorage: mockLs, document: mockWindow.document,
    Event: mockWindow.Event, CustomEvent: mockWindow.CustomEvent,
    setTimeout, clearTimeout, console, fetch: null
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'event_board.js'), 'utf8'), sandbox);
  // Thứ tự nạp mô phỏng ĐÚNG hai trang thật: cloud_sync TRƯỚC month_calendar.
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'cloud_sync.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'month_calendar.js'), 'utf8'), sandbox);
  return sandbox;
}

const SYNC = createSyncSandbox().window.CloudSyncManager;
assert.ok(SYNC, 'js/cloud_sync.js phải export window.CloudSyncManager');

/**
 * Mảng do code trong vm sandbox tạo ra có Array.prototype KHÁC của tiến trình
 * chủ, nên assert.deepStrictEqual sẽ báo lệch chỉ vì prototype dù nội dung y
 * hệt. Mọi giá trị lấy từ sandbox phải đi qua đây trước khi so sánh sâu.
 */
function hostArray(value) {
  return Array.isArray(value) ? [...value] : value;
}

const adminJs = fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8');

// ============================================================================
// 2. TEST RUNNER
// ============================================================================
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
    if (err.stack) console.error(err.stack);
  }
}

function group(title) {
  console.log(`\n▶ ${title}`);
}

/** Lịch tháng GIẢ: mọi ô trống, kèm lịch ngày thật của tháng nếu có. */
function fakeSchedule(month, year, weekCount, options) {
  const opts = options || {};
  const weeks = [];
  for (let w = 1; w <= weekCount; w++) {
    const scheduleTable = {};
    ENGINE.SHIFTS.forEach((shift) => {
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

/**
 * Lịch tháng GIẢ đã CHỐT với N tuần, mỗi tuần gán cùng một người vào `perWeek`
 * ca. Dùng để đo công bằng liên tháng: cùng một "nhịp mỗi tuần" nhưng số tuần
 * khác nhau thì lịch sử sau khi quy đổi phải BẰNG NHAU.
 */
function archivedMonth(month, year, weekCount, studentId, perWeek) {
  const sched = fakeSchedule(month, year, weekCount);
  sched.weeks.forEach((w) => {
    ENGINE.SHIFTS.slice(0, perWeek).forEach((shift) => {
      w.scheduleTable[shift.id].oldMember = { id: studentId, studentId: '9900101', fullName: 'Nguyen Gia Lap Mot' };
      w.scheduleTable[shift.id].status = 'partial';
    });
  });
  return sched;
}

console.log('================================================================');
console.log('🔗 BẮT ĐẦU KIỂM THỬ - GIAO TUYẾN GIỮA CÁC MODULE 4|5 TUẦN');
console.log('================================================================');

// ============================================================================
group('GROUP 1: D5 — ADMIN PHẢI QUY SỐ CA VỀ "MỖI 4 TUẦN" (giao tuyến admin ↔ scheduler)');
// ============================================================================

runTest('1.1: js/admin.js thực sự GỌI normalizeMonthCountsPerFourWeeks', () => {
  // Làn xếp ca viết được hàm nhưng KHÔNG sửa được admin.js, nên nếu thiếu lời
  // gọi này thì D5 chỉ đúng một nửa và không test nào của hai làn thấy được.
  assert.ok(/normalizeMonthCountsPerFourWeeks/.test(adminJs),
    'admin.js phải gọi normalizeMonthCountsPerFourWeeks của SchedulerEngine');
  assert.ok(typeof ENGINE.normalizeMonthCountsPerFourWeeks === 'function',
    'SchedulerEngine phải xuất khẩu normalizeMonthCountsPerFourWeeks');
  assert.strictEqual(ENGINE.FAIRNESS_BASE_WEEKS, 4, 'Đơn vị chuẩn là 4 tuần');
});

runTest('1.2: Tháng 5 tuần KHÔNG bị trừ điểm oan ở tháng sau', () => {
  // Người g_1 trực 2 ca mỗi tuần. Ở tháng 4 tuần là 8 ca, ở tháng 5 tuần là 10
  // ca. Quy về 4 tuần thì CẢ HAI phải ra 8 — nếu không, ai tham gia tháng 5
  // tuần sẽ bị bộ xếp ca coi là "đã trực nhiều" và bị ưu tiên thấp hơn.
  seed(1, 2027);
  LS.setItem('ts_scheduler_all_months_v1', JSON.stringify({
    '2026-12': archivedMonth(12, 2026, 5, 'g_1', 2)
  }));
  const fiveWeekHistory = H.buildHistoricalShiftCounts(1, 2027, FAKE_STUDENTS);

  seed(12, 2026);
  LS.setItem('ts_scheduler_all_months_v1', JSON.stringify({
    '2026-11': archivedMonth(11, 2026, 4, 'g_1', 2)
  }));
  const fourWeekHistory = H.buildHistoricalShiftCounts(12, 2026, FAKE_STUDENTS);

  assert.strictEqual(fiveWeekHistory.counts.g_1, 8,
    `10 ca trong tháng 5 tuần phải quy thành 8 ca/4 tuần, thực tế ${fiveWeekHistory.counts.g_1}`);
  assert.strictEqual(fourWeekHistory.counts.g_1, 8,
    `8 ca trong tháng 4 tuần giữ nguyên 8, thực tế ${fourWeekHistory.counts.g_1}`);
  assert.strictEqual(fiveWeekHistory.counts.g_1, fourWeekHistory.counts.g_1,
    'Cùng nhịp 2 ca/tuần thì lịch sử phải BẰNG NHAU dù tháng 4 hay 5 tuần');
});

runTest('1.3: Người có tham gia vẫn được nhận diện sau khi quy đổi', () => {
  // Quy đổi nhân với 4/N > 0 nên 0 vẫn là 0 và dương vẫn dương: tập "người
  // tham gia tháng đó" không được đổi.
  seed(1, 2027);
  LS.setItem('ts_scheduler_all_months_v1', JSON.stringify({
    '2026-12': archivedMonth(12, 2026, 5, 'g_1', 2)
  }));
  const hist = H.buildHistoricalShiftCounts(1, 2027, FAKE_STUDENTS);
  assert.deepStrictEqual(hist.monthsUsed, ['2026-12'], 'Phải dùng đúng tháng 12/2026');
  assert.ok(hist.counts.g_1 > 0, 'Người có trực phải có số > 0');
  assert.ok(Object.prototype.hasOwnProperty.call(hist.counts, 'g_2'),
    'Người không có lịch sử vẫn nhận mức trung bình nhóm');
});

// ============================================================================
group('GROUP 2: MẪU SỐ "X/N CA" CỦA ADMIN KHỚP totalShiftsInMonth CỦA SCHEDULER');
// ============================================================================

runTest('2.1: 12/2026 — cả hai bên đều nói 48 ca phải lấp (50 ô trừ 2 ca nghỉ lễ)', () => {
  const weeks = CAL.getMonthWeeks(2026, 12);
  let closed = 0;
  weeks.forEach(w => { closed += (CAL.getHolidayShiftIds(w) || []).length; });
  assert.strictEqual(weeks.length, 5, '12/2026 có 5 tuần');
  assert.strictEqual(closed, 2, 'Thứ Sáu 01/01/2027 đóng 2 ca (T6_S, T6_C)');

  seedMonth(12, 2026, fakeSchedule(12, 2026, 5, { calendar: weeks }));
  H.loadData();
  assert.strictEqual(H.getMonthShiftTotal(), 48,
    `Mẫu số KPI phải là 48, thực tế ${H.getMonthShiftTotal()}`);
  assert.strictEqual(H.getMonthShiftTotal(), weeks.length * ENGINE.SHIFTS.length - closed,
    'Mẫu số KPI phải đúng bằng "số ô − số ca nghỉ lễ"');
});

runTest('2.2: 11/2026 — tháng không ngày lễ vẫn là 40 ca', () => {
  const weeks = CAL.getMonthWeeks(2026, 11);
  seedMonth(11, 2026, fakeSchedule(11, 2026, 4, { calendar: weeks }));
  H.loadData();
  assert.strictEqual(H.getMonthShiftTotal(), 40, 'Tháng 4 tuần, không ngày lễ = 40 ca');
});

runTest('2.3: Bộ xếp ca thật của 12/2026 cũng báo 48 ca mở', () => {
  // Chữ ký thật: runMonthSchedule(allStudents, year, month, options).
  const result = ENGINE.runMonthSchedule(FAKE_STUDENTS, 2026, 12);
  assert.strictEqual(result.weeks.length, 5, 'Phải xếp 5 tuần');
  assert.strictEqual(result.totalShiftsInMonth, 48,
    `totalShiftsInMonth phải là 48 (đã trừ ngày lễ), thực tế ${result.totalShiftsInMonth}`);
  assert.strictEqual(result.closedShiftsInMonth, 2, 'Phải ghi nhận 2 ca đóng');
});

// ============================================================================
group('GROUP 3: D4 — CHUYỂN KỲ 12/2026 RỒI ĐƯA THẲNG CHO BỘ XẾP CA');
// ============================================================================

runTest('3.1: Ca gán tay được dời theo NGÀY THẬT khi tháng đổi từ 4 sang 5 tuần', () => {
  // Lịch cũ (quy tắc 4 tuần) của 12/2026: tuần 1 bắt đầu 07/12.
  // Ca gán tay ở "tuần 1, T2_S" nghĩa là NGÀY 07/12/2026.
  // Lịch mới có thêm tuần 30/11 ở đầu, nên 07/12 giờ thuộc TUẦN 2.
  const legacy = CAL.getLegacyMonthWeeks(2026, 12);
  assert.ok(legacy && legacy.length === 4, 'Lịch cũ của 12/2026 phải có 4 tuần');

  const stored = fakeSchedule(12, 2026, 4, { calendar: legacy });
  const manual = { 1: { T2_S: { oldMember: { id: 'g_1', studentId: '9900101', fullName: 'Nguyen Gia Lap Mot' } } } };
  seedMonth(12, 2026, stored, manual);
  H.loadData();

  const after = JSON.parse(LS.getItem('ts_scheduler_manual_slots') || '{}')['2026-12'] || {};
  assert.ok(!(after[1] && after[1].T2_S),
    'Ca gán tay KHÔNG được ở lại tuần 1 (tuần 1 mới là 30/11, không phải 07/12)');
  assert.ok(after[2] && after[2].T2_S,
    'Ca gán tay của ngày 07/12 phải chuyển sang tuần 2 của lịch mới');
  assert.strictEqual(after[2].T2_S.oldMember.id, 'g_1', 'Phải giữ đúng người');
});

runTest('3.2: Tháng đã chuyển kỳ có 5 tuần với ngày thật đúng', () => {
  const sched = JSON.parse(LS.getItem('ts_scheduler_month_result') || '{}');
  assert.strictEqual((sched.weeks || []).length, 5, 'Sau chuyển kỳ phải có 5 tuần');
  // `days` là ĐỐI TƯỢNG khoá theo T2…T6, không phải mảng.
  const weeks = CAL.getMonthWeeks(2026, 12);
  assert.strictEqual(weeks[0].days.T2.fullDate, '2026-11-30', 'Tuần 1 bắt đầu 30/11/2026');
  assert.strictEqual(weeks[4].days.T6.fullDate, '2027-01-01',
    'Tuần 5 kết thúc 01/01/2027 — ĐÚNG NĂM 2027, không phải 2026');
});

runTest('3.3: Chạy chuyển kỳ lần hai KHÔNG đổi gì (idempotent)', () => {
  const before = LS.getItem('ts_scheduler_manual_slots');
  const schedBefore = LS.getItem('ts_scheduler_month_result');
  H.loadData();
  assert.strictEqual(LS.getItem('ts_scheduler_manual_slots'), before,
    'Sổ gán tay phải y nguyên ở lần nạp thứ hai');
  assert.strictEqual((JSON.parse(LS.getItem('ts_scheduler_month_result')).weeks || []).length,
    (JSON.parse(schedBefore).weeks || []).length, 'Số tuần không được nhân lên');
});

runTest('3.4: Bộ xếp ca nhận tháng đã chuyển kỳ và né đúng ca gán tay + ngày lễ', () => {
  const manualSlots = { 2: { T2_S: { oldMember: { id: 'g_1', studentId: '9900101', fullName: 'Nguyen Gia Lap Mot' } } } };
  const result = ENGINE.runMonthSchedule(FAKE_STUDENTS, 2026, 12, { manualSlots });
  assert.strictEqual(result.weeks.length, 5, 'Phải xếp đủ 5 tuần');

  const week5 = result.weeks[4];
  ['T6_S', 'T6_C'].forEach((id) => {
    const slot = week5.scheduleTable[id];
    assert.strictEqual(slot.capacity, 0, `${id} của tuần 5 phải có capacity 0`);
    assert.strictEqual(slot.status, 'closed', `${id} của tuần 5 phải ở trạng thái closed`);
    assert.strictEqual(slot.oldMember, null, `${id} không được có người`);
    assert.strictEqual(slot.newMember, null, `${id} không được có người`);
  });
  assert.strictEqual(week5.scheduleTable.T6_S.closedReason, CAL.HOLIDAY_LABEL,
    'Lý do đóng phải dùng đúng nhãn dùng chung "Nghỉ lễ"');
});

// ============================================================================
group('GROUP 4: CỔNG SINH VIÊN GỬI {1…5} → cloud_sync PHẢI GIỮ TUẦN 5');
// ============================================================================

runTest('4.1: weekKeysForMonth đọc đúng số tuần của tháng trong payload', () => {
  assert.deepStrictEqual(hostArray(SYNC.weekKeysForMonth('2026-12')), ['1', '2', '3', '4', '5'],
    '12/2026 phải có 5 khoá tuần');
  assert.deepStrictEqual(hostArray(SYNC.weekKeysForMonth('2026-11')), ['1', '2', '3', '4'],
    '11/2026 phải có 4 khoá tuần');
});

runTest('4.2: Ca rảnh tuần 5 KHÔNG bị xoá im lặng ở biên hợp nhất', () => {
  // Đây là lỗi mà cả cổng sinh viên và bộ nhập đều báo "đã gửi" trong khi
  // admin không bao giờ nhận được: WEEK_KEYS cũ chỉ có 1..4.
  const payload = { 1: ['T2_S'], 2: ['T3_S'], 3: ['T4_S'], 4: ['T5_S'], 5: ['T6_S'] };
  const safe = SYNC.sanitizeWeeklyAvailability(payload, SYNC.weekKeysForMonth('2026-12'));
  assert.ok(safe, 'Payload 5 tuần phải được chấp nhận');
  assert.deepStrictEqual(hostArray(safe['5']), ['T6_S'], 'Tuần 5 phải còn nguyên sau khi lọc');
  assert.strictEqual(Object.keys(safe).length, 5, 'Phải trả về đủ 5 khoá tuần');
});

runTest('4.3: Tuần thiếu trong payload = 0 ca (mảng rỗng), không phải undefined', () => {
  // Firebase bỏ mảng rỗng, nên một bản ghi 5 tuần quay về có thể chỉ còn
  // {1,5}. D3 nói tuần thiếu = 0 ca, và phải đọc được chứ không "undefined".
  const safe = SYNC.sanitizeWeeklyAvailability({ 1: ['T2_S'], 5: ['T6_S'] }, SYNC.weekKeysForMonth('2026-12'));
  assert.deepStrictEqual(hostArray(safe['3']), [], 'Tuần giữa bị thiếu phải là mảng rỗng');
  assert.deepStrictEqual(hostArray(safe['5']), ['T6_S'], 'Tuần 5 vẫn giữ');
});

runTest('4.4: Lịch nền và đồng bộ đồng ý về danh sách khoá tuần của tháng', () => {
  // Hai module học số tuần bằng hai đường khác nhau (helper trực tiếp vs khoá
  // tháng trong payload); nếu chúng lệch nhau thì dữ liệu rơi ở giữa.
  [['2026-12', 12, 2026], ['2026-11', 11, 2026], ['2027-01', 1, 2027]].forEach(([key, m, y]) => {
    assert.deepStrictEqual(hostArray(SYNC.weekKeysForMonth(key)), hostArray(CAL.weekKeys(CAL.getWeekCount(m, y))),
      `Khoá tuần của ${key} phải giống nhau ở cả hai module`);
  });
});

runTest('4.5: Hồ sơ kiểu cũ (chỉ có danh sách ca phẳng) được nhân ra đủ N tuần', () => {
  // Đây là đường dữ liệu của CTV đăng ký trước khi có lịch 5 tuần.
  const prepared = CAL.prepareStudentRegistration(
    { id: 'g_9', availableShifts: ['T2_S'] }, { month: 12, year: 2026 });
  const keys = Object.keys(prepared.monthlyAvailableShifts).sort();
  assert.deepStrictEqual(keys, ['1', '2', '3', '4', '5'],
    `Hồ sơ cũ mở trong tháng 5 tuần phải có đủ 5 tuần, thực tế ${keys.join(',')}`);
});

// ============================================================================
group('GROUP 5: NHẬP GOOGLE FORM 5 CỘT TUẦN → QUA ĐƯỢC BIÊN HỢP NHẤT');
// ============================================================================

/**
 * Bộ nhập Google Form chỉ CẬP NHẬT CTV đã có trong danh sách, nên phải nạp sẵn
 * danh sách chứa đúng các MSSV GIẢ của fixture rồi mới phân tích file.
 */
function analyzeFixtureImport() {
  const { GOOGLE_FORM_5WEEKS_CSV } = require('./fixtures/google_form_5weeks.js');
  const helper = global.window.csvImportTestHelper;
  assert.ok(helper && typeof helper.analyzeGoogleFormCsv === 'function',
    'admin.js phải export window.csvImportTestHelper');

  seed(12, 2026);
  LS.setItem('ts_scheduler_students', JSON.stringify([
    { id: 'i_31', studentId: '99000031', fullName: 'Mau Gia Lap 31', role: 'old', availableShifts: [], monthlyAvailableShifts: {} },
    { id: 'i_32', studentId: '99000032', fullName: 'Mau Gia Lap 32', role: 'new', availableShifts: [], monthlyAvailableShifts: {} },
    { id: 'i_33', studentId: '99000033', fullName: 'Mau Gia Lap 33', role: 'new', availableShifts: [], monthlyAvailableShifts: {} }
  ]));
  H.loadData();
  return helper.analyzeGoogleFormCsv(GOOGLE_FORM_5WEEKS_CSV, { month: 12, year: 2026 });
}

runTest('5.1: Bản nhập 5 tuần giữ được tuần 5 sau khi qua cloud_sync', () => {
  const report = analyzeFixtureImport();
  assert.strictEqual(report.weekCount, 5, 'Bản nhập phải nhận ra tháng có 5 tuần');

  const withWeek5 = (report.candidates || []).filter(c =>
    c.monthlyAvailableShifts && (c.monthlyAvailableShifts[5] || []).length > 0);
  assert.ok(withWeek5.length > 0,
    `Fixture phải có người chọn ca ở tuần 5 (candidates=${(report.candidates || []).length})`);

  const safe = SYNC.sanitizeWeeklyAvailability(
    withWeek5[0].monthlyAvailableShifts, SYNC.weekKeysForMonth('2026-12'));
  assert.ok(safe, 'Dữ liệu nhập phải qua được bộ lọc đồng bộ');
  assert.deepStrictEqual(hostArray(safe['5']), hostArray(withWeek5[0].monthlyAvailableShifts[5]),
    'Ca tuần 5 vừa nhập phải còn nguyên sau khi qua cloud_sync');
});

runTest('5.2: Ngày 30/11 vào tuần 1 và ngày lễ 01/01 bị bỏ khi nhập', () => {
  // 30/11/2026 thuộc THÁNG 11 nhưng là tuần 1 của tháng 12 theo quy tắc mới:
  // bản nhập phải ánh xạ theo NGÀY THẬT, không theo tháng của con số.
  const report = analyzeFixtureImport();
  const c31 = (report.candidates || []).find(c => c.studentId === '99000031');
  assert.ok(c31, 'Phải nhận ra CTV 99000031');
  assert.ok((c31.monthlyAvailableShifts[1] || []).indexOf('T2_S') >= 0,
    'Ca "Thứ Hai (30/11) - Ca Sáng" phải vào TUẦN 1 của tháng 12');
  assert.ok((c31.monthlyAvailableShifts[5] || []).indexOf('T6_C') < 0,
    'Ca của ngày nghỉ lễ 01/01 KHÔNG được nhận vào tuần 5');
  assert.ok(report.stats && report.stats.holidaySelections > 0,
    'Phải đếm được số lựa chọn rơi vào ngày nghỉ lễ');
});

runTest('5.3: MSSV lạ được báo rõ cho admin, không nhập âm thầm', () => {
  const report = analyzeFixtureImport();
  assert.ok((report.unmatchedStudentIds || []).indexOf('99000099') >= 0,
    'MSSV chưa có trong danh sách CTV phải được liệt kê để admin quyết định');
  assert.ok(!(report.candidates || []).some(c => c.studentId === '99000099'),
    'MSSV lạ KHÔNG được tự tạo thành CTV mới');
});

// ============================================================================
group('GROUP 6: NGÀY NGHỈ LỄ 01/01 — LỊCH, XẾP CA VÀ CHẤM CÔNG NÓI CÙNG MỘT ĐIỀU');
// ============================================================================

runTest('6.1: Cả ba module đều coi 01/01/2027 là ngày đóng', () => {
  assert.strictEqual(CAL.isHoliday('2027-01-01'), true, 'Lịch: 01/01 là ngày lễ');
  assert.strictEqual(CAL.HOLIDAY_LABEL, 'Nghỉ lễ', 'Nhãn dùng chung là "Nghỉ lễ"');
  const weeks = CAL.getMonthWeeks(2026, 12);
  assert.deepStrictEqual(hostArray(CAL.getHolidayShiftIds(weeks[4])).sort(), ['T6_C', 'T6_S'],
    'Tuần 5 của 12/2026 đóng đúng hai ca thứ Sáu');
});

runTest('6.2: Chấm công KHÔNG tính công cho ca rơi vào ngày lễ', () => {
  // Kể cả khi lịch cũ còn sót người ở ô đó (gán tay trước khi 01/01 thành lễ).
  const weeks = CAL.getMonthWeeks(2026, 12);
  const sched = fakeSchedule(12, 2026, 5, { calendar: weeks });
  const person = { id: 'g_1', studentId: '9900101', fullName: 'Nguyen Gia Lap Mot' };
  sched.weeks[4].scheduleTable.T6_S.oldMember = person;   // ngày lễ 01/01
  sched.weeks[4].scheduleTable.T5_S.oldMember = person;   // ngày thường 31/12

  const calc = (global.window.PayrollEvents && global.window.PayrollEvents.PayrollCalculator)
    || global.window.PayrollCalculator;
  assert.ok(calc && typeof calc.calculateOfficeShifts === 'function',
    'Phải lấy được PayrollCalculator.calculateOfficeShifts');
  const office = calc.calculateOfficeShifts(person, sched);
  assert.strictEqual(office.count, 1,
    `Chỉ được tính 1 công (31/12), ngày lễ 01/01 không tính — thực tế ${office.count}`);
  assert.ok(!office.details.some(d => d.indexOf('T6_S') >= 0),
    'Chi tiết công không được chứa ca của ngày lễ');
});

// ============================================================================
group('GROUP 7: HAI THỨ PHẢI ĐI CÙNG BẢN DEPLOY (token ?v= và Rules)');
// ============================================================================

runTest('7.1: Token ?v= đã đổi khỏi giá trị trước và vẫn DUY NHẤT trên cả hai trang', () => {
  // Nếu không đổi token, một máy đang cache có thể chạy js/student.js MỚI với
  // js/month_calendar.js CŨ: 5 thẻ tuần trên một lịch 4 tuần, đúng kiểu mất
  // dữ liệu im lặng mà cả thay đổi này sinh ra để chặn.
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const html = indexHtml + fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  const tokens = new Set((html.match(/\?v=([A-Za-z0-9_]+)/g) || []).map(s => s.slice(3)));
  assert.strictEqual(tokens.size, 1, `Chỉ được dùng MỘT token, đang có: ${[...tokens].join(', ')}`);
  assert.ok(!tokens.has('20261127_lookup'),
    'Token phải được đổi khỏi giá trị của bản trước (20261127_lookup)');
});

runTest('7.2: Rules cho phép weekNum tới 5 và email chủ sở hữu không đổi', () => {
  const rules = fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8');
  assert.ok(/weekNum'\)\.val\(\) <= 5/.test(rules) || /weekNum'\)\.val\(\) *<= *5/.test(rules),
    'database.rules.json phải nới weekNum lên 5');
  assert.ok(!/weekNum'\)\.val\(\) *<= *4/.test(rules),
    'Không được còn chặn weekNum ở 4');
  const emails = new Set(rules.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []);
  assert.strictEqual(emails.size, 1,
    `Chỉ được có MỘT email chủ sở hữu trong Rules, đang có ${emails.size}`);
});

// ============================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passed}/${total} TESTS ĐẠT CHUẨN (${Math.round((passed / total) * 100)}%)`);
console.log('================================================================\n');

module.exports = { passed, total, failed: total - passed };

if (require.main === module && passed !== total) {
  process.exitCode = 1;
}
