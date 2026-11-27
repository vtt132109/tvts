/**
 * ============================================================================
 * UNIT TEST SUITE CHO LÕI THUẬT TOÁN XẾP CA (SCHEDULER ENGINE TESTS)
 * ============================================================================
 * Chạy trực tiếp bằng Node.js: node tests/scheduler.test.js
 * Được quản trị và vận hành bởi QA-Agent
 */

const assert = require('assert');
const path = require('path');

// 1. Thiết lập môi trường mô phỏng Browser Window
global.window = {};

// 2. Nạp Module Scheduler Engine và Mock Data
// month_calendar.js phai duoc nap TRUOC scheduler.js: scheduler.js lay
// MonthCalendarHelper tu window va nem loi neu chua co.
require('../js/month_calendar.js');
require('../js/scheduler.js');
require('../js/roster.js');
// Du lieu kiem thu: dung fixture rieng trong tests/, KHONG dung danh sach
// CTV thuoc san pham (nay rong - danh sach that nap tu CSV).
const { TEST_STUDENTS: sampleStudents } = require('./fixtures/test_students.js');

const {
  SHIFTS,
  SHIFT_MAP,
  runAutoSchedule,
  runTwoWeekSchedule,
  runMonthSchedule
} = window.SchedulerEngine;


console.log('================================================================');
console.log('🚀 BẮT ĐẦU CHẠY BỘ KIỂM THỬ TỰ ĐỘNG - HỆ THỐNG BAN TUYỂN SINH');
console.log('================================================================\n');

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (error) {
    console.error(`  ✕ [FAIL] ${name}`);
    console.error(`    Chi tiết: ${error.message}\n`);
  }
}

// ============================================================================
// TEST GROUP 1: Cấu trúc ca trực và Khởi tạo động cơ
// ============================================================================
runTest('Kiểm tra danh mục 10 ca hành chính (T2-T6, Sáng & Chiều)', () => {
  assert.strictEqual(SHIFTS.length, 10, 'Phải có đúng 10 ca trực trong tuần');
  assert.ok(SHIFT_MAP['T2_S'], 'Ca T2_S phải tồn tại');
  assert.ok(SHIFT_MAP['T6_C'], 'Ca T6_C phải tồn tại');
});

runTest('Kiểm tra dữ liệu mẫu 30 CTV (12 Người Cũ + 18 Người Mới)', () => {
  assert.strictEqual(sampleStudents.length, 30, 'Bộ dữ liệu mẫu phải có đúng 30 CTV');
  const olds = sampleStudents.filter(s => s.role === 'old');
  const news = sampleStudents.filter(s => s.role === 'new');
  assert.strictEqual(olds.length, 12, 'Phải có đúng 12 Người Cũ');
  assert.strictEqual(news.length, 18, 'Phải có đúng 18 Người Mới');
});

// ============================================================================
// TEST GROUP 2: Ràng buộc xếp ca 1 tuần (1 Cũ + 1 Mới)
// ============================================================================
runTest('Xếp ca 1 tuần: Ràng buộc 1 Cũ + 1 Mới và đúng ca rảnh', () => {
  const result = runAutoSchedule(sampleStudents);
  assert.ok(result && result.scheduleTable, 'Kết quả phải trả về bảng phân công');

  let filledCount = 0;
  Object.entries(result.scheduleTable).forEach(([shiftId, slot]) => {
    if (slot.oldMember) {
      assert.strictEqual(slot.oldMember.role, 'old', `Slot ${shiftId} người cũ phải có role="old"`);
      assert.ok(
        slot.oldMember.availableShifts.includes(shiftId),
        `Sinh viên ${slot.oldMember.fullName} không đăng ký rảnh ca ${shiftId}`
      );
    }
    if (slot.newMember) {
      assert.strictEqual(slot.newMember.role, 'new', `Slot ${shiftId} người mới phải có role="new"`);
      assert.ok(
        slot.newMember.availableShifts.includes(shiftId),
        `Sinh viên ${slot.newMember.fullName} không đăng ký rảnh ca ${shiftId}`
      );
    }
    if (slot.oldMember && slot.newMember) {
      filledCount++;
    }
  });

  assert.ok(filledCount >= 8, `Số ca hoàn chỉnh phải đạt ít nhất 8/10 ca (hiện tại: ${filledCount})`);
});

// ============================================================================
// TEST GROUP 3: Thuật toán Luân phiên 4 Tuần (Fairness & Anti-Starvation)
// ============================================================================
runTest('Luân phiên 4 Tuần: 100% cả 30 sinh viên đều được phân công trực', () => {
  const monthResult = runMonthSchedule(sampleStudents);
  assert.strictEqual(monthResult.weeks.length, 4, 'Lịch tháng phải có đủ 4 tuần');

  const scheduledMssvSet = new Set();
  monthResult.weeks.forEach((w) => {
    Object.values(w.scheduleTable).forEach((slot) => {
      if (slot.oldMember?.studentId) scheduledMssvSet.add(slot.oldMember.studentId);
      if (slot.newMember?.studentId) scheduledMssvSet.add(slot.newMember.studentId);
    });
  });

  assert.strictEqual(
    scheduledMssvSet.size,
    30,
    `Tất cả 30 sinh viên phải được phân công ít nhất 1 ca (Thực tế: ${scheduledMssvSet.size}/30)`
  );
});

// ============================================================================
// TEST GROUP 4: Trường hợp biên (Edge Cases)
// ============================================================================
runTest('Edge Case: Danh sách rỗng không làm sập ứng dụng (Graceful Handling)', () => {
  const emptyResult = runAutoSchedule([]);
  assert.ok(emptyResult && emptyResult.scheduleTable, 'Danh sách rỗng phải trả về bảng trống hợp lệ');
  assert.strictEqual(emptyResult.summary.totalStudents, 0);
  assert.strictEqual(emptyResult.summary.emptyShifts, 10);
});

runTest('Edge Case: Xử lý biên khi số lượng Người Cũ = 0 (Hệ thống không crash, tạo bảng phân công với cảnh báo hợp lệ)', () => {
  const onlyNews = sampleStudents.filter(s => s.role === 'new');
  assert.ok(onlyNews.length > 0, 'Phải có danh sách người mới');
  
  const result = runAutoSchedule(onlyNews);
  assert.ok(result && result.scheduleTable, 'Phải trả về kết quả xếp ca');
  assert.strictEqual(result.summary.oldStudentsCount, 0, 'Số lượng người cũ phải là 0');
  assert.strictEqual(result.summary.fullShifts, 0, 'Không thể có ca nào hoàn chỉnh khi thiếu người cũ');
  
  // Xác nhận toàn bộ 10 ca đều không có oldMember và hệ thống vẫn giữ nguyên tính toàn vẹn
  Object.values(result.scheduleTable).forEach(slot => {
    assert.strictEqual(slot.oldMember, null, 'Không được có người cũ trong slot');
  });

  // Có cảnh báo rõ ràng về việc thiếu nhóm Người Cũ
  assert.ok(
    result.warnings.some(w => w.includes('Người Cũ')),
    'Phải có thông báo cảnh báo về việc thiếu Người Cũ'
  );
});

runTest('Edge Case: Xử lý biên khi số lượng Người Mới = 0 (Hệ thống không crash, tạo bảng phân công với cảnh báo hợp lệ)', () => {
  const onlyOlds = sampleStudents.filter(s => s.role === 'old');
  assert.ok(onlyOlds.length > 0, 'Phải có danh sách người cũ');

  const result = runAutoSchedule(onlyOlds);
  assert.ok(result && result.scheduleTable, 'Phải trả về kết quả xếp ca');
  assert.strictEqual(result.summary.newStudentsCount, 0, 'Số lượng người mới phải là 0');
  assert.strictEqual(result.summary.fullShifts, 0, 'Không thể có ca nào hoàn chỉnh khi thiếu người mới');

  // Xác nhận toàn bộ 10 ca đều không có newMember
  Object.values(result.scheduleTable).forEach(slot => {
    assert.strictEqual(slot.newMember, null, 'Không được có người mới trong slot');
  });

  // Có cảnh báo rõ ràng về việc thiếu nhóm Người Mới
  assert.ok(
    result.warnings.some(w => w.includes('Người Mới')),
    'Phải có thông báo cảnh báo về việc thiếu Người Mới'
  );
});

runTest('Edge Case: Luân phiên 4 Tuần (runMonthSchedule) xử lý trơn tru khi Người Cũ = 0 hoặc Người Mới = 0', () => {
  const onlyNews = sampleStudents.filter(s => s.role === 'new');
  const monthResultNews = runMonthSchedule(onlyNews);
  assert.ok(monthResultNews && monthResultNews.weeks, 'Phải tạo thành công lịch 4 tuần khi không có người cũ');
  assert.strictEqual(monthResultNews.weeks.length, 4, 'Vẫn phải đủ 4 tuần');
  assert.strictEqual(monthResultNews.totalStudents, onlyNews.length);

  const onlyOlds = sampleStudents.filter(s => s.role === 'old');
  const monthResultOlds = runMonthSchedule(onlyOlds);
  assert.ok(monthResultOlds && monthResultOlds.weeks, 'Phải tạo thành công lịch 4 tuần khi không có người mới');
  assert.strictEqual(monthResultOlds.weeks.length, 4, 'Vẫn phải đủ 4 tuần');
  assert.strictEqual(monthResultOlds.totalStudents, onlyOlds.length);
});

runTest('Capacity 1 người/ca: mỗi ca đúng 1 người, không điền vị trí thứ 2', () => {
  const result = runMonthSchedule(sampleStudents, 2026, 11, { peoplePerShift: 1, thirdShifts: [] });
  assert.ok(result && result.weeks && result.weeks.length === 4);
  let total = 0;
  result.weeks.forEach(week => {
    Object.values(week.scheduleTable).forEach(slot => {
      total++;
      assert.strictEqual(slot.capacity, 1, 'Mọi ca phải có capacity 1');
      assert.ok(slot.oldMember, 'Ca 1 người phải có người trực');
      assert.strictEqual(slot.newMember, null, 'Không được điền vị trí thứ 2');
      assert.strictEqual(slot.thirdMember, null, 'Không có người thứ 3');
      assert.strictEqual(slot.status, 'full', 'Ca 1 người có người là đủ');
    });
  });
  assert.strictEqual(total, 40, 'Đủ 40 ca trong tháng');
});

runTest('Capacity 2 + ca đặc biệt 3: auto chỉ điền 2, người thứ 3 để trống', () => {
  const result = runMonthSchedule(sampleStudents, 2026, 11, {
    peoplePerShift: 2,
    thirdShifts: ['T2_S']
  });
  result.weeks.forEach(week => {
    const special = week.scheduleTable['T2_S'];
    assert.strictEqual(special.capacity, 3, 'T2_S phải là ca 3 người');
    assert.ok(special.oldMember && special.newMember, 'Auto phải điền đủ 2 người');
    assert.strictEqual(special.thirdMember, null, 'Auto KHÔNG được điền người thứ 3');
    assert.strictEqual(special.status, 'partial', 'Ca 3 người còn thiếu người thứ 3 phải là partial');
    Object.entries(week.scheduleTable).forEach(([id, slot]) => {
      if (id !== 'T2_S') {
        assert.strictEqual(slot.capacity, 2, 'Ca thường phải là capacity 2');
      }
    });
  });
});

runTest('Capacity 1 + ca đặc biệt 3: 9 ca 1 người + 1 ca 3 người mỗi tuần', () => {
  const result = runMonthSchedule(sampleStudents, 2026, 11, {
    peoplePerShift: 1,
    thirdShifts: ['T2_S']
  });
  result.weeks.forEach(week => {
    let single = 0;
    let special = 0;
    Object.entries(week.scheduleTable).forEach(([id, slot]) => {
      if (id === 'T2_S') {
        special++;
        assert.strictEqual(slot.capacity, 3);
        assert.ok(slot.oldMember && slot.newMember);
        assert.strictEqual(slot.thirdMember, null);
        assert.strictEqual(slot.status, 'partial');
      } else {
        single++;
        assert.strictEqual(slot.capacity, 1);
        assert.strictEqual(slot.newMember, null);
        assert.strictEqual(slot.thirdMember, null);
      }
    });
    assert.strictEqual(single, 9, 'Phải có 9 ca 1 người mỗi tuần');
    assert.strictEqual(special, 1, 'Phải có 1 ca đặc biệt 3 người mỗi tuần');

    // Không ai trực 2 ca cùng ngày (kể cả ca đặc biệt).
    const seen = new Set();
    Object.entries(week.scheduleTable).forEach(([id, slot]) => {
      const day = id.split('_')[0];
      [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).forEach(member => {
        const key = `${member.id}@${day}`;
        assert.ok(!seen.has(key), `CTV ${member.id} bị xếp 2 ca cùng ngày ${day}`);
        seen.add(key);
      });
    });
  });
});

