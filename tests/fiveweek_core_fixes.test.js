/**
 * ============================================================================
 * TEST SUITE: VÁ LỖI LÕI CỦA THÁNG 4|5 TUẦN (LỊCH, SỔ TAY GÁN TAY, CÔNG BẰNG)
 * ============================================================================
 * Bộ này khoá lại tám chỗ hỏng được tìm thấy khi soi lại bản 4|5 tuần. Mỗi
 * nhóm ứng với MỘT lỗi, và mỗi test là cái bẫy để nó không quay lại:
 *
 *  1. parseMonthYear nhận chuỗi số / chuỗi có khoảng trắng. Trước đây
 *     getWeekCount('4', 2027) âm thầm rơi về 10/2026 và trả N = 4 — tuần 5 của
 *     04/2027 biến mất, không một cảnh báo nào.
 *  2. alignManualSlots: sổ tay "gán tay" chỉ khoá theo SỐ TUẦN, mà số tuần đổi
 *     nghĩa khi lịch tháng đổi. Phải dời theo NGÀY THẬT, ĐỘC LẬP với việc lịch
 *     đã lưu có lệch hay không (sổ tay không đi qua Cloud, nên máy thứ hai kéo
 *     về đúng lịch 5 tuần rồi dán sổ tay 4 tuần của chính nó lên đó).
 *  3. Tuần đã lưu thiếu bản đồ `days` không được làm cớ để XOÁ ô gán tay.
 *  4. migrateStoredMonths: sổ tay kiểu cũ (chỉ khoá tuần) phải được quy về
 *     tháng chuyển kỳ, và KHÔNG được ghi một ô rỗng '2026-12': {} đè lên nó.
 *  5. recordManualSlot: bản cũ gán `map[key] = map` -> vòng tự tham chiếu,
 *     JSON.stringify ném lỗi và ô vừa gán tay lặng lẽ không được lưu.
 *  6. Công bằng liên tháng quy về MẪU SỐ là số CHỖ CA MỞ thật (12/2026 có 48,
 *     không phải 50), chứ không phải số tuần.
 *  7. Cảnh báo "đăng ký thiếu tuần" phải thấy cả đăng ký đi đường Cloud, nơi
 *     mọi khoá tuần đã bị bồi đầy thành [].
 *  8. Năm thẻ tuần trong hộp thoại CTV: hai cột cố định, không phải auto-fit.
 *
 * Dữ liệu trong file này là GIẢ (tên và MSSV bịa).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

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

console.log('================================================================');
console.log('🔧  BẮT ĐẦU KIỂM THỬ - VÁ LỖI LÕI THÁNG 4|5 TUẦN');
console.log('================================================================');

// ===========================================================================
// 0. Môi trường giả lập dùng chung cho admin.js
// ===========================================================================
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
  'fairness-list-old', 'count-filled-shifts', 'sticky-stat-filled',
  'need-count-missing-week', 'need-count-no-shift'].forEach(id => mockEl(id));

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

const FAKE_STUDENTS = [
  {
    id: 'f_1', studentId: '9900001', fullName: 'Le Thi Gia Lap', role: 'old',
    availableShifts: ['T2_S', 'T6_C'],
    monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: ['T2_S'], 4: ['T6_C'], 5: ['T2_S'] }
  },
  {
    id: 'f_2', studentId: '9900002', fullName: 'Pham Van Bia Dat', role: 'new',
    availableShifts: ['T2_S', 'T6_C'],
    monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: ['T2_S'], 4: ['T6_C'], 5: ['T2_S'] }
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
const ENGINE = global.window.SchedulerEngine;
assert.ok(H, 'admin.js phải export window.adminTestHelper');
assert.ok(CAL, 'month_calendar.js phải export window.MonthCalendarHelper');

const adminJs = fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8');
const cssText = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');

/** Lịch tháng GIẢ theo đúng danh sách tuần truyền vào, mọi ô trống. */
function fakeSchedule(month, year, calendar) {
  const weeks = calendar.map((info) => {
    const scheduleTable = {};
    ENGINE.SHIFTS.forEach((shift) => {
      scheduleTable[shift.id] = {
        shiftId: shift.id, shiftInfo: shift, capacity: 2,
        oldMember: null, newMember: null, thirdMember: null,
        status: 'empty', manuallyEdited: false
      };
    });
    return { weekNumber: info.weekNumber, month, year, calendarInfo: info, scheduleTable };
  });
  return { month, year, totalWeeks: weeks.length, weeks, calendarWeeks: calendar, peoplePerShift: 2 };
}

function seedMonth(month, year, schedule, manualRaw) {
  seed(month, year);
  const key = `${year}-${String(month).padStart(2, '0')}`;
  if (schedule) {
    LS.setItem('ts_scheduler_month_result', JSON.stringify(schedule));
    LS.setItem('ts_scheduler_all_months_v1', JSON.stringify({ [key]: schedule }));
  }
  if (manualRaw) LS.setItem('ts_scheduler_manual_slots', JSON.stringify(manualRaw));
}

