/**
 * ============================================================================
 * HỒI QUY CỔNG SINH VIÊN: 3 LỖI ĐÃ SỬA
 * ============================================================================
 * 1. Tuần 4 của tháng 12 vắt qua năm mới phải in đúng năm kết thúc
 *    (28/12/2026 - 01/01/2027, không phải 01/01/2026).
 * 2. Không được TỰ SINH lịch tháng trước khi kho lưu trữ trống — phải trả
 *    null để giao diện hiện trạng thái trống thay vì lịch bịa.
 * 3. a11y_modal.js phải theo dõi cả style (modal mở bằng display:flex),
 *    quản lý trạng thái mở bằng WeakSet và ngắt observer khi rời trang.
 *
 * File này nạp js/student.js THẬT trong sandbox VM, không chép lại logic.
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
    testsFailed++;
  }
}

console.log('--- KIỂM THỬ HỒI QUY CỔNG SINH VIÊN (TUẦN/NĂM, LỊCH THÁNG TRƯỚC, A11Y MODAL) ---');

const studentJsPath = path.resolve(__dirname, '../js/student.js');
const a11yJsPath = path.resolve(__dirname, '../js/a11y_modal.js');

/**
 * Dựng sandbox DOM tối thiểu và nạp các module thật theo đúng thứ tự
 * index.html: month_calendar -> scheduler -> common -> student.
 */
function bootStudentPortal(options = {}) {
  const store = Object.assign({}, options.store || {});

  const storage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); }
  };

  const errors = [];

  function makeEl(id) {
    const el = {
      id,
      value: '',
      style: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      dataset: {},
      textContent: '',
      innerHTML: '',
      checked: false,
      disabled: false,
      children: [],
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {},
      setAttribute() {},
      getAttribute: () => null,
      removeAttribute() {},
      appendChild() {},
      remove() {},
      closest: () => null,
      focus() {},
      scrollIntoView() {},
      getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 })
    };
    return el;
  }

  const elementCache = {};
  const document = {
    readyState: 'complete',
    body: makeEl('body'),
    documentElement: makeEl('html'),
    getElementById: (id) => {
      if (!elementCache[id]) elementCache[id] = makeEl(id);
      return elementCache[id];
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => makeEl(tag),
    createTextNode: (t) => ({ textContent: t }),
    addEventListener: (type, fn) => { (document._listeners[type] = document._listeners[type] || []).push(fn); },
    removeEventListener() {},
    dispatchEvent: () => true,
    activeElement: null,
    _listeners: {}
  };

  const sandboxWindow = {
    localStorage: storage,
    sessionStorage: storage,
    document,
    console: { log() {}, warn() {}, error() {} },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    setInterval: () => 0,
    clearInterval: (id) => clearInterval(id),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => true,
    confirm: () => true,
    alert: (m) => { errors.push(String(m)); },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) }),
    Event: function (type) { this.type = type; },
    CustomEvent: function (type, p) { this.type = type; this.detail = p ? p.detail : null; },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    Blob: function () {},
    URL: { createObjectURL: () => '', revokeObjectURL() {} },
    MutationObserver: function () { return { observe() {}, disconnect() {} }; },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    innerWidth: 1280,
    innerHeight: 900,
    scrollY: 0,
    location: { href: 'http://localhost/index.html' },
    SchedulerEngine: undefined,
    MonthCalendarHelper: undefined,
    SampleDataManager: undefined,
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
    setInterval: () => 0,
    clearInterval: () => 0,
    Event: sandboxWindow.Event,
    CustomEvent: sandboxWindow.CustomEvent,
    MutationObserver: sandboxWindow.MutationObserver,
    getComputedStyle: sandboxWindow.getComputedStyle,
    fetch: sandboxWindow.fetch,
    Blob: sandboxWindow.Blob,
    URL: sandboxWindow.URL,
    requestAnimationFrame: sandboxWindow.requestAnimationFrame
  };
  sandbox.globalThis = sandbox;

  vm.createContext(sandbox);

  ['js/month_calendar.js', 'js/scheduler.js', 'js/common.js', 'js/event_board.js'].forEach(rel => {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8'), sandbox, { filename: rel });
  });

  // Đếm số lần sinh lịch tự động — nếu getPrevMonthSchedule còn gọi
  // runMonthSchedule thì test sẽ bắt được.
  let runMonthScheduleCalls = 0;
  if (sandboxWindow.SchedulerEngine) {
    sandboxWindow.SchedulerEngine.runMonthSchedule = function () {
      runMonthScheduleCalls++;
      return { month: 9, year: 2026, weeks: [] };
    };
  }

  vm.runInContext(fs.readFileSync(studentJsPath, 'utf8'), sandbox, { filename: 'js/student.js' });

  return {
    store,
    storage,
    sandbox,
    window: sandboxWindow,
    document,
    errors,
    getRunMonthScheduleCalls: () => runMonthScheduleCalls
  };
}