runTest('Any-role 2 người/ca: 2 CTV cùng vai trò vẫn được xếp đủ, không cần Cũ + Mới', () => {
  const allShifts = SHIFTS.map(s => s.id);
  const sameRole = [
    { id: 'any_a', studentId: '90000001', fullName: 'Any A', role: 'new', availableShifts: allShifts },
    { id: 'any_b', studentId: '90000002', fullName: 'Any B', role: 'new', availableShifts: allShifts },
    { id: 'any_c', studentId: '90000003', fullName: 'Any C', role: 'new', availableShifts: allShifts },
    { id: 'any_d', studentId: '90000004', fullName: 'Any D', role: 'new', availableShifts: allShifts }
  ];
  const week = window.SchedulerEngine.solveWeeklyScheduleAnyRole(sameRole, [], {}, 2);
  assert.strictEqual(week.summary.fullShifts, 10,
    `Cả 10 ca phải đủ 2 người dù tất cả cùng vai trò (thực tế ${week.summary.fullShifts})`);
  Object.values(week.scheduleTable).forEach(slot => {
    assert.strictEqual(slot.capacity, 2);
    assert.ok(slot.oldMember && slot.newMember, 'Mỗi ca phải có đủ 2 người bất kỳ');
    assert.strictEqual(slot.thirdMember, null);
  });
  const seen = new Set();
  Object.entries(week.scheduleTable).forEach(([id, slot]) => {
    const day = id.split('_')[0];
    [slot.oldMember, slot.newMember].forEach(member => {
      const key = `${member.id}@${day}`;
      assert.ok(!seen.has(key), `${member.fullName} bị xếp 2 ca cùng ngày ${day}`);
      seen.add(key);
    });
  });
});

runTest('Any-role 2 người/ca: mọi người đều role old vẫn xếp đủ 2 người', () => {
  const allShifts = SHIFTS.map(s => s.id);
  const sameRole = ['a', 'b', 'c', 'd'].map((k, idx) => ({
    id: `old_${k}`, studentId: `8000000${idx}`, fullName: `Old ${k.toUpperCase()}`,
    role: 'old', availableShifts: allShifts
  }));
  const week = window.SchedulerEngine.solveWeeklyScheduleAnyRole(sameRole, [], {}, 2);
  assert.strictEqual(week.summary.fullShifts, 10,
    'Không được để ca trống chỉ vì thiếu nhóm Tập Sự');
});

runTest('Any-role 1 người/ca: chọn 1 người bất kỳ', () => {
  const allShifts = SHIFTS.map(s => s.id);
  const sameRole = ['a', 'b', 'c', 'd'].map((k, idx) => ({
    id: `one_${k}`, studentId: `7000000${idx}`, fullName: `One ${k.toUpperCase()}`,
    role: idx % 2 === 0 ? 'old' : 'new', availableShifts: allShifts
  }));
  const week = window.SchedulerEngine.solveWeeklyScheduleAnyRole(sameRole, [], {}, 1);
  assert.strictEqual(week.summary.fullShifts, 10);
  Object.values(week.scheduleTable).forEach(slot => {
    assert.strictEqual(slot.capacity, 1);
    assert.ok(slot.oldMember);
    assert.strictEqual(slot.newMember, null);
  });
});

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => { value = (Math.imul(value, 1664525) + 1013904223) >>> 0; return value / 4294967296; };
}

runTest('Ưu tiên Mới: dành 1 ca/tháng cho từng người Mới rồi xếp người Cũ, đúng ca rảnh từng tuần', () => {
  const allShifts = SHIFTS.map(s => s.id);
  const students = [
    { id: 'new_flexible', role: 'new', availableShifts: allShifts },
    { id: 'new_late', role: 'new', availableShifts: ['T2_S'],
      monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: ['T2_S'] } },
    ...Array.from({ length: 4 }, (_, i) => ({ id: `old_${i}`, role: 'old', availableShifts: allShifts }))
  ];
  const result = runMonthSchedule(students, 2026, 11, { peoplePerShift: 1, schedulingMode: 'new-first' });
  const members = result.weeks.flatMap(w => Object.values(w.scheduleTable).map(s => s.oldMember));
  assert.strictEqual(members.filter(s => s?.id === 'new_flexible').length, 1);
  assert.strictEqual(members.filter(s => s?.id === 'new_late').length, 1);
  assert.strictEqual(result.weeks[3].scheduleTable.T2_S.oldMember.id, 'new_late');
  assert.strictEqual(members.filter(s => s?.role === 'old').length, 38);
});

runTest('Ưu tiên Mới: ghép lại ca linh hoạt để không bỏ sót người chỉ rảnh một ca', () => {
  const students = [
    { id: 'flex', role: 'new', availableShifts: ['T2_S', 'T3_S'] },
    { id: 'scarce', role: 'new', availableShifts: ['T2_S'] },
    { id: 'old', role: 'old', availableShifts: SHIFTS.map(s => s.id) }
  ].map(s => ({ ...s, monthlyAvailableShifts: { 1: s.availableShifts, 2: [], 3: [], 4: [] } }));
  const result = runMonthSchedule(students, 2026, 11, { peoplePerShift: 1, schedulingMode: 'new-first' });
  assert.strictEqual(result.weeks[0].scheduleTable.T2_S.oldMember.id, 'scarce');
  assert.strictEqual(result.weeks[0].scheduleTable.T3_S.oldMember.id, 'flex');
  assert.ok(result.combinedStats.flex.totalCount >= 1);
  assert.ok(result.combinedStats.scarce.totalCount >= 1);
});

function randomMonth(students, capacity, seed) {
  const original = Math.random;
  Math.random = seededRandom(seed);
  try {
    return runMonthSchedule(students, 2026, 11, { peoplePerShift: capacity, schedulingMode: 'random' });
  } finally { Math.random = original; }
}

runTest('Random: đúng số người/ca, ca rảnh từng tuần, không phân biệt vai trò và không sửa đầu vào', () => {
  const allShifts = SHIFTS.map(s => s.id);
  for (const role of ['old', 'new']) {
    const students = Array.from({ length: 8 }, (_, i) => ({
      id: `random_${i}`, studentId: `90000${i}`, fullName: `CTV ${i}`, role,
      availableShifts: allShifts,
      monthlyAvailableShifts: { 1: allShifts, 2: i === 0 ? [] : allShifts, 3: allShifts, 4: allShifts }
    }));
    const before = JSON.stringify(students);
    for (const capacity of [1, 2]) {
      const result = randomMonth(students, capacity, 19);
      result.weeks.forEach(week => {
        const seen = new Set();
        Object.entries(week.scheduleTable).forEach(([id, slot]) => {
          const members = [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean);
          assert.strictEqual(members.length, capacity);
          assert.strictEqual(slot.capacity, capacity);
          assert.strictEqual(slot.status, 'full');
          members.forEach(member => {
            assert.ok(member.monthlyAvailableShifts[week.weekNumber].includes(id));
            const key = `${member.id}@${id.split('_')[0]}`;
            assert.ok(!seen.has(key), 'Không trùng người trong ca hoặc trùng ngày khi đủ người');
            seen.add(key);
          });
        });
      });
    }
    assert.strictEqual(JSON.stringify(students), before);
  }
});

runTest('Random: kết quả phụ thuộc nguồn ngẫu nhiên, không ép vị trí Cũ/Mới', () => {
  const students = Array.from({ length: 8 }, (_, i) => ({
    id: `r_${i}`, role: i % 2 ? 'new' : 'old', availableShifts: SHIFTS.map(s => s.id)
  }));
  const signature = result => result.weeks.map(w => Object.values(w.scheduleTable)
    .map(s => [s.oldMember?.id, s.newMember?.id]));
  const first = randomMonth(students, 2, 1);
  assert.deepStrictEqual(signature(first), signature(randomMonth(students, 2, 1)));
  assert.notDeepStrictEqual(signature(first), signature(randomMonth(students, 2, 92)));
  assert.ok(first.weeks.some(w => Object.values(w.scheduleTable)
    .some(s => s.oldMember?.role === 'new' || s.newMember?.role === 'old')));
});

const availabilityModes = [
  { peoplePerShift: 2 },
  { peoplePerShift: 1 },
  { peoplePerShift: 1, anyRole: true },
  { peoplePerShift: 2, anyRole: true },
  { peoplePerShift: 1, schedulingMode: 'random' },
  { peoplePerShift: 2, schedulingMode: 'random' },
  { peoplePerShift: 1, schedulingMode: 'new-first' }
];

runTest('Mọi chế độ: tuần null hoặc thiếu từ Firebase là 0 ca, không lấy ca T4_S của tuần khác', () => {
  for (const weekly of [{ 1: null, 2: ['T4_S'], 4: null }, [null, null, ['T4_S']]]) {
    const students = ['old', 'new'].map(role => ({
      id: `sparse_${role}`, role, availableShifts: ['T4_S'], monthlyAvailableShifts: weekly
    }));
    const before = JSON.stringify(students);
    for (const options of availabilityModes) {
      const result = runMonthSchedule(students, 2026, 11, options);
      result.weeks.forEach((week, i) => {
        const assigned = Object.values(week.scheduleTable)
          .flatMap(slot => [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean));
        if (i === 1) assert.ok(assigned.length > 0, 'Tuần 2 có đăng ký T4_S vẫn phải được xếp');
        else assert.strictEqual(assigned.length, 0, `Tuần ${i + 1} không đăng ký nhưng bị xếp; ${JSON.stringify(options)}`);
      });
    }
    assert.strictEqual(JSON.stringify(students), before, 'Không sửa dữ liệu đăng ký đầu vào');
  }
});

runTest('Mọi chế độ: cấu trúc tuần rỗng/null không được dùng danh sách gộp còn sót', () => {
  for (const weekly of [{}, [], { 1: null, 2: null, 3: null, 4: null }]) {
    const students = ['old', 'new'].map(role => ({
      id: `empty_${role}`, role, availableShifts: ['T4_S'], monthlyAvailableShifts: weekly
    }));
    for (const options of availabilityModes) {
      const result = runMonthSchedule(students, 2026, 11, options);
      assert.strictEqual(result.uniqueAssignedCount, 0, JSON.stringify(options));
    }
  }
});

runTest('Dữ liệu cũ chưa có cấu trúc tuần vẫn dùng availableShifts, không xếp ngoài ca đã khai', () => {
  const students = ['old', 'new'].map(role => ({ id: `legacy_${role}`, role, availableShifts: ['T4_C'] }));
  for (const options of availabilityModes) {
    const result = runMonthSchedule(students, 2026, 11, options);
    result.weeks.forEach(week => {
      assert.ok(week.scheduleTable.T4_C.oldMember || week.scheduleTable.T4_C.newMember);
      assert.strictEqual(week.scheduleTable.T4_S.oldMember, null);
      assert.strictEqual(week.scheduleTable.T4_S.newMember, null);
    });
  }
});

// ============================================================================
// TEST GROUP 9: ƯU TIÊN NHÓM (Cân bằng / Ưu tiên Mới / Ưu tiên Cũ)
// ============================================================================
const ALL_SHIFTS = SHIFTS.map(s => s.id);

/** Danh sách CTV mẫu: n người, k người đầu là Cũ, tất cả rảnh mọi ca mọi tuần. */
function makeRoster(countOld, countNew, shifts = ALL_SHIFTS) {
  const monthly = { 1: shifts, 2: shifts, 3: shifts, 4: shifts };
  return [
    ...Array.from({ length: countOld }, (_, i) => ({
      id: `o${i}`, studentId: `210000${i}`, fullName: `Cu ${i}`, role: 'old',
      availableShifts: shifts, monthlyAvailableShifts: monthly
    })),
    ...Array.from({ length: countNew }, (_, i) => ({
      id: `n${i}`, studentId: `220000${i}`, fullName: `Moi ${i}`, role: 'new',
      availableShifts: shifts, monthlyAvailableShifts: monthly
    }))
  ];
}

/** Số ca mỗi người trong cả tháng, đọc từ chính bảng phân công (không tin stats). */
function countsFromSchedule(result) {
  const counts = {};
  (result.weeks || []).forEach(week => {
    Object.values(week.scheduleTable || {}).forEach(slot => {
      [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).forEach(m => {
        counts[m.id] = (counts[m.id] || 0) + 1;
      });
    });
  });
  return counts;
}

