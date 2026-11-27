/**
 * ============================================================================
 * CỔNG SINH VIÊN — THÁNG 5 TUẦN & NGÀY NGHỈ LỄ (D8 + phần D4 của sinh viên)
 * ============================================================================
 * Khoá chặt phần giao diện sinh viên của việc chuyển hệ thống từ "tháng luôn
 * 4 tuần" sang "4 HOẶC 5 tuần, tuần thuộc tháng chứa ngày thứ Năm":
 *
 *  1. Số tuần N chỉ đến từ MonthCalendarHelper.getWeekCount: tab tuần, khung
 *     {1…N}, bộ đếm "T1…TN", nút ✏️ của Tổng Quan và hai nút ‹ ›.
 *  2. Tuần 5 ĐĂNG KÝ ĐƯỢC THẬT: tick ô ở tuần 5 phải lưu vào tuần 5, sống qua
 *     lần đổi tab, đi vào bản ghi localStorage và vào payload gửi Cloud.
 *  3. Ngày nghỉ lễ (Thứ Sáu 01/01 — Tết Dương lịch) là ca ĐÓNG: ô tick bị vô
 *     hiệu hoá kèm chữ "Nghỉ lễ", chọn nhanh cả tháng không chạm tới nó, và
 *     không có đường nào ghi được nó vào ca rảnh.
 *  4. Lịch ĐÃ LƯU là nguồn sự thật cho chính nó: không đọc vượt weeks.length,
 *     ngày ca lấy từ fullDate (01/01/2027, KHÔNG phải 01/01/2026).
 *  5. D4 — bản công bố của tháng thời kỳ mới mà lịch tuần lệch quy tắc thì
 *     coi như CHƯA CÔNG BỐ, thà hiện "đang tổng hợp lịch" còn hơn in sai ngày
 *     cho cả tháng.
 *  6. Tháng 10/2026 và 11/2026 KHÔNG đổi một chi tiết nào.
 *
 * Dữ liệu kiểm thử là họ tên/MSSV GIẢ hoàn toàn. File nạp js/student.js THẬT
 * trong sandbox VM kèm một DOM tối giản, không chép lại logic.
 *
 * Chạy trực tiếp: node tests/student_five_weeks.test.js
 * ============================================================================
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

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

/**
 * Mảng/đối tượng do sandbox VM tạo ra KHÔNG dùng chung prototype với realm
 * này, nên assert.deepStrictEqual sẽ báo "same structure but not
 * reference-equal". Hàm này đưa giá trị về cấu trúc thuần của realm hiện tại
 * trước khi so sánh.
 */
