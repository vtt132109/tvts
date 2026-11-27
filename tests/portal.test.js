/**
 * ============================================================================
 * AUTOMATED TEST SUITE: PORTAL VISIBILITY & LOOKUP (QA-AGENT)
 * ============================================================================
 * Kiểm thử toàn diện:
 * 1. Cơ chế đóng/mở cổng đăng ký và cờ publishSchedule (LOẠI TRỪ NHAU):
 *    - Cổng mở & publishSchedule = false -> Lịch trực bị ẩn, form đăng ký hiển thị.
 *    - Cổng mở & publishSchedule = true  -> Lịch trực hiển thị, form đăng ký BỊ KHOÁ.
 *    - Cổng đóng -> Form đăng ký bị ẩn, nút submit disabled, lịch trực hiển thị.
 *    - Đổi ca luôn giữ nguyên ở mọi trạng thái.
 * 2. Tính năng tra cứu lịch trực cá nhân theo MSSV khi lịch mở vs đóng.
 * 3. Chặn gửi đăng ký ở TẦNG LOGIC khi lịch đã công bố (không chỉ disable nút).
 * 4. Đăng ký NHIỀU ca trong cùng một lần gửi (không có giới hạn số ca).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

// 1. Tạo Mock Storage & DOM môi trường Client-side
class MockStorage {
  constructor() {
    this.store = {};
  }
  getItem(key) {
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }
  setItem(key, val) {
    this.store[key] = String(val);
  }
  removeItem(key) {
    delete this.store[key];
  }
  clear() {
    this.store = {};
  }
}

const mockLocalStorage = new MockStorage();
const mockSessionStorage = new MockStorage();
const elementsMap = {};

function createMockElement(id = '', tag = 'div') {
  const el = {
    id,
    tagName: tag.toUpperCase(),
    style: {},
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
    disabled: false,
    checked: false,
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
    hasAttribute() { return false; },
    focus() {},
    scrollIntoView() {}
  };
  if (id) elementsMap[id] = el;
  return el;
}

// Chống treo event loop trong Node.js
global.setInterval = () => 1;
global.clearInterval = () => {};

const windowListeners = {};
global.localStorage = mockLocalStorage;
global.sessionStorage = mockSessionStorage;

global.window = {
  localStorage: mockLocalStorage,
  sessionStorage: mockSessionStorage,
  addEventListener(evt, fn) {
    if (!windowListeners[evt]) windowListeners[evt] = [];
    windowListeners[evt].push(fn);
  },
  dispatchEvent(evt) {
    const fns = windowListeners[evt.type || evt] || [];
    fns.forEach(fn => fn(evt));
  },
  print: () => {},
  location: { href: '' }
};

global.document = {
  readyState: 'complete',
  documentElement: createMockElement('html', 'html'),
  body: createMockElement('body', 'body'),
  getElementById(id) {
    return elementsMap[id] || createMockElement(id);
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  createElement(tag) { return createMockElement('', tag); },
  addEventListener() {}
};

// 2. Nạp SchedulerEngine
// month_calendar.js phai duoc nap TRUOC scheduler.js: scheduler.js lay
// MonthCalendarHelper tu window va nem loi neu chua co.
require('../js/month_calendar.js');
require('../js/scheduler.js');

// 3. Nạp và kích hoạt Student Portal Logic
const studentJsPath = path.resolve(__dirname, '../js/student.js');
const studentJsContent = fs.readFileSync(studentJsPath, 'utf8');
// Tiện ích dùng chung phải nạp trước (giống thứ tự <script> trong index.html).
eval(fs.readFileSync(path.resolve(__dirname, '../js/common.js'), 'utf8'));
eval(studentJsContent);

// Test Runner Helpers
let passedTests = 0;
let totalTests = 0;

function runTest(testName, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✓ [PASS] ${testName}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ [FAIL] ${testName}: ${err.message}`);
    console.error(err.stack);
  }
}

console.log('================================================================');
console.log('🌐 BẮT ĐẦU KIỂM THỬ TỰ ĐỘNG - CỔNG SINH VIÊN & TRA CỨU MSSV (PORTAL QA)');
console.log('================================================================\n');

const secReg = elementsMap['section-student-registration'];
const secTimetable = elementsMap['section-student-timetable'];
// Thẻ "Tra Cứu Ca Trực" riêng đã bị gỡ: ô tra cứu MSSV nay là một hàng
// ngang (#student-lookup-row) nằm TRONG thẻ lịch trực, ngay dưới hai tab
// tháng. Hàng này vẫn bị ẩn/hiện theo đúng trạng thái cổng + cờ công bố.
const lookupRow = elementsMap['student-lookup-row'];
const timetableGrid = elementsMap['student-timetable-grid'];
const secPending = elementsMap['student-schedule-pending-notice'];
const swapCallout = elementsMap['section-student-swap-callout'];
const btnSubmit = elementsMap['btn-submit-reg'];
const inputLookup = elementsMap['input-lookup-mssv'];
const btnLookup = elementsMap['btn-lookup'];
const lookupResult = elementsMap['lookup-result'];

// ============================================================================
// TEST GROUP 1: LOGIC ĐÓNG/MỞ CỔNG & CỜ CÔNG BỐ LỊCH (PUBLISHSCHEDULE)
// ============================================================================

runTest('Portal Visibility: Cổng MỞ và CHƯA CÔNG BỐ (publishSchedule: false) -> Lịch trực bị ẩn, form đăng ký mở', () => {
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'always_open',
    publishSchedule: false
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });

  assert.strictEqual(secReg.style.display, 'block', 'Form đăng ký phải hiển thị khi cổng mở');
  assert.strictEqual(secTimetable.style.display, 'none', 'Bảng lịch trực phải BỊ ẨN khi chưa công bố');
  assert.strictEqual(lookupRow.style.display, 'none', 'Hàng tra cứu MSSV phải BỊ ẨN khi chưa công bố');
  assert.strictEqual(secPending.style.display, 'block', 'Thông báo chờ công bố lịch phải hiển thị');
  assert.strictEqual(swapCallout.style.display, 'flex', 'Nút đổi ca trực luôn giữ nguyên hiển thị');
  assert.strictEqual(btnSubmit.disabled, false, 'Nút submit đăng ký phải khả dụng khi cổng mở');
});

// YÊU CẦU CHỦ SỞ HỮU (đổi hành vi có chủ đích): "Sẽ khoá phần chọn ca nếu công
// bố lịch rồi và ngược lại". Trước đây cổng mở + đã công bố thì CẢ HAI cùng
// hiện, sinh viên sửa được ca rảnh sau khi lịch đã chốt. Nay loại trừ nhau.
runTest('Portal Visibility: Cổng MỞ và ĐÃ CÔNG BỐ (publishSchedule: true) -> KHOÁ chọn ca, chỉ hiện lịch trực + tra cứu', () => {
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'always_open',
    publishSchedule: true
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });

  assert.strictEqual(secReg.style.display, 'none', 'Form đăng ký phải BỊ ẨN khi lịch đã công bố');
  assert.strictEqual(btnSubmit.disabled, true, 'Nút gửi đăng ký phải bị vô hiệu hóa khi lịch đã công bố');
  assert.ok(/công bố/i.test(btnSubmit.innerHTML),
    'Nhãn nút submit phải nói rõ lý do khoá là do lịch đã công bố');
  assert.strictEqual(secTimetable.style.display, 'block', 'Bảng lịch trực ĐƯỢC HIỂN THỊ khi Admin công bố');
  assert.strictEqual(lookupRow.style.display, 'flex', 'Hàng tra cứu MSSV ĐƯỢC HIỂN THỊ khi Admin công bố');
  assert.strictEqual(secPending.style.display, 'none', 'Thông báo chờ phải bị ẩn');
  assert.strictEqual(swapCallout.style.display, 'flex', 'Nút đổi ca luôn giữ nguyên (vẫn đổi ca được)');
});

runTest('Portal Visibility: Banner trạng thái nói rõ lịch đã công bố nên đăng ký đã khoá, và hướng dẫn dùng Đổi ca', () => {
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'always_open',
    publishSchedule: true
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });

  const title = elementsMap['student-reg-status-title'];
  const desc = elementsMap['student-reg-status-desc'];
  const banner = elementsMap['student-reg-status-banner'];
  const lockedNotice = elementsMap['matrix-locked-notice'];

  assert.ok(/công bố/i.test(title.innerHTML) && /kho/i.test(title.innerHTML),
    'Tiêu đề banner phải nêu lịch đã công bố và đăng ký đã khoá');
  assert.ok(/Đổi ca/i.test(desc.innerHTML), 'Mô tả banner phải chỉ sinh viên sang mục Đổi ca');
  assert.ok(banner.className.includes('closed'), 'Banner phải mang màu trạng thái khoá');
  assert.strictEqual(lockedNotice.style.display, 'flex', 'Cảnh báo khoá ma trận phải hiển thị');
  assert.ok(/công bố/i.test(lockedNotice.innerHTML),
    'Cảnh báo khoá ma trận phải nêu lý do là lịch đã công bố');
});

runTest('Portal Visibility: Bỏ công bố (publishSchedule: true -> false) thì MỞ LẠI đăng ký và ẩn lịch', () => {
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'always_open',
    publishSchedule: true
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });
  assert.strictEqual(secReg.style.display, 'none', 'Tiền đề: đang khoá vì đã công bố');

  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'always_open',
    publishSchedule: false
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });

  assert.strictEqual(secReg.style.display, 'block', 'Bỏ công bố -> form đăng ký hiện lại');
  assert.strictEqual(btnSubmit.disabled, false, 'Bỏ công bố -> nút gửi đăng ký khả dụng lại');
  assert.strictEqual(secTimetable.style.display, 'none', 'Bỏ công bố -> lịch trực bị ẩn lại');
  assert.strictEqual(secPending.style.display, 'block', 'Bỏ công bố -> hiện thông báo chờ công bố');
});

runTest('Portal Visibility: Cổng ĐÓNG (mode: closed) -> Form đăng ký bị ẩn hoàn toàn, Lịch trực được hiển thị', () => {
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'closed',
    publishSchedule: false,
    closedNotice: 'Cổng đăng ký đã đóng để chốt lịch chính thức.'
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });

  assert.strictEqual(secReg.style.display, 'none', 'Form đăng ký phải BỊ ẨN khi cổng đóng');
  assert.strictEqual(btnSubmit.disabled, true, 'Nút submit đăng ký phải bị vô hiệu hóa (disabled)');
  assert.strictEqual(secTimetable.style.display, 'block', 'Lịch trực tuần ĐƯỢC HIỂN THỊ khi cổng đóng');
  assert.strictEqual(lookupRow.style.display, 'flex', 'Hàng tra cứu MSSV ĐƯỢC HIỂN THỊ khi cổng đóng');
  assert.strictEqual(secPending.style.display, 'none', 'Thông báo chờ phải bị ẩn');
  assert.strictEqual(swapCallout.style.display, 'flex', 'Nút đổi ca luôn giữ nguyên');
});

runTest('Portal Visibility: Khung giờ time_window - Ngoài giờ (chưa tới hoặc đã hết hạn) tương đương Cổng Đóng', () => {
  // 1. Đã hết hạn (endTime trong quá khứ)
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'time_window',
    startTime: '2020-01-01T00:00',
    endTime: '2020-01-02T00:00',
    publishSchedule: false
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });

  assert.strictEqual(secReg.style.display, 'none', 'Hết hạn đăng ký: Form đăng ký phải bị ẩn');
  assert.strictEqual(btnSubmit.disabled, true, 'Nút submit phải bị vô hiệu hóa');
  assert.strictEqual(secTimetable.style.display, 'block', 'Bảng lịch trực hiển thị');

  // 2. Chưa tới giờ mở (startTime trong tương lai xa)
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'time_window',
    startTime: '2099-01-01T00:00',
    endTime: '2099-01-02T00:00',
    publishSchedule: false
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });

  assert.strictEqual(secReg.style.display, 'none', 'Chưa tới giờ mở: Form đăng ký phải bị ẩn');
  assert.strictEqual(btnSubmit.disabled, true);
  assert.strictEqual(secTimetable.style.display, 'block');
});

runTest('Portal Visibility: Khung giờ time_window - Đang trong thời gian mở đăng ký', () => {
  const past = new Date(Date.now() - 3600000).toISOString();
  const future = new Date(Date.now() + 3600000).toISOString();

  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'time_window',
    startTime: past,
    endTime: future,
    publishSchedule: false
  }));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });

  assert.strictEqual(secReg.style.display, 'block', 'Đang trong khung giờ mở: Form đăng ký hiển thị');
  assert.strictEqual(btnSubmit.disabled, false, 'Nút submit sẵn sàng');
  assert.strictEqual(secTimetable.style.display, 'none', 'publishSchedule = false nên lịch trực bị ẩn');
});

// ============================================================================
// TEST GROUP 1B: CHẶN GỬI ĐĂNG KÝ Ở TẦNG LOGIC & ĐĂNG KÝ NHIỀU CA
// ============================================================================

const inputStudentId = elementsMap['input-studentid'];
const ALL_SHIFTS = ['T2_S', 'T2_C', 'T3_S', 'T3_C', 'T4_S', 'T4_C', 'T5_S', 'T5_C', 'T6_S', 'T6_C'];

/** Một CTV giả có sẵn ca rảnh cả 4 tuần để thử gửi đăng ký. */
function seedStudentWithShifts(shiftsPerWeek) {
  mockLocalStorage.setItem('ts_scheduler_students', JSON.stringify([{
    id: 'sv_test_1',
    studentId: '2102001',
    fullName: 'Nguyễn Văn A',
    role: 'new',
    monthlyAvailableShifts: {
      1: [...shiftsPerWeek], 2: [...shiftsPerWeek], 3: [...shiftsPerWeek], 4: [...shiftsPerWeek]
    },
    availableShifts: [...shiftsPerWeek]
  }]));
}

