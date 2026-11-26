/**
 * ============================================================================
 * E2E GIAO DIỆN — LƯỚI AN TOÀN CHO ĐỢT THIẾT KẾ LẠI (bước 0.3)
 * ============================================================================
 * Ba lỗ hổng mà bộ test cũ không bịt:
 *  (a) BẢN IN: chỉ có một phép đếm .student-role-badge. Không ai kiểm thanh
 *      điều hướng / nút / toast có bị ẩn khi in, cũng không kiểm lịch có hiện.
 *  (b) TRÀN NGANG ở 390px: smoke.spec chỉ kiểm trang sinh viên.
 *  (c) VAI TRÒ LỌT SANG SINH VIÊN (H24): chưa có test nào mở trang sinh viên
 *      với lịch ĐÃ CÔNG BỐ rồi soi DOM.
 *
 * Dữ liệu: toàn bộ là fixture giả trong tests/e2e/fixtures.js.
 */

const { test, expect } = require('@playwright/test');
const fixtures = require('./fixtures');
const { seed, blockExternalRequests } = require('./seed');

test.beforeEach(async ({ page }) => {
  await blockExternalRequests(page);
});

/**
 * Lịch ĐÃ CÔNG BỐ cho trang sinh viên, có cả người role 'old' lẫn 'new'.
 * `publishSchedule: true` là cờ duy nhất mở #section-student-timetable khi cổng
 * đăng ký còn mở (js/student.js:945).
 */
function publishedStudentLocal() {
  const mixed = fixtures.students.map((s, i) => ({ ...s, role: i % 2 ? 'new' : 'old' }));
  const roleById = new Map(mixed.map(s => [s.id, s.role]));
  const schedule = JSON.parse(JSON.stringify(fixtures.schedule));
  schedule.weeks.forEach(week => {
    Object.values(week.scheduleTable).forEach(slot => {
      ['oldMember', 'newMember', 'thirdMember'].forEach(key => {
        if (slot[key]) slot[key].role = roleById.get(slot[key].id) || slot[key].role;
      });
    });
  });
  return {
    ...fixtures.studentLocal,
    ts_scheduler_students: JSON.stringify(mixed),
    ts_scheduler_month_result: JSON.stringify(schedule),
    ts_scheduler_reg_config: JSON.stringify({
      mode: 'always_open',
      startTime: '',
      endTime: '',
      closedNotice: '',
      publishSchedule: true
    })
  };
}

// ---------------------------------------------------------------------------
// (a) BẢN IN TRANG QUẢN TRỊ
// ---------------------------------------------------------------------------
test('in lịch admin: ẩn thanh điều hướng/nút/toast, hiện lưới, ẩn nhãn vai trò', async ({ page }) => {
  await seed(page, { local: fixtures.adminLocal, session: fixtures.adminSession });
  await page.goto('/admin.html');
  await expect(page.locator('#admin-dashboard-container')).toBeVisible();
  await expect(page.locator('#admin-timetable-grid')).toBeVisible();

  await page.emulateMedia({ media: 'print' });

  // Thanh điều hướng, mọi nút và toast không được in ra giấy.
  for (const selector of ['.app-header', '.nav-tabs', '.toast-container']) {
    const hidden = await page.evaluate(sel => [...document.querySelectorAll(sel)]
      .every(el => getComputedStyle(el).display === 'none'), selector);
    expect(hidden, `${selector} phải bị ẩn khi in`).toBe(true);
  }
  const anyVisibleButton = await page.evaluate(() => [...document.querySelectorAll('.btn')]
    .filter(el => getComputedStyle(el).display !== 'none').length);
  expect(anyVisibleButton, '.btn phải bị ẩn hết khi in').toBe(0);

  // Lịch phải còn: bản in trắng từng là bug thật (style.css:5964).
  await expect(page.locator('#admin-timetable-grid')).toBeVisible();
  const gridBox = await page.locator('#admin-timetable-grid').boundingBox();
  expect(gridBox.height).toBeGreaterThan(0);

  // Nhãn CHỮ vai trò vẫn phải ẩn (quy tắc đầu tiên của style.css).
  const roleBadgesVisible = await page.evaluate(() =>
    [...document.querySelectorAll('.student-role-badge')]
      .filter(el => getComputedStyle(el).display !== 'none').length);
  expect(roleBadgesVisible, '.student-role-badge phải bị ẩn khi in').toBe(0);

  await page.emulateMedia({ media: 'screen' });
});

