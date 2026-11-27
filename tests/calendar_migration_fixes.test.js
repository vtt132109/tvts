/**
 * ============================================================================
 * AUTOMATED TEST SUITE: CHUYỂN KỲ MỘT LẦN 12/2026 (4 -> 5 TUẦN)
 * ============================================================================
 * Khoá lại các lỗi của bước chuyển kỳ D4 (js/admin.js
 * migrateStoredMonthsToCurrentCalendar + js/month_calendar.js
 * planMonthMigration/migrateStoredMonths):
 *
 *  A. Ca rảnh theo tuần của tháng đăng ký bị chuyển kỳ được dời theo NGÀY
 *     THẬT (một lần, có dấu đi kèm bản ghi CTV), không lệch sớm một tuần.
 *  B. Tháng được chuyển kỳ lúc chưa mở vẫn đủ 10 ô/tuần và có ca gán tay khi
 *     được mở.
 *  C. Ô gán tay chỉ còn ở cờ manuallyEdited (máy không có sổ tay) được thu
 *     vào sổ tay trước khi dựng lại khung.
 *  D. Lịch đang mở lệch lịch được chuyển kỳ kể cả khi kho tháng đã mới; chuyển
 *     kỳ tháng khác không thay lịch đang mở; khôi phục sao lưu cũ chuyển kỳ ngay.
 *  E. Chuyển kỳ lúc nạp trang không đánh dấu dirty/đẩy; thông báo/nhật ký chỉ một lần.
 *  F. switchAdminMonth không chép lịch thiếu month/year sang tháng đích.
 *
 * Dữ liệu trong file này là GIẢ (tên và MSSV bịa). KHÔNG có mạng: Cloud là
 * một đối tượng giả chỉ đếm số lần gọi.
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


// 2. Dữ liệu GIẢ (tên và MSSV bịa) ------------------------------------------
function fakeStudents() {
  return [
    {
      id: 'f_1', studentId: '9900001', fullName: 'Le Thi Gia Lap', role: 'old',
      availableShifts: ['T2_S', 'T5_C'],
      // Đăng ký theo lịch CŨ 4 tuần: tuần 1 = 07/12 (T2), tuần 4 = 28/12–01/01.
      monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: ['T5_C'] }
    },
    {
      id: 'f_2', studentId: '9900002', fullName: 'Pham Van Bia Dat', role: 'new',
      availableShifts: ['T2_S', 'T6_S'],
      // T6 của tuần 4 cũ là 01/01/2027 — ngày nghỉ lễ.
      monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: ['T6_S'] }
    },
    {
      id: 'f_3', studentId: '9900003', fullName: 'Tran Thi Mau Thu', role: 'new',
      availableShifts: ['T3_S'],
      // Đã gửi theo biểu mẫu MỚI 5 tuần: khoá tuần đã đúng nghĩa.
      registeredWeekCount: 5,
      monthlyAvailableShifts: { 1: ['T3_S'], 2: [], 3: [], 4: [], 5: [] }
    }
  ];
}

const KEYS = {
  STUDENTS: 'ts_scheduler_students',
  MONTH: 'ts_scheduler_month_result',
  ALL: 'ts_scheduler_all_months_v1',
  MANUAL: 'ts_scheduler_manual_slots',
  ACTIVE: 'ts_scheduler_active_month_v1',
  AVAIL: 'ts_scheduler_availability_month_v1',
  AUDIT: 'ts_scheduler_audit_log_v1',
  BACKUPS: 'ts_scheduler_web_backups_v1'
};

function seed(month, year, opts) {
  const o = opts || {};
  LS.clear();
  SS.clear();
  LS.setItem(KEYS.STUDENTS, JSON.stringify(o.students || fakeStudents()));
  LS.setItem(KEYS.ACTIVE, JSON.stringify({ month, year }));
  LS.setItem(KEYS.AVAIL, o.availabilityMonth || `${year}-${String(month).padStart(2, '0')}`);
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
const SHIFTS = global.window.SchedulerEngine.SHIFTS;

// 3. Test runner (tuần tự, hỗ trợ async) ------------------------------------
const tests = [];
function runTest(name, fn) { tests.push({ name, fn }); }

/** Lịch tháng GIẢ: đủ 10 ô mỗi tuần, tuỳ chọn lịch tuần đi kèm. */
function fakeSchedule(month, year, weekCount, calendar) {
  const weeks = [];
  for (let w = 1; w <= weekCount; w++) {
    const scheduleTable = {};
    SHIFTS.forEach((shift) => {
      scheduleTable[shift.id] = {
        shiftId: shift.id, shiftInfo: shift, capacity: 2,
        oldMember: null, newMember: null, thirdMember: null,
        status: 'empty', manuallyEdited: false
      };
    });
    const week = { weekNumber: w, month, year, scheduleTable };
    if (calendar) week.calendarInfo = calendar[w - 1] || null;
    weeks.push(week);
  }
  const sched = { month, year, totalWeeks: weekCount, weeks };
  if (calendar) sched.calendarWeeks = calendar;
  return sched;
}