/** Bắt mọi lần gửi lên Cloud để biết đăng ký có thực sự đi hay bị chặn. */
function captureCloudSubmits() {
  const calls = [];
  global.window.CloudSyncManager = {
    submitRegistration(studentId, payload) {
      calls.push({ studentId, payload });
      return Promise.resolve({ success: true });
    }
  };
  return calls;
}

function setRegConfig(cfg) {
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify(cfg));
  global.window.dispatchEvent({ type: 'storage', key: 'ts_scheduler_reg_config' });
}

function clickSubmit() {
  btnSubmit.dispatchEvent({ type: 'click', preventDefault() {} });
}

runTest('Submit Guard: Đăng ký NHIỀU ca một lần vẫn lưu đủ (10 ca/tuần × 4 tuần = 40 lượt)', () => {
  seedStudentWithShifts(ALL_SHIFTS);
  const calls = captureCloudSubmits();
  setRegConfig({ mode: 'always_open', publishSchedule: false });

  inputStudentId.value = '2102001';
  inputStudentId.dispatchEvent({ type: 'input' });
  clickSubmit();

  assert.strictEqual(calls.length, 1, 'Phải gửi đúng 1 lần lên Cloud khi cổng mở và chưa công bố');
  assert.strictEqual(calls[0].payload.shiftCount, 40,
    'shiftCount phải đếm đủ 40 lượt ca (không bị giới hạn/ép chọn 1 ca)');
  assert.strictEqual(calls[0].payload.shifts[1].length, 10, 'Tuần 1 phải giữ đủ 10 ca');
  assert.strictEqual(calls[0].payload.availableShifts.length, 10,
    'availableShifts là hợp của 10 ca khác nhau trong tháng');
  assert.ok(calls[0].payload.shiftCount <= 100,
    'shiftCount phải nằm trong giới hạn <= 100 mà database.rules.json chấp nhận');

  const saved = JSON.parse(mockLocalStorage.getItem('ts_scheduler_students'))[0];
  assert.strictEqual(saved.monthlyAvailableShifts[3].length, 10, 'Bản ghi cục bộ cũng giữ đủ ca tuần 3');
});