function manualMap() {
  return JSON.parse(LS.getItem('ts_scheduler_manual_slots') || '{}');
}

/** Ô gán tay đã HẠ CÁNH ở đâu trong lịch đang áp: [{week, realDate, shiftId}]. */
function landedManualSlots() {
  const sched = H.getState().monthSchedule;
  const weeks = CAL.getStoredWeeks(sched);
  const out = [];
  (sched.weeks || []).forEach((week, idx) => {
    Object.keys(week.scheduleTable || {}).forEach(shiftId => {
      const slot = week.scheduleTable[shiftId];
      if (!slot || !slot.manuallyEdited) return;
      out.push({
        week: week.weekNumber || idx + 1,
        shiftId,
        realDate: CAL.dateInWeekList(weeks, week.weekNumber || idx + 1, shiftId),
        who: [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).map(m => m.id)
      });
    });
  });
  return out;
}

// ===========================================================================
group('NHÓM 1: parseMonthYear KHÔNG ĐƯỢC ÂM THẦM TRẢ VỀ 10/2026 (N = 4)');
// ===========================================================================

runTest('1.1: Chuỗi số ở vị trí tháng hoặc năm vẫn cho đúng tháng và đúng N', () => {
  const want = { month: 4, year: 2027 };
  assert.deepStrictEqual(CAL.parseMonthYear(4, '2027'), want, "(4, '2027') phải là 04/2027");
  assert.deepStrictEqual(CAL.parseMonthYear('4', 2027), want, "('4', 2027) phải là 04/2027");
  assert.deepStrictEqual(CAL.parseMonthYear('4', '2027'), want, "('4', '2027') phải là 04/2027");
  assert.strictEqual(CAL.getWeekCount(4, '2027'), 5, "getWeekCount(4, '2027') phải là 5");
  assert.strictEqual(CAL.getWeekCount('4', 2027), 5, "getWeekCount('4', 2027) phải là 5");
  assert.strictEqual(CAL.getMonthWeeks('4', 2027).length, 5, '04/2027 phải có 5 tuần');
});

runTest('1.2: Khoá tháng có khoảng trắng hai đầu vẫn được đọc', () => {
  assert.deepStrictEqual(CAL.parseMonthYear(' 2026-12 '), { month: 12, year: 2026 },
    "' 2026-12 ' phải được cắt khoảng trắng rồi đọc như '2026-12'");
  assert.strictEqual(CAL.getWeekCount(' 2026-12 '), 5, '12/2026 phải là 5 tuần');
  assert.strictEqual(CAL.getWeekCount('  10/2026  '), 4, '10/2026 phải là 4 tuần');
});

runTest('1.3: Ba cách gọi cùng một tháng cho cùng MỘT câu trả lời', () => {
  const n = CAL.getWeekCount('2026-12');
  assert.strictEqual(CAL.getWeekCount(12, 2026), n, '(12, 2026) phải khớp');
  assert.strictEqual(CAL.getWeekCount(2026, 12), n, '(2026, 12) phải khớp');
  assert.strictEqual(CAL.getWeekCount('12', '2026'), n, "('12', '2026') phải khớp");
  assert.strictEqual(n, 5, '12/2026 phải là 5 tuần');
});

runTest('1.4: Tham số không đọc được thì KÊU LÊN, không im lặng', () => {
  const warned = [];
  const orig = console.warn;
  console.warn = (msg) => warned.push(String(msg));
  try {
    CAL._warnedMonthArgs = {};
    CAL.parseMonthYear('khong-phai-thang', 2026);
    CAL.parseMonthYear('khong-phai-thang', 2026); // lần hai: không lặp cảnh báo
  } finally {
    console.warn = orig;
  }
  assert.strictEqual(warned.length, 1, `Phải cảnh báo đúng 1 lần, thực tế ${warned.length}`);
  assert.ok(/month_calendar/.test(warned[0]), 'Cảnh báo phải nêu nguồn month_calendar');
  assert.ok(/10\/2026/.test(warned[0]), 'Cảnh báo phải nói rõ đang dùng mặc định nào');
});

// ===========================================================================
group('NHÓM 2: DỜI SỔ TAY GÁN TAY THEO NGÀY THẬT (alignManualSlots)');
// ===========================================================================

const LEGACY_DEC = CAL.getLegacyMonthWeeks(12, 2026); // 4 tuần: 07/12 … 28/12
const NEW_DEC = CAL.getMonthWeeks(12, 2026);          // 5 tuần: 30/11 … 01/01

runTest('2.0: Hai lịch của 12/2026 thật sự khác nhau (tiền đề của cả nhóm)', () => {
  assert.strictEqual(LEGACY_DEC.length, 4, 'Lịch cũ: 4 tuần');
  assert.strictEqual(NEW_DEC.length, 5, 'Lịch mới: 5 tuần');
  assert.strictEqual(LEGACY_DEC[0].days.T2.fullDate, '2026-12-07', 'Tuần 1 cũ = 07/12');
  assert.strictEqual(NEW_DEC[0].days.T2.fullDate, '2026-11-30', 'Tuần 1 mới = 30/11');
});