const legacyDec = () => fakeSchedule(12, 2026, 4, CAL.getLegacyMonthWeeks(12, 2026));
const currentDec = () => fakeSchedule(12, 2026, 5, CAL.getMonthWeeks(12, 2026));
const nov = () => fakeSchedule(11, 2026, 4, CAL.getMonthWeeks(11, 2026));
const member = (id) => ({ id, studentId: id, fullName: `CTV ${id}` });

function students() { return JSON.parse(LS.getItem(KEYS.STUDENTS) || '[]'); }
function byId(list, id) { return list.find(s => s.id === id); }
function manualMap() { return JSON.parse(LS.getItem(KEYS.MANUAL) || '{}'); }
function migrateAuditRows() {
  const raw = JSON.parse(LS.getItem(KEYS.AUDIT) || '[]');
  const rows = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.entries) ? raw.entries : []);
  return rows.filter(r => JSON.stringify(r).indexOf('MONTH_CALENDAR_MIGRATE') !== -1).length;
}
function migrateAuditTexts() {
  const raw = JSON.parse(LS.getItem(KEYS.AUDIT) || '[]');
  const rows = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.entries) ? raw.entries : []);
  return rows.map(r => JSON.stringify(r)).filter(t => t.indexOf('MONTH_CALENDAR_MIGRATE') !== -1);
}
function slotCounts(schedule) {
  return schedule.weeks.map(w => Object.keys(w.scheduleTable || {}).length);
}

/** CloudSyncManager GIẢ: chỉ đếm số lần đánh dấu dirty / đẩy. KHÔNG có mạng. */
function installFakeCloud(enabled) {
  const calls = { dirty: 0, push: 0 };
  global.window.CloudSyncManager = {
    getConfig: () => ({ enabled, databaseUrl: enabled ? 'https://example.invalid' : '' }),
    markLocalDirty: () => { calls.dirty++; return true; },
    pushToCloud: () => { calls.push++; return Promise.resolve({ success: true }); },
    triggerAutoPush: () => {}
  };
  return calls;
}
function removeFakeCloud() { delete global.window.CloudSyncManager; }

console.log('================================================================');
console.log('🗓️  BẮT ĐẦU KIỂM THỬ - CHUYỂN KỲ 12/2026 (CA RẢNH, GÁN TAY, MỘT LẦN)');
console.log('================================================================');

// ============================================================================
// A. Ca rảnh của tháng chuyển kỳ được dời theo NGÀY THẬT
// ============================================================================

runTest('A1: remapWeeklyAvailability dời {1:[T2_S],4:[T5_C]} cũ -> {2:[T2_S],5:[T5_C]}', () => {
  const out = CAL.remapWeeklyAvailability({ 1: ['T2_S'], 2: [], 3: [], 4: ['T5_C'] }, { month: 12, year: 2026 });
  assert.deepStrictEqual(out.weekly, { 1: [], 2: ['T2_S'], 3: [], 4: [], 5: ['T5_C'] });
  assert.strictEqual(out.moved, 2, 'Hai ca phải được dời');
  assert.deepStrictEqual(out.uncoveredWeeks, [1], 'Tuần 1 mới (30/11–04/12) không có trong lịch cũ');
});

