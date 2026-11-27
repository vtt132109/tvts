/**
 * ============================================================================
 * AUTOMATED TEST SUITE: CHUYỂN KỲ 12/2026 — ĐỒNG BỘ CLOUD VÀ CA RẢNH THEO TRẠNG THÁI
 * ============================================================================
 * Vòng sửa thứ hai của bước chuyển kỳ D4, chạy với js/cloud_sync.js THẬT
 * (fetch giả trong bộ nhớ, KHÔNG có mạng):
 *
 *  P1. Chuyển kỳ lúc nạp trang không đánh dấu dirty: máy cũ hơn Cloud vẫn
 *      được kéo tự động; bản Cloud còn 4 tuần thì được chuyển kỳ khi kéo về
 *      rồi đẩy đúng MỘT lần.
 *  P2. Tháng đăng ký đã 5 tuần nhưng ca rảnh còn theo biểu mẫu 4 tuần cũ
 *      (registeredWeekCount < 5) được dời theo ngày ở mọi lần loadData; bản
 *      ghi mơ hồ (không có registeredWeekCount) để cán bộ chọn.
 *  P3. Đăng ký kiểu cũ gộp SAU khi đã chuyển kỳ cũng được dời.
 *  P4. Dấu availabilityCalendar không lọt vào nhánh công khai.
 *  P5. Ca gán tay rơi vào ngày lễ chỉ bị đếm "bỏ" một lần.
 *  P6. Khôi phục sao lưu cũ trên máy đã báo chuyển kỳ vẫn báo lại, không đẩy.
 *
 * Dữ liệu trong file này là GIẢ (tên và MSSV bịa).
 * Chạy trực tiếp: node tests/calendar_migration_publish.test.js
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
  key(i) { return Object.keys(this.store)[i] || null; }
  get length() { return Object.keys(this.store).length; }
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
  'need-item-legacy-availability', 'need-count-legacy-availability',
  'btn-rekey-legacy-availability', 'btn-keep-legacy-availability',
  'need-item-missing-week', 'need-count-missing-week'].forEach(id => mockEl(id));
els['need-item-legacy-availability'].setAttribute('hidden', '');

// Bus sự kiện THẬT trên window: cloud_sync phát 'ts:data-changed' rồi
// 'ts:cloud-synced', admin.js phải nghe được cả hai.
const windowListeners = {};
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
  addEventListener: (t, fn) => { (windowListeners[t] = windowListeners[t] || []).push(fn); },
  removeEventListener: () => {},
  dispatchEvent: (ev) => { (windowListeners[ev.type] || []).slice().forEach(fn => fn(ev)); return true; },
  matchMedia: () => ({ matches: false }),
  localStorage: LS, sessionStorage: SS,
  confirm: (...a) => global.confirm(...a), prompt: global.prompt, alert: global.alert,
  setInterval: () => 1, clearInterval: () => {}, scrollY: 0, print() {},
  requestAnimationFrame: (cb) => { cb(); return 1; },
  location: { href: '', hostname: 'localhost' }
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

// Firebase GIẢ trong bộ nhớ: chỉ nhánh riêng tư; ghi lại mọi request.
const cloud = { doc: null, log: [] };
global.fetch = async (url, opts) => {
  const method = (opts && opts.method) || 'GET';
  cloud.log.push({ method, url: String(url) });
  const respond = (body) => ({
    ok: true, status: 200, statusText: 'OK',
    json: async () => JSON.parse(JSON.stringify(body)),
    text: async () => JSON.stringify(body)
  });
  if (String(url).indexOf('https://gia-lap.firebaseio.test/') !== 0) throw new Error('Test không được gọi máy chủ khác: ' + url);
  if (String(url).indexOf('/tvts_production_data.json') === -1) return respond(null);
  if (method === 'GET') return respond(cloud.doc);
  if (method === 'PATCH') {
    cloud.doc = Object.assign({}, cloud.doc || {}, JSON.parse(opts.body));
    return respond(JSON.parse(opts.body));
  }
  return respond(null);
};

const rawWarn = console.warn;
console.warn = (...args) => {
  if (typeof args[0] === 'string' && args[0].startsWith('[confirmDangerAction]')) return;
  rawWarn(...args);
};

// 2. Dữ liệu GIẢ ----------------------------------------------------------
const KEYS = {
  STUDENTS: 'ts_scheduler_students',
  MONTH: 'ts_scheduler_month_result',
  ALL: 'ts_scheduler_all_months_v1',
  MANUAL: 'ts_scheduler_manual_slots',
  ACTIVE: 'ts_scheduler_active_month_v1',
  AVAIL: 'ts_scheduler_availability_month_v1',
  AUDIT: 'ts_scheduler_audit_log_v1',
  BACKUPS: 'ts_scheduler_web_backups_v1',
  CLOUD: 'ts_scheduler_cloud_config',
  NOTICE: 'ts_scheduler_calendar_migration_notice_v1'
};

function student(n, extra) {
  return Object.assign({
    id: `g_${n}`, studentId: `99100${n}`, fullName: `CTV Gia Lap ${n}`, role: n % 2 ? 'old' : 'new',
    availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [] }
  }, extra || {});
}

function seed(opts) {
  const o = opts || {};
  LS.clear();
  SS.clear();
  LS.setItem(KEYS.STUDENTS, JSON.stringify(o.students || [student(1), student(2), student(3)]));
  LS.setItem(KEYS.ACTIVE, JSON.stringify({ month: 12, year: 2026 }));
  LS.setItem(KEYS.AVAIL, o.availabilityMonth || '2026-12');
  LS.setItem('ts_scheduler_admin_users', JSON.stringify([
    { id: 'u1', username: 'admin', fullName: 'TB Gia Lap', role: 'admin' }
  ]));
  SS.setItem('ts_admin_authenticated', 'true');
  SS.setItem('ts_admin_user_data', JSON.stringify({ id: 'u1', username: 'admin', fullName: 'TB Gia Lap', role: 'admin' }));
  // Cloud TẮT trừ khi test tự bật (cấu hình mặc định của cloud_sync trỏ vào
  // database thật; fetch ở đây là giả nên không request nào ra mạng).
  LS.setItem(KEYS.CLOUD, JSON.stringify({ enabled: false, databaseUrl: 'https://gia-lap.firebaseio.test', autoSync: false }));
  cloud.doc = null;
  cloud.log = [];
}

seed();

require(path.join(ROOT, 'js', 'month_calendar.js'));
require(path.join(ROOT, 'js', 'scheduler.js'));
require(path.join(ROOT, 'js', 'common.js'));
require(path.join(ROOT, 'js', 'audit.js'));
require(path.join(ROOT, 'js', 'store.js'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'payroll_events.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'web_backup.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'cloud_sync.js'), 'utf8'));
const SYNC = global.window.CloudSyncManager;
eval(fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8'));

const H = global.window.adminTestHelper;
const CAL = global.window.MonthCalendarHelper;
assert.ok(H && CAL && SYNC, 'Phải nạp được admin.js, month_calendar.js và cloud_sync.js');
const SHIFTS = global.window.SchedulerEngine.SHIFTS;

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
    weeks.push({ weekNumber: w, month, year, calendarInfo: calendar[w - 1] || null, scheduleTable });
  }
  return { month, year, totalWeeks: weekCount, calendarWeeks: calendar, weeks };
}
const legacyDec = () => fakeSchedule(12, 2026, 4, CAL.getLegacyMonthWeeks(12, 2026));
const currentDec = () => fakeSchedule(12, 2026, 5, CAL.getMonthWeeks(12, 2026));

function students() { return JSON.parse(LS.getItem(KEYS.STUDENTS) || '[]'); }
function byId(list, id) { return list.find(s => s.id === id); }
function cfg() { return JSON.parse(LS.getItem(KEYS.CLOUD) || '{}'); }
function setCloudConfig(extra) {
  LS.setItem(KEYS.CLOUD, JSON.stringify(Object.assign({
    enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test', syncPath: 'tvts_production_data',
    autoSync: true, deviceId: 'dev_this_machine', localUpdatedAt: 0
  }, extra || {})));
}
/** Bản Cloud dựng từ chính localStorage hiện tại (như một lần đẩy trước đó). */
function snapshotCloud(updatedAt, deviceId) {
  const payload = SYNC.buildPayload();
  payload.updatedAt = updatedAt;
  payload.deviceId = deviceId;
  return JSON.parse(JSON.stringify(payload));
}
const tick = (ms) => new Promise(r => setTimeout(r, ms || 5));
async function settle() {
  for (let i = 0; i < 10; i++) await tick(2);
}
const patches = () => cloud.log.filter(r => r.method === 'PATCH').length;
function auditTexts() {
  const raw = JSON.parse(LS.getItem(KEYS.AUDIT) || '[]');
  const rows = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.entries) ? raw.entries : []);
  return rows.map(r => JSON.stringify(r)).filter(t => t.indexOf('MONTH_CALENDAR_MIGRATE') !== -1);
}

