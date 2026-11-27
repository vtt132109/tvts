/**
 * ============================================================================
 * E2E — CỔNG SINH VIÊN Ở MỘT THÁNG 5 TUẦN (12/2026) VÀ NGÀY NGHỈ LỄ 01/01
 * ============================================================================
 * Bộ e2e sẵn có seed tháng 10/2026 (4 tuần). File này seed RIÊNG tháng 12/2026
 * để kiểm ba điều chỉ xuất hiện ở tháng 5 tuần, trong trình duyệt thật:
 *
 *  1. Thanh tab tuần hiện đủ 6 thẻ (Tuần 1…5 + Cả Tháng) mà KHÔNG cuộn ngang
 *     ở bề rộng 390px — bộ chọn tuần này sinh ra để chữa đúng lỗi bị cắt âm
 *     thầm, nên một thẻ thứ 6 làm nó tràn là tái phát lỗi cũ.
 *  2. Tuần 1 bắt đầu 30/11, tuần 5 kết thúc 01/01 và ca Thứ Sáu 01/01 bị khoá
 *     kèm chữ "Nghỉ lễ"; tick ở tuần 5 được ghi nhận thật.
 *  3. Tháng 11/2026 (4 tuần) KHÔNG đổi: 5 thẻ, không có thẻ Tuần 5, bộ đếm
 *     không mọc thêm cột T5.
 *
 * Dữ liệu seed là họ tên/MSSV GIẢ, dựng từ chính MonthCalendarHelper nên không
 * viết cứng ngày tháng nào.
 * ============================================================================
 */

const { test, expect } = require('@playwright/test');
const path = require('path');
const { seed, blockExternalRequests } = require('./seed');

const MonthCalendarHelper = require(path.resolve(__dirname, '../../js/month_calendar.js'));

const FAKE_ROSTER = [
  { id: 'e2e-fake-1', studentId: '90000001', fullName: 'Nguyen Test Mot' },
  { id: 'e2e-fake-2', studentId: '90000002', fullName: 'Tran Test Hai' }
];

/** Lịch tháng giả dựng đúng theo lịch 4|5 tuần của MonthCalendarHelper. */
function makeSchedule(month, year) {
  const weeks = MonthCalendarHelper.getMonthWeeks(month, year);
  return {
    month,
    year,
    totalWeeks: weeks.length,
    timestamp: Date.now(),
    calendarWeeks: weeks,
    weeks: weeks.map(w => {
      const table = {};
      ['T2', 'T3', 'T4', 'T5', 'T6'].forEach(day => {
        ['S', 'C'].forEach(period => {
          if (w.days[day].holiday) return; // ca nghỉ lễ KHÔNG có trong lịch
          const id = `${day}_${period}`;
          table[id] = {
            shiftId: id,
            capacity: 2,
            status: 'full',
            members: FAKE_ROSTER,
            shiftInfo: {
              id,
              dayKey: day,
              dayName: w.days[day].dayName,
              period: period === 'S' ? 'Sáng' : 'Chiều',
              time: period === 'S' ? '07:30 - 11:30' : '13:00 - 16:30'
            }
          };
        });
      });
      return { weekNumber: w.weekNumber, month, year, calendarInfo: w, scheduleTable: table };
    })
  };
}

function localFor(month, year, { published }) {
  return {
    ts_scheduler_students: JSON.stringify(FAKE_ROSTER),
    ts_scheduler_active_month_v1: JSON.stringify({ month, year }),
    ts_scheduler_month_result: JSON.stringify(makeSchedule(month, year)),
    ts_scheduler_reg_config: JSON.stringify({ isOpen: true, publishSchedule: published }),
    ts_scheduler_cloud_config: JSON.stringify({
      enabled: false, provider: 'firebase', databaseUrl: 'https://disabled.invalid',
      apiKey: '', autoSync: false, role: 'student'
    })
  };
}

async function openPortal(page, local) {
  await blockExternalRequests(page);
  await seed(page, { local });
  await page.goto('/index.html');
  await page.waitForLoadState('domcontentloaded');
}

