/**
 * ============================================================================
 * CỔNG SINH VIÊN — CHỐT CHẶN D4, TUẦN MỞ ĐẦU SAU DỮ LIỆU CLOUD & TRA CỨU
 * ============================================================================
 * Khoá các lỗi của làn "sinh viên" (student-ui-01…06):
 *
 *  1. (ui-01) Tuần mở đầu được chọn LẠI khi dữ liệu Cloud về đổi tháng áp
 *     dụng: lần đầu vào trang (bộ nhớ trống, tháng dự phòng 10/2026) không mở
 *     nhầm Tuần 4; sau chuyển kỳ 5 -> 4 tuần không kẹt ở "Tuần 5" ma (bảng
 *     "đang tổng hợp lịch" dù lịch đã công bố, cả hai nút bước tuần tắt).
 *  2. (ui-02) Chốt chặn D4 không bị vòng qua: bản tháng bị loại (của tháng
 *     khác, hoặc 12/2026 theo lịch 4 tuần cũ) thì KHÔNG rơi về bảng 1 tuần
 *     kiểu cũ `ts_scheduler_schedule_result` — cả bảng lịch, nhãn biên tuần,
 *     tra cứu MSSV lẫn hộp Đổi Ca.
 *  3. (ui-03) Tra cứu MSSV chỉ xét tháng đang áp dụng: có lưu trữ tháng
 *     trước mà tháng này chưa có lịch thì nói "chưa công bố", và câu "không
 *     tìm thấy" không còn bảo "đổi sang tháng khác" (bộ chọn tháng đã bỏ).
 *  4. (ui-05) Panel ma trận đăng ký mang aria-labelledby của tab ĐANG CHỌN.
 *  5. (ui-04, ui-06) Hai mắt xích CSS: nút bước tuần bị tắt phải khác nút
 *     thường (quy tắc phải thắng `.filter-group > .filter-btn:disabled`), và
 *     thanh tab tháng 5 tuần gập hai hàng cho tới khi sáu thẻ vừa một hàng.
 *
 * Nạp js/month_calendar.js + js/student.js THẬT trong sandbox VM, đồng hồ
 * giả, listener 'storage' / 'ts:data-changed' của window được giữ lại để bắn
 * như Cloud Sync. Họ tên/MSSV GIẢ hoàn toàn.
 *
 * Chạy trực tiếp: node tests/student_d4_week_guards.test.js
 * ============================================================================
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MonthCalendarHelper = require('../js/month_calendar.js');

let testsPassed = 0;
let testsFailed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    testsPassed++;
  } catch (err) {
    console.error(`  ✕ [FAIL] ${name}`);
    console.error(`    Chi tiết: ${err.message}\n`);
    if (err.stack) console.error(err.stack.split('\n').slice(1, 4).join('\n'));
    testsFailed++;
  }
}

const DAY_KEYS = ['T2', 'T3', 'T4', 'T5', 'T6'];
const SHIFT_IDS = [];
DAY_KEYS.forEach(d => { SHIFT_IDS.push(`${d}_S`, `${d}_C`); });

const FAKE_ROSTER = [
  { id: 'sv-fake-1', studentId: '90000001', fullName: 'Nguyen Test Mot' },
  { id: 'sv-fake-2', studentId: '90000002', fullName: 'Tran Test Hai' }
];

// ===========================================================================
// DOM TỐI GIẢN
// ===========================================================================

function makeElement(tag, opts = {}) {
  const attrs = Object.assign({}, opts.attrs || {});
  const classes = new Set((opts.className || '').split(/\s+/).filter(Boolean));
  const listeners = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: opts.id || '',
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    style: {},
    dataset: {},
    textContent: '',
    innerHTML: '',
    children: [],
    parentNode: null,
    _listeners: listeners,
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (c, on) => {
        const next = (on === undefined) ? !classes.has(c) : !!on;
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c)
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    removeAttribute: (k) => { delete attrs[k]; },
    hasAttribute: (k) => (k in attrs),
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    appendChild: (child) => { el.children.push(child); child.parentNode = el; return child; },
    remove() {},
    focus() {},
    scrollIntoView() {},
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }),
    querySelector: (sel) => el.children.find(c => matchesSimple(c, sel)) || null,
    querySelectorAll: (sel) => el.children.filter(c => matchesSimple(c, sel)),
    closest: (sel) => {
      let node = el;
      while (node) {
        if (matchesSimple(node, sel)) return node;
        node = node.parentNode;
      }
      return null;
    }
  };
  return el;
}

function matchesSimple(el, sel) {
  const s = String(sel || '').trim();
  if (!s) return false;
  if (s.startsWith('.')) return el.classList.contains(s.slice(1));
  if (s.startsWith('#')) return el.id === s.slice(1);
  return el.tagName === s.toUpperCase();
}

function buildPortalDom() {
  const byId = {};
  const register = (el) => { if (el.id) byId[el.id] = el; return el; };
  const tabWrap = register(makeElement('div', { id: 'reg-week-tabs' }));
  const tabs = [];
  ['1', '2', '3', '4', '5', 'all'].forEach(week => {
    const tab = register(makeElement('button', {
      id: week === 'all' ? 'reg-tab-all' : `reg-tab-week-${week}`,
      className: 'month-week-tab',
      attrs: {
        'data-week': week,
        'aria-controls': week === 'all' ? 'month-overview-container' : 'shift-matrix-container'
      }
    }));
    if (week === '5') tab.hidden = true;
    tab.appendChild(makeElement('span', { className: 'tab-week-dates' }));
    tab.appendChild(register(makeElement('span', { className: 'tab-week-count', id: `badge-week-count-${week}` })));
    tabWrap.appendChild(tab);
    tabs.push(tab);
  });

  const checkboxes = [];
  const toggles = [];
  SHIFT_IDS.forEach(shiftId => {
    const td = makeElement('td');
    const toggle = makeElement('label', { className: 'slot-toggle' });
    const cb = register(makeElement('input', { id: `cb-${shiftId}`, className: 'slot-checkbox' }));
    cb.value = shiftId;
    toggle.appendChild(cb);
    toggle.appendChild(register(makeElement('span', { id: `slot-text-${shiftId}` })));
    td.appendChild(toggle);
    toggles.push(toggle);
    checkboxes.push(cb);
  });

  const panelMatrix = register(makeElement('div', {
    id: 'shift-matrix-container', attrs: { 'aria-labelledby': 'reg-tab-week-1' }
  }));
  const panelAll = register(makeElement('div', {
    id: 'month-overview-container', attrs: { 'aria-labelledby': 'reg-tab-all' }
  }));
  return { byId, tabWrap, tabs, checkboxes, toggles, panelMatrix, panelAll, regCard: makeElement('div') };
}

/**
 * Nạp portal thật. `now` = [năm, tháng (1-12), ngày] của đồng hồ giả.
 * Trả về `fireWindow(type, event)` để bắn đúng listener mà student.js gắn.
 */