runTest('A2: remapWeeklyAvailability bỏ ca rơi vào ngày nghỉ lễ 01/01', () => {
  const out = CAL.remapWeeklyAvailability({ 4: ['T6_S', 'T2_C'] }, { month: 12, year: 2026 });
  assert.deepStrictEqual(out.weekly[5], ['T2_C'], 'Chỉ còn ca không phải ngày lễ');
  assert.strictEqual(out.dropped.length, 1);
  assert.strictEqual(out.dropped[0].cause, 'holiday');
  assert.strictEqual(out.dropped[0].fullDate, '2027-01-01');
});

runTest('A3: loadData dời ca rảnh của CTV khi tháng đăng ký 12/2026 được chuyển kỳ', () => {
  seed(12, 2026);
  const legacy = legacyDec();
  LS.setItem(KEYS.MONTH, JSON.stringify(legacy));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacy }));
  H.loadData();

  const list = students();
  const s1 = byId(list, 'f_1');
  assert.deepStrictEqual(s1.monthlyAvailableShifts, { 1: [], 2: ['T2_S'], 3: [], 4: [], 5: ['T5_C'] },
    'T2 07/12 phải ở tuần 2, T5 31/12 phải ở tuần 5');
  assert.deepStrictEqual(s1.availableShifts.slice().sort(), ['T2_S', 'T5_C']);
  assert.strictEqual(s1.availabilityCalendar, '2026-11-30', 'Phải đóng dấu lịch đã dời');
  const s2 = byId(list, 'f_2');
  assert.deepStrictEqual(s2.monthlyAvailableShifts, { 1: [], 2: ['T2_S'], 3: [], 4: [], 5: [] },
    'Ca ngày lễ 01/01 phải bị bỏ, không thành Thứ Sáu 25/12');
  const s3 = byId(list, 'f_3');
  assert.deepStrictEqual(s3.monthlyAvailableShifts, { 1: ['T3_S'], 2: [], 3: [], 4: [], 5: [] },
    'Đăng ký theo biểu mẫu 5 tuần mới không được dời');
  // Trong RAM cũng phải là bản đã dời (bộ xếp ca đọc state.students).
  assert.deepStrictEqual(byId(H.getState().students, 'f_1').monthlyAvailableShifts[2], ['T2_S']);
});

runTest('A4: Dời ca rảnh chạy MỘT lần: bản 4 tuần quay lại (kéo Cloud cũ) không dời lần hai', () => {
  seed(12, 2026);
  const legacy = legacyDec();
  LS.setItem(KEYS.MONTH, JSON.stringify(legacy));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacy }));
  H.loadData();
  const afterFirst = JSON.stringify(students());
  // Cloud chưa nhận bản đã chuyển kỳ: lịch 4 tuần quay lại, ca rảnh đã dời.
  LS.setItem(KEYS.MONTH, JSON.stringify(legacy));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacy }));
  H.loadData();
  assert.strictEqual(JSON.stringify(students()), afterFirst, 'Ca rảnh không được dời thêm một tuần nữa');
});

runTest('A5: Tháng chuyển kỳ KHÔNG phải tháng đăng ký -> ca rảnh giữ nguyên', () => {
  seed(12, 2026, { availabilityMonth: '2027-01' });
  const legacy = legacyDec();
  LS.setItem(KEYS.MONTH, JSON.stringify(legacy));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacy }));
  const before = JSON.stringify(fakeStudents().map(s => s.monthlyAvailableShifts));
  H.loadData();
  assert.strictEqual(JSON.stringify(students().map(s => s.monthlyAvailableShifts)), before);
});