runTest('2.1: Sổ tay KHÔNG dấu lịch được đọc theo quy tắc cũ rồi dời theo ngày', () => {
  const align = CAL.alignManualSlots(
    { 1: { T2_S: { oldId: 'f_1' } }, 4: { T2_S: { oldId: 'f_2' } } },
    { month: 12, year: 2026 }
  );
  assert.strictEqual(align.changed, true, 'Phải báo có thay đổi');
  assert.strictEqual(align.kept, 2, 'Giữ cả 2 ca');
  assert.ok(align.slots[2] && align.slots[2].T2_S, '07/12 (tuần 1 cũ) phải sang tuần 2');
  assert.strictEqual(align.slots[2].T2_S.oldId, 'f_1', 'Giữ đúng người');
  assert.strictEqual(align.slots[2].T2_S.fullDate, '2026-12-07', 'Phải đóng ngày thật vào bản ghi');
  assert.ok(align.slots[5] && align.slots[5].T2_S, '28/12 (tuần 4 cũ) phải sang tuần 5');
  assert.strictEqual(align.slots[5].T2_S.fullDate, '2026-12-28', 'Ngày thật của tuần 5 mới');
  assert.strictEqual(align.slots[CAL.MANUAL_STAMP_KEY], '2026-11-30',
    'Sổ tay phải mang dấu lịch mới');
});

runTest('2.2: Gọi lại trên sổ tay ĐÃ MANG DẤU không dời gì nữa (idempotent)', () => {
  const first = CAL.alignManualSlots(
    { 1: { T2_S: { oldId: 'f_1' } } }, { month: 12, year: 2026 }
  );
  const second = CAL.alignManualSlots(first.slots, { month: 12, year: 2026 });
  assert.strictEqual(second.changed, false, 'Lần hai không được đổi gì');
  assert.strictEqual(second.kept, 0, 'Lần hai không dời ô nào');
  assert.deepStrictEqual(second.slots, first.slots, 'Sổ tay phải y nguyên');
});

runTest('2.3: `fullDate` của chính bản ghi THẮNG mọi phỏng đoán lịch', () => {
  // Bản ghi khai 21/12 nhưng bị đặt ở khoá tuần 1. Ngày phải thắng.
  const align = CAL.alignManualSlots(
    { 1: { T4_C: { oldId: 'f_1', fullDate: '2026-12-23' } } },
    { month: 12, year: 2026 }
  );
  assert.strictEqual(align.kept, 1, 'Phải giữ ô đó');
  assert.ok(align.slots[4] && align.slots[4].T4_C,
    '23/12 nằm ở tuần 4 của lịch mới, bất kể khoá tuần ghi là 1');
  assert.strictEqual(align.slots[4].T4_C.fullDate, '2026-12-23', 'Giữ nguyên ngày đã khai');
});

runTest('2.4: Tuần đã lưu THIẾU bản đồ `days` không được làm cớ để xoá ô', () => {
  const stripped = LEGACY_DEC.map(w => {
    const copy = Object.assign({}, w);
    delete copy.days; // chỉ còn startFullDate — đủ để dựng lại
    return copy;
  });
  const align = CAL.alignManualSlots(
    { 1: { T2_S: { oldId: 'f_1' } } },
    { month: 12, year: 2026, sourceWeeks: stripped }
  );
  assert.strictEqual(align.dropped.length, 0,
    `Không được bỏ ô nào, thực tế: ${JSON.stringify(align.dropped)}`);
  assert.strictEqual(align.kept, 1, 'Phải giữ được ô gán tay');
  assert.ok(align.slots[2] && align.slots[2].T2_S, '07/12 vẫn phải sang tuần 2');
});

runTest('2.5: Ô rơi vào ngày nghỉ lễ 01/01 bị bỏ và được báo đúng nguyên nhân', () => {
  const align = CAL.alignManualSlots(
    { 4: { T6_S: { oldId: 'f_1' } } }, { month: 12, year: 2026 }
  );
  assert.strictEqual(align.kept, 0, 'Không giữ ô nào');
  assert.deepStrictEqual(align.dropped, [
    { week: 4, shiftId: 'T6_S', fullDate: '2027-01-01', cause: 'holiday' }
  ], 'Phải báo rõ là ngày nghỉ lễ');
});

runTest('2.6: Sổ tay RỖNG phải trả về nguyên bản, KHÔNG dựng ô chỉ có dấu lịch', () => {
  const empty = {};
  const align = CAL.alignManualSlots(empty, { month: 12, year: 2026 });
  assert.strictEqual(align.changed, false, 'Không có gì để đổi');
  assert.strictEqual(align.slots, empty, 'Phải trả về chính object đầu vào');
  assert.deepStrictEqual(align.slots, {},
    'Một object rỗng nhưng TRUTHY ở khoá tháng sẽ che mất sổ tay kiểu cũ');
});