function bootPortal({ store: initial = {}, now = [2026, 12, 9] } = {}) {
  const store = Object.assign({}, initial);
  const storage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  const dom = buildPortalDom();
  const stubs = {};
  const winListeners = {};

  const document = {
    readyState: 'complete',
    body: makeElement('body'),
    documentElement: makeElement('html'),
    getElementById: (id) => {
      if (dom.byId[id]) return dom.byId[id];
      if (!stubs[id]) stubs[id] = makeElement('div', { id });
      return stubs[id];
    },
    querySelector: (sel) => {
      if (sel === '.student-reg-card') return dom.regCard;
      const m = /^#reg-week-tabs .month-week-tab\[data-week="([^"]+)"\] .tab-week-dates$/.exec(sel);
      if (m) {
        const tab = dom.tabs.find(t => t.getAttribute('data-week') === m[1]);
        return tab ? tab.querySelector('.tab-week-dates') : null;
      }
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === '.slot-checkbox') return dom.checkboxes;
      if (sel === '.slot-toggle') return dom.toggles;
      if (sel === '#reg-week-tabs .month-week-tab') return dom.tabs;
      return [];
    },
    createElement: (tag) => makeElement(tag),
    createTextNode: (t) => ({ textContent: t }),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => true,
    activeElement: null
  };

  const sandboxWindow = {
    localStorage: storage,
    sessionStorage: storage,
    document,
    console: { log() {}, warn() {}, error() {} },
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener: (type, fn) => { (winListeners[type] = winListeners[type] || []).push(fn); },
    removeEventListener() {},
    dispatchEvent: () => true,
    confirm: () => true,
    alert() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => ({ ok: false, status: 0, json: async () => ({}) }),
    Event: function (type) { this.type = type; },
    CustomEvent: function (type, p) { this.type = type; this.detail = p ? p.detail : null; },
    requestAnimationFrame: () => 0,
    MutationObserver: function () { return { observe() {}, disconnect() {} }; },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    innerWidth: 390,
    innerHeight: 844,
    location: { href: 'http://localhost/index.html' }
  };

  const sandbox = {
    window: sandboxWindow,
    document,
    localStorage: storage,
    sessionStorage: storage,
    console: sandboxWindow.console,
    setTimeout: sandboxWindow.setTimeout,
    clearTimeout: sandboxWindow.clearTimeout,
    setInterval: sandboxWindow.setInterval,
    clearInterval: sandboxWindow.clearInterval,
    Event: sandboxWindow.Event,
    CustomEvent: sandboxWindow.CustomEvent,
    MutationObserver: sandboxWindow.MutationObserver,
    getComputedStyle: sandboxWindow.getComputedStyle,
    fetch: sandboxWindow.fetch,
    requestAnimationFrame: sandboxWindow.requestAnimationFrame
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  // Đồng hồ giả: `new Date()` / Date.now() trả về 10:00 ngày `now` (giờ máy).
  vm.runInContext(`(function () {
    var RealDate = Date;
    var fixed = new RealDate(${now[0]}, ${now[1] - 1}, ${now[2]}, 10, 0, 0).getTime();
    function FakeDate() {
      var args = Array.prototype.slice.call(arguments);
      var d = args.length ? new (Function.prototype.bind.apply(RealDate, [null].concat(args)))() : new RealDate(fixed);
      Object.setPrototypeOf(d, FakeDate.prototype);
      return d;
    }
    FakeDate.prototype = Object.create(RealDate.prototype);
    FakeDate.prototype.constructor = FakeDate;
    FakeDate.now = function () { return fixed; };
    FakeDate.UTC = RealDate.UTC;
    FakeDate.parse = RealDate.parse;
    Date = FakeDate;
  })();`, sandbox);

  ['js/month_calendar.js', 'js/student.js'].forEach(rel => {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8'), sandbox, { filename: rel });
  });

  const el = (id) => document.getElementById(id);
  return {
    store,
    dom,
    helper: sandboxWindow.studentTestHelper,
    el,
    fireWindow: (type, event) => (winListeners[type] || []).forEach(fn => fn(event)),
    /** Cloud Sync vừa ghi các khoá này rồi phát ts:data-changed (applyPublicPayload). */
    cloudPull: (writes) => {
      Object.keys(writes).forEach(k => { store[k] = writes[k]; });
      (winListeners['ts:data-changed'] || []).forEach(fn => fn({ detail: { keys: Object.keys(writes) } }));
    },
    grid: () => el('student-timetable-grid').innerHTML,
    label: () => el('student-week-label').textContent,
    banner: () => el('schedule-status-banner').innerHTML,
    lookup: (mssv) => {
      el('input-lookup-mssv').value = mssv;
      sandboxWindow.studentTestHelper.handleLookupMySchedule();
      return el('lookup-result').innerHTML;
    }
  };
}