// ===========================================================================
// TEST 1: Tuần 4 tháng 12/2026 vắt qua năm mới -> năm kết thúc phải là 2027
// ===========================================================================
runTest('Tuần CUỐI tháng 12/2026 in fullRange 28/12/2026 - 01/01/2027', () => {
  const { window: w } = bootStudentPortal();
  assert.strictEqual(typeof w.studentTestHelper.getMonthWeeksConfig, 'function',
    'studentTestHelper phải export getMonthWeeksConfig để test gọi được');

  // 12/2026 có 5 tuần (quy tắc "tuần thuộc tháng chứa ngày thứ Năm"), nên
  // tuần vắt sang năm mới là tuần 5 chứ không còn là tuần 4.
  const weeks = w.studentTestHelper.getMonthWeeksConfig(12, 2026);
  assert.strictEqual(weeks.length, 5, 'Phải có đúng 5 tuần');

  const weekLast = weeks[weeks.length - 1];
  assert.strictEqual(weekLast.weekNumber, 5, 'Tuần cuối phải có weekNumber = 5');
  assert.strictEqual(weekLast.startDateStr, '28/12', `Ngày bắt đầu tuần cuối phải là 28/12, thực tế ${weekLast.startDateStr}`);
  assert.strictEqual(weekLast.endDateStr, '01/01', `Ngày kết thúc tuần cuối phải là 01/01, thực tế ${weekLast.endDateStr}`);
  assert.strictEqual(weekLast.fullRange, '28/12/2026 - 01/01/2027',
    `fullRange phải vắt đúng sang năm 2027, thực tế "${weekLast.fullRange}"`);
  assert.ok(!weekLast.fullRange.endsWith('/2026'),
    `Năm kết thúc KHÔNG được là 2026: "${weekLast.fullRange}"`);
});

// ===========================================================================
// TEST 2: Tuần bình thường trong tháng 10/2026 giữ nguyên năm ở cả 2 đầu
// ===========================================================================
runTest('Tuần bình thường tháng 10/2026 giữ cùng năm 2026 ở start/end', () => {
  const { window: w } = bootStudentPortal();
  const weeks = w.studentTestHelper.getMonthWeeksConfig(10, 2026);
  assert.strictEqual(weeks.length, 4);

  weeks.forEach((week, idx) => {
    const parts = String(week.fullRange).split(' - ');
    assert.strictEqual(parts.length, 2, `Tuần ${idx + 1} fullRange sai định dạng: ${week.fullRange}`);
    assert.ok(parts[0].endsWith('/2026'), `Tuần ${idx + 1} ngày bắt đầu phải là năm 2026: ${parts[0]}`);
    assert.ok(parts[1].endsWith('/2026'), `Tuần ${idx + 1} ngày kết thúc phải là năm 2026: ${parts[1]}`);
  });
});

// ===========================================================================
// TEST 3: Kho lưu trữ trống -> getPrevMonthSchedule() trả null, không bịa lịch
// ===========================================================================
runTest('getPrevMonthSchedule trả null khi ALL_MONTHS/WEB_BACKUPS/PREV cache đều trống', () => {
  const { window: w, store, getRunMonthScheduleCalls } = bootStudentPortal();

  assert.strictEqual(typeof w.studentTestHelper.getPrevMonthSchedule, 'function',
    'studentTestHelper phải export getPrevMonthSchedule');

  // Đảm bảo đúng điều kiện "trống" (student.js có thể chưa ghi gì, nhưng kiểm cho chắc).
  assert.ok(!store.ts_scheduler_all_months_v1, 'ALL_MONTHS phải trống trước khi gọi');
  assert.ok(!store.ts_scheduler_web_backups_v1, 'WEB_BACKUPS phải trống trước khi gọi');
  assert.ok(!store.ts_scheduler_prev_month_result, 'PREV_MONTH_SCHEDULE phải trống trước khi gọi');

  const result = w.studentTestHelper.getPrevMonthSchedule();

  assert.strictEqual(result, null,
    `Phải trả null khi không có dữ liệu lưu trữ, thực tế: ${JSON.stringify(result)}`);
  assert.strictEqual(getRunMonthScheduleCalls(), 0,
    'KHÔNG được gọi SchedulerEngine.runMonthSchedule để tự sinh lịch tháng trước');
  assert.ok(!store.ts_scheduler_prev_month_result,
    'KHÔNG được ghi lịch tự sinh vào cache PREV_MONTH_SCHEDULE');
});

