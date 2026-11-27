/**
 * E2E: BẢNG ĐIỀU HÀNH Ở MỘT THÁNG 5 TUẦN (12/2026) VÀ NGÀY NGHỈ LỄ 01/01.
 *
 * Fixture dùng chung (tests/e2e/fixtures.js) seed tháng 10/2026 — bốn tuần,
 * trước mốc chuyển kỳ — nên mọi spec cũ vẫn đo đúng bản 4 tuần. File này dựng
 * RIÊNG một tháng 5 tuần bằng chính MonthCalendarHelper để kiểm:
 *   1. Có đủ 5 nút tuần và tuần 5 mở đúng dữ liệu của nó.
 *   2. Lưới "Toàn Cảnh 1 Tháng" có 5 khối + 5 chip, tuần 5 ghi 01/01/2027.
 *   3. Ngày lễ 01/01: ô ca đóng, không có nút gán, bảng ca rảnh vô hiệu ô tick.
 *   4. Bảng Thống Kê Số Ca có 12 cột (6 lõi + 5 tuần + chênh lệch).
 *   5. Chuyển kỳ D4: tháng lưu theo lịch CŨ 4 tuần được dựng lại thành 5 tuần
 *      và ca gán tay đi theo NGÀY THẬT.
 * Không tràn ngang ở 390px và 1440px.
 *
 * Dữ liệu GIẢ hoàn toàn (tên và MSSV bịa).
 */

const { test, expect } = require('@playwright/test');
const path = require('path');
const { seed, blockExternalRequests } = require('./seed');
const fixtures = require('./fixtures');

const CAL = require(path.resolve(__dirname, '..', '..', 'js', 'month_calendar.js'));

const SHIFT_IDS = ['T2_S', 'T2_C', 'T3_S', 'T3_C', 'T4_S', 'T4_C', 'T5_S', 'T5_C', 'T6_S', 'T6_C'];
const PEOPLE = [
  { id: 'e2e_1', studentId: '9920001', fullName: 'CTV Gia Lap Mot', role: 'old' },
  { id: 'e2e_2', studentId: '9920002', fullName: 'CTV Gia Lap Hai', role: 'new' },
  { id: 'e2e_3', studentId: '9920003', fullName: 'CTV Gia Lap Ba', role: 'old' },
  { id: 'e2e_4', studentId: '9920004', fullName: 'CTV Gia Lap Bon', role: 'new' }
];

/** Lịch tháng GIẢ dựng từ lịch thật của helper (legacy = quy tắc 4 tuần cũ). */
function buildDecember(legacy) {
  const cal = legacy ? CAL.getLegacyMonthWeeks(12, 2026) : CAL.getMonthWeeks(12, 2026);
  const weeks = cal.map((w, idx) => {
    const closed = CAL.getHolidayShiftIds(w);
    const table = {};
    SHIFT_IDS.forEach((id, k) => {
      const isClosed = closed.indexOf(id) !== -1;
      table[id] = {
        shiftId: id,
        shiftInfo: { id, dayName: id.slice(0, 2), period: id.endsWith('S') ? 'Sáng' : 'Chiều', time: '07:30 - 11:30' },
        capacity: isClosed ? 0 : 2,
        oldMember: isClosed ? null : PEOPLE[(idx + k) % 4],
        newMember: isClosed ? null : PEOPLE[(idx + k + 1) % 4],
        thirdMember: null,
        status: isClosed ? 'closed' : 'full',
        manuallyEdited: false
      };
    });
    return {
      weekNumber: w.weekNumber, month: 12, year: 2026, calendarInfo: w, scheduleTable: table,
      summary: { fullShifts: 10 - closed.length, partialShifts: 0, emptyShifts: 0, closedShifts: closed.length }
    };
  });
  const students = PEOPLE.map((p) => {
    const monthly = {};
    cal.forEach((w) => { monthly[w.weekNumber] = SHIFT_IDS.slice(); });
    return Object.assign({}, p, { availableShifts: SHIFT_IDS.slice(), monthlyAvailableShifts: monthly, updatedAt: 1 });
  });
  return { schedule: { month: 12, year: 2026, totalWeeks: weeks.length, calendarWeeks: cal, weeks }, students };
}

