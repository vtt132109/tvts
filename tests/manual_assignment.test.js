/**
 * ============================================================================
 * AUTOMATED TEST SUITE: GÁN CA THỦ CÔNG & XẾP TỰ ĐỘNG PHẢI "NÉ" CA GÁN TAY
 * ============================================================================
 * Bối cảnh: Ban Điều Hành báo "không gán được thủ công" và "xếp tự động xoá
 * mất ca đã gán tay". Bộ test này khoá lại 6 hành vi:
 *
 * 1. Bấm vào ô ca trống -> chọn CTV -> lưu: ô ca có người, lịch được ghi.
 * 2. Sổ tay gán ca lưu THEO THÁNG ('YYYY-MM'), không còn khoá phẳng theo tuần.
 * 3. Chạy xếp lịch tự động -> ca gán tay KHÔNG bị ghi đè (kể cả trái vai trò,
 *    chưa đăng ký rảnh).
 * 4. Ca gán tay của tháng khác KHÔNG bị áp sang tháng đang xem.
 * 5. Chọn "-- Để trống --" thì xoá người ở ô đó, và vẫn trống sau khi auto.
 * 6. Tháng chưa có lịch vẫn vẽ đủ 40 ô bấm được (không cần nút "xếp thủ công"
 *    riêng) và nút đó đã bị gỡ khỏi giao diện.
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
  confirm: global.confirm, prompt: global.prompt, alert: global.alert,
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

// 2. Dữ liệu mẫu + phiên đăng nhập ------------------------------------------
const STUDENTS = [
  {
    id: 's_1', studentId: '2102001', fullName: 'Nguyen Van A', role: 'old',
    availableShifts: ['T2_S'],
    monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: [], 4: [] }
  },
  {
    id: 's_2', studentId: '2211005', fullName: 'Tran Thi B', role: 'new',
    availableShifts: ['T2_S'],
    monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] }
  }
];

function seed() {
  LS.clear();
  SS.clear();
  LS.setItem('ts_scheduler_students', JSON.stringify(STUDENTS));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 10, year: 2026 }));
  LS.setItem('ts_scheduler_admin_users', JSON.stringify([
    { id: 'u1', username: 'admin', fullName: 'TB', role: 'admin', password: 'x', pin: '1234' }
  ]));
  SS.setItem('ts_admin_authenticated', 'true');
  SS.setItem('ts_admin_user_data', JSON.stringify({ id: 'u1', username: 'admin', fullName: 'TB', role: 'admin' }));
}

// 3. Nạp mã nguồn thật ------------------------------------------------------
// Phải seed TRƯỚC khi nạp admin.js: lúc nạp, admin.js kiểm tra phiên đăng nhập
// và chỉ khi đã đăng nhập mới bind sự kiện cho nút "Xác Nhận Thay Đổi".
seed();

require(path.join(ROOT, 'js', 'month_calendar.js'));
require(path.join(ROOT, 'js', 'scheduler.js'));
require(path.join(ROOT, 'js', 'common.js'));
require(path.join(ROOT, 'js', 'audit.js'));
require(path.join(ROOT, 'js', 'store.js'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'payroll_events.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'web_backup.js'), 'utf8'));
eval(fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8'));

const H = global.window.adminTestHelper;
assert.ok(H, 'admin.js phải export window.adminTestHelper');

// 4. Test runner ------------------------------------------------------------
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

/** Đọc ô ca trong lịch tháng đã lưu. */
function savedSlot(weekNum, shiftId) {
  const sched = JSON.parse(LS.getItem('ts_scheduler_month_result') || 'null');
  if (!sched) return null;
  return sched.weeks[weekNum - 1].scheduleTable[shiftId] || null;
}

function manualMap() {
  return JSON.parse(LS.getItem('ts_scheduler_manual_slots') || '{}');
}

/** Gán tay qua đúng luồng giao diện: mở modal -> chọn người -> bấm lưu.
 * studentRef: id HOẶC mã sinh viên (tự quy ra chỉ số option hiện hành). */
function assignViaUi(shiftId, role, weekNum, studentRef) {
  global.window.adminOpenReassignModal(shiftId, role, weekNum);
  const sel = els['modal-candidate-select'];
  const modalData = H.getState().reassignModalData || {};
  const candidates = modalData.candidates || [];

  let value = '';
  if (studentRef !== undefined && studentRef !== null && studentRef !== '') {
    const idx = candidates.findIndex(s => s && (s.id === studentRef || s.studentId === studentRef));
    value = idx >= 0 ? String(idx) : String(studentRef);
  }
  sel.value = value;
  els['btn-save-modal'].click();
}

console.log('================================================================');
console.log('✍️  BẮT ĐẦU KIỂM THỬ - GÁN CA THỦ CÔNG & XẾP TỰ ĐỘNG PHẢI NÉ');
console.log('================================================================\n');

// ============================================================================
// GROUP 1: GÁN TAY QUA GIAO DIỆN
// ============================================================================
runTest('Gán tay: mở modal từ ô ca trống, chọn CTV, lưu -> ô ca có người', () => {
  seed();
  H.loadData();
  assert.strictEqual(H.getState().monthSchedule, null, 'Ban đầu chưa có lịch tháng');

  assignViaUi('T2_S', 'old', 1, 's_1');

  const slot = savedSlot(1, 'T2_S');
  assert.ok(slot, 'Phải tạo được ô ca T2_S tuần 1');
  assert.strictEqual(slot.oldMember && slot.oldMember.fullName, 'Nguyen Van A');
  assert.strictEqual(slot.status, 'partial', 'Chỉ có 1 người -> Thiếu 1 bạn');
  assert.strictEqual(slot.manuallyEdited, true, 'Ô ca phải được đánh dấu là gán tay');
});

runTest('Gán tay: chọn "-- Để trống --" thì xoá người khỏi ô ca', () => {
  seed();
  H.loadData();
  assignViaUi('T2_S', 'old', 1, 's_1');
  assert.ok(savedSlot(1, 'T2_S').oldMember, 'Bước 1: phải gán được');

  assignViaUi('T2_S', 'old', 1, '');
  assert.strictEqual(savedSlot(1, 'T2_S').oldMember, null, 'Chọn để trống phải xoá người');
});

runTest('Gán ca: nhãn rảnh phải theo TUẦN, không dùng danh sách gộp 4 tuần', () => {
  seed();
  const students = JSON.parse(LS.getItem('ts_scheduler_students'));
  // s_1 rảnh T6_C ở tuần 2 nhưng KHÔNG rảnh ở tuần 1.
  students[0].monthlyAvailableShifts = { 1: ['T2_S'], 2: ['T6_C'], 3: [], 4: [] };
  students[0].availableShifts = ['T2_S', 'T6_C'];
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  H.loadData();

  global.window.adminOpenReassignModal('T6_C', 'old', 1);
  const week1Option = els['modal-candidate-select'].innerHTML
    .split('<option')
    .find(o => o.includes('2102001'));
  assert.ok(week1Option && week1Option.includes('Không đăng ký rảnh tuần này'),
    'Tuần 1 phải báo không đăng ký, thực tế: ' + week1Option);

  global.window.adminOpenReassignModal('T6_C', 'old', 2);
  const week2Option = els['modal-candidate-select'].innerHTML
    .split('<option')
    .find(o => o.includes('2102001'));
  assert.ok(week2Option && week2Option.includes('Có rảnh ca này'),
    'Tuần 2 phải báo có rảnh, thực tế: ' + week2Option);
});

runTest('Gán tay: sổ tay lưu theo THÁNG, không phải khoá phẳng theo tuần', () => {
  seed();
  H.loadData();
  assignViaUi('T2_S', 'old', 1, 's_1');

  const map = manualMap();
  assert.ok(map['2026-10'], 'Phải có nhánh tháng 2026-10, thực tế: ' + JSON.stringify(map));
  assert.ok(map['2026-10']['1']['T2_S'], 'Phải có bản ghi tuần 1 / ca T2_S');
  assert.strictEqual(map['2026-10']['1']['T2_S'].oldId, 's_1');
});

runTest('Chọn người: mỗi ứng viên hiển thị số ca đã xếp trong tháng', () => {
  seed();
  H.loadData();
  assignViaUi('T2_S', 'old', 1, 's_1');
  assignViaUi('T3_S', 'old', 1, 's_1');

  global.window.adminOpenReassignModal('T4_S', 'old', 1);
  const html = els['modal-candidate-select'].innerHTML;

  assert.ok(/Nguyen Van A \(2102001\).*?2 ca tháng này/.test(html),
    'Nguyen Van A phải hiển thị 2 ca tháng này, thực tế: ' + html);
  assert.ok(/Tran Thi B \(2211005\).*?0 ca tháng này/.test(html),
    'Tran Thi B phải hiển thị 0 ca tháng này, thực tế: ' + html);
  assert.ok(!/undefined ca tháng này/.test(html), 'Không được hiển thị undefined');
});

// ============================================================================
// GROUP 2: XẾP TỰ ĐỘNG PHẢI "NÉ" CA GÁN TAY
// ============================================================================
runTest('Xếp tự động: KHÔNG ghi đè ca đã gán tay (đúng vai trò, có đăng ký rảnh)', () => {
  seed();
  H.loadData();
  assignViaUi('T2_S', 'old', 1, 's_1');
  assignViaUi('T2_S', 'new', 1, 's_2');

  H.runFullSchedule();

  const slot = savedSlot(1, 'T2_S');
  assert.strictEqual(slot.oldMember.fullName, 'Nguyen Van A', 'Vị trí Chính Thức phải giữ nguyên');
  assert.strictEqual(slot.newMember.fullName, 'Tran Thi B', 'Vị trí Tập Sự phải giữ nguyên');
  assert.strictEqual(slot.status, 'full');
});

runTest('Xếp tự động: giữ cả ca gán TRÁI vai trò / người chưa đăng ký rảnh', () => {
  seed();
  H.loadData();
  // s_2 là Tập Sự nhưng gán vào vị trí Chính Thức ở tuần 2 (tuần này s_2 không đăng ký rảnh)
  assignViaUi('T3_C', 'old', 2, 's_2');
  assert.strictEqual(savedSlot(2, 'T3_C').oldMember.fullName, 'Tran Thi B', 'Bước 1: phải gán được');

  H.runFullSchedule();

  const slot = savedSlot(2, 'T3_C');
  assert.strictEqual(slot.oldMember && slot.oldMember.fullName, 'Tran Thi B',
    'Quyết định gán tay không được bị xếp tự động xoá');
});

runTest('Xếp tự động: ca gán tay đã chọn "Để trống" vẫn trống sau khi auto', () => {
  seed();
  H.loadData();
  assignViaUi('T2_S', 'old', 1, 's_1');
  assignViaUi('T2_S', 'old', 1, '');

  H.runFullSchedule();

  const slot = savedSlot(1, 'T2_S');
  assert.strictEqual(slot.oldMember, null, 'Auto không được tự điền lại người vào ô đã xoá tay');
});

runTest('Xếp tự động: ca gán tay của THÁNG KHÁC không bị áp sang tháng này', () => {
  seed();
  H.loadData();

  // Ghi tay cho tháng 10
  H.recordManualSlot(1, 'T2_S', {
    oldMember: { id: 's_1', fullName: 'Nguyen Van A' },
    newMember: null
  }, 10, 2026);

  // Lịch tháng 11 (rỗng) — không được dính người của tháng 10
  const novSchedule = {
    month: 11, year: 2026,
    weeks: [{
      weekNumber: 1,
      scheduleTable: {
        T2_S: { shiftId: 'T2_S', shiftInfo: { dayName: 'Thứ Hai' }, oldMember: null, newMember: null, status: 'empty' }
      }
    }]
  };
  const resNov = H.reapplyManualSlots(novSchedule);
  assert.strictEqual(resNov.applied, 0, 'Không được áp ca gán tay của tháng 10 sang tháng 11');
  assert.strictEqual(novSchedule.weeks[0].scheduleTable.T2_S.oldMember, null);

  // Cùng lịch nhưng là tháng 10 -> phải áp
  const octSchedule = JSON.parse(JSON.stringify(novSchedule));
  octSchedule.month = 10;
  const resOct = H.reapplyManualSlots(octSchedule);
  assert.strictEqual(resOct.applied, 1, 'Đúng tháng thì phải áp lại');
  assert.strictEqual(octSchedule.weeks[0].scheduleTable.T2_S.oldMember.fullName, 'Nguyen Van A');
});

runTest('Xếp tự động: ca manuallyEdited kéo từ Cloud vẫn giữ dù sổ tay máy này trống', () => {
  seed();
  H.loadData();
  H.runFullSchedule();

  const students = H.getState().students;
  const s1 = students.find(s => s.id === 's_1');
  const sched = H.getState().monthSchedule;
  assert.ok(sched && sched.weeks && sched.weeks[0], 'Phải có lịch tháng để mô phỏng');

  const slot = sched.weeks[0].scheduleTable['T2_S'];
  slot.oldMember = s1;
  slot.newMember = null;
  slot.status = 'partial';
  slot.manuallyEdited = true;

  // Mô phỏng lịch vừa kéo từ Cloud: có cờ manuallyEdited nhưng máy này chưa
  // có sổ tay gán ca (localStorage trống).
  LS.setItem('ts_scheduler_month_result', JSON.stringify(sched));
  LS.setItem('ts_scheduler_manual_slots', JSON.stringify({}));
  H.loadData();
  H.runFullSchedule();

  const after = H.getState().monthSchedule.weeks[0].scheduleTable['T2_S'];
  assert.strictEqual(after.oldMember && after.oldMember.id, 's_1',
    'Ca gán tay trong lịch Cloud phải được giữ khi xếp tự động');
  const map = manualMap();
  assert.ok(map['2026-10'] && map['2026-10']['1'] && map['2026-10']['1']['T2_S'],
    'Sổ tay phải được dựng lại từ cờ manuallyEdited của lịch Cloud');
});