runTest('A6: Thông báo nói rõ số CTV được dời ca rảnh và tuần chưa ai đăng ký', () => {
  seed(12, 2026);
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  H.loadData();
  const msg = migrateAuditTexts().join(' ');
  assert.ok(/2 CTV/.test(msg), `Phải nêu 2 CTV được dời, thực tế: ${msg}`);
  assert.ok(/Tuần 1 \(30\/11 → 04\/12\)/.test(msg), `Phải nêu tuần 1 chưa ai đăng ký: ${msg}`);
});

// ============================================================================
// B. Tháng được chuyển kỳ lúc CHƯA mở vẫn đủ ô + ca gán tay khi mở
// ============================================================================

runTest('B1: Đang mở 11/2026, chuyển kỳ 12/2026 trong kho, rồi mở 12/2026 -> đủ ô + ca gán tay', async () => {
  seed(11, 2026);
  const n = nov();
  LS.setItem(KEYS.MONTH, JSON.stringify(n));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-11': n, '2026-12': legacyDec() }));
  LS.setItem(KEYS.MANUAL, JSON.stringify({
    '2026-12': { 1: { T2_S: { oldId: 'f_1', newId: null, thirdId: null } } }
  }));
  H.loadData();
  assert.strictEqual(H.getState().monthSchedule.month, 11, 'Tiền đề: vẫn đang mở 11/2026');
  assert.strictEqual(JSON.parse(LS.getItem(KEYS.ALL))['2026-12'].weeks.length, 5, 'Tiền đề: 12/2026 đã chuyển kỳ');

  await H.switchAdminMonth(12, 2026, false);
  const sched = H.getState().monthSchedule;
  assert.strictEqual(sched.weeks.length, 5);
  assert.deepStrictEqual(slotCounts(sched), [10, 10, 10, 10, 10], 'Mỗi tuần phải đủ 10 ô ca');
  const slot = sched.weeks[1].scheduleTable.T2_S;
  assert.ok(slot && slot.oldMember && slot.oldMember.id === 'f_1',
    'Ca gán tay 07/12 (tuần 2 mới) phải được áp lại');
  assert.strictEqual(sched.weeks[4].scheduleTable.T6_S.status, 'closed', 'Ngày lễ 01/01 phải đóng sẵn');
});

runTest('B2: loadData trên khung chuyển kỳ thiếu ô (tháng đang mở) -> bù đủ ô và áp ca gán tay', () => {
  seed(12, 2026);
  const plan = CAL.planMonthMigration({ month: 12, year: 2026, schedule: legacyDec() });
  const skeleton = plan.schedule;
  LS.setItem(KEYS.MONTH, JSON.stringify(skeleton));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': skeleton }));
  LS.setItem(KEYS.MANUAL, JSON.stringify({
    '2026-12': { 2: { T2_S: { oldId: 'f_1', newId: null, thirdId: null, fullDate: '2026-12-07' } }, __cal: '2026-11-30' }
  }));
  H.loadData();
  const sched = H.getState().monthSchedule;
  assert.deepStrictEqual(slotCounts(sched), [10, 10, 10, 10, 10]);
  assert.strictEqual(sched.weeks[1].scheduleTable.T2_S.oldMember.id, 'f_1');
});

// ============================================================================
// C. Ô gán tay chỉ còn ở cờ manuallyEdited được thu vào sổ tay trước khi dựng lại
// ============================================================================

runTest('C1: planMonthMigration thu ô manuallyEdited theo ngày thật khi sổ tay trống', () => {
  const legacy = legacyDec();
  Object.assign(legacy.weeks[0].scheduleTable.T2_S, {
    oldMember: member('f_1'), newMember: member('f_2'), manuallyEdited: true, status: 'full'
  });
  const plan = CAL.planMonthMigration({ month: 12, year: 2026, schedule: legacy, manualSlots: {} });
  assert.strictEqual(plan.needed, true);
  const rec = plan.manualSlots[2] && plan.manualSlots[2].T2_S;
  assert.ok(rec, '07/12 (tuần 1 cũ) phải vào tuần 2 mới');
  assert.strictEqual(rec.oldId, 'f_1');
  assert.strictEqual(rec.newId, 'f_2');
  assert.strictEqual(rec.fullDate, '2026-12-07');
  assert.strictEqual(plan.manualSlots[CAL.MANUAL_STAMP_KEY], '2026-11-30');
  assert.strictEqual(plan.kept, 1);
  assert.ok(/1 ca gán tay đã được giữ/.test(plan.message), plan.message);
});