runTest('Submit Guard: Lịch ĐÃ CÔNG BỐ -> processStudentRegistration chặn, KHÔNG gửi lên Cloud', () => {
  seedStudentWithShifts(ALL_SHIFTS);
  const calls = captureCloudSubmits();
  setRegConfig({ mode: 'always_open', publishSchedule: true });

  inputStudentId.value = '2102001';
  clickSubmit();

  assert.strictEqual(calls.length, 0, 'Lịch đã công bố thì tuyệt đối không được gửi đăng ký');
});

runTest('Submit Guard: Chống đua - Admin công bố lịch khi sinh viên đang để form mở thì lần gửi bị chặn', () => {
  seedStudentWithShifts(ALL_SHIFTS);
  const calls = captureCloudSubmits();

  // Sinh viên mở form lúc cổng mở, chưa công bố.
  setRegConfig({ mode: 'always_open', publishSchedule: false });
  inputStudentId.value = '2102001';
  inputStudentId.dispatchEvent({ type: 'input' });
  assert.strictEqual(btnSubmit.disabled, false, 'Tiền đề: nút gửi đang khả dụng');

  // Admin công bố lịch — localStorage đổi NHƯNG KHÔNG phát sự kiện storage
  // (ví dụ cùng tab, hoặc sự kiện bị bỏ lỡ). UI vẫn tưởng còn mở.
  mockLocalStorage.setItem('ts_scheduler_reg_config', JSON.stringify({
    mode: 'always_open',
    publishSchedule: true
  }));

  clickSubmit();

  assert.strictEqual(calls.length, 0,
    'Phải đọc lại cấu hình ngay trước khi gửi và chặn, không dựa vào nút đã disable');
  assert.strictEqual(btnSubmit.disabled, true, 'Sau khi phát hiện, UI phải tự khoá lại');
  assert.strictEqual(secReg.style.display, 'none', 'Form đăng ký phải bị ẩn ngay sau khi phát hiện đã công bố');
});