runTest('Sổ tay: dữ liệu cũ (khoá phẳng theo tuần) vẫn được áp dụng', () => {
  seed();
  H.loadData();
  // Định dạng cũ: { "1": { "T2_S": {...} } }
  LS.setItem('ts_scheduler_manual_slots', JSON.stringify({
    1: { T2_S: { oldId: 's_1', newId: null, at: Date.now() } }
  }));

  const sched = {
    month: 10, year: 2026,
    weeks: [{
      weekNumber: 1,
      scheduleTable: {
        T2_S: { shiftId: 'T2_S', shiftInfo: {}, oldMember: null, newMember: null, status: 'empty' }
      }
    }]
  };
  const res = H.reapplyManualSlots(sched);
  assert.strictEqual(res.applied, 1, 'Phải đọc được định dạng cũ để không mất ca đã gán');
  assert.strictEqual(sched.weeks[0].scheduleTable.T2_S.oldMember.id, 's_1');
});

runTest('Sổ tay: CTV đã bị xoá khỏi danh sách thì bỏ qua và báo cảnh báo', () => {
  seed();
  H.loadData();
  LS.setItem('ts_scheduler_manual_slots', JSON.stringify({
    '2026-10': { 1: { T2_S: { oldId: 's_khong_ton_tai', newId: null, at: Date.now() } } }
  }));

  const sched = {
    month: 10, year: 2026,
    weeks: [{
      weekNumber: 1,
      scheduleTable: {
        T2_S: { shiftId: 'T2_S', shiftInfo: {}, oldMember: null, newMember: null, status: 'empty' }
      }
    }]
  };
  const res = H.reapplyManualSlots(sched);
  assert.strictEqual(res.applied, 0, 'Không được gán người không còn tồn tại');
  assert.ok(res.skipped.length > 0, 'Phải ghi nhận lý do bỏ qua');
  assert.strictEqual(sched.weeks[0].scheduleTable.T2_S.oldMember, null);
});

runTest('Gán tay: KHÔNG mở hộp thoại confirm, không thể bị "chặn hộp thoại" làm mất thao tác', () => {
  seed();
  H.loadData();

  // Giả lập trình duyệt đã chặn hộp thoại: confirm() luôn trả về false.
  // Nếu code còn dùng confirm, thao tác gán sẽ bị huỷ âm thầm -> test fail.
  let confirmCalls = 0;
  const originalConfirm = global.window.confirm;
  global.window.confirm = () => { confirmCalls++; return false; };
  global.confirm = global.window.confirm;

  try {
    // s_2 chưa đăng ký rảnh tuần 2 và trái vai trò => trước đây sẽ bật confirm
    assignViaUi('T3_C', 'old', 2, 's_2');
  } finally {
    global.window.confirm = originalConfirm;
    global.confirm = originalConfirm;
  }

  assert.strictEqual(confirmCalls, 0, 'Không được gọi confirm() khi gán ca');
  const slot = savedSlot(2, 'T3_C');
  assert.ok(slot && slot.oldMember, 'Dù có cảnh báo, ca vẫn phải được gán');
  assert.strictEqual(slot.oldMember.fullName, 'Tran Thi B');
});

/**
 * Dựng tình huống máy CHỈ có "lịch 1 tuần" kiểu cũ (ts_scheduler_schedule_result)
 * và CHƯA có lịch tháng — đúng trạng thái của máy đã dùng bản cũ trước đây.
 * Trong đó ca T3_C đã có người xếp từ trước.
 */
function seedLegacyWeekSchedule() {
  seed();
  const table = {};
  ['T2', 'T3', 'T4', 'T5', 'T6'].forEach(d => {
    ['S', 'C'].forEach(p => {
      const id = `${d}_${p}`;
      table[id] = {
        shiftId: id,
        shiftInfo: { id, dayKey: d, dayName: `Thứ ${d.slice(1)}`, period: p === 'S' ? 'Sáng' : 'Chiều', time: '' },
        oldMember: null,
        newMember: null,
        status: 'empty'
      };
    });
  });
  table['T3_C'].oldMember = { id: 's_1', studentId: '2102001', fullName: 'Nguyen Van A', role: 'old' };
  table['T3_C'].status = 'partial';
  LS.setItem('ts_scheduler_schedule_result', JSON.stringify({ scheduleTable: table, stats: {} }));
  LS.removeItem('ts_scheduler_month_result');
  LS.removeItem('ts_scheduler_manual_slots');
}

runTest('Máy chỉ có lịch 1 TUẦN cũ: gán tay phải tạo lịch THÁNG, lưu được và lưới tháng hiện tên', () => {
  seedLegacyWeekSchedule();
  H.loadData();
  assert.strictEqual(H.getState().monthSchedule, null, 'Ban đầu chưa có lịch tháng');

  assignViaUi('T2_S', 'old', 1, 's_1');

  const after = H.getState();
  assert.ok(after.monthSchedule && after.monthSchedule.weeks.length === 4,
    'Phải tạo lịch THÁNG 4 tuần khi gán tay (không ghi vào object tuần rời)');

  const raw = LS.getItem('ts_scheduler_month_result');
  assert.notStrictEqual(raw, 'null', 'Không được ghi chuỗi "null" vào lịch tháng');
  assert.ok(raw && raw !== '', 'Phải có lịch tháng trong storage');

  const saved = JSON.parse(raw);
  assert.strictEqual(saved.weeks[0].scheduleTable['T2_S'].oldMember.fullName, 'Nguyen Van A',
    'Ca vừa gán phải nằm trong lịch THÁNG đã lưu');

  // Đây là triệu chứng người dùng thấy: lưới tháng (chế độ Toàn cảnh) vẫn trống
  H.renderMasterMonthGrid();
  const master = Object.values(els).find(e =>
    typeof e.innerHTML === 'string' && e.innerHTML.includes('master-week-section-4'));
  assert.ok(master, 'Phải render được lưới tháng');
  assert.ok(master.innerHTML.includes('Nguyen Van A'),
    'Lưới tháng phải hiển thị người vừa gán — nếu không thì "báo đã lưu mà không thấy gì"');
});

runTest('Tạo lịch tháng từ lịch tuần cũ: giữ nguyên ca đã xếp trước đó', () => {
  seedLegacyWeekSchedule();
  H.loadData();
  assignViaUi('T2_S', 'old', 1, 's_2');

  const saved = JSON.parse(LS.getItem('ts_scheduler_month_result'));
  assert.strictEqual(saved.weeks[0].scheduleTable['T3_C'].oldMember.fullName, 'Nguyen Van A',
    'Ca T3_C của lịch cũ phải được chuyển sang lịch tháng, không được mất');
});

// ============================================================================
// GROUP 2b: DỮ LIỆU CTV THIẾU `id` (nguồn Cloud cũ)
// ============================================================================
runTest('CTV thiếu id: loadData tự bổ sung id duy nhất', () => {
  seed();
  LS.setItem('ts_scheduler_students', JSON.stringify([
    { studentId: '22133001', fullName: 'Khong Co Id 1', role: 'old' },
    { studentId: '22133002', fullName: 'Khong Co Id 2', role: 'new' },
    { studentId: '22133001', fullName: 'Trung MSSV', role: 'new' }
  ]));
  H.loadData();

  const ids = H.getState().students.map(s => s.id);
  assert.strictEqual(ids.filter(Boolean).length, 3, 'Mọi CTV phải có id');
  assert.strictEqual(new Set(ids).size, 3, 'Id phải duy nhất');
});

runTest('CTV thiếu id: chọn người rồi lưu vẫn gán đúng, không bị hiểu là "để trống"', () => {
  seed();
  LS.setItem('ts_scheduler_students', JSON.stringify([
    { studentId: '22133001', fullName: 'Khong Co Id 1', role: 'old', availableShifts: ['T2_S'], monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] } },
    { studentId: '22133002', fullName: 'Khong Co Id 2', role: 'new', availableShifts: ['T2_S'], monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] } }
  ]));
  H.loadData();

  assignViaUi('T2_S', 'old', 1, '22133001');

  assert.strictEqual(savedSlot(1, 'T2_S').oldMember.fullName, 'Khong Co Id 1',
    'Phải gán được CTV thiếu id (trước đây value option là "undefined" nên thành để trống)');
});

runTest('CTV thiếu id: checkbox data-id trong bảng CTV hợp lệ (không rỗng, không trùng)', () => {
  seed();
  LS.setItem('ts_scheduler_students', JSON.stringify([
    { studentId: '22133001', fullName: 'Khong Co Id 1', role: 'old' },
    { studentId: '22133002', fullName: 'Khong Co Id 2', role: 'new' }
  ]));
  H.loadData();
  H.renderStudentTable();

  const table = Object.values(els).find(e =>
    typeof e.innerHTML === 'string' && e.innerHTML.includes('cb-student-row'));
  assert.ok(table, 'Phải render được bảng CTV');

  const ids = [...table.innerHTML.matchAll(/data-id="([^"]*)"/g)].map(m => m[1]);
  assert.strictEqual(ids.length, 2, 'Phải có 2 checkbox');
  assert.ok(ids.every(id => id && id !== 'undefined'),
    'data-id không được rỗng/undefined: ' + JSON.stringify(ids));
  assert.strictEqual(new Set(ids).size, 2, 'data-id phải duy nhất');

  // id đã chuẩn hoá phải được ghi lại xuống storage (Cloud/cổng SV cùng thấy)
  const stored = JSON.parse(LS.getItem('ts_scheduler_students'));
  assert.ok(stored.every(s => s.id), 'loadData phải lưu lại id đã chuẩn hoá vào localStorage');
});

runTest('Chọn option không hợp lệ KHÔNG được xoá ca đang có người', () => {
  seed();
  H.loadData();
  assignViaUi('T2_S', 'old', 1, 's_1');
  assert.ok(savedSlot(1, 'T2_S').oldMember, 'Bước 1: phải gán được');

  // Mô phỏng value rác (dữ liệu cũ / trình duyệt lạ)
  global.window.adminOpenReassignModal('T2_S', 'old', 1);
  els['modal-candidate-select'].value = '9999';
  els['btn-save-modal'].click();

  assert.strictEqual(savedSlot(1, 'T2_S').oldMember.fullName, 'Nguyen Van A',
    'Lựa chọn không xác định được thì phải bỏ qua, không được coi là "để trống"');
});

// ============================================================================
// GROUP 3: GIAO DIỆN — KHÔNG CÒN NÚT "XẾP THỦ CÔNG", LƯỚI LUÔN BẤM ĐƯỢC
// ============================================================================
runTest('Giao diện: tháng chưa có lịch vẫn vẽ đủ 40 ô bấm được để gán tay', () => {
  seed();
  H.loadData();
  assert.strictEqual(H.getState().monthSchedule, null, 'Chưa có lịch tháng');

  H.renderMasterMonthGrid();

  // Lưới tháng = container chứa đủ 4 khối tuần.
  const container = Object.values(els).find(e =>
    typeof e.innerHTML === 'string'
    && e.innerHTML.includes('master-week-section-4')
    && e.innerHTML.includes('adminOpenReassignModal'));
  assert.ok(container, 'Lưới tháng phải render các ô ca bấm được');

  // Mỗi ca có 2 ô nền + 1 ô thêm người thứ 3 + nút "➕ Thêm người":
  // 4 tuần × 10 ca × 4 = 160 điểm bấm.
  const calls = container.innerHTML.match(/adminOpenReassignModal\(/g) || [];
  assert.strictEqual(calls.length, 160, '4 tuần × 10 ca × 4 = 160 ô bấm được, thực tế: ' + calls.length);
  assert.ok((container.innerHTML.match(/➕ Thêm người/g) || []).length >= 40,
    'Mỗi ca phải có nút thêm người');
  assert.ok(container.innerHTML.includes('admin-blank-month-notice'),
    'Phải có dải nhắc "bấm vào ô ca để gán tay"');
  assert.ok(!container.innerHTML.includes('adminCreateBlankMonth'),
    'Không được còn nút tạo khung trống');
});

runTest('Giao diện: danh sách CTV rỗng thì hướng dẫn nhập CSV thay vì vẽ ô', () => {
  LS.clear();
  SS.clear();
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 10, year: 2026 }));
  H.loadData();
  assert.strictEqual(H.getState().students.length, 0, 'Đã xoá hết CTV');

  H.renderMasterMonthGrid();

  const container = Object.values(els).find(e => typeof e.innerHTML === 'string' && e.innerHTML.includes('Nhập Danh Sách CTV'));
  assert.ok(container, 'Phải hướng dẫn nhập danh sách CTV');
  assert.ok(!container.innerHTML.includes('adminOpenReassignModal'),
    'Không vẽ ô gán ca khi chưa có CTV nào');
});

runTest('Giao diện: nút "Xếp thủ công" đã bị gỡ khỏi admin.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  assert.ok(!/id="btn-admin-manual-schedule"/.test(html), 'Không được còn nút Xếp thủ công');
  assert.ok(!/adminCreateBlankMonth/.test(html), 'Không được còn tham chiếu hàm đã gỡ');
  assert.ok(!/XẾP THỦ CÔNG/i.test(html), 'Không được còn nhãn XẾP THỦ CÔNG');
});