// 3. Test runner ------------------------------------------------------------
const tests = [];
function runTest(name, fn) { tests.push({ name, fn }); }

console.log('================================================================');
console.log('🗓️  BẮT ĐẦU KIỂM THỬ - CHUYỂN KỲ 12/2026: ĐỒNG BỘ CLOUD & CA RẢNH');
console.log('================================================================');

// ============================================================================
// P1. Không đánh dấu dirty lúc nạp trang; đẩy sau khi kéo về bản 4 tuần
// ============================================================================

runTest('P1.1: Máy cũ hơn Cloud: chuyển kỳ lúc nạp trang KHÔNG chặn lượt kéo tự động', async () => {
  // Cloud: bản 5 tuần mới hơn từ máy khác, 4 CTV.
  seed({ students: [student(1), student(2), student(3), student(4)] });
  LS.setItem(KEYS.MONTH, JSON.stringify(currentDec()));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': currentDec() }));
  setCloudConfig();
  const newer = snapshotCloud(2000, 'dev_other_machine');

  // Máy này: bản 4 tuần cũ, 3 CTV, đồng bộ lần cuối ở mốc 1000.
  seed();
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacyDec() }));
  setCloudConfig({ lastCloudUpdatedAt: 1000 });
  cloud.doc = newer;

  H.loadData();
  await settle();
  assert.strictEqual(H.getState().monthSchedule.weeks.length, 5, 'Tiền đề: đã chuyển kỳ trên máy');
  assert.strictEqual(Number(cfg().localUpdatedAt) || 0, 0, 'Chuyển kỳ lúc nạp trang không được đánh dấu dirty');
  assert.strictEqual(cloud.log.length, 0, 'Chưa kéo thì không được gọi Cloud');

  const res = await SYNC.pullFromCloud(undefined, { auto: true });
  await settle();
  assert.ok(res.success && !res.skipped, 'Lượt kéo tự động phải được áp: ' + JSON.stringify(res));
  assert.strictEqual(students().length, 4, 'Máy phải nhận đủ 4 CTV của bản Cloud mới hơn');
  assert.strictEqual(patches(), 0, 'Cloud đã 5 tuần: không có gì để đẩy');
});