// ===========================================================================
// DỮ LIỆU GIẢ
// ===========================================================================

function fullTable() {
  const table = {};
  SHIFT_IDS.forEach(id => {
    const [day, period] = id.split('_');
    table[id] = {
      shiftId: id,
      capacity: 2,
      status: 'full',
      members: FAKE_ROSTER,
      shiftInfo: { id, dayKey: day, period: period === 'S' ? 'Sáng' : 'Chiều' }
    };
  });
  return table;
}

/** Lịch tháng giả theo đúng quy tắc hiện hành (hoặc theo `weeks` truyền vào). */
function monthSchedule(month, year, weeks) {
  const list = weeks || MonthCalendarHelper.getMonthWeeks(month, year);
  return {
    month,
    year,
    totalWeeks: list.length,
    calendarWeeks: list,
    weeks: list.map(w => ({ weekNumber: w.weekNumber, month, year, calendarInfo: w, scheduleTable: fullTable() }))
  };
}

const KEY = {
  ACTIVE: 'ts_scheduler_active_month_v1',
  MONTH: 'ts_scheduler_month_result',
  LEGACY: 'ts_scheduler_schedule_result',
  ALL: 'ts_scheduler_all_months_v1',
  STUDENTS: 'ts_scheduler_students',
  REG: 'ts_scheduler_reg_config'
};