runTest('Submit Guard: Cổng ĐÓNG -> vẫn chặn gửi như trước (không đổi hành vi cũ)', () => {
  seedStudentWithShifts(ALL_SHIFTS);
  const calls = captureCloudSubmits();
  setRegConfig({ mode: 'closed', publishSchedule: false });

  inputStudentId.value = '2102001';
  clickSubmit();

  assert.strictEqual(calls.length, 0, 'Cổng đóng thì không gửi đăng ký');
});

// ============================================================================
// TEST GROUP 2: TÍNH NĂNG TRA CỨU MSSV KHI LỊCH MỞ VS ĐÓNG
// ============================================================================

runTest('Tra cứu MSSV: Khi hệ thống chưa có dữ liệu lịch phân công -> Hiển thị cảnh báo chưa công bố', () => {
  mockLocalStorage.removeItem('ts_scheduler_schedule_result');
  mockLocalStorage.removeItem('ts_scheduler_month_result');
  mockLocalStorage.removeItem('ts_scheduler_two_week_result');

  inputLookup.value = '2102001';
  btnLookup.dispatchEvent({ type: 'click' });

  assert.strictEqual(lookupResult.style.display, 'flex');
  assert.ok(
    lookupResult.innerHTML.includes('Chưa có lịch trực công bố'),
    'Phải thông báo Ban điều hành đang hoàn thiện phân công'
  );
});