runTest('P1.2: Máy đồng bộ với Cloud 4 tuần: kéo về, chuyển kỳ, đẩy đúng MỘT lần, không cảnh báo dirty', async () => {
  seed({ students: [
    student(1, { registeredWeekCount: 4, monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: ['T5_C'] }, availableShifts: ['T2_S', 'T5_C'] }),
    student(2), student(3)
  ] });
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacyDec() }));
  setCloudConfig({ lastCloudUpdatedAt: 1000 });
  cloud.doc = snapshotCloud(1000, 'dev_this_machine');

  H.loadData(); // chuyển kỳ trên máy, chưa đẩy
  await settle();
  assert.strictEqual(patches(), 0, 'Nạp trang không được đẩy');

  const res = await SYNC.pullFromCloud(undefined, { auto: true });
  assert.ok(res.success && !res.skipped, 'Lượt kéo tự động không được bị bỏ qua: ' + JSON.stringify(res));
  await settle();
  assert.strictEqual(patches(), 1, 'Phải đẩy kết quả chuyển kỳ đúng một lần');
  assert.strictEqual(cloud.doc.monthSchedule.weeks.length, 5, 'Cloud phải nhận lịch 5 tuần');
  const s1 = byId(cloud.doc.students, 'g_1');
  assert.deepStrictEqual(s1.monthlyAvailableShifts, { 1: [], 2: ['T2_S'], 3: [], 4: [], 5: ['T5_C'] },
    'Cloud phải nhận ca rảnh đã dời theo ngày');
  assert.strictEqual(Number(cfg().localUpdatedAt) || 0, 0, 'Đẩy xong thì không còn dirty');

  // Kéo lại: Cloud đã 5 tuần -> không đẩy nữa, không vòng lặp.
  const again = await SYNC.pullFromCloud(undefined, { auto: true });
  await settle();
  assert.ok(again.success && !again.skipped);
  assert.strictEqual(patches(), 1, 'Không được đẩy lần hai');
});