function shareOf(result, role) {
  const counts = countsFromSchedule(result);
  return Object.entries(counts)
    .filter(([id]) => (role === 'old' ? id.startsWith('o') : id.startsWith('n')))
    .reduce((sum, [, n]) => sum + n, 0);
}

runTest('Cân bằng: chênh lệch số ca max-min ≤ 1 và tỉ lệ Cũ/Mới theo quy mô nhóm', () => {
  const students = makeRoster(4, 2);
  const result = runMonthSchedule(students, 2026, 11, {
    peoplePerShift: 1, anyRole: true, groupPriority: 'balance'
  });
  const counts = countsFromSchedule(result);
  const values = students.map(s => counts[s.id] || 0);
  assert.strictEqual(values.reduce((a, b) => a + b, 0), 40, 'Phải lấp đủ 40 ca');
  assert.ok(Math.max(...values) - Math.min(...values) <= 1,
    `Cân bằng phải chia đều: ${JSON.stringify(values)}`);
  // 6 người chia 40 ca -> mỗi người 6 hoặc 7 ca, nên nhóm 2 người Mới phải
  // nhận xấp xỉ 2/6 tổng số ca (12..14), tức tỉ lệ theo quy mô nhóm.
  const newShare = shareOf(result, 'new');
  assert.ok(newShare >= 12 && newShare <= 14,
    `Nhóm Mới (2/6 người) phải nhận ~1/3 số ca, thực tế ${newShare}`);
});

runTest('Ưu tiên người Mới: nhóm Mới nhận nhiều ca hơn chế độ Cân bằng, trong trần công bằng + 1', () => {
  // 2 Cũ + 2 Mới, 40 chỗ -> suất công bằng 10, trần ưu tiên 11.
  const students = makeRoster(2, 2);
  const balanced = runMonthSchedule(students, 2026, 11, {
    peoplePerShift: 1, anyRole: true, groupPriority: 'balance'
  });
  const newFirst = runMonthSchedule(students, 2026, 11, {
    peoplePerShift: 1, anyRole: true, groupPriority: 'new'
  });
  assert.ok(shareOf(newFirst, 'new') > shareOf(balanced, 'new'),
    `Ưu tiên Mới phải cho nhóm Mới nhiều ca hơn Cân bằng `
    + `(${shareOf(newFirst, 'new')} vs ${shareOf(balanced, 'new')})`);

  // Trần ưu tiên = floor(40 chỗ / 4 người đăng ký) + 1 = 11.
  const limit = window.SchedulerEngine.computePriorityLimit(40, students);
  assert.strictEqual(limit, 11, 'Trần ưu tiên của bộ dữ liệu này phải là 11');
  const counts = countsFromSchedule(newFirst);
  students.filter(s => s.role === 'new').forEach(s => {
    assert.ok(counts[s.id] <= limit,
      `${s.id} nhận ${counts[s.id]} ca, vượt trần ${limit}`);
  });
  // Và không ai bị đói ca: nhóm Cũ vẫn phải có ca.
  students.forEach(s => {
    assert.ok((counts[s.id] || 0) >= 1, `${s.id} không có ca nào dù vẫn còn chỗ`);
  });
});

runTest('Ưu tiên người Cũ: đối xứng với ưu tiên Mới, vẫn không ai bị đói ca', () => {
  const students = makeRoster(2, 2);
  const balanced = runMonthSchedule(students, 2026, 11, {
    peoplePerShift: 1, anyRole: true, groupPriority: 'balance'
  });
  const oldFirst = runMonthSchedule(students, 2026, 11, {
    peoplePerShift: 1, anyRole: true, groupPriority: 'old'
  });
  assert.ok(shareOf(oldFirst, 'old') > shareOf(balanced, 'old'),
    `Ưu tiên Cũ phải cho nhóm Cũ nhiều ca hơn Cân bằng `
    + `(${shareOf(oldFirst, 'old')} vs ${shareOf(balanced, 'old')})`);
  const counts = countsFromSchedule(oldFirst);
  students.forEach(s => {
    assert.ok((counts[s.id] || 0) >= 1, `${s.id} không có ca nào dù vẫn còn chỗ`);
  });
  students.filter(s => s.role === 'old').forEach(s => {
    assert.ok(counts[s.id] <= 11, `${s.id} nhận ${counts[s.id]} ca, vượt trần 11`);
  });
});

runTest('Chống đói ca thắng mọi ưu tiên: thiếu chỗ thì mỗi người tối đa 1 ca', () => {
  // 50 người đăng ký, chỉ 40 chỗ (1 người/ca). Không ai được nhận ca thứ 2
  // trong khi vẫn còn người chưa có ca nào — kể cả nhóm được ưu tiên.
  const students = makeRoster(25, 25);
  for (const groupPriority of ['balance', 'new', 'old']) {
    const result = runMonthSchedule(students, 2026, 11, {
      peoplePerShift: 1, anyRole: true, groupPriority
    });
    const counts = countsFromSchedule(result);
    const values = Object.values(counts);
    assert.strictEqual(values.reduce((a, b) => a + b, 0), 40, `${groupPriority}: phải lấp đủ 40 ca`);
    assert.strictEqual(Math.max(...values), 1,
      `${groupPriority}: không ai được 2 ca khi còn người chưa có ca nào`);
    assert.strictEqual(values.length, 40, `${groupPriority}: phải phủ đúng 40 người khác nhau`);
  }
});

runTest('Ưu tiên nhóm 2 người/ca không phân biệt: vẫn đủ 2 người mỗi ca và đúng ca rảnh', () => {
  const students = makeRoster(3, 3);
  for (const groupPriority of ['balance', 'new', 'old']) {
    const result = runMonthSchedule(students, 2026, 11, {
      peoplePerShift: 2, anyRole: true, groupPriority
    });
    result.weeks.forEach(week => {
      const seen = new Set();
      Object.entries(week.scheduleTable).forEach(([shiftId, slot]) => {
        const members = [slot.oldMember, slot.newMember].filter(Boolean);
        assert.strictEqual(members.length, 2, `${groupPriority}/${shiftId}: phải đủ 2 người`);
        members.forEach(m => {
          assert.ok(m.availableShifts.includes(shiftId), 'Không được xếp ngoài ca rảnh');
          const key = `${m.id}@${shiftId.split('_')[0]}`;
          assert.ok(!seen.has(key), `${m.id} bị xếp 2 ca cùng ngày`);
          seen.add(key);
        });
      });
    });
  }
});

runTest('Ưu tiên nhóm không đổi luật 1 Mới + 1 Cũ khi chế độ là cặp vai trò', () => {
  const students = makeRoster(3, 3);
  for (const groupPriority of ['balance', 'new', 'old']) {
    const result = runMonthSchedule(students, 2026, 11, { peoplePerShift: 2, groupPriority });
    result.weeks.forEach(week => {
      Object.values(week.scheduleTable).forEach(slot => {
        assert.strictEqual(slot.oldMember.role, 'old', 'Vị trí 1 vẫn phải là Người Cũ');
        assert.strictEqual(slot.newMember.role, 'new', 'Vị trí 2 vẫn phải là Người Mới');
      });
    });
  }
});

runTest('normalizeGroupPriority: giá trị lạ hoặc thiếu đều về Cân bằng', () => {
  const norm = window.SchedulerEngine.normalizeGroupPriority;
  assert.deepStrictEqual(window.SchedulerEngine.GROUP_PRIORITY_VALUES, ['balance', 'new', 'old']);
  ['balance', 'new', 'old'].forEach(v => assert.strictEqual(norm(v), v));
  [undefined, null, '', 'any-role', 'new-first', 'balanced', 0, {}].forEach(v => {
    assert.strictEqual(norm(v), 'balance', `Giá trị ${JSON.stringify(v)} phải về 'balance'`);
  });
});

// ============================================================================
// TEST GROUP 10: BỘ GIẢI LUỒNG TỐI ƯU (min-cost max-flow) — tính tối ưu,
// tính tiền định, hiệu năng và so sánh với thuật toán greedy cũ
// ============================================================================

function seededRng(seed) {
  let value = seed >>> 0;
  return () => { value = (Math.imul(value, 1664525) + 1013904223) >>> 0; return value / 4294967296; };
}

/** Thước đo của một lịch tháng, đọc trực tiếp từ bảng phân công. */
function scheduleMetrics(result, students) {
  let filled = 0;
  let sameDay = 0;
  const counts = {};
  students.forEach(s => { counts[s.id] = 0; });
  (result.weeks || []).forEach(week => {
    const perDay = {};
    Object.entries(week.scheduleTable || {}).forEach(([shiftId, slot]) => {
      const day = shiftId.split('_')[0];
      [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).forEach(m => {
        filled++;
        counts[m.id] = (counts[m.id] || 0) + 1;
        const key = `${m.id}|${day}`;
        perDay[key] = (perDay[key] || 0) + 1;
        if (perDay[key] >= 2) sameDay++;
      });
    });
  });
  const registered = students.filter(
    s => Object.values(s.monthlyAvailableShifts || {}).some(a => (a || []).length > 0)
  );
  const values = registered.map(s => counts[s.id] || 0);
  return {
    filled,
    sameDay,
    coverage: values.filter(v => v > 0).length,
    spread: values.length > 0 ? Math.max(...values) - Math.min(...values) : 0,
    sumSquares: values.reduce((sum, v) => sum + v * v, 0),
    counts
  };
}

function randomRoster(seed, sparse) {
  const rnd = seededRng(seed);
  const size = 3 + Math.floor(rnd() * 16);
  return Array.from({ length: size }, (_, i) => {
    const monthly = {};
    for (let w = 1; w <= 4; w++) {
      const p = sparse ? 0.12 : 0.15 + rnd() * 0.5;
      monthly[w] = ALL_SHIFTS.filter(() => rnd() < p);
    }
    return {
      id: `r${i}`, studentId: `23${String(i).padStart(5, '0')}`, fullName: `CTV ${i}`,
      role: rnd() < 0.45 ? 'old' : 'new',
      availableShifts: ALL_SHIFTS, monthlyAvailableShifts: monthly
    };
  });
}

const FLOW_COMPARE_MODES = [
  { peoplePerShift: 2 },
  { peoplePerShift: 1, anyRole: true },
  { peoplePerShift: 2, anyRole: true }
];

/**
 * Khoá so sánh ĐÚNG hàm mục tiêu của mạng luồng, theo thứ tự từ vựng
 * (số càng nhỏ càng tốt):
 *   1. −số chỗ lấp được      (lấp nhiều nhất)
 *   2. +số ca buộc trùng ngày (ít nhất)
 *   3. −số người có ≥ 1 ca    (phủ nhiều nhất)
 *   4. +tổng bình phương số ca (công bằng nhất)
 * Lưu ý: độ lệch max-min KHÔNG phải một bậc riêng — nó là hệ quả của bậc 4.
 * Tránh một ca trùng ngày được xếp TRƯỚC việc san bằng số ca, nên có trường
 * hợp lịch tối ưu lệch nhiều hơn một chút mà vẫn tốt hơn về tổng thể.
 */
function objectiveKey(metrics) {
  return [-metrics.filled, metrics.sameDay, -metrics.coverage, metrics.sumSquares];
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

runTest('Bộ giải luồng KHÔNG BAO GIỜ kém hơn greedy cũ trên 200 danh sách ngẫu nhiên', () => {
  // Đối chiếu trực tiếp: cùng đầu vào, `useFlow: false` chạy đường greedy cũ.
  const summary = [];
  FLOW_COMPARE_MODES.forEach(mode => {
    let better = 0;
    let spreadBetter = 0;
    let sameDayBetter = 0;
    let spreadGreedy = 0;
    let spreadFlow = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const students = randomRoster(seed * 97, false);
      const greedy = runMonthSchedule(students, 2026, 11, { ...mode, useFlow: false });
      const flow = runMonthSchedule(students, 2026, 11, mode);
      const g = scheduleMetrics(greedy, students);
      const f = scheduleMetrics(flow, students);
      const label = `${JSON.stringify(mode)} seed=${seed}`;
      const cmp = compareKeys(objectiveKey(f), objectiveKey(g));
      assert.ok(cmp <= 0,
        `${label}: lịch của bộ giải luồng kém hơn greedy. `
        + `luồng=${JSON.stringify(objectiveKey(f))} greedy=${JSON.stringify(objectiveKey(g))}`);
      assert.ok(f.filled >= g.filled,
        `${label}: luồng lấp ít chỗ hơn greedy (${f.filled} < ${g.filled})`);
      if (cmp < 0) better++;
      if (f.spread < g.spread) spreadBetter++;
      if (f.sameDay < g.sameDay) sameDayBetter++;
      spreadGreedy += g.spread;
      spreadFlow += f.spread;
    }
    summary.push(`${JSON.stringify(mode)}: tốt hơn ${better}/200 `
      + `(lệch ca ${spreadFlow} vs ${spreadGreedy}, bớt trùng ngày ${sameDayBetter} lần)`);
    assert.ok(better > 0, `${JSON.stringify(mode)}: luồng phải tốt hơn greedy ở ít nhất một danh sách`);
  });
  console.log(`      · ${summary.join('\n      · ')}`);
});