runTest('2.7: Tuần không tồn tại trong bất kỳ lịch nào -> no-date, không ném lỗi', () => {
  const align = CAL.alignManualSlots(
    { 9: { T3_S: { oldId: 'f_1' } } }, { month: 12, year: 2026 }
  );
  assert.strictEqual(align.kept, 0, 'Không giữ ô nào');
  assert.strictEqual(align.dropped.length, 1, 'Phải báo đúng 1 ô bị bỏ');
  assert.strictEqual(align.dropped[0].cause, 'no-date', 'Nguyên nhân phải là no-date');
});

// ===========================================================================
group('NHÓM 3: CHUYỂN KỲ KHÔNG ĐƯỢC LÀM MẤT SỔ TAY KIỂU CŨ');
// ===========================================================================

function storedLegacyDecember() {
  return fakeSchedule(12, 2026, LEGACY_DEC);
}

runTest('3.1: Sổ tay kiểu cũ (chỉ khoá tuần) được quy về 2026-12 và dời theo ngày', () => {
  const out = CAL.migrateStoredMonths({
    allMonths: { '2026-12': storedLegacyDecember() },
    manualSlots: { 1: { T2_S: { oldId: 'f_1' } }, 4: { T2_S: { oldId: 'f_2' } } }
  });
  assert.strictEqual(out.changed, true, 'Phải báo có thay đổi');
  assert.strictEqual(out.plans[0].kept, 2, 'Phải giữ cả 2 ca gán tay');
  const book = out.manualSlots['2026-12'];
  assert.ok(book, 'Phải có nhánh tháng 2026-12');
  assert.ok(book[2] && book[2].T2_S, '07/12 phải sang tuần 2');
  assert.ok(book[5] && book[5].T2_S, '28/12 phải sang tuần 5');
  assert.strictEqual(out.manualSlots['1'], undefined, 'Khoá tuần trần phải được gỡ');
  assert.strictEqual(out.manualSlots['4'], undefined, 'Khoá tuần trần phải được gỡ');
});

runTest('3.2: Thông báo nói đúng số ca giữ được, không còn "0 ca gán tay"', () => {
  const out = CAL.migrateStoredMonths({
    allMonths: { '2026-12': storedLegacyDecember() },
    manualSlots: { 1: { T2_S: { oldId: 'f_1' } }, 4: { T2_S: { oldId: 'f_2' } } }
  });
  const msg = out.messages.join(' ');
  assert.ok(/2 ca gán tay đã được giữ theo ngày/.test(msg),
    `Phải nêu đúng 2 ca, thực tế: ${msg}`);
  assert.ok(!/0 ca gán tay đã được giữ/.test(msg), 'Không được báo 0 ca');
  assert.ok(/kiểu cũ/.test(msg), 'Phải nói rõ sổ tay kiểu cũ đã được quy về tháng này');
});

runTest('3.3: Tháng cần chuyển kỳ mà KHÔNG có sổ tay thì không sinh ô rỗng', () => {
  const out = CAL.migrateStoredMonths({
    allMonths: { '2026-12': storedLegacyDecember() },
    manualSlots: {}
  });
  assert.strictEqual(out.changed, true, 'Lịch vẫn phải được dựng lại');
  assert.strictEqual(
    Object.prototype.hasOwnProperty.call(out.manualSlots, '2026-12'), false,
    "Không được ghi '2026-12': {} — object rỗng vẫn TRUTHY và che mất sổ tay cũ"
  );
  assert.deepStrictEqual(out.manualSlots, {}, 'Bản đồ sổ tay phải vẫn rỗng hoàn toàn');
});

runTest('3.4: Chạy lần hai trên kho đã chuyển kỳ KHÔNG đổi gì', () => {
  const first = CAL.migrateStoredMonths({
    allMonths: { '2026-12': storedLegacyDecember() },
    manualSlots: { 1: { T2_S: { oldId: 'f_1' } } }
  });
  const again = CAL.migrateStoredMonths({
    allMonths: first.allMonths, manualSlots: first.manualSlots
  });
  assert.strictEqual(again.changed, false, 'Lần hai không được đổi gì');
  assert.deepStrictEqual(again.manualSlots, first.manualSlots, 'Sổ tay phải y nguyên');
});

// ===========================================================================
group('NHÓM 4: ADMIN — SỔ TAY LỆCH LỊCH PHẢI ĐƯỢC DỜI, KHÔNG DÁN LỆCH');
// ===========================================================================