runTest('P1.3: Máy có thay đổi khác chưa đẩy -> kéo bị giữ lại, chuyển kỳ không tự đẩy', async () => {
  seed();
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  setCloudConfig({ lastCloudUpdatedAt: 1000 });
  cloud.doc = snapshotCloud(1000, 'dev_this_machine');
  setCloudConfig({ lastCloudUpdatedAt: 1000, localUpdatedAt: 5000 });
  H.loadData();
  const res = await SYNC.pullFromCloud(undefined, { auto: true });
  await settle();
  assert.ok(res.skipped, 'Dirty thật thì vẫn giữ bản trên máy');
  assert.strictEqual(patches(), 0);
});

// ============================================================================
// P2. Ca rảnh theo biểu mẫu cũ trong tháng đã 5 tuần
// ============================================================================

function oldForm(n, weekly, extra) {
  return student(n, Object.assign({
    monthlyAvailableShifts: weekly,
    availableShifts: CAL.mergeMonthlyShifts(weekly)
  }, extra || {}));
}

runTest('P2.1: Tháng 12 đã 5 tuần, CTV registeredWeekCount=4 chưa dời -> loadData dời theo ngày', () => {
  seed({ students: [
    oldForm(1, { 1: ['T2_S'], 2: [], 3: [], 4: ['T5_C'], 5: [] }, { registeredWeekCount: 4 }),
    oldForm(2, { 1: ['T3_S'], 2: [], 3: [], 4: [], 5: [] }, { registeredWeekCount: 5 })
  ] });
  LS.setItem(KEYS.MONTH, JSON.stringify(currentDec()));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': currentDec() }));
  H.loadData();
  const s1 = byId(students(), 'g_1');
  assert.deepStrictEqual(s1.monthlyAvailableShifts, { 1: [], 2: ['T2_S'], 3: [], 4: [], 5: ['T5_C'] },
    'T2 07/12 -> tuần 2, T5 31/12 -> tuần 5');
  assert.strictEqual(s1.registeredWeekCount, 5, 'Đã dời thì không được dời lần hai');
  assert.deepStrictEqual(byId(students(), 'g_2').monthlyAvailableShifts[1], ['T3_S'],
    'Biểu mẫu 5 tuần mới giữ nguyên');
  assert.ok(auditTexts().some(t => /1 CTV gửi theo biểu mẫu 4 tuần cũ/.test(t)), auditTexts().join(' '));

  const before = JSON.stringify(students());
  H.loadData();
  assert.strictEqual(JSON.stringify(students()), before, 'loadData lần hai không đổi gì');
});