runTest('Khởi tạo kỳ mới: sổ tay gán ca của tháng đó cũng bị xoá', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8');
  const block = src.match(/async function handleStartNewMonth\(\)[\s\S]*?\n  \}/);
  assert.ok(block, 'Thiếu handleStartNewMonth');
  assert.ok(/delete manualMap\[resetKey\]/.test(block[0]),
    'Sau khi xoá bảng phân công phải xoá sổ tay gán ca của tháng để auto không áp lại người cũ');
});

runTest('Trang Quản Lý Sinh Viên: hiển thị số CTV đã đăng ký ca tháng này', () => {
  seed();
  const students = [
    {
      id: 'reg_1', studentId: '2102001', fullName: 'CTV Một', role: 'new',
      monthlyAvailableShifts: {
        1: ['T2_S'], 2: [], 3: [], 4: []
      }
    },
    {
      id: 'reg_2', studentId: '2211005', fullName: 'CTV Hai', role: 'new',
      monthlyAvailableShifts: {
        1: ['T2_S', 'T3_S'], 2: ['T4_S'], 3: [], 4: []
      }
    }
  ];
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 10, year: 2026 }));
  LS.setItem('ts_scheduler_availability_month_v1', '2026-10');
  ['student-reg-count', 'student-reg-total', 'student-reg-month-label', 'student-reg-shifts']
    .forEach(id => mockEl(id));
  H.loadData();
  H.renderStudentRegistrationSummary();

  assert.strictEqual(els['student-reg-count'].textContent, '2', 'Phải đếm 2 CTV có ca rảnh');
  assert.strictEqual(els['student-reg-total'].textContent, '2', 'Tổng danh sách là 2 CTV');
  assert.strictEqual(els['student-reg-month-label'].textContent, '10/2026');
  assert.strictEqual(els['student-reg-shifts'].textContent, 'Tổng lượt ca rảnh: 4');

  // Dữ liệu ca rảnh của tháng khác không được tính cho tháng đang mở.
  LS.setItem('ts_scheduler_availability_month_v1', '2026-11');
  H.renderStudentRegistrationSummary();
  assert.strictEqual(els['student-reg-count'].textContent, '0', 'Không được đếm dữ liệu tháng khác');
  assert.ok(els['student-reg-shifts'].textContent.includes('Chưa có dữ liệu'),
    'Phải báo chưa có dữ liệu ca rảnh cho tháng này');
});

runTest('Cấu hình tháng 1 người/ca: mỗi ca 1 người, gán tay 1 người được giữ sau auto', () => {
  seed();
  const students = JSON.parse(LS.getItem('ts_scheduler_students'));
  students.forEach(s => {
    s.availableShifts = ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'];
    s.monthlyAvailableShifts = { 1: [...s.availableShifts], 2: [...s.availableShifts], 3: [...s.availableShifts], 4: [...s.availableShifts] };
  });
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 11, year: 2026 }));
  LS.setItem('ts_scheduler_availability_month_v1', '2026-11');
  LS.setItem('ts_scheduler_shift_capacity_v1', JSON.stringify({
    '2026-11': { peoplePerShift: 1 }
  }));
  H.loadData();
  H.runFullSchedule();

  const sched = H.getState().monthSchedule;
  Object.values(sched.weeks[0].scheduleTable).forEach(slot => {
    assert.strictEqual(slot.capacity, 1, 'Mọi ca phải là capacity 1');
    assert.strictEqual(slot.newMember, null, 'Ca 1 người không có vị trí thứ 2');
  });

  assignViaUi('T2_S', 'single', 1, 's_2');
  const slot = savedSlot(1, 'T2_S');
  assert.strictEqual(slot.oldMember && slot.oldMember.id, 's_2', 'Phải gán được người trực duy nhất');
  assert.strictEqual(slot.newMember, null);
  assert.strictEqual(slot.thirdMember, null);
  assert.strictEqual(slot.capacity, 1);
  assert.strictEqual(slot.status, 'full');

  H.runFullSchedule();
  const after = savedSlot(1, 'T2_S');
  assert.strictEqual(after.oldMember && after.oldMember.id, 's_2', 'Auto phải giữ ca 1 người đã gán tay');
});

runTest('Tháng 1 người/ca: vẫn gán tay thêm được người thứ 2 và thứ 3 cho đúng ca đó', () => {
  seed();
  const students = JSON.parse(LS.getItem('ts_scheduler_students'));
  students.forEach(s => {
    s.availableShifts = ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'];
    s.monthlyAvailableShifts = { 1: [...s.availableShifts], 2: [...s.availableShifts], 3: [...s.availableShifts], 4: [...s.availableShifts] };
  });
  students.push({
    id: 's_3', studentId: '2311007', fullName: 'Le Van C', role: 'new',
    availableShifts: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'],
    monthlyAvailableShifts: { 1: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'], 2: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'], 3: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'], 4: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'] }
  });
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 11, year: 2026 }));
  LS.setItem('ts_scheduler_availability_month_v1', '2026-11');
  LS.setItem('ts_scheduler_shift_capacity_v1', JSON.stringify({
    '2026-11': { peoplePerShift: 1 }
  }));
  H.loadData();
  H.runFullSchedule();

  const sched = H.getState().monthSchedule;
  Object.values(sched.weeks[0].scheduleTable).forEach(slot => {
    assert.strictEqual(slot.capacity, 1, 'Mọi ca phải là nền 1 người');
    assert.strictEqual(slot.newMember, null, 'Auto không được thêm người thứ 2');
    assert.strictEqual(slot.thirdMember, null, 'Auto không được thêm người thứ 3');
  });
  assert.ok(savedSlot(1, 'T2_S').oldMember, 'Auto phải xếp người trực chính cho T2_S');
  const mainId = savedSlot(1, 'T2_S').oldMember.id;
  const otherIds = ['s_1', 's_2', 's_3'].filter(id => id !== mainId);
  const extra2 = otherIds[0];
  const extra3 = otherIds[1];

  // Gán tay người thêm thứ 2 dù tháng cấu hình 1 người/ca.
  assignViaUi('T2_S', 'new', 1, extra2);
  let slot = savedSlot(1, 'T2_S');
  assert.strictEqual(slot.oldMember && slot.oldMember.id, mainId,
    'Thêm người thứ 2 không được thay người trực chính');
  assert.strictEqual(slot.newMember && slot.newMember.id, extra2, 'Phải gán được người thêm thứ 2');
  assert.strictEqual(slot.thirdMember, null);
  assert.strictEqual(slot.status, 'full', 'Có người chính là đủ, người thêm không đổi trạng thái');
  assert.strictEqual(slot.capacity, 1, 'Mức nền tháng vẫn là 1');

  // Gán tay người thêm thứ 3.
  assignViaUi('T2_S', 'third', 1, extra3);
  slot = savedSlot(1, 'T2_S');
  assert.strictEqual(slot.thirdMember && slot.thirdMember.id, extra3,
    'Phải gán được người thêm thứ 3');
  assert.strictEqual(slot.status, 'full');
  assert.strictEqual(slot.capacity, 1);

  const stats = H.getState().monthSchedule.weeks[0].studentStats;
  [mainId, extra2, extra3].forEach(id => {
    assert.ok(stats[id] && stats[id].assignedCount >= 1,
      `Người ${id} phải được tính vào thống kê/công bằng`);
  });

  const rec = manualMap()['2026-11']?.['1']?.['T2_S'];
  assert.ok(rec, 'Phải ghi sổ tay gán ca của tháng 11');
  assert.strictEqual(rec.oldId, mainId);
  assert.strictEqual(rec.newId, extra2);
  assert.strictEqual(rec.thirdId, extra3);

  H.runFullSchedule();
  const after = savedSlot(1, 'T2_S');
  assert.strictEqual(after.oldMember && after.oldMember.id, mainId, 'Auto phải giữ người chính');
  assert.strictEqual(after.newMember && after.newMember.id, extra2, 'Auto phải giữ người thêm thứ 2');
  assert.strictEqual(after.thirdMember && after.thirdMember.id, extra3, 'Auto phải giữ người thêm thứ 3');
});

runTest('Tháng 2 người/ca: vẫn gán tay thêm được người thứ 3, auto giữ nguyên', () => {
  seed();
  const students = JSON.parse(LS.getItem('ts_scheduler_students'));
  students.forEach(s => {
    s.availableShifts = ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'];
    s.monthlyAvailableShifts = { 1: [...s.availableShifts], 2: [...s.availableShifts], 3: [...s.availableShifts], 4: [...s.availableShifts] };
  });
  students.push({
    id: 's_3', studentId: '2311007', fullName: 'Le Van C', role: 'new',
    availableShifts: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'],
    monthlyAvailableShifts: { 1: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'], 2: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'], 3: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'], 4: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'] }
  });
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  LS.setItem('ts_scheduler_shift_capacity_v1', JSON.stringify({
    '2026-10': { peoplePerShift: 2 }
  }));
  H.loadData();
  H.runFullSchedule();

  const before = savedSlot(1, 'T2_S');
  assert.strictEqual(before.capacity, 2, 'Mức nền tháng 10 là 2 người');
  assert.ok(before.oldMember && before.newMember, 'Auto phải xếp đủ 2 người nền');
  assert.strictEqual(before.thirdMember, null, 'Auto không được điền người thứ 3');

  const used = [before.oldMember.id, before.newMember.id];
  const thirdId = ['s_1', 's_2', 's_3'].find(id => !used.includes(id));
  assignViaUi('T2_S', 'third', 1, thirdId);
  const afterAssign = savedSlot(1, 'T2_S');
  assert.strictEqual(afterAssign.thirdMember && afterAssign.thirdMember.id, thirdId,
    'Phải gán được người thứ 3');
  assert.strictEqual(afterAssign.status, 'full');
  assert.strictEqual(afterAssign.capacity, 2, 'Người thứ 3 là người thêm, không đổi mức nền');

  H.runFullSchedule();
  const afterAuto = savedSlot(1, 'T2_S');
  assert.strictEqual(afterAuto.thirdMember && afterAuto.thirdMember.id, thirdId,
    'Auto phải giữ người thứ 3 đã gán tay');
});

runTest('Random 2 người/ca không phân biệt vai trò: toàn bộ là Tập Sự vẫn đủ ca', () => {
  LS.clear();
  SS.clear();
  const allShifts = ['T2_S', 'T2_C', 'T3_S', 'T3_C', 'T4_S', 'T4_C', 'T5_S', 'T5_C', 'T6_S', 'T6_C'];
  const students = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, idx) => ({
    id: `any_${idx}`, studentId: `230000${idx}`, fullName: `Any ${name}`, role: 'new',
    availableShifts: allShifts,
    monthlyAvailableShifts: { 1: allShifts, 2: allShifts, 3: allShifts, 4: allShifts }
  }));
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  LS.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 10, year: 2026 }));
  LS.setItem('ts_scheduler_availability_month_v1', '2026-10');
  LS.setItem('ts_scheduler_shift_capacity_v1', JSON.stringify({ '2026-10': { peoplePerShift: 2, schedulingMode: 'random' } }));
  H.loadData();
  H.runFullSchedule();

  const sched = H.getState().monthSchedule;
  Object.values(sched.weeks[0].scheduleTable).forEach(slot => {
    assert.strictEqual(slot.capacity, 2);
    assert.ok(slot.oldMember && slot.newMember,
      `Ca ${slot.shiftId} phải đủ 2 người dù cả danh sách đều là Tập Sự`);
    assert.strictEqual(slot.oldMember.role, 'new');
    assert.strictEqual(slot.newMember.role, 'new');
  });
  assert.strictEqual(sched.weeks[0].summary.fullShifts, 10, 'Phải đủ 10/10 ca, không bị chặn vì thiếu Chính Thức');
});

runTest('Chế độ thường: ca 2 người phải có 1 Cũ + 1 Mới, thiếu vai trò thì để trống', () => {
  seed();
  H.loadData();
  H.runFullSchedule();
  assert.strictEqual(savedSlot(1, 'T2_S').oldMember.role, 'old');
  assert.strictEqual(savedSlot(1, 'T2_S').newMember.role, 'new');
  const onlyNew = STUDENTS.map(s => ({ ...s, role: 'new' }));
  LS.setItem('ts_scheduler_students', JSON.stringify(onlyNew));
  H.loadData();
  H.runFullSchedule();
  assert.strictEqual(savedSlot(1, 'T2_S').oldMember, null);
  assert.strictEqual(savedSlot(1, 'T2_S').status, 'partial');
  H.saveMonthCapacity(10, 2026, { peoplePerShift: 2, schedulingMode: 'any-role' });
  H.runFullSchedule();
  assert.strictEqual(savedSlot(1, 'T2_S').oldMember.role, 'new');
  assert.strictEqual(savedSlot(1, 'T2_S').newMember.role, 'new');
  assert.strictEqual(savedSlot(1, 'T2_S').status, 'full');
});

runTest('Chế độ xếp lưu theo tháng, đổi 1/2 người vẫn giữ Random và ca gán tay', () => {
  seed();
  H.loadData();
  assignViaUi('T2_S', 'old', 1, 's_1');
  H.saveMonthCapacity(10, 2026, { peoplePerShift: 2, schedulingMode: 'random' });
  H.setMonthCapacityQuick(1);
  assert.strictEqual(H.getMonthCapacity(10, 2026).schedulingMode, 'random');
  assert.strictEqual(H.getMonthCapacity(10, 2026).peoplePerShift, 1);
  assert.strictEqual(savedSlot(1, 'T2_S').oldMember.id, 's_1');
  H.loadData();
  assert.strictEqual(H.getMonthCapacity(10, 2026).schedulingMode, 'random');
  assert.strictEqual(H.getMonthCapacity(11, 2026).schedulingMode, 'balanced');
  assert.strictEqual(H.getMonthCapacity(11, 2026).peoplePerShift, 2);
});

