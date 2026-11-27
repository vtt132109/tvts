/**
 * ============================================================================
 * AUTOMATED TEST SUITE: CSV IMPORT VALIDATION (QA-AGENT)
 * ============================================================================
 * Kiểm thử analyzeStudentsCsv()/parseStudentsCsv() trong js/admin.js:
 *  - File hợp lệ nạp đủ 6 CTV (fixture synthetic)
 *  - Trùng MSSV trong file là lỗi chặn nhập (dòng trùng bị bỏ qua)
 *  - Thiếu cột Họ tên/MSSV và không có fallback vị trí hợp lý => lỗi
 *  - Thiếu cột vai trò => cảnh báo, mặc định Tập Sự
 *  - Dòng thiếu Họ tên/MSSV được đếm vào ignoredRows
 *  - Fixture synthetic không chứa dấu vết PII thật
 *
 * Chạy: node tests/csv_import.test.js
 * ============================================================================
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// 1. Mock Storage & DOM tối thiểu (cùng kiểu với tests/auth.test.js)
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

// ---------------------------------------------------------------------------
// 2. Nạp scheduler engine (để có SHIFTS thật) rồi admin.js
// ---------------------------------------------------------------------------
const ROOT = path.resolve(__dirname, '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const monthCalendarCode = readSrc('js/month_calendar.js');
const schedulerCode = readSrc('js/scheduler.js');
// new Function('window', 'module') giống regression_guard: không ghi đè
// module.exports của chính file test này.
// eslint-disable-next-line no-new-func
new Function('window', 'module', monthCalendarCode)(global.window, undefined);
// eslint-disable-next-line no-new-func
new Function('window', 'module', schedulerCode)(global.window, undefined);

eval(readSrc('js/common.js'));
eval(readSrc('js/csv_import.js'));
eval(readSrc('js/payroll_events.js'));
eval(readSrc('js/web_backup.js'));
eval(readSrc('js/admin.js'));

assert.ok(global.window.csvImportTestHelper, 'admin.js phải export window.csvImportTestHelper');
const { parseStudentsCsv, analyzeStudentsCsv, isGoogleFormResponseCsv, analyzeGoogleFormCsv } = global.window.csvImportTestHelper;

// ---------------------------------------------------------------------------
// 3. Runner
// ---------------------------------------------------------------------------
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

console.log('================================================================');
console.log('📥 BẮT ĐẦU KIỂM THỬ TỰ ĐỘNG - VALIDATE NHẬP CSV DANH SÁCH CTV');
console.log('================================================================\n');

const fixturePath = path.join(__dirname, 'fixtures', 'roster_sample.csv');
const fixtureCsv = fs.readFileSync(fixturePath, 'utf8');

runTest('File fixture hợp lệ: nạp đủ 6 CTV (3 cũ + 3 mới), không lỗi/cảnh báo', () => {
  const report = analyzeStudentsCsv(fixtureCsv);

  assert.strictEqual(report.errors.length, 0,
    `Không được có lỗi: ${report.errors.join(' | ')}`);
  assert.strictEqual(report.warnings.length, 0,
    `Không được có cảnh báo: ${report.warnings.join(' | ')}`);
  assert.strictEqual(report.candidates.length, 6, 'Phải nạp đủ 6 CTV');
  assert.strictEqual(report.stats.validRows, 6);
  assert.strictEqual(report.stats.totalRows, 6);
  assert.strictEqual(report.stats.duplicateRows, 0);
  assert.strictEqual(report.stats.ignoredRows, 0);
  assert.strictEqual(report.stats.roleColumnFound, true, 'Fixture có cột Vai trò');

  const oldCount = report.candidates.filter(c => c.role === 'old').length;
  const newCount = report.candidates.filter(c => c.role === 'new').length;
  assert.strictEqual(oldCount, 3, 'Phải có 3 CTV cũ');
  assert.strictEqual(newCount, 3, 'Phải có 3 CTV mới');

  // parseStudentsCsv() vẫn phải trả về MẢNG (hợp đồng cho khoi_phuc_58.js)
  const parsed = parseStudentsCsv(fixtureCsv);
  assert.ok(Array.isArray(parsed), 'parseStudentsCsv phải trả về mảng');
  assert.strictEqual(parsed.length, 6);
});

runTest('Trùng MSSV trong file là LỖI chặn nhập; dòng trùng bị bỏ qua', () => {
  const csv = [
    'Họ và tên,MSSV,Vai trò',
    'Mẫu Trùng Một,99000011,CTV cũ',
    'Mẫu Trùng Hai,99000011,CTV mới',
    'Mẫu Hợp Lệ,99000012,CTV mới'
  ].join('\n');

  const report = analyzeStudentsCsv(csv);
  assert.ok(report.errors.length >= 1, 'Trùng MSSV phải tạo lỗi');
  assert.ok(report.errors.some(msg => /trùng/i.test(msg)), 'Thông báo lỗi phải nêu rõ trùng MSSV');
  assert.strictEqual(report.stats.duplicateRows, 1, 'Phải đếm đúng 1 dòng trùng');
  assert.strictEqual(report.candidates.length, 2, 'Chỉ giữ dòng MSSV xuất hiện đầu tiên');
  assert.strictEqual(report.stats.validRows, 2);
  assert.strictEqual(report.candidates.filter(c => c.studentId === '99000011').length, 1);
});

runTest('Thiếu cột Họ tên/MSSV và không có fallback vị trí hợp lý => LỖI', () => {
  const csv = [
    'Email,Số điện thoại',
    'khong.phai.ten@example.com,0901234567',
    'cung.khong.phai@example.com,0912345678'
  ].join('\n');

  const report = analyzeStudentsCsv(csv);
  assert.ok(report.errors.length >= 1, 'Phải báo lỗi khi không nhận diện được Họ tên/MSSV');
  assert.strictEqual(report.candidates.length, 0, 'Không được đoán bừa email/SĐT thành hồ sơ CTV');
  assert.ok(report.errors.some(msg => /Họ tên\/MSSV/i.test(msg)),
    'Thông báo lỗi phải nhắc cột Họ tên/MSSV');
});

runTest('Thiếu cột vai trò => CẢNH BÁO và mặc định Tập Sự (new)', () => {
  const csv = [
    'Họ và tên,MSSV,SĐT,Các ca rảnh',
    'Mẫu Không Vai Trò Một,99000021,,T2_S',
    'Mẫu Không Vai Trò Hai,99000022,,T3_C'
  ].join('\n');

  const report = analyzeStudentsCsv(csv);
  assert.strictEqual(report.errors.length, 0,
    `Thiếu cột vai trò chỉ là cảnh báo: ${report.errors.join(' | ')}`);
  assert.ok(report.warnings.length >= 1, 'Phải có cảnh báo thiếu cột vai trò');
  assert.ok(report.warnings.some(msg => /vai trò/i.test(msg)), 'Cảnh báo phải nhắc cột vai trò');
  assert.strictEqual(report.stats.roleColumnFound, false);
  assert.strictEqual(report.candidates.length, 2);
  assert.ok(report.candidates.every(c => c.role === 'new'),
    'Tất cả phải được mặc định là Tập Sự (new)');
});

runTest('Dòng thiếu Họ tên/MSSV được đếm vào ignoredRows và có cảnh báo', () => {
  const csv = [
    'Họ và tên,MSSV,Vai trò',
    'Mẫu Hợp Lệ,99000031,CTV cũ',
    ',99000032,CTV mới',
    'Thiếu Mã Sinh Viên,,CTV mới',
    'Mẫu Hợp Lệ Hai,99000033,CTV mới'
  ].join('\n');

  const report = analyzeStudentsCsv(csv);
  assert.strictEqual(report.errors.length, 0);
  assert.strictEqual(report.stats.totalRows, 4);
  assert.strictEqual(report.stats.ignoredRows, 2, 'Phải đếm 2 dòng thiếu tên/MSSV');
  assert.strictEqual(report.candidates.length, 2);
  assert.ok(report.warnings.some(msg => /bỏ qua/i.test(msg)), 'Phải cảnh báo các dòng bị bỏ qua');
});

runTest('Mã ca không nhận diện được => CẢNH BÁO, không chặn nhập', () => {
  const csv = [
    'Họ và tên,MSSV,Vai trò,Các ca rảnh',
    'Mẫu Ca Lạ,99000041,CTV mới,"T2_S, T9_Z"'
  ].join('\n');

  const report = analyzeStudentsCsv(csv);
  assert.strictEqual(report.errors.length, 0);
  assert.ok(report.warnings.some(msg => /mã ca/i.test(msg)), 'Phải cảnh báo mã ca lạ');
  assert.deepStrictEqual(report.candidates[0].availableShifts, ['T2_S']);
});

runTest('File Google Sheets có dòng tiêu đề lớn + dòng trống: vẫn tìm đúng header', () => {
  const csv = [
    'DANH SÁCH CTV TVTS,,,,',
    ',,,,',
    'STT,Họ và tên,MSSV,SĐT',
    '1,Mẫu Tiêu Đề Một,99000051,',
    '2,Mẫu Tiêu Đề Hai,99000052,',
    ',,,,',
    ',,,,'
  ].join('\n');

  const report = analyzeStudentsCsv(csv);
  assert.strictEqual(report.errors.length, 0, report.errors.join(' | '));
  assert.strictEqual(report.candidates.length, 2, 'Phải bỏ qua dòng tiêu đề lớn và dòng trống');
  assert.strictEqual(report.stats.totalRows, 2, 'Dòng ",,,," không được tính là dữ liệu lỗi');
  assert.strictEqual(report.stats.ignoredRows, 0);
});

runTest('Fixture synthetic không chứa dấu vết PII thật', () => {
  assert.ok(/giả lập/i.test(fixtureCsv), 'Fixture phải ghi rõ là dữ liệu giả lập');
  assert.ok(!fixtureCsv.includes('@'), 'Fixture không được chứa email');
  assert.ok(!/hcmute/i.test(fixtureCsv), 'Fixture không được chứa domain trường');
  assert.ok(!/(^|,)\s*0\d{9}\s*(,|$)/m.test(fixtureCsv), 'Fixture không được chứa SĐT thật');
  // MSSV synthetic nằm trong dải 99000001-99000006, không phải MSSV thật.
  const ids = [...fixtureCsv.matchAll(/(?:^|,)(9900000\d)(?=,|$)/gm)].map(m => m[1]);
  assert.strictEqual(new Set(ids).size, 6, 'Phải có đúng 6 MSSV synthetic dạng 9900000x');
});

// ---------------------------------------------------------------------------
// Google Form response importer
// ---------------------------------------------------------------------------
function seedFormStudents() {
  mockLocalStorage.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 11, year: 2026 }));
  mockLocalStorage.setItem('ts_scheduler_availability_month_v1', '2026-11');
  mockLocalStorage.setItem('ts_scheduler_students', JSON.stringify([
    { id: 's_21', studentId: '99000021', fullName: 'Mẫu Form Một', role: 'old', availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [] }, updatedAt: 1 },
    { id: 's_22', studentId: '99000022', fullName: 'Mẫu Form Hai', role: 'new', availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [] }, updatedAt: 1 }
  ]));
  global.window.adminTestHelper.loadData();
}

const FORM_HEADER = '"Dấu thời gian","Họ và tên","Mã số sinh viên",'
  + '"Ngày 2–6/11/2026 — Chọn các buổi có thể làm",'
  + '"Ngày 9–13/11/2026 — Chọn các buổi có thể làm",'
  + '"Ngày 16–20/11/2026 — Chọn các buổi có thể làm",'
  + '"Ngày 23–27/11/2026 — Chọn các buổi có thể làm"';

const FORM_ROWS = [
  '"2026/10/16 9:50:18 CH GMT+7","Mẫu Form Một","99000021","2/11 (Thứ Hai) — Sáng;3/11 (Thứ Ba) — Chiều;20/10 (Thứ Ba) — Sáng","9/11 (Thứ Hai) — Chiều","16/11 (Thứ Hai) — Sáng","23/11 (Thứ Ba) — Chiều"',
  '"2026/10/30 10:00:00 CH GMT+7","Mẫu Form Một","99000021","4/11 (Thứ Tư) — Sáng","10/11 (Thứ Ba) — Sáng","17/11 (Thứ Ba) — Sáng","24/11 (Thứ Ba) — Sáng"',
  '"2026/10/16 9:55:00 CH GMT+7","Mẫu Form Hai","99000022","5/11 (Thứ Năm) — Chiều","","",""',
  '"2026/10/16 9:56:00 CH GMT+7","Mẫu Ngoài Danh Sách","99000099","2/11 (Thứ Hai) — Sáng","","",""'
];

runTest('Google Form: nhận dạng đúng file phản hồi, không nhận nhầm CSV danh sách', () => {
  assert.strictEqual(isGoogleFormResponseCsv(FORM_HEADER + '\n' + FORM_ROWS[0]), true);
  assert.strictEqual(isGoogleFormResponseCsv(fixtureCsv), false);
});

runTest('Google Form tháng 11: ánh xạ ngày → tuần/mã ca, bỏ ngày tháng 10, bỏ MSSV lạ', () => {
  seedFormStudents();
  const report = analyzeGoogleFormCsv(FORM_HEADER + '\n' + FORM_ROWS.join('\n'), { month: 11, year: 2026 });

  assert.strictEqual(report.errors.length, 0, report.errors.join(' | '));
  assert.strictEqual(report.candidates.length, 2, 'Chỉ 2 MSSV có trong danh sách CTV');
  assert.strictEqual(report.stats.duplicateRows, 1, 'Một MSSV gửi 2 phản hồi');
  assert.strictEqual(report.stats.unmatchedRows, 1, 'Một MSSV không có trong danh sách');
  assert.strictEqual(report.stats.outOfMonthSelections, 1, 'Một lựa chọn ngày 20/10 phải bị bỏ');
  assert.strictEqual(report.stats.validRows, 2);

  const one = report.candidates.find(c => c.studentId === '99000021');
  // Phản hồi mới nhất (30/10) thắng: 4/11, 10/11, 17/11, 24/11.
  assert.deepStrictEqual(one.monthlyAvailableShifts[1], ['T4_S']);
  assert.deepStrictEqual(one.monthlyAvailableShifts[2], ['T3_S']);
  assert.deepStrictEqual(one.monthlyAvailableShifts[3], ['T3_S']);
  assert.deepStrictEqual(one.monthlyAvailableShifts[4], ['T3_S']);
  assert.deepStrictEqual(one.availableShifts.sort(), ['T3_S', 'T4_S']);

  const two = report.candidates.find(c => c.studentId === '99000022');
  assert.deepStrictEqual(two.monthlyAvailableShifts[1], ['T5_C']);
  assert.strictEqual(two.role, 'new', 'Phải giữ vai trò hiện có của CTV');
});

runTest('Google Form: file nhập mới thắng ca rảnh cũ dù updatedAt mới hơn', () => {
  seedFormStudents();
  const students = JSON.parse(mockLocalStorage.getItem('ts_scheduler_students'));
  students[0].monthlyAvailableShifts = { 1: ['T2_S'], 2: [], 3: [], 4: [] };
  students[0].availableShifts = ['T2_S'];
  students[0].updatedAt = Date.parse('2030-01-01T00:00:00Z');
  mockLocalStorage.setItem('ts_scheduler_students', JSON.stringify(students));
  global.window.adminTestHelper.loadData();

  const report = analyzeGoogleFormCsv(FORM_HEADER + '\n' + FORM_ROWS.join('\n'), { month: 11, year: 2026 });
  const imported = report.candidates.find(c => c.studentId === '99000021');
  assert.ok(imported, 'Phản hồi trong file mới phải được nhập dù dữ liệu cũ có updatedAt mới hơn');
  assert.deepStrictEqual(imported.monthlyAvailableShifts[1], ['T4_S'],
    'Ca rảnh phải lấy theo file mới, không giữ dữ liệu cũ');
  assert.strictEqual(report.candidates.length, 2);
});

runTest('Google Form: chọn tháng không có ngày nào => báo lỗi rõ, không nhập rỗng', () => {
  seedFormStudents();
  const report = analyzeGoogleFormCsv(FORM_HEADER + '\n' + FORM_ROWS.join('\n'), { month: 12, year: 2026 });
  assert.ok(report.errors.length > 0, 'Phải báo không có ca trong tháng 12');
  assert.strictEqual(report.candidates.length, 0);
});

runTest('Giao diện: có nút Nhập Google Form và gợi ý đúng chế độ', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'js/admin.js'), 'utf8');
  assert.ok(html.includes('id="btn-open-form-import"'), 'Phải có nút Nhập Google Form trong tab Quản Lý Sinh Viên');
  assert.ok(html.includes('id="btn-sticky-import-form"'), 'Phải có nút Nhập Google Form trên thanh sticky');
  assert.ok(html.includes('id="btn-hero-import-form"'), 'Phải có nút Nhập Google Form ở tab Lịch Trực');
  assert.ok(js.includes('window.adminOpenFormImport'), 'Phải có hàm mở nhập form từ mọi tab');
  assert.ok(html.includes('id="import-mode-hint"'), 'Modal nhập phải có gợi ý chế độ');
  assert.ok(typeof isGoogleFormResponseCsv === 'function'
    && typeof analyzeGoogleFormCsv === 'function',
  'admin.js phải xuất bộ phân tích Google Form cho kiểm thử');
});

runTest('Giao diện: có nút Lưu & Đẩy Cloud cố định, lưu cục bộ trước khi push', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'js/admin.js'), 'utf8');
  assert.ok(html.includes('id="btn-sticky-save-cloud"'),
    'Phải có nút Lưu & Đẩy Cloud trên thanh sticky');
  assert.ok(js.includes('skipPush: true'),
    'Nút lưu phải chặn push tự động để tránh hai request chồng nhau');
  assert.ok(js.includes('Cần đăng nhập Google cán bộ để đẩy Cloud'),
    'Nút lưu phải báo rõ khi chưa có phiên Google cán bộ');
});

// ---------------------------------------------------------------------------
// Google Form MẪU MỚI: 5 cột tuần, ánh xạ theo ngày thật (D6)
// ---------------------------------------------------------------------------
// Fixture là MODULE JS chứ không phải file .csv: .gitignore chặn mọi *.csv để
// không bao giờ commit lẫn file khảo sát thật có PII.
const {
  GOOGLE_FORM_5WEEKS_CSV: formFiveWeeksCsv,
  GOOGLE_FORM_5WEEKS_ROWS: formFiveWeeksRows,
  buildGoogleForm5WeeksCsv
} = require('./fixtures/google_form_5weeks.js');

function seedFormStudentsDecember() {
  mockLocalStorage.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 12, year: 2026 }));
  mockLocalStorage.setItem('ts_scheduler_availability_month_v1', '2026-12');
  mockLocalStorage.setItem('ts_scheduler_students', JSON.stringify([
    { id: 's_31', studentId: '99000031', fullName: 'Mẫu Giả Lập 31', role: 'old', phone: '', availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [], 5: [] }, updatedAt: 1 },
    { id: 's_32', studentId: '99000032', fullName: 'Mẫu Giả Lập 32', role: 'new', phone: '', availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [], 5: [] }, updatedAt: 1 },
    { id: 's_33', studentId: '99000033', fullName: 'Mẫu Giả Lập 33', role: 'new', phone: '', availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [], 5: [] }, updatedAt: 1 }
  ]));
  global.window.adminTestHelper.loadData();
}

runTest('Google Form mẫu mới: nhận dạng tiêu đề "Đăng ký ca: Tuần N (…)" (chữ "đ" không tách dấu)', () => {
  // NFD không tách được "đ" (U+0111). Nếu bộ chuẩn hoá không hạ "đ" về "d"
  // thì toàn bộ file đúng mẫu mới bị báo "không nhận diện được".
  assert.strictEqual('Đăng'.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), 'đang',
    'Tiền đề của bug: NFD giữ nguyên chữ đ');
  assert.strictEqual(isGoogleFormResponseCsv(formFiveWeeksCsv), true,
    'File mẫu mới 5 cột tuần phải được nhận dạng là phản hồi Google Form');
  assert.strictEqual(isGoogleFormResponseCsv(FORM_HEADER + '\n' + FORM_ROWS[0]), true,
    'Mẫu cũ vẫn phải được nhận dạng sau khi mở rộng');
  assert.strictEqual(isGoogleFormResponseCsv(fixtureCsv), false,
    'File danh sách CTV không được nhận nhầm thành phản hồi form');
});

runTest('Google Form 12/2026: nhập đủ 5 tuần, 30/11 vào tuần 1, 31/12 vào tuần 5', () => {
  seedFormStudentsDecember();
  const report = analyzeGoogleFormCsv(formFiveWeeksCsv, { month: 12, year: 2026 });

  assert.strictEqual(report.errors.length, 0, report.errors.join(' | '));
  assert.strictEqual(report.weekCount, 5, 'Tháng 12/2026 phải là 5 tuần');
  assert.strictEqual(report.monthRangeLabel, '30/11/2026 → 01/01/2027',
    'Dải tuần thật phải nêu đúng cả hai mốc vắt năm');
  assert.strictEqual(report.formWeekColumns, 5, 'File có 5 cột tuần');
  assert.strictEqual(report.candidates.length, 2);
  assert.strictEqual(report.stats.totalRows, 5);
  assert.strictEqual(report.stats.validRows, 2);
  assert.strictEqual(report.stats.duplicateRows, 1, 'Một MSSV gửi 2 phản hồi');
  assert.strictEqual(report.stats.unmatchedRows, 1, 'Chỉ MSSV 99000099 là lạ');
  assert.strictEqual(report.stats.ignoredRows, 0);

  const one = report.candidates.find(c => c.studentId === '99000031');
  assert.ok(one, 'Phản hồi mới nhất của 99000031 phải được nhập');
  assert.deepStrictEqual(Object.keys(one.monthlyAvailableShifts), ['1', '2', '3', '4', '5'],
    'monthlyAvailableShifts phải có đúng 5 khoá tuần');
  // 30/11 là thứ Hai tuần 1 của tháng 12 — KHÔNG phải "ngày của tháng khác".
  assert.deepStrictEqual(one.monthlyAvailableShifts[1], ['T2_S', 'T4_C']);
  assert.deepStrictEqual(one.monthlyAvailableShifts[2], ['T3_S']);
  assert.deepStrictEqual(one.monthlyAvailableShifts[3], [], 'Ô trống => tuần 3 không có ca');
  // "Thứ Sáu (25/12) - Chiều" thiếu chữ "Ca" vẫn phải đọc được.
  assert.deepStrictEqual(one.monthlyAvailableShifts[4], ['T6_C']);
  // 31/12/2026 là thứ Năm tuần 5; 01/01/2027 là ngày nghỉ lễ nên bị bỏ.
  assert.deepStrictEqual(one.monthlyAvailableShifts[5], ['T5_S']);
  assert.strictEqual(report.stats.holidaySelections, 1, 'Lựa chọn 01/01 phải bị bỏ và đếm riêng');
  assert.ok(report.warnings.some(w => /nghỉ lễ/i.test(w)), 'Phải cảnh báo đã bỏ ngày nghỉ lễ');
  assert.strictEqual(one.availableShifts.length, 5, 'availableShifts là hợp của cả 5 tuần');
});

runTest('Google Form 12/2026: MSSV dính khoảng trắng/ký tự ẩn vẫn khớp danh sách CTV', () => {
  seedFormStudentsDecember();
  // Fixture cố tình để NBSP sau "99000032" và zero-width space sau "99000033":
  // trim() thường không gỡ được U+200B, nên nếu không cắt sạch thì cả hai MSSV
  // đều bị coi là "không có trong danh sách CTV".
  assert.ok(formFiveWeeksCsv.includes('​'), 'Fixture phải chứa ký tự ẩn U+200B');
  assert.ok(formFiveWeeksCsv.includes(' '), 'Fixture phải chứa NBSP');

  const report = analyzeGoogleFormCsv(formFiveWeeksCsv, { month: 12, year: 2026 });
  const two = report.candidates.find(c => c.studentId === '99000032');
  assert.ok(two, 'MSSV có khoảng trắng/NBSP ở cuối vẫn phải khớp CTV');
  assert.deepStrictEqual(two.monthlyAvailableShifts[3], ['T5_C'], 'Gạch ngang dài "—" vẫn đọc được');
  assert.deepStrictEqual(two.monthlyAvailableShifts[5], ['T2_S'], 'Thừa khoảng trắng vẫn đọc được');
  assert.strictEqual(two.role, 'new', 'Phải giữ vai trò hiện có của CTV');
  assert.strictEqual(report.stats.unmatchedRows, 1,
    'MSSV 99000033 có U+200B vẫn phải khớp CTV, chỉ 99000099 là lạ');
});

runTest('Google Form: tách rõ "chọn ngoài tháng" với "không chọn gì", không chẩn đoán sai', () => {
  seedFormStudentsDecember();
  const report = analyzeGoogleFormCsv(formFiveWeeksCsv, { month: 12, year: 2026 });
  assert.strictEqual(report.stats.outOfMonthSelections, 1, 'Ngày 23/11 nằm ngoài các tuần tháng 12');
  assert.strictEqual(report.stats.invalidSelections, 1, 'Token "Chưa chọn" không có ngày/ca');
  assert.strictEqual(report.stats.unreadableRows, 1, '99000033 có chọn nhưng không ca nào thuộc tháng');
  assert.strictEqual(report.stats.noShiftsRows, 0, 'Không ai bị báo sai là "không chọn ca nào"');
  assert.ok(report.warnings.some(w => w.includes('các tuần của tháng 12/2026')
    && w.includes('30/11/2026 → 01/01/2027')),
  'Cảnh báo ngoài tháng phải nêu dải tuần thật, không nói "không thuộc tháng 12"');
});

runTest('Google Form: liệt kê đầy đủ "MSSV chưa có trong danh sách CTV" để admin quyết định', () => {
  seedFormStudentsDecember();
  const report = analyzeGoogleFormCsv(formFiveWeeksCsv, { month: 12, year: 2026 });
  assert.deepStrictEqual(report.unmatchedStudentIds, ['99000099'],
    'Báo cáo phải trả về danh sách MSSV lạ cho bảng xem trước');
  assert.ok(report.warnings.some(w => w.includes('MSSV chưa có trong danh sách CTV')),
    'Cảnh báo phải dùng đúng cách nói "MSSV chưa có trong danh sách CTV"');

  const adminJs = fs.readFileSync(path.join(ROOT, 'js/admin.js'), 'utf8');
  assert.ok(adminJs.includes('MSSV chưa có trong danh sách CTV'),
    'Hộp xem trước phải in riêng khối MSSV lạ');
  assert.ok(adminJs.includes('report.unmatchedStudentIds'),
    'renderImportValidation phải đọc danh sách MSSV lạ từ báo cáo');
});

runTest('Google Form: mẫu cũ 4 tuần vẫn nhập đúng, không sinh khoá tuần 5', () => {
  seedFormStudents();
  const report = analyzeGoogleFormCsv(FORM_HEADER + '\n' + FORM_ROWS.join('\n'), { month: 11, year: 2026 });
  assert.strictEqual(report.errors.length, 0, report.errors.join(' | '));
  assert.strictEqual(report.weekCount, 4, 'Tháng 11/2026 vẫn là 4 tuần');
  assert.strictEqual(report.formWeekColumns, 4);
  const one = report.candidates.find(c => c.studentId === '99000021');
  assert.deepStrictEqual(Object.keys(one.monthlyAvailableShifts), ['1', '2', '3', '4'],
    'Tháng 4 tuần không được sinh khoá tuần 5');
  assert.strictEqual(one.monthlyAvailableShifts[5], undefined);
});

runTest('Giao diện: chữ trong hộp nhập Google Form mô tả CẢ HAI mẫu và dải tuần thật', () => {
  const adminJs = fs.readFileSync(path.join(ROOT, 'js/admin.js'), 'utf8');
  assert.ok(adminJs.includes('function getImportMonthCalendar'),
    'Hộp nhập phải lấy số tuần/dải ngày từ MonthCalendarHelper');
  assert.ok(adminJs.includes('Đăng ký ca: Tuần N (dd/mm - dd/mm)'),
    'Chữ gợi ý phải nêu mẫu tiêu đề mới');
  assert.ok(adminJs.includes('Chọn các buổi có thể làm'),
    'Chữ gợi ý phải nêu cả mẫu tiêu đề cũ');
  assert.ok(!/ánh xạ ngày vào 4 tuần/.test(adminJs),
    'Không được còn câu "ánh xạ ngày vào 4 tuần"');
});

runTest('Giao diện: bảng xem trước đếm ca theo SỐ TUẦN THẬT, không cố định T1..T4', () => {
  const adminJs = fs.readFileSync(path.join(ROOT, 'js/admin.js'), 'utf8');
  assert.ok(adminJs.includes('previewWeekNums'),
    'renderImportPreview phải lặp theo danh sách tuần của lịch tháng');
  assert.ok(!/T1: \$\{w1\}/.test(adminJs),
    'Không được còn cột đếm viết cứng T1..T4 trong bảng xem trước');
});

runTest('Fixture Google Form 5 tuần là dữ liệu giả lập, không có PII thật', () => {
  assert.ok(/Giả Lập/.test(formFiveWeeksCsv), 'Fixture phải ghi rõ là dữ liệu giả lập');
  assert.ok(!formFiveWeeksCsv.includes('@'), 'Fixture không được chứa email');
  assert.ok(!/hcmute/i.test(formFiveWeeksCsv), 'Fixture không được chứa domain trường');
  assert.ok(!/0\d{9}/.test(formFiveWeeksCsv), 'Fixture không được chứa SĐT thật');
  const ids = [...formFiveWeeksCsv.matchAll(/(9900\d{4})/g)].map(m => m[1]);
  assert.ok(ids.length > 0 && ids.every(id => /^9900(00(3[1-3])|0099)$/.test(id)),
    'Fixture chỉ được dùng MSSV synthetic 990000{31,32,33,99}');
});

// ---------------------------------------------------------------------------
// Chống tái diễn: buổi phải thuộc đúng NGÀY của nó; cột tuần thiếu phải lên
// tiếng; "chỉ chọn ngày nghỉ lễ" phải được báo đúng nguyên nhân.
// ---------------------------------------------------------------------------
runTest('Google Form: buổi phải thuộc đúng ngày của nó, kể cả khi ô nối bằng dấu phẩy', () => {
  seedFormStudents();
  const read = (cell) => {
    const row = `"2026/10/16 9:50:18 CH GMT+7","Mẫu Form Một","99000021","${cell}","","",""`;
    const rep = analyzeGoogleFormCsv(FORM_HEADER + '\n' + row, { month: 11, year: 2026 });
    const one = rep.candidates.find(c => c.studentId === '99000021');
    return { week1: one ? one.monthlyAvailableShifts[1] : null, rep };
  };
  // 2/11 là thứ Hai (T2), 3/11 thứ Ba (T3), 4/11 thứ Tư (T4), 5/11 thứ Năm (T5).
  assert.deepStrictEqual(read('2/11 (Thứ Hai) — Sáng;4/11 (Thứ Tư) — Chiều').week1,
    ['T2_S', 'T4_C'], 'Mẫu ";" chuẩn: mỗi ngày giữ đúng buổi của mình');
  assert.deepStrictEqual(read('2/11 (Thứ Hai) — Sáng, 4/11 (Thứ Tư) — Chiều').week1,
    ['T2_S', 'T4_C'], 'Ô nối bằng dấu phẩy không được biến ca Sáng 2/11 thành ca Chiều');
  assert.deepStrictEqual(
    read('2/11 (Thứ Hai) — Sáng, 3/11 (Thứ Ba) — Sáng, 5/11 (Thứ Năm) — Chiều').week1,
    ['T2_S', 'T3_S', 'T5_C'], 'Ba lựa chọn nối bằng dấu phẩy phải giữ đủ và đúng buổi');
  assert.deepStrictEqual(read('2/11 (Thứ Hai) — Sáng (ưu tiên hơn buổi chiều)').week1,
    ['T2_S'], 'Chữ "chiều" trong ghi chú không được đổi ca đã chọn');
  const trailing = read('2/11 (Thứ Hai) — Sáng, Chiều');
  assert.deepStrictEqual(trailing.week1, ['T2_S'],
    'Đuôi không có ngày vẫn dính với lựa chọn của nó, không sinh ca lạ');
  assert.strictEqual(trailing.rep.stats.invalidSelections, 0,
    'Đuôi không có ngày không được đếm thành lựa chọn lỗi');

  // Mẫu mới (tên thứ đứng trước ngày) cũng phải bám đúng ngày của mình.
  seedFormStudentsDecember();
  const rowsNew = formFiveWeeksRows.map(r => r.slice());
  rowsNew[1][3] = 'Thứ Hai (30/11) - Ca Sáng, Thứ Tư (02/12) - Ca Chiều';
  const repNew = analyzeGoogleFormCsv(buildGoogleForm5WeeksCsv(rowsNew), { month: 12, year: 2026 });
  const newest = repNew.candidates.find(c => c.studentId === '99000031');
  assert.deepStrictEqual(newest.monthlyAvailableShifts[1], ['T2_S', 'T4_C'],
    'Mẫu mới nối bằng dấu phẩy: 30/11 giữ ca Sáng, 02/12 giữ ca Chiều');
});

runTest('Google Form: cột tuần không nhận diện được phải cảnh báo, không im lặng nhập rỗng', () => {
  seedFormStudentsDecember();
  const rows = formFiveWeeksRows.map(r => r.slice());
  rows[0][7] = 'Bạn rảnh buổi nào tuần cuối?'; // tiêu đề tuần 5 bị viết lại
  const report = analyzeGoogleFormCsv(buildGoogleForm5WeeksCsv(rows), { month: 12, year: 2026 });

  assert.strictEqual(report.weekCount, 5, 'Tháng 12/2026 vẫn là 5 tuần');
  assert.strictEqual(report.formWeekColumns, 4, 'Cột tuần 5 không khớp mẫu tiêu đề nào');
  const warn = report.warnings.find(w => w.includes('cột tuần trong file'));
  assert.ok(warn, 'Phải cảnh báo thiếu cột tuần — "T5: 0" im lặng chính là lỗi cần dẹp');
  assert.ok(warn.includes('4 cột tuần') && warn.includes('5 tuần'),
    'Cảnh báo phải nêu cả số cột đọc được và số tuần thật');
  assert.ok(/Thiếu:[^.]*Tuần 5/.test(warn), 'Cảnh báo phải nêu đúng tuần bị thiếu');
  const one = report.candidates.find(c => c.studentId === '99000031');
  assert.deepStrictEqual(one.monthlyAvailableShifts[5], [],
    'Tuần thiếu nhập rỗng — đúng hệ quả đã được cảnh báo');

  seedFormStudentsDecember();
  const clean = analyzeGoogleFormCsv(formFiveWeeksCsv, { month: 12, year: 2026 });
  assert.ok(!clean.warnings.some(w => w.includes('cột tuần trong file')),
    'File đủ 5 cột tuần không được cảnh báo nhầm');
});

runTest('Google Form: người chỉ chọn ngày nghỉ lễ được báo đúng nguyên nhân', () => {
  seedFormStudentsDecember();
  const rows = formFiveWeeksRows.map(r => r.slice());
  // 99000031 chỉ còn MỘT lựa chọn duy nhất: 01/01 (Tết Dương lịch, đóng cửa).
  rows[1] = ['2026/11/20 9:00:00 SA GMT+7', 'Mẫu Giả Lập 31', '99000031',
    '', '', '', '', 'Thứ Sáu (01/01) - Ca Sáng'];
  rows.splice(2, 1); // bỏ phản hồi trùng cũ hơn để dòng trên là bản cuối
  const report = analyzeGoogleFormCsv(buildGoogleForm5WeeksCsv(rows), { month: 12, year: 2026 });

  assert.strictEqual(report.stats.holidaySelections, 1);
  assert.strictEqual(report.stats.holidayOnlyRows, 1,
    'Phải có nhóm riêng cho người chỉ chọn ngày nghỉ lễ');
  assert.ok(report.warnings.some(w => /chỉ chọn ca rơi vào ngày nghỉ lễ/.test(w)
    && w.includes('99000031')),
  'Cảnh báo phải nói đúng nguyên nhân nghỉ lễ và nêu MSSV');
  const wrongWarn = report.warnings.find(w => w.includes('đã chọn ca nhưng không lựa chọn nào'));
  assert.ok(!wrongWarn || !wrongWarn.includes('99000031'),
    '01/01 VẪN thuộc tuần 5 của tháng 12 nên không được báo là "ngoài các tuần của tháng"');
});

runTest('Báo cáo nhập Google Form không còn trường chết (dùng hoặc bỏ)', () => {
  seedFormStudentsDecember();
  const report = analyzeGoogleFormCsv(formFiveWeeksCsv, { month: 12, year: 2026 });
  assert.ok(!Object.prototype.hasOwnProperty.call(report.stats, 'skippedNewerRows'),
    'skippedNewerRows đếm hành vi đã bị bỏ, không được giữ trong báo cáo');

  const src = fs.readFileSync(path.join(ROOT, 'js/csv_import.js'), 'utf8');
  assert.ok(!src.includes('skippedNewerRows'), 'Không được còn khai báo skippedNewerRows');
  assert.ok((src.match(/weekNos/g) || []).length >= 2,
    'weekNos phải được tiêu thụ (nêu tuần thiếu), không chỉ khai báo');
  assert.ok((src.match(/report\.weekLabels/g) || []).length >= 2,
    'weekLabels phải được tiêu thụ, không chỉ khai báo');
});

console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passed}/${total} TESTS ĐẠT CHUẨN (${Math.round((passed / total) * 100)}%)`);
console.log('================================================================\n');

if (passed !== total) {
  process.exit(1);
} else {
  process.exit(0);
}