runTest('Bộ giải luồng tiền định: cùng đầu vào cho ra cùng một lịch', () => {
  const signature = (result) => JSON.stringify((result.weeks || []).map(
    w => Object.entries(w.scheduleTable).map(([id, slot]) => [
      id, slot.oldMember?.id || null, slot.newMember?.id || null
    ])
  ));
  for (const mode of FLOW_COMPARE_MODES.concat([{ peoplePerShift: 1, anyRole: true, groupPriority: 'new' }])) {
    const students = randomRoster(4242, false);
    const first = signature(runMonthSchedule(students, 2026, 11, mode));
    assert.strictEqual(signature(runMonthSchedule(students, 2026, 11, mode)), first,
      `${JSON.stringify(mode)}: lần chạy thứ 2 khác lần 1`);
    assert.strictEqual(signature(runMonthSchedule(students, 2026, 11, mode)), first,
      `${JSON.stringify(mode)}: lần chạy thứ 3 khác lần 1`);
  }
});

runTest('Hiệu năng: 60 CTV × 4 tuần xếp xong dưới 200 ms ở mọi chế độ', () => {
  const students = Array.from({ length: 60 }, (_, i) => {
    const monthly = {};
    for (let w = 1; w <= 4; w++) monthly[w] = ALL_SHIFTS;
    return {
      id: `p${i}`, studentId: `24${String(i).padStart(5, '0')}`, fullName: `CTV ${i}`,
      role: i % 3 === 0 ? 'old' : 'new',
      availableShifts: ALL_SHIFTS, monthlyAvailableShifts: monthly
    };
  });
  const modes = FLOW_COMPARE_MODES.concat([
    { peoplePerShift: 1, anyRole: true, groupPriority: 'new' },
    { peoplePerShift: 1, schedulingMode: 'new-first' }
  ]);
  modes.forEach(mode => {
    const started = Date.now();
    runMonthSchedule(students, 2026, 11, mode);
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 200, `${JSON.stringify(mode)} mất ${elapsed} ms (ngưỡng 200 ms)`);
  });
});

/**
 * Tìm kiếm VÉT CẠN cho mô hình 1 người/ca, không phân biệt vai trò, 1 tuần.
 * Hàm mục tiêu xếp theo thứ tự từ vựng, GIỐNG HỆT hàm mục tiêu của mạng luồng:
 *   nhiều chỗ lấp nhất → ít ca trùng ngày nhất → nhiều người có ca nhất →
 *   tổng bình phương số ca nhỏ nhất.
 */
function bruteForceSingleWeek(students) {
  const candidates = SHIFTS.map(shift => students.filter(
    s => (s.availableShifts || []).includes(shift.id)
  ));
  const usable = SHIFTS.map((shift, i) => i).filter(i => candidates[i].length > 0);
  let best = null;
  const pick = new Array(SHIFTS.length).fill(null);

  const evaluate = () => {
    const counts = {};
    const perDay = {};
    let filled = 0;
    let sameDay = 0;
    pick.forEach((student, i) => {
      if (!student) return;
      filled++;
      counts[student.id] = (counts[student.id] || 0) + 1;
      const key = `${student.id}|${SHIFTS[i].dayKey}`;
      perDay[key] = (perDay[key] || 0) + 1;
      if (perDay[key] >= 2) sameDay++;
    });
    const values = Object.values(counts);
    const key = [
      -filled, sameDay, -values.length, values.reduce((sum, v) => sum + v * v, 0)
    ];
    if (!best || key.join(',') < best.key.join(',')) {
      // So sánh từ vựng trên số, không dùng chuỗi.
    }
    if (!best) { best = { key, filled, sameDay, coverage: values.length }; return; }
    for (let i = 0; i < key.length; i++) {
      if (key[i] < best.key[i]) { best = { key, filled, sameDay, coverage: values.length }; return; }
      if (key[i] > best.key[i]) return;
    }
  };

  const recurse = (idx) => {
    if (idx >= usable.length) { evaluate(); return; }
    const shiftIdx = usable[idx];
    pick[shiftIdx] = null;
    recurse(idx + 1);
    candidates[shiftIdx].forEach(student => {
      pick[shiftIdx] = student;
      recurse(idx + 1);
    });
    pick[shiftIdx] = null;
  };
  recurse(0);
  return best;
}

runTest('Tối ưu chứng minh được: trùng khớp tìm kiếm vét cạn trên các danh sách nhỏ', () => {
  // Giới hạn để vét cạn khả thi: ≤ 4 ca có ứng viên, ≤ 3 ứng viên mỗi ca.
  const cases = [
    [['T2_S', 'T2_C'], ['T2_S'], ['T2_C', 'T3_S']],
    [['T2_S'], ['T2_S'], ['T2_S', 'T3_C']],
    [['T2_S', 'T3_S', 'T4_S'], ['T3_S'], ['T4_S'], ['T2_S', 'T4_S']],
    [['T2_S', 'T2_C'], ['T2_S', 'T2_C'], ['T2_S', 'T2_C']],
    [['T5_S', 'T5_C', 'T6_S'], ['T5_S'], ['T6_S'], ['T5_C']],
    [['T2_S'], ['T3_S'], ['T4_S'], ['T5_S']]
  ];
  cases.forEach((availList, caseIdx) => {
    const students = availList.map((shifts, i) => ({
      id: `b${i}`, studentId: `25${i}`, fullName: `B${i}`,
      role: i % 2 === 0 ? 'old' : 'new', availableShifts: shifts
    }));
    const optimal = bruteForceSingleWeek(students);
    const week = window.SchedulerEngine.solveWeeklySchedule(students, [], {}, {
      peoplePerShift: 1, anyRole: true, groupPriority: 'balance'
    });
    const counts = {};
    const perDay = {};
    let filled = 0;
    let sameDay = 0;
    Object.entries(week.scheduleTable).forEach(([shiftId, slot]) => {
      const member = slot.oldMember;
      if (!member) return;
      filled++;
      counts[member.id] = (counts[member.id] || 0) + 1;
      assert.ok(students.find(s => s.id === member.id).availableShifts.includes(shiftId),
        `Case ${caseIdx}: xếp ngoài ca rảnh`);
      const key = `${member.id}|${shiftId.split('_')[0]}`;
      perDay[key] = (perDay[key] || 0) + 1;
      if (perDay[key] >= 2) sameDay++;
    });
    assert.strictEqual(filled, optimal.filled,
      `Case ${caseIdx}: lấp ${filled} chỗ, vét cạn tìm được ${optimal.filled}`);
    assert.strictEqual(sameDay, optimal.sameDay,
      `Case ${caseIdx}: ${sameDay} ca trùng ngày, vét cạn chỉ cần ${optimal.sameDay}`);
    assert.strictEqual(Object.keys(counts).length, optimal.coverage,
      `Case ${caseIdx}: phủ ${Object.keys(counts).length} người, vét cạn phủ ${optimal.coverage}`);
  });
});

runTest('Ô gán tay: bộ xếp không chiếm ô đó, không xếp trùng ngày với người đã gán tay', () => {
  // T2_S tuần 1 đã gán tay cho o0. Bộ xếp phải (a) để trống ô T2_S (giao diện
  // sẽ ghi lại người đã gán), (b) KHÔNG xếp o0 vào T2_C tuần 1 (cùng ngày T2).
  const students = makeRoster(2, 2);
  const result = runMonthSchedule(students, 2026, 11, {
    peoplePerShift: 1, anyRole: true, groupPriority: 'balance',
    manualSlots: { 1: { T2_S: { oldId: 'o0', newId: null, thirdId: null } } }
  });
  const week1 = result.weeks[0].scheduleTable;
  assert.strictEqual(week1.T2_S.oldMember, null, 'Ô đã gán tay phải để trống cho giao diện ghi lại');
  assert.notStrictEqual(week1.T2_C.oldMember && week1.T2_C.oldMember.id, 'o0',
    'Không được xếp người đã gán tay vào ca còn lại CÙNG NGÀY');
  // Và ca gán tay vẫn được tính vào cân bằng: o0 nhận ít ca auto hơn.
  const counts = countsFromSchedule(result);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  assert.strictEqual(total, 39, '39 ca auto + 1 ca gán tay = 40');
  assert.ok((counts.o0 || 0) <= Math.min(...students.filter(s => s.id !== 'o0').map(s => counts[s.id] || 0)),
    `o0 đã có 1 ca gán tay nên phải nhận ít ca auto nhất: ${JSON.stringify(counts)}`);
});

runTest('Ô gán tay tham chiếu CTV đã bị xoá thì bộ xếp vẫn phải điền ô đó', () => {
  const students = makeRoster(2, 2);
  const result = runMonthSchedule(students, 2026, 11, {
    peoplePerShift: 1, anyRole: true,
    manualSlots: { 1: { T2_S: { oldId: 'nguoi_da_bi_xoa', newId: null, thirdId: null } } }
  });
  assert.ok(result.weeks[0].scheduleTable.T2_S.oldMember,
    'Ô gán tay không còn hợp lệ -> auto phải xếp người cho ô đó');
});

// ============================================================================
// TEST GROUP: CÔNG BẰNG LIÊN THÁNG (options.historicalCounts)
// ============================================================================
// `historicalCounts[id]` = số ca TRUNG BÌNH MỖI THÁNG của các tháng trước
// (js/admin.js dựng từ lịch chốt của 3 tháng gần nhất). Nhóm test này khoá lại
// bốn tính chất: (1) lịch sử dồn ca về phía người gần đây trực ít, (2) CTV mới
// nhận mức trung bình nhóm thì KHÔNG bị dồn ca, (3) tiền định, (4) tắt công tắc
// (bản đồ rỗng / không truyền) thì kết quả GIỐNG HỆT bản cũ.

/** Chữ ký đầy đủ của một lịch tháng: ai trực ca nào, tuần nào. */
function assignmentSignature(result) {
  return (result.weeks || []).map(week =>
    SHIFTS.map(shift => {
      const slot = (week.scheduleTable || {})[shift.id] || {};
      return [slot.oldMember, slot.newMember, slot.thirdMember]
        .map(m => (m && m.id) || '-').join(',');
    }).join('|')
  ).join('#');
}

const HISTORY_BASE_OPTIONS = { peoplePerShift: 1, anyRole: true, groupPriority: 'balance' };

runTest('Liên tháng: không truyền / truyền bản đồ rỗng -> lịch GIỐNG HỆT bản cũ', () => {
  const students = makeRoster(2, 2);
  const off = runMonthSchedule(students, 2026, 11, HISTORY_BASE_OPTIONS);
  const empty = runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: {} });
  const nully = runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: null });
  // Toàn bộ bản đồ bằng 0 cũng phải tương đương "tắt" (normalizeHistoryBias).
  const zeros = runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: { o0: 0, o1: 0, n0: 0, n1: 0 } });
  const expected = assignmentSignature(off);
  assert.strictEqual(assignmentSignature(empty), expected,
    'Bản đồ rỗng phải cho đúng lịch của bản không có tính năng này');
  assert.strictEqual(assignmentSignature(nully), expected, 'historicalCounts = null phải bị bỏ qua');
  assert.strictEqual(assignmentSignature(zeros), expected, 'Lịch sử toàn 0 phải bị bỏ qua');
  assert.deepStrictEqual(countsFromSchedule(off), { o0: 10, o1: 10, n0: 10, n1: 10 },
    '4 CTV rảnh mọi ca, 1 người/ca -> 40 ca chia đều 10/người');
});