function plain(value) {
  return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

const DAY_KEYS = ['T2', 'T3', 'T4', 'T5', 'T6'];
const DAY_NAMES = {
  T2: 'Thứ Hai', T3: 'Thứ Ba', T4: 'Thứ Tư', T5: 'Thứ Năm', T6: 'Thứ Sáu'
};
const SHIFT_IDS = [];
DAY_KEYS.forEach(d => { SHIFT_IDS.push(`${d}_S`, `${d}_C`); });

// ===========================================================================
// DOM TỐI GIẢN — chỉ đủ những gì js/student.js thật sự chạm tới
// ===========================================================================

function makeElement(tag, opts = {}) {
  const attrs = Object.assign({}, opts.attrs || {});
  const classes = new Set((opts.className || '').split(/\s+/).filter(Boolean));
  const listeners = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: opts.id || '',
    value: opts.value !== undefined ? opts.value : '',
    checked: false,
    disabled: false,
    hidden: false,
    style: {},
    dataset: {},
    textContent: opts.textContent || '',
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
    getClasses: () => Array.from(classes),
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

/** So khớp bộ chọn ĐƠN GIẢN ('.class', 'tag') — đủ cho closest/querySelector. */
function matchesSimple(el, sel) {
  const s = String(sel || '').trim();
  if (!s) return false;
  if (s.startsWith('.')) return el.classList.contains(s.slice(1));
  if (s.startsWith('#')) return el.id === s.slice(1);
  return el.tagName === s.toUpperCase();
}

function fire(el, type) {
  (el._listeners[type] || []).forEach(fn => fn({
    type,
    target: el,
    preventDefault() {},
    stopPropagation() {}
  }));
}

/**
 * Dựng cây DOM của vùng đăng ký ca rảnh: 6 tab tuần (1…5 + Cả Tháng), 10 ô
 * tick nằm trong <td> như index.html, và các nhãn mà js/student.js ghi vào.
 */
function buildPortalDom() {
  const byId = {};
  const register = (el) => { if (el.id) byId[el.id] = el; return el; };

  // --- Thanh tab tuần ---
  const tabWrap = register(makeElement('div', { id: 'reg-week-tabs' }));
  const tabs = [];
  ['1', '2', '3', '4', '5', 'all'].forEach(week => {
    const tab = register(makeElement('button', {
      id: week === 'all' ? 'reg-tab-all' : `reg-tab-week-${week}`,
      className: 'month-week-tab',
      attrs: { 'data-week': week, 'aria-controls': week === 'all' ? 'month-overview-container' : 'shift-matrix-container' }
    }));
    if (week === '5') tab.hidden = true;
    tab.appendChild(makeElement('span', { className: 'tab-week-dates' }));
    tab.appendChild(register(makeElement('span', {
      className: 'tab-week-count',
      id: `badge-week-count-${week}`
    })));
    tabWrap.appendChild(tab);
    tabs.push(tab);
  });

  // --- Ma trận 10 ô tick ---
  const checkboxes = [];
  const toggles = [];
  const cells = [];
  SHIFT_IDS.forEach(shiftId => {
    const td = makeElement('td');
    const toggle = makeElement('label', { className: 'slot-toggle' });
    const [dayKey, periodKey] = shiftId.split('_');
    const cb = register(makeElement('input', {
      id: `cb-${shiftId}`,
      className: 'slot-checkbox',
      value: shiftId,
      // Nhãn gốc giống index.html: "Rảnh Sáng Thứ Hai".
      attrs: {
        'aria-label': `Rảnh ${periodKey === 'S' ? 'Sáng' : 'Chiều'} ${DAY_NAMES[dayKey]}`
      }
    }));
    toggle.appendChild(cb);
    toggle.appendChild(register(makeElement('span', {
      id: `slot-text-${shiftId}`, className: 'slot-state-text'
    })));
    td.appendChild(toggle);
    cells.push(td);
    toggles.push(toggle);
    checkboxes.push(cb);
  });

  DAY_KEYS.forEach(d => register(makeElement('div', { id: `date-badge-${d}` })));
  [
    'current-week-label', 'shift-matrix-container', 'month-overview-container',
    'selected-shift-count', 'card-student-shifts-summary', 'student-matrix-area',
    'input-studentid', 'student-timetable-grid', 'student-agenda-mobile',
    'student-week-label', 'schedule-status-banner', 'schedule-update-time'
  ].forEach(id => register(makeElement('div', { id })));

  const regCard = makeElement('div', { className: 'student-reg-card' });

  return { byId, tabWrap, tabs, checkboxes, toggles, cells, regCard };
}

/** Nạp js/month_calendar.js + js/student.js thật trên DOM tối giản. */
function bootPortal(options = {}) {
  const store = Object.assign({}, options.store || {});
  const storage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };

  const dom = buildPortalDom();
  const stubs = {};
  const toasts = [];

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
    addEventListener() {},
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
    location: { href: 'http://localhost/index.html' },
    MonthCalendarHelper: undefined,
    SchedulerEngine: undefined,
    CloudSyncManager: undefined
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

  ['js/month_calendar.js', 'js/student.js'].forEach(rel => {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8'), sandbox, { filename: rel });
  });

  const helper = sandboxWindow.studentTestHelper;
  return {
    store, dom, toasts, window: sandboxWindow, document, helper,
    tabOf: (week) => dom.tabs.find(t => t.getAttribute('data-week') === String(week)),
    cbOf: (shiftId) => dom.checkboxes.find(c => c.value === shiftId),
    textOf: (shiftId) => dom.byId[`slot-text-${shiftId}`],
    /** Tick/bỏ tick một ô ĐÚNG CÁCH người dùng làm: đổi checked rồi phát 'change'. */
    tick: (shiftId, on = true) => {
      const cb = dom.checkboxes.find(c => c.value === shiftId);
      cb.checked = on;
      fire(cb, 'change');
      return cb;
    }
  };
}

const activeMonthStore = (month, year) => ({
  ts_scheduler_active_month_v1: JSON.stringify({ month, year })
});

/** Danh sách CTV GIẢ (không có một cái tên hay MSSV thật nào). */
const FAKE_ROSTER = [
  { id: 'sv-fake-1', studentId: '90000001', fullName: 'Nguyen Test Mot' },
  { id: 'sv-fake-2', studentId: '90000002', fullName: 'Tran Test Hai' }
];

/** Lịch tháng GIẢ dựng từ đúng lịch của MonthCalendarHelper. */
function fakeMonthSchedule(helperRef, month, year, fill) {
  const weeks = helperRef.getMonthWeeks(month, year);
  return {
    month, year,
    totalWeeks: weeks.length,
    calendarWeeks: weeks,
    weeks: weeks.map(w => ({
      weekNumber: w.weekNumber,
      month, year,
      calendarInfo: w,
      scheduleTable: (fill && fill(w)) || {}
    }))
  };
}

const MonthCalendarHelper = require('../js/month_calendar.js');

console.log('================================================================');
console.log('🚀 CỔNG SINH VIÊN: THÁNG 5 TUẦN, NGÀY NGHỈ LỄ & LỊCH ĐÃ LƯU');
console.log('================================================================\n');

// ===========================================================================
console.log('▶ [NHÓM 1] Số tuần N chỉ đến từ MonthCalendarHelper');
// ===========================================================================

runTest('1.1: getRegWeekCount = 5 cho 12/2026 và 4 cho 10|11/2026', () => {
  assert.strictEqual(bootPortal({ store: activeMonthStore(12, 2026) }).helper.getRegWeekCount(), 5);
  assert.strictEqual(bootPortal({ store: activeMonthStore(11, 2026) }).helper.getRegWeekCount(), 4);
  assert.strictEqual(bootPortal({ store: activeMonthStore(10, 2026) }).helper.getRegWeekCount(), 4);
  assert.strictEqual(bootPortal({ store: activeMonthStore(1, 2027) }).helper.getRegWeekCount(), 4);
  assert.strictEqual(bootPortal({ store: activeMonthStore(4, 2027) }).helper.getRegWeekCount(), 5);
});

runTest('1.2: Khung {1…N} có đúng N khoá — tháng 4 tuần KHÔNG sinh thêm khoá "5"', () => {
  const dec = plain(bootPortal({ store: activeMonthStore(12, 2026) }).helper.getEmptyMonthlyShifts());
  assert.deepStrictEqual(Object.keys(dec).sort(), ['1', '2', '3', '4', '5']);

  const nov = plain(bootPortal({ store: activeMonthStore(11, 2026) }).helper.getEmptyMonthlyShifts());
  assert.deepStrictEqual(Object.keys(nov).sort(), ['1', '2', '3', '4'],
    'Tháng 4 tuần phải giữ ĐÚNG 4 khoá: ghi thêm "5" vào hồ sơ đã lưu là làm bẩn dữ liệu kỳ cũ');
});

runTest('1.3: Tháng 5 tuần hiện tab "Tuần 5"; tháng 4 tuần ẩn nó khỏi nhóm tab', () => {
  const dec = bootPortal({ store: activeMonthStore(12, 2026) });
  assert.strictEqual(dec.tabOf(5).hidden, false, 'Tháng 12/2026 phải có tab Tuần 5');
  assert.strictEqual(dec.dom.tabWrap.getAttribute('data-week-count'), '5');
  assert.strictEqual(dec.tabOf('all').querySelector('.tab-week-dates').textContent, 'Toàn bộ 5 tuần');

  const nov = bootPortal({ store: activeMonthStore(11, 2026) });
  assert.strictEqual(nov.tabOf(5).hidden, true,
    'Tháng 4 tuần: tab Tuần 5 phải mang hidden (ra khỏi cả chuỗi Tab lẫn cây trợ năng)');
  assert.strictEqual(nov.dom.tabWrap.getAttribute('data-week-count'), '4');
  assert.strictEqual(nov.tabOf('all').querySelector('.tab-week-dates').textContent, 'Toàn bộ 4 tuần');
});

runTest('1.4: Ngày trên tab của 12/2026: Tuần 1 = 30/11 - 04/12, Tuần 5 = 28/12 - 01/01', () => {
  const dec = bootPortal({ store: activeMonthStore(12, 2026) });
  assert.strictEqual(dec.tabOf(1).querySelector('.tab-week-dates').textContent, '30/11 - 04/12');
  assert.strictEqual(dec.tabOf(5).querySelector('.tab-week-dates').textContent, '28/12 - 01/01');
});

runTest('1.5: Nhãn tuần 5 in đủ năm 2027 ở đầu cuối (28/12/2026 - 01/01/2027)', () => {
  const dec = bootPortal({ store: activeMonthStore(12, 2026) });
  dec.helper.switchRegWeek(5);
  const label = dec.dom.byId['current-week-label'].innerHTML;
  assert.ok(label.includes('Tuần 5'), `Nhãn phải nói Tuần 5: ${label}`);
  assert.ok(label.includes('28/12/2026 - 01/01/2027'),
    `Nhãn phải in đúng năm hai đầu tuần: ${label}`);
});

runTest('1.6: Nút ✏️ của Tổng Quan và nút ‹ › bước đúng trong 1…N', () => {
  const dec = bootPortal({ store: activeMonthStore(12, 2026) });
  dec.window.studentSwitchToWeek(5);
  assert.ok(dec.dom.byId['current-week-label'].innerHTML.includes('Tuần 5'),
    'studentSwitchToWeek(5) ở tháng 5 tuần phải mở ĐÚNG tuần 5 (trước đây bị kẹp về 4)');

  dec.window.studentStepRegWeek(1);
  assert.ok(dec.dom.byId['current-week-label'].innerHTML.includes('Tuần 5'),
    '› ở tuần cuối phải đứng lại tuần 5');
  dec.window.studentStepRegWeek(-1);
  assert.ok(dec.dom.byId['current-week-label'].innerHTML.includes('Tuần 4'), '‹ phải về tuần 4');

  const nov = bootPortal({ store: activeMonthStore(11, 2026) });
  nov.window.studentSwitchToWeek(5);
  assert.ok(nov.dom.byId['current-week-label'].innerHTML.includes('Tuần 4'),
    'Tháng 4 tuần: yêu cầu tuần 5 phải kẹp về tuần 4');
});

runTest('1.7: Tab "Cả Tháng" nói đúng số tuần trong nhãn tổng quan', () => {
  const dec = bootPortal({ store: activeMonthStore(12, 2026) });
  dec.helper.switchRegWeek('all');
  assert.ok(dec.dom.byId['current-week-label'].innerHTML.includes('(5 Tuần)'),
    dec.dom.byId['current-week-label'].innerHTML);
});

runTest('1.8: Tổng Quan Cả Tháng vẽ đủ 5 thẻ tuần của 12/2026', () => {
  const dec = bootPortal({ store: activeMonthStore(12, 2026) });
  dec.helper.switchRegWeek('all');
  const html = dec.dom.byId['month-overview-container'].innerHTML;
  [1, 2, 3, 4, 5].forEach(w => {
    assert.ok(html.includes(`Tuần ${w}`), `Thiếu thẻ Tuần ${w} trong Tổng Quan`);
  });
  assert.ok(html.includes('30/11 - 04/12') && html.includes('28/12 - 01/01'),
    'Thẻ tuần phải mang ngày thật của tuần đầu và tuần cuối');
});

// ===========================================================================
console.log('\n▶ [NHÓM 2] Tuần 5 đăng ký được THẬT (không mất dữ liệu âm thầm)');
// ===========================================================================

runTest('2.1: Tick ô ở tuần 5 được lưu vào tuần 5 và sống qua lần đổi tab', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  p.helper.switchRegWeek(5);
  p.tick('T2_S');

  assert.deepStrictEqual(plain(p.helper.getMonthlyShifts()[5]), ['T2_S'],
    'Ô tick ở tuần 5 phải đi vào monthlyAvailableShifts[5]');

  p.helper.switchRegWeek(1);
  assert.strictEqual(p.cbOf('T2_S').checked, false, 'Tuần 1 chưa chọn gì');
  p.helper.switchRegWeek(5);
  assert.strictEqual(p.cbOf('T2_S').checked, true,
    'Quay lại tuần 5 phải thấy lại ô đã tick (trước đây bị xoá sạch)');
});