// ---------------------------------------------------------------------------
// (b) KHÔNG TRÀN NGANG Ở 390px — CẢ HAI TRANG
// ---------------------------------------------------------------------------
test('390px: cả trang sinh viên và trang quản trị không cuộn ngang', async ({ browser }) => {
  // Mỗi trang một context riêng: cờ tvts_e2e_seeded chỉ cho seed MỘT lần mỗi
  // tab, nên không thể dùng chung một tab cho hai bộ fixture khác nhau.
  const cases = [
    { file: '/index.html', local: fixtures.studentLocal, session: {}, testFlag: false, ready: 'h1' },
    {
      file: '/admin.html',
      local: fixtures.adminLocal,
      session: fixtures.adminSession,
      testFlag: true,
      ready: '#admin-dashboard-container'
    }
  ];

  for (const item of cases) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
      await blockExternalRequests(page);
      await seed(page, { local: item.local, session: item.session, testFlag: item.testFlag });
      await page.goto(item.file);
      await expect(page.locator(item.ready)).toBeVisible();
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));
      expect(metrics.scrollWidth,
        `${item.file} tràn ngang ở 390px: scrollWidth ${metrics.scrollWidth} > innerWidth ${metrics.innerWidth}`)
        .toBeLessThanOrEqual(metrics.innerWidth + 1);
    } finally {
      await context.close();
    }
  }
});

// ---------------------------------------------------------------------------
// (d) BƯỚC 1.1 — LƯỚI PHÂN CÔNG CỦA ADMIN PHẢI ĐỌC ĐƯỢC TRÊN ĐIỆN THOẠI/TABLET
// ---------------------------------------------------------------------------
/** Mở trang quản trị với fixture giả ở một bề rộng cho trước. */
async function openAdmin(browser, width, height = 900) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  await blockExternalRequests(page);
  await seed(page, { local: fixtures.adminLocal, session: fixtures.adminSession });
  await page.goto('/admin.html');
  await expect(page.locator('#admin-dashboard-container')).toBeVisible();
  await page.waitForTimeout(600);
  return { context, page };
}

async function noHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  expect(metrics.scrollWidth,
    `${label}: tràn ngang ${metrics.scrollWidth} > ${metrics.innerWidth}`)
    .toBeLessThanOrEqual(metrics.innerWidth + 1);
}

/**
 * Bề rộng tối thiểu của một thẻ ca. Ở 390px trở lên, thẻ phải ≥ 300px. Ở 320px
 * thì không thể: lề trang và padding của .card chiếm cố định khoảng 82px, nên
 * mức đạt là 238px (≈74% bề ngang) — vẫn đọc trọn tên và MSSV bằng một ngón tay.
 */
const MIN_SLOT_WIDTH = { 320: 230, 390: 300, 820: 300, 1023: 300 };

