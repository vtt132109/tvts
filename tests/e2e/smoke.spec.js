const { test, expect } = require('@playwright/test');
const fixtures = require('./fixtures');
// seed() và bộ chặn request ngoài miền đã tách sang ./seed.js để ui.spec.js
// dùng chung đúng một bản. Hành vi không đổi.
const { seed, blockExternalRequests } = require('./seed');

test.beforeEach(async ({ page }) => {
  await blockExternalRequests(page);
});

test('admin: cờ sessionStorage giả không mở được dashboard', async ({ page }) => {
  await seed(page, {
    local: fixtures.adminLocal,
    session: fixtures.adminSession,
    testFlag: false
  });
  await page.goto('/admin.html');
  await page.waitForTimeout(2400);
  await expect(page.locator('#admin-auth-screen')).toBeVisible();
  await expect(page.locator('#admin-dashboard-container')).toBeHidden();
  const token = await page.evaluate(() => sessionStorage.getItem('ts_admin_authenticated'));
  expect(token).toBeNull();
});

test('admin: duyệt yêu cầu MSSV mới thêm CTV và ẩn hàng chờ', async ({ page }) => {
  await seed(page, {
    local: fixtures.adminLocal,
    session: fixtures.adminSession,
    claim: fixtures.pendingClaim
  });
  await page.goto('/admin.html');
  await expect(page.locator('#admin-dashboard-container')).toBeVisible();
  await page.click('#btn-tab-students');
  await expect(page.locator('#student-registration-summary')).toContainText('6 / 6 CTV');
  await expect(page.locator('#pending-claim-box')).toContainText('Người Mới Chờ Duyệt');
  await page.click('#pending-claim-box button[data-claim-action="approve"]');
  await expect(page.locator('#pending-claim-box')).toBeHidden();
  await expect(page.locator('#student-registration-summary')).toContainText('7 / 7 CTV');
});