runTest('4.1: Lịch 5 tuần kéo từ Cloud + sổ tay 4 tuần của máy này -> dời theo ngày', () => {
  // Kịch bản máy thứ hai: lịch đã chuyển kỳ (5 tuần, KHÔNG lệch -> D4 bỏ qua),
  // còn sổ tay localStorage của máy này vẫn khoá theo lịch CŨ 4 tuần.
  seedMonth(12, 2026, fakeSchedule(12, 2026, NEW_DEC), {
    '2026-12': {
      1: { T2_S: { oldId: 'f_1', newId: null, thirdId: null, at: 1 } },
      4: { T6_C: { oldId: 'f_2', newId: null, thirdId: null, at: 1 } }
    }
  });
  H.loadData();

  const landed = landedManualSlots();
  const dates = landed.map(l => l.realDate).sort();
  // Ý định thật dưới lịch CŨ: tuần 1 = 07/12, tuần 4 T6 = 01/01 (ngày lễ -> bỏ).
  assert.ok(dates.indexOf('2026-12-07') >= 0,
    `Ca gán tay phải hạ cánh đúng 07/12, thực tế: ${JSON.stringify(landed)}`);
  assert.strictEqual(dates.indexOf('2026-11-30'), -1,
    'TUYỆT ĐỐI không được lùi một tuần về 30/11 (đây chính là lỗi cần chặn)');
  assert.strictEqual(dates.indexOf('2026-12-25'), -1,
    'Ca 01/01 không được lùi về 25/12');

  const book = manualMap()['2026-12'];
  assert.ok(book[2] && book[2].T2_S, 'Sổ tay phải được ghi lại ở tuần 2');
  assert.strictEqual(book[CAL.MANUAL_STAMP_KEY], '2026-11-30',
    'Sổ tay phải mang dấu lịch hiện hành sau khi dời');
});

runTest('4.2: Dời xong thì lần mở sau KHÔNG dời nữa (dấu lịch đã khớp)', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, NEW_DEC), {
    '2026-12': { 1: { T2_S: { oldId: 'f_1', newId: null, thirdId: null, at: 1 } } }
  });
  H.loadData();
  const afterFirst = LS.getItem('ts_scheduler_manual_slots');
  H.loadData();
  assert.strictEqual(LS.getItem('ts_scheduler_manual_slots'), afterFirst,
    'Lần mở thứ hai không được đổi một ký tự nào của sổ tay');
});

runTest('4.3: Tháng TRƯỚC mốc (10/2026) — sổ tay kiểu cũ vẫn được áp y nguyên', () => {
  seed(10, 2026);
  LS.setItem('ts_scheduler_manual_slots', JSON.stringify({
    1: { T2_S: { oldId: 'f_1', newId: null, at: 1 } }
  }));
  const before = LS.getItem('ts_scheduler_manual_slots');
  H.loadData();
  const sched = fakeSchedule(10, 2026, CAL.getMonthWeeks(10, 2026));
  const res = H.reapplyManualSlots(sched);
  assert.strictEqual(res.applied, 1, 'Định dạng cũ của tháng trước mốc phải vẫn áp được');
  assert.strictEqual(sched.weeks[0].scheduleTable.T2_S.oldMember.id, 'f_1', 'Đúng người');
  assert.strictEqual(LS.getItem('ts_scheduler_manual_slots'), before,
    'Sổ tay của tháng trước mốc phải y nguyên từng ký tự');
});

runTest('4.4: recordManualSlot nâng cấp sổ tay kiểu cũ mà KHÔNG tạo vòng tự tham chiếu', () => {
  seed(11, 2026);
  LS.setItem('ts_scheduler_manual_slots', JSON.stringify({
    1: { T3_S: { oldId: 'f_2', newId: null, at: 1 } }
  }));
  H.loadData();
  H.recordManualSlot(2, 'T2_S', { oldMember: { id: 'f_1' } }, 11, 2026);

  const map = manualMap();
  assert.ok(map['2026-11'], 'Phải nâng cấp sang khoá tháng 2026-11');
  assert.ok(map['2026-11']['2'] && map['2026-11']['2'].T2_S,
    'Ô vừa gán tay phải được LƯU (bản cũ ném lỗi vòng tròn rồi mất lặng)');
  assert.strictEqual(map['2026-11']['2'].T2_S.oldId, 'f_1', 'Đúng người');
  assert.ok(map['2026-11']['1'] && map['2026-11']['1'].T3_S,
    'Bản ghi kiểu cũ phải được mang theo, không bị bỏ rơi');
  assert.strictEqual(map['1'], undefined, 'Khoá tuần trần phải được gỡ sau khi nâng cấp');
});

runTest('4.5: recordManualSlot đóng NGÀY THẬT và dấu lịch vào sổ tay', () => {
  seedMonth(12, 2026, fakeSchedule(12, 2026, NEW_DEC));
  H.loadData();
  H.recordManualSlot(5, 'T2_S', { oldMember: { id: 'f_1' } }, 12, 2026);
  const book = manualMap()['2026-12'];
  assert.strictEqual(book['5'].T2_S.fullDate, '2026-12-28',
    'Tuần 5 của lịch mới bắt đầu 28/12 — bản ghi phải tự khai ngày đó');
  assert.strictEqual(book[CAL.MANUAL_STAMP_KEY], '2026-11-30', 'Phải mang dấu lịch của tháng');
});