runTest('Liên tháng: ai tháng trước trực nhiều thì tháng này nhận ít ca hơn', () => {
  const students = makeRoster(2, 2);
  // o0 trung bình 8 ca/tháng, ba người còn lại chưa có lịch sử.
  const result = runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: { o0: 8 } });
  const counts = countsFromSchedule(result);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  assert.strictEqual(total, 40, 'Vẫn lấp đủ 40 ca: lịch sử chỉ đổi NGƯỜI, không đổi SỐ ca');
  assert.ok(counts.o0 >= 1, 'Chống đói ca vẫn là luật cao nhất: o0 phải có ít nhất 1 ca');
  assert.ok(counts.o0 < 10,
    `o0 gần đây trực nhiều nên phải nhận ít hơn suất chia đều 10 ca: ${JSON.stringify(counts)}`);
  ['o1', 'n0', 'n1'].forEach(id => {
    assert.ok(counts[id] > counts.o0,
      `${id} gần đây trực ít hơn o0 nên phải nhận nhiều ca hơn: ${JSON.stringify(counts)}`);
  });
  // Mức lệch nhỏ hơn thì dịch chuyển ít hơn (chi phí lồi, không phải bậc thang).
  const mild = countsFromSchedule(runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: { o0: 2.5 } }));
  assert.ok(mild.o0 > counts.o0 && mild.o0 < 10,
    `Lịch sử 2.5 phải dịch ít hơn lịch sử 8: ${JSON.stringify(mild)}`);
});

runTest('Liên tháng: CTV mới nhận trung bình nhóm thì KHÔNG bị dồn ca', () => {
  const students = makeRoster(2, 2);
  // n1 là CTV mới: js/admin.js gán cho họ TRUNG BÌNH NHÓM (= 4), không phải 0.
  const fair = countsFromSchedule(runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: { o0: 4, o1: 4, n0: 4, n1: 4 } }));
  const values = students.map(s => fair[s.id] || 0);
  assert.strictEqual(Math.max(...values) - Math.min(...values), 0,
    `Mọi người cùng mức lịch sử -> chia đều tuyệt đối: ${JSON.stringify(fair)}`);
  assert.strictEqual(fair.n1, 10, 'CTV mới nhận đúng suất chia đều, không nhiều hơn');
  // Và đây là lý do phải dùng trung bình nhóm: để 0 thì CTV mới bị dồn ca.
  const flooded = countsFromSchedule(runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: { o0: 4, o1: 4, n0: 4, n1: 0 } }));
  assert.ok(flooded.n1 > fair.n1,
    `Để lịch sử = 0 thì CTV mới bị dồn ca (đây là hành vi phải tránh): ${JSON.stringify(flooded)}`);
});

runTest('Liên tháng: tiền định — cùng đầu vào luôn ra cùng một lịch', () => {
  const students = makeRoster(3, 3);
  const history = { o0: 7.5, o1: 2.25, o2: 0.5, n0: 4, n1: 4, n2: 11.75 };
  // Thứ tự khoá trong object KHÔNG được ảnh hưởng tới kết quả.
  const shuffled = {};
  ['n2', 'o1', 'n0', 'o2', 'n1', 'o0'].forEach(id => { shuffled[id] = history[id]; });
  const a = runMonthSchedule(students, 2026, 11, { ...HISTORY_BASE_OPTIONS, historicalCounts: history });
  const b = runMonthSchedule(students, 2026, 11, { ...HISTORY_BASE_OPTIONS, historicalCounts: history });
  const c = runMonthSchedule(students, 2026, 11, { ...HISTORY_BASE_OPTIONS, historicalCounts: shuffled });
  assert.strictEqual(assignmentSignature(a), assignmentSignature(b), 'Hai lần chạy phải ra y hệt');
  assert.strictEqual(assignmentSignature(a), assignmentSignature(c),
    'Đổi thứ tự khoá của bản đồ lịch sử không được đổi lịch');
  const counts = countsFromSchedule(a);
  assert.ok((counts.n2 || 0) < (counts.o2 || 0),
    `n2 (11.75 ca/tháng) phải nhận ít hơn o2 (0.5 ca/tháng): ${JSON.stringify(counts)}`);
});

runTest('Liên tháng: không phá chống đói ca, ưu tiên nhóm và chế độ new-first', () => {
  // Lịch sử rất dày cho CẢ nhóm Mới vẫn không được phá luật "mỗi người Mới
  // đúng 1 ca/tháng rồi nhường phần còn lại cho người Cũ" (bậc 3 > bậc 4).
  const students = makeRoster(2, 3);
  const opts = { peoplePerShift: 1, schedulingMode: 'new-first', groupPriority: 'new' };
  const plain = countsFromSchedule(runMonthSchedule(students, 2026, 11, opts));
  const heavy = countsFromSchedule(runMonthSchedule(students, 2026, 11,
    { ...opts, historicalCounts: { n0: 9, n1: 9, n2: 9 } }));
  ['n0', 'n1', 'n2'].forEach(id => {
    assert.strictEqual(plain[id], 1, `new-first: ${id} phải có đúng 1 ca`);
    assert.strictEqual(heavy[id], 1, `new-first + lịch sử dày: ${id} vẫn phải có đúng 1 ca`);
  });
  // Người Cũ chưa có lịch sử nhưng bị đẩy lịch sử trần cũng vẫn phải có ca
  // (chống đói ca ở bậc 2 nằm trên bậc 4).
  const starved = countsFromSchedule(runMonthSchedule(makeRoster(2, 2), 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: { o0: 1e9, o1: 1e9, n0: 0, n1: 0 } }));
  assert.ok((starved.o0 || 0) >= 1 && (starved.o1 || 0) >= 1,
    `Lịch sử vượt trần vẫn không được để ai mất trắng ca: ${JSON.stringify(starved)}`);
});

runTest('Liên tháng: normalizeHistoryBias chặn giá trị rác và giữ trần', () => {
  const { normalizeHistoryBias, MAX_FLOW_HISTORY_BIAS } = window.SchedulerEngine;
  assert.strictEqual(normalizeHistoryBias(undefined), 0);
  assert.strictEqual(normalizeHistoryBias(null), 0);
  assert.strictEqual(normalizeHistoryBias('abc'), 0);
  assert.strictEqual(normalizeHistoryBias(NaN), 0);
  assert.strictEqual(normalizeHistoryBias(Infinity), 0);
  assert.strictEqual(normalizeHistoryBias(-3), 0, 'Giá trị âm bị bỏ: chi phí cung luồng phải ≥ 0');
  assert.strictEqual(normalizeHistoryBias(4), 4);
  assert.strictEqual(normalizeHistoryBias(4.00049), 4);
  assert.strictEqual(normalizeHistoryBias(1 / 3), 0.333, 'Làm tròn 3 chữ số -> tiền định');
  assert.strictEqual(normalizeHistoryBias(1e9), MAX_FLOW_HISTORY_BIAS, 'Phải chặn trần');
  assert.ok(MAX_FLOW_HISTORY_BIAS < 1e6,
    'Trần bậc 4 phải nhỏ hơn trọng số ưu tiên nhóm (bậc 3) để không lật thứ tự bậc');
});

// ============================================================================
// TEST GROUP: GIẢM CHẤN CÔNG BẰNG LIÊN THÁNG (dampenHistoryBias)
// ============================================================================
// Chi phí bậc 4 là 2(t + b) − 1 nên nghiệm tối ưu cân bằng chi phí biên:
// t_i ≈ suất_chia_đều − (b_i − trung bình b). Nghĩa là ĐỘ LỆCH lịch sử bị trừ
// THẲNG vào số ca tháng này, một-đổi-một. Không chặn thì một tháng bất thường
// được bù hết trong đúng một tháng và người đó gần như mất trắng ca — chỉ là
// đổi chiều bất công. Nhóm test này khoá lại cái trần ±30% suất chia đều.

/** Suất chia đều và biên cho phép của một lần xếp lịch. */
function fairShareBounds(totalSeats, people) {
  const fair = totalSeats / people;
  return { fair, limit: 0.3 * fair };
}

runTest('Giảm chấn: độ lệch quanh trung bình luôn ≤ 0.3 suất chia đều', () => {
  const { dampenHistoryBias, HISTORY_BIAS_SHARE_RATIO } = window.SchedulerEngine;
  assert.strictEqual(HISTORY_BIAS_SHARE_RATIO, 0.3,
    'Trần giảm chấn phải là 0.3 suất chia đều (±30%)');
  // Mỗi bộ: [ids, bản đồ lịch sử, tổng chỗ trực]
  const cases = [
    [['a', 'b', 'c', 'd'], { a: 20, b: 5, c: 7, d: 10 }, 40],
    [['a', 'b', 'c', 'd'], { a: 0, b: 0, c: 0, d: 40 }, 40],
    [['a', 'b'], { a: 1e9, b: 0 }, 40],
    [['a', 'b', 'c'], { a: 3, b: 3.5, c: 4 }, 12],
    [['a', 'b', 'c', 'd', 'e', 'f'], { a: 7.5, b: 2.25, c: 0.5, d: 4, e: 4, f: 11.75 }, 40]
  ];
  cases.forEach(([ids, history, seats]) => {
    const bias = dampenHistoryBias(history, ids, seats);
    const values = ids.map(id => bias[id]);
    const { limit } = fairShareBounds(seats, ids.length);
    values.forEach(v => assert.ok(v >= 0,
      `Độ lệch đưa vào mạng luồng phải ≥ 0: ${JSON.stringify(bias)}`));
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    values.forEach((v, i) => {
      // +1e-9 cho sai số làm tròn 3 chữ số.
      assert.ok(Math.abs(v - mean) <= limit + 1e-9,
        `${ids[i]} lệch ${(v - mean).toFixed(3)} so với trung bình, trần là ${limit}: `
        + JSON.stringify(bias));
    });
  });
});

runTest('Giảm chấn: bản đồ rỗng / toàn 0 / cùng một mức -> TOÀN 0 (tắt hoàn toàn)', () => {
  const { dampenHistoryBias } = window.SchedulerEngine;
  const ids = ['a', 'b', 'c'];
  const zeroed = { a: 0, b: 0, c: 0 };
  assert.deepStrictEqual(dampenHistoryBias({}, ids, 30), zeroed, 'Bản đồ rỗng');
  assert.deepStrictEqual(dampenHistoryBias(null, ids, 30), zeroed, 'null');
  assert.deepStrictEqual(dampenHistoryBias({ a: 0, b: 0, c: 0 }, ids, 30), zeroed, 'Toàn 0');
  assert.deepStrictEqual(dampenHistoryBias({ a: 6, b: 6, c: 6 }, ids, 30), zeroed,
    'Cùng một mức lịch sử -> không có gì để so sánh, phải trả về toàn 0');
  assert.deepStrictEqual(dampenHistoryBias({ a: 9, b: 1, c: 1 }, ids, 0), zeroed,
    'Không có chỗ trực -> suất chia đều = 0 -> trần = 0 -> không dịch gì');
  assert.deepStrictEqual(dampenHistoryBias({ a: 9 }, [], 30), {}, 'Danh sách CTV rỗng');
});

runTest('Giảm chấn: tiền định — thứ tự khoá và số lần gọi không đổi kết quả', () => {
  const { dampenHistoryBias } = window.SchedulerEngine;
  const ids = ['a', 'b', 'c', 'd'];
  const history = { a: 20, b: 5, c: 7, d: 10 };
  const shuffled = {};
  ['d', 'b', 'a', 'c'].forEach(id => { shuffled[id] = history[id]; });
  const first = dampenHistoryBias(history, ids, 40);
  assert.deepStrictEqual(dampenHistoryBias(history, ids, 40), first, 'Hai lần gọi phải y hệt');
  assert.deepStrictEqual(dampenHistoryBias(shuffled, ids, 40), first,
    'Đổi thứ tự khoá của bản đồ lịch sử không được đổi kết quả');
  Object.values(first).forEach(v => assert.strictEqual(v, Math.round(v * 1000) / 1000,
    'Mọi giá trị phải được làm tròn 3 chữ số thập phân'));
});

runTest('Giảm chấn: A trực 20 ca tháng trước, nhóm 5–10 -> A vẫn được ≥ 7/40 ca', () => {
  // Đây chính là ví dụ của bản CHƯA giảm chấn: A nhận ĐÚNG 1 ca (bị bù hết
  // trong một tháng). Sau khi chặn ±30% suất chia đều (suất = 40/4 = 10, trần
  // = 3) thì A phải nằm trong [7, 13].
  const students = makeRoster(2, 2);
  const history = { o0: 20, o1: 5, n0: 7, n1: 10 };
  const result = runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: history });
  const counts = countsFromSchedule(result);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  assert.strictEqual(total, 40, 'Vẫn lấp đủ 40 ca');
  const { fair, limit } = fairShareBounds(40, students.length);
  assert.ok(counts.o0 >= 7,
    `A trực dày tháng trước vẫn phải được ít nhất 7/40 ca, đang có ${counts.o0}: `
    + JSON.stringify(counts));
  // Không ai được lệch quá ±30% suất chia đều (cộng 1 ca cho phần nguyên hoá).
  students.forEach(s => {
    const got = counts[s.id] || 0;
    assert.ok(Math.abs(got - fair) <= limit + 1,
      `${s.id} nhận ${got} ca, suất chia đều ${fair} ± ${limit} (+1 nguyên hoá): `
      + JSON.stringify(counts));
  });
  // Thứ tự vẫn đúng: ai tháng trước trực nhiều thì tháng này ít hơn.
  assert.ok(counts.o0 < counts.n1 && counts.n1 <= counts.n0 && counts.n0 <= counts.o1,
    `Thứ tự số ca phải ngược với thứ tự lịch sử (A 20 > d 10 > c 7 > b 5): `
    + JSON.stringify(counts));
});