runTest('C2: Bản ghi sổ tay của máy này THẮNG ô manuallyEdited cùng ngày', () => {
  const legacy = legacyDec();
  Object.assign(legacy.weeks[0].scheduleTable.T2_S, { oldMember: member('f_2'), manuallyEdited: true });
  const plan = CAL.planMonthMigration({
    month: 12, year: 2026, schedule: legacy,
    manualSlots: { 1: { T2_S: { oldId: 'f_1', newId: null, thirdId: null } } }
  });
  assert.strictEqual(plan.manualSlots[2].T2_S.oldId, 'f_1', 'Sổ tay máy này phải thắng');
  assert.strictEqual(plan.kept, 1, 'Cùng một ô không được đếm hai lần');
});

runTest('C3: loadData trên máy không có sổ tay vẫn giữ ca gán tay từ lịch đã lưu', () => {
  seed(12, 2026);
  const legacy = legacyDec();
  Object.assign(legacy.weeks[0].scheduleTable.T2_S, {
    oldMember: member('f_1'), newMember: member('f_2'), manuallyEdited: true, status: 'full'
  });
  LS.setItem(KEYS.MONTH, JSON.stringify(legacy));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacy }));
  H.loadData();
  const slot = H.getState().monthSchedule.weeks[1].scheduleTable.T2_S;
  assert.strictEqual(slot.oldMember && slot.oldMember.id, 'f_1', 'Người cũ phải còn ở 07/12');
  assert.strictEqual(slot.newMember && slot.newMember.id, 'f_2', 'Người mới phải còn ở 07/12');
  assert.strictEqual(manualMap()['2026-12'][2].T2_S.fullDate, '2026-12-07');
});

// ============================================================================
// D. Lịch đang mở cũ / mới hơn kho tháng
// ============================================================================

runTest('D1: Lịch đang mở 4 tuần cũ được chuyển kỳ dù kho đã có bản 5 tuần', () => {
  seed(12, 2026);
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': currentDec() }));
  LS.setItem(KEYS.MANUAL, JSON.stringify({
    '2026-12': {
      1: { T2_S: { oldId: 'f_1', newId: null, thirdId: null, fullDate: '2026-11-30' } },
      2: { T2_S: { oldId: 'f_2', newId: null, thirdId: null, fullDate: '2026-12-07' } },
      __cal: '2026-11-30'
    }
  }));
  H.loadData();
  const sched = H.getState().monthSchedule;
  assert.strictEqual(sched.weeks.length, 5, 'Không được giữ lịch 4 tuần cũ');
  assert.strictEqual(CAL.getStoredWeeks(sched)[0].startFullDate, '2026-11-30');
  assert.strictEqual(sched.weeks[0].scheduleTable.T2_S.oldMember.id, 'f_1', 'Ca 30/11 phải còn');
  assert.strictEqual(sched.weeks[1].scheduleTable.T2_S.oldMember.id, 'f_2', 'Ca 07/12 phải còn');
  const book = manualMap()['2026-12'];
  assert.ok(book[1] && book[1].T2_S, 'Sổ tay không được mất bản ghi 30/11');
  assert.strictEqual(JSON.parse(LS.getItem(KEYS.ALL))['2026-12'].weeks.length, 5,
    'Kho tháng không được bị ghi đè bằng bản 4 tuần');
});