runTest('4.6: Sổ tay thu từ lịch Cloud mang dấu lịch của CHÍNH lịch đó', () => {
  // harvestManualSlotsFromSchedule khoá bản ghi theo lịch TRUYỀN VÀO. Nếu nó
  // không đóng dấu, bước dời ngay sau đó coi sổ tay là "không dấu => kiểu cũ"
  // và dời tiếp một lần nữa — lệch đúng một tuần.
  seedMonth(12, 2026, fakeSchedule(12, 2026, NEW_DEC));
  H.loadData();
  const cloud = fakeSchedule(12, 2026, NEW_DEC);
  cloud.weeks[0].scheduleTable.T2_S.oldMember = { id: 'f_1', fullName: 'Le Thi Gia Lap' };
  cloud.weeks[0].scheduleTable.T2_S.manuallyEdited = true;
  cloud.weeks[0].scheduleTable.T2_S.status = 'partial';
  const added = H.harvestManualSlotsFromSchedule(cloud, 12, 2026);
  assert.strictEqual(added, 1, 'Phải thu được 1 ô gán tay từ lịch Cloud');

  const book = manualMap()['2026-12'];
  assert.strictEqual(book[CAL.MANUAL_STAMP_KEY], '2026-11-30',
    'Sổ tay thu từ lịch phải mang dấu lịch của lịch đó');
  assert.strictEqual(book['1'].T2_S.fullDate, '2026-11-30',
    'Tuần 1 của lịch mới là 30/11 — bản ghi phải khai đúng ngày đó');

  // Và áp lại phải hạ cánh ĐÚNG tuần 1, không bị dời tiếp.
  const target = fakeSchedule(12, 2026, NEW_DEC);
  H.reapplyManualSlots(target);
  assert.strictEqual(target.weeks[0].scheduleTable.T2_S.oldMember.id, 'f_1',
    'Ô thu từ Cloud phải ở lại tuần 1, không bị dời thêm một lần nữa');
});

// ===========================================================================
group('NHÓM 5: CÔNG BẰNG LIÊN THÁNG CHIA THEO SỐ CA MỞ, KHÔNG PHẢI SỐ TUẦN');
// ===========================================================================

runTest('5.1: countOpenShifts — 12/2026 có 48 ca mở, 11/2026 có 40', () => {
  assert.strictEqual(CAL.countOpenShifts(NEW_DEC, 10), 48,
    '5 tuần × 10 ca − 2 ca của ngày lễ 01/01 = 48');
  assert.strictEqual(CAL.countOpenShifts(CAL.getMonthWeeks(11, 2026), 10), 40, '4 × 10 = 40');
  assert.strictEqual(ENGINE.countOpenShiftsInMonth(NEW_DEC), 48,
    'SchedulerEngine phải cho cùng con số (dùng SHIFTS.length)');
});

runTest('5.2: Quy đổi theo SỐ CA MỞ cho đúng mức tương đương giữa hai tháng', () => {
  // Cùng mức sử dụng: 11/2026 trực 4 ca trong 40 chỗ; 12/2026 trực 4.8 ca
  // trong 48 chỗ. Sau quy đổi hai tháng PHẢI bằng nhau.
  const nov = ENGINE.normalizeMonthCountsPerFourWeeks({ a: 4 }, 4, 40);
  const dec = ENGINE.normalizeMonthCountsPerFourWeeks({ a: 4.8 }, 5, 48);
  assert.strictEqual(nov.a, 4, '11/2026 giữ nguyên 4');
  assert.strictEqual(dec.a, 4, `12/2026 cũng phải là 4, thực tế ${dec.a}`);
  // Chia theo số TUẦN cho 3.84 — hạ oan ~4% cho cả nhóm đã trực tháng dài.
  assert.strictEqual(ENGINE.normalizeMonthCountsPerFourWeeks({ a: 4.8 }, 5).a, 3.84,
    'Không có số ca mở thì lùi về hệ số theo tuần (hành vi cũ)');
});

runTest('5.3: Tháng 4 tuần không ngày lễ: hệ số đúng bằng 1 ở cả hai đường', () => {
  assert.deepStrictEqual(ENGINE.normalizeMonthCountsPerFourWeeks({ a: 7, b: 3 }, 4, 40),
    { a: 7, b: 3 }, 'Không được đổi số của tháng 4 tuần đầy');
  assert.deepStrictEqual(ENGINE.normalizeMonthCountsPerFourWeeks({ a: 7, b: 3 }, 4),
    { a: 7, b: 3 }, 'Đường không có số ca mở cũng vậy');
});