runTest('Giảm chấn: lịch sử cực đoan vẫn không phá chống đói ca và new-first', () => {
  // Một người trực gấp nhiều lần cả nhóm cũng chỉ bị trừ tối đa 30% suất.
  const extreme = countsFromSchedule(runMonthSchedule(makeRoster(2, 2), 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: { o0: 1e9, o1: 0, n0: 0, n1: 0 } }));
  assert.ok((extreme.o0 || 0) >= 7,
    `Lịch sử vượt trần vẫn chỉ được trừ 30% suất (≥ 7/40): ${JSON.stringify(extreme)}`);
  assert.strictEqual(Object.values(extreme).reduce((a, b) => a + b, 0), 40,
    'Số chỗ trực được lấp không đổi');
  // new-first: mỗi người Mới ĐÚNG 1 ca, giảm chấn không được nới luật này.
  const nf = countsFromSchedule(runMonthSchedule(makeRoster(2, 3), 2026, 11,
    {
      peoplePerShift: 1, schedulingMode: 'new-first', groupPriority: 'new',
      historicalCounts: { n0: 20, n1: 0, n2: 9, o0: 1, o1: 18 }
    }));
  ['n0', 'n1', 'n2'].forEach(id => assert.strictEqual(nf[id], 1,
    `new-first + lịch sử lệch mạnh: ${id} vẫn phải có đúng 1 ca: ${JSON.stringify(nf)}`));
});

runTest('Giảm chấn: phần bù còn lại chảy sang tháng sau và khoảng cách co dần', () => {
  // Chạy 4 tháng liên tiếp, mỗi tháng lấy lịch sử = TRUNG BÌNH các tháng đã
  // xếp (đúng cách js/admin.js dựng bản đồ). Tính chất phải thấy được:
  //   - mọi tháng A vẫn được ≥ 7/40 ca (trần ±30% suất chia đều),
  //   - khoảng cách lịch sử giữa A và nhóm GIẢM ĐƠN ĐIỆU qua từng tháng,
  //   - tới cuối cửa sổ thì A đã về gần suất chia đều.
  const students = makeRoster(2, 2);
  const ids = students.map(s => s.id);
  const round3 = (n) => Math.round(n * 1000) / 1000;
  // Tháng 0 (đã xảy ra, không xếp lại): A 20 ca, ba người còn lại 5 ca.
  const past = { o0: [20], o1: [5], n0: [5], n1: [5] };
  const gaps = [];
  const shares = [];
  for (let month = 11; month <= 14; month++) {
    const history = {};
    ids.forEach(id => {
      history[id] = round3(past[id].reduce((a, b) => a + b, 0) / past[id].length);
    });
    const groupMean = round3(ids.reduce((sum, id) => sum + history[id], 0) / ids.length);
    gaps.push(round3(history.o0 - groupMean));
    const counts = countsFromSchedule(runMonthSchedule(students, 2026, month,
      { ...HISTORY_BASE_OPTIONS, historicalCounts: history }));
    assert.strictEqual(Object.values(counts).reduce((a, b) => a + b, 0), 40,
      `Tháng ${month}: vẫn phải lấp đủ 40 ca`);
    assert.ok((counts.o0 || 0) >= 7,
      `Tháng ${month}: A không bao giờ được tụt dưới 7/40 ca: ${JSON.stringify(counts)}`);
    shares.push(counts.o0 || 0);
    ids.forEach(id => { past[id].push(counts[id] || 0); });
  }
  for (let i = 1; i < gaps.length; i++) {
    assert.ok(gaps[i] < gaps[i - 1],
      `Khoảng cách lịch sử của A phải co lại từng tháng, đang là ${JSON.stringify(gaps)}`);
  }
  assert.ok(shares[shares.length - 1] > shares[0],
    `Khoảng cách co lại thì phần bị trừ cũng nhỏ dần: ${JSON.stringify(shares)}`);
  assert.ok(gaps[gaps.length - 1] < gaps[0] / 3,
    `Sau 4 tháng khoảng cách phải co xuống dưới 1/3 ban đầu: ${JSON.stringify(gaps)}`);
});

console.log('\n================================================================');
// ============================================================================
// TEST GROUP: THÁNG 4 HOẶC 5 TUẦN, NGÀY NGHỈ LỄ & CÔNG BẰNG LIÊN THÁNG
// ============================================================================
// Luật lịch (từ 12/2026 trở đi): một tuần T2-T6 thuộc tháng chứa THỨ NĂM của
// nó, nên tháng có 4 HOẶC 5 tuần. Bộ xếp ca KHÔNG được biết số tuần từ bất kỳ
// nguồn nào khác ngoài lịch tháng (MonthCalendarHelper) — không từ hằng số,
// không từ ngày hôm nay. 01/01 là ngày nghỉ lễ: ca của ngày đó không tồn tại.
//
// Mốc đã xác minh: 10/2026 và 11/2026 = 4 tuần (phải GIỮ NGUYÊN, đây là dữ
// liệu đã chốt), 12/2026 = 5 tuần (30/11 -> 01/01/2027), 01/2027 = 4 tuần,
// 04/2027 và 12/2027 = 5 tuần, 01/2032 = 5 tuần với 01/01 là THỨ NĂM.

const CalHelper = window.SchedulerEngine.MonthCalendarHelper;
const {
  solveMultiWeekSchedule: solveMultiWeek,
  normalizeMonthCountsPerFourWeeks,
  FAIRNESS_BASE_WEEKS,
  markClosedShifts
} = window.SchedulerEngine;

/** Danh sách CTV rảnh MỌI ca ở MỌI tuần của tháng N tuần (fixture giả). */
function makeRosterForWeeks(countOld, countNew, totalWeeks) {
  const monthly = {};
  for (let w = 1; w <= totalWeeks; w++) monthly[w] = [...ALL_SHIFTS];
  return [
    ...Array.from({ length: countOld }, (_, i) => ({
      id: `fo${i}`, studentId: `210900${i}`, fullName: `Cu Lich ${i}`, role: 'old',
      availableShifts: [...ALL_SHIFTS], monthlyAvailableShifts: monthly
    })),
    ...Array.from({ length: countNew }, (_, i) => ({
      id: `fn${i}`, studentId: `220900${i}`, fullName: `Moi Lich ${i}`, role: 'new',
      availableShifts: [...ALL_SHIFTS], monthlyAvailableShifts: monthly
    }))
  ];
}

/** Mã các ca ĐÓNG CỬA của một tuần trong kết quả xếp lịch. */
function closedIdsOf(week) {
  return Object.entries(week.scheduleTable || {})
    .filter(([, slot]) => slot.status === 'closed')
    .map(([id]) => id)
    .sort();
}

runTest('Lịch 5 tuần: runMonthSchedule tự lấy N = 5 từ lịch tháng 12/2026', () => {
  const result = runMonthSchedule(sampleStudents, 2026, 12, { peoplePerShift: 2 });
  assert.strictEqual(result.totalWeeks, 5, 'Tháng 12/2026 phải được xếp đủ 5 tuần');
  assert.strictEqual(result.weeks.length, 5, 'Mảng weeks phải có đúng 5 tuần');
  assert.strictEqual(result.calendarWeeks.length, 5, 'calendarWeeks phải có 5 tuần');
  assert.deepStrictEqual(result.weeks.map(w => w.weekNumber), [1, 2, 3, 4, 5],
    'weekNumber phải liền mạch 1..5');
  // Ngày THẬT của từng tuần, kể cả hai biên vắt qua năm.
  assert.deepStrictEqual(result.weeks.map(w => w.calendarInfo.startFullDate),
    ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'],
    'Tuần 1 phải bắt đầu 30/11/2026 (thứ Năm của nó thuộc tháng 12)');
  assert.strictEqual(result.weeks[4].calendarInfo.endFullDate, '2027-01-01',
    'Tuần 5 phải kết thúc đúng thứ Sáu 01/01/2027 (năm 2027, không phải 2026)');
  assert.strictEqual(result.week5, result.weeks[4],
    'Bí danh result.week5 phải trỏ đúng tuần 5 của tháng 5 tuần');
});

runTest('Lịch 5 tuần: xếp kín 48 ca mở của tháng 12/2026, mỗi ca 1 Cũ + 1 Mới', () => {
  const result = runMonthSchedule(sampleStudents, 2026, 12, { peoplePerShift: 2 });
  let open = 0;
  let filled = 0;
  result.weeks.forEach(week => {
    Object.entries(week.scheduleTable).forEach(([shiftId, slot]) => {
      if (slot.status === 'closed') return;
      open++;
      if (slot.oldMember && slot.newMember) filled++;
      if (slot.oldMember) {
        assert.strictEqual(slot.oldMember.role, 'old',
          `Tuần ${week.weekNumber} ca ${shiftId}: ô Người Cũ phải là role="old"`);
      }
      if (slot.newMember) {
        assert.strictEqual(slot.newMember.role, 'new',
          `Tuần ${week.weekNumber} ca ${shiftId}: ô Người Mới phải là role="new"`);
      }
    });
  });
  assert.strictEqual(open, 48, '5 tuần × 10 ca − 2 ca nghỉ lễ = 48 ca mở');
  assert.strictEqual(filled, 48, 'Toàn bộ 48 ca mở phải đủ 1 Cũ + 1 Mới');
  assert.strictEqual(result.totalShiftsInMonth, 48,
    'totalShiftsInMonth phải TRỪ ca nghỉ lễ, không phải 5 × 10');
  assert.strictEqual(result.closedShiftsInMonth, 2, 'Tháng 12/2026 có đúng 2 ca đóng cửa');
});

runTest('Nghỉ lễ 01/01: ca thứ 6 tuần 5 đóng cửa, không ai bị xếp, KHÔNG bị báo là ca thiếu', () => {
  const result = runMonthSchedule(sampleStudents, 2026, 12, { peoplePerShift: 2 });
  const week5 = result.weeks[4];
  assert.deepStrictEqual(closedIdsOf(week5), ['T6_C', 'T6_S'],
    'Đúng hai ca của thứ Sáu 01/01/2027 phải ở trạng thái closed');
  assert.deepStrictEqual(week5.closedShiftIds, ['T6_S', 'T6_C'],
    'Tuần phải LƯU lại mã ca đóng cửa để tháng đã chốt hiển thị đúng về sau');
  ['T6_S', 'T6_C'].forEach(shiftId => {
    const slot = week5.scheduleTable[shiftId];
    assert.strictEqual(slot.capacity, 0, `${shiftId}: số chỗ trực phải là 0`);
    assert.strictEqual(slot.closed, true, `${shiftId}: phải được đánh dấu closed`);
    assert.strictEqual(slot.closedReason, CalHelper.HOLIDAY_LABEL,
      `${shiftId}: lý do đóng phải đúng chuỗi "${CalHelper.HOLIDAY_LABEL}"`);
    assert.strictEqual(slot.oldMember, null, `${shiftId}: không được có Người Cũ`);
    assert.strictEqual(slot.newMember, null, `${shiftId}: không được có Người Mới`);
    assert.strictEqual(slot.thirdMember, null, `${shiftId}: không được có người thứ 3`);
  });
  assert.strictEqual(week5.summary.emptyShifts, 0,
    'Ca nghỉ lễ KHÔNG được tính vào ca thiếu người (emptyShifts)');
  assert.strictEqual(week5.summary.closedShifts, 2, 'summary phải đếm riêng 2 ca đóng cửa');
  assert.strictEqual(week5.summary.totalShifts, 8,
    'Tuần nghỉ lễ chỉ còn 8 ca thật, không phải 10');
  // Không một cảnh báo nào được nói tuần 5 thiếu người vì ngày lễ.
  const noisy = (result.warnings || []).filter(w => /T6|thứ 6|Thứ 6/i.test(w));
  assert.deepStrictEqual(noisy, [],
    `Không được cảnh báo về ca ngày lễ: ${JSON.stringify(noisy)}`);
  // Bảng công: không ai có ca nào vào ngày nghỉ lễ.
  const onHoliday = Object.values(week5.scheduleTable)
    .filter(slot => slot.status === 'closed')
    .flatMap(slot => [slot.oldMember, slot.newMember, slot.thirdMember])
    .filter(Boolean);
  assert.strictEqual(onHoliday.length, 0, 'Không CTV nào được tính công ngày nghỉ lễ');
});