const active = (month, year) => JSON.stringify({ month, year });
/** Bảng 1 tuần kiểu cũ: luôn còn trên máy sinh viên (Cloud công bố scheduleResult). */
const LEGACY_WEEK = JSON.stringify({ timestamp: 1, scheduleTable: fullTable() });
const BASE = {
  [KEY.STUDENTS]: JSON.stringify(FAKE_ROSTER),
  [KEY.REG]: JSON.stringify({ isOpen: true, publishSchedule: true })
};

const EMPTY_TITLE = 'Ban Điều Hành Đang Tổng Hợp Lịch';

console.log('================================================================');
console.log('🚀 CỔNG SINH VIÊN: CHỐT CHẶN D4, TUẦN MỞ ĐẦU & TRA CỨU THÁNG HIỆN TẠI');
console.log('================================================================\n');

// ===========================================================================
console.log('▶ [NHÓM 1] Tuần mở đầu được chọn lại khi dữ liệu Cloud đổi tháng (ui-01)');
// ===========================================================================

runTest('1.1: Lần đầu vào trang (bộ nhớ trống) thứ Tư 09/12/2026 -> sau khi Cloud về mở Tuần 2', () => {
  const p = bootPortal({ store: Object.assign({}, BASE), now: [2026, 12, 9] });
  assert.strictEqual(p.helper.getTimetableView().week, 4,
    'Tiền đề: lúc khởi tạo chỉ có tháng dự phòng 10/2026 nên tuần bị kẹp về Tuần 4');

  p.cloudPull({ [KEY.ACTIVE]: active(12, 2026), [KEY.MONTH]: JSON.stringify(monthSchedule(12, 2026)) });

  assert.strictEqual(p.helper.getTimetableView().week, 2,
    'Hôm nay 09/12/2026 nằm trong Tuần 2 (07/12 – 11/12) của 12/2026');
  assert.ok(p.label().startsWith('Tuần 2 · 07/12 – 11/12/2026'), `Nhãn tuần sai: ${p.label()}`);
  assert.ok(p.label().includes('tuần này'), `Phải nói "tuần này": ${p.label()}`);
  assert.strictEqual(p.el('btn-student-week-today').getAttribute('aria-pressed'), 'true',
    '"Tuần hiện tại" phải được bấm xuống');
});

runTest('1.2: Chuyển kỳ 12/2026 (5 tuần) -> 01/2027 (4 tuần) lúc mở trang 04/01/2027: không kẹt ở Tuần 5', () => {
  const p = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.MONTH]: JSON.stringify(monthSchedule(12, 2026))
    }),
    now: [2027, 1, 4]
  });
  assert.strictEqual(p.helper.getTimetableView().week, 5, 'Tiền đề: bộ nhớ còn 12/2026, hôm nay sau tháng -> Tuần 5');

  p.cloudPull({ [KEY.ACTIVE]: active(1, 2027), [KEY.MONTH]: JSON.stringify(monthSchedule(1, 2027)) });

  assert.strictEqual(p.helper.getTimetableView().week, 1, '04/01/2027 là Tuần 1 của 01/2027');
  assert.ok(!p.grid().includes(EMPTY_TITLE), 'Lịch 01/2027 ĐÃ công bố: không được hiện "đang tổng hợp lịch"');
  assert.ok(p.grid().includes('Nguyen Test Mot'), 'Bảng phải vẽ đúng lịch đã công bố');
  assert.ok(p.banner().includes('đã công bố'), `Pill trạng thái sai: ${p.banner()}`);
  assert.ok(p.label().startsWith('Tuần 1 · 04/01 – 08/01/2027'), `Nhãn tuần sai: ${p.label()}`);
  assert.strictEqual(p.el('btn-student-week-next').disabled, false, 'Tuần sau phải bấm được');
});