runTest('2.2: Bộ đếm và huy hiệu đếm cả tuần 5 ("T5: n", tổng đúng)', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  p.helper.switchRegWeek(5);
  p.tick('T2_S');
  p.tick('T3_C');

  assert.strictEqual(p.tabOf(5).querySelector('.tab-week-count').textContent, '2 ca');
  const counter = p.dom.byId['selected-shift-count'].innerHTML;
  assert.ok(counter.includes('<b>2</b> ca đã chọn'), counter);
  assert.ok(counter.includes('T5: 2'), `Bộ đếm phải có cột T5: ${counter}`);
  assert.ok(counter.includes('T1: 0 • T2: 0 • T3: 0 • T4: 0 • T5: 2'), counter);
  assert.ok(p.dom.byId['card-student-shifts-summary'].textContent.includes('T5: 2'),
    p.dom.byId['card-student-shifts-summary'].textContent);
});

runTest('2.3: Tháng 4 tuần: bộ đếm KHÔNG mọc thêm cột T5', () => {
  const p = bootPortal({ store: activeMonthStore(11, 2026) });
  p.helper.switchRegWeek(1);
  p.tick('T2_S');
  const counter = p.dom.byId['selected-shift-count'].innerHTML;
  assert.ok(counter.includes('T1: 1 • T2: 0 • T3: 0 • T4: 0'), counter);
  assert.ok(!counter.includes('T5:'), `Tháng 11/2026 không được có cột T5: ${counter}`);
});

runTest('2.4: Gửi đăng ký lưu đủ khoá "5" vào bản ghi và vào availableShifts', () => {
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_students: JSON.stringify(FAKE_ROSTER)
    })
  });
  p.helper.register('90000001', { 1: ['T2_S'], 5: ['T3_S', 'T2_C'] });

  const saved = JSON.parse(p.store.ts_scheduler_students)
    .find(s => s.studentId === '90000001');
  assert.deepStrictEqual(Object.keys(saved.monthlyAvailableShifts).sort(),
    ['1', '2', '3', '4', '5'], 'Bản ghi phải có đủ 5 khoá tuần');
  assert.deepStrictEqual(plain(saved.monthlyAvailableShifts[5]).sort(), ['T2_C', 'T3_S']);
  assert.ok(saved.availableShifts.includes('T2_C'),
    'availableShifts (hợp của mọi tuần) phải chứa ca của tuần 5');
});

runTest('2.5: Payload gửi Cloud mang đủ shifts[5] và shiftCount tính cả tuần 5', () => {
  const sent = [];
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_students: JSON.stringify(FAKE_ROSTER)
    })
  });
  p.window.CloudSyncManager = {
    submitRegistration: (mssv, payload) => {
      sent.push({ mssv, payload });
      return { then: () => ({ catch: () => {} }) };
    }
  };
  p.helper.register('90000002', { 2: ['T3_S'], 5: ['T2_S', 'T4_C'] });

  assert.strictEqual(sent.length, 1, 'Phải gửi đúng một lần');
  const payload = plain(sent[0].payload);
  assert.deepStrictEqual(Object.keys(payload.shifts).sort(),
    ['1', '2', '3', '4', '5']);
  assert.deepStrictEqual(payload.shifts[5].sort(), ['T2_S', 'T4_C']);
  assert.strictEqual(payload.shiftCount, 3,
    'shiftCount phải cộng cả tuần 5 (1 + 2)');
  assert.deepStrictEqual(payload.month, { month: 12, year: 2026 });
});