function decemberLocal(legacy) {
  const { schedule, students } = buildDecember(legacy);
  return Object.assign({}, fixtures.adminLocal, {
    ts_scheduler_students: JSON.stringify(students),
    ts_scheduler_active_month_v1: JSON.stringify({ month: 12, year: 2026 }),
    ts_scheduler_availability_month_v1: '2026-12',
    ts_scheduler_shift_capacity_v1: JSON.stringify({ '2026-12': { peoplePerShift: 2 } }),
    ts_scheduler_month_result: JSON.stringify(schedule),
    ts_scheduler_two_week_result: JSON.stringify(schedule),
    ts_scheduler_all_months_v1: JSON.stringify({ '2026-12': schedule }),
    ts_scheduler_manual_slots: JSON.stringify({
      '2026-12': { '2': { T2_S: { oldId: 'e2e_1', newId: null, thirdId: null, at: 1 } } }
    })
  });
}

async function openDecember(page, { legacy = false } = {}) {
  await blockExternalRequests(page);
  await seed(page, { local: decemberLocal(legacy), session: fixtures.adminSession });
  await page.goto('/admin.html');
  await page.waitForTimeout(600);
}

async function noSideScroll(page, label) {
  const ok = await page.evaluate(() =>
    document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  expect(ok, `${label}: trang không được tràn ngang`).toBe(true);
}

for (const width of [390, 1440]) {
  test(`admin ${width}px: tháng 12/2026 có 5 tuần, tuần 5 mở đúng dữ liệu của nó`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await openDecember(page);

    const tabs = page.locator('#admin-week-selector .filter-btn');
    await expect(tabs).toHaveCount(5);
    for (let i = 0; i < 5; i++) await expect(tabs.nth(i)).toBeVisible();
    await expect(tabs.nth(0)).toContainText('30/11');
    await expect(tabs.nth(4)).toContainText('28/12');
    await expect(tabs.nth(4)).toContainText('01/01');

    await tabs.nth(4).click();
    await page.waitForTimeout(300);
    const grid = page.locator('#admin-timetable-grid');
    await expect(grid).toContainText('28/12');
    await expect(grid).toContainText('01/01');
    // Hai ca của 01/01 đóng hẳn: thẻ "Nghỉ lễ", không có nút gán nào.
    await expect(grid.locator('.duty-holiday-card')).toHaveCount(2);
    await expect(grid.locator('.shift-status-pill.is-holiday')).toHaveCount(2);

    await noSideScroll(page, `admin ${width}px tuần 5`);
  });

  test(`admin ${width}px: toàn cảnh 1 tháng vẽ đủ 5 tuần, tuần 5 ghi năm 2027`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await openDecember(page);

    await page.click('#btn-view-master-month');
    await page.waitForTimeout(600);
    const sections = page.locator('#admin-master-month-container .master-week-section');
    await expect(sections).toHaveCount(5);
    await expect(page.locator('#master-nav-chips .master-chip-btn')).toHaveCount(5);
    const week5 = page.locator('#master-week-section-5');
    await expect(week5).toContainText('01/01/2027');
    await expect(week5).toContainText('Nghỉ lễ');
    await expect(week5.locator('.duty-holiday-card')).toHaveCount(2);
    // Tuần 5 chỉ có 8 ca phải lấp, không phải 10.
    await expect(week5).toContainText('8 Ca Trực');

    for (let i = 0; i < 5; i++) {
      const box = await sections.nth(i).boundingBox();
      expect(box.width, `tuần ${i + 1} rộng ${Math.round(box.width)}px > ${width}px`)
        .toBeLessThanOrEqual(width + 1);
    }
    await noSideScroll(page, `admin ${width}px toàn cảnh 5 tuần`);
  });
}