// ===========================================================================
// TEST 4: Dữ liệu lưu trữ THẬT vẫn được trả về (không phá tính năng cũ)
// ===========================================================================
runTest('getPrevMonthSchedule vẫn đọc được lịch thật từ kho ALL_MONTHS', () => {
  const archived = {
    month: 9,
    year: 2026,
    weeks: [{ weekNumber: 1, scheduleTable: { T2_S: { status: 'full' } } }]
  };
  const { window: w } = bootStudentPortal({
    store: {
      ts_scheduler_all_months_v1: JSON.stringify({ '2026-09': archived })
    }
  });

  const result = w.studentTestHelper.getPrevMonthSchedule();
  assert.ok(result, 'Phải trả về lịch lưu trữ thật');
  assert.strictEqual(result.month, 9);
  assert.strictEqual(result.year, 2026);
  assert.strictEqual(JSON.stringify(result.weeks), JSON.stringify(archived.weeks),
    'Lịch lưu trữ phải được giữ nguyên nội dung');
});

// ===========================================================================
// TEST 5: a11y_modal không còn câu lệnh rỗng `observer.disconnect;`
// ===========================================================================
runTest('a11y_modal.js không còn câu lệnh rỗng observer.disconnect;', () => {
  const src = fs.readFileSync(a11yJsPath, 'utf8');
  assert.ok(!/(^|\n)\s*observer\.disconnect\s*;\s*(\n|$)/.test(src),
    'Phải bỏ câu lệnh rỗng `observer.disconnect;` (không có dấu ngoặc gọi hàm)');
  assert.ok(/observer\.disconnect\(\)/.test(src),
    'Observer vẫn phải được disconnect() thật khi dọn dẹp');
});