runTest('2.6: Hồ sơ đã lưu có khoá "5" được nạp lại đủ ở tháng 5 tuần', () => {
  const roster = [Object.assign({}, FAKE_ROSTER[0], {
    monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: ['T3_C'] },
    availableShifts: ['T2_S', 'T3_C']
  })];
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_students: JSON.stringify(roster)
    })
  });
  p.dom.byId['input-studentid'].value = '90000001';
  fire(p.dom.byId['input-studentid'], 'input');
  assert.deepStrictEqual(plain(p.helper.getMonthlyShifts()[5]), ['T3_C'],
    'Đọc hồ sơ ở tháng 5 tuần phải giữ nguyên tuần 5');
});

runTest('2.7: "Áp dụng cho các tuần còn lại" phủ đủ 5 tuần', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  p.helper.switchRegWeek(1);
  p.tick('T2_S');
  p.helper.copyCurrentWeekToMonth();
  const shifts = plain(p.helper.getMonthlyShifts());
  [1, 2, 3, 4, 5].forEach(w => {
    assert.ok((shifts[w] || []).includes('T2_S'), `Tuần ${w} phải được sao chép`);
  });
});

// ===========================================================================
console.log('\n▶ [NHÓM 3] Ngày nghỉ lễ 01/01 là ca ĐÓNG ở mọi đường ghi');
// ===========================================================================

runTest('3.1: Tuần 5 của 12/2026 đóng đúng hai ca Thứ Sáu; các tuần khác không đóng gì', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  assert.deepStrictEqual(plain(p.helper.getClosedShiftIdsOfRegWeek(5)).sort(), ['T6_C', 'T6_S']);
  [1, 2, 3, 4].forEach(w => {
    assert.deepStrictEqual(plain(p.helper.getClosedShiftIdsOfRegWeek(w)), [],
      `Tuần ${w} không có ngày lễ nào`);
  });
  const nov = bootPortal({ store: activeMonthStore(11, 2026) });
  [1, 2, 3, 4].forEach(w => {
    assert.deepStrictEqual(plain(nov.helper.getClosedShiftIdsOfRegWeek(w)), []);
  });
});

runTest('3.2: Ô tick của ngày lễ bị vô hiệu hoá và nói CHỮ "Nghỉ lễ"', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  p.helper.switchRegWeek(5);

  ['T6_S', 'T6_C'].forEach(id => {
    assert.strictEqual(p.cbOf(id).disabled, true, `${id} phải disabled`);
    assert.strictEqual(p.cbOf(id).getAttribute('aria-disabled'), 'true',
      `${id} phải có aria-disabled (trạng thái không được nói bằng màu một mình)`);
    assert.ok(p.textOf(id).textContent.includes('Nghỉ lễ'),
      `${id} phải mang chữ "Nghỉ lễ", thực tế "${p.textOf(id).textContent}"`);
    // Ô chỉ rộng ~50px ở 390px nên trong ô chỉ hai chữ "Nghỉ lễ"; TÊN ngày lễ
    // đi theo aria-label để trình đọc màn hình vẫn nghe đủ.
    assert.ok(String(p.cbOf(id).getAttribute('aria-label')).includes('Tết Dương lịch'),
      `${id} phải nói rõ tên ngày lễ ở aria-label: "${p.cbOf(id).getAttribute('aria-label')}"`);
  });

  assert.strictEqual(p.cbOf('T5_S').disabled, false, 'Thứ Năm 31/12 vẫn trực bình thường');
  assert.ok(p.textOf('T5_S').textContent.includes('trống') || p.textOf('T5_S').textContent.includes('xếp'),
    `Ô thường vẫn nói trạng thái ca: "${p.textOf('T5_S').textContent}"`);

  p.helper.switchRegWeek(4);
  assert.strictEqual(p.cbOf('T6_S').disabled, false,
    'Đổi sang tuần không có lễ phải mở lại ô Thứ Sáu');
  assert.strictEqual(p.cbOf('T6_S').getAttribute('aria-label'), 'Rảnh Sáng Thứ Sáu',
    'Nhãn gốc của ô phải được trả lại, không giữ mãi nhãn "Nghỉ lễ" của tuần trước');
});
runTest('3.2b: Lần đánh giá cổng đăng ký định kỳ KHÔNG mở lại ô nghỉ lễ', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  p.helper.switchRegWeek(5);
  assert.strictEqual(p.cbOf('T6_S').disabled, true);

  // evaluateRegistrationWindow() chạy lại mỗi 30 giây và mỗi lần Admin đổi
  // cấu hình; nó gán cb.disabled cho TẤT CẢ ô theo trạng thái cổng.
  p.helper.evaluateRegistrationWindow();
  assert.strictEqual(p.cbOf('T6_S').disabled, true,
    'Ô nghỉ lễ phải vẫn khoá sau khi đánh giá lại cổng đăng ký');
  assert.strictEqual(p.cbOf('T2_S').disabled, false,
    'Ô thường vẫn mở khi cổng còn mở');
});

runTest('3.3: Không có đường nào ghi được ca nghỉ lễ vào ca rảnh', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  p.helper.switchRegWeek(5);

  // (a) tick trực tiếp
  p.tick('T6_S');
  assert.deepStrictEqual(plain(p.helper.getMonthlyShifts()[5]), [],
    'Tick ô nghỉ lễ không được lưu gì');
  assert.strictEqual(p.cbOf('T6_S').checked, false, 'Ô nghỉ lễ phải bị bỏ tick lại');

  // (b) chọn nhanh "tất cả ca Sáng cả tháng"
  p.helper.quickMorningAllMonth();
  const shifts = plain(p.helper.getMonthlyShifts());
  assert.ok(!shifts[5].includes('T6_S'),
    'Chọn nhanh cả tháng không được chạm ca nghỉ lễ của tuần 5');
  assert.ok(shifts[5].includes('T2_S') && shifts[4].includes('T6_S'),
    'Các ca còn lại vẫn phải được chọn, kể cả Thứ Sáu của tuần không có lễ');
});

runTest('3.4: Gửi đăng ký lọc bỏ ca nghỉ lễ có sẵn trong dữ liệu đầu vào', () => {
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_students: JSON.stringify(FAKE_ROSTER)
    })
  });
  p.helper.register('90000001', { 5: ['T6_S', 'T6_C', 'T2_S'] });
  const saved = JSON.parse(p.store.ts_scheduler_students)
    .find(s => s.studentId === '90000001');
  assert.deepStrictEqual(plain(saved.monthlyAvailableShifts[5]), ['T2_S'],
    'Ca của ngày lễ phải bị lọc trước khi lưu/gửi');
});

runTest('3.5: Tổng Quan Cả Tháng nói "Nghỉ lễ" ở ngày lễ, không để hai pill xám', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  p.helper.switchRegWeek('all');
  const html = p.dom.byId['month-overview-container'].innerHTML;
  assert.ok(html.includes('Nghỉ lễ'), 'Tổng Quan phải có chữ "Nghỉ lễ"');
  assert.ok(html.includes('is-holiday'), 'Hàng ngày lễ phải mang class riêng để CSS tô');
});

// ===========================================================================
console.log('\n▶ [NHÓM 4] Lịch ĐÃ LƯU là nguồn sự thật cho chính nó (D3)');
// ===========================================================================