test('sinh viên 390px: tháng 12/2026 hiện đủ 5 tab tuần, không cuộn ngang', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPortal(page, localFor(12, 2026, { published: false }));

  const strip = page.locator('#reg-week-tabs');
  await expect(strip).toHaveAttribute('data-week-count', '5');
  await expect(strip.locator('.month-week-tab:not([hidden])')).toHaveCount(6);
  await expect(page.locator('#reg-tab-week-5')).toBeVisible();

  // Tràn ngang ÂM THẦM là lỗi: thanh tab không được rộng hơn khung của nó.
  const fits = await strip.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
  expect(fits).toBe(true);
  const pageFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
  );
  expect(pageFits).toBe(true);

  await expect(page.locator('#reg-tab-week-1 .tab-week-dates')).toHaveText('30/11 - 04/12');
  await expect(page.locator('#reg-tab-week-5 .tab-week-dates')).toHaveText('28/12 - 01/01');
  await expect(page.locator('#reg-tab-all .tab-week-dates')).toHaveText('Toàn bộ 5 tuần');
});

test('sinh viên: tuần 5 chọn được ca, ngày nghỉ lễ 01/01 bị khoá', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPortal(page, localFor(12, 2026, { published: false }));

  await page.fill('#input-studentid', '90000001');
  await page.click('#reg-tab-week-5');

  await expect(page.locator('#current-week-label')).toContainText('Tuần 5');
  await expect(page.locator('#current-week-label')).toContainText('28/12/2026 - 01/01/2027');
  await expect(page.locator('#date-badge-T6')).toHaveText('01/01');

  // Thứ Sáu 01/01 = Tết Dương lịch -> hai ca ĐÓNG, nói bằng CHỮ.
  await expect(page.locator('#cb-T6_S')).toBeDisabled();
  await expect(page.locator('#cb-T6_C')).toBeDisabled();
  await expect(page.locator('#slot-text-T6_S')).toHaveText('Nghỉ lễ');
  await expect(page.locator('#cb-T2_S')).toBeEnabled();

  // Tick ở tuần 5 phải ĐƯỢC LƯU (trước đây ô tick mà không lưu gì).
  await page.click('label[for="cb-T2_S"]');
  await expect(page.locator('#badge-week-count-5')).toHaveText('1 ca');
  await expect(page.locator('#selected-shift-count .counter-breakdown')).toContainText('T5: 1');

  // Sang tuần khác rồi quay lại: lựa chọn còn nguyên.
  await page.click('#reg-tab-week-1');
  await expect(page.locator('#cb-T2_S')).not.toBeChecked();
  await page.click('#reg-tab-week-5');
  await expect(page.locator('#cb-T2_S')).toBeChecked();
});

test('sinh viên: lịch trực đã công bố xem được tuần 5 với ngày và ca đúng', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPortal(page, localFor(12, 2026, { published: true }));

  // Bước tới tuần cuối của tháng đang áp dụng.
  await page.evaluate(() => {
    for (let i = 0; i < 8; i++) window.studentTestHelper.stepTimetableWeek(1);
  });

  const view = await page.evaluate(() => window.studentTestHelper.getTimetableView());
  expect(view.week).toBe(5);
  await expect(page.locator('#student-week-label')).toContainText('Tuần 5');
  await expect(page.locator('#student-week-label')).toContainText('28/12');
  await expect(page.locator('#student-week-label')).toContainText('01/01/2027');
  await expect(page.locator('#student-timetable-grid')).toContainText('Nghỉ lễ');
});

test('sinh viên: tháng 11/2026 (4 tuần) không đổi một chi tiết nào', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPortal(page, localFor(11, 2026, { published: false }));

  const strip = page.locator('#reg-week-tabs');
  await expect(strip).toHaveAttribute('data-week-count', '4');
  await expect(strip.locator('.month-week-tab:not([hidden])')).toHaveCount(5);
  await expect(page.locator('#reg-tab-week-5')).toBeHidden();
  await expect(page.locator('#reg-tab-week-1 .tab-week-dates')).toHaveText('02/11 - 06/11');
  await expect(page.locator('#reg-tab-week-4 .tab-week-dates')).toHaveText('23/11 - 27/11');
  await expect(page.locator('#reg-tab-all .tab-week-dates')).toHaveText('Toàn bộ 4 tuần');

  const breakdown = await page.locator('#selected-shift-count .counter-breakdown').textContent();
  expect(breakdown).toContain('T4: 0');
  expect(breakdown).not.toContain('T5:');

  const fits = await strip.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
  expect(fits).toBe(true);
});