for (const width of [320, 390, 820, 1023]) {
  test(`admin ${width}px: đọc được cả 10 ca ở chế độ từng tuần, gán người được`, async ({ browser }) => {
    const { context, page } = await openAdmin(browser, width, width <= 390 ? 844 : 900);
    try {
      const grid = page.locator('#admin-timetable-grid');
      await expect(grid).toBeVisible();
      const gridBox = await grid.boundingBox();
      expect(gridBox && gridBox.height, `#admin-timetable-grid phải có chiều cao > 0`).toBeGreaterThan(0);

      const slots = page.locator('#admin-timetable-grid .shift-duty-slot');
      await expect(slots).toHaveCount(10);
      const minWidth = MIN_SLOT_WIDTH[width];
      for (let i = 0; i < 10; i++) {
        const slot = slots.nth(i);
        await expect(slot).toBeVisible();
        const box = await slot.boundingBox();
        expect(box.width, `Thẻ ca ${i + 1} chỉ rộng ${Math.round(box.width)}px ở ${width}px`)
          .toBeGreaterThanOrEqual(minWidth);
      }

      await noHorizontalOverflow(page, `admin ${width}px từng tuần`);

      // Gán người: nút 🔄 của thẻ thành viên đầu tiên phải mở được hộp thoại.
      await page.locator('#admin-timetable-grid .duty-change-btn').first().click();
      await expect(page.locator('#reassign-modal')).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test(`admin ${width}px: toàn cảnh tháng hiện đủ 4 tuần, không tràn ngang`, async ({ browser }) => {
    const { context, page } = await openAdmin(browser, width, width <= 390 ? 844 : 900);
    try {
      // PHẢI đổi chế độ xem trước: #admin-master-month-wrapper mặc định có
      // display:none inline (admin.html:840), nên một test không bấm nút này
      // sẽ xanh cả khi trang đang vỡ.
      await page.click('#btn-view-master-month');
      await expect(page.locator('#admin-master-month-wrapper')).toBeVisible();
      await page.waitForTimeout(500);

      for (const layout of ['horizontal', 'vertical']) {
        const btn = page.locator(`#btn-layout-${layout}`);
        if (await btn.isVisible().catch(() => false)) {
          await btn.click();
        } else {
          // Nút chọn kiểu cuộn bị ẩn trong dải này (luôn xếp dọc), nhưng vẫn
          // phải phủ cả hai class vì chúng có thể còn sót từ phiên trước.
          await page.evaluate(mode => {
            const el = document.getElementById('admin-master-month-container');
            el.classList.remove('layout-horizontal', 'layout-vertical');
            el.classList.add(`layout-${mode}`);
          }, layout);
        }
        await page.waitForTimeout(500);

        const sections = page.locator('#admin-master-month-container .master-week-section');
        await expect(sections).toHaveCount(4);
        for (let i = 0; i < 4; i++) {
          await expect(sections.nth(i)).toBeVisible();
          const box = await sections.nth(i).boundingBox();
          expect(box.width, `${layout}: tuần ${i + 1} rộng ${Math.round(box.width)}px > viewport ${width}px`)
            .toBeLessThanOrEqual(width + 1);
        }
        await noHorizontalOverflow(page, `admin ${width}px toàn cảnh ${layout}`);
      }
    } finally {
      await context.close();
    }
  });
}

test('admin 1024px: khối ≤1023.98px không chạm tới desktop, lưới vẫn 6 cột', async ({ browser }) => {
  const { context, page } = await openAdmin(browser, 1024);
  try {
    const columns = await page.evaluate(() =>
      getComputedStyle(document.getElementById('admin-timetable-grid'))
        .gridTemplateColumns.trim().split(/\s+/).length);
    expect(columns, 'Ở 1024px lưới phải còn 6 cột như desktop').toBe(6);
    const headers = page.locator('#admin-timetable-grid .grid-header');
    await expect(headers).toHaveCount(6);
    await expect(headers.first()).toBeVisible();
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// (e) BƯỚC 1.2 — BẢN IN KHÔNG ĐƯỢC MÃ HOÁ VAI TRÒ BẰNG MÀU
// ---------------------------------------------------------------------------
/**
 * Ở chế độ ca 2 người, `oldMember` LUÔN là người Chính Thức và `newMember` là
 * Tập Sự (js/scheduler.js:834-835), còn template gắn `role-old`/`role-new` cho
 * đúng hai vị trí đó (js/admin.js:4686,4691). Vì vậy mọi khác biệt về màu nền,
 * màu viền hay màu chữ giữa hai thẻ đều là một KÊNH LỘ VAI TRÒ trên tờ lịch
 * phát cho sinh viên — kể cả khi người in đã tắt "Đồ hoạ nền", vì màu chữ và
 * màu viền vẫn in ra. Phép đếm `.student-role-badge` (smoke.spec:452) chỉ bắt
 * được nhãn CHỮ, không bắt được kênh MÀU.
 */
function readRoleCardStyles(page, scope) {
  return page.evaluate(sel => {
    const read = (card) => {
      if (!card) return null;
      const cs = getComputedStyle(card);
      const sub = (childSel) => {
        const el = card.querySelector(childSel);
        if (!el) return null;
        const s = getComputedStyle(el);
        // Nền của nhãn vị trí cũng là một kênh màu: bản vá chế độ tối tô
        // #3730a3 cho Người trực 1 và #064e3b cho Người trực 2.
        return `${s.color} on ${s.backgroundColor} / ${s.borderTopColor}`;
      };
      return {
        backgroundColor: cs.backgroundColor,
        borderTopColor: cs.borderTopColor,
        borderLeftColor: cs.borderLeftColor,
        borderRightColor: cs.borderRightColor,
        borderBottomColor: cs.borderBottomColor,
        color: cs.color,
        roleTag: sub('.member-role-tag'),
        name: sub('.member-name'),
        mssv: sub('.member-mssv')
      };
    };
    return {
      old: read(document.querySelector(sel + ' .duty-member-card.role-old')),
      neu: read(document.querySelector(sel + ' .duty-member-card.role-new'))
    };
  }, scope);
}

/** Độ sáng tương đối WCAG của một chuỗi rgb()/rgba(). */
function relativeLuminance(rgbString) {
  const parts = /rgba?\(([^)]+)\)/.exec(rgbString)[1].split(',').map(s => parseFloat(s.trim()));
  const chan = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(parts[0]) + 0.7152 * chan(parts[1]) + 0.0722 * chan(parts[2]);
}

function expectSameRoleColors(styles, where) {
  expect(styles.old, `${where}: không tìm thấy thẻ .role-old`).not.toBeNull();
  expect(styles.neu, `${where}: không tìm thấy thẻ .role-new`).not.toBeNull();
  for (const key of ['backgroundColor', 'borderTopColor', 'borderLeftColor',
    'borderRightColor', 'borderBottomColor', 'roleTag', 'name', 'mssv']) {
    expect(styles.old[key],
      `${where}: ${key} của Người trực 1 (${styles.old[key]}) khác Người trực 2 (${styles.neu[key]}) — bản in lộ vai trò`)
      .toBe(styles.neu[key]);
  }
}

test('in lịch admin: thẻ Người trực 1 và 2 giống hệt nhau về màu (sáng và tối)', async ({ browser }) => {
  // Lưới fixture đã có sẵn cả oldMember lẫn newMember ở mọi ca capacity 2, nên
  // không cần bấm "Tự động phân bổ" (fixture toàn người Mới nên chế độ cặp sẽ
  // để trống vị trí Cũ — xem smoke.spec:224).
  const { context, page } = await openAdmin(browser, 1440);
  try {
    await expect(page.locator('#admin-timetable-grid .duty-member-card.role-old').first()).toBeVisible();
    await expect(page.locator('#admin-timetable-grid .duty-member-card.role-new').first()).toBeVisible();

    await page.emulateMedia({ media: 'print' });

    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => {
        if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
        else document.documentElement.removeAttribute('data-theme');
      }, theme);
      await page.waitForTimeout(200);

      const single = await readRoleCardStyles(page, '#admin-timetable-grid');
      expectSameRoleColors(single, `từng tuần · ${theme}`);
      // Nhãn "Người trực 1/2" lộ vai trò theo vị trí: không được in ra.
      const visibleTags = await page.locator('#admin-timetable-grid .duty-member-card .member-role-tag')
        .evaluateAll(els => els.filter(el => el.getClientRects().length > 0).length);
      expect(visibleTags, `từng tuần · ${theme}: nhãn Người trực 1/2 vẫn hiện khi in`).toBe(0);
      if (theme === 'dark') {
        // Trên giấy trắng, chữ sáng của chế độ tối gần như vô hình.
        expect(relativeLuminance(single.old.name),
          `từng tuần · dark: .member-name (${single.old.name}) phải gần đen khi in`)
          .toBeLessThanOrEqual(0.2);
      }
    }

    // Toàn cảnh tháng: cùng template, nhưng phải chắc khối in phủ cả nó.
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    await page.emulateMedia({ media: 'screen' });
    await page.click('#btn-view-master-month');
    await expect(page.locator('#admin-master-month-wrapper')).toBeVisible();
    await page.waitForTimeout(600);
    await page.emulateMedia({ media: 'print' });

    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => {
        if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
        else document.documentElement.removeAttribute('data-theme');
      }, theme);
      await page.waitForTimeout(200);
      const master = await readRoleCardStyles(page, '#admin-master-month-container');
      expectSameRoleColors(master, `toàn cảnh tháng · ${theme}`);
      if (theme === 'dark') {
        expect(relativeLuminance(master.old.name),
          `toàn cảnh · dark: .member-name (${master.old.name}) phải gần đen khi in`)
          .toBeLessThanOrEqual(0.2);
      }
    }

    await page.emulateMedia({ media: 'screen' });
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// (c) TRANG SINH VIÊN KHÔNG CÓ VAI TRÒ TRONG DOM (H24)
// ---------------------------------------------------------------------------
test('sinh viên: lịch đã công bố không để lộ vai trò trong DOM (1440px và 390px)', async ({ page }) => {
  await seed(page, { local: publishedStudentLocal(), session: {}, testFlag: false });
  await page.goto('/index.html');
  await expect(page.locator('#section-student-timetable')).toBeVisible();
  await expect(page.locator('#student-timetable-grid')).not.toBeEmpty();

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.waitForTimeout(250);
    const leaked = await page.evaluate(() => {
      const scopes = [...document.querySelectorAll('#section-student-timetable, #student-agenda-mobile')];
      const roleClass = [];
      const roleAttr = [];
      scopes.forEach(scope => {
        scope.querySelectorAll('[class*="role-"]').forEach(el =>
          roleClass.push(el.className));
        scope.querySelectorAll('[data-student-role]').forEach(el =>
          roleAttr.push(el.getAttribute('data-student-role')));
      });
      return { scopes: scopes.length, roleClass, roleAttr };
    });
    expect(leaked.scopes, 'Phải tìm được cả khung bảng và khung agenda').toBe(2);
    expect(leaked.roleClass,
      `Ở ${width}px, lịch sinh viên có class vai trò: ${leaked.roleClass.join(' | ')}`).toEqual([]);
    expect(leaked.roleAttr,
      `Ở ${width}px, lịch sinh viên có data-student-role: ${leaked.roleAttr.join(' | ')}`).toEqual([]);
  }

  // Chữ "tập sự" không được xuất hiện ở bất kỳ đâu trên trang sinh viên.
  const bodyText = (await page.locator('body').innerText()).toLowerCase();
  expect(bodyText.includes('tập sự'), 'Trang sinh viên không được hiện chữ "tập sự"').toBe(false);
});

// ---------------------------------------------------------------------------
// (f) BƯỚC A2 — APP BAR HAI TẦNG CỦA TRANG QUẢN TRỊ
// ---------------------------------------------------------------------------
/**
 * Trước A2, tám nút và ba tab nằm chung một `.header-actions`: ở 390px khối đó
 * cao 397px (nửa màn hình) và không có dấu hiệu nào phân biệt tab thật với nút
 * mở hộp thoại. D10 chốt BA HÀNG, KHÔNG DÍNH, tổng ≤ 170px; test để mức 180px
 * làm biên an toàn cho khác biệt font giữa các máy.
 */
test('admin 390px: app bar ba hàng, không dính, mọi nút header ≥ 44px', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true
  });
  const page = await context.newPage();
  try {
    await blockExternalRequests(page);
    await seed(page, { local: fixtures.adminLocal, session: fixtures.adminSession });
    await page.goto('/admin.html');
    await expect(page.locator('#admin-dashboard-container')).toBeVisible();
    await page.waitForTimeout(400);

    const header = await page.evaluate(() => {
      const el = document.querySelector('header.app-header');
      return {
        height: Math.round(el.getBoundingClientRect().height),
        position: getComputedStyle(el).position,
        rows: el.querySelectorAll(':scope > *').length
      };
    });
    expect(header.height, 'App bar quản trị ở 390px phải ≤ 180px').toBeLessThanOrEqual(180);
    expect(header.position, 'D10: app bar quản trị không dính trên điện thoại').toBe('relative');
    expect(header.rows, 'App bar gồm đúng hai vỏ: .header-container và .header-subnav').toBe(2);

    // Tám điểm chạm của header: 2 nút theme, 1 đăng xuất, 5 nút công cụ.
    const small = await page.evaluate(() => {
      const sel = '.theme-pill-btn, #btn-admin-logout, .header-tool-btn';
      return [...document.querySelectorAll(sel)]
        .map(el => ({ id: el.id, r: el.getBoundingClientRect() }))
        .filter(x => x.r.width < 44 || x.r.height < 44)
        .map(x => `${x.id || '(không id)'} ${Math.round(x.r.width)}×${Math.round(x.r.height)}`);
    });
    expect(small, `Điểm chạm header nhỏ hơn 44px: ${small.join(', ')}`).toEqual([]);

    // Năm nút công cụ phải tự khai báo là nút mở hộp thoại.
    const haspopup = await page.locator('.header-tools [aria-haspopup="dialog"]').count();
    expect(haspopup, 'Năm nút công cụ phải có aria-haspopup="dialog"').toBe(5);

    await noHorizontalOverflow(page, 'admin 390px app bar');
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// (g) BƯỚC A4 — VÙNG NGUY HIỂM VÀ HỘP XÁC NHẬN XOÁ
// ---------------------------------------------------------------------------
/**
 * D7: ba nút xoá nằm sau `<details class="danger-zone">` đóng sẵn, nên không
 * còn đứng cạnh nút chính "TỰ ĐỘNG PHÂN BỔ LỊCH".
 * H4: `#danger-confirm-overlay` do js/admin.js dựng; trước A4 bộ thuộc tính
 * a11y nằm ở `.modal-box` bên trong, nên vỏ ngoài — thứ mà js/a11y_modal.js
 * theo dõi và trình đọc màn hình công bố — không phải hộp thoại với ai cả.
 */
test('admin: vùng nguy hiểm đóng sẵn, hộp xác nhận xoá đạt bộ H4', async ({ browser }) => {
  const { context, page } = await openAdmin(browser, 1440);
  try {
    const zone = page.locator('details.danger-zone').first();
    await expect(zone).toHaveCount(1);
    expect(await zone.evaluate(el => el.open), 'D7: vùng nguy hiểm phải đóng sẵn').toBe(false);
    await expect(page.locator('#btn-clear-schedule')).toBeHidden();

    await zone.locator('summary').click();
    await expect(page.locator('#btn-clear-schedule')).toBeVisible();
    await page.locator('#btn-clear-schedule').click();

    const overlay = page.locator('#danger-confirm-overlay');
    await expect(overlay).toHaveAttribute('role', 'dialog');
    await expect(overlay).toHaveAttribute('aria-modal', 'true');
    await expect(overlay).toHaveAttribute('tabindex', '-1');
    await expect(overlay).toHaveAttribute('aria-labelledby', 'danger-confirm-title');
    await expect(page.locator('#danger-confirm-title')).toBeVisible();

    // Esc đóng hộp thoại và KHÔNG xoá gì (nút xác nhận vẫn đang disabled).
    await page.locator('#danger-confirm-input').focus();
    await page.keyboard.press('Escape');
    await expect(overlay).toBeHidden();
    await expect(page.locator('#admin-timetable-grid')).toBeVisible();
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// (h) BƯỚC A5 — CLASS TRẠNG THÁI CỦA Ô LỊCH DO JS ĐẶT
// ---------------------------------------------------------------------------
/**
 * Mỗi `.shift-duty-slot` phải mang ĐÚNG MỘT trong `is-full` / `is-warning` /
 * `is-empty`, và class đó phải khớp pill trạng thái bên trong. CSS tô nền và
 * vạch 3px theo class này, nên lệch một cái là ô báo sai trạng thái.
 */
test('admin: mỗi ô lịch có đúng một class is-* khớp pill trạng thái', async ({ browser }) => {
  const { context, page } = await openAdmin(browser, 1440);
  try {
    await page.locator('#btn-admin-auto-schedule').click();
    await page.waitForTimeout(1200);

    const report = await page.evaluate(() => {
      const states = ['is-full', 'is-warning', 'is-empty'];
      const bad = [];
      let count = 0;
      document.querySelectorAll('#admin-timetable-grid .shift-duty-slot').forEach(slot => {
        count++;
        const found = states.filter(s => slot.classList.contains(s));
        const pill = slot.querySelector('.shift-status-pill');
        const pillState = pill && ['full', 'warning', 'empty'].find(s => pill.classList.contains(s));
        if (found.length !== 1) {
          bad.push(`${slot.dataset.shiftId}: ${found.length} class is-*`);
        } else if (found[0] !== `is-${pillState}`) {
          bad.push(`${slot.dataset.shiftId}: ${found[0]} nhưng pill là ${pillState}`);
        }
      });
      return { count, bad };
    });
    expect(report.count, 'Lưới một tuần phải có 10 ca').toBe(10);
    expect(report.bad, `Ô lịch sai class trạng thái: ${report.bad.join('; ')}`).toEqual([]);

    // D8: ô trống "+ Thêm người thứ 3" vẫn nằm trong DOM nhưng bị ẩn.
    const thirdHidden = await page.evaluate(() => {
      const list = [...document.querySelectorAll('#admin-timetable-grid .empty-member--third')];
      return { total: list.length, visible: list.filter(el => el.offsetParent !== null).length };
    });
    expect(thirdHidden.total, 'Ô trống thứ 3 vẫn phải nằm trong innerHTML').toBeGreaterThan(0);
    expect(thirdHidden.visible, 'D8: ô trống thứ 3 phải bị ẩn').toBe(0);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// (i) BƯỚC A7 — BẢNG CTV THÀNH THẺ Ở MÀN HẸP
// ---------------------------------------------------------------------------
/**
 * Ở 390px, bảng 7 cột trước đây cắt mất MSSV và đẩy cột Thao Tác ra ngoài
 * màn hình. Dạng thẻ phải cho thấy ĐỦ MSSV và nút thao tác, không cuộn ngang.
 * Ở 1024px bảng phải quay lại dạng bảng thật.
 */
for (const width of [390, 820]) {
  test(`admin ${width}px: bảng CTV ở dạng thẻ, thấy đủ MSSV và nút thao tác`, async ({ browser }) => {
    const { context, page } = await openAdmin(browser, width, width <= 390 ? 844 : 900);
    try {
      await page.locator('#btn-tab-students').click();
      await expect(page.locator('#tab-student-mgmt')).toBeVisible();
      await page.waitForTimeout(300);

      const rows = page.locator('#admin-student-table-body tr');
      expect(await rows.count()).toBeGreaterThan(0);

      const info = await page.evaluate(() => {
        const tr = document.querySelector('#admin-student-table-body tr');
        const mssv = tr.querySelector('.cell-mssv');
        const actions = tr.querySelector('.cell-actions');
        const iw = window.innerWidth;
        return {
          rowDisplay: getComputedStyle(tr).display,
          theadHidden: document.querySelector('#table-students thead').getBoundingClientRect().width <= 2,
          mssvRight: Math.round(mssv.getBoundingClientRect().right),
          actionsRight: Math.round(actions.getBoundingClientRect().right),
          labelShown: getComputedStyle(tr.querySelector('td[data-label="MSSV"]'), '::before').content,
          iw
        };
      });
      expect(info.rowDisplay, 'Hàng phải là lưới thẻ, không phải table-row').toBe('grid');
      expect(info.theadHidden, 'thead phải vào .sr-only ở dạng thẻ').toBe(true);
      expect(info.mssvRight, 'MSSV phải nằm trọn trong màn hình').toBeLessThanOrEqual(info.iw);
      expect(info.actionsRight, 'Nút thao tác phải nằm trọn trong màn hình').toBeLessThanOrEqual(info.iw);
      expect(info.labelShown, 'Ô MSSV phải tự in lại tên cột').toContain('MSSV');

      // Đánh dấu hàng đang chọn bằng class do JS đặt.
      await page.locator('#admin-student-table-body .cb-student-row').first().check();
      await expect(page.locator('#admin-student-table-body tr.is-selected')).toHaveCount(1);

      await noHorizontalOverflow(page, `admin ${width}px bảng CTV dạng thẻ`);
    } finally {
      await context.close();
    }
  });
}

test('admin 1024px: bảng CTV quay lại dạng bảng thật', async ({ browser }) => {
  const { context, page } = await openAdmin(browser, 1024);
  try {
    await page.locator('#btn-tab-students').click();
    await expect(page.locator('#tab-student-mgmt')).toBeVisible();
    const display = await page.evaluate(() =>
      getComputedStyle(document.querySelector('#admin-student-table-body tr')).display);
    expect(display, 'Từ 1024px trở lên phải là table-row').toBe('table-row');
  } finally {
    await context.close();
  }
});