runTest('4.1: Không đọc vượt weeks.length — tuần 5 của lịch 4 tuần trả null', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  const four = { weeks: [{ weekNumber: 1 }, { weekNumber: 2 }, { weekNumber: 3 }, { weekNumber: 4 }] };
  assert.strictEqual(p.helper.getWeekResultOfSchedule(four, 5), null,
    'Lịch 4 tuần không được trả tuần 4 khi hỏi tuần 5 (nhãn "Tuần 5" + dữ liệu tuần 4 = đọc sai người)');
  assert.strictEqual(p.helper.getWeekResultOfSchedule(four, 4).weekNumber, 4);

  const five = fakeMonthSchedule(MonthCalendarHelper, 12, 2026);
  assert.strictEqual(p.helper.getWeekResultOfSchedule(five, 5).weekNumber, 5);
});

runTest('4.2: storedWeeksConfig ưu tiên calendarWeeks đã lưu, không tính lại', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  const legacy = MonthCalendarHelper.getLegacyMonthWeeks(12, 2026);
  const cfg = plain(p.helper.getStoredWeeksConfig({ calendarWeeks: legacy, weeks: legacy.map(w => ({ weekNumber: w.weekNumber })) }, 12, 2026));
  assert.strictEqual(cfg.length, 4, 'Bản lưu 4 tuần phải đọc ra 4 tuần');
  assert.strictEqual(cfg[0].startDateStr, '07/12',
    'Phải giữ ngày của BẢN LƯU (07/12), không áp lịch mới (30/11) lên dữ liệu cũ');
});

runTest('4.3: Bản lưu 4 tuần không kèm lịch của tháng thời kỳ mới đọc theo quy tắc CŨ', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  const cfg = plain(p.helper.getStoredWeeksConfig({
    weeks: [1, 2, 3, 4].map(n => ({ weekNumber: n }))
  }, 12, 2026));
  assert.strictEqual(cfg.length, 4);
  assert.strictEqual(cfg[0].startDateStr, '07/12');
  assert.strictEqual(cfg[3].startDateStr, '28/12');
});

runTest('4.4: Ngày ca lấy từ fullDate — 01/01 của tuần 5 là năm 2027', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  // Date dựng trong sandbox không instanceof Date của realm này: so bằng
  // getFullYear/getMonth/getDate, đúng những gì giao diện đọc ra.
  const d = p.helper.resolveShiftDate(2026, 12, 5, 'T6_C');
  assert.ok(d && typeof d.getFullYear === 'function', 'Phải trả về một đối tượng ngày');
  assert.strictEqual(d.getFullYear(), 2027,
    'Ca ngày 01/01 của tuần cuối tháng 12/2026 phải là 01/01/2027, không phải 2026');
  assert.strictEqual(d.getMonth(), 0);
  assert.strictEqual(d.getDate(), 1);

  const d1 = p.helper.resolveShiftDate(2026, 12, 1, 'T2_S');
  assert.strictEqual(d1.getFullYear(), 2026);
  assert.strictEqual(d1.getMonth(), 10, 'Tuần 1 của 12/2026 bắt đầu 30/11/2026 (tháng 11)');
  assert.strictEqual(d1.getDate(), 30);
});

runTest('4.5: Lịch sử ca trực in đúng ngày của tuần 5 (28/12/2026 và 01/01/2027)', () => {
  const sched = fakeMonthSchedule(MonthCalendarHelper, 12, 2026, (w) => {
    if (w.weekNumber !== 5) return {};
    const member = { id: 'sv-fake-1', studentId: '90000001', fullName: 'Nguyen Test Mot' };
    return {
      T2_S: { shiftId: 'T2_S', capacity: 1, status: 'full', members: [member], shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' } },
      T6_C: { shiftId: 'T6_C', capacity: 1, status: 'full', members: [member], shiftInfo: { dayName: 'Thứ 6', period: 'Chiều', time: '13:00 - 16:30' } }
    };
  });
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(sched)
    })
  });

  const history = p.helper.buildShiftHistory('90000001');
  assert.strictEqual(history.totalShifts, 2, 'Phải thấy đủ 2 ca của tuần 5');
  const labels = plain(history.months[0].shifts.map(s => s.dateLabel)).sort();
  assert.deepStrictEqual(labels.slice().sort(), ['01/01/2027', '28/12/2026'],
    `Ngày phải vắt đúng sang năm 2027: ${JSON.stringify(labels)}`);
  history.months[0].shifts.forEach(s => {
    assert.strictEqual(s.weekNum, 5, 'Số tuần phải là 5');
  });
});

runTest('4.6: Lịch trực đã công bố vẽ ĐÚNG người của tuần 5 dưới nhãn Tuần 5', () => {
  const inWeek = (n) => ({
    id: `sv-fake-${n}`, studentId: `9000000${n}`, fullName: `Nguyen Test ${n}`
  });
  const sched = fakeMonthSchedule(MonthCalendarHelper, 12, 2026, (w) => ({
    T2_S: {
      shiftId: 'T2_S', capacity: 1, status: 'full',
      members: [inWeek(w.weekNumber)],
      shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' }
    }
  }));
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(sched)
    })
  });

  p.helper.stepTimetableWeek(0); // không bước, chỉ để chắc chắn state hợp lệ
  for (let i = 0; i < 6; i++) p.helper.stepTimetableWeek(1);
  const view = p.helper.getTimetableView();
  assert.strictEqual(view.week, 5, `Phải bước được tới tuần 5, thực tế ${view.week}`);

  const grid = p.dom.byId['student-timetable-grid'].innerHTML;
  assert.ok(grid.includes('Nguyen Test 5'),
    'Tuần 5 phải hiện người của tuần 5');
  assert.ok(!grid.includes('Nguyen Test 4'),
    'Tuần 5 KHÔNG được hiện người của tuần 4');
  assert.ok(p.dom.byId['student-week-label'].textContent.includes('Tuần 5'),
    p.dom.byId['student-week-label'].textContent);
  assert.ok(p.dom.byId['student-week-label'].textContent.includes('28/12'),
    `Nhãn tuần 5 phải in ngày của tuần 5: ${p.dom.byId['student-week-label'].textContent}`);
});

runTest('4.7: Lịch trực tuần 5 nói "Nghỉ lễ" ở Thứ Sáu 01/01 (bảng + agenda)', () => {
  const sched = fakeMonthSchedule(MonthCalendarHelper, 12, 2026, () => ({
    T2_S: {
      shiftId: 'T2_S', capacity: 1, status: 'full',
      members: [{ id: 'sv-fake-1', studentId: '90000001', fullName: 'Nguyen Test Mot' }],
      shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' }
    }
  }));
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(sched)
    })
  });
  for (let i = 0; i < 6; i++) p.helper.stepTimetableWeek(1);

  const grid = p.dom.byId['student-timetable-grid'].innerHTML;
  const agenda = p.dom.byId['student-agenda-mobile'].innerHTML;
  assert.ok(grid.includes('Nghỉ lễ'), 'Bảng lịch tuần 5 phải nói "Nghỉ lễ"');
  assert.ok(agenda.includes('Nghỉ lễ'), 'Agenda điện thoại cũng phải nói "Nghỉ lễ"');
  assert.ok(agenda.includes('01/01'), `Agenda phải đóng đúng ngày 01/01: ${agenda.slice(0, 200)}`);
});