runTest('P2.2: Bản ghi mơ hồ (không có registeredWeekCount) KHÔNG bị đoán, hiện mục chọn cho cán bộ', () => {
  seed({ students: [oldForm(1, { 1: ['T2_S'], 2: [], 3: [], 4: ['T5_C'], 5: [] })] });
  LS.setItem(KEYS.MONTH, JSON.stringify(currentDec()));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': currentDec() }));
  H.loadData();
  assert.deepStrictEqual(byId(students(), 'g_1').monthlyAvailableShifts[1], ['T2_S'], 'Không được tự dời');
  H.renderNeedsAction();
  assert.ok(!els['need-item-legacy-availability'].hasAttribute('hidden'), 'Mục chọn phải hiện');
  assert.ok(/CTV Gia Lap 1/.test(els['need-count-legacy-availability'].textContent),
    els['need-count-legacy-availability'].textContent);

  els['btn-rekey-legacy-availability'].click();
  const s1 = byId(students(), 'g_1');
  assert.deepStrictEqual(s1.monthlyAvailableShifts, { 1: [], 2: ['T2_S'], 3: [], 4: [], 5: ['T5_C'] });
  assert.strictEqual(s1.availabilityCalendar, '2026-11-30');
  H.renderNeedsAction();
  assert.ok(els['need-item-legacy-availability'].hasAttribute('hidden'), 'Đã chọn thì mục ẩn đi');
});

runTest('P2.3: "Đã đúng lịch mới" chỉ đóng dấu, giữ nguyên ca rảnh', () => {
  seed({ students: [oldForm(1, { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: ['T5_C'] })] });
  LS.setItem(KEYS.MONTH, JSON.stringify(currentDec()));
  H.loadData();
  H.renderNeedsAction();
  els['btn-keep-legacy-availability'].click();
  const s1 = byId(students(), 'g_1');
  assert.deepStrictEqual(s1.monthlyAvailableShifts, { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: ['T5_C'] });
  assert.strictEqual(s1.availabilityCalendar, '2026-11-30');
  H.renderNeedsAction();
  assert.ok(els['need-item-legacy-availability'].hasAttribute('hidden'));
});

runTest('P2.4: Tháng đăng ký sau mốc (01/2027) không hiện mục chọn', () => {
  seed({ availabilityMonth: '2027-01', students: [oldForm(1, { 1: ['T2_S'], 2: [], 3: [], 4: [] })] });
  LS.setItem(KEYS.ACTIVE, JSON.stringify({ month: 1, year: 2027 }));
  H.loadData();
  H.renderNeedsAction();
  assert.ok(els['need-item-legacy-availability'].hasAttribute('hidden'));
});

// ============================================================================
// P3. Đăng ký kiểu cũ gộp sau khi đã chuyển kỳ
// ============================================================================

runTest('P3.1: Chuyển kỳ rồi gộp đăng ký kiểu cũ {1:[T4_S],4:[T5_S]} -> {2:[T4_S],5:[T5_S]}', () => {
  seed({ students: [student(1)] });
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacyDec() }));
  H.loadData();
  assert.strictEqual(byId(students(), 'g_1').availabilityCalendar, '2026-11-30', 'Tiền đề: đã đóng dấu');

  // Biểu mẫu 4 tuần cũ (không khai weekCount): 09/12 và 31/12.
  const applied = SYNC.applyRequestsPayload({
    registrations: {
      991001: {
        mssv: '991001', month: { month: 12, year: 2026 },
        shifts: { 1: ['T4_S'], 4: ['T5_S'] }, submittedAt: new Date().toISOString()
      }
    }
  }, { monthKey: '2026-12' });
  assert.strictEqual(applied.mergedRegistrations, 1, 'Tiền đề: đã gộp');
  H.loadData(); // pullStudentRequests gọi loadData ngay sau khi gộp
  const s1 = byId(students(), 'g_1');
  assert.deepStrictEqual(s1.monthlyAvailableShifts, { 1: [], 2: ['T4_S'], 3: [], 4: [], 5: ['T5_S'] },
    'Ca 09/12 phải ở tuần 2, 31/12 ở tuần 5');
  assert.strictEqual(s1.registeredWeekCount, 5);
});

// ============================================================================
// P4. Nhánh công khai
// ============================================================================