runTest('5.4: js/admin.js THẬT SỰ truyền số ca mở vào phép quy đổi', () => {
  assert.ok(/countOpenShiftsOfSchedule\(schedule\)/.test(adminJs),
    'buildHistoricalShiftCounts phải tính số ca mở của chính tháng đó');
  assert.ok(/normalizeMonthCountsForFairness\(\s*rawCounts, schedule\.weeks\.length, countOpenShiftsOfSchedule\(schedule\)/
    .test(adminJs.replace(/\r\n/g, '\n')),
    'Phải truyền số ca mở làm tham số thứ ba');
});

runTest('5.5: Lịch sử công bằng của 12/2026 không bị hạ oan', () => {
  // Kho lịch: 12/2026 đã chốt, mỗi người 4.8 ca (tỷ lệ y như 4 ca của tháng
  // 4 tuần). Lịch sử đưa cho bộ xếp ca của 01/2027 phải ra 4, không phải 3.84.
  seed(1, 2027);
  const dec = fakeSchedule(12, 2026, NEW_DEC);
  // Gán cho f_1 đúng 5 ca và f_2 đúng 5 ca (tổng 10 trên 48 chỗ) để có số thật.
  let given = 0;
  dec.weeks.forEach(week => {
    Object.keys(week.scheduleTable).forEach(shiftId => {
      if (given >= 10) return;
      const slot = week.scheduleTable[shiftId];
      slot.oldMember = { id: 'f_1', fullName: 'Le Thi Gia Lap', role: 'old' };
      slot.newMember = { id: 'f_2', fullName: 'Pham Van Bia Dat', role: 'new' };
      slot.status = 'full';
      given++;
    });
  });
  LS.setItem('ts_scheduler_all_months_v1', JSON.stringify({ '2026-12': dec }));
  H.loadData();
  const hist = H.buildHistoricalShiftCounts(1, 2027, FAKE_STUDENTS);
  assert.deepStrictEqual(hist.monthsUsed, ['2026-12'], 'Phải dùng lịch sử 12/2026');
  // 10 ca thật × 40/48 = 8.333 (không phải 10 × 4/5 = 8).
  assert.strictEqual(hist.counts.f_1, 8.333,
    `Phải quy theo 48 ca mở (8.333), thực tế ${hist.counts.f_1}`);
});

// ===========================================================================
group('NHÓM 6: CẢNH BÁO THIẾU TUẦN PHẢI THẤY ĐĂNG KÝ ĐI ĐƯỜNG CLOUD');
// ===========================================================================

function loadCloudSync() {
  const store = {};
  const ls = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  const win = {
    localStorage: ls,
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    Event: function (t) { this.type = t; },
    CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    console,
    document: { addEventListener() {}, readyState: 'complete' },
    fetch: null
  };
  const sandbox = {
    window: win, localStorage: ls, document: win.document,
    Event: win.Event, CustomEvent: win.CustomEvent,
    setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
    console, fetch: null
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'event_board.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'cloud_sync.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'month_calendar.js'), 'utf8'), sandbox);
  return sandbox.window.CloudSyncManager;
}

const CSM = loadCloudSync();

runTest('6.1: registeredWeekCountOf — ưu tiên số tuần do bản gửi tự khai', () => {
  const keys = CSM.weekKeysForMonth('2026-12');
  assert.strictEqual(keys.length, 5, '12/2026 phải có 5 khoá tuần');
  assert.strictEqual(
    CSM.registeredWeekCountOf({ weekCount: 4, shifts: { 1: ['T2_S'] } }, keys), 4,
    'Khai 4 tuần thì là 4, dù payload chỉ còn 1 khoá (Firebase bỏ mảng rỗng)'
  );
  assert.strictEqual(
    CSM.registeredWeekCountOf({ weekCount: 5, shifts: { 1: ['T2_S'] } }, keys), 5,
    'Khai 5 tuần thì là 5 — KHÔNG được suy từ số khoá còn lại'
  );
});

runTest('6.2: Không khai thì lấy khoá tuần CAO NHẤT làm chặn dưới', () => {
  const keys = CSM.weekKeysForMonth('2026-12');
  assert.strictEqual(
    CSM.registeredWeekCountOf({ shifts: { 1: ['T2_S'], 2: [], 3: [], 4: ['T3_S'] } }, keys), 4,
    'Biểu mẫu kiểu cũ 4 tuần gửi vào tháng 5 tuần -> 4'
  );
  assert.strictEqual(
    CSM.registeredWeekCountOf({ shifts: { 1: ['T2_S'], 5: ['T3_S'] } }, keys), 5,
    'Có khoá tuần 5 nghĩa là biểu mẫu có tuần 5'
  );
  assert.strictEqual(CSM.registeredWeekCountOf({ shiftCount: 0 }, keys), 5,
    'Đăng ký 0 ca (không có shifts) coi như đủ N, không báo thiếu');
});

runTest('6.3: Gộp từ Cloud phải ĐÓNG DẤU số tuần của biểu mẫu vào bản ghi', () => {
  const local = [{
    id: 'sv_1', studentId: '9900101', fullName: 'Nguyen Gia Lap Cloud', role: 'new',
    monthlyAvailableShifts: {}, availableShifts: [], updatedAt: 1000
  }];
  const merged = CSM.mergeRegistrationRequests(local, {
    9900101: {
      mssv: '9900101', month: { month: 12, year: 2026 },
      submittedAt: '2026-11-20T08:00:00.000Z',
      shifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] } // biểu mẫu kiểu cũ: 4 tuần
    }
  }, { monthKey: '2026-12' });
  const rec = merged.students[0];
  assert.deepStrictEqual(Object.keys(rec.monthlyAvailableShifts), ['1', '2', '3', '4', '5'],
    'Bản ghi vẫn phải đủ {1..5} (hợp đồng D3)');
  // Mảng do sandbox vm sinh ra có prototype khác realm -> so bằng độ dài.
  assert.strictEqual(rec.monthlyAvailableShifts['5'].length, 0, 'Tuần 5 là 0 ca');
  assert.strictEqual(rec.registeredWeekCount, 4,
    'Phải giữ lại sự thật "biểu mẫu chỉ có 4 tuần"');
});