runTest('Tra cứu MSSV: Có lịch 1 tuần -> tô đỏ đúng ô của MSSV và báo số ca', () => {
  const mockSchedule = {
    scheduleTable: {
      T2_S: {
        shiftInfo: { id: 'T2_S', dayKey: 'T2', dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
        oldMember: { studentId: '2102001', fullName: 'Nguyễn Văn A', phone: '0901234567', role: 'old' },
        newMember: { studentId: '2211005', fullName: 'Trần Thị B', phone: '0907654321', role: 'new' },
        status: 'full'
      },
      T3_C: {
        shiftInfo: { id: 'T3_C', dayKey: 'T3', dayName: 'Thứ 3', period: 'Chiều', time: '13:00 - 16:30' },
        oldMember: { studentId: '2102002', fullName: 'Lê Văn C', phone: '0901111222', role: 'old' },
        newMember: { studentId: '2102001', fullName: 'Nguyễn Văn A', phone: '0901234567', role: 'new' },
        status: 'full'
      },
      T4_S: {
        shiftInfo: { id: 'T4_S', dayKey: 'T4', dayName: 'Thứ 4', period: 'Sáng', time: '07:30 - 11:30' },
        oldMember: { studentId: '2102002', fullName: 'Lê Văn C', phone: '0901111222', role: 'old' },
        newMember: null,
        status: 'partial'
      }
    }
  };

  mockLocalStorage.setItem('ts_scheduler_schedule_result', JSON.stringify(mockSchedule));

  inputLookup.value = '2102001';
  btnLookup.dispatchEvent({ type: 'click' });

  // 1. Dòng kết quả: một dòng CHỮ, không còn thẻ CTV điện tử.
  assert.strictEqual(lookupResult.style.display, 'flex');
  assert.ok(lookupResult.innerHTML.includes('2102001'), 'Dòng kết quả phải nhắc lại MSSV đã tra');
  assert.ok(lookupResult.innerHTML.includes('2 ca'), 'Phải đếm đúng 2 ca của MSSV trong tháng');
  assert.ok(!/THẺ LỊCH TRỰC|personal-duty-card/i.test(lookupResult.innerHTML),
    'Tuyệt đối không dựng lại thẻ CTV điện tử trong kết quả tra cứu');

  // 2. Bảng lịch: ĐÚNG hai ô được tô đỏ, và mỗi ô tô đỏ đều có chữ
  //    "Ca của bạn" (không nói trạng thái bằng màu một mình).
  const grid = timetableGrid.innerHTML;
  const mineCells = (grid.match(/shift-duty-slot sv-mine/g) || []).length;
  assert.strictEqual(mineCells, 2, 'Phải tô đỏ đúng 2 ô ca của MSSV, thực tế: ' + mineCells);
  assert.strictEqual((grid.match(/Ca của bạn/g) || []).length, 2,
    'Mỗi ô tô đỏ phải có nhãn chữ "Ca của bạn"');
  assert.ok(grid.includes('sr-only'), 'Phải có câu đầy đủ cho trình đọc màn hình');

  // 3. Agenda điện thoại cũng được tô đỏ y như bảng.
  const agenda = elementsMap['student-agenda-mobile'].innerHTML;
  assert.strictEqual((agenda.match(/sv-agenda-shift sv-mine/g) || []).length, 2,
    'Agenda điện thoại phải tô đỏ đúng 2 ca');
});

runTest('Tra cứu MSSV: Nút "Bỏ tô" hiện khi đang tô và xoá sạch phần tô đỏ', () => {
  inputLookup.value = '2102001';
  btnLookup.dispatchEvent({ type: 'click' });
  const btnClear = elementsMap['btn-lookup-clear'];
  assert.strictEqual(btnClear.hidden, false, 'Đang tô đỏ thì nút Bỏ tô phải hiện');

  btnClear.dispatchEvent({ type: 'click' });
  assert.strictEqual(btnClear.hidden, true, 'Bỏ tô rồi thì nút tự ẩn');
  assert.strictEqual(inputLookup.value, '', 'Bỏ tô thì dọn luôn ô nhập');
  assert.strictEqual(lookupResult.style.display, 'none', 'Dòng kết quả bị ẩn');
  assert.ok(!timetableGrid.innerHTML.includes('sv-mine'), 'Không còn ô nào bị tô đỏ');
  assert.ok(!elementsMap['student-agenda-mobile'].innerHTML.includes('sv-mine'),
    'Agenda cũng không còn ô tô đỏ');
});

runTest('Tra cứu MSSV: Hỗ trợ tìm kiếm không phân biệt chữ hoa / chữ thường (Case-Insensitive)', () => {
  const mockScheduleWithLetters = {
    scheduleTable: {
      T4_S: {
        shiftInfo: { id: 'T4_S', dayKey: 'T4', dayName: 'Thứ 4', period: 'Sáng', time: '07:30 - 11:30' },
        oldMember: { studentId: 'UTE2102', fullName: 'Phạm Minh D', phone: '0912345678', role: 'old' },
        newMember: null,
        status: 'partial'
      }
    }
  };
  mockLocalStorage.setItem('ts_scheduler_schedule_result', JSON.stringify(mockScheduleWithLetters));

  // Tra cứu bằng chữ thường 'ute2102' (còn kèm khoảng trắng) phải khớp MSSV
  // chữ hoa trong dữ liệu — đúng cách so khớp của extractStudentShifts...().
  inputLookup.value = '  ute2102  ';
  btnLookup.dispatchEvent({ type: 'click' });

  assert.ok(timetableGrid.innerHTML.includes('sv-mine'),
    'Tra cứu chữ thường (và có khoảng trắng) phải tô đỏ được ca của MSSV chữ hoa');
  assert.ok(lookupResult.innerHTML.includes('1 ca'), 'Phải đếm đúng 1 ca');
});

runTest('Tra cứu MSSV: MSSV không có ca nào -> báo không tìm thấy và không tô đỏ ô nào', () => {
  inputLookup.value = '9999999';
  btnLookup.dispatchEvent({ type: 'click' });

  assert.strictEqual(lookupResult.style.display, 'flex');
  assert.ok(
    lookupResult.innerHTML.includes('Không tìm thấy ca trực của MSSV'),
    'Phải thông báo rõ ràng không tìm thấy ca trực của MSSV này'
  );
  assert.ok(lookupResult.innerHTML.includes('9999999'));
  assert.ok(!timetableGrid.innerHTML.includes('sv-mine'), 'Không được tô đỏ ô nào');
});

runTest('Tra cứu MSSV: Chuỗi nguy hiểm trong ô nhập phải được escape', () => {
  inputLookup.value = '<img src=x onerror=alert(1)>';
  btnLookup.dispatchEvent({ type: 'click' });

  assert.ok(!lookupResult.innerHTML.includes('<img src=x'),
    'Không được để lọt thẻ <img> từ ô nhập vào dòng kết quả');
  assert.ok(lookupResult.innerHTML.includes('&lt;img'), 'Phải escape thành thực thể HTML');
});

runTest('Tra cứu MSSV: Khi để trống ô nhập hoặc chỉ chứa khoảng trắng -> Hệ thống xử lý an toàn', () => {
  inputLookup.value = '   ';
  btnLookup.dispatchEvent({ type: 'click' });

  assert.strictEqual(
    lookupResult.innerHTML,
    '',
    'Không được hiển thị kết quả rác khi người dùng không nhập MSSV'
  );
  assert.strictEqual(lookupResult.style.display, 'none', 'Dòng kết quả phải bị ẩn');
  assert.ok(!timetableGrid.innerHTML.includes('sv-mine'),
    'Ô nhập trống = bỏ tô, không còn ô nào bị tô đỏ');
});

runTest('Tra cứu MSSV: Lịch 4 tuần -> đổi tuần vẫn giữ phần tô đỏ', () => {
  const mockMonth = {
    month: 10,
    year: 2026,
    weeks: [
      {
        weekNumber: 1,
        scheduleTable: {
          T2_S: {
            shiftInfo: { id: 'T2_S', dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
            oldMember: { studentId: '2102001', fullName: 'Nguyễn Văn A', role: 'old' },
            newMember: { studentId: '2211005', fullName: 'Trần Thị B', role: 'new' }
          }
        }
      },
      { weekNumber: 2, scheduleTable: {} },
      {
        weekNumber: 3,
        scheduleTable: {
          T5_C: {
            shiftInfo: { id: 'T5_C', dayName: 'Thứ 5', period: 'Chiều', time: '13:00 - 16:30' },
            oldMember: { studentId: '2102001', fullName: 'Nguyễn Văn A', role: 'old' },
            newMember: { studentId: '2211006', fullName: 'Vũ Quốc C', role: 'new' }
          }
        }
      },
      { weekNumber: 4, scheduleTable: {} }
    ]
  };

  mockLocalStorage.setItem('ts_scheduler_month_result', JSON.stringify(mockMonth));
  mockLocalStorage.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 10, year: 2026 }));

  const helper = global.window.studentTestHelper;
  helper.goToTodayWeek();

  inputLookup.value = '2102001';
  btnLookup.dispatchEvent({ type: 'click' });

  // Cả tháng có 2 ca (Tuần 1 và Tuần 3); dòng kết quả nói thêm số ca của
  // TUẦN ĐANG XEM nên người đọc không phải tự đếm.
  assert.ok(lookupResult.innerHTML.includes('2 ca'), 'Phải đếm 2 ca cho cả tháng');
  assert.ok(lookupResult.innerHTML.includes('tuần đang xem'),
    'Dòng kết quả phải nói số ca của tuần đang xem');

  // Lùi về Tuần 1: ô T2_S phải được tô đỏ mà KHÔNG cần bấm Tra Cứu lại.
  let guard = 0;
  while (helper.getTimetableView().week !== 1 && guard++ < 8) {
    helper.stepTimetableWeek(-1);
  }
  assert.strictEqual(helper.getTimetableView().week, 1, 'Phải lùi được về Tuần 1');
  assert.strictEqual(helper.getTimetableView().lookupMssv, '2102001',
    'MSSV tra cứu phải còn nguyên trong state sau khi đổi tuần');
  assert.ok(timetableGrid.innerHTML.includes('sv-mine'),
    'Đổi tuần thì phần tô đỏ phải được vẽ lại, không mất');

  // Tuần 2 không có ca nào của MSSV này -> không ô nào tô đỏ, nhưng dòng kết
  // quả vẫn còn và vẫn đếm đủ 2 ca của cả tháng.
  helper.stepTimetableWeek(1);
  assert.strictEqual(helper.getTimetableView().week, 2);
  assert.ok(!timetableGrid.innerHTML.includes('sv-mine'), 'Tuần 2 không có ca của MSSV');
  assert.ok(lookupResult.innerHTML.includes('2 ca'), 'Dòng kết quả vẫn đếm 2 ca cả tháng');
});

