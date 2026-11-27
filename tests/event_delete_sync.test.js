/**
 * ============================================================================
 * AUTOMATED TEST SUITE: XOÁ SỰ KIỆN PHẢI BIẾN MẤT KHỎI TRANG SINH VIÊN
 * ============================================================================
 * Bối cảnh: cán bộ bấm "Xóa sự kiện" trong admin.html nhưng mục "Sự Kiện Mở
 * Đăng Ký" của trang sinh viên vẫn hiện sự kiện đó, nút "Đăng ký" còn bấm được.
 * Ba nguyên nhân, mỗi nhóm test khoá một nguyên nhân:
 *
 * 1. Thêm / sửa / xoá sự kiện chỉ ghi localStorage, không đẩy Cloud → bảng
 *    công khai `tvts_public/eventBoard` không bao giờ được dựng lại.
 * 2. Cờ "máy có thay đổi chưa đẩy" (localUpdatedAt) không được đặt → tải lại
 *    trang trước khi đẩy xong thì lượt kéo tự động mang bản Cloud cũ về và sự
 *    kiện vừa xoá "sống lại".
 * 3. Sự kiện đăng ký cuối cùng bị xoá → Firebase xoá khoá `eventBoard` → GET
 *    không có khoá → máy sinh viên không bao giờ xoá bảng cũ trong máy.
 *    Kéo LỖI (HTTP, Rules từ chối, mất mạng, Cloud rỗng) thì KHÔNG được xoá.
 *
 * Dữ liệu giả: "CTV Gia Lap Mot", MSSV 9920001. Không có request mạng thật.
 * Chạy trực tiếp: node tests/event_delete_sync.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const EVENTS_KEY = 'ts_scheduler_events_v1';
const BOARD_KEY = 'ts_event_board_v1';

let passed = 0;
let total = 0;

async function runTest(name, fn) {
  total++;
  try {
    await fn();
    passed++;
    console.log(`  ✓ [PASS] ${name}`);
  } catch (err) {
    console.error(`  ✗ [FAIL] ${name}: ${err && err.message}`);
    if (err && err.stack) console.error(err.stack);
  }
}

function ok(cond, msg) {
  if (!cond) throw new Error(msg);
}

// ============================================================================
// PHẦN A: admin.js — thao tác sự kiện của cán bộ (CloudSyncManager giả)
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
    id, tagName: tag.toUpperCase(), style: {},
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
    querySelector() { return null; }, querySelectorAll() { return []; }, closest() { return null; },
    setAttribute() {}, removeAttribute() {}, getAttribute() { return null; }, hasAttribute() { return false; },
    focus() {}, scrollIntoView() {},
    click() { (this.listeners.click || []).forEach(fn => fn({ type: 'click', target: this })); }
  };
  if (id) els[id] = e;
  return e;
}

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
  confirm: () => true, prompt: global.prompt, alert: global.alert,
  setInterval: () => 1, clearInterval: () => {}, scrollY: 0, print() {},
  location: { href: '' }
};

global.document = {
  readyState: 'complete',
  documentElement: mockEl('html', 'html'),
  body: mockEl('body', 'body'),
  getElementById: (id) => els[id] || mockEl(id),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (t) => mockEl('', t),
  addEventListener: () => {}
};

function seedAdmin() {
  LS.clear();
  SS.clear();
  LS.setItem('ts_scheduler_students', JSON.stringify([{
    id: 's_1', studentId: '9920001', fullName: 'CTV Gia Lap Mot', role: 'old',
    availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [] }
  }]));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 11, year: 2026 }));
  LS.setItem('ts_scheduler_admin_users', JSON.stringify([
    { id: 'u1', username: 'admin', fullName: 'Can Bo Gia Lap', role: 'admin' }
  ]));
  SS.setItem('ts_admin_authenticated', 'true');
  SS.setItem('ts_admin_user_data', JSON.stringify({ id: 'u1', username: 'admin', fullName: 'Can Bo Gia Lap', role: 'admin' }));
}

// Mock DOM không dựng được hộp xác nhận nguy hiểm nên admin.js lùi về confirm()
// và in cảnh báo kèm stack — đúng thiết kế, chỉ ẩn đi cho log gọn.
const rawWarn = console.warn;
console.warn = (...args) => {
  if (typeof args[0] === 'string' && args[0].startsWith('[confirmDangerAction]')) return;
  rawWarn(...args);
};

seedAdmin();
require(path.join(ROOT, 'js', 'month_calendar.js'));
require(path.join(ROOT, 'js', 'scheduler.js'));
require(path.join(ROOT, 'js', 'common.js'));
require(path.join(ROOT, 'js', 'audit.js'));
require(path.join(ROOT, 'js', 'store.js'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'event_board.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'payroll_events.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'web_backup.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8'));

/** CloudSyncManager giả: ghi lại thứ tự gọi, không có mạng. */
function installStubCloud(cfg) {
  const calls = [];
  global.window.CloudSyncManager = {
    getConfig: () => Object.assign({}, cfg),
    markLocalDirty: () => { calls.push('markLocalDirty'); return true; },
    pushToCloud: () => { calls.push('pushToCloud'); return Promise.resolve({ success: true }); },
    triggerAutoPush: () => { calls.push('triggerAutoPush'); }
  };
  return calls;
}