runTest('D2: Chuyển kỳ một tháng KHÁC không thay lịch đang mở bằng bản lưu trữ cũ hơn', () => {
  seed(11, 2026);
  const live = nov();
  live.weeks[0].scheduleTable.T3_S.oldMember = member('f_1');
  live.weeks[0].scheduleTable.T3_S.status = 'partial';
  LS.setItem(KEYS.MONTH, JSON.stringify(live));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-11': nov(), '2026-12': legacyDec() }));
  H.loadData();
  assert.strictEqual(H.getState().monthSchedule.weeks[0].scheduleTable.T3_S.oldMember.id, 'f_1',
    'Lịch đang mở phải giữ ca vừa gán');
  const persisted = JSON.parse(LS.getItem(KEYS.MONTH));
  assert.strictEqual(persisted.weeks[0].scheduleTable.T3_S.oldMember.id, 'f_1',
    'Bản đã lưu cũng phải giữ ca vừa gán');
});

runTest('D3: Khôi phục sao lưu cũ (lịch 4 tuần) chuyển kỳ NGAY trong phiên', async () => {
  seed(12, 2026);
  const cur = currentDec();
  LS.setItem(KEYS.MONTH, JSON.stringify(cur));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': cur }));
  H.loadData();
  LS.setItem(KEYS.BACKUPS, JSON.stringify([{
    id: 'bk_old', name: 'Sao lưu trước mốc', createdAt: Date.now(),
    payload: { monthSchedule: legacyDec(), students: fakeStudents() }
  }]));
  await global.window.WebBackupManager.restoreFromWebBackup('bk_old');
  const sched = H.getState().monthSchedule;
  assert.strictEqual(sched.weeks.length, 5, 'Không được vẽ lịch 4 tuần cũ sau khi khôi phục');
  assert.deepStrictEqual(slotCounts(sched), [10, 10, 10, 10, 10]);
});

// ============================================================================
// E. Chạy đúng một lần: đẩy lên Cloud, thông báo một lần, số ca giữ đúng
// ============================================================================

runTest('E1: Chuyển kỳ khi nạp trang (chưa kéo Cloud) KHÔNG đánh dấu dirty, KHÔNG đẩy', async () => {
  // Đánh dấu dirty lúc nạp trang chặn lượt kéo tự động ngay sau đó (máy cũ
  // hơn Cloud kẹt ở bản cũ). Việc đẩy chỉ diễn ra sau khi kéo về một bản Cloud
  // còn 4 tuần — xem tests/calendar_migration_publish.test.js.
  seed(12, 2026);
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  const calls = installFakeCloud(true);
  try {
    H.loadData();
    await new Promise(r => setTimeout(r, 5));
    assert.strictEqual(H.getState().monthSchedule.weeks.length, 5, 'Tiền đề: đã chuyển kỳ trên máy');
    assert.strictEqual(calls.dirty, 0, 'Không được đánh dấu dirty khi chưa kéo Cloud');
    assert.strictEqual(calls.push, 0, 'Không được đẩy khi chưa biết bản Cloud');
  } finally {
    removeFakeCloud();
  }
});

runTest('E2: Cloud tắt -> chuyển kỳ không đánh dấu dirty, không gọi đẩy', async () => {
  seed(12, 2026);
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  const calls = installFakeCloud(false);
  try {
    H.loadData();
    await new Promise(r => setTimeout(r, 5));
    assert.strictEqual(calls.push, 0, 'Cloud tắt thì tuyệt đối không đẩy');
    assert.strictEqual(calls.dirty, 0);
  } finally {
    removeFakeCloud();
  }
});

runTest('E3: Bản 4 tuần quay lại từ Cloud -> chuyển lại nhưng KHÔNG báo / ghi nhật ký lần hai', () => {
  seed(12, 2026);
  const legacy = legacyDec();
  LS.setItem(KEYS.MONTH, JSON.stringify(legacy));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacy }));
  LS.setItem(KEYS.MANUAL, JSON.stringify({ '2026-12': { 1: { T2_S: { oldId: 'f_1', newId: null, thirdId: null } } } }));
  H.loadData();
  assert.ok(migrateAuditTexts().some(m => /1 ca gán tay đã được giữ/.test(m)), migrateAuditTexts().join(' '));
  const rowsAfterFirst = migrateAuditRows();
  assert.ok(rowsAfterFirst >= 1, 'Lần đầu phải ghi nhật ký');

  // Mô phỏng lượt kéo Cloud chưa có bản 5 tuần.
  LS.setItem(KEYS.MONTH, JSON.stringify(legacy));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacy }));
  H.loadData();
  assert.strictEqual(migrateAuditRows(), rowsAfterFirst, 'Không được ghi thêm dòng nhật ký chuyển kỳ');
  assert.strictEqual(H.getState().monthSchedule.weeks.length, 5, 'Dữ liệu vẫn được chuyển kỳ');
});