runTest('Nghỉ lễ không chỉ nằm ở thứ 6: 01/01/2032 là thứ Năm của tuần 1 tháng 1/2032', () => {
  const result = runMonthSchedule(sampleStudents, 2032, 1, { peoplePerShift: 2 });
  assert.strictEqual(result.totalWeeks, 5, 'Tháng 1/2032 có 5 tuần');
  assert.strictEqual(result.weeks[0].calendarInfo.startFullDate, '2031-12-29',
    'Tuần 1 của tháng 1/2032 bắt đầu từ 29/12/2031');
  assert.deepStrictEqual(closedIdsOf(result.weeks[0]), ['T5_C', 'T5_S'],
    'Ngày lễ phải được tra theo NGÀY THẬT (01/01/2032 là thứ Năm), không theo thứ cố định');
  assert.deepStrictEqual(closedIdsOf(result.weeks[4]), [],
    'Các tuần còn lại không có ca đóng cửa');
  assert.strictEqual(result.totalShiftsInMonth, 48, '5 × 10 − 2 ca nghỉ lễ');
});

runTest('Mọi chế độ xếp (luồng, greedy, 1 người/ca, ca 3 người, ngẫu nhiên) đều né ngày nghỉ lễ', () => {
  const modes = {
    'luồng 2 người/ca': { peoplePerShift: 2 },
    'greedy 2 người/ca': { peoplePerShift: 2, useFlow: false },
    'bất kể vai trò': { anyRole: true, peoplePerShift: 2 },
    '1 người/ca': { peoplePerShift: 1 },
    'ca 3 người': { peoplePerShift: 2, useFlow: false, thirdShifts: ['T2_S'] },
    'ngẫu nhiên': { peoplePerShift: 1, schedulingMode: 'random' }
  };
  Object.entries(modes).forEach(([label, options]) => {
    const week5 = runMonthSchedule(sampleStudents, 2026, 12, options).weeks[4];
    assert.deepStrictEqual(closedIdsOf(week5), ['T6_C', 'T6_S'],
      `Chế độ "${label}": hai ca ngày lễ phải đóng cửa`);
    assert.strictEqual(week5.summary.emptyShifts, 0,
      `Chế độ "${label}": ca ngày lễ không được tính là ca thiếu người`);
    ['T6_S', 'T6_C'].forEach(id => {
      const slot = week5.scheduleTable[id];
      assert.ok(!slot.oldMember && !slot.newMember && !slot.thirdMember,
        `Chế độ "${label}": ${id} phải trống hẳn`);
    });
    // Số ca trong thống kê phải khớp số ô thật sự có người (không tính ca đã đóng).
    const seats = Object.values(week5.scheduleTable)
      .flatMap(slot => [slot.oldMember, slot.newMember, slot.thirdMember])
      .filter(Boolean).length;
    const stats = Object.values(week5.studentStats)
      .reduce((sum, st) => sum + (st.assignedCount || 0), 0);
    assert.strictEqual(stats, seats,
      `Chế độ "${label}": studentStats phải khớp số ô có người (${stats} ≠ ${seats})`);
  });
});

runTest('Hồi quy 11/2026: vẫn 4 tuần, không ca đóng, và GIỐNG HỆT cách gọi cũ (truyền cứng 4)', () => {
  const modes = [
    { peoplePerShift: 2 },
    { peoplePerShift: 2, useFlow: false },
    { peoplePerShift: 1, anyRole: true, groupPriority: 'balance' },
    { peoplePerShift: 1, schedulingMode: 'new-first' }
  ];
  modes.forEach(options => {
    const students = makeRoster(4, 4);
    const now = runMonthSchedule(students, 2026, 11, options);
    const legacy = solveMultiWeek(students, 4, 2026, 11, options);
    assert.strictEqual(now.totalWeeks, 4, 'Tháng 11/2026 phải vẫn là 4 tuần');
    assert.strictEqual(now.closedShiftsInMonth, 0, 'Tháng 11/2026 không có ngày nghỉ lễ');
    assert.strictEqual(now.totalShiftsInMonth, 40, 'Tháng 4 tuần vẫn là 40 ca');
    assert.strictEqual(assignmentSignature(now), assignmentSignature(legacy),
      `Lấy N từ lịch phải cho ĐÚNG lịch cũ: ${JSON.stringify(options)}`);
    assert.deepStrictEqual(now.weeks.map(w => w.calendarInfo.startDateStr),
      ['02/11', '09/11', '16/11', '23/11'], 'Ngày của 4 tuần tháng 11/2026 không được xê dịch');
    now.weeks.forEach(week => {
      assert.deepStrictEqual(closedIdsOf(week), [], 'Không tuần nào của 11/2026 có ca đóng');
      assert.deepStrictEqual(week.closedShiftIds, [], 'closedShiftIds của 11/2026 phải rỗng');
      assert.strictEqual(week.summary.totalShifts, 10, 'Mỗi tuần vẫn đủ 10 ca');
      assert.strictEqual(week.summary.closedShifts, 0,
        'Tuần không có ngày lễ phải báo 0 ca đóng, không phải undefined');
    });
    assert.strictEqual(now.week5, null,
      'Tháng 4 tuần: bí danh week5 phải là null (không được trỏ sang tuần khác)');
    assert.deepStrictEqual(now.warnings.filter(w => /tuần/.test(w) && /yêu cầu/i.test(w)), [],
      'Đường gọi đúng (không truyền số tuần) không được sinh cảnh báo lệch tuần');
  });
});

runTest('Hồi quy 10/2026 (trước mốc đổi luật): vẫn 4 tuần bắt đầu 05/10 dù 01/10 là thứ Năm', () => {
  const result = runMonthSchedule(makeRoster(4, 4), 2026, 10, { peoplePerShift: 2 });
  assert.strictEqual(result.totalWeeks, 4, 'Tháng trước mốc giữ nguyên luật 4 tuần');
  assert.deepStrictEqual(result.weeks.map(w => w.calendarInfo.startDateStr),
    ['05/10', '12/10', '19/10', '26/10'],
    'Luật mới KHÔNG được áp cho tháng 10/2026 (dữ liệu đã lưu trữ)');
});

runTest('Số tuần luôn bằng MonthCalendarHelper.getWeekCount, không suy từ ngày hôm nay', () => {
  const cases = [
    [2026, 10], [2026, 11], [2026, 12], [2027, 1], [2027, 2], [2027, 3],
    [2027, 4], [2027, 12], [2032, 1]
  ];
  cases.forEach(([year, month]) => {
    const result = runMonthSchedule(makeRoster(2, 2), year, month, { peoplePerShift: 1 });
    const expected = CalHelper.getWeekCount(month, year);
    assert.strictEqual(result.totalWeeks, expected,
      `Tháng ${month}/${year} phải được xếp ${expected} tuần`);
    assert.strictEqual(result.weeks.length, expected,
      `Tháng ${month}/${year}: mảng weeks phải dài ${expected}`);
    result.weeks.forEach(week => {
      assert.ok(week.calendarInfo && week.calendarInfo.startFullDate,
        `Tháng ${month}/${year} tuần ${week.weekNumber} phải có calendarInfo thật`);
    });
  });
  assert.deepStrictEqual(cases.map(([y, m]) => CalHelper.getWeekCount(m, y)),
    [4, 4, 5, 4, 4, 4, 5, 5, 5], 'Mốc số tuần của các tháng chuẩn phải đúng');
});

runTest('Tham số số tuần chỉ còn là đường ĐÈ: chu kỳ ngắn chạy được, lệch lịch thì CẢNH BÁO', () => {
  const roster = makeRosterForWeeks(3, 3, 5);
  // Đường kiểm thử cũ: chu kỳ 2 tuần vẫn phải chạy.
  const short = solveMultiWeek(roster, 2, 2026, 12, { peoplePerShift: 2 });
  assert.strictEqual(short.weeks.length, 2, 'Chu kỳ rút gọn 2 tuần vẫn phải chạy');
  assert.ok(short.warnings.some(w => w.includes('Yêu cầu xếp 2 tuần')),
    `Chu kỳ ngắn hơn lịch thật phải được cảnh báo: ${JSON.stringify(short.warnings)}`);
  // Chính là lỗi cũ: truyền cứng 4 cho tháng 5 tuần -> KHÔNG được im lặng.
  const truncated = solveMultiWeek(roster, 4, 2026, 12, { peoplePerShift: 2 });
  assert.strictEqual(truncated.weeks.length, 4, 'Số tuần được đè xuống 4');
  assert.ok(truncated.warnings.some(w => w.includes('có 5 tuần')),
    `Truyền cứng 4 cho tháng 5 tuần phải cảnh báo rõ: ${JSON.stringify(truncated.warnings)}`);
  // Vượt số tuần thật thì bị kẹp lại: tuần ảo không có ngày nên không được tạo.
  const over = solveMultiWeek(roster, 9, 2026, 11, { peoplePerShift: 2 });
  assert.strictEqual(over.weeks.length, 4, 'Không được tạo tuần vượt ngoài lịch tháng');
  over.weeks.forEach(week => assert.ok(week.calendarInfo,
    `Tuần ${week.weekNumber} bị kẹp lại vẫn phải có ngày thật`));
  assert.ok(over.warnings.some(w => w.includes('đã xếp 4 tuần')),
    `Yêu cầu 9 tuần phải được báo là đã kẹp: ${JSON.stringify(over.warnings)}`);
});

runTest('Gán tay tuần 5 được tôn trọng; gán tay ngoài số tuần của tháng được CẢNH BÁO', () => {
  const roster = makeRosterForWeeks(3, 3, 5);
  const manual = { 5: { T3_S: { oldId: 'fo0', newId: 'fn0' } } };
  const result = runMonthSchedule(roster, 2026, 12, { peoplePerShift: 2, manualSlots: manual });
  const week5 = result.weeks[4];
  assert.ok(!week5.scheduleTable.T3_S.oldMember && !week5.scheduleTable.T3_S.newMember,
    'Ô đã gán tay ở TUẦN 5 phải được auto để trống cho giao diện ghi người vào');
  // Người được gán tay không bị xếp thêm ca khác CÙNG NGÀY thứ 3 của tuần 5.
  assert.ok(!['fo0'].includes((week5.scheduleTable.T3_C.oldMember || {}).id),
    'Người gán tay thứ 3 tuần 5 không được bị xếp thêm ca chiều cùng ngày');
  // Gán tay cho tuần 5 của một tháng chỉ có 4 tuần: không được mất trong im lặng.
  const nov = runMonthSchedule(makeRoster(3, 3), 2026, 11,
    { peoplePerShift: 2, manualSlots: { 5: { T2_S: { oldId: 'o0', newId: 'n0' } } } });
  assert.ok(nov.warnings.some(w => w.includes('tuần 5 (1 ca)')),
    `Ca gán tay ngoài phạm vi tuần phải được báo: ${JSON.stringify(nov.warnings)}`);
});

runTest('Gán tay rơi vào ngày nghỉ lễ: ô vẫn đóng và KHÔNG tính ca cho ai', () => {
  const roster = makeRosterForWeeks(3, 3, 5);
  const options = {
    peoplePerShift: 2,
    manualSlots: { 5: { T6_S: { oldId: 'fo0', newId: 'fn0' } } }
  };
  const result = runMonthSchedule(roster, 2026, 12, options);
  const week5 = result.weeks[4];
  assert.strictEqual(week5.scheduleTable.T6_S.status, 'closed',
    'Ô ngày lễ vẫn phải đóng dù có bản ghi gán tay trỏ vào');
  assert.ok(result.warnings.some(w => w.includes(CalHelper.HOLIDAY_LABEL)),
    `Phải cảnh báo ca gán tay rơi vào ngày nghỉ: ${JSON.stringify(result.warnings)}`);
  // Số ca của hai người đó phải đúng bằng số ô thật sự có mặt họ.
  const seen = {};
  result.weeks.forEach(week => {
    Object.values(week.scheduleTable).forEach(slot => {
      [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).forEach(m => {
        seen[m.id] = (seen[m.id] || 0) + 1;
      });
    });
  });
  ['fo0', 'fn0'].forEach(id => {
    assert.strictEqual(result.combinedStats[id].totalCount, seen[id] || 0,
      `${id}: ca gán tay ngày lễ không được cộng thêm vào bảng công`);
  });
});