runTest('1.3: Đã tự bước tuần và tháng KHÔNG đổi -> dữ liệu về không kéo người xem về tuần hôm nay', () => {
  const p = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.MONTH]: JSON.stringify(monthSchedule(12, 2026))
    }),
    now: [2026, 12, 9]
  });
  p.helper.stepTimetableWeek(1);
  p.helper.stepTimetableWeek(1);
  assert.strictEqual(p.helper.getTimetableView().week, 4);
  p.cloudPull({ [KEY.MONTH]: JSON.stringify(monthSchedule(12, 2026)) });
  assert.strictEqual(p.helper.getTimetableView().week, 4, 'Tuần người xem tự chọn phải được giữ');

  // Nhưng tháng áp dụng đổi thì chọn lại theo hôm nay, kể cả khi đã bước tuần
  // (Tuần 5 của 12/2026 không tồn tại ở 01/2027).
  p.helper.stepTimetableWeek(1);
  assert.strictEqual(p.helper.getTimetableView().week, 5);
  p.cloudPull({ [KEY.ACTIVE]: active(1, 2027), [KEY.MONTH]: JSON.stringify(monthSchedule(1, 2027)) });
  assert.strictEqual(p.helper.getTimetableView().week, 1, 'Hôm nay trước 01/2027 -> Tuần 1 của 01/2027');
  assert.ok(p.label().startsWith('Tuần 1 · 04/01 – 08/01/2027'), `Nhãn tuần phải theo 01/2027: ${p.label()}`);
  assert.ok(!p.grid().includes(EMPTY_TITLE), 'Lịch 01/2027 đã công bố phải được vẽ');
});

runTest('1.4: Sự kiện storage (Admin ở tab khác chuyển kỳ) cũng chọn lại tuần', () => {
  const p = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.MONTH]: JSON.stringify(monthSchedule(12, 2026))
    }),
    now: [2027, 1, 6]
  });
  assert.strictEqual(p.helper.getTimetableView().week, 5);
  p.store[KEY.ACTIVE] = active(1, 2027);
  p.store[KEY.MONTH] = JSON.stringify(monthSchedule(1, 2027));
  p.fireWindow('storage', { key: KEY.ACTIVE });
  assert.strictEqual(p.helper.getTimetableView().week, 1);
  assert.ok(!p.grid().includes(EMPTY_TITLE));
});

// ===========================================================================
console.log('\n▶ [NHÓM 2] Chốt chặn D4 không rơi về bảng 1 tuần kiểu cũ (ui-02)');
// ===========================================================================

function assertBlocked(p, what) {
  assert.ok(p.grid().includes(EMPTY_TITLE), `${what}: bảng phải ở trạng thái "đang tổng hợp lịch"`);
  assert.ok(!p.grid().includes('Nguyen Test Mot'), `${what}: không được vẽ người trực của bảng cũ`);
  assert.ok(p.banner().includes('Đang chờ xếp lịch'), `${what}: pill sai: ${p.banner()}`);
  assert.ok(!p.banner().includes('đã công bố'), `${what}: không được nói "đã công bố"`);
  assert.ok(p.label().includes('chưa có lịch công bố'), `${what}: nhãn biên sai: ${p.label()}`);

  const res = p.lookup('90000001');
  assert.ok(res.includes('Chưa có lịch trực công bố'), `${what}: tra cứu phải nói chưa công bố: ${res}`);
  assert.strictEqual(p.helper.getTimetableView().lookupMssv, '', `${what}: không được treo MSSV tra cứu`);

  const swap = p.helper.findStudentAndShiftsByMssv('90000001');
  assert.strictEqual(swap.schedulePublished, false, `${what}: hộp Đổi Ca phải coi là chưa công bố`);
  assert.strictEqual(swap.myShifts.length, 0, `${what}: hộp Đổi Ca không được nạp ca của bảng cũ`);
}