runTest('6.4: Admin CẢNH BÁO cho đúng hình dạng mà Cloud sinh ra', () => {
  const cloudShape = [{
    id: 'c1', fullName: 'Nguyen Gia Lap Cloud', studentId: '9900101', role: 'new',
    monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: [] },
    registeredWeekCount: 4
  }];
  const found = H.findMissingWeekRegistrations(cloudShape, 5);
  assert.strictEqual(found.count, 1,
    'Đủ 5 khoá nhưng biểu mẫu chỉ có 4 tuần -> VẪN phải cảnh báo');
  assert.deepStrictEqual(found.weeks, [5], 'Tuần thiếu là tuần 5');
});

runTest('6.5: Đăng ký ĐỦ 5 tuần không bị cảnh báo oan', () => {
  const full = [{
    id: 'c2', fullName: 'Tran Gia Lap Du', studentId: '9900102', role: 'old',
    monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: [] },
    registeredWeekCount: 5
  }];
  assert.strictEqual(H.findMissingWeekRegistrations(full, 5).count, 0,
    'Biểu mẫu có đủ 5 tuần thì tuần rỗng là lựa chọn của CTV, không phải thiếu tuần');
});

runTest('6.6: Tháng 4 tuần: dấu 4 tuần không sinh cảnh báo', () => {
  const four = [{
    id: 'c3', fullName: 'Le Gia Lap Bon', studentId: '9900103', role: 'new',
    monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] },
    registeredWeekCount: 4
  }];
  assert.strictEqual(H.findMissingWeekRegistrations(four, 4).count, 0,
    'Biểu mẫu 4 tuần trong tháng 4 tuần là đủ');
});

runTest('6.7: Bản gửi của trang sinh viên TỰ KHAI số tuần của biểu mẫu', () => {
  const cloudJs = fs.readFileSync(path.join(ROOT, 'js', 'cloud_sync.js'), 'utf8').replace(/\r\n/g, '\n');
  const submit = cloudJs.slice(cloudJs.indexOf('async function submitRegistration'));
  const body = submit.slice(0, submit.indexOf('putRequestNode'));
  assert.ok(/body\.weekCount = sentKeys\.length/.test(body),
    'submitRegistration phải đóng số tuần của biểu mẫu vào payload — phía nhận không '
    + 'đếm được khoá tuần vì Firebase bỏ mảng rỗng');
  assert.ok(/weekKeysForMonth\(monthKeyOf\(body\.month\)\)/.test(body),
    'Số tuần phải lấy qua weekKeysForMonth (cửa duy nhất biết N), không ghim 4 hay 5');
});

// ===========================================================================
group('NHÓM 7: NĂM THẺ TUẦN TRONG HỘP THOẠI CTV — HAI CỘT CỐ ĐỊNH');
// ===========================================================================

runTest('7.1: #weekly-availability-editor không dùng auto-fit (ở màn rộng ra 3 cột)', () => {
  const rules = cssText.split('#weekly-availability-editor')
    .slice(1)
    .map(chunk => chunk.slice(0, 200));
  assert.ok(rules.length >= 2, 'Phải có ít nhất 2 quy tắc cho lưới thẻ tuần');
  const hasAutoFit = rules.some(r => /grid-template-columns:[^;]*auto-fit/.test(r));
  assert.strictEqual(hasAutoFit, false,
    'auto-fit + minmax(240px, 1fr) ra BA cột ở thân hộp thoại ~830px: 5 thẻ thành 3+1+1');
  assert.ok(/#weekly-availability-editor \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/
    .test(cssText.replace(/\r\n/g, '\n')),
    'Phải ghim đúng hai cột');
});

runTest('7.2: Màn hẹp vẫn hạ về một cột', () => {
  const text = cssText.replace(/\r\n/g, '\n');
  assert.ok(/@media \(max-width: 559\.98px\) \{\s*#weekly-availability-editor \{\s*grid-template-columns: 1fr;/
    .test(text), 'Dưới 560px phải là một cột để thẻ đủ rộng mà bấm');
});

// ===========================================================================
console.log('\n================================================================');
console.log(`📊 KẾT QUẢ: ${passed}/${total} TESTS ĐẠT CHUẨN`);
console.log('================================================================');
if (passed !== total) {
  console.error(`❌ CÓ ${total - passed} TEST THẤT BẠI`);
  process.exit(1);
}
console.log('✅ TẤT CẢ TEST ĐẠT CHUẨN');