runTest('Ưu tiên Mới: ca đã gán tay không chiếm mất suất một ca/tháng của người Mới', () => {
  seed();
  const all = window.SchedulerEngine.SHIFTS.map(s => s.id);
  const students = [
    { id: 'old_a', role: 'old', availableShifts: all },
    { id: 'old_b', role: 'old', availableShifts: all },
    { id: 'new_fixed', role: 'new', availableShifts: ['T3_S'] },
    { id: 'new_free', role: 'new', availableShifts: ['T2_S', 'T4_S'],
      monthlyAvailableShifts: { 1: ['T2_S', 'T4_S'], 2: [], 3: [], 4: [] } }
  ].map((s, i) => ({ ...s, studentId: `280000${i}`, fullName: s.id }));
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  H.loadData();
  H.saveMonthCapacity(10, 2026, { peoplePerShift: 1, schedulingMode: 'new-first' });
  H.recordManualSlot(1, 'T2_S', { oldMember: students[0] }, 10, 2026);
  H.recordManualSlot(1, 'T3_S', { oldMember: students[2] }, 10, 2026);
  H.runFullSchedule();
  assert.strictEqual(savedSlot(1, 'T2_S').oldMember.id, 'old_a');
  assert.strictEqual(savedSlot(1, 'T3_S').oldMember.id, 'new_fixed');
  assert.strictEqual(savedSlot(1, 'T4_S').oldMember.id, 'new_free');
});

runTest('Cấu hình tháng chuẩn hoá capacity mọi ô và tính lại KPI/summary', () => {
  seed();
  const s1 = { id: 's_1', studentId: '2102001', fullName: 'Nguyen Van A', role: 'old' };
  const s2 = { id: 's_2', studentId: '2211005', fullName: 'Tran Thi B', role: 'new' };
  const shiftIds = window.SchedulerEngine.SHIFTS.map(s => s.id);
  const makeTable = () => {
    const table = {};
    shiftIds.forEach(id => {
      table[id] = {
        shiftId: id,
        shiftInfo: window.SchedulerEngine.SHIFT_MAP[id],
        capacity: 1,
        oldMember: null,
        newMember: null,
        thirdMember: null,
        status: 'empty'
      };
    });
    table.T2_S.oldMember = s1;
    table.T2_S.status = 'full';
    table.T3_S.oldMember = s1;
    table.T3_S.newMember = s2;
    table.T3_S.status = 'full';
    return table;
  };
  const staleSchedule = {
    month: 10,
    year: 2026,
    weeks: [1, 2, 3, 4].map(w => ({
      weekNumber: w,
      scheduleTable: makeTable(),
      summary: { fullShifts: 99, emptyShifts: 0 }
    }))
  };
  LS.setItem('ts_scheduler_month_result', JSON.stringify(staleSchedule));
  LS.setItem('ts_scheduler_shift_capacity_v1', JSON.stringify({
    '2026-10': { peoplePerShift: 2 }
  }));
  H.loadData();

  const sched = H.getState().monthSchedule;
  Object.values(sched.weeks[0].scheduleTable).forEach(slot => {
    assert.strictEqual(slot.capacity, 2, `Ca ${slot.shiftId} phải được đồng bộ capacity 2`);
  });
  assert.strictEqual(sched.weeks[0].scheduleTable.T2_S.status, 'partial',
    'Ca chỉ có 1 người trong tháng 2 người/ca phải là partial');
  assert.strictEqual(sched.weeks[0].scheduleTable.T3_S.status, 'full');
  assert.strictEqual(sched.weeks[0].summary.fullShifts, 1,
    'KPI phải được tính lại từ dữ liệu thật, không dùng summary cũ');
  const persisted = JSON.parse(LS.getItem('ts_scheduler_month_result'));
  Object.values(persisted.weeks[0].scheduleTable).forEach(slot => {
    assert.strictEqual(slot.capacity, 2, 'Capacity chuẩn hoá phải được lưu lại');
  });
});

runTest('Bấm nhanh 1/2 người/ca trên bảng phân công đổi đúng cấu hình tháng', () => {
  seed();
  H.loadData();
  H.runFullSchedule();
  assert.strictEqual(savedSlot(1, 'T2_S').capacity, 2, 'Mặc định ban đầu là 2 người/ca');

  H.setMonthCapacityQuick(1);
  let cfg = JSON.parse(LS.getItem('ts_scheduler_shift_capacity_v1') || '{}');
  assert.strictEqual(cfg['2026-10'] && cfg['2026-10'].peoplePerShift, 1,
    'Bấm 1 người phải lưu cấu hình tháng 10 = 1');
  assert.strictEqual(savedSlot(1, 'T2_S').capacity, 1, 'Lịch phải được xếp lại với 1 người/ca');

  H.setMonthCapacityQuick(2);
  cfg = JSON.parse(LS.getItem('ts_scheduler_shift_capacity_v1') || '{}');
  assert.strictEqual(cfg['2026-10'] && cfg['2026-10'].peoplePerShift, 2,
    'Bấm 2 người phải lưu cấu hình tháng 10 = 2');
  assert.strictEqual(savedSlot(1, 'T2_S').capacity, 2, 'Lịch phải được xếp lại với 2 người/ca');
});

runTest('Cấu hình số người/ca chỉ áp dụng đúng tháng, không kế thừa tháng trước', () => {
  seed();
  H.loadData();

  // Lịch tháng 10 kiểu 1 người/ca, nhưng tháng 11 chưa có cấu hình.
  const octSingle = {
    month: 10,
    year: 2026,
    weeks: [{
      weekNumber: 1,
      scheduleTable: {
        T2_S: { shiftId: 'T2_S', capacity: 1, oldMember: { id: 's_1' }, newMember: null, thirdMember: null }
      }
    }]
  };

  assert.strictEqual(H.getMonthCapacity(11, 2026, octSingle).peoplePerShift, 2,
    'Tháng mới chưa cấu hình phải mặc định 2 người/ca, không lấy mức 1 của tháng 10');
  assert.strictEqual(H.getMonthCapacity(10, 2026, octSingle).peoplePerShift, 1,
    'Lịch đúng tháng 10 vẫn dùng được để suy ra mức 1 người/ca');

  H.saveMonthCapacity(11, 2026, { peoplePerShift: 1 });
  assert.strictEqual(H.getMonthCapacity(11, 2026, octSingle).peoplePerShift, 1,
    'Cấu hình đã lưu cho tháng 11 phải thắng lịch tháng 10');
  assert.strictEqual(H.getMonthCapacity(12, 2026).peoplePerShift, 2,
    'Tháng 12 chưa cấu hình phải quay về mặc định 2 người/ca');
});

runTest('Giao diện: có nút Số người/ca, modal chỉ chọn mức nền, thêm người theo từng ca', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8');
  assert.ok(html.includes('id="month-capacity-control"'), 'Phải có bộ chọn Số người/ca ngay bảng phân công');
  assert.ok(html.includes('id="btn-month-capacity-1"'), 'Phải có nút chọn 1 người/ca');
  assert.ok(html.includes('id="btn-month-capacity-2"'), 'Phải có nút chọn 2 người/ca');
  assert.ok(!html.includes('id="btn-shift-capacity"'), 'Nút cũ trên thanh sticky phải được gỡ');
  assert.ok(html.includes('id="modal-shift-capacity"'), 'Phải có modal cấu hình');
  assert.ok(html.includes('không dính sang tháng sau'), 'Modal phải nói rõ cấu hình theo từng tháng');
  assert.ok(html.includes('➕ Thêm người'), 'Modal phải hướng dẫn thêm người theo từng ca');
  assert.ok(!html.includes('shift-capacity-third-list'), 'Không còn danh sách ca 3 người cố định');
  assert.ok(js.includes('saveMonthCapacity'), 'Phải có hàm lưu cấu hình tháng');
  assert.ok(js.includes('slot.thirdMember'), 'Phải hỗ trợ người thêm thứ 3');
  assert.ok(!/shiftCapacityThird/.test(js), 'Không còn đọc checkbox ca 3 người đã bị gỡ');
});

runTest('Giao diện Quản Lý Sinh Viên: có ô thống kê số CTV đã đăng ký ca tháng này', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8');
  ['student-registration-summary', 'student-reg-count', 'student-reg-total',
    'student-reg-month-label', 'student-reg-shifts'].forEach(id => {
    assert.ok(html.includes(`id="${id}"`), `Thiếu phần tử #${id}`);
  });
  assert.ok(html.includes('Sinh viên đã đăng ký ca tháng'), 'Phải có nhãn thống kê đăng ký');
  assert.ok(js.includes('renderStudentRegistrationSummary'),
    'Phải có hàm cập nhật thống kê đăng ký tháng');
});

runTest('Bảng CTV: đếm đúng số ca đã xếp trong cả tháng cho từng người', () => {
  seed();
  const s1 = { id: 's_1', studentId: '2102001', fullName: 'Nguyen Van A' };
  const s2 = { id: 's_2', studentId: '2211005', fullName: 'Tran Thi B' };
  const slot = (oldMember, newMember, thirdMember) => ({
    capacity: 2, oldMember: oldMember || null, newMember: newMember || null,
    thirdMember: thirdMember || null, status: 'full'
  });
  const schedule = {
    month: 10,
    year: 2026,
    weeks: [
      {
        weekNumber: 1,
        scheduleTable: {
          T2_S: slot(s1),
          T3_S: slot(s1, s2),
          T4_S: slot(s1, s2, s2)
        }
      },
      {
        weekNumber: 2,
        scheduleTable: {
          T2_S: slot(s1),
          T3_S: slot(s2)
        }
      }
    ]
  };
  LS.setItem('ts_scheduler_month_result', JSON.stringify(schedule));
  H.loadData();

  const counts = H.computeMonthlyAssignedCounts();
  assert.strictEqual(counts.s_1, 4, 's_1 phải có 4 ca trong tháng');
  assert.strictEqual(counts.s_2, 3,
    's_2 phải có 3 ca, không nhân đôi khi vừa là người thêm vừa là người thứ 3 trong cùng ca');
});

runTest('Khoá tháng ca rảnh bị JSON bọc ngoặc kép không được xoá ca khi tải lại', () => {
  seed();
  // Cloud cũ ghi key này bằng JSON.stringify -> localStorage là '"2026-10"'.
  // Trước đây regex tháng không khớp nên loadData xoá sạch ca rảnh.
  LS.setItem('ts_scheduler_availability_month_v1', '"2026-10"');
  H.loadData();

  const student = H.getState().students.find(s => s.id === 's_1');
  assert.deepStrictEqual(student.monthlyAvailableShifts[1], ['T2_S'],
    'Ca rảnh phải được giữ nguyên, thực tế: ' + JSON.stringify(student.monthlyAvailableShifts));
  assert.deepStrictEqual(student.availableShifts, ['T2_S']);
  assert.strictEqual(LS.getItem('ts_scheduler_availability_month_v1'), '2026-10',
    'Khoá tháng phải được tự chữa về chuỗi thô YYYY-MM');
});

/**
 * Cắt phần <tbody> của bảng Thống Kê Số Ca thành từng hàng CTV.
 * Hàng tổng nằm ở <tfoot> nên không lẫn vào đây.
 */