// ============================================================================
// TEST GROUP 3: ĐIỀU HƯỚNG TUẦN (Tuần trước · Tuần hiện tại · Tuần sau)
// ============================================================================

runTest('Tuần: resolveTodayWeek chọn đúng tuần cho mọi mốc khó', () => {
  const helper = global.window.studentTestHelper;
  // Tháng 11/2026: Thứ Hai đầu tiên là 02/11. Bốn tuần: 02-06, 09-13, 16-20, 23-27.
  const weeks = helper.getMonthWeeksConfig(11, 2026);
  assert.strictEqual(weeks.length, 4, 'Tiền đề: tháng 11/2026 có 4 tuần hành chính');

  // Giữa tuần
  assert.deepStrictEqual(helper.resolveTodayWeek(weeks, new Date(2026, 10, 11)),
    { week: 2, position: 'inside' }, 'Thứ Tư 11/11 nằm trong Tuần 2');
  // Hai mép của tuần làm việc
  assert.strictEqual(helper.resolveTodayWeek(weeks, new Date(2026, 10, 9)).week, 2);
  assert.strictEqual(helper.resolveTodayWeek(weeks, new Date(2026, 10, 13)).week, 2);
  // Thứ Bảy / Chủ Nhật -> tuần SAU (tuần sắp trực)
  assert.deepStrictEqual(helper.resolveTodayWeek(weeks, new Date(2026, 10, 14)),
    { week: 3, position: 'weekend' }, 'Thứ Bảy 14/11 -> Tuần 3');
  assert.deepStrictEqual(helper.resolveTodayWeek(weeks, new Date(2026, 10, 15)),
    { week: 3, position: 'weekend' }, 'Chủ Nhật 15/11 -> Tuần 3');
  // Cuối tuần nằm SAU tuần cuối thì kẹp về tuần cuối
  assert.deepStrictEqual(helper.resolveTodayWeek(weeks, new Date(2026, 10, 28)),
    { week: 4, position: 'after' }, 'Thứ Bảy 28/11 đã qua tuần cuối -> Tuần 4');
  // Trước tháng / sau tháng
  assert.deepStrictEqual(helper.resolveTodayWeek(weeks, new Date(2026, 9, 20)),
    { week: 1, position: 'before' }, 'Hôm nay trước tháng -> Tuần 1');
  assert.deepStrictEqual(helper.resolveTodayWeek(weeks, new Date(2026, 11, 25)),
    { week: 4, position: 'after' }, 'Hôm nay sau tháng -> Tuần cuối');
  // Không có dữ liệu tuần nào
  assert.deepStrictEqual(helper.resolveTodayWeek([], new Date(2026, 10, 11)),
    { week: 1, position: 'unknown' });
});

runTest('Tuần: bước qua mép tháng đi đúng sang tháng trước rồi quay lại', () => {
  const helper = global.window.studentTestHelper;
  const prevWeeks = helper.getMonthWeeksConfig(9, 2026);
  const curWeeks = helper.getMonthWeeksConfig(10, 2026);

  // Có lịch lưu trữ tháng trước: chuỗi là 4 tuần tháng 9 + 4 tuần tháng 10.
  const seq = helper.buildTimetableWeekSequence(prevWeeks, curWeeks, true);
  assert.strictEqual(seq.length, 8);
  assert.deepStrictEqual(seq[0], { month: 'prev', week: 1 });
  assert.deepStrictEqual(seq[7], { month: 'current', week: 4 });

  // Tuần 1 tháng hiện tại -> lùi sang tuần CUỐI tháng trước, và ngược lại.
  assert.deepStrictEqual(helper.stepWeekSequence(seq, 'current', 1, -1), { month: 'prev', week: 4 });
  assert.deepStrictEqual(helper.stepWeekSequence(seq, 'prev', 4, 1), { month: 'current', week: 1 });
  // Hai biên: không có gì để đi tiếp (nút phải bị vô hiệu hoá).
  assert.strictEqual(helper.stepWeekSequence(seq, 'prev', 1, -1), null);
  assert.strictEqual(helper.stepWeekSequence(seq, 'current', 4, 1), null);

  // KHÔNG có lịch lưu trữ tháng trước: chuỗi chỉ còn tháng hiện tại, nên
  // "Tuần trước" ở Tuần 1 phải tắt chứ không nhảy vào một tháng trống.
  const seqNoPrev = helper.buildTimetableWeekSequence(prevWeeks, curWeeks, false);
  assert.strictEqual(seqNoPrev.length, 4);
  assert.strictEqual(helper.stepWeekSequence(seqNoPrev, 'current', 1, -1), null);
});