runTest('E4: Sổ tay đã mang dấu lịch đích -> thông báo vẫn đếm đúng số ca giữ lại', () => {
  const book = {
    2: { T2_S: { oldId: 'f_1', fullDate: '2026-12-07' } },
    3: { T3_C: { oldId: 'f_2', fullDate: '2026-12-15' } },
    __cal: '2026-11-30'
  };
  const plan = CAL.planMonthMigration({ month: 12, year: 2026, schedule: legacyDec(), manualSlots: book });
  assert.strictEqual(plan.kept, 2, 'Hai ca vẫn được giữ, không phải 0');
  assert.ok(/2 ca gán tay đã được giữ/.test(plan.message), plan.message);
});

// ============================================================================
// F. switchAdminMonth không chép lịch thiếu month/year sang tháng đích
// ============================================================================

runTest('F1: Lịch 10/2026 thiếu month/year, chuyển sang 11/2026 -> 11/2026 là tháng mới', async () => {
  seed(10, 2026);
  const oct = fakeSchedule(10, 2026, 4, CAL.getMonthWeeks(10, 2026));
  oct.weeks[0].scheduleTable.T2_S.oldMember = member('f_1');
  delete oct.month;
  delete oct.year;
  LS.setItem(KEYS.MONTH, JSON.stringify(oct));
  H.loadData();
  assert.strictEqual(H.getState().currentMonth, 10, 'Tiền đề: đang ở 10/2026');

  await H.switchAdminMonth(11, 2026, false);
  const st = H.getState();
  assert.strictEqual(st.currentMonth, 11);
  assert.strictEqual(st.monthSchedule && st.monthSchedule.month, 11,
    'Lịch tháng 11 phải được xếp mới, không phải lịch tháng 10');
  const first = CAL.getStoredWeeks(st.monthSchedule)[0];
  assert.ok(!first || first.startFullDate !== '2026-10-05', 'Không được mang tuần của tháng 10');
  const archive = JSON.parse(LS.getItem(KEYS.ALL));
  assert.ok(!archive['2026-11'] || archive['2026-11'].month === 11, 'Kho 2026-11 không được là lịch tháng 10');
});

runTest('F2: Chuyển sang 12/2026 từ lịch thiếu month/year không sinh thông báo chuyển kỳ giả', async () => {
  seed(11, 2026);
  const n = nov();
  delete n.month;
  delete n.year;
  LS.setItem(KEYS.MONTH, JSON.stringify(n));
  H.loadData();
  await H.switchAdminMonth(12, 2026, false);
  const st = H.getState();
  assert.strictEqual(st.monthSchedule.month, 12);
  const audit = JSON.stringify(JSON.parse(LS.getItem(KEYS.AUDIT) || '[]'));
  assert.ok(!/Tháng 12\/2026 đã chuyển sang/.test(audit), 'Tháng chưa từng có lịch không được báo chuyển kỳ');
});

// -----------------------------------------------------------------------------
(async () => {
  let passed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log(`  ✓ [PASS] ${t.name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ [FAIL] ${t.name}: ${err.message}`);
      console.error(err.stack);
    }
  }
  const total = tests.length;
  console.log('\n================================================================');
  console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passed}/${total} TESTS ĐẠT CHUẨN (${Math.round(passed / (total || 1) * 100)}%)`);
  console.log('================================================================\n');
  process.exit(passed === total ? 0 : 1);
})();