function statsRowChunks(html) {
  const body = html.split('<tbody>')[1] || '';
  return body.split('</tbody>')[0]
    .split(/(?=<tr class="stats-row)/)
    .filter(chunk => chunk.includes('<td'));
}

runTest('Thống kê số ca: tính đủ cả tháng, không chỉ tuần đang xem', () => {
  seed();
  const s1 = { id: 's_1', studentId: '2102001', fullName: 'Nguyen Van A' };
  const s2 = { id: 's_2', studentId: '2211005', fullName: 'Tran Thi B' };
  const slot = (oldMember, newMember) => ({
    capacity: 2, oldMember: oldMember || null, newMember: newMember || null,
    thirdMember: null, status: 'full'
  });
  const schedule = {
    month: 10,
    year: 2026,
    weeks: [
      { weekNumber: 1, scheduleTable: { T2_S: slot(s1), T3_S: slot(s1, s2) } },
      { weekNumber: 2, scheduleTable: { T2_S: slot(s1) } }
    ]
  };
  LS.setItem('ts_scheduler_month_result', JSON.stringify(schedule));
  H.loadData();
  H.renderFairness();

  const html = els['fairness-list-old'].innerHTML;
  const counts = {};
  statsRowChunks(html).forEach(chunk => {
    const name = chunk.includes('Nguyen Van A') ? 's1'
      : chunk.includes('Tran Thi B') ? 's2' : null;
    const m = chunk.match(/data-label="Ca được xếp \(tháng\)">(\d+)/);
    if (name && m) counts[name] = Number(m[1]);
  });
  assert.strictEqual(counts.s1, 3, 'Phải cộng dồn tuần 1 + tuần 2 = 3 ca, thực tế: ' + JSON.stringify(counts));
  assert.strictEqual(counts.s2, 1, 'Tran Thi B phải có 1 ca trong tháng, thực tế: ' + JSON.stringify(counts));
});

runTest('Thống kê số ca: hiện ca đăng ký và tô đỏ người có đăng ký nhưng chưa xếp ca', () => {
  seed();
  const schedule = {
    month: 10,
    year: 2026,
    weeks: [{
      weekNumber: 1,
      scheduleTable: {
        T2_S: {
          capacity: 2,
          shiftId: 'T2_S',
          oldMember: { id: 's_1', studentId: '2102001', fullName: 'Nguyen Van A' },
          newMember: null,
          thirdMember: null,
          status: 'partial'
        }
      }
    }]
  };
  LS.setItem('ts_scheduler_month_result', JSON.stringify(schedule));
  LS.setItem('ts_scheduler_availability_month_v1', '2026-10');
  H.loadData();
  H.renderFairness();

  const html = els['fairness-list-old'].innerHTML;
  const chunks = statsRowChunks(html);
  const s1 = chunks.find(c => c.includes('Nguyen Van A'));
  const s2 = chunks.find(c => c.includes('Tran Thi B'));

  assert.ok(s1 && !s1.includes('stats-row--unassigned'),
    's_1 đã được xếp ca thì không được tô đỏ');
  assert.ok(s2 && s2.includes('stats-row--unassigned'),
    's_2 có đăng ký nhưng chưa được xếp ca phải tô đỏ. HTML: ' + s2);
  assert.ok(s2 && s2.includes('Chưa được xếp'),
    'Trạng thái không được chỉ nói bằng màu: phải có chip CHỮ "Chưa được xếp"');
  assert.ok(s2 && /data-label="Ca rảnh đăng ký">1</.test(s2),
    'Phải hiện số ca đăng ký của s_2, thực tế: ' + s2);
  // Chip nằm ở ô HỌ TÊN, không trong ô số: ô số phải đọc ra đúng một con số
  // (copy sang Excel / Number(innerText) phải ra số, không ra NaN) và giữ được
  // thế căn phải của cột.
  const assignedCell = s2 && s2.match(/<td class="stats-num stats-cell-assigned"[^>]*>([\s\S]*?)<\/td>/);
  assert.ok(assignedCell, 'Phải có ô "Ca được xếp (tháng)". HTML: ' + s2);
  assert.strictEqual(assignedCell[1].trim(), '0',
    'Ô số "Ca được xếp" chỉ được chứa con số, thực tế: ' + JSON.stringify(assignedCell[1]));
  assert.ok(/<td class="stats-col-name"[^>]*>[\s\S]*?Chưa được xếp[\s\S]*?<\/td>/.test(s2),
    'Chip "Chưa được xếp" phải nằm trong ô Họ tên. HTML: ' + s2);
});

runTest('Thống kê số ca: là một <table> thật có caption, thead scope, tfoot và vùng cuộn a11y', () => {
  seed();
  LS.setItem('ts_scheduler_availability_month_v1', '2026-10');
  H.loadData();
  H.renderFairness();

  const html = els['fairness-list-old'].innerHTML;
  // tabindex khởi điểm là -1; JS nâng lên 0 SAU KHI đo được bảng thật sự tràn
  // (updateStatsScrollAffordance). Ở 1440px bảng vừa khít và ở dạng thẻ thì
  // vùng cuộn không cuộn gì, nên một tabindex="0" cố định chỉ là chặng Tab chết.
  assert.ok(/<div class="data-table-container stats-table-scroll" role="region" aria-label="[^"]+" tabindex="-1">/.test(html),
    'Bảng phải nằm trong vùng cuộn role="region" có aria-label và tabindex="-1" khi chưa đo. HTML: ' + html.slice(0, 300));
  // Dòng giải thích phải nằm NGOÀI hộp cuộn (trong <caption> nó bị cắt cụt ở
  // mọi bề rộng 768–1366px) và bảng phải trỏ tới nó.
  const noteIndex = html.indexOf('<p class="stats-table-note" id="stats-table-note">');
  const scrollIndex = html.indexOf('stats-table-scroll');
  assert.ok(noteIndex >= 0, 'Phải có <p class="stats-table-note"> giải thích các cột');
  assert.ok(noteIndex < scrollIndex, 'Dòng giải thích phải đứng TRƯỚC hộp cuộn, không nằm trong bảng');
  assert.ok(html.includes('aria-describedby="stats-table-note"'),
    'Bảng phải trỏ tới dòng giải thích bằng aria-describedby');
  assert.ok(/Chênh lệch so với trung bình”/.test(html.slice(noteIndex, scrollIndex)),
    'Dòng giải thích phải nói cột chênh lệch nghĩa là gì');
  assert.ok(html.includes('<table class="data-table table-as-cards fairness-stats-table" aria-describedby="stats-table-note">'),
    'Phải là <table> thật, có .table-as-cards để xếp thẻ ở màn hẹp');
  assert.ok(/<caption class="stats-caption">/.test(html), 'Phải có <caption>');
  assert.ok(html.includes('<thead>') && html.includes('<tbody>') && html.includes('<tfoot>'),
    'Phải có đủ thead / tbody / tfoot');
  // Mọi ô tiêu đề cột đều phải có scope="col".
  const headHtml = html.split('<thead>')[1].split('</thead>')[0];
  const headCells = headHtml.match(/<th[^>]*>/g) || [];
  assert.strictEqual(headCells.length, 11,
    '6 cột lõi + 4 tuần + chênh lệch = 11 cột, thực tế: ' + headCells.length);
  assert.strictEqual(headCells.filter(th => th.includes('scope="col"')).length, 11,
    'Mỗi <th> của thead phải có scope="col"');
  ['Họ tên', 'MSSV', 'Nhóm', 'Ca rảnh đăng ký', 'Ca được xếp (tháng)', 'Tuần 1', 'Tuần 4',
    'Chênh lệch so với trung bình'].forEach(label => {
    assert.ok(headHtml.includes(label), `Thiếu cột "${label}"`);
  });
  // Sáu cột sắp xếp được, mỗi cột là một NÚT và mang aria-sort.
  assert.strictEqual((headHtml.match(/aria-sort="/g) || []).length, 6,
    'Đúng 6 cột sắp xếp được phải mang aria-sort');
  assert.strictEqual((headHtml.match(/data-stats-sort="/g) || []).length, 6,
    'Mỗi cột sắp xếp được phải là một <button data-stats-sort>');
  // Hàng tổng: ô nhãn là th[scope="row"] và có trung bình.
  const footHtml = html.split('<tfoot>')[1].split('</tfoot>')[0];
  assert.ok(footHtml.includes('<th scope="row" colspan="3"'), 'Hàng tổng phải có th[scope="row"]');
  // Hàng tổng PHẢI có đúng số ô như thead/tbody kể cả khi bản in ẩn cột "Nhóm":
  // nhãn trùm 3 cột rồi tới một ô GIỮ CHỖ mang chính class của cột Nhóm, nên
  // ô đó mất đi cùng lúc với ô ở thead/tbody thay vì làm lệch cả hàng tổng.
  assert.ok(footHtml.includes('<td class="stats-col-role stats-foot-spacer"></td>'),
    'Hàng tổng phải có ô giữ chỗ của cột Nhóm, thực tế: ' + footHtml);
  const footCells = (footHtml.match(/<t[hd][^>]*>/g) || []);
  const footSpan = footCells.reduce((sum, cell) => {
    const m = cell.match(/colspan="(\d+)"/);
    return sum + (m ? Number(m[1]) : 1);
  }, 0);
  assert.strictEqual(footSpan, 11,
    'Hàng tổng phải trải đúng 11 cột như thead, thực tế: ' + footSpan);
  // Nhãn nói rõ PHẠM VI: tổng cộng từ danh sách CTV, không phải tổng mọi chỗ
  // trực của tháng (ai có trong lịch mà không có trong danh sách thì không vào).
  assert.ok(/Tổng của 2 CTV trong danh sách/.test(footHtml),
    'Hàng tổng phải nói rõ tổng của bao nhiêu CTV trong danh sách, thực tế: ' + footHtml);
  assert.ok(/TB 0 ca\/người/.test(footHtml), 'Hàng tổng phải có trung bình ca được xếp');
  // Mỗi ô dữ liệu phải có data-label để dạng thẻ ở ≤767,98px còn tên cột.
  statsRowChunks(html).forEach(chunk => {
    const cells = chunk.match(/<td[^>]*>/g) || [];
    assert.strictEqual(cells.filter(td => td.includes('data-label="')).length, cells.length,
      'Mọi <td> phải có data-label (dạng thẻ ở màn hẹp). Hàng: ' + chunk.slice(0, 120));
  });
});

runTest('Thống kê số ca: escape tên và MSSV có ký tự HTML', () => {
  seed();
  LS.setItem('ts_scheduler_students', JSON.stringify([
    { id: 's_x', studentId: '21<b>9</b>', fullName: '<img src=x onerror=alert(1)>Le Thi C', role: 'new', availableShifts: [], monthlyAvailableShifts: {} }
  ]));
  H.loadData();
  H.renderFairness();

  const html = els['fairness-list-old'].innerHTML;
  assert.ok(!html.includes('<img src=x'), 'Tên phải được escape, không được chèn thẻ thật');
  assert.ok(html.includes('&lt;img src=x'), 'Tên phải hiện ra dưới dạng thực thể HTML');
  assert.ok(html.includes('21&lt;b&gt;9&lt;/b&gt;'), 'MSSV cũng phải được escape');
});

runTest('Thống kê số ca: bấm tiêu đề cột đổi chiều sắp xếp và trạng thái sống qua lần vẽ lại', () => {
  seed();
  H.loadData();
  H.renderFairness();

  const host = els['fairness-list-old'];
  // Giả lập bấm nút "Họ tên": uỷ quyền sự kiện trên thẻ bọc.
  const clickSort = (key) => host.dispatchEvent({
    type: 'click',
    target: {
      closest: (sel) => (sel === '[data-stats-sort]'
        ? { getAttribute: () => key }
        : null)
    }
  });

  clickSort('assigned');
  assert.deepStrictEqual(H.getState().fairnessSort, { key: 'assigned', dir: 'asc' },
    'Bấm lần đầu phải sắp xếp tăng dần');
  clickSort('assigned');
  assert.deepStrictEqual(H.getState().fairnessSort, { key: 'assigned', dir: 'desc' },
    'Bấm lại cùng cột phải đảo chiều');
  clickSort('name');
  assert.deepStrictEqual(H.getState().fairnessSort, { key: 'name', dir: 'asc' },
    'Chuyển sang cột khác phải quay về tăng dần');

  // Vẽ lại (như sau khi xếp tự động) KHÔNG được xoá trạng thái sắp xếp.
  H.renderFairness();
  assert.deepStrictEqual(H.getState().fairnessSort, { key: 'name', dir: 'asc' },
    'Trạng thái sắp xếp phải sống qua lần vẽ lại');
  const headHtml = host.innerHTML.split('<thead>')[1].split('</thead>')[0];
  assert.ok(/aria-sort="ascending"/.test(headHtml),
    'Cột đang sắp xếp phải mang aria-sort="ascending"');
  assert.strictEqual((headHtml.match(/aria-sort="none"/g) || []).length, 5,
    'Năm cột còn lại phải mang aria-sort="none"');
  assert.ok(headHtml.includes('đang sắp xếp tăng dần'),
    'Trạng thái sắp xếp phải có bản chữ .sr-only, không chỉ mũi chevron');

  // Dọn trạng thái để các test sau chạy trên thứ tự mặc định.
  // getState() là bản copy NÔNG nên sửa tại chỗ chính là sửa state thật.
  const live = H.getState().fairnessSort;
  live.key = '';
  live.dir = 'asc';
  H.renderFairness();
});

runTest('Yêu cầu MSSV mới: chờ duyệt, duyệt thì thêm CTV và xóa khỏi hàng chờ', () => {
  seed();
  const claim = {
    mssv: '2999999',
    fullName: 'Người Mới Chờ Duyệt',
    monthKey: '2026-10',
    shifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] },
    availableShifts: ['T2_S'],
    submittedAt: '2026-10-30T10:00:00.000Z',
    uid: 'anon-uid'
  };
  LS.setItem('ts_scheduler_claim_requests_v1', JSON.stringify([claim]));
  mockEl('pending-claim-box');
  H.loadData();
  H.renderPendingClaims();

  const box = els['pending-claim-box'];
  assert.strictEqual(box.style.display, 'block', 'Có yêu cầu phải hiện hộp chờ duyệt');
  assert.ok(box.innerHTML.includes('Người Mới Chờ Duyệt'), 'Phải hiện họ tên người gửi');
  assert.ok(box.innerHTML.includes('data-claim-action="approve"'), 'Phải có nút duyệt');
  assert.ok(box.innerHTML.includes('data-claim-action="reject"'), 'Phải có nút từ chối');

  H.approvePendingClaim('2999999');
  const students = H.getState().students;
  assert.ok(students.some(s => s.studentId === '2999999'),
    'Duyệt phải thêm MSSV mới vào danh sách CTV');
  assert.strictEqual(JSON.parse(LS.getItem('ts_scheduler_claim_requests_v1') || '[]').length, 0,
    'Sau khi duyệt phải xóa khỏi hàng chờ');
});

runTest('Yêu cầu MSSV mới: từ chối thì ẩn khỏi hàng chờ và ghi danh sách từ chối', () => {
  seed();
  LS.setItem('ts_scheduler_claim_requests_v1', JSON.stringify([{
    mssv: '2888888',
    fullName: 'Người Bị Từ Chối',
    monthKey: '2026-10',
    shifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] },
    availableShifts: ['T2_S'],
    submittedAt: '2026-10-30T10:00:00.000Z'
  }]));
  mockEl('pending-claim-box');
  H.loadData();
  H.rejectPendingClaim('2888888');

  assert.strictEqual(JSON.parse(LS.getItem('ts_scheduler_claim_requests_v1') || '[]').length, 0,
    'Từ chối phải xóa khỏi hàng chờ');
  assert.ok(JSON.parse(LS.getItem('ts_scheduler_claim_rejected_v1') || '[]').includes('2888888'),
    'Phải ghi MSSV vào danh sách đã từ chối');
  assert.ok(!H.getState().students.some(s => s.studentId === '2888888'),
    'Không được thêm MSSV bị từ chối vào danh sách');
});

runTest('Xóa tuần: chỉ xóa người trong tuần đang xem, giữ tuần khác và sổ tay tuần khác', () => {
  seed();
  H.loadData();
  H.runFullSchedule();

  assignViaUi('T2_S', 'old', 1, 's_1');
  assignViaUi('T2_S', 'old', 2, 's_1');
  const beforeWeek2 = savedSlot(2, 'T2_S').oldMember?.id;
  assert.strictEqual(beforeWeek2, 's_1');

  const res = H.clearWeekAssignments(1, 10, 2026);
  assert.ok(res.success, 'Phải xóa được tuần 1');
  assert.ok(res.cleared > 0, 'Phải đếm số ca đã xóa');

  const week1 = savedSlot(1, 'T2_S');
  assert.strictEqual(week1.oldMember, null, 'Tuần 1 phải xóa người cũ');
  assert.strictEqual(week1.newMember, null, 'Tuần 1 phải xóa người mới');
  assert.strictEqual(week1.thirdMember, null, 'Tuần 1 phải xóa người thứ 3');
  assert.strictEqual(week1.status, 'empty');

  const week2 = savedSlot(2, 'T2_S');
  assert.strictEqual(week2.oldMember && week2.oldMember.id, 's_1',
    'Tuần 2 KHÔNG được xóa');

  const map = manualMap();
  assert.ok(!(map['2026-10'] && map['2026-10']['1']),
    'Sổ tay tuần 1 phải bị xóa để auto không áp lại');
  assert.ok(map['2026-10'] && map['2026-10']['2'],
    'Sổ tay tuần 2 phải còn');
});

runTest('Ưu tiên Mới: 42 đăng ký, 40 chỗ vẫn phải xếp đủ 28 người Mới trước, đếm sau gán tay', () => {
  seed();
  const all = window.SchedulerEngine.SHIFTS.map(s => s.id);
  const students = Array.from({ length: 58 }, (_, i) => {
    const registered = i < 14 || (i >= 28 && i < 56);
    const shifts = registered ? all : [];
    return { id: `priority_${i}`, studentId: `29${String(i).padStart(6, '0')}`, fullName: `CTV ${i}`,
      role: i < 28 ? 'old' : 'new', availableShifts: shifts,
      monthlyAvailableShifts: { 1: shifts, 2: shifts, 3: shifts, 4: shifts } };
  });
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  H.loadData();
  H.saveMonthCapacity(10, 2026, { peoplePerShift: 1, schedulingMode: 'new-first' });
  all.slice(0, 9).forEach((id, i) => H.recordManualSlot(1, id, { oldMember: students[i % 8] }, 10, 2026));
  H.runFullSchedule();
  const coverage = H.getMonthCoverage();
  assert.strictEqual(coverage.registeredCount, 42);
  assert.strictEqual(coverage.basePlaces, 40);
  assert.strictEqual(coverage.newRegisteredCount, 28);
  assert.strictEqual(coverage.newAssignedCount, 28);
  assert.strictEqual(coverage.missingNew.length, 0);
  assert.strictEqual(coverage.oldRegisteredCount, 14);
  assert.ok(coverage.oldAssignedCount < 14, 'Cũ có thể chưa có ca để ưu tiên Mới');
  assert.strictEqual(H.getState().monthSchedule.uniqueAssignedCount, coverage.uniqueAssignedCount,
    'Tổng phải dựa trên lịch cuối sau khi áp lại ca gán tay');
});

runTest('Ưu tiên Mới: báo chính xác người Mới chưa có ca khi ca rảnh bị trùng hết', () => {
  seed();
  const students = Array.from({ length: 3 }, (_, i) => ({
    id: `short_new_${i}`, studentId: `299990${i}`, fullName: `Mới ${i}`, role: 'new',
    availableShifts: ['T4_S'], monthlyAvailableShifts: { 1: ['T4_S'], 2: [], 3: [], 4: [] }
  }));
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  H.loadData();
  H.saveMonthCapacity(10, 2026, { peoplePerShift: 1, schedulingMode: 'new-first' });
  H.runFullSchedule();
  const coverage = H.getMonthCoverage();
  assert.strictEqual(coverage.newRegisteredCount, 3);
  assert.strictEqual(coverage.newAssignedCount, 1);
  assert.strictEqual(coverage.missingNew.length, 2);
});

// ============================================================================
// ƯU TIÊN NHÓM (Cân bằng / Ưu tiên Mới / Ưu tiên Cũ) — lưu theo tháng, di trú
// dữ liệu cũ và hiện/ẩn ô chọn theo chế độ
// ============================================================================

runTest('Ưu tiên nhóm: bản ghi tháng cũ được di trú, không cần sửa dữ liệu', () => {
  seed();
  LS.setItem('ts_scheduler_shift_capacity_v1', JSON.stringify({
    // Dữ liệu cũ: CHỈ có schedulingMode, chưa có groupPriority.
    '2026-10': { peoplePerShift: 1, schedulingMode: 'new-first' },
    '2026-11': { peoplePerShift: 1, schedulingMode: 'any-role' },
    '2026-12': { peoplePerShift: 2, schedulingMode: 'balanced' },
    '2027-01': { peoplePerShift: 2, schedulingMode: 'random' }
  }));
  H.loadData();
  assert.strictEqual(H.getMonthCapacity(10, 2026).groupPriority, 'new',
    "Tháng từng chọn 'new-first' phải hiểu là đang ưu tiên người Mới");
  assert.strictEqual(H.getMonthCapacity(10, 2026).schedulingMode, 'new-first',
    'Chế độ cũ phải giữ nguyên, không bị ghi đè');
  assert.strictEqual(H.getMonthCapacity(11, 2026).groupPriority, 'balance');
  assert.strictEqual(H.getMonthCapacity(12, 2026).groupPriority, 'balance');
  assert.strictEqual(H.getMonthCapacity(1, 2027).groupPriority, 'balance');
  // Tháng chưa từng cấu hình cũng phải có mặc định hợp lệ.
  assert.strictEqual(H.getMonthCapacity(5, 2027).groupPriority, 'balance');
  assert.strictEqual(H.normalizeGroupPriority('khong-biet'), 'balance');
  assert.strictEqual(H.normalizeGroupPriority(undefined, 'new-first'), 'new');
});

runTest('Ưu tiên nhóm: lưu riêng từng tháng và giữ nguyên khi đổi 1/2 người/ca', () => {
  seed();
  H.loadData();
  H.saveMonthCapacity(10, 2026, { peoplePerShift: 2, schedulingMode: 'any-role', groupPriority: 'old' });
  assert.strictEqual(H.getMonthCapacity(10, 2026).groupPriority, 'old');
  // Đổi mức nền 1 người/ca: ưu tiên nhóm KHÔNG được mất.
  H.setMonthCapacityQuick(1);
  assert.strictEqual(H.getMonthCapacity(10, 2026).peoplePerShift, 1);
  assert.strictEqual(H.getMonthCapacity(10, 2026).groupPriority, 'old');
  // Tháng khác không bị ảnh hưởng.
  assert.strictEqual(H.getMonthCapacity(11, 2026).groupPriority, 'balance');
  // Và còn nguyên sau khi nạp lại dữ liệu.
  H.loadData();
  assert.strictEqual(H.getMonthCapacity(10, 2026).groupPriority, 'old');
  const stored = JSON.parse(LS.getItem('ts_scheduler_shift_capacity_v1'));
  assert.strictEqual(stored['2026-10'].groupPriority, 'old',
    'Phải ghi xuống localStorage để máy khác/đồng bộ Cloud đọc được');
});

runTest('Ưu tiên nhóm: chỉ có tác dụng (và chỉ hiện ô chọn) ở chế độ Không phân biệt', () => {
  seed();
  H.loadData();
  const cases = [
    [{ peoplePerShift: 2, schedulingMode: 'any-role' }, true],
    [{ peoplePerShift: 1, schedulingMode: 'any-role' }, true],
    [{ peoplePerShift: 2, schedulingMode: 'balanced' }, false],
    [{ peoplePerShift: 1, schedulingMode: 'new-first' }, false],
    [{ peoplePerShift: 2, schedulingMode: 'random' }, false]
  ];
  cases.forEach(([cfg, expected]) => {
    assert.strictEqual(H.groupPriorityApplies(cfg), expected,
      `groupPriorityApplies(${JSON.stringify(cfg)}) phải là ${expected}`);
  });

  H.saveMonthCapacity(10, 2026, { peoplePerShift: 2, schedulingMode: 'any-role', groupPriority: 'new' });
  H.updateShiftCapacityButtonLabel();
  assert.strictEqual(document.getElementById('admin-group-priority').value, 'new',
    'Ô chọn phải hiện đúng ưu tiên đang lưu của tháng');
  assert.strictEqual(document.getElementById('admin-group-priority-group').hidden, false,
    'Chế độ Không phân biệt phải HIỆN ô chọn ưu tiên nhóm');
  assert.strictEqual(document.getElementById('admin-group-priority').disabled, false);

  H.saveMonthCapacity(10, 2026, { peoplePerShift: 2, schedulingMode: 'balanced' });
  H.updateShiftCapacityButtonLabel();
  assert.strictEqual(document.getElementById('admin-group-priority-group').hidden, true,
    'Chế độ 1 Mới + 1 Cũ phải ẩn ô chọn ưu tiên nhóm (tỉ lệ đã cố định 50/50)');
  assert.strictEqual(document.getElementById('admin-group-priority').disabled, true);
});

runTest('Ưu tiên nhóm: đổi lựa chọn thì lịch tháng thực sự đổi theo', () => {
  seed();
  const all = window.SchedulerEngine.SHIFTS.map(s => s.id);
  const monthly = { 1: all, 2: all, 3: all, 4: all };
  const students = [
    { id: 'pr_o1', studentId: '2600001', fullName: 'Cu 1', role: 'old' },
    { id: 'pr_o2', studentId: '2600002', fullName: 'Cu 2', role: 'old' },
    { id: 'pr_n1', studentId: '2600003', fullName: 'Moi 1', role: 'new' },
    { id: 'pr_n2', studentId: '2600004', fullName: 'Moi 2', role: 'new' }
  ].map(s => ({ ...s, availableShifts: all, monthlyAvailableShifts: monthly }));
  LS.setItem('ts_scheduler_students', JSON.stringify(students));
  H.loadData();

  const shareOfNew = () => {
    let total = 0;
    H.getState().monthSchedule.weeks.forEach(week => {
      Object.values(week.scheduleTable).forEach(slot => {
        [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).forEach(m => {
          if (m.role === 'new') total++;
        });
      });
    });
    return total;
  };

  H.saveMonthCapacity(10, 2026, { peoplePerShift: 1, schedulingMode: 'any-role', groupPriority: 'balance' });
  H.runFullSchedule();
  const balanced = shareOfNew();

  H.saveMonthCapacity(10, 2026, { peoplePerShift: 1, schedulingMode: 'any-role', groupPriority: 'new' });
  H.runFullSchedule();
  const newFirst = shareOfNew();

  H.saveMonthCapacity(10, 2026, { peoplePerShift: 1, schedulingMode: 'any-role', groupPriority: 'old' });
  H.runFullSchedule();
  const oldFirst = shareOfNew();

  assert.ok(newFirst > balanced,
    `Ưu tiên Mới phải cho nhóm Mới nhiều ca hơn Cân bằng (${newFirst} vs ${balanced})`);
  assert.ok(oldFirst < balanced,
    `Ưu tiên Cũ phải cho nhóm Mới ít ca hơn Cân bằng (${oldFirst} vs ${balanced})`);
  // Mọi chế độ vẫn phải lấp đủ 40 ca và không ai bị đói ca.
  [balanced, newFirst, oldFirst].forEach(() => {});
  const counts = {};
  H.getState().monthSchedule.weeks.forEach(week => {
    Object.values(week.scheduleTable).forEach(slot => {
      [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).forEach(m => {
        counts[m.id] = (counts[m.id] || 0) + 1;
      });
    });
  });
  assert.strictEqual(Object.values(counts).reduce((a, b) => a + b, 0), 40);
  students.forEach(s => assert.ok(counts[s.id] >= 1, `${s.id} phải có ít nhất 1 ca`));
});

runTest('Giao diện: admin.html có ô chọn ưu tiên nhóm với 3 lựa chọn tiếng Việt', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  assert.ok(html.includes('id="admin-group-priority"'), 'Phải có ô chọn ưu tiên nhóm');
  assert.ok(html.includes('id="admin-group-priority-group"'), 'Phải có khối bọc để ẩn/hiện');
  ['value="balance"', 'value="new"', 'value="old"'].forEach(v => {
    assert.ok(html.includes(v), `Thiếu lựa chọn ${v}`);
  });
  assert.ok(/Cân bằng/.test(html), 'Nhãn "Cân bằng" phải có');
  assert.ok(/Ưu tiên người Mới/.test(html), 'Nhãn "Ưu tiên người Mới" phải có');
  assert.ok(/Ưu tiên người Cũ/.test(html), 'Nhãn "Ưu tiên người Cũ" phải có');
  assert.ok(html.includes('id="group-priority-hint"'), 'Phải có dòng giải thích ngữ nghĩa');
});