// aria-disabled đi kèm được kiểm ở tests/e2e/smoke.spec.js (DOM thật): mock
// DOM của suite này có setAttribute rỗng nên chỉ đọc được thuộc tính disabled.
runTest('Tuần: nút biên bị vô hiệu hoá thật (disabled), không chỉ đổi màu', () => {
  const helper = global.window.studentTestHelper;
  const btnPrev = elementsMap['btn-student-week-prev'];
  const btnNext = elementsMap['btn-student-week-next'];
  const btnToday = elementsMap['btn-student-week-today'];

  // Máy này không có lịch lưu trữ tháng 09/2026 -> chỉ có 4 tuần tháng hiện tại.
  let guard = 0;
  while (helper.getTimetableView().week !== 1 && guard++ < 8) helper.stepTimetableWeek(-1);
  assert.strictEqual(btnPrev.disabled, true,
    'Ở Tuần 1 mà máy không có lịch tháng trước thì nút Tuần trước phải tắt');
  assert.strictEqual(btnNext.disabled, false, 'Tuần sau vẫn bấm được');

  guard = 0;
  while (helper.getTimetableView().week !== 4 && guard++ < 8) helper.stepTimetableWeek(1);
  assert.strictEqual(btnNext.disabled, true, 'Ở tuần cuối thì nút Tuần sau phải tắt');
  assert.strictEqual(btnPrev.disabled, false);

  // Nút "Tuần hiện tại" chỉ được bấm xuống khi tuần đang xem THẬT SỰ chứa hôm
  // nay. Tháng đang áp dụng của suite này là 10/2026, nên khi chạy ngoài tháng
  // đó thì resolveTodayWeek() trả position 'before'/'after' (tuần đã bị kẹp) —
  // lúc ấy nút phải KHÔNG được bấm xuống.
  helper.goToTodayWeek();
  const pos = helper.todayWeekInfo().position;
  const realTodayWeek = pos === 'inside' || pos === 'weekend';
  assert.strictEqual(btnToday.classList.contains('active'), realTodayWeek,
    'Nút Tuần hiện tại chỉ bấm xuống khi tuần đang xem đúng là tuần chứa hôm nay'
    + ' (position hiện tại: ' + pos + ')');
});

// --------------------------------------------------------------------------
// TEST GROUP 3b: HỒI QUY GĐ5b — những chỗ nhãn/nút nói SAI sự thật
// --------------------------------------------------------------------------

runTest('Tuần: hôm nay ngoài tháng đang áp dụng thì nhãn KHÔNG nói "tuần này"', () => {
  const helper = global.window.studentTestHelper;
  const label = elementsMap['student-week-label'];
  helper.goToTodayWeek();
  const pos = helper.todayWeekInfo().position;
  if (pos === 'inside' || pos === 'weekend') {
    assert.ok(label.textContent.includes('tuần này'),
      'Tuần chứa hôm nay thì nhãn phải nói "tuần này"');
  } else {
    assert.ok(!label.textContent.includes('tuần này'),
      'Hôm nay ngoài tháng đang áp dụng: nhãn aria-live KHÔNG được nói "tuần này"'
      + ' (đang là: ' + label.textContent + ')');
    assert.ok(label.textContent.includes('hôm nay ngoài'),
      'Phải nói bằng CHỮ rằng hôm nay nằm ngoài tháng đang áp dụng');
  }
});

runTest('Tuần: Tuần 1 tháng hiện tại là biên trái — không lùi sang tháng trước', () => {
  const helper = global.window.studentTestHelper;
  const btnPrev = elementsMap['btn-student-week-prev'];
  const btnNext = elementsMap['btn-student-week-next'];

  // Bộ chọn "Tháng trước" đã bỏ: không còn nút nào trong DOM.
  assert.strictEqual(elementsMap['btn-month-prev'] || null, null,
    'Không còn nút "Tháng trước"');

  helper.goToTodayWeek();
  for (let i = 0; i < 8; i++) helper.stepTimetableWeek(-1);
  assert.deepStrictEqual(
    { month: helper.getTimetableView().month, week: helper.getTimetableView().week },
    { month: 'current', week: 1 },
    'Lùi hết cỡ phải dừng ở Tuần 1 của tháng đang áp dụng, không sang tháng trước');
  assert.strictEqual(btnPrev.disabled, true, 'Ở Tuần 1 thì "Tuần trước" phải tắt');
  assert.strictEqual(btnNext.disabled, false, '"Tuần sau" vẫn bấm được');
});

