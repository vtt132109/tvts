/**
 * ============================================================================
 * AUTOMATED TEST SUITE: ĐỒNG BỘ SỰ KIỆN — RIÊNG TƯ, XOÁ HẾT, XUNG ĐỘT, ĐẨY TREO
 * ============================================================================
 * Mỗi nhóm khoá một lỗi đã được xác nhận ở làn "sync":
 *
 *  A. (sync-rules-privacy-02) Nhánh công khai `tvts_public` — ai có URL cũng
 *     đọc được — từng chứa NGUYÊN bản ghi sự kiện qua
 *     `monthSchedule.monthSnapshot.events`: danh sách MSSV đăng ký, người được
 *     phân công, ghi chú nội bộ, hạn mức từng nhóm và ánh xạ ghế mờ `poolOf`.
 *  B. (sync-rules-privacy-01) Xoá sự kiện CUỐI CÙNG: PATCH `events: []` khiến
 *     Firebase xoá hẳn khoá, máy cán bộ thứ hai kéo về không thấy khoá nên giữ
 *     sự kiện cũ, rồi lần đẩy sau của nó làm sự kiện sống lại.
 *  C. (sync-rules-privacy-03) Kiểm tra xung đột bỏ qua lượt đẩy trực tiếp
 *     (saveStudents/saveSchedule) nên một tab cán bộ cũ ghi đè âm thầm.
 *  D. (sync-rules-privacy-04) PATCH nhánh công khai lỗi bị nuốt, không ai thử lại.
 *  E. (sync-rules-privacy-05 / admin-ui-07) Thay đổi chưa đẩy sau khi tải lại
 *     trang: lượt kéo tự động bị bỏ qua IM LẶNG, không thử đẩy lại.
 *  F. (sync-rules-privacy-07 / student-ui-08) Tab sinh viên mở lâu / khôi phục
 *     từ bfcache không bao giờ kéo lại bảng sự kiện, sự kiện đã xoá vẫn còn nút
 *     "Đăng ký".
 *
 * Firebase được giả lập TRONG BỘ NHỚ đúng ngữ nghĩa RTDB: ghi `null`, `[]`
 * hoặc `{}` là XOÁ khoá. Dữ liệu hoàn toàn giả ("CTV Gia Lap", MSSV 99200xx),
 * không có request mạng thật.
 *
 * Chạy trực tiếp: node tests/event_sync_hardening.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const EVENTS_KEY = 'ts_scheduler_events_v1';
const BOARD_KEY = 'ts_event_board_v1';
const STUDENTS_KEY = 'ts_scheduler_students';
const MONTH_SCHEDULE_KEY = 'ts_scheduler_month_result';
const DB_URL = 'https://gia-lap.firebaseio.test';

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
    if (err && err.stack) console.error(err.stack.split('\n').slice(1, 4).join('\n'));
  }
}

function ok(cond, msg) {
  if (!cond) throw new Error(msg);
}

const tick = (ms) => new Promise(resolve => setTimeout(resolve, ms || 3));
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
const plain = (value) => JSON.parse(JSON.stringify(value === undefined ? null : value));

// ============================================================================
// Firebase RTDB giả: null / [] / {} = xoá khoá (đúng như máy chủ thật)
// ============================================================================
function pruneRtdb(value) {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) {
    const arr = value.map(pruneRtdb).filter(v => v !== undefined);
    return arr.length > 0 ? arr : undefined;
  }
  if (typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach(key => {
      const child = pruneRtdb(value[key]);
      if (child !== undefined) out[key] = child;
    });
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return value;
}

function createFakeRtdb() {
  const root = {};
  const requests = [];
  const flags = { failPublicPatch: false };

  const segmentsOf = (url) => new URL(url).pathname
    .replace(/^\/+/, '').replace(/\.json$/, '').split('/').filter(Boolean);

  function getNode(segs) {
    let node = root;
    for (const s of segs) {
      if (!node || typeof node !== 'object' || !(s in node)) return undefined;
      node = node[s];
    }
    return node;
  }

  function setNode(segs, value) {
    const clean = pruneRtdb(value);
    let node = root;
    for (let i = 0; i < segs.length - 1; i++) {
      if (!node[segs[i]] || typeof node[segs[i]] !== 'object') node[segs[i]] = {};
      node = node[segs[i]];
    }
    const last = segs[segs.length - 1];
    if (clean === undefined) delete node[last];
    else node[last] = clean;
  }

  const json = (body, status) => ({
    ok: (status || 200) < 400,
    status: status || 200,
    statusText: 'OK',
    json: async () => plain(body),
    text: async () => JSON.stringify(body === undefined ? null : body)
  });

  async function fetch(url, opts) {
    const method = (opts && opts.method) || 'GET';
    if (/identitytoolkit/.test(url)) {
      return json({ idToken: 'token-gia-lap', expiresIn: '3600' });
    }
    const segs = segmentsOf(url);
    requests.push({ method, segs: segs.join('/'), body: opts && opts.body ? JSON.parse(opts.body) : null });
    if (method === 'GET') return json(getNode(segs) === undefined ? null : getNode(segs));
    if (method === 'PATCH') {
      if (flags.failPublicPatch && segs[0] === 'tvts_public') throw new Error('Failed to fetch');
      const body = JSON.parse(opts.body || '{}');
      Object.keys(body).forEach(key => setNode(segs.concat(key), body[key]));
      return json(body);
    }
    throw new Error('Phương thức không hỗ trợ trong RTDB giả: ' + method);
  }

  return { root, requests, flags, fetch, get: (p) => plain(getNode(p.split('/'))) };
}

// ============================================================================
// js/cloud_sync.js thật trong sandbox vm (không tự chạy autoInit)
// ============================================================================
function createCloudEnv(options) {
  const opts = options || {};
  const store = Object.assign({}, opts.store || {});
  const ls = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  const listeners = {};
  const dispatched = [];
  const win = {
    localStorage: ls,
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener: () => {},
    dispatchEvent: (event) => {
      dispatched.push(event);
      (listeners[event.type] || []).forEach(fn => fn(event));
      return true;
    },
    Event: function(type) { this.type = type; },
    CustomEvent: function(type, params) { this.type = type; this.detail = params ? params.detail : null; },
    fetch: opts.fetch || null,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    console: { log() {}, info() {}, warn() {}, error() {} },
    // readyState 'loading' + addEventListener rỗng: autoInit KHÔNG tự chạy,
    // từng test gọi tay đúng lúc cần.
    document: { readyState: 'loading', addEventListener: () => {} }
  };
  if (opts.role) win.TVTS_CLOUD_ROLE = opts.role;
  if (opts.publish) win.TVTS_PUBLISH_PUBLIC = true;
  const sandbox = {
    window: win,
    localStorage: ls,
    document: win.document,
    Event: win.Event,
    CustomEvent: win.CustomEvent,
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    console: win.console,
    fetch: opts.fetch || null
  };
  vm.createContext(sandbox);
  ['event_board.js', 'month_calendar.js', 'cloud_sync.js'].forEach(file => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), sandbox, { filename: file });
  });
  const csm = win.CloudSyncManager;
  if (opts.config !== false) {
    csm.saveConfig(Object.assign({
      enabled: true, databaseUrl: DB_URL,
      syncPath: 'tvts_production_data', publicPath: 'tvts_public'
    }, opts.config || {}));
  }
  return {
    csm, ls, store, window: win, dispatched,
    events: () => JSON.parse(ls.getItem(EVENTS_KEY) || 'null'),
    setEvents: (list) => ls.setItem(EVENTS_KEY, JSON.stringify(list)),
    cfg: () => csm.getConfig(),
    setFetch: (fn) => { win.fetch = fn; sandbox.fetch = fn; }
  };
}

const ROSTER = [
  { id: 's_1', studentId: '9920001', fullName: 'CTV Gia Lap Mot', role: 'old', phone: '0900000001' },
  { id: 's_2', studentId: '9920002', fullName: 'CTV Gia Lap Hai', role: 'new', email: 'hai@example.invalid' }
];

function liveEvent(id, title) {
  return {
    id, title: title || ('Su kien ' + id), date: '2026-12-05', timeOfDay: 'morning',
    workUnits: 1, location: 'Phong gia lap', createdAt: 1, assignedStudentIds: [],
    registration: { enabled: true, open: true, mode: 'any', capacity: 5 }
  };
}

const idsOf = (list) => (Array.isArray(list) ? list.map(e => e && e.id).sort() : list);
const boardIds = (db) => Object.keys(db.get('tvts_public/eventBoard') || {}).sort();

// ============================================================================
// NHÓM A — privacy-02: không có danh sách người tham gia nào trên tvts_public
// ============================================================================
// MSSV CHỈ xuất hiện trong danh sách đăng ký/phân công (không có trong danh bạ
// CTV) — nếu chuỗi này lọt ra nhánh công khai thì đó chính là rò danh sách.
const LEAK_MSSV = ['9920777', '9920778'];
const LEAK_NOTE = 'ghi chu noi bo gia lap';

function leakyEvent() {
  return {
    id: 'evt_rieng_tu', title: 'Su kien rieng tu', date: '2026-12-07', timeOfDay: 'morning',
    workUnits: 1, location: 'Phong gia lap', note: LEAK_NOTE,
    assignedStudentIds: ['s_rieng_9'],
    registeredMssvs: LEAK_MSSV.slice(),
    registration: {
      enabled: true, open: true, mode: 'split', oldSeats: 1, newSeats: 3,
      capacity: 4, poolOf: { old: 'q', new: 'p' }
    }
  };
}

function leakySchedule(month) {
  return {
    month, year: 2026, weeks: [],
    monthSnapshot: {
      version: 1, capturedAt: 1, month, year: 2026,
      students: ROSTER.map(s => Object.assign({}, s)),
      regConfig: { isOpen: true, note: LEAK_NOTE },
      shiftCapacity: { base: 2 },
      events: [leakyEvent()],
      extraFutureField: { registrants: LEAK_MSSV.slice() }
    }
  };
}

// Khoá mang nghĩa "ai tham gia / nhóm ghế nào" — cấm ở MỌI cấp của nhánh công
// khai. Riêng `mssvIndex` (chỉ mục MSSV CTV cho Rules) là khoá công khai có chủ
// đích ở cấp cao nhất.
const FORBIDDEN_KEY = /mssvs?$|participant|attendee|assigned|registrant|poolof|seatgroup|eventpools|^oldseats$|^newseats$|^note$/i;

function scanPublic(value, trail, hits) {
  if (Array.isArray(value)) {
    value.forEach((item, i) => scanPublic(item, trail + '[' + i + ']', hits));
    return hits;
  }
  if (typeof value === 'string') {
    if (LEAK_MSSV.includes(value) || value.includes(LEAK_NOTE)) hits.push(trail + ' = ' + value);
    return hits;
  }
  if (!value || typeof value !== 'object') return hits;
  Object.keys(value).forEach(key => {
    const here = trail ? trail + '.' + key : key;
    if (here !== 'mssvIndex' && FORBIDDEN_KEY.test(key)) hits.push(here);
    if (trail && key === 'events') hits.push(here + ' (danh sách sự kiện lồng trong lịch)');
    scanPublic(value[key], here, hits);
  });
  return hits;
}

function seedLeakyAdmin(env) {
  env.ls.setItem(STUDENTS_KEY, JSON.stringify(ROSTER));
  env.setEvents([leakyEvent()]);
  env.ls.setItem(MONTH_SCHEDULE_KEY, JSON.stringify(leakySchedule(12)));
  env.ls.setItem('ts_scheduler_two_week_result', JSON.stringify(leakySchedule(12)));
  env.ls.setItem('ts_scheduler_all_months_v1', JSON.stringify({ '2026-12': leakySchedule(12), '2026-11': leakySchedule(11) }));
}

async function runPrivacyTests() {
  console.log('\n--- NHÓM A: tvts_public không chứa danh sách người tham gia / ánh xạ nhóm ghế ---');

  await runTest('A.1: buildPublicPayload — quét sâu toàn bộ, không có MSSV đăng ký, phân công, ghi chú, poolOf', async () => {
    const env = createCloudEnv({ role: 'admin' });
    seedLeakyAdmin(env);
    const K = env.csm.STORAGE_KEYS;
    ok(K.MONTH_SCHEDULE === MONTH_SCHEDULE_KEY && K.TWO_WEEK_SCHEDULE === 'ts_scheduler_two_week_result'
      && K.ALL_MONTHS === 'ts_scheduler_all_months_v1', 'khoá localStorage của test lệch với js/cloud_sync.js');
    const payload = plain(env.csm.buildPublicPayload());
    const hits = scanPublic(payload, '', []);
    ok(hits.length === 0, 'nhánh công khai rò dữ liệu người tham gia: ' + hits.slice(0, 8).join(' | '));
  });

  await runTest('A.2: monthSnapshot công khai chỉ còn whitelist {version, capturedAt, month, year, students}', async () => {
    const env = createCloudEnv({ role: 'admin' });
    seedLeakyAdmin(env);
    const payload = plain(env.csm.buildPublicPayload());
    const snaps = [
      payload.monthSchedule.monthSnapshot,
      payload.twoWeekSchedule.monthSnapshot,
      payload.allMonthSchedules['2026-12'].monthSnapshot,
      payload.allMonthSchedules['2026-11'].monthSnapshot
    ];
    const allowed = ['version', 'capturedAt', 'month', 'year', 'students'];
    snaps.forEach(snap => {
      const extra = Object.keys(snap).filter(k => !allowed.includes(k));
      ok(extra.length === 0, 'monthSnapshot còn khoá ngoài whitelist: ' + extra.join(','));
      ok(Array.isArray(snap.students) && snap.students.length === 2, 'hồ sơ tháng vẫn phải giữ danh sách CTV');
      snap.students.forEach(st => {
        ok(!('role' in st) && !('phone' in st) && !('email' in st), 'hồ sơ CTV công khai không có role/SĐT/email');
      });
    });
  });

  await runTest('A.3: PATCH thật gửi lên tvts_public cũng sạch, và luôn gửi khoá lịch để ghi đè bản rò cũ', async () => {
    const db = createFakeRtdb();
    // Bản rò cũ đang nằm trên Cloud trước khi deploy bản sửa.
    db.root.tvts_public = {
      monthSchedule: leakySchedule(12),
      allMonthSchedules: { '2026-12': leakySchedule(12) },
      twoWeekSchedule: leakySchedule(12)
    };
    const env = createCloudEnv({ role: 'admin', fetch: db.fetch });
    seedLeakyAdmin(env);
    const res = await env.csm.pushPublicToCloud();
    ok(res.success === true, 'đẩy công khai phải thành công: ' + res.error);
    const patch = db.requests.find(r => r.method === 'PATCH' && r.segs === 'tvts_public');
    ok(patch, 'phải có PATCH tvts_public');
    ['monthSchedule', 'twoWeekSchedule', 'allMonthSchedules', 'scheduleResult', 'events']
      .forEach(key => ok(key in patch.body, `PATCH phải gửi khoá "${key}" (kể cả null) để Cloud bỏ bản cũ`));
    const hits = scanPublic(db.get('tvts_public'), '', []);
    ok(hits.length === 0, 'Cloud công khai sau lần đẩy vẫn còn dữ liệu rò: ' + hits.slice(0, 6).join(' | '));
  });

  await runTest('A.4: Máy chưa có lịch → gửi null (không bỏ khoá) để xoá bản rò cũ trên Cloud', async () => {
    const env = createCloudEnv({ role: 'admin' });
    const payload = env.csm.buildPublicPayload();
    ['monthSchedule', 'twoWeekSchedule', 'scheduleResult'].forEach(key => {
      ok(key in payload && payload[key] === null, `khoá ${key} phải có mặt với giá trị null`);
    });
  });

  await runTest('A.5: Máy sinh viên kéo bản rò CŨ từ Cloud → localStorage của sinh viên vẫn sạch', async () => {
    const env = createCloudEnv({ role: 'student' });
    const legacy = {
      updatedAt: Date.now(),
      monthSchedule: leakySchedule(12),
      twoWeekSchedule: leakySchedule(12),
      allMonthSchedules: { '2026-12': leakySchedule(12) }
    };
    const res = env.csm.applyPublicPayload(legacy, { fullSnapshot: true });
    ok(res.success === true, 'phải áp dụng được');
    const stored = {};
    Object.keys(env.store).forEach(k => {
      try { stored[k] = JSON.parse(env.store[k]); } catch (e) { stored[k] = env.store[k]; }
    });
    const hits = scanPublic(stored, '', []);
    ok(hits.length === 0, 'máy sinh viên lưu dữ liệu rò: ' + hits.slice(0, 6).join(' | '));
  });

  await runTest('A.6: Lọc công khai KHÔNG làm mất dữ liệu gốc của máy cán bộ', async () => {
    const env = createCloudEnv({ role: 'admin' });
    seedLeakyAdmin(env);
    env.csm.buildPublicPayload();
    const local = JSON.parse(env.ls.getItem(MONTH_SCHEDULE_KEY));
    ok(local.monthSnapshot.events[0].registeredMssvs.length === 2, 'bản riêng tư vẫn phải giữ danh sách đăng ký');
    ok(local.monthSnapshot.events[0].registration.poolOf.old === 'q', 'bản riêng tư vẫn phải giữ poolOf');
  });
}

// ============================================================================
// NHÓM B — privacy-01: xoá sự kiện CUỐI CÙNG không được máy khác hồi sinh
// ============================================================================
async function runLastEventTests() {
  console.log('\n--- NHÓM B: xoá sự kiện cuối cùng, hai máy cán bộ ---');

  await runTest('B.1: A xoá sự kiện cuối → B kéo về cũng rỗng → B đẩy KHÔNG hồi sinh (Cloud + eventBoard)', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', publish: true, fetch: db.fetch });
    const B = createCloudEnv({ role: 'admin', publish: true, fetch: db.fetch });
    A.ls.setItem(STUDENTS_KEY, JSON.stringify(ROSTER));
    A.setEvents([liveEvent('evt_1')]);

    let res = await A.csm.pushToCloud();
    ok(res.success, 'A đẩy lần đầu: ' + res.error);
    ok(boardIds(db).join() === 'evt_1', 'bảng công khai phải có evt_1');
    await tick();
    res = await B.csm.pullFromCloud(undefined, { auto: true });
    ok(res.success && !res.skipped, 'B kéo lần đầu');
    ok(idsOf(B.events()).join() === 'evt_1', 'B phải có evt_1');

    await tick();
    A.setEvents([]);
    A.csm.markLocalDirty();
    res = await A.csm.pushToCloud();
    ok(res.success, 'A đẩy sau khi xoá: ' + res.error);
    ok(db.get('tvts_production_data/events') === null, 'RTDB xoá khoá events khi nhận []');
    ok(boardIds(db).length === 0, 'bảng công khai phải rỗng');

    await tick();
    res = await B.csm.pullFromCloud(undefined, { auto: true });
    ok(res.success && !res.skipped, 'B tải lại và kéo: ' + JSON.stringify(res));
    ok(Array.isArray(B.events()) && B.events().length === 0,
      'B phải xoá sự kiện theo Cloud, thực tế: ' + JSON.stringify(idsOf(B.events())));

    await tick();
    res = await B.csm.pushToCloud(); // B lưu CTV / lịch → đẩy trực tiếp
    ok(res.success, 'B đẩy: ' + res.error);
    ok(db.get('tvts_production_data/events') === null, 'Cloud riêng tư không được có lại evt_1');
    ok(boardIds(db).length === 0, 'bảng công khai không được có lại evt_1: ' + boardIds(db).join());

    await tick();
    res = await A.csm.pullFromCloud(undefined, { auto: true });
    ok(res.success, 'A kéo lại');
    ok(A.events().length === 0, 'A không được nhận lại evt_1');
  });

  await runTest('B.2: Dấu "danh sách rỗng" sống sót qua RTDB (không phải [] bị xoá)', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', fetch: db.fetch });
    A.setEvents([]);
    await A.csm.pushToCloud();
    const meta = db.get('tvts_production_data/eventsMeta');
    ok(meta && meta.count === 0, 'Cloud phải giữ eventsMeta.count = 0, thực tế: ' + JSON.stringify(meta));
  });

  await runTest('B.3: Cloud cũ KHÔNG có dấu rỗng và thiếu khoá events → giữ sự kiện trên máy (không xoá nhầm)', async () => {
    const B = createCloudEnv({ role: 'admin' });
    B.setEvents([liveEvent('evt_chua_day')]);
    const res = B.csm.applyPayload({ updatedAt: Date.now(), students: ROSTER });
    ok(res.success, 'áp dụng được');
    ok(idsOf(B.events()).join() === 'evt_chua_day', 'thiếu khoá + không có dấu rỗng thì không được xoá');
  });

  await runTest('B.4: Có dấu rỗng nhưng Cloud vẫn mang danh sách (máy bản cũ ghi) → theo danh sách', async () => {
    const B = createCloudEnv({ role: 'admin' });
    B.setEvents([]);
    B.csm.applyPayload({ updatedAt: Date.now(), events: [liveEvent('evt_2')], eventsMeta: { count: 0 } });
    ok(idsOf(B.events()).join() === 'evt_2', 'danh sách thật luôn thắng dấu đếm');
  });

  await runTest('B.5: Máy giữ sự kiện CHƯA từng lên Cloud (bản cũ, không dirty) + Cloud có dấu rỗng → GIỮ, đánh dấu dirty, lần đẩy sau tải lên', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', publish: true, fetch: db.fetch });
    const B = createCloudEnv({ role: 'admin', publish: true, fetch: db.fetch });
    // B: sự kiện tạo bởi bản trước e9560cc — lưu mà không đẩy, không dirty,
    // chưa có dấu eventsSyncedAt. Máy B từng đồng bộ danh sách CTV.
    B.ls.setItem(STUDENTS_KEY, JSON.stringify(ROSTER));
    B.setEvents([liveEvent('evt_legacy')]);
    ok(!(Number(B.cfg().localUpdatedAt) > 0), 'B không dirty (đúng tình huống bản cũ)');
    ok(!(Number(B.cfg().eventsSyncedAt) > 0), 'B chưa có dấu eventsSyncedAt');

    // A không có sự kiện nào, đẩy bất kỳ thay đổi → Cloud: eventsMeta.count = 0
    A.ls.setItem(STUDENTS_KEY, JSON.stringify(ROSTER));
    A.setEvents([]);
    ok((await A.csm.pushToCloud()).success, 'A đẩy');
    ok(db.get('tvts_production_data/events') === null, 'Cloud không có khoá events');

    await tick();
    const res = await B.csm.pullFromCloud(undefined, { auto: true });
    ok(res.success && !res.skipped, 'B kéo tự động: ' + JSON.stringify(res));
    ok(idsOf(B.events()).join() === 'evt_legacy',
      'B KHÔNG được mất sự kiện chưa từng đẩy, thực tế: ' + JSON.stringify(idsOf(B.events() || [])));
    ok(Number(B.cfg().localUpdatedAt) > 0, 'B phải dirty để lượt kéo sau không xoá và lượt đẩy sau tải lên');

    await tick();
    const res2 = await B.csm.pullFromCloud(undefined, { auto: true });
    ok(res2.skipped === true, 'lượt kéo tự động tiếp theo phải bị bỏ qua (máy dirty)');
    ok(idsOf(B.events()).join() === 'evt_legacy', 'vẫn giữ evt_legacy');

    await tick();
    const push = await B.csm.pushToCloud();
    ok(push.success, 'B đẩy (không xung đột vì Cloud không đổi kể từ lần kéo): ' + JSON.stringify(push));
    ok(idsOf(db.get('tvts_production_data/events')).join() === 'evt_legacy', 'evt_legacy phải lên Cloud');
    ok(Number(B.cfg().eventsSyncedAt) > 0, 'đẩy xong phải có dấu eventsSyncedAt');
  });

  await runTest('B.6: Máy đã đồng bộ sự kiện qua lượt ĐẨY (có eventsSyncedAt) → dấu rỗng vẫn xoá theo Cloud', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', fetch: db.fetch });
    const B = createCloudEnv({ role: 'admin', fetch: db.fetch });
    B.setEvents([liveEvent('evt_1')]);
    ok((await B.csm.pushToCloud()).success, 'B đẩy evt_1');
    ok(Number(B.cfg().eventsSyncedAt) > 0, 'đẩy thành công phải đặt eventsSyncedAt');
    await tick();
    ok((await A.csm.pullFromCloud(undefined, { auto: true })).success, 'A kéo');
    await tick();
    A.setEvents([]);
    A.csm.markLocalDirty();
    ok((await A.csm.pushToCloud()).success, 'A xoá sự kiện cuối và đẩy');
    await tick();
    const res = await B.csm.pullFromCloud(undefined, { auto: true });
    ok(res.success && !res.skipped, 'B kéo');
    ok(Array.isArray(B.events()) && B.events().length === 0, 'B phải xoá evt_1 theo Cloud');
    ok(Number(B.cfg().localUpdatedAt) === 0, 'B không bị đánh dấu dirty');
  });
}

// ============================================================================
// NHÓM C — privacy-03: xung đột áp dụng cho MỌI lượt đẩy
// ============================================================================
async function runConflictTests() {
  console.log('\n--- NHÓM C: tab cán bộ cũ không được ghi đè âm thầm ---');

  await runTest('C.1: B mở từ trước, A xoá evt_1 → B đẩy trực tiếp (không dirty) → conflict, Cloud giữ bản của A', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', publish: true, fetch: db.fetch });
    const B = createCloudEnv({ role: 'admin', publish: true, fetch: db.fetch });
    A.ls.setItem(STUDENTS_KEY, JSON.stringify(ROSTER));
    A.setEvents([liveEvent('evt_1'), liveEvent('evt_2')]);
    ok((await A.csm.pushToCloud()).success, 'A đẩy lần đầu');
    await tick();
    ok((await B.csm.pullFromCloud(undefined, { auto: true })).success, 'B kéo');
    ok(Number(B.cfg().localUpdatedAt) === 0, 'B sạch sau khi kéo');

    await tick();
    A.setEvents([liveEvent('evt_2')]);
    A.csm.markLocalDirty();
    ok((await A.csm.pushToCloud()).success, 'A đẩy bản đã xoá evt_1');
    ok(boardIds(db).join() === 'evt_2', 'bảng công khai chỉ còn evt_2');

    await tick();
    const roster = JSON.parse(B.ls.getItem(STUDENTS_KEY));
    roster[0].fullName = 'CTV Gia Lap Mot (sua)';
    B.ls.setItem(STUDENTS_KEY, JSON.stringify(roster));
    const res = await B.csm.pushToCloud(); // saveStudents(true) → pushToCloud trực tiếp
    ok(res.success === false && res.conflict === true, 'phải báo xung đột: ' + JSON.stringify(res));
    ok(idsOf(db.get('tvts_production_data/events')).join() === 'evt_2', 'Cloud riêng tư không được có lại evt_1');
    ok(boardIds(db).join() === 'evt_2', 'bảng công khai không được có lại evt_1');
    ok(Number(B.cfg().localUpdatedAt) > 0, 'B phải giữ cờ dirty để lượt kéo tự động không xoá bản sửa CTV');
  });

  await runTest('C.2: Đẩy dừng vì lỗi đăng nhập → vẫn đánh dấu dirty (lượt kéo sau không ghi đè)', async () => {
    const A = createCloudEnv({
      role: 'admin', fetch: async () => { throw new Error('không được gọi mạng'); },
      config: { authEmail: 'dong-bo@example.invalid', authPassword: 'mat-khau-gia-lap', apiKey: '' }
    });
    const res = await A.csm.pushToCloud();
    ok(res.success === false, 'phải thất bại');
    ok(Number(A.cfg().localUpdatedAt) > 0, 'phải đánh dấu dirty');
  });

  await runTest('C.3: Cùng một máy đẩy liên tiếp → KHÔNG báo xung đột với chính mình', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', fetch: db.fetch });
    A.setEvents([liveEvent('evt_1')]);
    ok((await A.csm.pushToCloud()).success, 'lần 1');
    await tick();
    A.setEvents([liveEvent('evt_1'), liveEvent('evt_2')]);
    const res = await A.csm.pushToCloud();
    ok(res.success === true, 'lần 2 không được xung đột: ' + JSON.stringify(res));
    ok(Number(A.cfg().localUpdatedAt) === 0, 'đẩy thành công thì xoá cờ dirty');
  });
}

// ============================================================================
// NHÓM D — privacy-04: PATCH công khai lỗi phải được nhớ và thử lại
// ============================================================================
async function runPublicRetryTests() {
  console.log('\n--- NHÓM D: nhánh công khai đẩy lỗi → nhớ "còn treo" và thử lại ---');

  await runTest('D.1: Riêng tư OK, công khai lỗi → success + publicResult lỗi + publicPendingAt > 0', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', publish: true, fetch: db.fetch });
    A.setEvents([liveEvent('evt_1')]);
    ok((await A.csm.pushToCloud()).success, 'đẩy lần đầu');
    ok(!(Number(A.cfg().publicPendingAt) > 0), 'đẩy công khai thành công thì không treo');

    await tick();
    db.flags.failPublicPatch = true;
    A.setEvents([]);
    A.csm.markLocalDirty();
    const res = await A.csm.pushToCloud();
    ok(res.success === true && res.publicResult && res.publicResult.success === false,
      'kết quả phải nói rõ nhánh công khai lỗi: ' + JSON.stringify(res));
    ok(Number(A.cfg().publicPendingAt) > 0, 'phải nhớ nhánh công khai còn treo');
    ok(boardIds(db).join() === 'evt_1', 'bảng công khai vẫn còn bản cũ (đúng là lỗi)');
    const state = A.csm.getPendingSyncState();
    ok(state && state.publicPending === true, 'getPendingSyncState phải báo publicPending');

    await tick();
    db.flags.failPublicPatch = false;
    const again = await A.csm.pushToCloud();
    ok(again.success && again.publicResult && again.publicResult.success, 'lần đẩy sau thử lại nhánh công khai');
    ok(Number(A.cfg().publicPendingAt) === 0, 'thành công thì xoá dấu treo');
    ok(boardIds(db).length === 0, 'bảng công khai đã bỏ sự kiện');
  });

  await runTest('D.2: Tải lại trang (autoInit) với nhánh công khai còn treo → tự đẩy lại sau khi kéo', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', publish: true, fetch: db.fetch });
    A.setEvents([liveEvent('evt_1')]);
    ok((await A.csm.pushToCloud()).success, 'đẩy lần đầu');
    await tick();
    db.flags.failPublicPatch = true;
    A.setEvents([]);
    A.csm.markLocalDirty();
    await A.csm.pushToCloud();
    db.flags.failPublicPatch = false;

    // "Tải lại": môi trường mới, cùng localStorage, có thông tin đăng nhập đồng bộ.
    const store = Object.assign({}, A.store);
    const A2 = createCloudEnv({
      role: 'admin', publish: true, fetch: db.fetch, store,
      config: { authEmail: 'dong-bo@example.invalid', authPassword: 'mat-khau-gia-lap', apiKey: 'khoa-gia-lap' }
    });
    ok(Number(A2.cfg().publicPendingAt) > 0, 'dấu treo phải sống qua lần tải lại');
    await A2.csm.autoInit();
    ok(boardIds(db).length === 0, 'autoInit phải đẩy lại bảng công khai');
    ok(Number(A2.cfg().publicPendingAt) === 0, 'đẩy lại xong thì xoá dấu treo');
    const ev = A2.dispatched.find(e => e.type === 'ts:cloud-auto-pull');
    ok(ev && ev.detail && ev.detail.publicRetry && ev.detail.publicRetry.success === true,
      'phải phát ts:cloud-auto-pull kèm kết quả đẩy lại');
  });
}

// ============================================================================
// NHÓM E — privacy-05 / admin-ui-07: thay đổi treo sau khi tải lại không im lặng
// ============================================================================
async function runAutoPullSignalTests() {
  console.log('\n--- NHÓM E1: autoInit báo lượt kéo bị bỏ qua (cloud_sync.js) ---');

  await runTest('E1.1: Máy dirty + tải lại → autoInit phát ts:cloud-auto-pull {skipped} và giữ sự kiện đã xoá', async () => {
    const db = createFakeRtdb();
    const A = createCloudEnv({ role: 'admin', fetch: db.fetch });
    A.setEvents([liveEvent('evt_1')]);
    ok((await A.csm.pushToCloud()).success, 'đẩy lần đầu');
    await tick();
    A.setEvents([]);
    A.csm.markLocalDirty(); // xoá xong thì đóng tab trước khi PATCH chạy
    const store = Object.assign({}, A.store);
    const A2 = createCloudEnv({
      role: 'admin', fetch: db.fetch, store,
      config: { authEmail: 'dong-bo@example.invalid', authPassword: 'mat-khau-gia-lap', apiKey: 'khoa-gia-lap' }
    });
    await A2.csm.autoInit();
    const ev = A2.dispatched.find(e => e.type === 'ts:cloud-auto-pull');
    ok(ev && ev.detail && ev.detail.result && ev.detail.result.skipped === true,
      'phải phát sự kiện báo lượt kéo bị bỏ qua: ' + JSON.stringify(ev && ev.detail));
    ok(ev.detail.pending && ev.detail.pending.localDirty === true, 'detail.pending.localDirty = true');
    ok(A2.events().length === 0, 'sự kiện đã xoá không được sống lại');
  });

  await runTest('E1.2: Chưa có thông tin đăng nhập → autoInit không kéo, không phát sự kiện', async () => {
    const A = createCloudEnv({ role: 'admin', fetch: async () => { throw new Error('không gọi mạng'); } });
    await A.csm.autoInit();
    ok(!A.dispatched.some(e => e.type === 'ts:cloud-auto-pull'), 'không được phát khi chưa kéo');
  });
}

// ============================================================================
// NHÓM F1 — privacy-07 / student-ui-08 (cloud_sync): kéo riêng bảng sự kiện
// ============================================================================
const OLD_BOARD = {
  evt_x: { title: 'Su kien X', date: '2026-12-05', timeOfDay: 'morning', open: true, deadline: 0, seats: { a0: true, a1: true }, updatedAt: 1 },
  evt_y: { title: 'Su kien Y', date: '2026-12-06', timeOfDay: 'morning', open: true, deadline: 0, seats: { a0: true }, updatedAt: 1 }
};

function studentBoardEnv(routes) {
  const requests = [];
  const env = createCloudEnv({
    role: 'student',
    fetch: async (url, opts) => {
      const p = new URL(url).pathname;
      requests.push(p);
      const handler = routes[p];
      if (!handler) throw new Error('đường dẫn không mong đợi: ' + p);
      return handler(opts);
    }
  });
  env.ls.setItem(BOARD_KEY, JSON.stringify(OLD_BOARD));
  env.ls.setItem(STUDENTS_KEY, JSON.stringify([{ id: 's_1', studentId: '9920001', fullName: 'CTV Gia Lap Mot' }]));
  env.requests = requests;
  return env;
}

const okJson = (body) => async () => ({ ok: true, status: 200, json: async () => plain(body), text: async () => JSON.stringify(body) });

async function runStudentCloudTests() {
  console.log('\n--- NHÓM F1: pullPublicEventBoard — chỉ chạm bảng sự kiện ---');

  await runTest('F1.1: Bảng mới không còn evt_x → bỏ evt_x, phát ts:data-changed với khoá bảng', async () => {
    const env = studentBoardEnv({
      '/tvts_public/eventBoard.json': okJson({ evt_y: OLD_BOARD.evt_y }),
      '/tvts_public/meta.json': okJson({ updatedAt: Date.now(), version: 'public-1.1' })
    });
    ok(typeof env.csm.pullPublicEventBoard === 'function', 'CloudSyncManager phải có pullPublicEventBoard');
    const res = await env.csm.pullPublicEventBoard();
    ok(res.success && res.changed === true, 'phải báo đã đổi: ' + JSON.stringify(res));
    const board = JSON.parse(env.ls.getItem(BOARD_KEY));
    ok(!board.evt_x && board.evt_y, 'chỉ còn evt_y: ' + Object.keys(board).join());
    const ev = env.dispatched.find(e => e.type === 'ts:data-changed');
    ok(ev && ev.detail.keys.length === 1 && ev.detail.keys[0] === BOARD_KEY,
      'ts:data-changed CHỈ mang khoá bảng (không làm vẽ lại ma trận đăng ký ca)');
    ok(env.requests.every(p => p !== '/tvts_public.json'), 'không được tải cả nhánh công khai');
  });

  await runTest('F1.2: Sự kiện cuối bị xoá (eventBoard null, meta còn) → bảng về {}', async () => {
    const env = studentBoardEnv({
      '/tvts_public/eventBoard.json': okJson(null),
      '/tvts_public/meta.json': okJson({ updatedAt: Date.now() })
    });
    const res = await env.csm.pullPublicEventBoard();
    ok(res.success && res.changed, 'phải đổi');
    ok(JSON.stringify(JSON.parse(env.ls.getItem(BOARD_KEY))) === '{}', 'bảng phải rỗng');
  });

  const keepCases = [
    ['meta null (nhánh công khai chưa từng được đẩy / sai URL)', {
      '/tvts_public/eventBoard.json': okJson(null), '/tvts_public/meta.json': okJson(null) }],
    ['HTTP 503', {
      '/tvts_public/eventBoard.json': async () => ({ ok: false, status: 503, statusText: 'x', json: async () => ({}), text: async () => 'x' }),
      '/tvts_public/meta.json': okJson({ updatedAt: 1 }) }],
    ['Rules từ chối (200 + error)', {
      '/tvts_public/eventBoard.json': okJson({ error: 'Permission denied' }),
      '/tvts_public/meta.json': okJson({ updatedAt: 1 }) }],
    ['mất mạng', {
      '/tvts_public/eventBoard.json': async () => { throw new Error('Failed to fetch'); },
      '/tvts_public/meta.json': okJson({ updatedAt: 1 }) }]
  ];
  for (let i = 0; i < keepCases.length; i++) {
    const [label, routes] = keepCases[i];
    await runTest(`F1.${3 + i}: ${label} → KHÔNG đổi bảng trong máy`, async () => {
      const env = studentBoardEnv(routes);
      const res = await env.csm.pullPublicEventBoard();
      ok(!res.changed, 'không được báo đổi');
      ok(JSON.stringify(JSON.parse(env.ls.getItem(BOARD_KEY))) === JSON.stringify(OLD_BOARD), 'bảng giữ nguyên');
      ok(!env.dispatched.some(e => e.type === 'ts:data-changed'), 'không phát sự kiện vẽ lại');
    });
  }

  await runTest('F1.7: Bảng giống hệt → changed=false, không phát sự kiện', async () => {
    const env = studentBoardEnv({
      '/tvts_public/eventBoard.json': okJson(OLD_BOARD),
      '/tvts_public/meta.json': okJson({ updatedAt: 1 })
    });
    const res = await env.csm.pullPublicEventBoard();
    ok(res.success && res.changed === false, 'không đổi');
    ok(!env.dispatched.some(e => e.type === 'ts:data-changed'), 'không phát sự kiện');
  });
}

// ============================================================================
// NHÓM F2 — js/student.js: tab mở lâu / bfcache kéo lại bảng sự kiện
// ============================================================================
function makeElement(tag, id) {
  const attrs = {};
  const classes = new Set();
  const listeners = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(), id: id || '',
    value: '', checked: false, disabled: false, hidden: false,
    style: {}, dataset: {}, textContent: '', innerHTML: '', children: [], parentNode: null,
    _listeners: listeners,
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (c, on) => { const n = on === undefined ? !classes.has(c) : !!on; if (n) classes.add(c); else classes.delete(c); return n; },
      contains: (c) => classes.has(c)
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    removeAttribute: (k) => { delete attrs[k]; },
    hasAttribute: (k) => (k in attrs),
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    appendChild: (child) => { el.children.push(child); return child; },
    remove() {}, focus() {}, scrollIntoView() {}, click() {},
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }),
    querySelector: () => null, querySelectorAll: () => [], closest: () => null
  };
  return el;
}

function bootStudent(options) {
  const opts = options || {};
  const store = {};
  store[BOARD_KEY] = JSON.stringify(opts.board || OLD_BOARD);
  store[STUDENTS_KEY] = JSON.stringify([{ id: 's_1', studentId: '9920001', fullName: 'CTV Gia Lap Mot' }]);
  const storage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  const byId = {};
  const winListeners = {};
  const docListeners = {};
  const intervals = [];
  const clock = { now: opts.now || 1795000000000 };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(clock.now); else super(...args); }
    static now() { return clock.now; }
  }
  const document = {
    readyState: 'complete', hidden: false,
    body: makeElement('body'), documentElement: makeElement('html'),
    getElementById: (id) => { if (!byId[id]) byId[id] = makeElement('div', id); return byId[id]; },
    querySelector: () => null, querySelectorAll: () => [],
    createElement: (tag) => makeElement(tag), createTextNode: (t) => ({ textContent: t }),
    addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener() {}, dispatchEvent: () => true, activeElement: null
  };
  const win = {
    localStorage: storage, sessionStorage: storage, document,
    console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout: () => 0, clearTimeout() {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval() {},
    addEventListener: (type, fn) => { (winListeners[type] = winListeners[type] || []).push(fn); },
    removeEventListener() {},
    dispatchEvent: (ev) => { (winListeners[ev.type] || []).forEach(fn => fn(ev)); return true; },
    confirm: () => true, alert() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    Event: function (type) { this.type = type; },
    CustomEvent: function (type, p) { this.type = type; this.detail = p ? p.detail : null; },
    requestAnimationFrame: () => 0,
    MutationObserver: function () { return { observe() {}, disconnect() {} }; },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    innerWidth: 390, innerHeight: 844,
    location: { href: 'http://localhost/index.html' }
  };
  const csmCalls = { pullBoard: 0, readSeats: 0 };
  const sandbox = {
    window: win, document, localStorage: storage, sessionStorage: storage,
    console: win.console, setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
    setInterval: win.setInterval, clearInterval: win.clearInterval,
    Event: win.Event, CustomEvent: win.CustomEvent, MutationObserver: win.MutationObserver,
    getComputedStyle: win.getComputedStyle, requestAnimationFrame: win.requestAnimationFrame,
    Date: FakeDate
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  ['js/month_calendar.js', 'js/event_board.js'].forEach(rel => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), sandbox, { filename: rel });
  });
  // CloudSyncManager giả: pullPublicEventBoard ghi bảng "trên Cloud" vào máy
  // giống bản thật (ghi khoá + phát ts:data-changed chỉ mang khoá bảng).
  const cloud = { board: opts.cloudBoard || OLD_BOARD, fail: false };
  win.CloudSyncManager = {
    pullPublicEventBoard: async () => {
      csmCalls.pullBoard++;
      if (cloud.fail) return { success: false, error: 'Failed to fetch' };
      const next = JSON.stringify(cloud.board);
      if (store[BOARD_KEY] === next) return { success: true, changed: false };
      store[BOARD_KEY] = next;
      win.dispatchEvent(new win.CustomEvent('ts:data-changed', { detail: { keys: [BOARD_KEY] } }));
      return { success: true, changed: true };
    },
    readEventSeats: async () => { csmCalls.readSeats++; return { success: true, seats: {}, uid: 'uid_gia_lap' }; }
  };
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'student.js'), 'utf8'), sandbox, { filename: 'student.js' });
  return {
    store, cloud, csmCalls, clock, document, win, intervals,
    listHtml: () => byId['ev-list'] ? byId['ev-list'].innerHTML : '',
    fireDoc: (type) => (docListeners[type] || []).forEach(fn => fn({ type })),
    fireWin: (type, ev) => (winListeners[type] || []).forEach(fn => fn(Object.assign({ type }, ev || {})))
  };
}

async function runStudentPortalTests() {
  console.log('\n--- NHÓM F2: tab sinh viên mở lâu / bfcache kéo lại bảng sự kiện ---');

  await runTest('F2.1: Quay lại tab (visibilitychange) → kéo lại bảng, sự kiện đã xoá biến mất', async () => {
    const s = bootStudent();
    await flush();
    ok(/Su kien X/.test(s.listHtml()) && /Su kien Y/.test(s.listHtml()), 'ban đầu hiện cả X và Y');
    s.cloud.board = { evt_y: OLD_BOARD.evt_y }; // cán bộ xoá X
    s.clock.now += 5 * 60000; // sinh viên quay lại sau 5 phút
    s.document.hidden = false;
    s.fireDoc('visibilitychange');
    await flush();
    ok(s.csmCalls.pullBoard >= 1, 'phải gọi pullPublicEventBoard');
    ok(!/Su kien X/.test(s.listHtml()), 'thẻ sự kiện đã xoá phải biến mất');
    ok(/Su kien Y/.test(s.listHtml()), 'sự kiện còn sống vẫn hiện');
  });

  await runTest('F2.2: Trang khôi phục từ bfcache (pageshow persisted) → kéo lại bảng', async () => {
    const s = bootStudent();
    await flush();
    s.cloud.board = { evt_y: OLD_BOARD.evt_y };
    s.clock.now += 5 * 60000;
    s.fireWin('pageshow', { persisted: true });
    await flush();
    ok(s.csmCalls.pullBoard >= 1, 'pageshow persisted phải kéo lại');
    ok(!/Su kien X/.test(s.listHtml()), 'thẻ đã xoá phải biến mất');
  });

  await runTest('F2.3: Bộ hẹn giờ có sẵn cũng kéo lại bảng (thưa hơn), kể cả khi bảng đang rỗng', async () => {
    const s = bootStudent({ board: {} });
    await flush();
    const timer = s.intervals.find(t => t.ms === 60000);
    ok(timer, 'phải có bộ hẹn giờ 60 giây của bảng sự kiện');
    s.cloud.board = { evt_y: OLD_BOARD.evt_y }; // cán bộ mở sự kiện mới
    s.clock.now += 10 * 60000;
    timer.fn();
    await flush();
    ok(s.csmCalls.pullBoard >= 1, 'bộ hẹn giờ phải kéo bảng');
    ok(/Su kien Y/.test(s.listHtml()), 'sự kiện mới phải hiện mà không cần tải lại trang');
  });

  await runTest('F2.4: Kéo dồn dập bị giới hạn (không spam Firebase)', async () => {
    const s = bootStudent();
    await flush();
    s.clock.now += 5 * 60000;
    s.fireDoc('visibilitychange');
    await flush();
    const first = s.csmCalls.pullBoard;
    s.clock.now += 1000;
    s.fireDoc('visibilitychange');
    s.fireWin('pageshow', { persisted: true });
    await flush();
    ok(s.csmCalls.pullBoard === first, 'trong vòng giới hạn không được kéo thêm: ' + s.csmCalls.pullBoard);
  });

  await runTest('F2.5: Kéo lỗi → giữ nguyên bảng đang hiện', async () => {
    const s = bootStudent();
    await flush();
    s.cloud.fail = true;
    s.clock.now += 5 * 60000;
    s.fireDoc('visibilitychange');
    await flush();
    ok(/Su kien X/.test(s.listHtml()) && /Su kien Y/.test(s.listHtml()), 'lỗi mạng không được xoá bảng');
  });

  await runTest('F2.6: Bảng mới về (ts:data-changed) và không rỗng → đọc lại số chỗ', async () => {
    const s = bootStudent({ board: {} });
    await flush();
    const before = s.csmCalls.readSeats;
    s.store[BOARD_KEY] = JSON.stringify({ evt_y: OLD_BOARD.evt_y });
    s.fireWin('ts:data-changed', { detail: { keys: [BOARD_KEY] } });
    await flush();
    ok(s.csmCalls.readSeats > before, 'phải đọc số chỗ cho bảng vừa về');
  });
}

// ============================================================================
// NHÓM E2 — js/admin.js: đẩy lại / cảnh báo thay đổi treo, lỗi nhánh công khai
// ============================================================================
async function runAdminTests() {
  console.log('\n--- NHÓM E2: admin.js không im lặng với thay đổi treo ---');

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
  const toasts = [];
  function mockEl(id, tag) {
    const e = {
      id: id || '', tagName: String(tag || 'div').toUpperCase(), style: {}, className: '',
      classList: {
        _c: new Set(),
        add(c) { this._c.add(c); }, remove(c) { this._c.delete(c); }, contains(c) { return this._c.has(c); },
        toggle(c, f) { if (f === undefined) f = !this._c.has(c); if (f) this._c.add(c); else this._c.delete(c); return f; }
      },
      value: '', textContent: '', innerHTML: '', checked: false, disabled: false, listeners: {},
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      dispatchEvent(ev) { (this.listeners[ev.type || ev] || []).forEach(fn => fn(ev)); },
      appendChild(c) { return c; }, removeChild(c) { return c; }, remove() {},
      querySelector() { return null; }, querySelectorAll() { return []; }, closest() { return null; },
      setAttribute() {}, removeAttribute() {}, getAttribute() { return null; }, hasAttribute() { return false; },
      focus() {}, scrollIntoView() {}, click() {}
    };
    if (id) els[id] = e;
    return e;
  }
  const winListeners = {};
  global.localStorage = LS;
  global.sessionStorage = SS;
  global.confirm = () => true;
  global.prompt = (m, d) => d;
  global.alert = () => {};
  global.Blob = class { constructor() { this.size = 0; } };
  global.URL = Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL() {} });
  global.Event = class { constructor(t) { this.type = t; } };
  global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } };
  global.FileReader = class { readAsText() {} };
  global.setInterval = () => 1;
  global.clearInterval = () => {};
  global.window = {
    __TVTS_AUTH_TEST__: true,
    addEventListener: (t, fn) => { (winListeners[t] = winListeners[t] || []).push(fn); },
    dispatchEvent: () => {},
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
    createElement: (t) => { const e = mockEl('', t); toasts.push(e); return e; },
    addEventListener: () => {}
  };
  LS.setItem(STUDENTS_KEY, JSON.stringify([{
    id: 's_1', studentId: '9920001', fullName: 'CTV Gia Lap Mot', role: 'old',
    availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [] }
  }]));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 11, year: 2026 }));
  LS.setItem('ts_scheduler_admin_users', JSON.stringify([{ id: 'u1', username: 'admin', fullName: 'Can Bo Gia Lap', role: 'admin' }]));
  SS.setItem('ts_admin_authenticated', 'true');
  SS.setItem('ts_admin_user_data', JSON.stringify({ id: 'u1', username: 'admin', fullName: 'Can Bo Gia Lap', role: 'admin' }));

  const rawWarn = console.warn;
  console.warn = (...args) => {
    if (typeof args[0] === 'string' && args[0].startsWith('[confirmDangerAction]')) return;
    rawWarn(...args);
  };
  require(path.join(ROOT, 'js', 'month_calendar.js'));
  require(path.join(ROOT, 'js', 'scheduler.js'));
  require(path.join(ROOT, 'js', 'common.js'));
  require(path.join(ROOT, 'js', 'audit.js'));
  require(path.join(ROOT, 'js', 'store.js'));
  eval(fs.readFileSync(path.join(ROOT, 'js', 'event_board.js'), 'utf8'));
  eval(fs.readFileSync(path.join(ROOT, 'js', 'payroll_events.js'), 'utf8'));
  eval(fs.readFileSync(path.join(ROOT, 'js', 'web_backup.js'), 'utf8'));
  eval(fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8'));

  const shownToasts = () => toasts
    .filter(e => /\btoast\b/.test(e.className || ''))
    .map(e => ({ type: String(e.className).replace(/^toast\s*/, ''), text: e.innerHTML }));

  function installCloud(cfg, pushResult) {
    const calls = [];
    global.window.CloudSyncManager = {
      getConfig: () => Object.assign({}, cfg),
      markLocalDirty: () => { calls.push('markLocalDirty'); return true; },
      pushToCloud: () => { calls.push('pushToCloud'); return Promise.resolve(pushResult || { success: true }); },
      triggerAutoPush: () => { calls.push('triggerAutoPush'); }
    };
    return calls;
  }

  const fireAutoPull = (detail) => (winListeners['ts:cloud-auto-pull'] || [])
    .forEach(fn => fn({ type: 'ts:cloud-auto-pull', detail }));

  await runTest('E2.1: admin.js lắng nghe ts:cloud-auto-pull', async () => {
    ok((winListeners['ts:cloud-auto-pull'] || []).length > 0, 'phải gắn listener ts:cloud-auto-pull');
  });

  await runTest('E2.2: Lượt kéo bị bỏ qua + Cloud bật + máy đã từng đồng bộ → cảnh báo và tự đẩy lại ĐÚNG MỘT lần', async () => {
    toasts.length = 0;
    const calls = installCloud({ enabled: true, databaseUrl: DB_URL, lastCloudUpdatedAt: 1795000000000, localUpdatedAt: 1795000000500 });
    const detail = {
      result: { success: true, skipped: true, conflict: true },
      pending: { localDirty: true, publicPending: false }
    };
    fireAutoPull(detail);
    await flush();
    ok(calls.filter(c => c === 'pushToCloud').length === 1, 'phải thử đẩy lại một lần: ' + JSON.stringify(calls));
    const warn = shownToasts().find(t => t.type === 'warning' && /CHƯA đẩy/.test(t.text));
    ok(warn, 'phải có cảnh báo thay đổi chưa đẩy: ' + JSON.stringify(shownToasts()));
    fireAutoPull(detail);
    await flush();
    ok(calls.filter(c => c === 'pushToCloud').length === 1, 'không được đẩy lại lần thứ hai');
  });

  await runTest('E2.3: pushCloudWithWarning — riêng tư OK nhưng nhánh công khai lỗi → cảnh báo trang sinh viên CHƯA cập nhật', async () => {
    toasts.length = 0;
    LS.setItem(EVENTS_KEY, JSON.stringify([Object.assign({ createdAt: 1 }, liveEvent('evt_canh_bao'))]));
    installCloud({ enabled: true, databaseUrl: DB_URL },
      { success: true, publicResult: { success: false, error: 'Failed to fetch' } });
    const res = await window.adminDeleteEvent('evt_canh_bao');
    ok(res === true, 'xoá được');
    await flush();
    const warn = shownToasts().find(t => t.type === 'warning' && /trang sinh viên/i.test(t.text) && /Failed to fetch/.test(t.text));
    ok(warn, 'phải cảnh báo nhánh công khai lỗi: ' + JSON.stringify(shownToasts()));
  });

  await runTest('E2.4: Đăng nhập Google sau khi resume đã đẩy lại thay đổi treo (E2.2) → lượt kéo bị bỏ qua KHÔNG đẩy lần 2, không cảnh báo lần 2', async () => {
    // E2.2 đã chạy resumePendingCloudSync (cảnh báo + đẩy lại một lần) trong
    // cùng trang — đúng như authenticateSuccess → unlockAdminDashboard làm
    // khi đăng nhập Google ở tab mới. Giờ lượt kéo của chính handler đăng
    // nhập cũng bị bỏ qua vì máy còn dirty.
    toasts.length = 0;
    const calls = installCloud({
      enabled: true, databaseUrl: DB_URL, apiKey: 'khoa-gia-lap',
      lastCloudUpdatedAt: 1795000000000, localUpdatedAt: 1795000000500
    });
    const csm = global.window.CloudSyncManager;
    csm.signInWithGoogle = async () => ({ success: true, user: { uid: 'uid_gia_lap', email: 'can-bo@example.invalid' } });
    csm.getCurrentAuthUser = () => null;
    csm.checkStaffAccess = async () => ({ success: true, allowed: true, via: 'uid' });
    csm.pullFromCloud = async () => { calls.push('pullFromCloud'); return { success: true, skipped: true, conflict: true }; };
    const btn = els['btn-admin-google-login'];
    ok(btn && (btn.listeners.click || []).length > 0, 'nút đăng nhập Google phải có listener');
    await Promise.all(btn.listeners.click.map(fn => fn({ type: 'click', preventDefault() {} })));
    await flush();
    ok(calls.includes('pullFromCloud'), 'handler đăng nhập phải kéo Cloud: ' + JSON.stringify(calls));
    ok(calls.filter(c => c === 'pushToCloud').length === 0,
      'không được đẩy lại lần thứ hai: ' + JSON.stringify(calls));
    const dupWarn = shownToasts().filter(t => t.type === 'warning' && /CHƯA đẩy/.test(t.text));
    ok(dupWarn.length === 0, 'không được cảnh báo thay đổi treo lần thứ hai: ' + JSON.stringify(shownToasts()));
  });
}

(async () => {
  console.log('\n╔════════════════════════════════════════════════════════════════╗');
  console.log('║  SUITE: ĐỒNG BỘ SỰ KIỆN — RIÊNG TƯ, XOÁ HẾT, XUNG ĐỘT, ĐẨY TREO  ║');
  console.log('╚════════════════════════════════════════════════════════════════╝');
  await runPrivacyTests();
  await runLastEventTests();
  await runConflictTests();
  await runPublicRetryTests();
  await runAutoPullSignalTests();
  await runStudentCloudTests();
  await runStudentPortalTests();
  await runAdminTests();
  console.log(`\n${passed}/${total} TESTS ĐẠT CHUẨN`);
  process.exit(passed === total ? 0 : 1);
})();