runTest('2.1: Tháng áp dụng 12/2026 + lịch tháng còn là 11/2026 + bảng 1 tuần cũ -> chưa công bố', () => {
  const p = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.MONTH]: JSON.stringify(monthSchedule(11, 2026)),
      [KEY.LEGACY]: LEGACY_WEEK
    })
  });
  assert.strictEqual(p.helper.readMonthScheduleStore(), null, 'Tiền đề: chốt chặn tháng khác trả null');
  assertBlocked(p, 'Lịch của tháng khác');
  p.helper.stepTimetableWeek(1);
  assert.ok(p.grid().includes(EMPTY_TITLE), 'Bước sang tuần khác cũng không được hiện bảng cũ');
});

runTest('2.2: Bản 12/2026 theo lịch 4 tuần CŨ (cửa sổ chuyển kỳ) + bảng 1 tuần cũ -> chưa công bố', () => {
  const stale = monthSchedule(12, 2026, MonthCalendarHelper.getLegacyMonthWeeks(12, 2026));
  const p = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.MONTH]: JSON.stringify(stale),
      [KEY.LEGACY]: LEGACY_WEEK
    })
  });
  assert.strictEqual(p.helper.isMonthScheduleCalendarStale(stale), true, 'Tiền đề: bản lưu lệch quy tắc');
  assertBlocked(p, 'Lịch lệch quy tắc');
});

runTest('2.3: Có tháng áp dụng nhưng chưa có lịch tháng nào + bảng 1 tuần cũ -> chưa công bố', () => {
  const p = bootPortal({
    store: Object.assign({}, BASE, { [KEY.ACTIVE]: active(12, 2026), [KEY.LEGACY]: LEGACY_WEEK })
  });
  assertBlocked(p, 'Chỉ có bảng 1 tuần');
});

runTest('2.4: Máy THUẦN kiểu cũ (không chút dữ liệu tháng nào) vẫn đọc bảng 1 tuần như trước', () => {
  const p = bootPortal({ store: Object.assign({}, BASE, { [KEY.LEGACY]: LEGACY_WEEK }) });
  assert.ok(p.grid().includes('Nguyen Test Mot'), 'Tương thích ngược: bảng 1 tuần vẫn được vẽ');
  assert.ok(p.lookup('90000001').includes('10 ca'), 'Tra cứu vẫn đếm ca trên bảng 1 tuần');
  assert.strictEqual(p.helper.findStudentAndShiftsByMssv('90000001').schedulePublished, true);
});

// ===========================================================================
console.log('\n▶ [NHÓM 3] Tra cứu MSSV chỉ xét tháng đang áp dụng (ui-03)');
// ===========================================================================

runTest('3.1: Tháng này chưa có lịch, kho lưu trữ có 11/2026 -> "Chưa có lịch trực công bố"', () => {
  const p = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.ALL]: JSON.stringify({ '2026-11': monthSchedule(11, 2026) })
    })
  });
  assert.ok(p.helper.getPrevMonthSchedule(), 'Tiền đề: lưu trữ tháng trước có thật');
  const res = p.lookup('99000001');
  assert.ok(res.includes('Chưa có lịch trực công bố'), `Phải nói chưa công bố, thực tế: ${res}`);
  assert.ok(!res.includes('Không tìm thấy'), 'Không được báo "không tìm thấy ca" khi chưa có lịch');
  assert.strictEqual(p.helper.getTimetableView().lookupMssv, '');
});

runTest('3.2: MSSV không có ca -> câu "không tìm thấy" không còn bảo đổi sang tháng khác', () => {
  const p = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.MONTH]: JSON.stringify(monthSchedule(12, 2026))
    })
  });
  const res = p.lookup('99000001');
  assert.ok(res.includes('Không tìm thấy ca trực của MSSV'), res);
  assert.ok(res.includes('Tháng 12/2026'), res);
  assert.ok(!/tháng khác/i.test(res), `Bộ chọn tháng đã bỏ, không được nhắc "đổi sang tháng khác": ${res}`);
});