// ===========================================================================
console.log('\n▶ [NHÓM 5] D4 — bản công bố lệch lịch coi như CHƯA công bố');
// ===========================================================================

runTest('5.1: Lịch 12/2026 công bố theo quy tắc CŨ (4 tuần) bị coi là lệch', () => {
  const p = bootPortal({ store: activeMonthStore(12, 2026) });
  const legacy = MonthCalendarHelper.getLegacyMonthWeeks(12, 2026);
  const stale = {
    month: 12, year: 2026, totalWeeks: 4, calendarWeeks: legacy,
    weeks: legacy.map(w => ({ weekNumber: w.weekNumber, calendarInfo: w, scheduleTable: {} }))
  };
  assert.strictEqual(p.helper.isMonthScheduleCalendarStale(stale), true);
});

runTest('5.2: Bản lệch bị đọc thành null và màn hình nói "đang tổng hợp lịch"', () => {
  const legacy = MonthCalendarHelper.getLegacyMonthWeeks(12, 2026);
  const member = { id: 'sv-fake-1', studentId: '90000001', fullName: 'Nguyen Test Mot' };
  const stale = {
    month: 12, year: 2026, totalWeeks: 4, calendarWeeks: legacy,
    weeks: legacy.map(w => ({
      weekNumber: w.weekNumber, calendarInfo: w,
      scheduleTable: { T2_S: { shiftId: 'T2_S', capacity: 1, status: 'full', members: [member], shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' } } }
    }))
  };
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(stale)
    })
  });

  assert.strictEqual(p.helper.readMonthScheduleStore(), null,
    'Bản công bố lệch lịch phải đọc ra null (coi như chưa công bố)');
  const grid = p.dom.byId['student-timetable-grid'].innerHTML;
  assert.ok(grid.includes('Đang Tổng Hợp Lịch'),
    `Phải hiện trạng thái chờ xếp lịch, thực tế: ${grid.slice(0, 200)}`);
  assert.ok(!grid.includes('Nguyen Test Mot'),
    'KHÔNG được vẽ một dòng dữ liệu nào của bản lệch');
});

runTest('5.3: Bản công bố 12/2026 theo quy tắc MỚI (5 tuần) vẫn đọc bình thường', () => {
  const sched = fakeMonthSchedule(MonthCalendarHelper, 12, 2026, () => ({
    T2_S: { shiftId: 'T2_S', capacity: 1, status: 'full', members: [], shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' } }
  }));
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(sched)
    })
  });
  assert.strictEqual(p.helper.isMonthScheduleCalendarStale(sched), false);
  assert.ok(p.helper.readMonthScheduleStore(), 'Bản đúng lịch phải đọc được');
  assert.strictEqual(p.helper.readMonthScheduleStore().weeks.length, 5);
});

runTest('5.4: Tháng thời kỳ CŨ thiếu tuần vẫn vẽ (không bị D4 chặn oan)', () => {
  const partial = {
    month: 11, year: 2026,
    weeks: [{ weekNumber: 1, scheduleTable: { T2_S: { status: 'full' } } }]
  };
  const p = bootPortal({
    store: Object.assign(activeMonthStore(11, 2026), {
      ts_scheduler_month_result: JSON.stringify(partial)
    })
  });
  assert.strictEqual(p.helper.isMonthScheduleCalendarStale(partial), false,
    'Thời kỳ cũ: lịch chưa xếp đủ tuần KHÔNG phải lịch sai ngày');
  assert.ok(p.helper.readMonthScheduleStore(), 'Vẫn phải đọc được bản lưu đó');
});

runTest('5.5: Bản lưu sai NGÀY BẮT ĐẦU bị chặn ở mọi thời kỳ', () => {
  const wrong = MonthCalendarHelper.getMonthWeeks(11, 2026).map((w, idx) => {
    if (idx !== 0) return w;
    const bad = JSON.parse(JSON.stringify(w));
    bad.startFullDate = '2026-11-09';
    bad.startDateStr = '09/11';
    return bad;
  });
  const p = bootPortal({ store: activeMonthStore(11, 2026) });
  assert.strictEqual(p.helper.isMonthScheduleCalendarStale({
    month: 11, year: 2026, calendarWeeks: wrong,
    weeks: wrong.map(w => ({ weekNumber: w.weekNumber, calendarInfo: w }))
  }), true, 'Ngày bắt đầu tuần lệch là sai ngày, phải chặn kể cả ở thời kỳ cũ');
});

// ===========================================================================
console.log('\n▶ [NHÓM 6] Tháng 10|11/2026 không đổi một chi tiết nào');
// ===========================================================================

runTest('6.1: 10/2026 vẫn 4 tuần 05/10 → 30/10, tab tuần 5 ẩn', () => {
  const p = bootPortal({ store: activeMonthStore(10, 2026) });
  assert.strictEqual(p.helper.getRegWeekCount(), 4);
  const cfg = plain(p.helper.getMonthWeeksConfig(10, 2026));
  assert.deepStrictEqual(cfg.map(w => w.startDateStr), ['05/10', '12/10', '19/10', '26/10']);
  assert.deepStrictEqual(cfg.map(w => w.endDateStr), ['09/10', '16/10', '23/10', '30/10']);
  cfg.forEach(w => {
    assert.ok(w.fullRange.endsWith('/2026'), `Tuần ${w.weekNumber}: ${w.fullRange}`);
    assert.strictEqual(w.hasHoliday, false, 'Tháng 10/2026 không có ngày lễ nào');
  });
  assert.strictEqual(p.tabOf(5).hidden, true);
});

runTest('6.2: 11/2026 vẫn 4 tuần 02/11 → 27/11 và không có ngày lễ', () => {
  const p = bootPortal({ store: activeMonthStore(11, 2026) });
  const cfg = plain(p.helper.getMonthWeeksConfig(11, 2026));
  assert.strictEqual(cfg.length, 4);
  assert.deepStrictEqual(cfg.map(w => w.startDateStr), ['02/11', '09/11', '16/11', '23/11']);
  assert.strictEqual(cfg[3].endDateStr, '27/11');
  cfg.forEach(w => assert.strictEqual(w.hasHoliday, false));
});