// ===========================================================================
// TEST 6: Observer theo dõi style + WeakSet + chỉ gọi khi trạng thái đổi
// ===========================================================================
runTest('a11y_modal.js theo dõi class+style, dùng WeakSet và chặn gọi lặp', () => {
  const src = fs.readFileSync(a11yJsPath, 'utf8');

  const observeCall = src.match(/observer\.observe\([\s\S]{0,400}?\);/);
  assert.ok(observeCall, 'Phải có lời gọi observer.observe');
  assert.ok(/attributeFilter:\s*\[[^\]]*['"]class['"][^\]]*['"]style['"]/.test(observeCall[0]),
    'attributeFilter phải chứa cả class và style để bắt modal mở bằng style.display');

  assert.ok(/new WeakSet\(\)/.test(src),
    'Phải dùng WeakSet để theo dõi các modal đang mở');
  assert.ok(/openModals\.has\(modal\)/.test(src),
    'Phải kiểm tra trạng thái cũ trước khi gọi onModalOpened/onModalClosed');
  assert.ok(/openModals\.add\(modal\)/.test(src),
    'Phải đánh dấu modal đã mở trong WeakSet');
  assert.ok(/openModals\.delete\(modal\)/.test(src),
    'Phải gỡ modal khỏi WeakSet khi đóng');
  assert.ok(/style\.display/.test(src) || /hasOpenState/.test(src),
    'Phải nhận diện modal đang hiển thị qua style.display');
});

// ===========================================================================
// TEST 7: Ngắt observer khi pagehide + có guard môi trường không có window
// ===========================================================================
runTest('a11y_modal.js disconnect observer trên pagehide và guard window', () => {
  const src = fs.readFileSync(a11yJsPath, 'utf8');

  const pagehideBlock = src.match(/addEventListener\(\s*['"]pagehide['"][\s\S]{0,400}?disconnect\(\)/);
  assert.ok(pagehideBlock,
    'Phải đăng ký pagehide và gọi observer.disconnect() bên trong');
  assert.ok(/typeof window !== 'undefined'/.test(src),
    'Phải guard `typeof window !== \'undefined\'` cho môi trường không có window');
  assert.ok(/document\.addEventListener\(\s*['"]keydown['"]\s*,\s*handleKeydown/.test(src),
    'Vẫn phải giữ focus trap qua keydown như trước');
});

// ===========================================================================
// TEST 7b: Public payload chỉ có allMonthSchedules + activeMonth
// ===========================================================================
runTest('Đọc được lịch tháng đang áp dụng từ allMonthSchedules khi thiếu monthSchedule', () => {
  const archived = {
    month: 11,
    year: 2026,
    weeks: [{ weekNumber: 1, scheduleTable: { T2_S: { status: 'full' } } }]
  };
  const { window: w } = bootStudentPortal({
    store: {
      ts_scheduler_active_month_v1: JSON.stringify({ month: 11, year: 2026 }),
      ts_scheduler_all_months_v1: JSON.stringify({ '2026-11': archived })
    }
  });
  const schedule = w.studentTestHelper.readMonthScheduleStore();
  assert.ok(schedule, 'Phải tìm được lịch trong allMonthSchedules');
  assert.strictEqual(schedule.month, 11);
  assert.strictEqual(schedule.weeks[0].scheduleTable.T2_S.status, 'full');
});

// ===========================================================================
// TEST 8: Ca nền 1 người vẫn hiển thị đủ người thêm thứ 2/thứ 3
// ===========================================================================
runTest('Ca 1 người/ca có người thêm: hiển thị đủ 3 người, trạng thái đủ + số thêm', () => {
  const { window: w } = bootStudentPortal();
  const student = (id, studentId, fullName, role) => ({ id, studentId, fullName, role });

  const slot = {
    capacity: 1,
    status: 'full',
    shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
    oldMember: student('s1', '2102001', 'Nguyen Van A', 'old'),
    newMember: student('s2', '2211005', 'Tran Thi B', 'new'),
    thirdMember: student('s3', '2311007', 'Le Van C', 'new')
  };
  const html = w.studentTestHelper.renderReadOnlyShiftSlot('T2_S', slot);
  ['Nguyen Van A', 'Tran Thi B', 'Le Van C'].forEach(name => {
    assert.ok(html.includes(name), `Phải hiển thị ${name} dù mức nền là 1 người`);
  });
  assert.ok(html.includes('✓ Đủ 1 bạn · +2 thêm'),
    'Trạng thái phải ghi đủ người chính và số người thêm');
  assert.ok(!/Chính Thức|Tập Sự|Người thứ 3/.test(html),
    'Thẻ ca công khai không được gắn nhãn phân loại vai trò');
});

runTest('Ca 2 người/ca có người thêm thứ 3: hiển thị 3 người và +1 thêm', () => {
  const { window: w } = bootStudentPortal();
  const student = (id, studentId, fullName, role) => ({ id, studentId, fullName, role });
  const slot = {
    capacity: 2,
    status: 'full',
    shiftInfo: { dayName: 'Thứ 3', period: 'Chiều', time: '13:00 - 16:30' },
    oldMember: student('s1', '2102001', 'Nguyen Van A', 'old'),
    newMember: student('s2', '2211005', 'Tran Thi B', 'new'),
    thirdMember: student('s3', '2311007', 'Le Van C', 'new')
  };
  const html = w.studentTestHelper.renderReadOnlyShiftSlot('T3_C', slot);
  ['Nguyen Van A', 'Tran Thi B', 'Le Van C'].forEach(name => {
    assert.ok(html.includes(name), `Phải hiển thị ${name}`);
  });
  assert.ok(html.includes('✓ Đủ 2 bạn · +1 thêm'), 'Trạng thái phải ghi đủ 2 người nền + 1 thêm');
});

// ===========================================================================
// TEST 9: Trích xuất ca cá nhân của người thêm vẫn thấy người chính + người thêm
// ===========================================================================
runTest('Người thêm thứ 2 ở ca nền 1 người vẫn thấy người chính và người thêm thứ 3', () => {
  const { window: w } = bootStudentPortal();
  const student = (id, studentId, fullName, role) => ({ id, studentId, fullName, role });
  const schedule = {
    weeks: [{
      scheduleTable: {
        T2_S: {
          capacity: 1,
          oldMember: student('s1', '2102001', 'Nguyen Van A', 'old'),
          newMember: student('s2', '2211005', 'Tran Thi B', 'new'),
          thirdMember: student('s3', '2311007', 'Le Van C', 'new')
        }
      }
    }]
  };
  const mine = w.studentTestHelper.extractStudentShiftsFromSchedule('2211005', schedule);
  assert.strictEqual(mine.length, 1);
  assert.strictEqual(mine[0].capacity, 1);
  // H24 (đổi so với bản cũ): trước đây test canh `selfPosition === 'new'` và
  // canh ĐÚNG người ở ô oldMember là "bạn trực cùng" — tức canh chính cái thứ
  // tự theo vai trò. Nay thứ tự theo họ tên, nên chỉ canh: thấy ĐỦ cả hai bạn
  // trực cùng, và không có trường vai trò nào trong kết quả.
  assert.strictEqual(mine[0].selfName, 'Tran Thi B');
  const companions = [mine[0].partnerName, mine[0].thirdName].sort();
  assert.deepStrictEqual(companions, ['Le Van C', 'Nguyen Van A'],
    'Phải thấy đủ cả hai bạn trực cùng, bất kể thứ tự');
  assert.strictEqual(mine[0].selfPosition, undefined, 'Không còn trường selfPosition theo vai trò');
  assert.strictEqual(mine[0].selfRole, undefined, 'Không còn trường selfRole');
  assert.ok(!/"(old|new)"/.test(JSON.stringify(mine)),
    `Kết quả tra cứu không được chứa giá trị vai trò: ${JSON.stringify(mine)}`);
});

// ===========================================================================
// TEST 10 (H24): lịch công khai dạng MỚI (slot.members) và dạng CŨ cùng cho ra
// kết quả trung tính — không có vai trò trong DOM, không có vai trò trong kết quả.
// ===========================================================================
runTest('H24: ô ca đọc được cả slot.members mới và oldMember/newMember cũ, không lộ vai trò', () => {
  const { window: w } = bootStudentPortal();
  const helper = w.studentTestHelper;

  const legacy = {
    capacity: 2,
    status: 'full',
    shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
    oldMember: { id: 's1', studentId: '2102001', fullName: 'Nguyen Van A', role: 'old' },
    newMember: { id: 's2', studentId: '2211005', fullName: 'Tran Thi B', role: 'new' }
  };
  const neutral = {
    capacity: 2,
    status: 'full',
    shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
    members: [
      { id: 's1', studentId: '2102001', fullName: 'Nguyen Van A' },
      { id: 's2', studentId: '2211005', fullName: 'Tran Thi B' }
    ]
  };

  const legacyHtml = helper.renderReadOnlyShiftSlot('T2_S', legacy);
  const neutralHtml = helper.renderReadOnlyShiftSlot('T2_S', neutral);
  assert.strictEqual(legacyHtml, neutralHtml,
    'Payload cũ và payload trung tính phải cho ra cùng một HTML');
  ['Nguyen Van A', 'Tran Thi B'].forEach(name => {
    assert.ok(neutralHtml.includes(name), `Phải hiển thị ${name}`);
  });
  [/role-old/, /role-new/, /data-role/, /"old"/, /'old'/, /Chính Thức/i, /Tập Sự/i, /Người Cũ/i, /Người Mới/i]
    .forEach(re => {
      assert.ok(!re.test(neutralHtml), `DOM ô ca không được chứa ${re}`);
      assert.ok(!re.test(legacyHtml), `DOM ô ca (payload cũ) không được chứa ${re}`);
    });

  // Thứ tự hiển thị KHÔNG phụ thuộc vị trí vai trò: đảo oldMember/newMember
  // vẫn ra cùng một HTML.
  const swapped = Object.assign({}, legacy, {
    oldMember: legacy.newMember, newMember: legacy.oldMember
  });
  assert.strictEqual(helper.renderReadOnlyShiftSlot('T2_S', swapped), legacyHtml,
    'Đổi chỗ oldMember/newMember không được làm đổi thứ tự hiển thị');

  // slotMemberList: cả hai dạng cho cùng danh sách trung tính, không có role.
  const fromLegacy = helper.slotMemberList(legacy);
  const fromNeutral = helper.slotMemberList(neutral);
  assert.deepStrictEqual(fromLegacy.map(m => m.studentId), fromNeutral.map(m => m.studentId));
  fromLegacy.forEach(m => {
    assert.strictEqual(m.role, undefined, 'Bản ghi người trực không được mang role');
  });

  // Tra cứu "Lịch của tôi" trên lịch dạng MỚI vẫn tìm được ca.
  const mineNeutral = helper.extractStudentShiftsFromSchedule('2211005', {
    weeks: [{ scheduleTable: { T2_S: neutral } }]
  });
  assert.strictEqual(mineNeutral.length, 1, 'Lịch dạng mới vẫn tra cứu được ca cá nhân');
  assert.strictEqual(mineNeutral[0].partnerName, 'Nguyen Van A');
  assert.ok(!/"(old|new)"/.test(JSON.stringify(mineNeutral)),
    'Kết quả tra cứu lịch dạng mới không được chứa giá trị vai trò');
});

// ===========================================================================
// TEST 11 (H24): form đổi ca đọc được cả hai hình dạng, không trả về vai trò
// ===========================================================================
runTest('H24: form đổi ca tìm được ca của MSSV ở cả hai hình dạng, không có vai trò', () => {
  const legacyWeek = {
    scheduleTable: {
      T2_S: {
        capacity: 2, status: 'full',
        shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
        oldMember: { id: 's1', studentId: '2102001', fullName: 'Nguyen Van A', role: 'old' },
        newMember: { id: 's2', studentId: '2211005', fullName: 'Tran Thi B', role: 'new' }
      }
    }
  };
  const neutralWeek = {
    scheduleTable: {
      T2_S: {
        capacity: 2, status: 'full',
        shiftInfo: { dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
        members: [
          { id: 's1', studentId: '2102001', fullName: 'Nguyen Van A' },
          { id: 's2', studentId: '2211005', fullName: 'Tran Thi B' }
        ]
      }
    }
  };

  [['payload cũ', legacyWeek], ['payload trung tính', neutralWeek]].forEach(([label, week]) => {
    const { window: w } = bootStudentPortal({
      store: {
        ts_scheduler_month_result: JSON.stringify({ month: 11, year: 2026, weeks: [week] })
      }
    });
    const found = w.studentTestHelper.findStudentAndShiftsByMssv('2211005');
    assert.strictEqual(found.myShifts.length, 1, `${label}: phải tìm được 1 ca để đổi`);
    assert.strictEqual(found.myShifts[0].partnerName, 'Nguyen Van A',
      `${label}: phải nêu đúng bạn trực cùng`);
    assert.strictEqual(found.studentInfo.fullName, 'Tran Thi B',
      `${label}: phải lấy được họ tên người tra cứu`);
    assert.strictEqual(found.studentInfo.role, undefined,
      `${label}: thông tin người tra cứu không được mang vai trò`);
    assert.ok(!/"(old|new)"|roleKey|selfPosition/.test(JSON.stringify(found)),
      `${label}: kết quả không được chứa vai trò. Thực tế: ${JSON.stringify(found)}`);
  });
});

// ===========================================================================
// MỤC "SỰ KIỆN MỞ ĐĂNG KÝ" (bước E8) — H24 và hiển thị số chỗ
// ===========================================================================
const indexHtmlSrc = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
const studentJsSrc = fs.readFileSync(studentJsPath, 'utf8');

const SAMPLE_BOARD = {
  evt_any: {
    title: 'Ngày hội tư vấn Gia Định',
    description: 'Mang theo áo Ban, tập trung 07:15 tại cổng chính.',
    date: '2026-12-20', timeOfDay: 'morning', startTime: '07:30', endTime: '11:30',
    location: 'Bình Thạnh, TP.HCM', workUnits: 1,
    open: true, deadline: new Date(2026, 11, 20, 7, 30).getTime(),
    seats: { a0: true, a1: true, a2: true }
  },
  evt_split: {
    title: 'Tư vấn THPT Thủ Đức',
    description: '', date: '2026-12-22', timeOfDay: 'afternoon',
    startTime: '13:00', endTime: '16:30', location: 'Thủ Đức', workUnits: 1,
    open: true, deadline: new Date(2026, 11, 22, 13, 0).getTime(),
    seats: { p0: true, p1: true, q0: true, q1: true, q2: true }
  }
};

runTest('E8.1: index.html có mục sự kiện với tên truy cập, không style inline', () => {
  assert.ok(indexHtmlSrc.includes('id="section-student-events"'),
    'index.html phải có mục #section-student-events');
  const start = indexHtmlSrc.indexOf('<section class="card ev-board"');
  const end = indexHtmlSrc.indexOf('</section>', start);
  assert.ok(start > 0 && end > start, 'Không tìm thấy mục sự kiện trong index.html');
  const markup = indexHtmlSrc.slice(start, end);
  assert.ok(markup.indexOf('style=') === -1,
    'Mục sự kiện không được chứa thuộc tính style inline (ratchet ui_budget.json)');
  assert.ok(markup.includes('aria-labelledby="ev-board-title"'), 'Mục phải có aria-labelledby');
  assert.ok(markup.includes('aria-live="polite"') && markup.includes('id="ev-live"'),
    'Phải có vùng aria-live để đọc kết quả thao tác');
  assert.ok(markup.includes('role="list"'), 'Danh sách sự kiện phải có role="list"');
  assert.ok(/aria-label="[^"]+"/.test(markup), 'Nút Làm Mới phải có tên truy cập');
  // Mục phải nằm GIỮA đăng ký ca rảnh và bảng lịch trực chung. (Thẻ "Tra Cứu
  // Ca Trực" riêng đã bị gỡ ở GĐ5: ô tra cứu MSSV nay nằm TRONG thẻ lịch
  // trực, nên mốc dưới là #section-student-timetable.)
  assert.ok(indexHtmlSrc.indexOf('id="section-student-registration"') < start
    && start < indexHtmlSrc.indexOf('id="section-student-timetable"'),
  'Mục sự kiện phải nằm giữa mục đăng ký ca rảnh và bảng lịch trực chung');
});

runTest('E8.2: Mục sự kiện ẩn mặc định bằng CSS, bật/tắt bằng style.display (H5)', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../css/style.css'), 'utf8');
  assert.ok(/\.ev-board\s*\{[^}]*display:\s*none/.test(css),
    '.ev-board phải ẩn mặc định trong CSS (không có style inline trong HTML)');
  assert.ok(/section\.style\.display = 'none'/.test(studentJsSrc)
    && /section\.style\.display = 'block'/.test(studentJsSrc),
  'js/student.js phải bật/tắt mục bằng style.display theo H5');
});

runTest('E8.3: Không có sự kiện nào thì mục bị ẩn hẳn', () => {
  const { window: w, document: doc } = bootStudentPortal();
  w.studentTestHelper.setEventBoardState({ board: {}, seats: {} });
  assert.strictEqual(doc.getElementById('section-student-events').style.display, 'none',
    'Bảng rỗng thì phải ẩn cả mục');
  assert.strictEqual(w.studentTestHelper.getEventBoardCardHtml(), '',
    'Không được render thẻ nào khi bảng rỗng');
});

runTest('E8.4: Trước khi nhập MSSV chỉ hiện TỔNG số chỗ còn lại', () => {
  const { window: w, document: doc } = bootStudentPortal();
  w.studentTestHelper.setEventBoardState({
    board: SAMPLE_BOARD,
    seats: { evt_any: { a0: 'uid-khac' }, evt_split: { p0: 'uid-khac', p1: 'uid-khac' } },
    mssv: '', uid: 'uid-toi', groups: {}, regs: {}
  });
  assert.strictEqual(doc.getElementById('section-student-events').style.display, 'block');
  const html = w.studentTestHelper.getEventBoardCardHtml();
  assert.ok(html.includes('Còn 2/3 chỗ'), `Sự kiện chung phải hiện tổng còn lại. HTML: ${html.slice(0, 400)}`);
  assert.ok(html.includes('Còn 3/5 chỗ'),
    'Sự kiện có hạn mức cũng chỉ hiện TỔNG còn lại khi chưa biết MSSV');
  assert.ok(html.indexOf('dành cho bạn') === -1,
    'Chưa nhập MSSV thì không được nói "dành cho bạn"');
});

runTest('E8.5: Sau khi nhập MSSV hiện số chỗ còn lại DÀNH CHO BẠN', () => {
  const { window: w } = bootStudentPortal();
  w.studentTestHelper.setEventBoardState({
    board: SAMPLE_BOARD,
    seats: { evt_split: { p0: 'uid-khac', p1: 'uid-khac' } },
    mssv: '2299001', uid: 'uid-toi', groups: { evt_split: 'q' }, regs: {}
  });
  const html = w.studentTestHelper.getEventBoardCardHtml();
  assert.ok(html.includes('Còn 3/3 chỗ dành cho bạn'),
    `Phải đếm theo đúng chỗ của người xem. HTML: ${html.slice(0, 600)}`);
  // Và tuyệt đối không nói con số của người khác.
  assert.ok(html.indexOf('Còn 0/2') === -1, 'Không được hiện con số của phần còn lại');
});

runTest('E8.6: Hết chỗ dành cho bạn thì thẻ ghi "Đã đủ người"', () => {
  const { window: w } = bootStudentPortal();
  w.studentTestHelper.setEventBoardState({
    board: SAMPLE_BOARD,
    seats: { evt_split: { q0: 'u1', q1: 'u2', q2: 'u3' } },
    mssv: '2299001', uid: 'uid-toi', groups: { evt_split: 'q' }, regs: {}
  });
  const html = w.studentTestHelper.getEventBoardCardHtml();
  assert.ok(html.includes('🚫 Đã đủ người'),
    `Hết chỗ của chính mình phải ghi "Đã đủ người". HTML: ${html.slice(0, 800)}`);
  assert.ok(html.includes('aria-disabled="true"'),
    'Nút đăng ký phải bị khoá bằng aria-disabled, kèm chữ nêu lý do');
  // Sự kiện còn chỗ chung vẫn mở bình thường.
  assert.ok(html.includes('🟢 Đang mở'), 'Sự kiện khác vẫn phải mở');
});

runTest('E8.7: Đủ người KHÔNG chặn huỷ — người đã đăng ký vẫn thấy nút Huỷ', () => {
  const { window: w } = bootStudentPortal();
  w.studentTestHelper.setEventBoardState({
    board: SAMPLE_BOARD,
    seats: { evt_any: { a0: 'uid-toi', a1: 'u2', a2: 'u3' } },
    mssv: '2299001', uid: 'uid-toi', groups: {}, regs: {}
  });
  const html = w.studentTestHelper.getEventBoardCardHtml();
  assert.ok(html.includes('✅ Bạn đã đăng ký'), 'Phải nhận ra chỗ của chính mình');
  assert.ok(html.includes('Huỷ đăng ký'),
    `Sự kiện đã đủ người vẫn phải cho huỷ (D2). HTML: ${html.slice(0, 800)}`);
});

runTest('E8.8: Đăng ký đã đóng thì nói rõ cách liên hệ, không có nút', () => {
  const { window: w } = bootStudentPortal();
  const closed = { evt_c: Object.assign({}, SAMPLE_BOARD.evt_any, { open: false }) };
  w.studentTestHelper.setEventBoardState({
    board: closed, seats: { evt_c: { a0: 'uid-toi' } },
    mssv: '2299001', uid: 'uid-toi', groups: {}, regs: {}
  });
  const html = w.studentTestHelper.getEventBoardCardHtml();
  assert.ok(html.includes('Đăng ký đã đóng, liên hệ Ban Tuyển Sinh để huỷ.'),
    `Phải nêu cách xử lý khi đã đóng. HTML: ${html.slice(0, 600)}`);
  assert.ok(html.indexOf('data-ev-act="cancel"') === -1, 'Không được còn nút huỷ');
});

runTest('E8.9: Trạng thái luôn có CHỮ và icon, nút nối với chip bằng aria-describedby', () => {
  const { window: w } = bootStudentPortal();
  w.studentTestHelper.setEventBoardState({
    board: SAMPLE_BOARD, seats: {}, mssv: '', uid: 'uid-toi', groups: {}, regs: {}
  });
  const html = w.studentTestHelper.getEventBoardCardHtml();
  assert.ok(html.includes('aria-describedby="ev-chip-evt_any"'),
    'Nút phải trỏ tới chip trạng thái của đúng thẻ');
  assert.ok(html.includes('Hạn đăng ký: ') && /\d{2}:\d{2} thứ /.test(html),
    `Hạn đăng ký phải viết rõ giờ và thứ. HTML: ${html.slice(0, 800)}`);
  assert.ok(html.includes('📅') && html.includes('🟢 Đang mở'),
    'Trạng thái không được chỉ dựa vào màu');
});

runTest('E8.10: DOM sinh viên KHÔNG chứa chữ nào về phân loại cộng tác viên (H24)', () => {
  const { window: w } = bootStudentPortal();
  w.studentTestHelper.setEventBoardState({
    board: SAMPLE_BOARD,
    seats: { evt_split: { p0: 'u1' } },
    mssv: '2299001', uid: 'uid-toi', groups: { evt_split: 'q' }, regs: {}
  });
  const html = w.studentTestHelper.getEventBoardCardHtml();
  ['Cũ', 'Mới', 'tập sự', 'Tập Sự', 'chính thức', 'nhóm', 'poolOf',
    'badge-old', 'badge-new', 'role'].forEach(needle => {
    assert.ok(html.toLowerCase().indexOf(needle.toLowerCase()) === -1,
      `DOM sự kiện phía sinh viên chứa "${needle}": ${html.slice(0, 600)}`);
  });
  // Mã chỗ 'p'/'q' có thể xuất hiện trong id/thuộc tính dữ liệu, nhưng không
  // được in ra cho người đọc dưới dạng nhãn.
  assert.ok(html.indexOf('>q<') === -1 && html.indexOf('>p<') === -1,
    'Không bao giờ in mã chỗ ra cho người đọc');
});

runTest('E8.11: js/student.js không dùng tên biến/khoá mang nghĩa phân loại', () => {
  ['poolOf', 'oldSeats', 'newSeats', 'studentRole', 'selfRole', 'roleKey',
    'badge-old', 'badge-new', 'data-role='].forEach(needle => {
    assert.ok(studentJsSrc.indexOf(needle) === -1,
      `js/student.js chứa "${needle}" — vi phạm H24`);
  });
  assert.ok(!/tập sự/i.test(studentJsSrc), 'js/student.js không được chứa chữ "tập sự"');
});

runTest('E8.12: Làm mới mỗi 60 giây và chỉ khi tab đang hiển thị', () => {
  assert.ok(/EVENT_REFRESH_MS = 60000/.test(studentJsSrc), 'Phải làm mới mỗi 60 giây');
  assert.ok(/if \(document\.hidden\) return;/.test(studentJsSrc),
    'Tab bị ẩn thì không gọi mạng');
  assert.ok(/visibilitychange/.test(studentJsSrc),
    'Quay lại tab phải tải lại số chỗ ngay');
});

runTest('E8.13: Thao tác hai bước, không modal', () => {
  const { window: w } = bootStudentPortal();
  w.studentTestHelper.setEventBoardState({
    board: SAMPLE_BOARD, seats: {}, mssv: '2299001', uid: 'uid-toi', groups: {}, regs: {}
  });
  assert.ok(w.studentTestHelper.getEventBoardCardHtml().includes('>Đăng ký<'),
    'Lần đầu nút ghi "Đăng ký"');
  assert.ok(/evPendingAction !== eventId/.test(studentJsSrc),
    'Bấm lần đầu chỉ đổi nhãn nút, không gửi lên Cloud');
  assert.ok(studentJsSrc.includes('Bấm lần nữa để xác nhận đăng ký'),
    'Phải có bước xác nhận bằng chữ rõ ràng');
});

console.log('\n==================================================');
console.log(`KẾT QUẢ: ${testsPassed}/${testsPassed + testsFailed} TESTS ĐẠT CHUẨN`);
if (testsFailed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