runTest('Giao diện: có nút Xóa Tuần Này', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  assert.ok(html.includes('id="btn-clear-week"'), 'Phải có nút Xóa Tuần Này');
});

// ============================================================================
// CÔNG BẰNG LIÊN THÁNG — CỬA SỔ 3 THÁNG CÓ GIẢM DẦN
// ============================================================================
// buildHistoricalShiftCounts đọc lịch CHỐT của 3 tháng gần nhất trong kho lịch
// ALL_MONTHS rồi quy về "số ca trung bình mỗi tháng" để truyền cho bộ xếp ca.

const ALL_SHIFT_IDS = window.SchedulerEngine.SHIFTS.map(s => s.id);

/**
 * Dựng một lịch tháng GIẢ LẬP có đúng `counts[id]` ca cho từng người
 * (mỗi ô 1 người, rải tuần tự qua 4 tuần × 10 ca = tối đa 40 ca).
 * `snapshotStudents` = hồ sơ tháng; bỏ trống để mô phỏng dữ liệu cũ chưa có.
 */
function fakeMonthSchedule(month, year, counts, snapshotStudents) {
  const weeks = [0, 1, 2, 3].map(() => ({ scheduleTable: {} }));
  const slots = [];
  weeks.forEach((_, wi) => ALL_SHIFT_IDS.forEach(id => slots.push({ week: wi, id })));
  let cursor = 0;
  Object.keys(counts).forEach(studentId => {
    for (let k = 0; k < counts[studentId]; k++) {
      const slot = slots[cursor++];
      if (!slot) throw new Error('Tháng giả lập không chứa nổi quá 40 ca');
      weeks[slot.week].scheduleTable[slot.id] = {
        shiftId: slot.id, capacity: 1,
        oldMember: { id: studentId, studentId, fullName: studentId, role: 'old' },
        newMember: null, thirdMember: null, status: 'full'
      };
    }
  });
  const schedule = { month, year, weeks };
  if (snapshotStudents) {
    schedule.monthSnapshot = { version: 1, capturedAt: 0, month, year, students: snapshotStudents };
  }
  return schedule;
}