runTest('6.3: Ma trận tháng 4 tuần không có ô nào bị vô hiệu hoá', () => {
  const p = bootPortal({ store: activeMonthStore(10, 2026) });
  [1, 2, 3, 4].forEach(w => {
    p.helper.switchRegWeek(w);
    p.dom.checkboxes.forEach(cb => {
      assert.strictEqual(cb.disabled, false, `Tuần ${w}: ${cb.value} không được bị khoá`);
    });
  });
});

// ===========================================================================
console.log('\n▶ [NHÓM 7] Những lỗ còn lại của D4: sai THÁNG, sai NĂM, hộp Đổi Ca, đổi N giữa phiên');
// ===========================================================================

runTest('7.1: Bản công bố của THÁNG KHÁC bị coi như chưa công bố (không vẽ 11/2026 dưới tiêu đề 12/2026)', () => {
  const member = { id: 'sv-fake-1', studentId: '90000001', fullName: 'Nguyen Test Mot' };
  // Lịch 11/2026 HOÀN TOÀN ĐÚNG quy tắc của chính nó, nên chốt chặn "lệch
  // lịch" cho qua. Cửa sổ này mở ra thật lúc chuyển kỳ: D4 bỏ lịch tự động
  // của tháng vừa thành 5 tuần, nên tháng áp dụng đã là 12/2026 trong khi
  // monthSchedule còn là bản 11/2026.
  const nov = fakeMonthSchedule(MonthCalendarHelper, 11, 2026, () => ({
    T2_S: {
      shiftId: 'T2_S', capacity: 1, status: 'full', members: [member],
      shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' }
    }
  }));
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(nov),
      ts_scheduler_students: JSON.stringify(FAKE_ROSTER)
    })
  });

  assert.strictEqual(p.helper.isMonthScheduleCalendarStale(nov), false,
    'Lịch 11/2026 không lệch quy tắc của chính nó — chốt chặn lịch KHÔNG bắt được ca này');
  assert.strictEqual(p.helper.readMonthScheduleStore(), null,
    'Bản công bố của tháng khác tháng áp dụng phải đọc ra null');

  const grid = p.dom.byId['student-timetable-grid'].innerHTML;
  assert.ok(grid.includes('Đang Tổng Hợp Lịch'),
    `Phải hiện trạng thái chờ xếp lịch, thực tế: ${grid.slice(0, 200)}`);
  assert.ok(!grid.includes('Nguyen Test Mot'),
    'KHÔNG được vẽ một dòng nào của lịch tháng 11 dưới tiêu đề tháng 12');
  const label = p.dom.byId['student-week-label'].textContent + p.dom.byId['student-week-label'].innerHTML;
  assert.ok(!/0[26]\/11/.test(label),
    `Nhãn tuần không được in ngày tháng 11 cạnh tên tháng 12: ${label}`);
});

runTest('7.2: Bản công bố ĐÚNG tháng, và bản không có ACTIVE_MONTH, vẫn đọc bình thường', () => {
  const nov = fakeMonthSchedule(MonthCalendarHelper, 11, 2026, () => ({}));

  const same = bootPortal({
    store: Object.assign(activeMonthStore(11, 2026), {
      ts_scheduler_month_result: JSON.stringify(nov)
    })
  });
  const got = same.helper.readMonthScheduleStore();
  assert.ok(got, 'Lịch đúng tháng áp dụng phải đọc được');
  assert.strictEqual(parseInt(got.month, 10), 11);

  // Admin chưa ghi ACTIVE_MONTH: getActiveMonth lấy tháng TỪ chính bản lưu,
  // hai bên không thể lệch nên không được chặn.
  const noActive = bootPortal({ store: { ts_scheduler_month_result: JSON.stringify(nov) } });
  const got2 = noActive.helper.readMonthScheduleStore();
  assert.ok(got2, 'Chưa có ACTIVE_MONTH thì không có gì để so — phải đọc được');
  assert.strictEqual(parseInt(got2.month, 10), 11);

  // Bản lệch tháng chỉ bị BỎ QUA, không làm dừng cả hàm: kho ALL_MONTHS có
  // đúng lịch của tháng đang áp dụng thì phải vẽ lịch đó.
  const dec = fakeMonthSchedule(MonthCalendarHelper, 12, 2026, () => ({}));
  const withArchive = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(nov),
      ts_scheduler_all_months_v1: JSON.stringify({ '2026-12': dec })
    })
  });
  const got3 = withArchive.helper.readMonthScheduleStore();
  assert.ok(got3, 'Phải đi tiếp xuống kho ALL_MONTHS thay vì dừng ở bản lệch tháng');
  assert.strictEqual(parseInt(got3.month, 10), 12);
  assert.strictEqual(got3.weeks.length, 5);
});

runTest('7.3: Tuần lưu THIẾU ngày đầy đủ vẫn ra đúng NĂM ở cả hai đầu (01/2032 tuần 1 = 29/12/2031)', () => {
  // Bản lưu bị cắt bớt (hoặc bản từ xa chỉ còn 'DD/MM'): getStoredWeeks trả
  // nguyên xi, nên cấu hình phải tự suy năm. Suy theo số tháng chỉ đúng chiều
  // "tuần kết thúc sang năm sau"; tuần 1 của 01/2032 bắt đầu TỪ NĂM TRƯỚC và
  // trước đây lệch cả hai đầu (29/12/2032 - 02/01/2033).
  const stripFullDates = (w) => {
    const copy = JSON.parse(JSON.stringify(w));
    delete copy.startFullDate;
    delete copy.endFullDate;
    DAY_KEYS.forEach(k => { if (copy.days && copy.days[k]) delete copy.days[k].fullDate; });
    return copy;
  };
  const sched = fakeMonthSchedule(MonthCalendarHelper, 1, 2032, () => ({}));
  sched.calendarWeeks = sched.calendarWeeks.map(stripFullDates);
  sched.weeks = sched.weeks.map(w => {
    const copy = JSON.parse(JSON.stringify(w));
    copy.calendarInfo = stripFullDates(copy.calendarInfo);
    return copy;
  });

  const p = bootPortal({ store: activeMonthStore(1, 2032) });
  const cfg = plain(p.helper.getStoredWeeksConfig(sched, 1, 2032));

  assert.strictEqual(cfg[0].fullRange, '29/12/2031 - 02/01/2032',
    `Tuần 1 của 01/2032 vắt qua năm ở đầu BẮT ĐẦU. Thực tế: ${cfg[0].fullRange}`);
  assert.strictEqual(cfg[0].startFullDate, '2031-12-29');
  assert.strictEqual(cfg[0].endFullDate, '2032-01-02');
  assert.strictEqual(cfg[0].days.T2.fullDate, '2031-12-29',
    'Ngày của từng ô cũng phải mang đủ năm: resolveShiftDate ưu tiên fullDate');
  assert.strictEqual(cfg[4].fullRange, '26/01/2032 - 30/01/2032',
    'Các tuần không vắt năm phải giữ nguyên');

  const date = p.helper.resolveShiftDate(2032, 1, 1, 'T2_S', sched);
  // `date` do sandbox tạo nên không dùng chung prototype Date của realm này.
  assert.ok(date && typeof date.getTime === 'function' && !isNaN(date.getTime()),
    'Phải suy ra được ngày của ca');
  assert.strictEqual(date.getFullYear(), 2031,
    `Nhãn "✓ Đã qua / ⏳ Sắp tới" của lịch sử ca trực lệch một năm nếu năm sai. Thực tế: ${date.getFullYear()}`);
  assert.strictEqual(date.getMonth() + 1, 12);
  assert.strictEqual(date.getDate(), 29);

  // Chiều ngược lại (tuần 5 của 12/2026 kết thúc 01/01/2027) không được hỏng.
  const dec = plain(p.helper.getMonthWeeksConfig(12, 2026));
  assert.strictEqual(dec[4].fullRange, '28/12/2026 - 01/01/2027');
});

