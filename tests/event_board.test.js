/**
 * ============================================================================
 * AUTOMATED TEST SUITE: #24 — SƠ ĐỒ GHẾ & BẢNG SỰ KIỆN (js/event_board.js)
 * ============================================================================
 * Module này là nơi duy nhất quyết định "còn chỗ hay không" ở phía giao diện,
 * nên nó được kiểm riêng, không cần DOM:
 *
 *  1. buildSeatPlan: một nhóm 'a' khi không chia hạn mức; hai nhóm mờ 'p'/'q'
 *     khi có chia. Khoá ghế luôn khớp mẫu .validate của Rules.
 *  2. resizeSeatPlan: tăng thì thêm khoá; giảm thì CHỈ bỏ ghế trống có số lớn
 *     nhất, và từ chối khi không đủ ghế trống (ghế đã có người vẫn hợp lệ trên
 *     Cloud nên bỏ bừa sẽ lệch sức chứa thật).
 *  3. statusOf: đủ 5 trạng thái, đúng thứ tự ưu tiên, và biên now === deadline.
 *  4. seatAttemptOrder: chỉ ghế trống, có xáo trộn (rng giả để kiểm định).
 *  5. buildRegisterPatch / buildCancelPatch: ĐÚNG ba khoá, có .sv timestamp.
 *  6. H24: module không chứa chữ nào nói về phân loại cộng tác viên.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC_PATH = path.resolve(ROOT, 'js/event_board.js');
const source = fs.readFileSync(SRC_PATH, 'utf8');

// Nạp module trong môi trường giả lập `window` (module là IIFE gắn vào window).
const sandbox = { window: {} };
sandbox.window.window = sandbox.window;
new Function('window', source)(sandbox.window);
const EventBoard = sandbox.window.EventBoard;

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

function group(title) {
  console.log(`\n--- ${title} ---`);
}

console.log('\n╔════════════════════════════════════════════════════════════════╗');
console.log('║  SUITE #24: SƠ ĐỒ GHẾ & BẢNG SỰ KIỆN (EVENT BOARD)             ║');
console.log('╚════════════════════════════════════════════════════════════════╝');

// ============================================================================
group('NHÓM 1: SƠ ĐỒ GHẾ (buildSeatPlan)');
// ============================================================================

runTest('1.1: Module xuất đủ API dùng chung', () => {
  assert.ok(EventBoard, 'js/event_board.js phải gắn window.EventBoard');
  ['buildSeatPlan', 'resizeSeatPlan', 'statusOf', 'countTaken', 'countFree',
    'seatAttemptOrder', 'buildRegisterPatch', 'buildCancelPatch', 'formatDeadlineVi',
    'listBoardEvents', 'canCancel', 'mySeat'].forEach(name => {
    assert.strictEqual(typeof EventBoard[name], 'function', `Thiếu hàm ${name}`);
  });
});

runTest('1.2: Không chia hạn mức, sức chứa 10 → a0..a9', () => {
  const seats = EventBoard.buildSeatPlan({ mode: 'any', capacity: 10 });
  const keys = Object.keys(seats).sort();
  assert.strictEqual(keys.length, 10);
  for (let i = 0; i < 10; i++) {
    assert.strictEqual(seats['a' + i], true, `thiếu ghế a${i}`);
  }
  assert.ok(!seats.p0 && !seats.q0, 'chế độ chung không được sinh ghế p/q');
});

runTest('1.3: Chia hạn mức 3 + 5 → p0..p2 và q0..q4', () => {
  const seats = EventBoard.buildSeatPlan({
    mode: 'split', capacity: 8, groupSizes: { p: 3, q: 5 }
  });
  assert.strictEqual(EventBoard.seatCount(seats), 8);
  ['p0', 'p1', 'p2', 'q0', 'q1', 'q2', 'q3', 'q4'].forEach(k => {
    assert.strictEqual(seats[k], true, `thiếu ghế ${k}`);
  });
  assert.ok(!seats.p3, 'p chỉ có 3 ghế');
  assert.ok(!seats.a0, 'chế độ chia hạn mức không có ghế chung');
});

runTest('1.4: Đảo hai mã nhóm thì sơ đồ đảo theo (ánh xạ do cán bộ quyết)', () => {
  const planA = EventBoard.buildSeatPlan({ mode: 'split', groupSizes: { p: 3, q: 5 } });
  const planB = EventBoard.buildSeatPlan({ mode: 'split', groupSizes: { p: 5, q: 3 } });
  assert.strictEqual(EventBoard.seatKeys(planA).filter(k => k[0] === 'p').length, 3);
  assert.strictEqual(EventBoard.seatKeys(planB).filter(k => k[0] === 'p').length, 5);
  assert.strictEqual(EventBoard.seatKeys(planB).filter(k => k[0] === 'q').length, 3);
});

runTest('1.5: Mọi khoá ghế khớp mẫu .validate của Rules /^[apq][0-9]{1,3}$/', () => {
  const seats = Object.assign(
    EventBoard.buildSeatPlan({ mode: 'any', capacity: 25 }),
    EventBoard.buildSeatPlan({ mode: 'split', groupSizes: { p: 12, q: 7 } })
  );
  Object.keys(seats).forEach(key => {
    assert.ok(/^[apq][0-9]{1,3}$/.test(key), `khoá ghế không hợp lệ: ${key}`);
    assert.ok(EventBoard.isSeatKey(key), `isSeatKey từ chối ${key}`);
  });
  assert.ok(!EventBoard.isSeatKey('z1'), 'không được nhận nhóm lạ');
  assert.ok(!EventBoard.isSeatKey('a1000'), 'không được nhận số 4 chữ số');
});

runTest('1.6: Giá trị sai (âm, chữ, thiếu) đều về 0 ghế, không ném lỗi', () => {
  assert.strictEqual(EventBoard.seatCount(EventBoard.buildSeatPlan(null)), 0);
  assert.strictEqual(EventBoard.seatCount(EventBoard.buildSeatPlan({ mode: 'any', capacity: -5 })), 0);
  assert.strictEqual(EventBoard.seatCount(EventBoard.buildSeatPlan({ mode: 'any', capacity: 'nhiều' })), 0);
  assert.strictEqual(
    EventBoard.seatCount(EventBoard.buildSeatPlan({ mode: 'split', groupSizes: { p: 'x', q: null } })), 0);
});

// ============================================================================
group('NHÓM 2: ĐỔI SỨC CHỨA (resizeSeatPlan)');
// ============================================================================

runTest('2.1: Tăng sức chứa chỉ thêm khoá mới, giữ nguyên khoá cũ', () => {
  const before = EventBoard.buildSeatPlan({ mode: 'any', capacity: 3 });
  const out = EventBoard.resizeSeatPlan(before, { mode: 'any', capacity: 5 }, { a0: 'uid-1' });
  assert.strictEqual(out.error, '');
  assert.deepStrictEqual(out.added.sort(), ['a3', 'a4']);
  assert.deepStrictEqual(out.removed, []);
  assert.strictEqual(EventBoard.seatCount(out.seats), 5);
});

runTest('2.2: Giảm sức chứa chỉ bỏ ghế TRỐNG có số lớn nhất', () => {
  const before = EventBoard.buildSeatPlan({ mode: 'any', capacity: 6 });
  const out = EventBoard.resizeSeatPlan(before, { mode: 'any', capacity: 4 },
    { a0: 'uid-1', a1: 'uid-2' });
  assert.strictEqual(out.error, '');
  assert.deepStrictEqual(out.removed.sort(), ['a4', 'a5']);
  assert.strictEqual(out.seats.a3, true);
  assert.ok(!out.seats.a4, 'a4 phải bị bỏ');
});

runTest('2.3: Không đủ ghế trống để giảm ⇒ báo lỗi, ghế đã có người vẫn còn', () => {
  const before = EventBoard.buildSeatPlan({ mode: 'any', capacity: 5 });
  const out = EventBoard.resizeSeatPlan(before, { mode: 'any', capacity: 2 },
    { a0: 'uid-1', a3: 'uid-2' });
  assert.ok(out.error, 'phải trả về lỗi khi ghế cần bỏ đang có người');
  assert.ok(/gỡ người/i.test(out.error), 'thông điệp phải nói cách xử lý');
  assert.deepStrictEqual(out.blocked, ['a3']);
  assert.strictEqual(out.seats.a3, true, 'ghế đã có người không được biến mất khỏi sơ đồ');
});

runTest('2.4: Giảm riêng một nhóm trong chế độ chia hạn mức', () => {
  const before = EventBoard.buildSeatPlan({ mode: 'split', groupSizes: { p: 4, q: 4 } });
  const out = EventBoard.resizeSeatPlan(before,
    { mode: 'split', groupSizes: { p: 2, q: 4 } }, { p0: 'uid-1', q0: 'uid-2' });
  assert.strictEqual(out.error, '');
  assert.deepStrictEqual(out.removed.sort(), ['p2', 'p3']);
  assert.strictEqual(EventBoard.seatCount(out.seats), 6);
});

runTest('2.5: Ô ghế rỗng ("" / null) được coi là còn trống', () => {
  const before = EventBoard.buildSeatPlan({ mode: 'any', capacity: 3 });
  const out = EventBoard.resizeSeatPlan(before, { mode: 'any', capacity: 1 },
    { a1: '', a2: null });
  assert.strictEqual(out.error, '');
  assert.deepStrictEqual(out.removed.sort(), ['a1', 'a2']);
});

// ============================================================================
group('NHÓM 3: ĐẾM CHỖ & TRẠNG THÁI (countTaken / countFree / statusOf)');
// ============================================================================

const openBoard = (extra) => Object.assign({
  title: 'Ngày hội tư vấn Gia Định',
  date: '2026-12-05',
  open: true,
  deadline: Date.UTC(2026, 11, 5, 0, 30),
  seats: EventBoard.buildSeatPlan({ mode: 'any', capacity: 3 })
}, extra || {});

runTest('3.1: countTaken / countFree đếm theo sơ đồ, bỏ qua khoá lạ', () => {
  const seats = EventBoard.buildSeatPlan({ mode: 'any', capacity: 3 });
  const seatMap = { a0: 'uid-1', a9: 'uid-ngoai-so-do', zz: 'rac' };
  assert.strictEqual(EventBoard.countTaken(seats, seatMap), 1);
  assert.strictEqual(EventBoard.countFree(seats, seatMap), 2);
});

runTest('3.2: Chia hạn mức: còn chỗ tính riêng theo mã nhóm của người xem', () => {
  const seats = EventBoard.buildSeatPlan({ mode: 'split', groupSizes: { p: 2, q: 3 } });
  const seatMap = { p0: 'uid-1', p1: 'uid-2' };
  assert.strictEqual(EventBoard.countFree(seats, seatMap), 3, 'tổng còn 3 chỗ');
  assert.strictEqual(EventBoard.countFree(seats, seatMap, 'p'), 0, 'nhóm p đã hết');
  assert.strictEqual(EventBoard.countFree(seats, seatMap, 'q'), 3, 'nhóm q còn 3');
  assert.strictEqual(EventBoard.countSeatsInGroup(seats, 'p'), 2);
  assert.strictEqual(EventBoard.countSeatsInGroup(seats, 'q'), 3);
});

runTest('3.3: statusOf = open khi còn chỗ, chưa hết hạn, đang mở', () => {
  const board = openBoard();
  assert.strictEqual(EventBoard.statusOf(board, {}, board.deadline - 1000, 'uid-x', null), 'open');
});

runTest('3.4: statusOf = full khi hết ghế trống', () => {
  const board = openBoard();
  const seatMap = { a0: 'u1', a1: 'u2', a2: 'u3' };
  assert.strictEqual(
    EventBoard.statusOf(board, seatMap, board.deadline - 1000, 'uid-x', null), 'full');
});

runTest('3.5: statusOf = closed khi cán bộ tắt "Mở đăng ký" (ưu tiên hơn hết hạn/đủ)', () => {
  const board = openBoard({ open: false });
  assert.strictEqual(EventBoard.statusOf(board, {}, board.deadline - 1000, 'uid-x', null), 'closed');
  assert.strictEqual(EventBoard.statusOf(board, {}, board.deadline + 1000, 'uid-x', null), 'closed');
});

runTest('3.6: statusOf = expired khi now >= deadline (biên bằng nhau là HẾT hạn)', () => {
  const board = openBoard();
  assert.strictEqual(EventBoard.statusOf(board, {}, board.deadline, 'uid-x', null), 'expired');
  assert.strictEqual(EventBoard.statusOf(board, {}, board.deadline - 1, 'uid-x', null), 'open');
});

runTest('3.7: statusOf = registered có ưu tiên cao nhất (kể cả đã đủ / hết hạn / đã đóng)', () => {
  const board = openBoard({ open: false });
  const seatMap = { a0: 'uid-toi', a1: 'u2', a2: 'u3' };
  assert.strictEqual(
    EventBoard.statusOf(board, seatMap, board.deadline + 9999, 'uid-toi', null), 'registered');
  // Đổi máy ⇒ uid mới, nhưng bản ghi đăng ký đọc được theo mssv_owner.
  assert.strictEqual(
    EventBoard.statusOf(board, seatMap, board.deadline + 9999, 'uid-khac', { seat: 'a0' }),
    'registered');
});

runTest('3.8: canCancel đúng theo quyết định của chủ dự án (đủ người KHÔNG chặn huỷ)', () => {
  const full = openBoard();
  // Đủ người nhưng vẫn trong hạn và đang mở ⇒ vẫn huỷ được.
  assert.strictEqual(EventBoard.canCancel(full, full.deadline - 1), true);
  assert.strictEqual(EventBoard.canCancel(full, full.deadline), false, 'hết hạn thì không huỷ');
  assert.strictEqual(EventBoard.canCancel(openBoard({ open: false }), 0), false,
    'cán bộ tắt đăng ký thì không huỷ');
});

runTest('3.9: mySeat tìm được ghế theo uid và theo bản ghi đăng ký', () => {
  assert.strictEqual(EventBoard.mySeat({ a0: 'u1', a1: 'u2' }, 'u2', null), 'a1');
  assert.strictEqual(EventBoard.mySeat({ a0: 'u1' }, 'u9', null), '');
  assert.strictEqual(EventBoard.mySeat({}, '', { seat: 'q3' }), 'q3');
  assert.strictEqual(EventBoard.mySeat({}, '', { seat: 'khong-hop-le' }), '');
});

// ============================================================================
group('NHÓM 4: THỨ TỰ THỬ GHẾ (seatAttemptOrder)');
// ============================================================================

runTest('4.1: Chỉ trả về ghế TRỐNG, không bao giờ trả ghế đã có người', () => {
  const seats = EventBoard.buildSeatPlan({ mode: 'any', capacity: 5 });
  const seatMap = { a0: 'u1', a2: 'u2' };
  const order = EventBoard.seatAttemptOrder(seats, seatMap, () => 0.5);
  assert.deepStrictEqual(order.slice().sort(), ['a1', 'a3', 'a4']);
});

runTest('4.2: Có xáo trộn: rng khác nhau cho thứ tự khác nhau', () => {
  const seats = EventBoard.buildSeatPlan({ mode: 'any', capacity: 6 });
  const orderA = EventBoard.seatAttemptOrder(seats, {}, () => 0);
  const orderB = EventBoard.seatAttemptOrder(seats, {}, () => 0.999);
  assert.notDeepStrictEqual(orderA, orderB, 'thứ tự phải phụ thuộc rng');
  assert.deepStrictEqual(orderA.slice().sort(), orderB.slice().sort(),
    'xáo trộn không được làm mất hay nhân đôi ghế');
});

runTest('4.3: Giới hạn số lần thử (không quét 200 ghế trong một lượt)', () => {
  const seats = EventBoard.buildSeatPlan({ mode: 'any', capacity: 60 });
  const order = EventBoard.seatAttemptOrder(seats, {}, () => 0.3);
  assert.strictEqual(order.length, EventBoard.MAX_SEAT_ATTEMPTS);
  assert.ok(EventBoard.MAX_SEAT_ATTEMPTS <= 12, 'trần thử ghế phải nhỏ');
});

runTest('4.4: Biết mã nhóm thì chỉ thử ghế nhóm mình (+ ghế chung)', () => {
  const seats = EventBoard.buildSeatPlan({ mode: 'split', groupSizes: { p: 2, q: 2 } });
  const order = EventBoard.seatAttemptOrder(seats, {}, () => 0.5, 'q');
  assert.deepStrictEqual(order.slice().sort(), ['q0', 'q1']);
});

// ============================================================================
group('NHÓM 5: PATCH ĐĂNG KÝ / HUỶ (ba khoá đi cùng nhau)');
// ============================================================================

runTest('5.1: buildRegisterPatch đúng ba khoá và có .sv timestamp', () => {
  const patch = EventBoard.buildRegisterPatch('evt_1', 'p3', '2299001', 'uid-abc', 'Nguyễn Văn A');
  assert.deepStrictEqual(Object.keys(patch).sort(), [
    'event_regs/evt_1/2299001',
    'event_seat_mssv/evt_1/p3',
    'event_seats/evt_1/p3'
  ]);
  assert.strictEqual(patch['event_seats/evt_1/p3'], 'uid-abc');
  assert.strictEqual(patch['event_seat_mssv/evt_1/p3'], '2299001');
  const reg = patch['event_regs/evt_1/2299001'];
  assert.strictEqual(reg.seat, 'p3');
  assert.strictEqual(reg.uid, 'uid-abc');
  assert.deepStrictEqual(reg.at, { '.sv': 'timestamp' });
  assert.strictEqual(reg.fullName, 'Nguyễn Văn A');
});

runTest('5.2: Không có họ tên thì KHÔNG gửi khoá fullName (Rules cho phép thiếu)', () => {
  const patch = EventBoard.buildRegisterPatch('evt_1', 'a0', '2299002', 'uid-1', '   ');
  const reg = patch['event_regs/evt_1/2299002'];
  assert.ok(!Object.prototype.hasOwnProperty.call(reg, 'fullName'));
});

runTest('5.3: Họ tên dài bị cắt còn 200 ký tự (khớp .validate)', () => {
  const patch = EventBoard.buildRegisterPatch('e', 'a0', '2299003', 'u', 'A'.repeat(500));
  assert.strictEqual(patch['event_regs/e/2299003'].fullName.length, 200);
});

runTest('5.4: buildCancelPatch đặt null cho ĐÚNG ba khoá đó', () => {
  const patch = EventBoard.buildCancelPatch('evt_1', 'p3', '2299001');
  assert.deepStrictEqual(Object.keys(patch).sort(), [
    'event_regs/evt_1/2299001',
    'event_seat_mssv/evt_1/p3',
    'event_seats/evt_1/p3'
  ]);
  Object.keys(patch).forEach(key => {
    assert.strictEqual(patch[key], null, `${key} phải là null`);
  });
});

// ============================================================================
group('NHÓM 6: HIỂN THỊ (formatDeadlineVi / listBoardEvents)');
// ============================================================================

runTest('6.1: formatDeadlineVi viết rõ giờ, thứ, ngày', () => {
  const stamp = new Date(2026, 11, 5, 17, 0, 0).getTime();
  const text = EventBoard.formatDeadlineVi(stamp);
  assert.ok(/^17:00 thứ Bảy 05\/12\/2026$/.test(text), `không đúng dạng: ${text}`);
  assert.strictEqual(EventBoard.formatDeadlineVi(0), '');
  assert.strictEqual(EventBoard.formatDeadlineVi('hôm nào đó'), '');
});

runTest('6.2: formatTimeRangeVi ghép buổi với giờ tự nhập', () => {
  assert.strictEqual(
    EventBoard.formatTimeRangeVi({ timeOfDay: 'morning', startTime: '07:30', endTime: '11:30' }),
    'Sáng (07:30 - 11:30)');
  assert.strictEqual(EventBoard.formatTimeRangeVi({ timeOfDay: 'afternoon' }), 'Chiều');
  assert.strictEqual(EventBoard.formatTimeRangeVi(null), 'Sáng');
});

runTest('6.3: listBoardEvents xếp theo ngày và ẩn sự kiện đã qua hơn 1 ngày', () => {
  const now = new Date(2026, 11, 10, 9, 0, 0).getTime();
  const list = EventBoard.listBoardEvents({
    e_cu: { title: 'Đã qua lâu', date: '2026-12-01' },
    e_hom_qua: { title: 'Hôm qua', date: '2026-12-09' },
    e_sau: { title: 'Sắp tới', date: '2026-12-20' },
    e_truoc: { title: 'Gần hơn', date: '2026-12-12' },
    rac: null
  }, now);
  assert.deepStrictEqual(list.map(e => e.id), ['e_hom_qua', 'e_truoc', 'e_sau']);
  assert.strictEqual(list[0].title, 'Hôm qua');
});

// ============================================================================
group('NHÓM 7: H24 — MODULE KHÔNG BIẾT PHÂN LOẠI CỘNG TÁC VIÊN');
// ============================================================================

runTest('7.1: js/event_board.js không chứa chuỗi nào nói về phân loại', () => {
  const banned = ['poolOf', 'eventPools', 'oldSeats', 'newSeats', 'oldMember', 'newMember',
    'assignedStudentIds', 'role-old', 'role-new', 'badge-old', 'badge-new',
    'Người Cũ', 'Người Mới', 'nhóm Cũ', 'nhóm Mới', 'Chính Thức'];
  const hits = banned.filter(needle => source.includes(needle));
  assert.strictEqual(hits.length, 0, `module làm lộ phân loại qua: ${hits.join(', ')}`);
  assert.ok(!/tập sự/i.test(source), 'module không được chứa chữ "tập sự"');
});

runTest('7.2: Module không đọc DOM, localStorage hay mạng', () => {
  // Quét phần MÃ (đã bỏ chú thích): một dòng chú thích nhắc tới localStorage
  // không phải là một lệnh đọc localStorage.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  ['document.', 'localStorage', 'fetch(', 'XMLHttpRequest'].forEach(needle => {
    assert.ok(!code.includes(needle), `module thuần không được dùng ${needle}`);
  });
});

// ============================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests / (totalTests || 1)) * 100)}%)`);
console.log('================================================================\n');

if (passedTests !== totalTests) process.exit(1);