function readEvents() {
  return JSON.parse(LS.getItem(EVENTS_KEY) || '[]');
}

const LIVE_EVENT = {
  id: 'evt_gia_lap_1',
  title: 'Su kien gia lap',
  date: '2026-12-05',
  timeOfDay: 'morning',
  workUnits: 1,
  location: 'Phong gia lap',
  assignedStudentIds: [],
  registration: { enabled: true, open: true, mode: 'any', capacity: 5 }
};

async function runAdminTests() {
  let createdId = '';
  console.log('\n--- NHÓM 1: Cán bộ thêm / sửa / xoá sự kiện phải đẩy lên Cloud ---');

  await runTest('1.1: Lưu sự kiện mới → đánh dấu dirty TRƯỚC rồi mới đẩy Cloud', async () => {
    seedAdmin();
    const calls = installStubCloud({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test' });
    // Thêm mới = không có id (có id là nhánh "sửa tại chỗ").
    const fresh = Object.assign({}, LIVE_EVENT);
    delete fresh.id;
    const saved = window.adminSaveEvent(fresh);
    ok(saved && saved.id, 'phải lưu được sự kiện');
    createdId = saved.id;
    ok(readEvents().some(e => e.id === createdId), 'sự kiện phải nằm trong localStorage');
    ok(JSON.stringify(calls) === JSON.stringify(['markLocalDirty', 'pushToCloud']),
      'thứ tự gọi sai: ' + JSON.stringify(calls));
  });

  await runTest('1.2: Sửa sự kiện (đóng đăng ký) → cũng đẩy Cloud', async () => {
    const calls = installStubCloud({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test' });
    const patch = Object.assign({}, LIVE_EVENT, {
      id: createdId,
      registration: { enabled: true, open: false, mode: 'any', capacity: 5 }
    });
    const saved = window.adminSaveEvent(patch);
    ok(saved && saved.registration && saved.registration.open === false, 'phải cập nhật được');
    ok(calls.includes('markLocalDirty') && calls.includes('pushToCloud'),
      'sửa sự kiện phải đẩy Cloud: ' + JSON.stringify(calls));
  });

  await runTest('1.3: Xoá sự kiện → biến khỏi localStorage, dirty rồi đẩy Cloud', async () => {
    const calls = installStubCloud({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test' });
    const res = await window.adminDeleteEvent(createdId);
    ok(res === true, 'deleteEvent phải trả true');
    ok(!readEvents().some(e => e.id === createdId), 'sự kiện phải bị xoá khỏi máy');
    ok(JSON.stringify(calls) === JSON.stringify(['markLocalDirty', 'pushToCloud']),
      'thứ tự gọi sai: ' + JSON.stringify(calls));
  });

  await runTest('1.4: Cloud TẮT → không đẩy, nhưng vẫn đánh dấu dirty', async () => {
    seedAdmin();
    LS.setItem(EVENTS_KEY, JSON.stringify([Object.assign({ createdAt: 1 }, LIVE_EVENT)]));
    const calls = installStubCloud({ enabled: false, databaseUrl: 'https://gia-lap.firebaseio.test' });
    const res = await window.adminDeleteEvent(LIVE_EVENT.id);
    ok(res === true, 'vẫn xoá được trên máy');
    ok(!calls.includes('pushToCloud'), 'Cloud tắt thì KHÔNG được đẩy');
    ok(calls.includes('markLocalDirty'), 'vẫn phải đánh dấu dirty để lượt kéo sau không hồi sinh');
  });

  await runTest('1.5: Xoá id không tồn tại → không đánh dấu, không đẩy', async () => {
    const calls = installStubCloud({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test' });
    const res = await window.adminDeleteEvent('evt_khong_ton_tai');
    ok(res === false, 'phải trả false');
    ok(calls.length === 0, 'không được gọi Cloud: ' + JSON.stringify(calls));
  });

  await runTest('1.6: Huỷ hộp xác nhận → không xoá, không đẩy', async () => {
    seedAdmin();
    LS.setItem(EVENTS_KEY, JSON.stringify([Object.assign({ createdAt: 1 }, LIVE_EVENT)]));
    const calls = installStubCloud({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test' });
    const prevConfirm = window.confirm;
    window.confirm = () => false;
    try {
      await window.adminDeleteEvent(LIVE_EVENT.id);
    } finally {
      window.confirm = prevConfirm;
    }
    ok(readEvents().some(e => e.id === LIVE_EVENT.id), 'huỷ thì sự kiện phải còn');
    ok(calls.length === 0, 'huỷ thì không gọi Cloud: ' + JSON.stringify(calls));
  });

  await runTest('1.7: Đẩy không gắn vào listener chung ts:data-changed (tránh vòng kéo→đẩy)', async () => {
    const src = fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8');
    const re = /addEventListener\(\s*['"]ts:data-changed['"][\s\S]{0,1500}?\n\s{2,4}\}\);/g;
    const blocks = src.match(re) || [];
    blocks.forEach(block => {
      ok(!/publishEventChange|pushCloudWithWarning/.test(block),
        'listener ts:data-changed không được tự đẩy Cloud');
    });
  });

  // Hệ quả của cờ dirty: lượt kéo tự động sau đăng nhập Google trả
  // {success:true, skipped:true}. Trước đây nhánh này IM LẶNG — cán bộ không
  // biết máy chưa có dữ liệu Cloud, còn trang sinh viên vẫn hiện sự kiện cũ.
  console.log('\n--- NHÓM 1b: Đăng nhập Google bỏ qua lượt kéo vì máy còn thay đổi chưa đẩy ---');

  /** Đăng nhập Google với CloudSyncManager giả; trả các toast đã hiện. */
  async function loginWithPullResult(pullResult) {
    seedAdmin();
    const toasts = [];
    const rawCreate = document.createElement;
    document.createElement = (t) => {
      const e = mockEl('', t);
      toasts.push(e);
      return e;
    };
    const calls = [];
    global.window.CloudSyncManager = {
      getConfig: () => ({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test', apiKey: 'khoa-gia-lap' }),
      signInWithGoogle: async () => ({ success: true, user: { uid: 'uid_gia_lap', email: 'canbo.gialap@example.test' } }),
      getCurrentAuthUser: () => ({ uid: 'uid_gia_lap', email: 'canbo.gialap@example.test' }),
      checkStaffAccess: async () => ({ success: true, allowed: true, via: 'uid' }),
      pullFromCloud: async (cfg, opts) => { calls.push(['pullFromCloud', opts]); return pullResult; }
    };
    try {
      const btn = document.getElementById('btn-admin-google-login');
      ok(btn.listeners.click && btn.listeners.click.length > 0, 'nút đăng nhập Google phải được gắn sự kiện');
      await btn.listeners.click[0]({ type: 'click', target: btn });
      for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
    } finally {
      document.createElement = rawCreate;
    }
    const shown = toasts
      .filter(e => /\btoast\b/.test(e.className || ''))
      .map(e => ({ type: e.className.replace(/^toast\s*/, ''), text: e.innerHTML }));
    return { calls, shown };
  }

  await runTest('1.8: Kéo tự động bị bỏ qua (máy còn thay đổi chưa đẩy) → cảnh báo, không im lặng', async () => {
    const { calls, shown } = await loginWithPullResult({
      success: true, skipped: true, conflict: true,
      message: 'Giữ thay đổi cục bộ chưa đẩy — không tự ghi đè bằng bản Cloud.'
    });
    ok(calls.length === 1 && calls[0][1] && calls[0][1].auto === true, 'phải kéo ở chế độ auto');
    const warn = shown.find(t => t.type === 'warning' && /CHƯA đẩy lên Cloud/.test(t.text));
    ok(warn, 'phải có toast cảnh báo: ' + JSON.stringify(shown));
    ok(/Trung tâm Đồng bộ/.test(warn.text), 'cảnh báo phải chỉ chỗ xử lý');
    const status = document.getElementById('admin-google-auth-status');
    ok(!/Đã kéo dữ liệu Cloud\./.test(status.textContent || ''), 'không được báo đã kéo Cloud');
    ok(/Chưa kéo dữ liệu Cloud/.test(status.textContent || ''),
      'dòng trạng thái phải nói chưa kéo Cloud: ' + status.textContent);
  });

  await runTest('1.9: Kéo tự động thành công → không có cảnh báo "chưa đẩy"', async () => {
    const { shown } = await loginWithPullResult({ success: true, data: null });
    ok(!shown.some(t => /CHƯA đẩy lên Cloud/.test(t.text)),
      'kéo thành công không được cảnh báo: ' + JSON.stringify(shown));
  });
}

// ============================================================================
// PHẦN B: js/cloud_sync.js thật trong sandbox vm
// ============================================================================
function createCloudEnv(options) {
  const store = {};
  const mockLocalStorage = {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, val) => { store[key] = String(val); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  const listeners = {};
  const dispatched = [];
  const mockWindow = {
    localStorage: mockLocalStorage,
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener: () => {},
    dispatchEvent: (event) => {
      dispatched.push(event);
      (listeners[event.type] || []).forEach(fn => fn(event));
      return true;
    },
    Event: function(type) { this.type = type; },
    CustomEvent: function(type, params) { this.type = type; this.detail = params ? params.detail : null; },
    fetch: null,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    console: console,
    document: { readyState: 'complete', addEventListener: () => {} }
  };
  if (options && options.role) mockWindow.TVTS_CLOUD_ROLE = options.role;
  const sandbox = {
    window: mockWindow,
    localStorage: mockLocalStorage,
    document: mockWindow.document,
    Event: mockWindow.Event,
    CustomEvent: mockWindow.CustomEvent,
    setTimeout: mockWindow.setTimeout,
    clearTimeout: mockWindow.clearTimeout,
    console: console,
    fetch: null
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'event_board.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'cloud_sync.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'month_calendar.js'), 'utf8'), sandbox);

  function setFetch(fn) {
    mockWindow.fetch = fn;
    sandbox.fetch = fn;
  }
  return {
    csm: mockWindow.CloudSyncManager,
    EventBoard: mockWindow.EventBoard,
    ls: mockLocalStorage,
    window: mockWindow,
    dispatched,
    setFetch
  };
}

const OLD_BOARD = {
  evt_gia_lap_1: {
    title: 'Su kien gia lap', date: '2026-12-05', timeOfDay: 'morning',
    open: true, deadline: 0, seats: { a0: true, a1: true }, updatedAt: 1
  }
};

function seedStudentBoard(env) {
  env.csm.saveConfig({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test' });
  env.ls.setItem(BOARD_KEY, JSON.stringify(OLD_BOARD));
}

function boardOf(env) {
  return JSON.parse(env.ls.getItem(BOARD_KEY) || 'null');
}

function jsonResponse(body) {
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
}

async function runCloudTests() {
  console.log('\n--- NHÓM 2: Cờ dirty chặn lượt kéo tự động hồi sinh sự kiện đã xoá ---');

  await runTest('2.1: markLocalDirty đặt localUpdatedAt > 0 trên trang cán bộ', async () => {
    const env = createCloudEnv({ role: 'admin' });
    env.csm.saveConfig({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test', localUpdatedAt: 0 });
    ok(typeof env.csm.markLocalDirty === 'function', 'CloudSyncManager phải xuất markLocalDirty');
    ok(env.csm.markLocalDirty() === true, 'phải trả true');
    ok(Number(env.csm.getConfig().localUpdatedAt) > 0, 'localUpdatedAt phải > 0');
  });

  await runTest('2.2: Trang sinh viên không bao giờ đánh dấu dirty', async () => {
    const env = createCloudEnv({ role: 'student' });
    env.csm.saveConfig({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test', localUpdatedAt: 0 });
    ok(env.csm.markLocalDirty() === false, 'trang sinh viên phải trả false');
    ok(!Number(env.csm.getConfig().localUpdatedAt), 'localUpdatedAt phải giữ 0');
  });

  const remoteWithEvent = () => ({
    updatedAt: Date.now() - 60 * 1000,
    events: [Object.assign({ createdAt: 1 }, LIVE_EVENT)]
  });

  await runTest('2.3: Đã đánh dấu dirty → kéo tự động KHÔNG mang sự kiện đã xoá về', async () => {
    const env = createCloudEnv({ role: 'admin' });
    env.csm.saveConfig({
      enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test',
      localUpdatedAt: 0, lastCloudUpdatedAt: Date.now() - 60 * 1000
    });
    env.ls.setItem(EVENTS_KEY, JSON.stringify([])); // cán bộ vừa xoá sự kiện
    env.csm.markLocalDirty();
    env.setFetch(async () => jsonResponse(remoteWithEvent()));
    let confirms = 0;
    env.window.confirm = () => { confirms++; return true; };

    const res = await env.csm.pullFromCloud(undefined, { auto: true });
    ok(res.success === true && res.skipped === true, 'kéo tự động phải bỏ qua: ' + JSON.stringify(res));
    ok(confirms === 0, 'kéo tự động không được hỏi');
    ok(JSON.parse(env.ls.getItem(EVENTS_KEY)).length === 0, 'sự kiện đã xoá KHÔNG được sống lại');
    ok(Number(env.csm.getConfig().localUpdatedAt) > 0, 'cờ dirty phải còn cho tới khi đẩy thành công');
  });

  await runTest('2.4: Đối chứng: KHÔNG đánh dấu thì kéo tự động ghi đè (đúng cơ chế gây lỗi)', async () => {
    const env = createCloudEnv({ role: 'admin' });
    env.csm.saveConfig({
      enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test',
      localUpdatedAt: 0, lastCloudUpdatedAt: Date.now() - 60 * 1000
    });
    env.ls.setItem(EVENTS_KEY, JSON.stringify([]));
    env.setFetch(async () => jsonResponse(remoteWithEvent()));
    const res = await env.csm.pullFromCloud(undefined, { auto: true });
    ok(res.success === true && !res.skipped, 'không dirty thì phải kéo về');
    ok(JSON.parse(env.ls.getItem(EVENTS_KEY)).some(e => e.id === LIVE_EVENT.id),
      'bản Cloud cũ ghi đè máy — đây là lý do phải đánh dấu dirty');
  });

  console.log('\n--- NHÓM 3: Máy sinh viên xoá bảng sự kiện cũ khi Cloud không còn eventBoard ---');

  await runTest('3.1: Kéo công khai thành công, KHÔNG có eventBoard → bảng trong máy về {} và dựng lại UI', async () => {
    const env = createCloudEnv({ role: 'student' });
    seedStudentBoard(env);
    let rerenderKeys = null;
    env.window.addEventListener('ts:data-changed', (e) => {
      rerenderKeys = (e.detail && e.detail.keys) || [];
    });
    env.setFetch(async () => jsonResponse({ updatedAt: Date.now(), monthSchedule: { weeks: [] } }));
    const res = await env.csm.pullPublicFromCloud();
    ok(res.success === true, 'kéo phải thành công: ' + (res.error || ''));
    const board = boardOf(env);
    ok(board && Object.keys(board).length === 0, 'bảng phải rỗng: ' + JSON.stringify(board));
    ok(Array.isArray(rerenderKeys) && rerenderKeys.includes(BOARD_KEY),
      'ts:data-changed phải mang khoá bảng sự kiện để trang sinh viên dựng lại');
    ok(env.EventBoard.listBoardEvents(board, Date.now()).length === 0,
      'trang sinh viên không còn sự kiện nào để hiện (kể cả đã đăng ký)');
  });

  await runTest('3.2: eventBoard = null → bảng về {}', async () => {
    const env = createCloudEnv({ role: 'student' });
    seedStudentBoard(env);
    env.setFetch(async () => jsonResponse({ updatedAt: Date.now(), eventBoard: null }));
    const res = await env.csm.pullPublicFromCloud();
    ok(res.success === true, 'kéo phải thành công');
    ok(Object.keys(boardOf(env)).length === 0, 'bảng phải rỗng');
  });

  await runTest('3.3: Bảng mới không còn sự kiện đã xoá → chỉ giữ sự kiện còn sống', async () => {
    const env = createCloudEnv({ role: 'student' });
    seedStudentBoard(env);
    env.setFetch(async () => jsonResponse({
      updatedAt: Date.now(),
      eventBoard: {
        evt_gia_lap_2: { title: 'Su kien khac', date: '2026-12-06', open: true, seats: { a0: true }, updatedAt: 2 }
      }
    }));
    await env.csm.pullPublicFromCloud();
    const board = boardOf(env);
    ok(!board.evt_gia_lap_1, 'sự kiện đã xoá phải biến mất');
    ok(board.evt_gia_lap_2 && board.evt_gia_lap_2.title === 'Su kien khac', 'sự kiện còn sống phải giữ');
  });

  const failures = [
    ['HTTP 401', async () => ({ ok: false, status: 401, statusText: 'Unauthorized', text: async () => 'Permission denied' })],
    ['200 + {error: Permission denied}', async () => jsonResponse({ error: 'Permission denied' })],
    ['Cloud rỗng (null)', async () => jsonResponse(null)],
    ['đối tượng rỗng {}', async () => jsonResponse({})],
    ['mất mạng (fetch ném lỗi)', async () => { throw new Error('Failed to fetch'); }]
  ];
  for (let i = 0; i < failures.length; i++) {
    const [label, fetchImpl] = failures[i];
    await runTest(`3.${4 + i}: Kéo lỗi (${label}) → KHÔNG xoá bảng trong máy`, async () => {
      const env = createCloudEnv({ role: 'student' });
      seedStudentBoard(env);
      env.setFetch(fetchImpl);
      await env.csm.pullPublicFromCloud();
      ok(JSON.stringify(boardOf(env)) === JSON.stringify(OLD_BOARD),
        'bảng phải giữ nguyên: ' + JSON.stringify(boardOf(env)));
    });
  }

  await runTest('3.9: applyPublicPayload từng phần (không phải bản chụp đầy đủ) → không xoá bảng', async () => {
    const env = createCloudEnv({ role: 'student' });
    seedStudentBoard(env);
    const res = env.csm.applyPublicPayload({ availabilityMonth: '2026-12' });
    ok(res.success === true, 'phải áp dụng được');
    ok(JSON.stringify(boardOf(env)) === JSON.stringify(OLD_BOARD), 'bảng phải giữ nguyên');
  });

  await runTest('3.10: Bảng đã rỗng sẵn → không ghi lại khoá (không phát sự kiện thừa)', async () => {
    const env = createCloudEnv({ role: 'student' });
    env.csm.saveConfig({ enabled: true, databaseUrl: 'https://gia-lap.firebaseio.test' });
    env.setFetch(async () => jsonResponse({ updatedAt: Date.now() }));
    const res = await env.csm.pullPublicFromCloud();
    ok(res.success === true, 'kéo phải thành công');
    ok(!(res.keys || []).includes(BOARD_KEY), 'không có bảng cũ thì không cần ghi khoá bảng');
  });

  await runTest('3.11: Bảng công khai cán bộ đẩy lên = null khi sự kiện cuối bị xoá', async () => {
    const env = createCloudEnv({ role: 'admin' });
    env.ls.setItem(EVENTS_KEY, JSON.stringify([]));
    ok(env.csm.buildPublicPayload().eventBoard === null,
      'PATCH phải gửi eventBoard: null để Firebase xoá bảng cũ');
  });
}

(async () => {
  console.log('\n╔════════════════════════════════════════════════════════════════╗');
  console.log('║  SUITE: XOÁ SỰ KIỆN → ĐỒNG BỘ BẢNG SỰ KIỆN SINH VIÊN            ║');
  console.log('╚════════════════════════════════════════════════════════════════╝');
  await runAdminTests();
  await runCloudTests();
  console.log(`\n${passed}/${total} TESTS ĐẠT CHUẨN`);
  process.exit(passed === total ? 0 : 1);
})();