runTest('Đường "ca 3 người" cũng né ô đã gán tay (trước đây là chế độ duy nhất xếp đè)', () => {
  const students = makeRoster(2, 2, ['T2_S', 'T2_C']);
  const manualSlots = { 1: { T2_S: { oldId: 'o0', newId: 'n0' } } };
  const result = runMonthSchedule(students, 2026, 11,
    { peoplePerShift: 2, useFlow: false, thirdShifts: ['T3_S'], manualSlots });
  const slot = result.weeks[0].scheduleTable.T2_S;
  assert.ok(!slot.oldMember && !slot.newMember,
    'Ô gán tay T2_S phải trống: auto xếp vào đó là ném đi một suất trực');
  const other = result.weeks[0].scheduleTable.T2_C;
  assert.ok(other.oldMember && other.newMember,
    'Suất trực được giải phóng phải chảy sang ô còn mở');
});

runTest('markClosedShifts: trả lại số ca đã xếp sai và gọi hai lần không đổi gì', () => {
  const students = makeRoster(6, 6);
  const week = window.SchedulerEngine.solveWeeklySchedule(students, [], {}, { peoplePerShift: 2 });
  const before = Object.values(week.scheduleTable.T6_S)
    ? [week.scheduleTable.T6_S.oldMember, week.scheduleTable.T6_S.newMember].filter(Boolean)
    : [];
  const countsBefore = before.map(m => week.studentStats[m.id].assignedCount);
  markClosedShifts(week, ['T6_S'], students);
  assert.strictEqual(week.scheduleTable.T6_S.status, 'closed', 'Ô phải chuyển sang closed');
  assert.strictEqual(week.scheduleTable.T6_S.capacity, 0, 'Ô đóng không còn chỗ trực');
  assert.strictEqual(week.summary.closedShifts, 1, 'summary đếm 1 ca đóng');
  assert.strictEqual(week.summary.totalShifts, 9, 'Tuần còn 9 ca thật');
  before.forEach((m, i) => assert.strictEqual(week.studentStats[m.id].assignedCount,
    countsBefore[i] - 1, `${m.id} phải được TRẢ LẠI ca của ngày đóng cửa`));
  const snapshot = JSON.stringify({ table: week.scheduleTable, summary: week.summary });
  markClosedShifts(week, ['T6_S'], students);
  assert.strictEqual(JSON.stringify({ table: week.scheduleTable, summary: week.summary }),
    snapshot, 'Gọi lần hai phải không đổi gì (idempotent)');
  assert.strictEqual(markClosedShifts(week, [], students), week,
    'Danh sách ca đóng rỗng thì trả về nguyên kết quả');
});

runTest('Tuần 5 không có đăng ký (dữ liệu cũ chỉ lưu tuần 1..4) -> tuần 5 trống, KHÔNG sao chép tuần 4', () => {
  // makeRoster dựng monthlyAvailableShifts chỉ có khoá 1..4 — đúng hình dạng
  // mọi hồ sơ đã lưu trước khi có tuần 5. Chính sách đã chọn: thiếu khoá tuần
  // nghĩa là 0 ca, KHÔNG được mượn ca rảnh của tuần khác.
  const students = makeRoster(4, 4);
  const result = runMonthSchedule(students, 2026, 12, { peoplePerShift: 2 });
  assert.strictEqual(result.weeks.length, 5, 'Vẫn phải dựng đủ 5 tuần');
  const week5 = result.weeks[4];
  Object.entries(week5.scheduleTable).forEach(([shiftId, slot]) => {
    assert.ok(!slot.oldMember && !slot.newMember && !slot.thirdMember,
      `Tuần 5 ca ${shiftId}: không ai đăng ký thì không được xếp ai`);
  });
  assert.strictEqual(week5.summary.emptyShifts, 8,
    '8 ca mở của tuần 5 phải được báo là THIẾU NGƯỜI (2 ca còn lại là ngày lễ)');
  const counts = countsFromSchedule(result);
  const perWeek = result.weeks.map(week => Object.values(week.scheduleTable)
    .flatMap(slot => [slot.oldMember, slot.newMember]).filter(Boolean).length);
  assert.strictEqual(perWeek[4], 0, 'Tuần 5 không có một suất trực nào');
  assert.ok(perWeek.slice(0, 4).every(n => n === 20),
    `Bốn tuần đầu vẫn lấp đủ: ${JSON.stringify(perWeek)}`);
  assert.ok(Object.values(counts).every(n => n > 0),
    'Mọi CTV vẫn có ca trong 4 tuần đầu');
});

runTest('Công bằng liên tháng: quy số ca về đơn vị "ca / 4 tuần"', () => {
  assert.strictEqual(FAIRNESS_BASE_WEEKS, 4, 'Đơn vị chuẩn là 4 tuần');
  // Tháng 5 tuần: 10 ca thật = 8 ca / 4 tuần.
  assert.deepStrictEqual(normalizeMonthCountsPerFourWeeks({ a: 10, b: 5 }, 5),
    { a: 8, b: 4 }, 'Tháng 5 tuần phải được chia lại theo hệ số 4/5');
  // Tháng 4 tuần: giữ nguyên.
  assert.deepStrictEqual(normalizeMonthCountsPerFourWeeks({ a: 10, b: 5 }, 4),
    { a: 10, b: 5 }, 'Tháng 4 tuần giữ nguyên (hệ số 1)');
  // Số tuần không hợp lệ -> giữ nguyên, không bao giờ nhân với NaN.
  [0, -1, undefined, null, 'x'].forEach(bad => {
    assert.deepStrictEqual(normalizeMonthCountsPerFourWeeks({ a: 7 }, bad), { a: 7 },
      `Số tuần không hợp lệ (${JSON.stringify(bad)}) thì giữ nguyên số ca`);
  });
  // Giá trị rác bị bỏ, bản đồ đầu vào KHÔNG bị sửa.
  const input = { a: 6, b: 'x', c: null };
  assert.deepStrictEqual(normalizeMonthCountsPerFourWeeks(input, 5), { a: 4.8 },
    'Chỉ giữ các giá trị là số thật');
  assert.deepStrictEqual(input, { a: 6, b: 'x', c: null }, 'Không được sửa bản đồ đầu vào');
  assert.deepStrictEqual(normalizeMonthCountsPerFourWeeks(null, 5), {},
    'Đầu vào rỗng trả về bản đồ rỗng');
  // Làm tròn 3 chữ số thập phân (tiền định).
  Object.values(normalizeMonthCountsPerFourWeeks({ a: 7 }, 5)).forEach(v =>
    assert.strictEqual(v, Math.round(v * 1000) / 1000, 'Phải làm tròn 3 chữ số thập phân'));
});

runTest('Công bằng liên tháng: người trực tháng 5 tuần KHÔNG bị phạt oan tháng sau', () => {
  const { dampenHistoryBias } = window.SchedulerEngine;
  const students = makeRoster(2, 2);
  const ids = students.map(s => s.id);
  // A trực 10 ca trong một tháng 5 TUẦN; ba người kia trực 8 ca trong tháng 4
  // TUẦN. Cùng cường độ (2 ca/tuần) nhưng số thô khác nhau.
  const rawHistory = { o0: 10, o1: 8, n0: 8, n1: 8 };
  const fairHistory = Object.assign(
    {},
    normalizeMonthCountsPerFourWeeks({ o0: 10 }, 5),
    normalizeMonthCountsPerFourWeeks({ o1: 8, n0: 8, n1: 8 }, 4)
  );
  assert.deepStrictEqual(fairHistory, { o0: 8, o1: 8, n0: 8, n1: 8 },
    'Sau khi quy đổi, cả bốn người phải cùng mức lịch sử');
  // Bản đồ đã quy đổi: mọi người cùng mức -> độ lệch bằng 0 -> lịch y như khi tắt.
  assert.deepStrictEqual(dampenHistoryBias(fairHistory, ids, 40),
    { o0: 0, o1: 0, n0: 0, n1: 0 }, 'Cùng mức lịch sử thì không ai bị dồn/trừ ca');
  const biasedMap = dampenHistoryBias(rawHistory, ids, 40);
  assert.ok(Object.values(biasedMap).some(v => v !== biasedMap.o0),
    `Số thô chưa quy đổi thì A bị lệch: ${JSON.stringify(biasedMap)}`);
  // Và lịch thật: dùng bản đồ đã quy đổi cho ra ĐÚNG lịch của khi tắt tính năng.
  const off = countsFromSchedule(runMonthSchedule(students, 2026, 11, HISTORY_BASE_OPTIONS));
  const fair = countsFromSchedule(runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: fairHistory }));
  const raw = countsFromSchedule(runMonthSchedule(students, 2026, 11,
    { ...HISTORY_BASE_OPTIONS, historicalCounts: rawHistory }));
  assert.deepStrictEqual(fair, off,
    `Quy đổi đúng thì lịch không đổi: ${JSON.stringify({ fair, off })}`);
  assert.ok((raw.o0 || 0) < (fair.o0 || 0),
    `Không quy đổi thì A bị trừ ca oan: ${JSON.stringify({ raw, fair })}`);
});

runTest('Tháng 5 tuần: thống kê theo tuần có week5Count và countsPerWeek dài đúng N', () => {
  const dec = runMonthSchedule(sampleStudents, 2026, 12, { peoplePerShift: 2 });
  const nov = runMonthSchedule(sampleStudents, 2026, 11, { peoplePerShift: 2 });
  Object.values(dec.combinedStats).forEach(st => {
    assert.strictEqual(st.countsPerWeek.length, 5, 'countsPerWeek phải dài 5 ở tháng 5 tuần');
    assert.strictEqual(st.week5Count, st.countsPerWeek[4], 'week5Count phải khớp tuần 5');
    assert.strictEqual(st.week1Count, st.countsPerWeek[0], 'week1Count phải khớp tuần 1');
    assert.strictEqual(st.totalCount, st.countsPerWeek.reduce((a, b) => a + b, 0),
      'totalCount phải là tổng cả 5 tuần');
  });
  Object.values(nov.combinedStats).forEach(st => {
    assert.strictEqual(st.countsPerWeek.length, 4, 'Tháng 4 tuần vẫn dài 4');
    assert.strictEqual(st.week5Count, undefined,
      'Tháng 4 tuần KHÔNG được sinh thêm trường week5Count');
    ['week1Count', 'week2Count', 'week3Count', 'week4Count'].forEach(key =>
      assert.strictEqual(typeof st[key], 'number',
        `Trường cũ ${key} phải còn nguyên (dữ liệu đã đồng bộ lên Cloud đang đọc nó)`));
  });
});

runTest('Ô đã gán tay không bị auto điền và KHÔNG bị báo sai là "chưa tìm được người phù hợp"', () => {
  // Trước đây đường xếp 2 người/ca (cả khi có bản kế hoạch luồng) bỏ qua
  // options.fixedShiftIds, nên: (a) ca gán tay bị auto điền rồi giao diện ghi
  // đè -> mất trắng 2 suất trực, (b) sinh cảnh báo "chưa tìm được Người Cũ
  // phù hợp (T3_C)" cho đúng cái ô đã được xếp bằng tay.
  const manualSlots = { 2: { T2_S: { oldId: 'o0', newId: 'n0' } } };
  [{ peoplePerShift: 2 }, { peoplePerShift: 2, useFlow: false }].forEach(mode => {
    const students = makeRoster(4, 4);
    const result = runMonthSchedule(students, 2026, 11, { ...mode, manualSlots });
    const slot = result.weeks[1].scheduleTable.T2_S;
    assert.ok(!slot.oldMember && !slot.newMember,
      `${JSON.stringify(mode)}: ô gán tay phải để trống cho giao diện ghi người vào`);
    const falseAlarms = result.warnings.filter(w => w.includes('T2_S'));
    assert.deepStrictEqual(falseAlarms, [],
      `${JSON.stringify(mode)}: không được cảnh báo thiếu người cho ô đã gán tay: `
      + JSON.stringify(falseAlarms));
    // Suất trực được giải phóng không được biến mất: 39 ô còn lại vẫn đủ 2 người.
    let seats = 0;
    result.weeks.forEach(week => Object.entries(week.scheduleTable).forEach(([id, s]) => {
      if (week.weekNumber === 2 && id === 'T2_S') return;
      seats += [s.oldMember, s.newMember].filter(Boolean).length;
    }));
    assert.strictEqual(seats, 78,
      `${JSON.stringify(mode)}: 39 ô còn lại phải vẫn đủ 2 người (${seats}/78)`);
  });
});

console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests/totalTests)*100)}%)`);
console.log('================================================================\n');

if (passedTests === totalTests) {
  process.exit(0);
} else {
  process.exit(1);
}