runTest('P4.1: buildPublicPayload không chứa availabilityCalendar', () => {
  seed({ students: [student(1, { availabilityCalendar: '2026-11-30' })] });
  const sched = currentDec();
  const embedded = student(1, { availabilityCalendar: '2026-11-30' });
  sched.weeks[0].unassignedMembers = [embedded];
  sched.monthSnapshot = { students: [embedded] };
  LS.setItem(KEYS.MONTH, JSON.stringify(sched));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': sched }));
  LS.setItem('ts_scheduler_result', JSON.stringify({ unassignedMembers: [embedded] }));
  const json = JSON.stringify(SYNC.buildPublicPayload());
  assert.ok(json.indexOf('availabilityCalendar') === -1, 'Dấu nội bộ không được lên tvts_public');
  assert.ok(json.indexOf('CTV Gia Lap 1') !== -1, 'Tiền đề: payload có nhúng CTV');
});

// ============================================================================
// P5. Ca gán tay rơi vào ngày lễ chỉ bị bỏ một lần
// ============================================================================

runTest('P5.1: Ô gán tay 01/01 ở cả sổ tay lẫn cờ manuallyEdited -> dropped.length === 1', () => {
  const legacy = legacyDec();
  Object.assign(legacy.weeks[3].scheduleTable.T6_S, {
    oldMember: { id: 'g_1', studentId: '991001', fullName: 'CTV Gia Lap 1' },
    manuallyEdited: true, status: 'partial'
  });
  const plan = CAL.planMonthMigration({
    month: 12, year: 2026, schedule: legacy,
    manualSlots: { 4: { T6_S: { oldId: 'g_1', newId: null, thirdId: null } } }
  });
  assert.strictEqual(plan.dropped.length, 1, JSON.stringify(plan.dropped));
  assert.ok(/ 1 ca gán tay không còn ngày hợp lệ/.test(plan.message), plan.message);
});

// ============================================================================
// P6. Khôi phục sao lưu cũ trên máy đã báo chuyển kỳ
// ============================================================================

runTest('P6.1: Khôi phục bản 4 tuần sau khi đã báo chuyển kỳ -> báo lại, không đẩy Cloud', async () => {
  seed();
  LS.setItem(KEYS.MONTH, JSON.stringify(legacyDec()));
  LS.setItem(KEYS.ALL, JSON.stringify({ '2026-12': legacyDec() }));
  setCloudConfig({ lastCloudUpdatedAt: 1000 });
  H.loadData();
  assert.ok(JSON.parse(LS.getItem(KEYS.NOTICE) || '{}')['2026-12'], 'Tiền đề: đã báo chuyển kỳ');
  const rowsBefore = auditTexts().filter(t => /Lịch tự động cần xếp lại/.test(t)).length;

  const old = legacyDec();
  old.weeks[1].scheduleTable.T3_C.oldMember = { id: 'g_1', studentId: '991001', fullName: 'CTV Gia Lap 1' };
  old.weeks[1].scheduleTable.T3_C.status = 'partial';
  LS.setItem(KEYS.BACKUPS, JSON.stringify([{
    id: 'bk_old', name: 'Sao lưu trước mốc', createdAt: Date.now(),
    payload: { monthSchedule: old, students: [student(1), student(2), student(3)] }
  }]));
  cloud.log = [];
  await global.window.WebBackupManager.restoreFromWebBackup('bk_old');
  await settle();
  assert.strictEqual(H.getState().monthSchedule.weeks.length, 5, 'Tiền đề: đã dựng lại 5 tuần');
  const rowsAfter = auditTexts().filter(t => /Lịch tự động cần xếp lại/.test(t)).length;
  assert.strictEqual(rowsAfter, rowsBefore + 1, 'Phải báo lại việc bỏ lịch tự động của bản khôi phục');
  assert.strictEqual(cloud.log.length, 0, 'Khôi phục không được tự đẩy lên Cloud');
  assert.strictEqual(Number(cfg().localUpdatedAt) || 0, 0, 'Khôi phục không đánh dấu dirty');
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