test('admin: đổi nhanh 1 người/ca lưu đúng cấu hình tháng', async ({ page }) => {
  await seed(page, {
    local: fixtures.adminLocal,
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  await expect(page.locator('#month-capacity-control')).toBeVisible();
  await page.click('#btn-month-capacity-1');
  await expect(page.locator('#btn-month-capacity-1')).toHaveClass(/active/);
  const config = await page.evaluate(() => JSON.parse(localStorage.getItem('ts_scheduler_shift_capacity_v1') || '{}'));
  expect(config['2026-10'] && config['2026-10'].peoplePerShift).toBe(1);
});

test('admin: xóa người khỏi ca và giữ trống sau reload', async ({ page }) => {
  await seed(page, {
    local: fixtures.adminLocal,
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  const before = await page.evaluate(() =>
    window.adminTestHelper.getState().monthSchedule.weeks[0].scheduleTable.T2_S.oldMember?.fullName
  );
  expect(before).toBeTruthy();

  await page.evaluate(() => window.adminOpenReassignModal('T2_S', 'old', 1));
  await page.evaluate(() => {
    document.getElementById('modal-candidate-select').value = '';
    document.getElementById('btn-save-modal').click();
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() =>
    window.adminTestHelper.getState().monthSchedule.weeks[0].scheduleTable.T2_S.oldMember
  )).toBeNull();

  await page.reload();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() =>
    window.adminTestHelper.getState().monthSchedule.weeks[0].scheduleTable.T2_S.oldMember
  )).toBeNull();
});

test('admin: nhập CSV tự lưu và giữ ca rảnh sau reload', async ({ page }) => {
  await seed(page, {
    local: fixtures.adminLocal,
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  // Mô phỏng khoá tháng ca rảnh còn cũ trước khi nhập file.
  await page.evaluate(() => {
    localStorage.setItem('ts_scheduler_availability_month_v1', '2026-09');
  });
  await page.click('#btn-tab-students');
  await page.click('#btn-open-import-modal');
  const csv = [
    'Họ và Tên,Mã Số Sinh Viên,Số Điện Thoại,Các Ca Rảnh (cách nhau bởi dấu phẩy)',
    'Nguyễn Văn An,2102001,0901000001,"T2_S, T3_S"'
  ].join('\n');
  await page.setInputFiles('#input-import-file', {
    name: 'import.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv)
  });
  await page.waitForTimeout(500);
  await page.click('#btn-confirm-import');
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForTimeout(700);
  const weekly = await page.evaluate(() => {
    const student = window.adminTestHelper.getState().students
      .find(s => s.studentId === '2102001');
    return student && student.monthlyAvailableShifts && student.monthlyAvailableShifts[1];
  });
  expect(weekly).toEqual(['T2_S', 'T3_S']);
});

test('admin: khoá tháng dạng JSON không xoá ca rảnh khi tải lại', async ({ page }) => {
  await seed(page, {
    local: {
      ...fixtures.adminLocal,
      ts_scheduler_availability_month_v1: '"2026-10"'
    },
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  await page.click('#btn-tab-students');
  await page.locator('#admin-student-table-body button', { hasText: 'Sửa' }).first().click();
  await expect(page.locator('#admin-cb-w1-T2_S')).toBeChecked();
  await expect(page.locator('#admin-cb-w2-T2_S')).toBeChecked();
  const key = await page.evaluate(() =>
    localStorage.getItem('ts_scheduler_availability_month_v1'));
  expect(key).toBe('2026-10');
});

test('admin: sửa ca rảnh theo tuần và giữ thay đổi sau reload', async ({ page }) => {
  await seed(page, {
    local: fixtures.adminLocal,
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  await page.click('#btn-tab-students');
  await page.locator('#admin-student-table-body button', { hasText: 'Sửa' }).first().click();
  await expect(page.locator('#weekly-availability-editor .admin-slot-cb')).toHaveCount(40);

  const layout = await page.evaluate(() => {
    const host = document.getElementById('weekly-availability-editor');
    const body = document.querySelector('#student-form-modal .modal-body');
    return {
      bodyOverflowX: body.scrollWidth - body.clientWidth,
      tablesClipped: [...host.children].some(card => {
        const table = card.querySelector('table');
        return table.getBoundingClientRect().right > card.getBoundingClientRect().right + 1;
      }),
      visibleDaysPerWeek: [...host.children].map(card =>
        [...card.querySelectorAll('thead th')].map(th => th.textContent.trim()).join(',')
      )
    };
  });
  expect(layout.bodyOverflowX).toBeLessThanOrEqual(1);
  expect(layout.tablesClipped).toBe(false);
  layout.visibleDaysPerWeek.forEach(headers => expect(headers).toBe('Ca,T2,T3,T4,T5,T6'));

  const week1 = page.locator('#admin-cb-w1-T2_S');
  const week2 = page.locator('#admin-cb-w2-T2_S');
  await expect(week1).toBeChecked();
  await expect(week2).toBeChecked();
  await week1.uncheck();
  await page.click('#btn-save-student-modal');
  await page.waitForTimeout(500);

  await page.reload();
  await page.waitForTimeout(700);
  await page.click('#btn-tab-students');
  await page.locator('#admin-student-table-body button', { hasText: 'Sửa' }).first().click();
  await expect(page.locator('#admin-cb-w1-T2_S')).not.toBeChecked();
  await expect(page.locator('#admin-cb-w2-T2_S')).toBeChecked();
});

test('student mobile: tải được trang, không tràn ngang', async ({ page }) => {
  await seed(page, {
    local: fixtures.studentLocal,
    session: {},
    testFlag: false
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/index.html');
  await expect(page.locator('h1')).toContainText('Văn Phòng Tư Vấn Tuyển Sinh');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  expect(overflow).toBe(false);
});

// CÔNG BỐ LỊCH <-> ĐĂNG KÝ CA RẢNH LOẠI TRỪ NHAU trên Cổng Sinh Viên.
// Hai bài dưới đây chốt cả hai chiều để không ai "mở lại" cái còn lại nữa.
const regConfigLocal = (publishSchedule) => ({
  ...fixtures.studentLocal,
  ts_scheduler_reg_config: JSON.stringify({
    mode: 'always_open',
    publishSchedule,
    startTime: '',
    endTime: '',
    closedNotice: ''
  })
});

test('student: lịch ĐÃ CÔNG BỐ -> khoá chọn ca, chỉ còn lịch trực + tra cứu + đổi ca', async ({ page }) => {
  await seed(page, { local: regConfigLocal(true), session: {}, testFlag: false });
  await page.goto('/index.html');

  await expect(page.locator('#student-reg-status-title')).toContainText('Đã Công Bố');
  await expect(page.locator('#student-reg-status-desc')).toContainText('Đổi ca');
  await expect(page.locator('#section-student-registration')).toBeHidden();
  await expect(page.locator('#section-student-timetable')).toBeVisible();
  await expect(page.locator('#student-lookup-row')).toBeVisible();
  await expect(page.locator('#student-schedule-pending-notice')).toBeHidden();
  await expect(page.locator('#section-student-swap-callout')).toBeVisible();

  // Nút gửi bị vô hiệu hoá VÀ tầng logic cũng chặn: gọi thẳng hàm xử lý cũng
  // không được ghi gì vào danh sách CTV.
  await expect(page.locator('#btn-submit-reg')).toBeDisabled();
  const before = await page.evaluate(() => localStorage.getItem('ts_scheduler_students'));
  await page.evaluate(() => document.getElementById('student-reg-form')
    ?.dispatchEvent(new Event('submit', { cancelable: true })));
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => localStorage.getItem('ts_scheduler_students'))).toBe(before);
});

// GĐ5: tra cứu MSSV = TÔ ĐỎ ca của mình ngay trên bảng (không còn thẻ CTV),
// và bốn nút Tuần 1..Tuần 4 thành ba bước Tuần trước / hiện tại / sau.
// Fixture dùng lịch tháng 10/2026 và máy KHÔNG có lịch lưu trữ tháng 09/2026,
// nên hai mốc biên đều kiểm được: ở tuần cuối thì "Tuần sau" tắt, ở Tuần 1
// thì "Tuần trước" tắt.
test('student: tra cứu MSSV tô đỏ ca của mình, giữ nguyên khi đổi tuần', async ({ page }) => {
  await seed(page, { local: regConfigLocal(true), session: {}, testFlag: false });
  await page.goto('/index.html');

  await expect(page.locator('#section-student-timetable')).toBeVisible();
  await expect(page.locator('#student-lookup-row')).toBeVisible();

  // Mở sẵn ở tuần chứa hôm nay. Hôm nay nằm sau tháng 10/2026 nên tuần bị KẸP
  // về tuần cuối: đó KHÔNG phải "tuần này", nên nhãn aria-live không được nói
  // "tuần này" và nút "Tuần hiện tại" không được bấm xuống (nếu không, trình
  // đọc màn hình nghe một ngày tháng sai). "Tuần sau" phải tắt kèm
  // aria-disabled (không chỉ đổi màu).
  await expect(page.locator('#btn-student-week-today')).not.toHaveClass(/active/);
  await expect(page.locator('#btn-student-week-today')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#student-week-label')).toContainText('Tuần 4');
  await expect(page.locator('#student-week-label')).not.toContainText('tuần này');
  await expect(page.locator('#student-week-label')).toContainText('hôm nay ngoài Tháng 10/2026');
  await expect(page.locator('#btn-student-week-next')).toBeDisabled();
  await expect(page.locator('#btn-student-week-next')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#btn-student-week-prev')).toBeEnabled();

  // Tra cứu một MSSV có ca trong fixture -> tô đỏ ít nhất một ô, kèm chữ.
  await page.fill('#input-lookup-mssv', fixtures.students[0].studentId);
  await page.click('#btn-lookup');

  await expect(page.locator('#lookup-result')).toBeVisible();
  await expect(page.locator('#lookup-result')).toContainText('Tháng 10/2026');
  await expect(page.locator('#btn-lookup-clear')).toBeVisible();
  const mine = page.locator('#student-timetable-grid .shift-duty-slot.sv-mine');
  expect(await mine.count()).toBeGreaterThan(0);
  await expect(mine.first()).toContainText('Ca của bạn');

  // Agenda theo ngày (bản đọc chính trên điện thoại) phải được tô đỏ y như
  // bảng rộng — đếm theo DOM nên không phụ thuộc bề rộng khung hình.
  expect(await page.locator('#student-agenda-mobile .sv-agenda-shift.sv-mine').count())
    .toBeGreaterThan(0);

  // Đổi tuần: phần tô đỏ phải được vẽ lại, không mất.
  await page.click('#btn-student-week-prev');
  await expect(page.locator('#student-week-label')).toContainText('Tuần 3');
  expect(await page.locator('#student-timetable-grid .shift-duty-slot.sv-mine').count())
    .toBeGreaterThan(0);

  // Lùi tới Tuần 1: máy không có lịch tháng trước nên "Tuần trước" phải tắt.
  await page.click('#btn-student-week-prev');
  await page.click('#btn-student-week-prev');
  await expect(page.locator('#student-week-label')).toContainText('Tuần 1');
  await expect(page.locator('#btn-student-week-prev')).toBeDisabled();
  await expect(page.locator('#btn-student-week-prev')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#btn-student-week-today')).not.toHaveClass(/active/);

  // "Tuần hiện tại" đưa về đúng tuần của hôm nay.
  await page.click('#btn-student-week-today');
  await expect(page.locator('#student-week-label')).toContainText('Tuần 4');

  // Dữ liệu đổi ở NỀN (Cloud kéo về / tab Admin ghi) không được đọc ô nhập:
  // xoá ô nhập mà không bấm Tra Cứu rồi bắn sự kiện -> phần tô đỏ phải giữ
  // nguyên theo MSSV đang tra, và tuyệt đối không bắn toast "Vui lòng nhập".
  await page.fill('#input-lookup-mssv', '');
  await page.evaluate(() => window.dispatchEvent(
    new CustomEvent('ts:data-changed', { detail: { keys: ['ts_scheduler_month_result'] } })));
  expect(await page.locator('#student-timetable-grid .shift-duty-slot.sv-mine').count())
    .toBeGreaterThan(0);
  await expect(page.locator('#lookup-result'))
    .toContainText(fixtures.students[0].studentId);
  await expect(page.locator('#toast-container')).not.toContainText('Vui lòng nhập MSSV');

  // Bản in: khối in cũ ẩn cả trang rồi chỉ mở lại thẻ CTV (đã bị gỡ), nên nếu
  // thiếu bản sửa thì Ctrl+P ra TỜ GIẤY TRẮNG. Bảng lịch, nhãn tuần, dòng kết
  // quả và dấu "Ca của bạn" đều phải nhìn thấy được ở chế độ in.
  await page.emulateMedia({ media: 'print' });
  const printVisibility = await page.evaluate(() => {
    const vis = (sel) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).visibility : 'MISSING';
    };
    return {
      grid: vis('#student-timetable-grid'),
      mine: vis('#student-timetable-grid .shift-duty-slot.sv-mine'),
      tag: vis('.sv-mine-tag'),
      weekLabel: vis('#student-week-label'),
      status: vis('#lookup-result')
    };
  });
  expect(printVisibility).toEqual({
    grid: 'visible',
    mine: 'visible',
    tag: 'visible',
    weekLabel: 'visible',
    status: 'visible'
  });
  await page.emulateMedia({ media: 'screen' });

  // Bỏ tô: không còn ô nào đỏ, dòng kết quả và nút Bỏ tô đều ẩn.
  await page.fill('#input-lookup-mssv', fixtures.students[0].studentId);
  await page.click('#btn-lookup');
  await page.click('#btn-lookup-clear');
  await expect(page.locator('#student-timetable-grid .shift-duty-slot.sv-mine')).toHaveCount(0);
  await expect(page.locator('#lookup-result')).toBeHidden();
  await expect(page.locator('#btn-lookup-clear')).toBeHidden();
  expect(await page.inputValue('#input-lookup-mssv')).toBe('');
});

// Máy chưa từng lưu lịch tháng trước: tab "Tháng trước" vẫn bấm được, nên
// stepper KHÔNG được khoá cả hai chiều ở đó (trước đây người xem mắc kẹt) và
// nhãn không được khoe "tuần đầu/cuối có lịch" cho một tháng trống trơn.
test('student: tab Tháng trước không có lịch lưu trữ vẫn bước về được tháng hiện tại', async ({ page }) => {
  await seed(page, { local: regConfigLocal(true), session: {}, testFlag: false });
  await page.goto('/index.html');

  await page.click('#btn-month-prev');
  await expect(page.locator('#student-week-label')).toContainText('chưa có lịch lưu trữ');
  await expect(page.locator('#student-week-label')).not.toContainText('tuần đầu có lịch');
  await expect(page.locator('#btn-student-week-prev')).toBeDisabled();
  await expect(page.locator('#btn-student-week-next')).toBeEnabled();

  await page.click('#btn-student-week-next');
  await expect(page.locator('#student-week-label')).toContainText('Tuần 1');
  await expect(page.locator('#btn-month-current')).toHaveClass(/active/);
  await expect(page.locator('#student-timetable-grid .grid-cell')).not.toHaveCount(0);
});

// Tra MSSV không có ca nào: không có gì để "bỏ tô" nên nút phải đổi nghĩa
// thành "Xoá tra cứu" — không mời người dùng bỏ một thứ không tồn tại.
test('student: tra MSSV không có ca -> nút đổi thành "Xoá tra cứu"', async ({ page }) => {
  await seed(page, { local: regConfigLocal(true), session: {}, testFlag: false });
  await page.goto('/index.html');

  await page.fill('#input-lookup-mssv', '9999999');
  await page.click('#btn-lookup');
  await expect(page.locator('#lookup-result')).toContainText('Không tìm thấy ca trực');
  await expect(page.locator('#student-timetable-grid .shift-duty-slot.sv-mine')).toHaveCount(0);
  await expect(page.locator('#btn-lookup-clear')).toContainText('Xoá tra cứu');

  await page.click('#btn-lookup-clear');
  await expect(page.locator('#lookup-result')).toBeHidden();
  await expect(page.locator('#btn-lookup-clear')).toBeHidden();
});

test('student: CHƯA công bố + cổng mở -> chọn được nhiều ca, lịch trực bị ẩn', async ({ page }) => {
  await seed(page, { local: regConfigLocal(false), session: {}, testFlag: false });
  await page.goto('/index.html');

  await expect(page.locator('#section-student-registration')).toBeVisible();
  await expect(page.locator('#section-student-timetable')).toBeHidden();
  await expect(page.locator('#student-lookup-row')).toBeHidden();
  await expect(page.locator('#student-schedule-pending-notice')).toBeVisible();
  await expect(page.locator('#section-student-swap-callout')).toBeVisible();
  await expect(page.locator('#btn-submit-reg')).toBeEnabled();

  // Fixture cho CTV 2102001 rảnh cả 10 ca × 4 tuần -> bộ đếm phải nói 40 ca.
  await page.fill('#input-studentid', fixtures.students[0].studentId);
  await expect(page.locator('#selected-shift-count')).toContainText('40 ca đã chọn');
  await expect(page.locator('#cb-T2_S')).toBeChecked();
  await expect(page.locator('#cb-T6_C')).toBeChecked();

  // Bỏ 2 ca rồi gửi: vẫn đăng ký được NHIỀU ca (8 ca ở tuần đang xem).
  // Ô input bị ẩn bằng CSS, phần bấm được là nhãn .slot-toggle bọc ngoài.
  await page.click('label.slot-toggle[for="cb-T2_S"]');
  await page.click('label.slot-toggle[for="cb-T3_C"]');
  await expect(page.locator('#cb-T2_S')).not.toBeChecked();
  await expect(page.locator('#selected-shift-count')).toContainText('38 ca đã chọn');
  await page.click('#btn-submit-reg');
  await expect(page.locator('#reg-success-alert')).toBeVisible();

  const saved = await page.evaluate((mssv) => {
    const list = JSON.parse(localStorage.getItem('ts_scheduler_students') || '[]');
    return list.find(s => s.studentId === mssv).monthlyAvailableShifts;
  }, fixtures.students[0].studentId);
  expect(saved[1].length).toBe(8);
  expect(saved[2].length).toBe(10);
});

test('admin: chọn chế độ xếp lịch, giữ số người/ca và lựa chọn sau reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await seed(page, { local: fixtures.adminLocal, session: fixtures.adminSession });
  await page.goto('/admin.html');
  const mode = page.getByLabel('Chế độ xếp lịch của tháng');
  const run = page.locator('#btn-admin-auto-schedule');
  const slots = () => page.evaluate(() => window.adminTestHelper.getState()
    .monthSchedule.weeks.flatMap(w => Object.values(w.scheduleTable)));

  await expect(mode).toHaveValue('balanced');
  await run.click();
  await expect(run).toBeEnabled();
  // Fixture toàn người Mới: chế độ cặp phải để trống vị trí Cũ.
  for (const slot of await slots()) {
    expect(slot.oldMember).toBeNull();
    expect(slot.newMember.role).toBe('new');
    expect(slot.status).toBe('partial');
  }

  for (const value of ['any-role', 'random']) {
    await mode.selectOption(value);
    await run.click();
    await expect(run).toBeEnabled();
    for (const slot of await slots()) {
      expect(slot.capacity).toBe(2);
      expect(slot.oldMember.role).toBe('new');
      expect(slot.newMember.role).toBe('new');
      expect(slot.status).toBe('full');
    }
  }
  await page.click('#btn-month-capacity-1');
  await expect(mode).toHaveValue('random');
  for (const slot of await slots()) {
    expect(slot.capacity).toBe(1);
    expect(slot.oldMember).toBeTruthy();
    expect(slot.newMember).toBeNull();
  }
  await page.reload();
  await expect(mode).toHaveValue('random');
  await expect(page.locator('#btn-month-capacity-1')).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await mode.scrollIntoViewIfNeeded();
  const bounds = await mode.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/scheduling-mode-mobile.png', fullPage: false });
  expect(errors).toEqual([]);
});

test('admin: 1 người/ca ưu tiên mỗi người Mới một ca trong tháng, còn lại người Cũ', async ({ page }) => {
  const students = fixtures.students.map((s, i) => ({ ...s, role: i < 2 ? 'new' : 'old' }));
  await seed(page, {
    local: { ...fixtures.adminLocal, ts_scheduler_students: JSON.stringify(students) },
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  await page.click('#btn-month-capacity-1');
  const mode = page.getByLabel('Chế độ xếp lịch của tháng');
  await expect(mode).toHaveValue('any-role');
  await mode.selectOption('new-first');
  await page.click('#btn-admin-auto-schedule');
  await expect(page.locator('#btn-admin-auto-schedule')).toBeEnabled();
  const roles = await page.evaluate(() => window.adminTestHelper.getState().monthSchedule.weeks
    .flatMap(w => Object.values(w.scheduleTable).map(s => s.oldMember?.role)));
  expect(roles.filter(role => role === 'new')).toHaveLength(2);
  expect(roles.filter(role => role === 'old')).toHaveLength(38);
  await page.reload();
  await expect(mode).toHaveValue('new-first');
  await mode.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/scheduling-mode-desktop.png', fullPage: false });
  await page.click('#btn-month-capacity-2');
  await expect(mode).toHaveValue('balanced');
  const paired = await page.evaluate(() => window.adminTestHelper.getState().monthSchedule.weeks
    .every(w => Object.values(w.scheduleTable).every(s => s.oldMember?.role === 'old' && s.newMember?.role === 'new')));
  expect(paired).toBe(true);
});

test('admin: lọc ca đăng ký đúng tháng, kết hợp tìm kiếm và bỏ lọc', async ({ page }) => {
  const students = fixtures.students.map(s => ({ ...s }));
  students[0].monthlyAvailableShifts = { 1: [], 2: [], 3: [], 4: [] };
  students[1].monthlyAvailableShifts = { 1: [], 2: [], 3: [], 4: ['T6_C'] };
  students[1].availableShifts = [];
  await seed(page, {
    local: { ...fixtures.adminLocal, ts_scheduler_students: JSON.stringify(students) },
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  await page.click('#btn-tab-students');
  const filters = page.getByRole('group', { name: 'Lọc theo đăng ký ca' });
  const registered = filters.getByRole('button', { name: 'Đã đăng ký ca' });
  const unregistered = filters.getByRole('button', { name: 'Chưa đăng ký ca' });
  const rows = page.locator('#admin-student-table-body tr').filter({ has: page.locator('.cb-student-row') });
  const search = page.locator('#input-search-student');
  await expect(registered).toContainText('(5)');
  await expect(unregistered).toContainText('(1)');
  await unregistered.click();
  await expect(unregistered).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(students[0].studentId);
  await search.fill('khongkhop');
  await expect(rows).toHaveCount(0);
  await expect(page.locator('#admin-student-table-body')).toContainText('Không tìm thấy CTV');
  await search.clear();
  await registered.click();
  await expect(rows).toHaveCount(5);
  await search.fill(students[1].studentId);
  await expect(rows).toHaveCount(1);
  await filters.getByRole('button', { name: 'Tất cả' }).click();
  await search.clear();
  await expect(rows).toHaveCount(6);
  await page.evaluate(() => {
    localStorage.setItem('ts_scheduler_availability_month_v1', '2026-09');
    window.adminTestHelper.renderStudentTable();
  });
  await expect(registered).toContainText('(0)');
  await registered.click();
  await expect(rows).toHaveCount(0);
  await unregistered.click();
  await expect(rows).toHaveCount(6);
  await page.setViewportSize({ width: 390, height: 844 });
  await filters.scrollIntoViewIfNeeded();
  const bounds = await filters.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/registration-filter-mobile.png' });
});

test('admin: mọi chế độ chỉ xếp đúng ca rảnh từng tuần khi Cloud trả null/thiếu tuần', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const students = fixtures.students.map((s, i) => ({
    ...s, role: i % 2 ? 'new' : 'old',
    availableShifts: ['T4_S', 'T4_C'],
    monthlyAvailableShifts: i === 0
      ? { 1: ['T4_C'], 2: ['T4_C'], 3: ['T4_C'], 4: ['T4_C'] }
      : [null, null, ['T4_S']]
  }));
  await seed(page, {
    local: { ...fixtures.adminLocal, ts_scheduler_students: JSON.stringify(students) },
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  const mode = page.getByLabel('Chế độ xếp lịch của tháng');
  for (const [capacity, modes] of [[2, ['balanced', 'any-role', 'random']], [1, ['any-role', 'new-first', 'random']]]) {
    await page.click(`#btn-month-capacity-${capacity}`);
    for (const value of modes) {
      await mode.selectOption(value);
      await page.click('#btn-admin-auto-schedule');
      await expect(page.locator('#btn-admin-auto-schedule')).toBeEnabled();
      const invalid = await page.evaluate(() => {
        const state = window.adminTestHelper.getState();
        return state.monthSchedule.weeks.flatMap((week, i) =>
          Object.entries(week.scheduleTable).flatMap(([shift, slot]) =>
            [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).filter(member => {
              const student = state.students.find(s => s.id === member.id);
              return !(student.monthlyAvailableShifts[i + 1] || []).includes(shift);
            }).map(member => ({ week: i + 1, shift, id: member.id }))));
      });
      expect(invalid, `Sai ca ở ${capacity} người/ca, chế độ ${value}`).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

test('admin: hồ sơ tháng cũ giữ danh sách đăng ký và số ca từng người sau chuyển tháng/reload', async ({ page }) => {
  const students = fixtures.students.map((s, i) => ({ ...s,
    monthlyAvailableShifts: { 1: i === 0 ? ['T4_C'] : [], 2: [], 3: [], 4: [] },
    availableShifts: i === 0 ? ['T4_C'] : []
  }));
  await seed(page, {
    local: { ...fixtures.adminLocal, ts_scheduler_students: JSON.stringify(students) },
    session: fixtures.adminSession
  });
  await page.goto('/admin.html');
  await page.evaluate(() => window.adminSwitchMonth(11, 2026, false));
  const archive = await page.evaluate(() => JSON.parse(localStorage.getItem('ts_scheduler_all_months_v1'))['2026-10']);
  expect(archive.monthSnapshot.students).toEqual(students);
  await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('ts_scheduler_students'));
    list.splice(1, 1);
    list[0].fullName = 'Đổi tên tháng mới';
    localStorage.setItem('ts_scheduler_students', JSON.stringify(list));
    window.adminTestHelper.loadData();
  });
  await page.reload();
  await page.evaluate(() => window.adminSwitchMonth(10, 2026, false));
  await page.click('#btn-month-snapshot');
  const dialog = page.locator('#modal-month-snapshot');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Đã đăng ký ca: 1');
  await expect(dialog).toContainText('Chưa đăng ký ca: 5');
  await expect(dialog.locator('tbody tr')).toHaveCount(6);
  for (const student of students) {
    const assigned = fixtures.schedule.weeks.reduce((sum, w) => sum + Object.values(w.scheduleTable)
      .filter(s => [s.oldMember, s.newMember, s.thirdMember].some(m => m?.id === student.id)).length, 0);
    const row = dialog.locator(`tr[data-student-id="${student.id}"]`);
    await expect(row).toContainText(student.fullName);
    await expect(row.locator('[data-assigned-count]')).toHaveText(String(assigned));
  }
  const current = await page.evaluate(() => JSON.parse(localStorage.getItem('ts_scheduler_students')));
  expect(current).toHaveLength(5);
  expect(current[0].fullName).toBe('Đổi tên tháng mới');
  await expect(page.locator('#admin-standby-box')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/month-snapshot-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  const bounds = await dialog.locator('.modal-content').boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/month-snapshot-mobile.png' });
});

test('admin: tag vai trò ở quản lý/thống kê CTV, kết quả ưu tiên báo đúng người Mới và giới hạn chỗ', async ({ page }) => {
  const students = Array.from({ length: 58 }, (_, i) => {
    const shifts = i < 14 || (i >= 28 && i < 56) ? fixtures.allShifts : [];
    return { id: `s_${i + 1}`, studentId: `29${String(i).padStart(6, '0')}`, fullName: `CTV ${i + 1}`,
      role: i < 28 ? 'old' : 'new', availableShifts: shifts,
      monthlyAvailableShifts: { 1: shifts, 2: shifts, 3: shifts, 4: shifts } };
  });
  await seed(page, { local: { ...fixtures.adminLocal,
    ts_scheduler_students: JSON.stringify(students),
    ts_scheduler_shift_capacity_v1: JSON.stringify({ '2026-10': { peoplePerShift: 1, schedulingMode: 'new-first' } })
  }, session: fixtures.adminSession });
  await page.goto('/admin.html');
  await page.click('#btn-admin-auto-schedule');
  await expect(page.locator('#btn-admin-auto-schedule')).toBeEnabled();
  const summary = page.locator('#schedule-coverage-summary');
  await expect(summary).toContainText('Mới: 28/28');
  await expect(summary).toContainText('40 chỗ trực cơ bản cho 42 người đăng ký');
  await expect(summary).toContainText('Đã xếp đủ người Mới có đăng ký');
  await summary.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/priority-coverage-summary.png' });
  await expect(page.locator('#admin-timetable-grid .student-role-badge')).toHaveCount(0);
  // Thống kê số ca là một BẢNG thật, không còn là danh sách thẻ (GĐ5).
  const statsTable = page.locator('#fairness-list-old table.fairness-stats-table');
  await expect(statsTable).toHaveCount(1);
  await expect(statsTable.locator('caption')).toContainText('Số ca rảnh đã đăng ký');
  await expect(statsTable.locator('tbody tr.stats-row')).toHaveCount(58);
  // 6 cột lõi + 4 cột tuần + cột chênh lệch.
  await expect(statsTable.locator('thead th')).toHaveCount(11);
  await expect(statsTable.locator('thead th[aria-sort]')).toHaveCount(6);
  await expect(statsTable.locator('tfoot tr')).toHaveCount(1);
  await expect(statsTable.locator('tfoot th[scope="row"]')).toContainText('58 CTV');
  // Hàng tổng phải trải đúng số cột như thead: ô nhãn trùm 3 cột rồi tới ô giữ
  // chỗ của cột "Nhóm", nên bản in (ẩn cột Nhóm) không làm lệch cả hàng tổng.
  const footSpan = await statsTable.evaluate((table) => Array
    .from(table.querySelectorAll('tfoot tr > *'))
    .reduce((sum, cell) => sum + (Number(cell.getAttribute('colspan')) || 1), 0));
  expect(footSpan).toBe(await statsTable.locator('thead th').count());
  // Tổng cột "Ca được xếp (tháng)" = tổng số ca của 58 CTV TRONG DANH SÁCH
  // (không phải tổng mọi chỗ trực của tháng: ai có trong lịch mà không có
  // trong danh sách thì không vào bảng). Ở kịch bản này hai con số trùng nhau
  // vì mọi người được xếp đều nằm trong danh sách và mỗi ca 1 người.
  const assignedTotal = await statsTable
    .locator('tfoot td[data-label="Tổng ca được xếp"]').innerText();
  expect(Number(assignedTotal)).toBe(40);
  // Ô số phải đọc ra đúng một con số: chip "Chưa được xếp" nằm ở ô Họ tên.
  const unassignedRow = statsTable.locator('tbody tr.stats-row--unassigned').first();
  if (await unassignedRow.count()) {
    const cellText = await unassignedRow.locator('td.stats-cell-assigned').innerText();
    expect(Number(cellText)).toBe(0);
    await expect(unassignedRow.locator('td.stats-col-name .stats-chip-unassigned')).toHaveCount(1);
  }
  await expect(page.locator('#fairness-list-old [data-student-role="old"]')).toHaveCount(28);
  await expect(page.locator('#fairness-list-old [data-student-role="new"]')).toHaveCount(30);
  await page.locator('#fairness-list-old .student-role-badge').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/fairness-role-tags-desktop.png' });

  // Vùng cuộn ngang phải tới được bằng bàn phím, và sắp xếp phải đổi thứ tự.
  const scrollRegion = page.locator('#fairness-list-old .stats-table-scroll');
  await expect(scrollRegion).toHaveAttribute('role', 'region');
  // tabindex phải ĐÚNG với thực tế: 0 khi bảng cuộn ngang được, -1 khi không —
  // một chặng Tab chẳng cuộn được gì mà vẫn vẽ viền quanh cả thẻ là lỗi a11y.
  const scrollState = await scrollRegion.evaluate((el) => ({
    scrollable: el.scrollWidth > el.clientWidth + 1,
    tabindex: el.getAttribute('tabindex'),
    label: el.getAttribute('aria-label')
  }));
  expect(scrollState.tabindex).toBe(scrollState.scrollable ? '0' : '-1');
  expect(scrollState.label.includes('cuộn ngang được')).toBe(scrollState.scrollable);
  // Rê chuột KHÔNG được xoá nền trạng thái của hàng "chưa được xếp". Quy tắc
  // .data-table tbody tr:hover > td có độ ưu tiên (0,2,3), cao hơn quy tắc tô
  // nền hàng (0,2,1), nên trước khi gộp nó nuốt sạch nền đỏ và hàng người dùng
  // đang trỏ vào trông y hệt hàng bình thường. Kiểm bằng kênh ĐỎ so với kênh
  // XANH LAM: nền hệ error luôn đỏ trội, nền xám của hover thì ba kênh bằng nhau.
  const unassignedHover = statsTable.locator('tbody tr.stats-row--unassigned').first();
  if (await unassignedHover.count()) {
    const readRed = () => unassignedHover.evaluate((row) => {
      const cs = getComputedStyle(row.children[1] || row.children[0]);
      const m = cs.backgroundColor.match(/[\d.]+/g).map(Number);
      // color-mix trả về dạng color(srgb r g b) với r,g,b trong [0,1]
      const scale = m[0] <= 1 && m[1] <= 1 && m[2] <= 1 ? 255 : 1;
      return { r: m[0] * scale, g: m[1] * scale, b: m[2] * scale };
    });
    await page.mouse.move(2, 2);
    const resting = await readRed();
    await unassignedHover.hover();
    const hovered = await readRed();
    // đỏ phải trội hơn lam rõ rệt ở CẢ hai trạng thái
    expect(resting.r - resting.b).toBeGreaterThan(20);
    expect(hovered.r - hovered.b).toBeGreaterThan(20);
    // và rê chuột vẫn phải đổi màu (có phản hồi), chỉ là đổi trong hệ đỏ
    expect(Math.round(hovered.r) !== Math.round(resting.r)
      || Math.round(hovered.g) !== Math.round(resting.g)).toBe(true);
  }
  // Dòng giải thích các cột phải nằm NGOÀI hộp cuộn (trong <caption> nó bị cắt
  // cụt từ 768px tới 1366px) và bảng phải trỏ tới nó.
  await expect(page.locator('#fairness-list-old > p.stats-table-note')).toHaveCount(1);
  await expect(statsTable).toHaveAttribute('aria-describedby', 'stats-table-note');
  const firstName = () => statsTable.locator('tbody tr.stats-row').first()
    .locator('.stats-name').innerText();
  const defaultFirst = await firstName();
  const sortAssigned = statsTable.locator('thead [data-stats-sort="assigned"]');
  await sortAssigned.click();
  await expect(statsTable.locator('thead th[aria-sort="ascending"]')).toHaveCount(1);
  const ascFirst = await firstName();
  await sortAssigned.click();
  await expect(statsTable.locator('thead th[aria-sort="descending"]')).toHaveCount(1);
  const descFirst = await firstName();
  expect(ascFirst).not.toBe(descFirst);
  // Sắp xếp phải SỐNG QUA lần vẽ lại sau khi xếp tự động.
  await page.click('#btn-admin-auto-schedule');
  await expect(page.locator('#btn-admin-auto-schedule')).toBeEnabled();
  await expect(statsTable.locator('thead th[aria-sort="descending"]')).toHaveCount(1);
  expect(defaultFirst).toBeTruthy();

  // --- BẢN IN ------------------------------------------------------------
  // 1. Nút "In Lịch (Cả Tháng)" in ra TỜ PHÁT CHO SINH VIÊN: bảng thống kê
  //    (họ tên + MSSV + số ca từng tuần của mọi CTV) KHÔNG được có mặt ở đó.
  await page.setViewportSize({ width: 1032, height: 900 });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.fairness-section')).toBeHidden();

  // 2. Nút "In Bảng Thống Kê" bật body.printing-stats: lúc đó bảng mới in ra,
  //    một mình, vừa khổ A4 ngang (297mm − 2×12mm ≈ 1032px) và hàng tổng nằm
  //    ĐÚNG dưới tiêu đề của nó (cột "Nhóm" bị ẩn ở cả thead, tbody và tfoot).
  await page.evaluate(() => document.body.classList.add('printing-stats'));
  await expect(page.locator('.fairness-section')).toBeVisible();
  await expect(page.locator('.timetable-card')).toBeHidden();
  const printGeometry = await statsTable.evaluate((table) => {
    const visible = (cell) => cell.getBoundingClientRect().width > 0;
    const left = (cell) => Math.round(cell.getBoundingClientRect().left);
    const head = Array.from(table.querySelectorAll('thead th')).filter(visible).map(left);
    const foot = Array.from(table.querySelectorAll('tfoot th, tfoot td')).filter(visible).map(left);
    return {
      right: Math.round(table.getBoundingClientRect().right),
      pageWidth: window.innerWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      head,
      foot,
      footOffHeader: foot.filter(x => !head.includes(x))
    };
  });
  expect(printGeometry.right).toBeLessThanOrEqual(printGeometry.pageWidth);
  expect(printGeometry.docScrollWidth).toBeLessThanOrEqual(printGeometry.pageWidth);
  expect(printGeometry.footOffHeader).toEqual([]);
  await page.evaluate(() => document.body.classList.remove('printing-stats'));
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 1280, height: 720 });

  // --- MÀN HẸP: nút sắp xếp phải THẤY ĐƯỢC, không chỉ nằm trong thứ tự Tab --
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileSortButtons = statsTable.locator('thead .stats-sort-btn');
  await expect(mobileSortButtons).toHaveCount(6);
  for (let i = 0; i < 6; i++) {
    await expect(mobileSortButtons.nth(i)).toBeVisible();
    const box = await mobileSortButtons.nth(i).boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const noSideScroll = await page.evaluate(() =>
    document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  expect(noSideScroll).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.click('#btn-tab-students');
  await expect(page.locator('#admin-student-table-body [data-student-role="old"]')).toHaveCount(28);
  await expect(page.locator('#admin-student-table-body [data-student-role="new"]')).toHaveCount(30);
  const studentTags = page.locator('#admin-student-table-body .student-role-badge');
  await studentTags.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/admin-role-tags-desktop.png' });
  await page.emulateMedia({ media: 'print' });
  await expect(studentTags.first()).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 390, height: 844 });
  await studentTags.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/admin-role-tags-mobile.png' });
});

test('admin: chưa xếp đủ Mới thì kết quả cảnh báo rõ người còn thiếu', async ({ page }) => {
  const students = fixtures.students.slice(0, 3).map(s => ({ ...s,
    availableShifts: ['T4_S'], monthlyAvailableShifts: { 1: ['T4_S'], 2: [], 3: [], 4: [] }
  }));
  await seed(page, { local: { ...fixtures.adminLocal,
    ts_scheduler_students: JSON.stringify(students),
    ts_scheduler_shift_capacity_v1: JSON.stringify({ '2026-10': { peoplePerShift: 1, schedulingMode: 'new-first' } })
  }, session: fixtures.adminSession });
  await page.goto('/admin.html');
  await page.click('#btn-admin-auto-schedule');
  await expect(page.locator('#btn-admin-auto-schedule')).toBeEnabled();
  await expect(page.locator('#schedule-coverage-summary')).toContainText('Mới: 1/3');
  await expect(page.locator('#schedule-coverage-summary')).toContainText('Chưa xếp đủ người Mới có đăng ký');
  await expect(page.locator('#toast-container')).toContainText('Chưa xếp đủ người Mới: 1/3');
});

test('admin: bộ phân tích CSV tách module nạp được trong trình duyệt và đọc đúng 6 CTV mẫu', async ({ page }) => {
  const csv = require('fs').readFileSync(
    require('path').join(__dirname, '..', 'fixtures', 'roster_sample.csv'), 'utf8');
  await seed(page, { local: fixtures.adminLocal, session: fixtures.adminSession });
  await page.goto('/admin.html');
  await page.waitForTimeout(1500);
  const result = await page.evaluate(text => ({
    hasModule: !!(window.CsvImport && typeof window.CsvImport.create === 'function'),
    report: (() => {
      const r = window.csvImportTestHelper.analyzeStudentsCsv(text);
      return { count: r.candidates.length, errors: r.errors.length };
    })()
  }), csv);
  expect(result.hasModule).toBe(true);
  expect(result.report).toEqual({ count: 6, errors: 0 });
});