test('sinh viên: bản công bố 12/2026 theo lịch CŨ bị coi là chưa công bố', async ({ page }) => {
  const legacyWeeks = MonthCalendarHelper.getLegacyMonthWeeks(12, 2026);
  const stale = {
    month: 12, year: 2026, totalWeeks: 4, timestamp: Date.now(),
    calendarWeeks: legacyWeeks,
    weeks: legacyWeeks.map(w => ({
      weekNumber: w.weekNumber, month: 12, year: 2026, calendarInfo: w,
      scheduleTable: {
        T2_S: {
          shiftId: 'T2_S', capacity: 2, status: 'full', members: FAKE_ROSTER,
          shiftInfo: { id: 'T2_S', dayKey: 'T2', dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' }
        }
      }
    }))
  };
  const local = localFor(12, 2026, { published: true });
  local.ts_scheduler_month_result = JSON.stringify(stale);

  await page.setViewportSize({ width: 1440, height: 900 });
  await openPortal(page, local);

  // Thà hiện "đang tổng hợp lịch" còn hơn in sai ngày cho cả tháng.
  await expect(page.locator('#student-timetable-grid')).toContainText('Đang Tổng Hợp Lịch');
  await expect(page.locator('#student-timetable-grid')).not.toContainText('Nguyen Test Mot');
});

test('sinh viên: bản tháng bị chốt chặn + bảng 1 tuần cũ còn trên máy -> vẫn chưa công bố', async ({ page }) => {
  // Bảng 1 tuần kiểu cũ luôn còn trên máy sinh viên (Cloud công bố
  // scheduleResult). Trước đây bản tháng bị D4 loại thì cổng rơi về nó và
  // in bảng của kỳ trước dưới nhãn 12/2026 kèm "đã công bố".
  const local = localFor(12, 2026, { published: true });
  local.ts_scheduler_month_result = JSON.stringify(makeSchedule(11, 2026));
  local.ts_scheduler_schedule_result = JSON.stringify({
    timestamp: Date.now(),
    scheduleTable: makeSchedule(11, 2026).weeks[0].scheduleTable
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await openPortal(page, local);

  await expect(page.locator('#student-timetable-grid')).toContainText('Đang Tổng Hợp Lịch');
  await expect(page.locator('#student-timetable-grid')).not.toContainText('Nguyen Test Mot');
  await expect(page.locator('#schedule-status-banner')).toContainText('Đang chờ xếp lịch');
});

test('sinh viên: nút bước tuần bị tắt trông khác nút bấm được', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPortal(page, localFor(12, 2026, { published: true }));
  await page.evaluate(() => {
    for (let i = 0; i < 8; i++) window.studentTestHelper.stepTimetableWeek(-1);
  });

  const prev = page.locator('#btn-student-week-prev');
  const next = page.locator('#btn-student-week-next');
  await expect(prev).toBeDisabled();
  await expect(next).toBeEnabled();
  // Đưa chuột ra chỗ khác để không đo nhầm trạng thái :hover.
  await page.mouse.move(0, 0);
  const look = (loc) => loc.evaluate(el => {
    const cs = getComputedStyle(el);
    return `${cs.color}|${cs.opacity}|${cs.backgroundColor}`;
  });
  expect(await look(prev)).not.toBe(await look(next));
});

for (const width of [600, 620, 635]) {
  test(`sinh viên ${width}px: tháng 5 tuần không cuộn ngang thanh tab`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openPortal(page, localFor(12, 2026, { published: false }));
    const strip = page.locator('#reg-week-tabs');
    await expect(strip).toHaveAttribute('data-week-count', '5');
    const fits = await strip.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
    expect(fits).toBe(true);
  });
}