runTest('7.4: Hộp thoại Đổi Ca đọc lịch qua đúng một cửa với bảng lịch trực', () => {
  const members = [
    { id: 'sv-fake-1', studentId: '90000001', fullName: 'Nguyen Test Mot' },
    { id: 'sv-fake-2', studentId: '90000002', fullName: 'Tran Test Hai' }
  ];
  const shiftTable = () => ({
    T2_S: {
      shiftId: 'T2_S', capacity: 2, status: 'full', members,
      shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' }
    }
  });

  // (a) Bản 12/2026 công bố theo lịch CŨ 4 tuần: bảng lịch trực đã từ chối vẽ,
  // hộp Đổi Ca cũng không được mở một ca nào — cặp (weekNum, shiftId) của bản
  // lệch trỏ vào NGÀY KHÁC ngày thật (tuần 1 là 07/12 thay vì 30/11).
  const legacy = MonthCalendarHelper.getLegacyMonthWeeks(12, 2026);
  const stale = {
    month: 12, year: 2026, totalWeeks: 4, calendarWeeks: legacy,
    weeks: legacy.map(w => ({ weekNumber: w.weekNumber, calendarInfo: w, scheduleTable: shiftTable() }))
  };
  const bad = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(stale),
      ts_scheduler_students: JSON.stringify(FAKE_ROSTER)
    })
  });
  assert.strictEqual(bad.helper.readMonthScheduleStore(), null, 'Bản lệch vẫn phải bị chặn');
  const found = bad.helper.findStudentAndShiftsByMssv('90000001');
  assert.strictEqual(found.schedulePublished, false,
    'Không có lịch nào đọc được thì hộp Đổi Ca phải biết là CHƯA CÔNG BỐ');
  assert.strictEqual(found.myShifts.length, 0,
    `Không được nạp ca nào từ bản lệch. Thực tế: ${found.myShifts.length} ca`);

  bad.window.studentOpenSwapDirectly('90000001');
  const opts = bad.document.getElementById('select-my-shift').innerHTML;
  assert.ok(opts.includes('chưa được công bố'),
    `Danh sách ca phải nói rõ lịch chưa công bố. Thực tế: ${opts}`);
  assert.ok(!/Tuần \d/.test(opts), `Không được liệt kê một ca nào: ${opts}`);
  const status = bad.document.getElementById('swap-sender-status-msg').innerHTML;
  assert.ok(status.includes('chưa được công bố'),
    `Câu thông báo phải nói đúng lý do. Thực tế: ${status}`);

  // (b) Cùng bản build, lịch 12/2026 ĐÚNG 5 tuần: hộp Đổi Ca chạy như thường,
  // kể cả tuần 5.
  const good = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_month_result: JSON.stringify(
        fakeMonthSchedule(MonthCalendarHelper, 12, 2026, () => shiftTable())
      ),
      ts_scheduler_students: JSON.stringify(FAKE_ROSTER)
    })
  });
  const ok = good.helper.findStudentAndShiftsByMssv('90000001');
  assert.strictEqual(ok.schedulePublished, true);
  assert.deepStrictEqual(plain(ok.myShifts.map(s => s.weekNum)), [1, 2, 3, 4, 5],
    'Lịch đúng phải nạp đủ 5 tuần, tuần 5 có tên tuần 5');
  assert.strictEqual(ok.studentInfo.fullName, 'Nguyen Test Mot');
});

runTest('7.5: Đổi tháng 5 tuần -> 4 tuần giữa phiên: bộ đếm và bộ nhớ tuần phải theo ngay', () => {
  const p = bootPortal({
    store: Object.assign(activeMonthStore(12, 2026), {
      ts_scheduler_students: JSON.stringify(FAKE_ROSTER)
    })
  });
  p.helper.switchRegWeek(5);
  p.tick('T2_S');
  p.tick('T3_S');
  assert.ok(p.dom.byId['selected-shift-count'].innerHTML.includes('T5: 2'),
    'Tiền đề: hai ca của tuần 5 đã vào bộ đếm');

  // Đúng hàm mà listener 'storage' gọi khi Admin chuyển kỳ ở tab khác.
  p.store['ts_scheduler_active_month_v1'] = JSON.stringify({ month: 11, year: 2026 });
  p.helper.syncMonthLabelsUI();

  const counter = p.dom.byId['selected-shift-count'].innerHTML;
  assert.ok(!counter.includes('T5'),
    `Tháng 4 tuần không được còn cột T5 trong bộ đếm. Thực tế: ${counter}`);
  assert.ok(counter.includes('<b>0</b> ca đã chọn'),
    `Tổng phải đếm đúng những tuần CÒN trong tháng (nút Gửi chỉ lưu 1…N). Thực tế: ${counter}`);
  assert.deepStrictEqual(Object.keys(plain(p.helper.getMonthlyShifts())).sort(), ['1', '2', '3', '4'],
    'Khoá tuần 5 phải bị gỡ khỏi bộ nhớ, không chỉ bị ẩn trên màn hình');
  assert.strictEqual(p.dom.byId['badge-week-count-5'].textContent, '',
    'Huy hiệu của tab tuần 5 phải im lặng');
  assert.strictEqual(p.tabOf(5).hidden, true);

  // Và chiều ngược lại: 4 -> 5 tuần phải mở ra khoá tuần 5 rỗng, không ca nào.
  p.store['ts_scheduler_active_month_v1'] = JSON.stringify({ month: 12, year: 2026 });
  p.helper.syncMonthLabelsUI();
  assert.deepStrictEqual(plain(p.helper.getMonthlyShifts())['5'], [],
    'Quay lại tháng 5 tuần: tuần 5 phải rỗng, không hồi sinh ca cũ');
  assert.ok(p.dom.byId['selected-shift-count'].innerHTML.includes('T5: 0'));
});

// ===========================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${testsPassed}/${testsPassed + testsFailed} TESTS ĐẠT CHUẨN`
  + ` (${Math.round((testsPassed / Math.max(1, testsPassed + testsFailed)) * 100)}%)`);
console.log('================================================================\n');

if (testsFailed > 0) process.exit(1);