runTest('Tra cứu: dữ liệu đổi ở NỀN thì tô lại theo state, không đọc ô nhập', () => {
  const helper = global.window.studentTestHelper;
  const toastsBefore = elementsMap['toast-container'] ? elementsMap['toast-container'].innerHTML : '';

  helper.goToTodayWeek();
  inputLookup.value = '2102001';
  btnLookup.dispatchEvent({ type: 'click' });
  const statusAfterLookup = lookupResult.innerHTML;
  assert.ok(statusAfterLookup.includes('2102001'));

  // Người dùng xoá ô nhập mà KHÔNG bấm Tra Cứu, rồi Cloud/tab khác đẩy dữ liệu
  // mới về. Phần tô đỏ phải giữ nguyên theo MSSV đang tra, không bị xoá và
  // không bắn toast "Vui lòng nhập MSSV".
  inputLookup.value = '';
  helper.refreshLookupAfterDataChange();
  assert.strictEqual(helper.getTimetableView().lookupMssv, '2102001',
    'Sự kiện nền không được xoá MSSV đang tô đỏ');
  assert.ok(lookupResult.innerHTML.includes('2102001'),
    'Dòng kết quả vẫn nói về MSSV đang tra cứu');

  // Gõ dở MSSV của người khác cũng không được âm thầm đổi người đang tô đỏ.
  inputLookup.value = '2211005';
  helper.refreshLookupAfterDataChange();
  assert.ok(!lookupResult.innerHTML.includes('2211005'),
    'MSSV gõ dở trong ô nhập không được thay MSSV đang tô đỏ');
  assert.strictEqual(toastsBefore, elementsMap['toast-container']
    ? elementsMap['toast-container'].innerHTML
    : '', 'Sự kiện nền không được bắn toast cảnh báo');

  inputLookup.value = '';
  helper.clearLookupHighlight({ silent: true });
});

runTest('Tra cứu: MSSV lưu kèm khoảng trắng -> bảng tô đỏ và dòng kết quả KHỚP nhau', () => {
  const helper = global.window.studentTestHelper;
  const monthStore = {
    month: 10,
    year: 2026,
    timestamp: Date.now(),
    weeks: [1, 2, 3, 4].map(w => ({
      weekNumber: w,
      month: 10,
      year: 2026,
      scheduleTable: w === 1 ? {
        T2_S: {
          shiftInfo: { id: 'T2_S', dayKey: 'T2', dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
          capacity: 1,
          // Payload cũ / từ Cloud có thể còn khoảng trắng quanh MSSV.
          oldMember: { studentId: ' 9999001 ', fullName: 'Người Có Khoảng Trắng' },
          newMember: null,
          status: 'full'
        }
      } : {}
    }))
  };
  mockLocalStorage.setItem('ts_scheduler_month_result', JSON.stringify(monthStore));
  mockLocalStorage.removeItem('ts_scheduler_schedule_result');
  mockLocalStorage.setItem('ts_scheduler_active_month_v1', JSON.stringify({ month: 10, year: 2026 }));

  let guard = 0;
  while (helper.getTimetableView().week !== 1 && guard++ < 8) helper.stepTimetableWeek(-1);
  inputLookup.value = '9999001';
  btnLookup.dispatchEvent({ type: 'click' });

  assert.ok(timetableGrid.innerHTML.includes('sv-mine'), 'Ô đó phải được tô đỏ');
  assert.ok(!lookupResult.innerHTML.includes('Không tìm thấy'),
    'Dòng kết quả không được nói "không tìm thấy" khi bảng đang tô đỏ ô đó: '
    + lookupResult.innerHTML);
  assert.ok(lookupResult.innerHTML.includes('1 ca'), 'Phải đếm đúng 1 ca');

  inputLookup.value = '';
  helper.clearLookupHighlight({ silent: true });
});

runTest('Tra cứu: kho lưu kiểu cũ (một tuần) -> số ca "tuần đang xem" khớp ô đỏ', () => {
  const helper = global.window.studentTestHelper;
  // Máy THUẦN kiểu cũ: không có chút dữ liệu tháng nào. Bảng 1 tuần chỉ còn
  // được vẽ trong đúng trường hợp này (D4) — có ACTIVE_MONTH / lịch tháng /
  // kho mọi tháng thì nó bị bỏ qua, xem tests/student_d4_week_guards.test.js.
  mockLocalStorage.removeItem('ts_scheduler_month_result');
  mockLocalStorage.removeItem('ts_scheduler_two_week_result');
  mockLocalStorage.removeItem('ts_scheduler_all_months_v1');
  mockLocalStorage.removeItem('ts_scheduler_active_month_v1');
  mockLocalStorage.setItem('ts_scheduler_schedule_result', JSON.stringify({
    timestamp: Date.now(),
    scheduleTable: {
      T2_S: {
        shiftInfo: { id: 'T2_S', dayKey: 'T2', dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
        capacity: 1,
        oldMember: { studentId: '2102001', fullName: 'Nguyễn Văn An' },
        newMember: null,
        status: 'full'
      }
    }
  }));

  inputLookup.value = '2102001';
  btnLookup.dispatchEvent({ type: 'click' });

  // Kho kiểu cũ chỉ có MỘT bảng và tuần nào cũng vẽ lại đúng bảng đó, nên số
  // ca của "tuần đang xem" phải bằng số ô đỏ thật trên bảng ở MỌI tuần.
  for (let w = 1; w <= 4; w++) {
    let guard = 0;
    while (helper.getTimetableView().week !== w && guard++ < 8) {
      helper.stepTimetableWeek(helper.getTimetableView().week < w ? 1 : -1);
    }
    const painted = (timetableGrid.innerHTML.match(/shift-duty-slot sv-mine/g) || []).length;
    assert.strictEqual(helper.getTimetableView().viewWeekCount, painted,
      `Tuần ${w}: số ca báo ở dòng kết quả (${helper.getTimetableView().viewWeekCount})`
      + ` phải bằng số ô đỏ trên bảng (${painted})`);
    assert.ok(lookupResult.innerHTML.includes(`tuần đang xem: <strong>${painted} ca</strong>`),
      `Tuần ${w}: dòng kết quả phải nói ${painted} ca`);
  }

  inputLookup.value = '';
  helper.clearLookupHighlight({ silent: true });
});

console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests/totalTests)*100)}%)`);
console.log('================================================================\n');

if (passedTests !== totalTests) {
  process.exit(1);
} else {
  process.exit(0);
}