runTest('3.3: Đang tô MSSV, Cloud chuyển sang 01/2027 chưa có lịch -> "Chưa có lịch trực công bố", bỏ treo MSSV', () => {
  const p = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.MONTH]: JSON.stringify(monthSchedule(12, 2026))
    })
  });
  const before = p.lookup('90000001');
  assert.ok(before.includes('50 ca'), `Tiền đề: MSSV có ca trong 12/2026: ${before}`);
  assert.strictEqual(p.helper.getTimetableView().lookupMssv, '90000001');

  // Cloud đổi kỳ sang 01/2027, lịch tháng trên máy vẫn là 12/2026 (01/2027 chưa công bố).
  p.cloudPull({ [KEY.ACTIVE]: active(1, 2027) });

  assert.ok(p.grid().includes(EMPTY_TITLE), 'Tiền đề: bảng ở trạng thái "đang tổng hợp lịch"');
  const res = p.el('lookup-result').innerHTML;
  assert.ok(res.includes('Chưa có lịch trực công bố'), `Phải nói chưa công bố, thực tế: ${res}`);
  assert.ok(!res.includes('Không tìm thấy'), `Không được báo "không tìm thấy ca": ${res}`);
  assert.strictEqual(p.helper.getTimetableView().lookupMssv, '', 'Không được treo MSSV tra cứu');

  // Sự kiện storage (Admin ở tab khác chuyển kỳ) đi cùng một đường.
  const q = bootPortal({
    store: Object.assign({}, BASE, {
      [KEY.ACTIVE]: active(12, 2026),
      [KEY.MONTH]: JSON.stringify(monthSchedule(12, 2026))
    })
  });
  q.lookup('90000001');
  q.store[KEY.ACTIVE] = active(1, 2027);
  q.fireWindow('storage', { key: KEY.ACTIVE });
  const res2 = q.el('lookup-result').innerHTML;
  assert.ok(res2.includes('Chưa có lịch trực công bố'), `storage: phải nói chưa công bố: ${res2}`);
  assert.strictEqual(q.helper.getTimetableView().lookupMssv, '');
});

// ===========================================================================
console.log('\n▶ [NHÓM 4] aria-labelledby của panel đăng ký trỏ tới tab đang chọn (ui-05)');
// ===========================================================================

runTest('4.1: Tháng 4 tuần (01/2027) và 5 tuần (12/2026): panel mang đúng tab đang chọn', () => {
  const jan = bootPortal({ store: Object.assign({}, BASE, { [KEY.ACTIVE]: active(1, 2027) }), now: [2027, 1, 6] });
  jan.helper.switchRegWeek(2);
  assert.strictEqual(jan.dom.panelMatrix.getAttribute('aria-labelledby'), 'reg-tab-week-2',
    'Không được trỏ vào tab "Tuần 5" đang bị ẩn');
  jan.helper.switchRegWeek('all');
  assert.strictEqual(jan.dom.panelAll.getAttribute('aria-labelledby'), 'reg-tab-all');

  const dec = bootPortal({ store: Object.assign({}, BASE, { [KEY.ACTIVE]: active(12, 2026) }) });
  [1, 3, 5].forEach(w => {
    dec.helper.switchRegWeek(w);
    assert.strictEqual(dec.dom.panelMatrix.getAttribute('aria-labelledby'), `reg-tab-week-${w}`);
  });
});

// ===========================================================================
console.log('\n▶ [NHÓM 5] Hai mắt xích CSS của trang sinh viên (ui-04, ui-06)');
// ===========================================================================

const cssNoComments = fs.readFileSync(path.resolve(__dirname, '..', 'css/style.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ');

/** Độ ưu tiên (a,b,c) của một selector ĐƠN GIẢN (không :is/:where/:not lồng). */
function specificity(sel) {
  const s = sel.replace(/::[\w-]+/g, ' ');
  const a = (s.match(/#[\w-]+/g) || []).length;
  const b = (s.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+/g) || []).length;
  const c = (s.replace(/\[[^\]]*\]/g, ' ').match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) || []).length;
  return [a, b, c];
}
const beats = (x, y) => (x[0] - y[0]) || (x[1] - y[1]) || (x[2] - y[2]);

/** Mọi [selector, khai báo] cấp cao nhất khớp `test`. */
function rulesMatching(test) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(cssNoComments))) {
    m[1].split(',').map(x => x.trim()).filter(Boolean).forEach(sel => {
      if (test(sel)) out.push([sel, m[2].replace(/\s+/g, ' ').trim()]);
    });
  }
  return out;
}