/** Hồ sơ tháng: `registeredIds` là những người CÓ đăng ký ca rảnh tháng đó. */
function fakeSnapshotStudents(allIds, registeredIds) {
  return allIds.map(id => ({
    id, studentId: id, fullName: id, role: 'old',
    availableShifts: registeredIds.includes(id) ? ['T2_S'] : [],
    monthlyAvailableShifts: registeredIds.includes(id)
      ? { 1: ['T2_S'], 2: ['T2_S'], 3: [], 4: [] }
      : { 1: [], 2: [], 3: [], 4: [] }
  }));
}

function setArchive(map) {
  LS.setItem('ts_scheduler_all_months_v1', JSON.stringify(map));
}

const historyRoster = (ids) => ids.map((id, i) => ({
  id, studentId: `29000${i}`, fullName: id, role: i % 2 === 0 ? 'old' : 'new',
  availableShifts: ALL_SHIFT_IDS,
  monthlyAvailableShifts: { 1: ALL_SHIFT_IDS, 2: ALL_SHIFT_IDS, 3: ALL_SHIFT_IDS, 4: ALL_SHIFT_IDS }
}));

runTest('Liên tháng: trọng số 1 / 0.5 / 0.25 và chuẩn hoá về "ca mỗi tháng"', () => {
  seed();
  H.loadData();
  const ids = ['h_a', 'h_b', 'h_c'];
  const snap = fakeSnapshotStudents(ids, ['h_a', 'h_b']);
  setArchive({
    '2026-09': fakeMonthSchedule(9, 2026, { h_a: 8, h_b: 2 }, snap),   // M-1, trọng số 1
    '2026-08': fakeMonthSchedule(8, 2026, { h_a: 4, h_b: 2 }, snap),   // M-2, trọng số 0.5
    '2026-07': fakeMonthSchedule(7, 2026, { h_a: 4, h_b: 2 }, snap)    // M-3, trọng số 0.25
  });
  const history = H.buildHistoricalShiftCounts(10, 2026, historyRoster(ids));
  assert.deepStrictEqual(history.monthsUsed, ['2026-09', '2026-08', '2026-07'],
    'Phải đọc đúng 3 tháng liền trước, gần nhất xếp đầu');
  // h_a: (8×1 + 4×0.5 + 4×0.25) / 1.75 = 11 / 1.75 = 6.286 ca/tháng
  assert.strictEqual(history.counts.h_a, 6.286);
  // h_b: (2×1 + 2×0.5 + 2×0.25) / 1.75 = 2 ca/tháng (mọi tháng đều 2)
  assert.strictEqual(history.counts.h_b, 2);
  assert.strictEqual(history.groupAverage, 4.143, 'Trung bình nhóm = (6.286 + 2) / 2');
});

runTest('Liên tháng: tháng quá 3 tháng và tháng không có lịch đều bị bỏ', () => {
  seed();
  H.loadData();
  const ids = ['h_a'];
  const snap = fakeSnapshotStudents(ids, ids);
  setArchive({
    '2026-09': fakeMonthSchedule(9, 2026, { h_a: 6 }, snap),
    '2026-06': fakeMonthSchedule(6, 2026, { h_a: 30 }, snap),  // M-4: ngoài cửa sổ
    '2026-08': { month: 8, year: 2026, weeks: [] }             // tháng chưa xếp lịch
  });
  const history = H.buildHistoricalShiftCounts(10, 2026, historyRoster(ids));
  assert.deepStrictEqual(history.monthsUsed, ['2026-09'], 'Chỉ 2026-09 có lịch trong cửa sổ 3 tháng');
  assert.strictEqual(history.counts.h_a, 6, 'Tháng M-4 (30 ca) không được tính vào trung bình');

  setArchive({});
  const none = H.buildHistoricalShiftCounts(10, 2026, historyRoster(ids));
  assert.deepStrictEqual(none.counts, {}, 'Kho lịch rỗng -> bản đồ rỗng (như khi tắt tính năng)');
  assert.deepStrictEqual(none.monthsUsed, []);
});

runTest('Liên tháng: tháng CTV nghỉ (0 đăng ký) không bị tính vào trung bình', () => {
  seed();
  H.loadData();
  const ids = ['h_a', 'h_b'];
  setArchive({
    // M-1: cả hai đều đăng ký và đều trực 6 ca.
    '2026-09': fakeMonthSchedule(9, 2026, { h_a: 6, h_b: 6 },
      fakeSnapshotStudents(ids, ids)),
    // M-2: h_b nghỉ hẳn (0 đăng ký, 0 ca); h_a trực 4 ca.
    '2026-08': fakeMonthSchedule(8, 2026, { h_a: 4 },
      fakeSnapshotStudents(ids, ['h_a']))
  });
  const history = H.buildHistoricalShiftCounts(10, 2026, historyRoster(ids));
  // h_a tham gia cả hai tháng: (6×1 + 4×0.5) / 1.5 = 5.333
  assert.strictEqual(history.counts.h_a, 5.333);
  // h_b CHỈ tham gia M-1: 6 / 1 = 6. Nếu tính cả tháng nghỉ thành 0 ca thì sẽ
  // ra 6 / 1.5 = 4 và tháng này h_b bị dồn ca oan.
  assert.strictEqual(history.counts.h_b, 6,
    'Tháng nghỉ không được kéo trung bình của h_b xuống');
});

runTest('Liên tháng: CTV mới nhận TRUNG BÌNH NHÓM, không phải 0', () => {
  seed();
  H.loadData();
  const ids = ['h_a', 'h_b', 'h_new1', 'h_new2'];
  setArchive({
    '2026-09': fakeMonthSchedule(9, 2026, { h_a: 10, h_b: 6 },
      fakeSnapshotStudents(['h_a', 'h_b'], ['h_a', 'h_b']))
  });
  const history = H.buildHistoricalShiftCounts(10, 2026, historyRoster(ids));
  assert.strictEqual(history.groupAverage, 8, 'Trung bình nhóm = (10 + 6) / 2');
  assert.strictEqual(history.counts.h_new1, 8, 'CTV mới nhận trung bình nhóm');
  assert.strictEqual(history.counts.h_new2, 8);
  assert.notStrictEqual(history.counts.h_new1, 0,
    'Nhận 0 thì CTV mới sẽ bị dồn ca ngay tháng đầu tiên');
  // Ca gán tay cho người KHÔNG đăng ký vẫn là ca thật -> vẫn được tính.
  setArchive({
    '2026-09': fakeMonthSchedule(9, 2026, { h_a: 10, h_b: 6 },
      fakeSnapshotStudents(['h_a', 'h_b'], ['h_a']))
  });
  const withManual = H.buildHistoricalShiftCounts(10, 2026, historyRoster(ids));
  assert.strictEqual(withManual.counts.h_b, 6,
    'h_b không đăng ký nhưng được gán tay 6 ca -> vẫn tính là tham gia');
});

runTest('Liên tháng: tiền định và xử lý đúng mốc đổi năm', () => {
  seed();
  H.loadData();
  const ids = ['h_a', 'h_b'];
  const snap = fakeSnapshotStudents(ids, ids);
  setArchive({
    '2026-12': fakeMonthSchedule(12, 2026, { h_a: 8, h_b: 2 }, snap),
    '2026-11': fakeMonthSchedule(11, 2026, { h_a: 8, h_b: 2 }, snap),
    '2026-10': fakeMonthSchedule(10, 2026, { h_a: 8, h_b: 2 }, snap)
  });
  // Xếp tháng 01/2027 -> cửa sổ phải lùi sang năm 2026.
  const first = H.buildHistoricalShiftCounts(1, 2027, historyRoster(ids));
  assert.deepStrictEqual(first.monthsUsed, ['2026-12', '2026-11', '2026-10']);
  assert.strictEqual(first.counts.h_a, 8);
  assert.strictEqual(first.counts.h_b, 2);
  const second = H.buildHistoricalShiftCounts(1, 2027, historyRoster(ids));
  assert.deepStrictEqual(second, first, 'Cùng đầu vào phải cho cùng kết quả');
});

runTest('Liên tháng: công tắc mặc định BẬT, lưu riêng từng tháng, không mất khi đổi chế độ', () => {
  seed();
  H.loadData();
  assert.strictEqual(H.getMonthCapacity(10, 2026).historyFairness, true,
    'Tháng chưa cấu hình -> mặc định BẬT');
  H.saveMonthCapacity(10, 2026, { peoplePerShift: 2, historyFairness: false });
  assert.strictEqual(H.getMonthCapacity(10, 2026).historyFairness, false);
  assert.strictEqual(H.getMonthCapacity(11, 2026).historyFairness, true,
    'Cấu hình của tháng 10 không được dính sang tháng 11');
  // Đổi chế độ xếp lịch / ưu tiên nhóm không được làm mất công tắc.
  const cfg = H.getMonthCapacity(10, 2026);
  H.saveMonthCapacity(10, 2026, { ...cfg, schedulingMode: 'any-role' });
  assert.strictEqual(H.getMonthCapacity(10, 2026).historyFairness, false);
  assert.strictEqual(H.getMonthCapacity(10, 2026).schedulingMode, 'any-role');
  H.saveMonthCapacity(10, 2026, { ...H.getMonthCapacity(10, 2026), historyFairness: true });
  assert.strictEqual(H.getMonthCapacity(10, 2026).historyFairness, true);
  // Bản ghi cũ (trước khi có tính năng) đọc ra là BẬT.
  LS.setItem('ts_scheduler_shift_capacity_v1', JSON.stringify({
    '2026-10': { peoplePerShift: 1, schedulingMode: 'any-role' }
  }));
  assert.strictEqual(H.getMonthCapacity(10, 2026).historyFairness, true,
    'Bản ghi tháng cũ thiếu trường -> coi như BẬT');
});

runTest('Liên tháng: tắt công tắc cho lịch GIỐNG HỆT khi không có kho lịch cũ', () => {
  const ids = ['h_a', 'h_b', 'h_c', 'h_d'];
  const roster = historyRoster(ids);
  const snap = fakeSnapshotStudents(ids, ids);
  const archive = {
    '2026-09': fakeMonthSchedule(9, 2026, { h_a: 20, h_b: 10, h_c: 5, h_d: 5 }, snap)
  };
  const signature = () => H.getState().monthSchedule.weeks.map(week =>
    ALL_SHIFT_IDS.map(id => {
      const slot = week.scheduleTable[id] || {};
      return [slot.oldMember, slot.newMember, slot.thirdMember]
        .map(m => (m && m.id) || '-').join(',');
    }).join('|')).join('#');
  const monthCounts = () => {
    const counts = {};
    H.getState().monthSchedule.weeks.forEach(week => {
      Object.values(week.scheduleTable).forEach(slot => {
        [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean)
          .forEach(m => { counts[m.id] = (counts[m.id] || 0) + 1; });
      });
    });
    return counts;
  };
  const run = (withArchive, historyFairness) => {
    seed();
    LS.setItem('ts_scheduler_students', JSON.stringify(roster));
    LS.setItem('ts_scheduler_availability_month_v1', '2026-10');
    LS.setItem('ts_scheduler_shift_capacity_v1', JSON.stringify({
      '2026-10': { peoplePerShift: 1, schedulingMode: 'any-role', groupPriority: 'balance', historyFairness }
    }));
    if (withArchive) setArchive(archive);
    H.loadData();
    H.runFullSchedule();
    return { signature: signature(), counts: monthCounts() };
  };

  const noArchive = run(false, true);
  const toggleOff = run(true, false);
  const toggleOn = run(true, true);

  assert.strictEqual(toggleOff.signature, noArchive.signature,
    'Tắt công tắc phải cho đúng lịch của bản không xét lịch sử');
  assert.deepStrictEqual(noArchive.counts, { h_a: 10, h_b: 10, h_c: 10, h_d: 10 },
    '4 CTV rảnh mọi ca, 1 người/ca -> chia đều 10 ca/người');
  assert.notStrictEqual(toggleOn.signature, noArchive.signature,
    'Bật công tắc phải thật sự đổi lịch khi có lịch sử lệch');
  assert.strictEqual(Object.values(toggleOn.counts).reduce((a, b) => a + b, 0), 40,
    'Vẫn lấp đủ 40 ca');
  assert.ok(toggleOn.counts.h_a < 10,
    `h_a trực 20 ca tháng trước nên tháng này phải nhận ít hơn 10: ${JSON.stringify(toggleOn.counts)}`);
  assert.ok(toggleOn.counts.h_c > toggleOn.counts.h_a && toggleOn.counts.h_d > toggleOn.counts.h_a,
    `h_c / h_d trực ít tháng trước nên phải nhận nhiều hơn h_a: ${JSON.stringify(toggleOn.counts)}`);
  ids.forEach(id => assert.ok((toggleOn.counts[id] || 0) >= 1, `${id} vẫn phải có ít nhất 1 ca`));
});

