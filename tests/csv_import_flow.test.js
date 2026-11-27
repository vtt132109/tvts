/**
 * ============================================================================
 * AUTOMATED TEST SUITE: LUỒNG HỘP NHẬP CSV / GOOGLE FORM (LÀN CSV)
 * ============================================================================
 * Khoá các lỗi của luồng nhập (mở hộp → chọn file → xác nhận) và bộ phân tích
 * js/csv_import.js:
 *  - csv-import-01  nhập khi đang xem tháng cũ không kéo lùi khoá tháng ca rảnh
 *  - csv-import-02  tiêu đề "Đăng ký ca"/"Ngày sinh (dd/mm/yyyy)" không phải cột tuần
 *  - csv-import-03 / admin-ui-05  dấu registeredWeekCount thuộc đúng một lần gửi
 *  - csv-import-04  phản hồi mới nhất 0 ca thì xoá ca rảnh đã rút lại
 *  - csv-import-05  gộp phản hồi trùng MSSV không phân biệt hoa/thường
 *  - csv-import-06  dấu thời gian dd/mm/yyyy (Google Sheets) vẫn so được
 *  - csv-import-07  nhân ca danh sách CTV ra các tuần bỏ ca ngày nghỉ lễ
 *  - csv-import-08  chế độ nhập không "dính" sau khi tự nhận dạng form
 *  - csv-import-09  ô nhiều dòng trong ngoặc kép không cắt đôi bản ghi
 *  - csv-import-10  MSSV khớp nhưng tên lệch: giữ tên danh sách và cảnh báo
 *  - vòng 2: file form sai tháng không thành lệnh xoá ca rảnh; thứ tự
 *    ngày/tháng của dấu thời gian quyết định một lần cho cả file; dấu " lạc
 *    giữa ô không gộp dòng; xem tháng cũ thì không cho "Thay thế toàn bộ"
 *
 * CHỈ dùng dữ liệu giả lập dựng ngay trong file (MSSV dải 990007xx), không đọc
 * bất kỳ file .csv nào và không gọi mạng.
 *
 * Chạy: node tests/csv_import_flow.test.js
 * ============================================================================
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// 1. Mock Storage & DOM tối thiểu (cùng kiểu với tests/csv_import.test.js)
// ---------------------------------------------------------------------------
class MockStorage {
  constructor() { this.store = {}; }
  getItem(key) {
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }
  setItem(key, val) { this.store[key] = String(val); }
  removeItem(key) { delete this.store[key]; }
  clear() { this.store = {}; }
}

const mockLocalStorage = new MockStorage();
const mockSessionStorage = new MockStorage();
const elementsMap = {};

function createMockElement(id = '', tag = 'div') {
  const el = {
    id,
    tagName: tag.toUpperCase(),
    style: {},
    dataset: {},
    classList: {
      _classes: new Set(),
      add(cls) { this._classes.add(cls); },
      remove(cls) { this._classes.delete(cls); },
      contains(cls) { return this._classes.has(cls); },
      toggle(cls, force) {
        if (force !== undefined) {
          if (force) this.add(cls); else this.remove(cls);
          return force;
        }
        if (this.contains(cls)) { this.remove(cls); return false; }
        this.add(cls); return true;
      }
    },
    value: '',
    textContent: '',
    innerHTML: '',
    listeners: {},
    addEventListener(event, fn) {
      if (!this.listeners[event]) this.listeners[event] = [];
      this.listeners[event].push(fn);
    },
    dispatchEvent(event) {
      const fns = this.listeners[event.type || event] || [];
      fns.forEach(fn => fn(event));
    },
    appendChild(child) { return child; },
    removeChild(child) { return child; },
    remove() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    setAttribute() {},
    removeAttribute() {},
    getAttribute() { return null; },
    hasAttribute() { return false; }
  };
  if (id) elementsMap[id] = el;
  return el;
}

global.localStorage = mockLocalStorage;
global.sessionStorage = mockSessionStorage;

global.window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: mockLocalStorage,
  sessionStorage: mockSessionStorage,
  location: { href: 'http://localhost/admin.html', reload: () => {} },
  confirm: () => true,
  alert: () => {},
  setInterval: () => 1,
  clearInterval: () => {}
};

global.document = {
  readyState: 'complete',
  documentElement: createMockElement('html', 'html'),
  body: createMockElement('body', 'body'),
  getElementById: (id) => elementsMap[id] || createMockElement(id),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (tag) => createMockElement('', tag),
  addEventListener: () => {}
};

// FileReader đồng bộ: handleImportFileSelect đọc file qua reader.onload.
global.FileReader = class {
  readAsText(file) {
    if (typeof this.onload === 'function') this.onload({ target: { result: file.text } });
  }
};

// ---------------------------------------------------------------------------
// 2. Nạp lịch tháng + scheduler rồi admin.js
// ---------------------------------------------------------------------------
const ROOT = path.resolve(__dirname, '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// eslint-disable-next-line no-new-func
new Function('window', 'module', readSrc('js/month_calendar.js'))(global.window, undefined);
// eslint-disable-next-line no-new-func
new Function('window', 'module', readSrc('js/scheduler.js'))(global.window, undefined);

eval(readSrc('js/common.js'));
eval(readSrc('js/csv_import.js'));
eval(readSrc('js/payroll_events.js'));
eval(readSrc('js/web_backup.js'));
eval(readSrc('js/admin.js'));

const admin = global.window.adminTestHelper;
const csv = global.window.csvImportTestHelper;
assert.ok(admin && csv, 'admin.js phải export adminTestHelper và csvImportTestHelper');

// ---------------------------------------------------------------------------
// 3. Runner (bất đồng bộ: confirmImportStudents / switchAdminMonth là async)
// ---------------------------------------------------------------------------
let passed = 0;
let total = 0;
const queue = [];
function runTest(name, fn) { queue.push({ name, fn }); }

// ---------------------------------------------------------------------------
// 4. Dữ liệu giả lập
// ---------------------------------------------------------------------------
const KEY_STUDENTS = 'ts_scheduler_students';
const KEY_ACTIVE = 'ts_scheduler_active_month_v1';
const KEY_AVAIL = 'ts_scheduler_availability_month_v1';
const KEY_CLAIMS = 'ts_scheduler_claim_requests_v1';

const DEC_FULL = () => ({ 1: ['T2_S'], 2: ['T3_S'], 3: ['T4_S'], 4: ['T5_S'], 5: ['T2_C'] });

function seed({ month, year, availabilityKey, students }) {
  mockLocalStorage.clear();
  mockLocalStorage.setItem(KEY_ACTIVE, JSON.stringify({ month, year }));
  if (availabilityKey) mockLocalStorage.setItem(KEY_AVAIL, availabilityKey);
  mockLocalStorage.setItem(KEY_STUDENTS, JSON.stringify(students));
  admin.loadData();
}

function student(id, name, weekly, extra) {
  const union = [...new Set(Object.values(weekly || {}).flat())];
  return Object.assign({
    id: 's_' + id,
    studentId: id,
    fullName: name,
    role: 'old',
    phone: '',
    availableShifts: union,
    monthlyAvailableShifts: weekly || {},
    updatedAt: 1
  }, extra || {});
}

const findStudent = (id) => admin.getState().students.find(s => s.studentId === id);

const FORM5_HEADER = [
  'Dấu thời gian', 'Họ và tên', 'Mã số sinh viên',
  'Đăng ký ca: Tuần 1 (30/11 - 04/12)',
  'Đăng ký ca: Tuần 2 (07/12 - 11/12)',
  'Đăng ký ca: Tuần 3 (14/12 - 18/12)',
  'Đăng ký ca: Tuần 4 (21/12 - 25/12)',
  'Đăng ký ca: Tuần 5 (28/12 - 01/01)'
];
const csvLine = (cells) => cells.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',');
const buildCsv = (header, rows) => [csvLine(header), ...rows.map(csvLine)].join('\n');

function pickFile(text, name = 'nhap.csv') {
  csv.handleImportFileSelect({ name, type: 'text/csv', text });
}

const validationText = () => (elementsMap['import-validation-box'] || {}).innerHTML || '';

// ---------------------------------------------------------------------------
// csv-import-01
// ---------------------------------------------------------------------------
runTest('csv-import-01: nhập danh sách khi xem 11/2026 (ca rảnh 12/2026) không đụng ca rảnh, không kéo lùi khoá tháng', async () => {
  seed({
    month: 11,
    year: 2026,
    availabilityKey: '2026-12',
    students: [
      student('99000701', 'Mẫu Lùi Tháng Một', DEC_FULL()),
      student('99000702', 'Mẫu Lùi Tháng Hai', DEC_FULL())
    ]
  });
  assert.strictEqual(csv.getAvailabilityMonthAheadOfView(), '2026-12');

  csv.openImportModal('roster');
  pickFile([
    'Họ và tên,MSSV,SĐT,Vai trò,Các ca rảnh',
    'Mẫu Lùi Tháng Một Đổi Tên,99000701,,CTV cũ,"T6_S, T6_C"',
    'Mẫu CTV Mới Thêm,99000703,,CTV mới,T2_S'
  ].join('\n'));
  assert.ok(/ca rảnh hiện thuộc tháng 12\/2026/.test(validationText()),
    'Hộp kiểm tra phải nói rõ ca rảnh đang thuộc tháng 12/2026');

  await csv.confirmImportStudents();

  assert.strictEqual(mockLocalStorage.getItem(KEY_AVAIL), '2026-12',
    'Khoá tháng ca rảnh KHÔNG được kéo lùi về 2026-11');
  const one = findStudent('99000701');
  assert.strictEqual(one.fullName, 'Mẫu Lùi Tháng Một Đổi Tên', 'Họ tên vẫn được cập nhật');
  assert.deepStrictEqual(one.monthlyAvailableShifts, DEC_FULL(),
    'Ca rảnh tháng 12 không được bị đè bằng ca của file');
  const added = findStudent('99000703');
  assert.ok(added, 'CTV mới vẫn được thêm');
  assert.deepStrictEqual(added.monthlyAvailableShifts, { 1: [], 2: [], 3: [], 4: [], 5: [] },
    'CTV mới vào với khung trống 5 tuần của tháng 12');

  await admin.switchAdminMonth(12, 2026, false);
  assert.deepStrictEqual(findStudent('99000701').monthlyAvailableShifts, DEC_FULL(),
    'Quay lại 12/2026 không được xoá ca rảnh');
  assert.deepStrictEqual(findStudent('99000702').monthlyAvailableShifts, DEC_FULL(),
    'CTV không có trong file cũng phải giữ nguyên ca rảnh');
});

runTest('csv-import-01: nhập Google Form khi xem tháng cũ hơn tháng của ca rảnh bị chặn', async () => {
  seed({
    month: 11,
    year: 2026,
    availabilityKey: '2026-12',
    students: [student('99000701', 'Mẫu Lùi Tháng Một', DEC_FULL())]
  });
  csv.openImportModal('google_form');
  pickFile(buildCsv([
    'Dấu thời gian', 'Họ và tên', 'Mã số sinh viên',
    'Ngày 2–6/11/2026 — Chọn các buổi có thể làm',
    'Ngày 9–13/11/2026 — Chọn các buổi có thể làm',
    'Ngày 16–20/11/2026 — Chọn các buổi có thể làm',
    'Ngày 23–27/11/2026 — Chọn các buổi có thể làm'
  ], [['2026/10/30 9:00:00 SA', 'Mẫu Lùi Tháng Một', '99000701', '2/11 (Thứ Hai) — Sáng', '', '', '']]));
  assert.strictEqual(admin.getState().importedCandidates.length, 0, 'Không được có ứng viên để xác nhận');
  assert.ok(/Không thể nhập Google Form cho tháng cũ/.test(validationText()), 'Phải báo lỗi chặn rõ ràng');

  await csv.confirmImportStudents();
  assert.strictEqual(mockLocalStorage.getItem(KEY_AVAIL), '2026-12');
  assert.deepStrictEqual(findStudent('99000701').monthlyAvailableShifts, DEC_FULL());
});

runTest('csv-import-01: xem đúng tháng của ca rảnh thì nhập danh sách vẫn ghi ca và khoá như cũ', async () => {
  seed({
    month: 12,
    year: 2026,
    availabilityKey: '2026-12',
    students: [student('99000701', 'Mẫu Đúng Tháng', DEC_FULL())]
  });
  csv.openImportModal('roster');
  pickFile('Họ và tên,MSSV,SĐT,Vai trò,Các ca rảnh\nMẫu Đúng Tháng,99000701,,CTV cũ,T3_C');
  await csv.confirmImportStudents();
  assert.strictEqual(mockLocalStorage.getItem(KEY_AVAIL), '2026-12');
  assert.deepStrictEqual(findStudent('99000701').monthlyAvailableShifts[1], ['T3_C']);
});

// ---------------------------------------------------------------------------
// csv-import-02
// ---------------------------------------------------------------------------
runTest('csv-import-02: file danh sách có cột "Đăng ký ca" / "Đăng ký các ca rảnh" không bị nhận là Google Form', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [] });
  ['Đăng ký ca', 'Đăng ký các ca rảnh', 'Ghi chú đăng ký ca'].forEach(col => {
    const text = `Họ và tên,MSSV,SĐT,${col}\nMẫu Danh Sách,99000711,,"T2_S, T3_C"`;
    assert.strictEqual(csv.isGoogleFormResponseCsv(text), false, `"${col}" không phải cột tuần`);
  });
  csv.openImportModal('roster');
  pickFile('Họ và tên,MSSV,SĐT,Đăng ký ca\nMẫu Danh Sách,99000711,,"T2_S, T3_C"');
  const cands = admin.getState().importedCandidates;
  assert.strictEqual(cands.length, 1, 'File danh sách phải nhập được như danh sách');
  assert.deepStrictEqual(cands[0].availableShifts, ['T2_S', 'T3_C']);
});

runTest('csv-import-02: cột "Ngày sinh (dd/mm/yyyy)" không được tính là cột tuần', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [student('99000712', 'Mẫu Ngày Sinh', {})] });
  const text = buildCsv([
    'Dấu thời gian', 'Họ và tên', 'Mã số sinh viên', 'Ngày sinh (dd/mm/yyyy)',
    'Ngày 30/11–04/12/2026 — Chọn các buổi có thể làm',
    'Ngày 07–11/12/2026 — Chọn các buổi có thể làm',
    'Ngày 14–18/12/2026 — Chọn các buổi có thể làm',
    'Ngày 21–25/12/2026 — Chọn các buổi có thể làm'
  ], [['2026/11/20 9:00:00 SA', 'Mẫu Ngày Sinh', '99000712', '15/04/2005', '30/11 (Thứ Hai) — Sáng', '', '', '']]);
  const report = csv.analyzeGoogleFormCsv(text, { month: 12, year: 2026 });
  assert.strictEqual(report.formWeekColumns, 4, 'Chỉ 4 cột tuần thật');
  assert.ok(report.warnings.some(w => w.includes('Chỉ nhận diện được 4 cột tuần')),
    'Cảnh báo thiếu cột tuần 5 không được bị che');
  assert.strictEqual(report.stats.invalidSelections, 0, 'Ngày sinh không phải "lựa chọn không đọc được"');
});

runTest('csv-import-02: form chỉ một cột tuần nhưng có ô đọc được vẫn tự nhận dạng', async () => {
  const text = buildCsv(['Họ và tên', 'Mã số sinh viên', 'Đăng ký ca: Tuần 1 (30/11 - 04/12)'],
    [['Mẫu Một Cột', '99000713', 'Thứ Hai (30/11) - Ca Sáng']]);
  assert.strictEqual(csv.isGoogleFormResponseCsv(text), true);
});

// ---------------------------------------------------------------------------
// csv-import-03 / admin-ui-05
// ---------------------------------------------------------------------------
runTest('admin-ui-05: dấu registeredWeekCount=4 không báo thiếu Tuần 5 khi tuần 5 đã có ca', async () => {
  const students = [student('99000721', 'Mẫu Dấu Cũ', DEC_FULL(), { registeredWeekCount: 4 })];
  assert.strictEqual(admin.findMissingWeekRegistrations(students, 5).count, 0,
    'Tuần 5 có ca thì người này đã đăng ký tuần 5');
  const genuine = [student('99000722', 'Mẫu Thiếu Thật',
    { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: [] }, { registeredWeekCount: 4 })];
  assert.deepStrictEqual(admin.findMissingWeekRegistrations(genuine, 5).weeks, [5],
    'Biểu mẫu 4 tuần với tuần 5 trống vẫn phải bị báo');
});

runTest('csv-import-03: nhập form 5 cột đóng dấu 5; form 4 cột vào tháng 5 tuần đóng dấu 4 và còn cảnh báo', async () => {
  seed({
    month: 12,
    year: 2026,
    availabilityKey: '2026-12',
    students: [
      student('99000723', 'Mẫu Năm Cột', { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: [] }, { registeredWeekCount: 4 }),
      student('99000724', 'Mẫu Bốn Cột', {})
    ]
  });
  csv.openImportModal('google_form');
  pickFile(buildCsv(FORM5_HEADER, [[
    '2026/11/25 9:00:00 SA', 'Mẫu Năm Cột', '99000723',
    'Thứ Hai (30/11) - Ca Sáng', 'Thứ Ba (08/12) - Ca Sáng', 'Thứ Tư (16/12) - Ca Sáng',
    'Thứ Năm (24/12) - Ca Sáng', 'Thứ Hai (28/12) - Ca Sáng'
  ]]));
  await csv.confirmImportStudents();
  assert.strictEqual(findStudent('99000723').registeredWeekCount, 5, 'Dấu phải theo số cột tuần của file');
  assert.strictEqual(admin.findMissingWeekRegistrations(admin.getState().students, 5).count, 0,
    'Không được còn cảnh báo "đăng ký thiếu Tuần 5"');

  csv.openImportModal('google_form');
  pickFile(buildCsv(FORM5_HEADER.slice(0, 7), [[
    '2026/11/25 9:00:00 SA', 'Mẫu Bốn Cột', '99000724',
    'Thứ Hai (30/11) - Ca Sáng', '', '', 'Thứ Năm (24/12) - Ca Sáng'
  ]]));
  await csv.confirmImportStudents();
  assert.strictEqual(findStudent('99000724').registeredWeekCount, 4);
  const found = admin.findMissingWeekRegistrations(admin.getState().students, 5);
  assert.deepStrictEqual(found.names, ['Mẫu Bốn Cột'], 'File 4 cột vào tháng 5 tuần phải để lại cảnh báo bền');
});

runTest('csv-import-03: nhập danh sách CTV và chuyển sang tháng mới gỡ dấu registeredWeekCount cũ', async () => {
  seed({
    month: 12,
    year: 2026,
    availabilityKey: '2026-12',
    students: [
      student('99000725', 'Mẫu Danh Sách Gỡ Dấu', { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: [] }, { registeredWeekCount: 4 }),
      student('99000726', 'Mẫu Chuyển Tháng', { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: [] }, { registeredWeekCount: 4 })
    ]
  });
  csv.openImportModal('roster');
  pickFile('Họ và tên,MSSV,SĐT,Vai trò,Các ca rảnh\nMẫu Danh Sách Gỡ Dấu,99000725,,CTV cũ,T4_C');
  await csv.confirmImportStudents();
  assert.ok(!('registeredWeekCount' in findStudent('99000725')),
    'Danh sách CTV thay ca rảnh mọi tuần thì không còn dấu của biểu mẫu cũ');

  await admin.switchAdminMonth(1, 2027, false);
  assert.ok(!('registeredWeekCount' in findStudent('99000726')),
    'Sang tháng mới, ca rảnh bị xoá thì dấu số tuần cũng phải bị xoá');
});

runTest('admin-ui-05: duyệt yêu cầu MSSV mới mang theo số tuần của biểu mẫu', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [] });
  mockLocalStorage.setItem(KEY_CLAIMS, JSON.stringify([{
    mssv: '99000727',
    fullName: 'Mẫu Duyệt',
    monthKey: '2026-12',
    registeredWeekCount: 4,
    shifts: { 1: ['T2_S'], 2: [], 3: [], 4: [], 5: [] },
    availableShifts: ['T2_S']
  }]));
  assert.strictEqual(admin.approvePendingClaim('99000727'), true);
  assert.strictEqual(findStudent('99000727').registeredWeekCount, 4);
  assert.strictEqual(admin.findMissingWeekRegistrations(admin.getState().students, 5).count, 1,
    'Biểu mẫu 4 tuần được duyệt vào tháng 5 tuần phải được báo thiếu Tuần 5');
});

// ---------------------------------------------------------------------------
// csv-import-04
// ---------------------------------------------------------------------------
runTest('csv-import-04: phản hồi mới nhất 0 ca xoá ca rảnh đã nhập trước đó và nêu MSSV', async () => {
  seed({
    month: 12,
    year: 2026,
    availabilityKey: '2026-12',
    students: [
      student('99000731', 'Mẫu Rút Lại', { 1: ['T2_S'], 2: ['T3_S'], 3: [], 4: [], 5: [] }),
      student('99000732', 'Mẫu Chọn Rác', { 1: ['T4_S'], 2: [], 3: [], 4: [], 5: [] })
    ]
  });
  const text = buildCsv(FORM5_HEADER, [
    ['2026/11/20 9:00:00 SA', 'Mẫu Rút Lại', '99000731', 'Thứ Hai (30/11) - Ca Sáng', 'Thứ Ba (08/12) - Ca Sáng', '', '', ''],
    ['2026/11/26 9:00:00 SA', 'Mẫu Rút Lại', '99000731', '', '', '', '', ''],
    ['2026/11/26 9:00:00 SA', 'Mẫu Chọn Rác', '99000732', 'Chưa chọn', '', '', '', '']
  ]);
  const report = csv.analyzeGoogleFormCsv(text, { month: 12, year: 2026 });
  const clear = report.candidates.find(c => c.studentId === '99000731');
  assert.ok(clear && clear.clearAvailability === true, 'Phải có ứng viên XOÁ ca rảnh cho 99000731');
  assert.ok(report.warnings.some(w => w.includes('sẽ bị XOÁ') && w.includes('99000731')),
    'Cảnh báo phải nêu MSSV bị xoá ca rảnh');
  assert.ok(report.warnings.some(w => w.includes('không chọn ca nào') && w.includes('99000731')),
    'Cảnh báo "không chọn ca nào" phải nêu MSSV');
  assert.ok(!report.candidates.some(c => c.studentId === '99000732'),
    'Lựa chọn không đọc được KHÔNG được xoá ca rảnh (có thể là lỗi định dạng)');

  csv.openImportModal('google_form');
  pickFile(text);
  assert.ok(elementsMap['import-preview-tbody'].innerHTML.includes('Xoá ca rảnh'),
    'Bảng xem trước phải ghi rõ "Xoá ca rảnh"');
  await csv.confirmImportStudents();
  const after = findStudent('99000731');
  assert.deepStrictEqual(after.availableShifts, []);
  assert.deepStrictEqual(after.monthlyAvailableShifts, { 1: [], 2: [], 3: [], 4: [], 5: [] });
  assert.deepStrictEqual(findStudent('99000732').monthlyAvailableShifts[1], ['T4_S']);
});

// ---------------------------------------------------------------------------
// csv-import-05
// ---------------------------------------------------------------------------
runTest('csv-import-05: "sv32" và "SV32" là cùng một người — chỉ phản hồi mới nhất được nhập', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [student('SV32', 'Mẫu Chữ Hoa', {})] });
  const report = csv.analyzeGoogleFormCsv(buildCsv(FORM5_HEADER, [
    ['2026/11/26 9:00:00 SA', 'Mẫu Chữ Hoa', 'sv32', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', ''],
    ['2026/11/21 9:00:00 SA', 'Mẫu Chữ Hoa', 'SV32', 'Thứ Tư (02/12) - Ca Chiều', '', '', '', '']
  ]), { month: 12, year: 2026 });
  assert.strictEqual(report.stats.duplicateRows, 1);
  assert.strictEqual(report.candidates.length, 1);
  assert.deepStrictEqual(report.candidates[0].monthlyAvailableShifts[1], ['T2_S'], 'Phản hồi 26/11 phải thắng');
});

// ---------------------------------------------------------------------------
// csv-import-06
// ---------------------------------------------------------------------------
runTest('csv-import-06: dấu thời gian dd/mm/yyyy của Google Sheets vẫn chọn đúng phản hồi mới nhất', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [student('99000761', 'Mẫu Sheets', {})] });
  const report = csv.analyzeGoogleFormCsv(buildCsv(FORM5_HEADER, [
    ['21/11/2026 9:00:00', 'Mẫu Sheets', '99000761', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', ''],
    ['18/11/2026 9:00:00', 'Mẫu Sheets', '99000761', 'Thứ Tư (02/12) - Ca Chiều', '', '', '', '']
  ]), { month: 12, year: 2026 });
  assert.deepStrictEqual(report.candidates[0].monthlyAvailableShifts[1], ['T2_S'],
    'Phản hồi 21/11 phải thắng dù nằm trên');
  assert.ok(report.warnings.some(w => w.includes('đã dùng phản hồi mới nhất')));
});

runTest('csv-import-06: không đọc được dấu thời gian thì cảnh báo nói rõ đã dùng thứ tự dòng', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [student('99000762', 'Mẫu Không Giờ', {})] });
  const report = csv.analyzeGoogleFormCsv(buildCsv(FORM5_HEADER, [
    ['không rõ', 'Mẫu Không Giờ', '99000762', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', ''],
    ['', 'Mẫu Không Giờ', '99000762', 'Thứ Tư (02/12) - Ca Chiều', '', '', '', '']
  ]), { month: 12, year: 2026 });
  assert.ok(!report.warnings.some(w => w.includes('đã dùng phản hồi mới nhất')),
    'Không được khẳng định "mới nhất" khi không có dấu thời gian');
  assert.ok(report.warnings.some(w => w.includes('SAU CÙNG trong file') && w.includes('99000762')));
});

// ---------------------------------------------------------------------------
// csv-import-07
// ---------------------------------------------------------------------------
runTest('csv-import-07: nhân ca danh sách CTV ra 5 tuần của 12/2026 bỏ ca Thứ Sáu 01/01', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [] });
  const shape = csv.cloneShiftsToEveryWeek(['T5_S', 'T6_S', 'T6_C'], 12, 2026);
  assert.deepStrictEqual(Object.keys(shape), ['1', '2', '3', '4', '5']);
  assert.deepStrictEqual(shape[4], ['T5_S', 'T6_S', 'T6_C'], 'Tuần thường giữ đủ ca');
  assert.deepStrictEqual(shape[5], ['T5_S'], 'Tuần 5 không được có ca của ngày nghỉ lễ 01/01');

  csv.openImportModal('roster');
  pickFile('Họ và tên,MSSV,SĐT,Vai trò,Các ca rảnh\nMẫu Ngày Lễ,99000771,,CTV mới,"T5_S, T6_S, T6_C"');
  await csv.confirmImportStudents();
  assert.deepStrictEqual(findStudent('99000771').monthlyAvailableShifts[5], ['T5_S']);
  assert.strictEqual(admin.getRegisteredShiftCount(findStudent('99000771')), 13,
    '4 tuần × 3 ca + 1 ca tuần 5 = 13, không phải 15');
});

// ---------------------------------------------------------------------------
// csv-import-08
// ---------------------------------------------------------------------------
runTest('csv-import-08: chọn file form rồi chọn file danh sách trong cùng hộp vẫn nhập như danh sách', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [student('99000781', 'Mẫu Dính Chế Độ', {})] });
  csv.openImportModal('roster');
  pickFile(buildCsv(FORM5_HEADER, [['2026/11/25 9:00:00 SA', 'Mẫu Dính Chế Độ', '99000781', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', '']]));
  assert.strictEqual(admin.getState().importMode, 'google_form', 'File form được tự nhận dạng');
  assert.strictEqual(elementsMap['import-mode-replace'].disabled, true, 'Nhập form: tắt "Thay thế"');

  pickFile('Họ và tên,MSSV,SĐT,Vai trò,Các ca rảnh\nMẫu Dính Chế Độ,99000781,,CTV cũ,T2_S');
  assert.strictEqual(admin.getState().importMode, 'roster', 'File kế tiếp là danh sách phải đọc như danh sách');
  assert.strictEqual(admin.getState().importedCandidates.length, 1);
  assert.strictEqual(elementsMap['import-mode-replace'].disabled, false, 'Danh sách: bật lại "Thay thế"');
});

runTest('csv-import-08: bấm "Nhập Google Form" nhưng chọn file danh sách thì lỗi nói rõ nguyên nhân', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [] });
  csv.openImportModal('google_form');
  pickFile('Họ và tên,MSSV,SĐT,Vai trò,Các ca rảnh\nMẫu Sai Nút,99000782,,CTV cũ,T2_S');
  assert.ok(validationText().includes('không giống phản hồi Google Form'));
});

// ---------------------------------------------------------------------------
// csv-import-09
// ---------------------------------------------------------------------------
runTest('csv-import-09: ô ghi chú hai dòng đứng trước các cột tuần không làm mất đăng ký', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [student('99000791', 'Mẫu Nhiều Dòng', {})] });
  const header = ['Dấu thời gian', 'Họ và tên', 'Mã số sinh viên', 'Ghi chú', ...FORM5_HEADER.slice(3)];
  const text = buildCsv(header, [[
    '2026/11/25 9:00:00 SA', 'Mẫu Nhiều Dòng', '99000791', 'Dòng một\nDòng hai',
    'Thứ Hai (30/11) - Ca Sáng', '', '', '', ''
  ]]);
  assert.ok(text.includes('Dòng một\nDòng hai'), 'Tiền đề: ô có xuống dòng thật trong ngoặc kép');
  const report = csv.analyzeGoogleFormCsv(text, { month: 12, year: 2026 });
  assert.strictEqual(report.stats.totalRows, 1, 'Một phản hồi = một bản ghi');
  assert.strictEqual(report.stats.ignoredRows, 0);
  assert.strictEqual(report.candidates.length, 1);
  assert.deepStrictEqual(report.candidates[0].monthlyAvailableShifts[1], ['T2_S']);
  assert.strictEqual(csv.isGoogleFormResponseCsv(text), true);

  const roster = csv.analyzeStudentsCsv('Họ và tên,MSSV,Ghi chú,Các ca rảnh\nMẫu Danh Sách,99000792,"a\nb",T2_S');
  assert.strictEqual(roster.candidates.length, 1);
  assert.deepStrictEqual(roster.candidates[0].availableShifts, ['T2_S']);
});

// ---------------------------------------------------------------------------
// csv-import-10
// ---------------------------------------------------------------------------
runTest('csv-import-10: MSSV khớp nhưng tên trong form khác — giữ tên danh sách, cảnh báo, hiện cả hai tên', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [student('99000801', 'Mẫu Tên Thật', {})] });
  const text = buildCsv(FORM5_HEADER, [['2026/11/25 9:00:00 SA', 'Mẫu Người Khác', '99000801', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', '']]);
  const report = csv.analyzeGoogleFormCsv(text, { month: 12, year: 2026 });
  assert.strictEqual(report.candidates[0].fullName, 'Mẫu Tên Thật');
  assert.ok(report.warnings.some(w => w.includes('99000801') && w.includes('Mẫu Người Khác') && w.includes('Mẫu Tên Thật')));

  csv.openImportModal('google_form');
  pickFile(text);
  assert.ok(elementsMap['import-preview-tbody'].innerHTML.includes('Tên trong form: Mẫu Người Khác'));
  await csv.confirmImportStudents();
  assert.strictEqual(findStudent('99000801').fullName, 'Mẫu Tên Thật', 'Không được đổi tên CTV theo chữ gõ trong form');

  const same = csv.analyzeGoogleFormCsv(buildCsv(FORM5_HEADER, [['2026/11/25 9:00:00 SA', 'mau ten that', '99000801', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', '']]), { month: 12, year: 2026 });
  assert.ok(!same.warnings.some(w => w.includes('KHÁC tên')), 'Khác dấu/hoa thường không phải tên lệch');
});

// ---------------------------------------------------------------------------
// Vòng rà soát 2 của làn CSV
// ---------------------------------------------------------------------------
const NOV_OLD_HEADER = [
  'Dấu thời gian', 'Họ và tên', 'Mã số sinh viên',
  'Ngày 2–6/11/2026 — Chọn các buổi có thể làm',
  'Ngày 9–13/11/2026 — Chọn các buổi có thể làm',
  'Ngày 16–20/11/2026 — Chọn các buổi có thể làm',
  'Ngày 23–27/11/2026 — Chọn các buổi có thể làm'
];

runTest('csv-import-04 (vòng 2): file Google Form của THÁNG KHÁC có một người để trống vẫn bị chặn, không xoá ca rảnh', async () => {
  seed({
    month: 12,
    year: 2026,
    availabilityKey: '2026-12',
    students: [
      student('99000911', 'Mẫu Nhầm Tháng Một', DEC_FULL()),
      student('99000912', 'Mẫu Nhầm Tháng Hai', DEC_FULL())
    ]
  });
  const text = buildCsv(NOV_OLD_HEADER, [
    ['2026/10/30 9:00:00 SA', 'Mẫu Nhầm Tháng Một', '99000911', '2/11 (Thứ Hai) — Sáng', '', '', ''],
    ['2026/10/30 9:05:00 SA', 'Mẫu Nhầm Tháng Hai', '99000912', '', '', '', '']
  ]);
  const report = csv.analyzeGoogleFormCsv(text, { month: 12, year: 2026 });
  assert.ok(report.errors.some(e => e.includes('Không có CTV nào có ca rảnh trong tháng 12/2026')),
    'File tháng 11 phải bị chặn bằng lỗi "Không có CTV nào có ca rảnh"');
  assert.strictEqual(report.candidates.length, 0, 'Không được phát ứng viên XOÁ ca rảnh cho file sai tháng');

  csv.openImportModal('google_form');
  pickFile(text);
  assert.strictEqual(admin.getState().importedCandidates.length, 0, 'Không có gì để xác nhận');
  await csv.confirmImportStudents();
  assert.deepStrictEqual(findStudent('99000912').monthlyAvailableShifts, DEC_FULL(),
    'Ca rảnh tháng 12 phải còn nguyên');
  assert.deepStrictEqual(findStudent('99000911').monthlyAvailableShifts, DEC_FULL());
});

runTest('csv-import-06 (vòng 2): dấu thời gian locale US được đọc tháng-trước cho CẢ FILE', async () => {
  seed({
    month: 12,
    year: 2026,
    availabilityKey: '2026-12',
    students: [student('99000931', 'Mẫu Mỹ Một', {}), student('99000932', 'Mẫu Mỹ Hai', {})]
  });
  const report = csv.analyzeGoogleFormCsv(buildCsv(FORM5_HEADER, [
    ['11/12/2026 9:00:00', 'Mẫu Mỹ Một', '99000931', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', ''],
    ['11/20/2026 9:00:00', 'Mẫu Mỹ Một', '99000931', 'Thứ Tư (02/12) - Ca Chiều', '', '', '', ''],
    ['10/30/2026 9:00:00', 'Mẫu Mỹ Hai', '99000932', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', ''],
    ['11/2/2026 9:00:00', 'Mẫu Mỹ Hai', '99000932', 'Thứ Tư (02/12) - Ca Chiều', '', '', '', '']
  ]), { month: 12, year: 2026 });
  const byId = id => report.candidates.find(c => c.studentId === id);
  assert.deepStrictEqual(byId('99000931').monthlyAvailableShifts[1], ['T4_C'], '20/11 mới hơn 12/11');
  assert.deepStrictEqual(byId('99000932').monthlyAvailableShifts[1], ['T4_C'], '02/11 mới hơn 30/10');
});

runTest('csv-import-06 (vòng 2): file không phân định được ngày/tháng thì dùng thứ tự dòng và nói rõ', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [student('99000933', 'Mẫu Mơ Hồ', {})] });
  const report = csv.analyzeGoogleFormCsv(buildCsv(FORM5_HEADER, [
    ['11/05/2026 9:00:00', 'Mẫu Mơ Hồ', '99000933', 'Thứ Hai (30/11) - Ca Sáng', '', '', '', ''],
    ['10/06/2026 9:00:00', 'Mẫu Mơ Hồ', '99000933', 'Thứ Tư (02/12) - Ca Chiều', '', '', '', '']
  ]), { month: 12, year: 2026 });
  assert.deepStrictEqual(report.candidates[0].monthlyAvailableShifts[1], ['T4_C'], 'Dòng sau cùng thắng');
  assert.ok(!report.warnings.some(w => w.includes('đã dùng phản hồi mới nhất')),
    'Không được khẳng định "mới nhất" khi không biết ngày hay tháng đứng trước');
  assert.ok(report.warnings.some(w => w.includes('SAU CÙNG trong file') && w.includes('99000933')));
});

runTest('csv-import-09 (vòng 2): hai dấu " lạc trên hai dòng không gộp các dòng ở giữa', async () => {
  seed({ month: 12, year: 2026, availabilityKey: '2026-12', students: [] });
  const body = [
    'Mau B,99000922,,CTV cũ,T2_S',
    'Mau C,99000923,,CTV cũ,T2_S'
  ];
  const variants = [
    ['Mau "A,99000921,,CTV cũ,T2_S', ...body, 'Mau "D,99000924,,CTV cũ,T2_S', 'Mau E,99000925,,CTV cũ,T2_S'],
    ['"Mau A,99000921,,CTV cũ,T2_S', ...body, 'Mau "D,99000924,,CTV cũ,T2_S', 'Mau E,99000925,,CTV cũ,T2_S']
  ];
  variants.forEach((rows, idx) => {
    const report = csv.analyzeStudentsCsv(['Họ và tên,MSSV,SĐT,Vai trò,Các ca rảnh', ...rows].join('\n'));
    const ids = report.candidates.map(c => c.studentId);
    ['99000922', '99000923', '99000925'].forEach(id => {
      assert.ok(ids.includes(id), `Biến thể ${idx + 1}: CTV hợp lệ ${id} không được mất`);
    });
    assert.ok(!report.candidates.some(c => /\n|9900092\d/.test(c.fullName)),
      `Biến thể ${idx + 1}: không được có Họ tên chứa dòng/MSSV của người khác`);
  });
  // Ô trích dẫn hợp lệ (đứng đầu ô) vẫn được phép xuống dòng.
  const ok = csv.analyzeStudentsCsv('Họ và tên,MSSV,Ghi chú,Các ca rảnh\nMẫu Hợp Lệ,99000926, "a\nb",T2_S');
  assert.strictEqual(ok.candidates.length, 1);
  assert.deepStrictEqual(ok.candidates[0].availableShifts, ['T2_S']);
});

runTest('csv-import-01 (vòng 2): xem tháng cũ hơn tháng ca rảnh thì không cho "Thay thế toàn bộ"', async () => {
  seed({
    month: 11,
    year: 2026,
    availabilityKey: '2026-12',
    students: [
      student('99000941', 'Mẫu Thay Thế Một', DEC_FULL()),
      student('99000942', 'Mẫu Thay Thế Hai', DEC_FULL())
    ]
  });
  csv.openImportModal('roster');
  const replaceRadio = document.getElementById('import-mode-replace');
  const mergeRadio = document.getElementById('import-mode-merge');
  mergeRadio.checked = false;
  replaceRadio.checked = true;
  pickFile('Họ và tên,MSSV,SĐT,Vai trò,Các ca rảnh\nMẫu Thay Thế Một,99000941,,CTV cũ,T2_S\nMẫu Thay Thế Hai,99000942,,CTV cũ,T2_S');
  assert.ok(/được giữ nguyên/.test(validationText()), 'Tiền đề: hộp kiểm tra hứa giữ nguyên ca rảnh');
  assert.strictEqual(replaceRadio.disabled, true, '"Thay thế" phải bị tắt');
  assert.strictEqual(replaceRadio.checked, false, '"Thay thế" đang chọn phải bị bỏ chọn');
  assert.strictEqual(mergeRadio.checked, true, 'Chuyển về "Gộp"');

  // Lớp chặn thứ hai: radio "Thay thế" vẫn được đọc là đang chọn lúc xác nhận.
  const origQuery = document.querySelector;
  document.querySelector = (sel) => (sel === 'input[name="importMode"]:checked' ? { value: 'replace' } : null);
  try {
    let timer;
    const result = await Promise.race([
      csv.confirmImportStudents().then(() => 'done'),
      new Promise(resolve => { timer = setTimeout(() => resolve('timeout'), 2000); })
    ]);
    clearTimeout(timer);
    assert.strictEqual(result, 'done', 'Xác nhận phải kết thúc (bị từ chối), không treo');
  } finally {
    document.querySelector = origQuery;
  }
  assert.deepStrictEqual(findStudent('99000941').monthlyAvailableShifts, DEC_FULL(),
    'Ca rảnh tháng 12 không được bị xoá bởi "Thay thế"');
  assert.deepStrictEqual(findStudent('99000942').monthlyAvailableShifts, DEC_FULL());
  assert.strictEqual(mockLocalStorage.getItem(KEY_AVAIL), '2026-12');
});

// ---------------------------------------------------------------------------
// 5. Chạy
// ---------------------------------------------------------------------------
(async () => {
  console.log('================================================================');
  console.log('📥 BẮT ĐẦU KIỂM THỬ - LUỒNG HỘP NHẬP CSV / GOOGLE FORM');
  console.log('================================================================\n');
  for (const t of queue) {
    total++;
    try {
      await t.fn();
      console.log(`  ✓ [PASS] ${t.name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ [FAIL] ${t.name}: ${err.message}`);
      console.error(err.stack);
    }
  }
  console.log('\n================================================================');
  console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passed}/${total} TESTS ĐẠT CHUẨN (${Math.round((passed / total) * 100)}%)`);
  console.log('================================================================\n');
  process.exit(passed === total ? 0 : 1);
})();