runTest('5.1: Nút bước tuần bị tắt khác nút thường — quy tắc phải THẮNG .filter-group > .filter-btn:disabled', () => {
  const generic = specificity('.filter-group > .filter-btn:disabled');
  const own = rulesMatching(sel => /\.sv-tt-weekstep:disabled$/.test(sel));
  assert.ok(own.length > 0, 'Thiếu quy tắc riêng cho .sv-tt-weekstep:disabled');
  const winning = own.filter(([sel, decls]) => beats(specificity(sel), generic) > 0 && /(^|;)\s*color\s*:/.test(decls));
  assert.ok(winning.length > 0,
    `Quy tắc đổi màu nút tắt phải có độ ưu tiên > ${generic.join(',')}. Đang có: `
    + own.map(([s]) => `${s} (${specificity(s).join(',')})`).join('; '));
  winning.forEach(([sel, decls]) => {
    assert.ok(!/color\s*:\s*var\(--m3-on-surface-variant\)/.test(decls),
      `${sel}: màu chữ không được trùng màu nút thường`);
    assert.ok(!/opacity\s*:\s*0?\.\d/.test(decls), `${sel}: không hạ opacity của chữ (§3.4)`);
  });
});

runTest('5.2: Thanh tab tháng 5 tuần gập hai hàng cho tới khi sáu thẻ vừa một hàng', () => {
  // Bề rộng một hàng: 6 thẻ × min-width + 5 khe 3px + đệm 2 × 3px.
  const base = rulesMatching(sel => sel === '.student-page .sv-week-tabs .month-week-tab')
    .map(([, d]) => /min-width:\s*(\d+)px/.exec(d)).find(Boolean);
  assert.ok(base, 'Không đọc được min-width gốc của thẻ tuần');
  const oneRow = 6 * Number(base[1]) + 5 * 3 + 6;
  // Đo thật: ở viewport 600px thanh tab rộng 518px -> phần vỏ quanh thanh 82px.
  const needViewport = oneRow + (600 - 518);

  const medias = [...cssNoComments.matchAll(/@media\s*\(max-width:\s*([\d.]+)px\)\s*\{/g)];
  /** Thân của khối @media, đếm ngoặc để không tràn sang khối kế tiếp. */
  const bodyOf = (m) => {
    const start = m.index + m[0].length;
    let depth = 1;
    for (let i = start; i < cssNoComments.length; i++) {
      if (cssNoComments[i] === '{') depth++;
      else if (cssNoComments[i] === '}' && --depth === 0) return cssNoComments.slice(start, i);
    }
    return '';
  };
  const wrapBlock = medias.find(m =>
    /\.sv-week-tabs\[data-week-count="5"\]\s*\{\s*flex-wrap:\s*wrap/.test(bodyOf(m)));
  assert.ok(wrapBlock, 'Thiếu khối @media gập hai hàng cho data-week-count="5"');
  assert.ok(Number(wrapBlock[1]) >= needViewport,
    `Khối gập dừng ở ${wrapBlock[1]}px nhưng một hàng chỉ vừa từ ~${needViewport}px: `
    + 'giữa hai mốc thẻ "Cả Tháng" bị cắt và thanh cuộn ngang âm thầm');
});

runTest('5.3: Ghi chú bộ bước tuần trong index.html không còn tả đường sang tháng trước / tab tháng', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
  const navAt = html.indexOf('id="student-week-selector"');
  assert.ok(navAt > 0, 'Thiếu #student-week-selector');
  const commentStart = html.lastIndexOf('<!--', navAt);
  const comment = html.slice(commentStart, html.indexOf('-->', commentStart));
  assert.ok(!/tháng liền trước|hai tab tháng/.test(comment),
    `Ghi chú cũ vẫn tả bộ bước nhảy sang tháng trước: ${comment}`);
  assert.ok(/Tuần 1/.test(comment), 'Ghi chú phải nói Tuần 1 là mép trái cứng');
});

// ===========================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${testsPassed}/${testsPassed + testsFailed} TESTS ĐẠT CHUẨN`
  + ` (${Math.round((testsPassed / Math.max(1, testsPassed + testsFailed)) * 100)}%)`);
console.log('================================================================\n');

if (testsFailed > 0) process.exit(1);