test('admin: tháng 5 tuần cho bảng Thống Kê Số Ca 12 cột và bảng ca rảnh 5 thẻ', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDecember(page);

  const statsTable = page.locator('#fairness-list-old table.fairness-stats-table');
  await expect(statsTable.locator('thead th')).toHaveCount(12);
  await expect(statsTable.locator('thead')).toContainText('Tuần 5');
  const footSpan = await statsTable.evaluate((table) => Array
    .from(table.querySelectorAll('tfoot tr > *'))
    .reduce((sum, cell) => sum + (Number(cell.getAttribute('colspan')) || 1), 0));
  expect(footSpan).toBe(12);

  await page.click('#btn-tab-students');
  await page.locator('#admin-student-table-body button', { hasText: 'Sửa' }).first().click();
  await expect(page.locator('#weekly-availability-editor .week-slot-card')).toHaveCount(5);
  await expect(page.locator('#weekly-availability-editor .admin-slot-cb')).toHaveCount(50);
  await expect(page.locator('#admin-cb-w5-T2_S')).toHaveCount(1);
  // Ngày lễ: hai ô tick của T6 tuần 5 bị vô hiệu.
  await expect(page.locator('#admin-cb-w5-T6_S')).toBeDisabled();
  await expect(page.locator('#admin-cb-w5-T6_C')).toBeDisabled();
  await expect(page.locator('#admin-cb-w4-T6_S')).toBeEnabled();
});

test('admin 390px: năm thẻ tuần trong hồ sơ CTV không làm modal cuộn ngang', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDecember(page);
  await page.click('#btn-tab-students');
  await page.locator('#admin-student-table-body button', { hasText: 'Sửa' }).first().click();
  await expect(page.locator('#weekly-availability-editor .week-slot-card')).toHaveCount(5);

  const layout = await page.evaluate(() => {
    const host = document.getElementById('weekly-availability-editor');
    const body = document.querySelector('#student-form-modal .modal-body');
    return {
      bodyOverflowX: body.scrollWidth - body.clientWidth,
      clipped: [...host.children].some((card) => {
        const table = card.querySelector('table');
        return table.getBoundingClientRect().right > card.getBoundingClientRect().right + 1;
      }),
      headers: [...host.children].map((card) =>
        [...card.querySelectorAll('thead th')].map((th) => th.textContent.trim()).join(','))
    };
  });
  expect(layout.bodyOverflowX).toBeLessThanOrEqual(1);
  expect(layout.clipped).toBe(false);
  layout.headers.forEach((h) => expect(h).toBe('Ca,T2,T3,T4,T5,T6'));
});

test('admin: tháng 12/2026 lưu theo lịch 4 tuần cũ được chuyển kỳ khi mở trang', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDecember(page, { legacy: true });

  // Nút tuần: phải thành 5.
  await expect(page.locator('#admin-week-selector .filter-btn')).toHaveCount(5);
  await expect(page.locator('#btn-admin-week-5')).toBeVisible();
  await expect(page.locator('#btn-admin-week-1')).toContainText('30/11');

  const stored = await page.evaluate(() => {
    const sched = JSON.parse(localStorage.getItem('ts_scheduler_month_result') || 'null');
    const manual = JSON.parse(localStorage.getItem('ts_scheduler_manual_slots') || '{}');
    return {
      weeks: sched && sched.weeks.length,
      firstStart: sched && sched.calendarWeeks && sched.calendarWeeks[0].startFullDate,
      lastEnd: sched && sched.calendarWeeks && sched.calendarWeeks[4].endFullDate,
      manualWeeks: Object.keys(manual['2026-12'] || {})
    };
  });
  expect(stored.weeks).toBe(5);
  expect(stored.firstStart).toBe('2026-11-30');
  expect(stored.lastEnd).toBe('2027-01-01');
  // Ca gán tay của "tuần 2 lịch cũ" (14/12) rơi vào TUẦN 3 của lịch mới.
  expect(stored.manualWeeks).toContain('3');
  expect(stored.manualWeeks).not.toContain('2');

  // Một thông báo duy nhất, nói rõ chuyện gì đã xảy ra.
  await expect(page.locator('body')).toContainText('đã chuyển sang 5 tuần');

  // Mở lại trang: không chuyển kỳ lần nữa, không thông báo lần nữa.
  await page.reload();
  await page.waitForTimeout(800);
  const again = await page.evaluate(() => {
    const sched = JSON.parse(localStorage.getItem('ts_scheduler_month_result') || 'null');
    return { weeks: sched && sched.weeks.length, body: document.body.textContent };
  });
  expect(again.weeks).toBe(5);
  expect(again.body.includes('đã chuyển sang 5 tuần')).toBe(false);
});