runTest('Giao diện: admin.html có công tắc công bằng 3 tháng và dòng giải thích', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  assert.ok(html.includes('id="admin-history-fairness"'), 'Phải có ô tích công bằng liên tháng');
  assert.ok(html.includes('id="admin-history-fairness-group"'), 'Phải có khối bọc để ẩn/hiện');
  assert.ok(html.includes('Tính công bằng theo 3 tháng gần nhất'),
    'Nhãn tiếng Việt của ô tích phải đúng');
  const hint = html.match(/id="scheduling-mode-hint"[^>]*>([\s\S]*?)<\/p>/);
  assert.ok(hint, 'Phải còn dòng giải thích dưới ô chọn chế độ');
  assert.ok(/3 tháng gần nhất/.test(hint[1]),
    'Dòng giải thích phải nói rõ công bằng xét 3 tháng gần nhất');
  const js = fs.readFileSync(path.join(ROOT, 'js', 'admin.js'), 'utf8');
  assert.ok(js.includes('buildHistoricalShiftCounts'), 'admin.js phải dựng bản đồ lịch sử');
  assert.ok(js.includes('historicalCounts: history.counts'),
    'admin.js phải truyền bản đồ lịch sử xuống bộ xếp ca');
});

// ============================================================================
// BỘ DỰNG DỮ LIỆU BẢNG THỐNG KÊ SỐ CA (hàm thuần, không cần DOM)
// Tên trong dữ liệu mẫu là tên GIẢ, không lấy từ danh sách thật.
// ============================================================================

const STATS_PEOPLE = [
  { id: 'a', studentId: '2200001', fullName: 'An Bình', role: 'old', monthlyAvailableShifts: { 1: ['T2_S', 'T3_S'], 2: ['T2_S'] } },
  { id: 'b', studentId: '2200002', fullName: 'Bảo Châu', role: 'new', monthlyAvailableShifts: { 1: ['T4_S'] } },
  { id: 'c', studentId: '2200003', fullName: 'Cát Duyên', role: 'new', monthlyAvailableShifts: { 1: ['T5_S'] } },
  { id: 'd', studentId: '2200004', fullName: 'Dạ Hương', role: 'old', monthlyAvailableShifts: {} }
];

function statsSlot(a, b) {
  return { capacity: 2, oldMember: a ? { id: a } : null, newMember: b ? { id: b } : null, thirdMember: null };
}

/** 2 tuần: a có 3 ca (2 tuần 1 + 1 tuần 2), b có 1 ca, c và d chưa có ca nào. */
const STATS_WEEKS = [
  { weekNumber: 1, scheduleTable: { T2_S: statsSlot('a', 'b'), T3_S: statsSlot('a') } },
  { weekNumber: 2, scheduleTable: { T2_S: statsSlot('a') } }
];

runTest('Bảng thống kê: cột tuần đếm đúng từng tuần và tổng tháng = tổng các tuần', () => {
  const weekly = H.computeWeeklyAssignedCounts(STATS_WEEKS);
  assert.deepStrictEqual(weekly.weekNumbers, [1, 2]);
  assert.deepStrictEqual(weekly.byStudent.a, { 1: 2, 2: 1 });
  assert.deepStrictEqual(weekly.byStudent.b, { 1: 1 });
  assert.strictEqual(weekly.byStudent.c, undefined);

  const model = H.buildFairnessStatsModel(STATS_PEOPLE, STATS_WEEKS);
  assert.deepStrictEqual(model.weekNumbers, [1, 2]);
  const a = model.rows.find(r => r.id === 'a');
  assert.deepStrictEqual(a.weekCounts, [2, 1]);
  assert.strictEqual(a.assigned, 3, 'Tổng tháng phải bằng tổng các cột tuần');
  assert.strictEqual(model.rows.find(r => r.id === 'c').assigned, 0);
});

runTest('Bảng thống kê: một người đứng hai vị trí trong CÙNG một ca vẫn chỉ là 1 ca', () => {
  const weeks = [{ weekNumber: 1, scheduleTable: { T2_S: statsSlot('a', 'a') } }];
  const weekly = H.computeWeeklyAssignedCounts(weeks);
  assert.deepStrictEqual(weekly.byStudent.a, { 1: 1 });
});

runTest('Bảng thống kê: chưa có lịch nào thì vẫn dựng đủ 4 cột tuần', () => {
  const model = H.buildFairnessStatsModel(STATS_PEOPLE, []);
  assert.deepStrictEqual(model.weekNumbers, [1, 2, 3, 4]);
  assert.deepStrictEqual(model.rows[0].weekCounts, [0, 0, 0, 0]);
  assert.strictEqual(model.totals.assigned, 0);
  assert.strictEqual(model.totals.averageAssigned, 0);
});

runTest('Bảng thống kê: tổng, trung bình và chênh lệch có dấu (tối đa 1 số lẻ)', () => {
  const model = H.buildFairnessStatsModel(STATS_PEOPLE, STATS_WEEKS);
  // Đăng ký: a 3, b 1, c 1, d 0 = 5. Xếp: a 3, b 1, c 0, d 0 = 4.
  assert.strictEqual(model.totals.people, 4);
  assert.strictEqual(model.totals.registered, 5);
  assert.strictEqual(model.totals.assigned, 4);
  assert.deepStrictEqual(model.totals.weekCounts, [3, 1]);
  assert.strictEqual(model.totals.averageAssigned, 1, '4 ca / 4 người = 1 ca mỗi người');

  const byId = {};
  model.rows.forEach(r => { byId[r.id] = r; });
  assert.strictEqual(byId.a.deviation, 2);
  assert.strictEqual(byId.b.deviation, 0);
  assert.strictEqual(byId.c.deviation, -1);
  assert.strictEqual(H.formatSignedCount(byId.a.deviation), '+2');
  assert.strictEqual(H.formatSignedCount(byId.b.deviation), '0');
  assert.strictEqual(H.formatSignedCount(byId.c.deviation), '−1', 'Phải dùng dấu trừ thật U+2212');

  // Trung bình lẻ: 3 người, 4 ca -> 1,3 và chênh lệch 1 số lẻ.
  const odd = H.buildFairnessStatsModel(STATS_PEOPLE.slice(0, 3), STATS_WEEKS);
  assert.strictEqual(odd.totals.averageAssigned, 1.3);
  assert.strictEqual(H.formatDecimalCount(odd.totals.averageAssigned), '1,3');
  assert.strictEqual(H.formatSignedCount(odd.rows.find(r => r.id === 'c').deviation), '−1,3');
});

runTest('Bảng thống kê: cột chênh lệch khớp ĐÚNG mức trung bình được in ra', () => {
  // 5 ca cho 4 người: trung bình thật 1,25 -> in ra 1,3. Nếu cột chênh lệch
  // tính từ 1,25 thì người 3 ca hiện "+1,8" trong khi dòng mô tả ghi trung
  // bình 1,3 (3 − 1,3 = 1,7): ai kiểm lại bằng trừ tay cũng ra số khác.
  const people = STATS_PEOPLE.slice(0, 4);
  const weeks = [
    { weekNumber: 1, scheduleTable: { T2_S: statsSlot('a', 'b'), T3_S: statsSlot('a'), T4_S: statsSlot('a') } },
    { weekNumber: 2, scheduleTable: { T2_S: statsSlot('c') } }
  ];
  const model = H.buildFairnessStatsModel(people, weeks);
  assert.strictEqual(model.totals.assigned, 5);
  assert.strictEqual(model.totals.averageAssigned, 1.3, '5 ca / 4 người in ra 1,3');

  model.rows.forEach(row => {
    const expected = Math.round((row.assigned - model.totals.averageAssigned) * 10) / 10;
    assert.strictEqual(row.deviation, expected,
      `Chênh lệch của ${row.id} phải bằng ĐÚNG "ca được xếp − trung bình in ra"`);
  });
  const byId = {};
  model.rows.forEach(r => { byId[r.id] = r; });
  assert.strictEqual(H.formatSignedCount(byId.a.deviation), '+1,7');
  assert.strictEqual(H.formatSignedCount(byId.d.deviation), '−1,3');

  // Làm tròn NỬA phải ra xa số 0, nếu không hai người lệch bằng nhau về hai
  // phía trung bình lại hiện hai con số khác nhau.
  assert.strictEqual(H.formatSignedCount(0.25), '+0,3');
  assert.strictEqual(H.formatSignedCount(-0.25), '−0,3');
  assert.strictEqual(H.formatSignedCount(0.15), '+0,2');
  assert.strictEqual(H.formatSignedCount(-0.15), '−0,2');
  assert.strictEqual(H.formatSignedCount(-1.25), '−1,3');
  assert.strictEqual(H.formatSignedCount(-0.04), '0', '−0,04 làm tròn về 0, không in "−0"');
});

runTest('Bảng thống kê: cờ "chưa được xếp" chỉ bật khi CÓ đăng ký mà xếp 0 ca', () => {
  const model = H.buildFairnessStatsModel(STATS_PEOPLE, STATS_WEEKS);
  const byId = {};
  model.rows.forEach(r => { byId[r.id] = r; });
  assert.strictEqual(byId.a.unassigned, false, 'Đã được xếp 3 ca');
  assert.strictEqual(byId.c.unassigned, true, 'Có đăng ký 1 ca rảnh mà chưa được xếp');
  assert.strictEqual(byId.d.unassigned, false, 'Không đăng ký gì thì không phải việc cần xử lý');
  assert.strictEqual(model.totals.unassigned, 1);

  // Ca rảnh của tháng khác: coi như chưa đăng ký -> không ai bị báo đỏ.
  const other = H.buildFairnessStatsModel(STATS_PEOPLE, STATS_WEEKS, { hasMonthData: false });
  assert.strictEqual(other.totals.registered, 0);
  assert.strictEqual(other.totals.unassigned, 0);
});

runTest('Bảng thống kê: sắp xếp theo từng cột, đảo chiều và ỔN ĐỊNH', () => {
  const model = H.buildFairnessStatsModel(STATS_PEOPLE, STATS_WEEKS);
  const ids = (sort) => H.sortFairnessStatsRows(model.rows, sort).map(r => r.id);

  assert.deepStrictEqual(ids(null), ['a', 'b', 'c', 'd'], 'Không có khoá thì giữ thứ tự mặc định');
  assert.deepStrictEqual(ids({ key: 'assigned', dir: 'asc' }), ['c', 'd', 'b', 'a']);
  assert.deepStrictEqual(ids({ key: 'assigned', dir: 'desc' }), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(ids({ key: 'registered', dir: 'desc' }), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(ids({ key: 'deviation', dir: 'asc' }), ['c', 'd', 'b', 'a']);
  assert.deepStrictEqual(ids({ key: 'mssv', dir: 'desc' }), ['d', 'c', 'b', 'a']);
  assert.deepStrictEqual(ids({ key: 'role', dir: 'asc' }), ['a', 'd', 'b', 'c'],
    'Nhóm Cũ trước Mới, trong cùng nhóm giữ thứ tự gốc');
  assert.deepStrictEqual(ids({ key: 'name', dir: 'asc' }), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(ids({ key: 'name', dir: 'desc' }), ['d', 'c', 'b', 'a']);
  // Ổn định: b và c bằng nhau ở cột "Ca rảnh đăng ký" (1 ca) nên không được đổi
  // chỗ nhau khi đảo chiều.
  assert.deepStrictEqual(ids({ key: 'registered', dir: 'asc' }), ['d', 'b', 'c', 'a']);
  // Không được sửa mảng gốc.
  assert.deepStrictEqual(model.rows.map(r => r.id), ['a', 'b', 'c', 'd']);
  // Khoá lạ thì bỏ qua, không rơi vào thứ tự ngẫu nhiên.
  assert.deepStrictEqual(ids({ key: 'khong-co', dir: 'asc' }), ['a', 'b', 'c', 'd']);
});

// ============================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passed}/${total} TESTS ĐẠT CHUẨN (${Math.round((passed / (total || 1)) * 100)}%)`);
console.log('================================================================\n');

if (passed !== total) process.exit(1);
