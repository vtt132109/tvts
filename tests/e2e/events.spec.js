/**
 * ============================================================================
 * E2E ĐĂNG KÝ SỰ KIỆN TRỰC TUYẾN (bước E9)
 * ============================================================================
 * Những thứ chỉ chạy thật trong trình duyệt mới bắt được:
 *  (a) Thẻ sự kiện hiện đủ 5 trạng thái, và mục bị ẩn hẳn khi không có sự kiện.
 *  (b) Luồng đăng ký hai bước: thành công, tranh chỗ (lần đầu bị từ chối),
 *      đã đủ người, và huỷ khi đã đủ người (quyết định D2).
 *  (c) DOM phía sinh viên KHÔNG chứa chữ nào về phân loại cộng tác viên (H24).
 *  (d) 390px không tràn ngang.
 *  (e) Trang quản trị: tạo sự kiện có chia hạn mức 3/5 (ô tổng chỉ đọc),
 *      và bảng người đăng ký đạt bộ a11y H4.
 *
 * Firebase được GIẢ hoàn toàn bằng page.route — không bao giờ gọi mạng thật,
 * không bao giờ ghi Cloud. Dữ liệu là dữ liệu giả (MSSV 2299xxxx).
 */

const { test, expect } = require('@playwright/test');
const fixtures = require('./fixtures');
const { seed, blockExternalRequests } = require('./seed');

const DB = 'https://evt-e2e.firebaseio.com';
const API_KEY = 'AIza_e2e_key';

const EVENT_STUDENTS = [
  { id: 'ev_s1', studentId: '2299001', fullName: 'Nguyễn Văn A', role: 'old' },
  { id: 'ev_s2', studentId: '2299002', fullName: 'Trần Thị B', role: 'new' },
  { id: 'ev_s3', studentId: '2299003', fullName: 'Lê Văn C', role: 'new' }
];

/** Ngày trong tương lai (hạn đăng ký mặc định = giờ bắt đầu sự kiện). */
function futureDateText() {
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Bảng sự kiện công khai đã nằm trên máy sinh viên (do Cloud đẩy về). */
function buildBoard(overrides) {
  const soon = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const dateText = new Date(soon).toISOString().slice(0, 10);
  const base = {
    evt_open: {
      title: 'Ngày hội tư vấn Gia Định',
      description: 'Mang theo áo Ban, tập trung 07:15 tại cổng chính.',
      date: dateText, timeOfDay: 'morning', startTime: '07:30', endTime: '11:30',
      location: 'Bình Thạnh, TP.HCM', workUnits: 1,
      open: true, deadline: soon, seats: { a0: true, a1: true, a2: true }
    },
    evt_full: {
      title: 'Tư vấn THPT Thủ Đức',
      description: '', date: dateText, timeOfDay: 'afternoon',
      startTime: '13:00', endTime: '16:30', location: 'Thủ Đức', workUnits: 1,
      open: true, deadline: soon, seats: { a0: true }
    },
    evt_closed: {
      title: 'Hội thảo đã đóng đăng ký',
      description: '', date: dateText, timeOfDay: 'morning',
      startTime: '07:30', endTime: '11:30', location: 'Quận 1', workUnits: 1,
      open: false, deadline: soon, seats: { a0: true, a1: true }
    },
    evt_expired: {
      title: 'Sự kiện đã hết hạn đăng ký',
      description: '', date: dateText, timeOfDay: 'morning',
      startTime: '07:30', endTime: '11:30', location: 'Quận 3', workUnits: 1,
      open: true, deadline: Date.now() - 60000, seats: { a0: true, a1: true }
    }
  };
  return Object.assign(base, overrides || {});
}

function studentLocalWithBoard(board, seats) {
  return {
    ts_scheduler_students: JSON.stringify(EVENT_STUDENTS),
    ts_scheduler_active_month_v1: JSON.stringify({ month: 10, year: 2026 }),
    ts_event_board_v1: JSON.stringify(board),
    ts_anon_session_v1: JSON.stringify({
      refreshToken: 'REFRESH_E2E', uid: 'uid-e2e', apiKey: API_KEY
    }),
    ts_scheduler_cloud_config: JSON.stringify({
      enabled: true,
      provider: 'firebase',
      role: 'student',
      databaseUrl: DB,
      apiKey: API_KEY,
      syncPath: 'tvts_production_data',
      publicPath: 'tvts_public',
      requestsPath: 'tvts_requests',
      autoSync: false
    }),
    __seats: JSON.stringify(seats || {})
  };
}

/**
 * Firebase giả. `state.seats` là nguồn sự thật của bài test; PATCH cập nhật nó.
 * `state.denyFirstPatch` mô phỏng hai người tranh chỗ cuối: lần ghi đầu tiên bị
 * Rules từ chối, client phải tự thử chỗ trống khác.
 */
async function mockFirebase(page, state) {
  await page.route('**/securetoken.googleapis.com/**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      id_token: 'token-e2e', user_id: 'uid-e2e',
      refresh_token: 'REFRESH_E2E', expires_in: '3600'
    })
  }));
  await page.route('**/identitytoolkit.googleapis.com/**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      idToken: 'token-e2e', localId: 'uid-e2e',
      refreshToken: 'REFRESH_E2E', expiresIn: '3600'
    })
  }));

  await page.route('**/evt-e2e.firebaseio.com/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const ok = (body) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify(body === undefined ? null : body)
    });

    if (path.indexOf('/tvts_requests/event_seats.json') === 0) return ok(state.seats);

    if (path.indexOf('/tvts_production_data/eventPools/') === 0) {
      const parts = path.replace('.json', '').split('/').filter(Boolean);
      const mssv = parts[parts.length - 1];
      const eventId = parts[parts.length - 2];
      const pool = (state.pools && state.pools[eventId]) || {};
      return ok(pool[mssv] || null);
    }

    if (path.indexOf('/tvts_requests/event_regs/') === 0) {
      const parts = path.replace('.json', '').split('/').filter(Boolean);
      const mssv = parts[parts.length - 1];
      const eventId = parts[parts.length - 2];
      const node = (state.regs && state.regs[eventId]) || {};
      return ok(node[mssv] || null);
    }

    if (path.indexOf('/tvts_requests/mssv_owner/') === 0) return ok('uid-e2e');

    // Nhánh công khai như Firebase thật: có `eventBoard` đúng bằng bảng đã
    // seed. Trang sinh viên coi GET này là ảnh chụp đầy đủ, nên nếu thiếu
    // `eventBoard` nó sẽ (đúng) xoá bảng cũ trên máy.
    if (path === '/tvts_public.json' && method === 'GET') {
      return ok(state.publicBoard ? { eventBoard: state.publicBoard, updatedAt: 1 } : null);
    }

    if (path === '/tvts_requests.json' && method === 'PATCH') {
      if (state.denyFirstPatch) {
        state.denyFirstPatch = false;
        state.deniedCount = (state.deniedCount || 0) + 1;
        return route.fulfill({
          status: 401, contentType: 'application/json',
          body: JSON.stringify({ error: 'Permission denied' })
        });
      }
      const body = JSON.parse(request.postData() || '{}');
      state.patches = (state.patches || []).concat([body]);
      Object.keys(body).forEach(key => {
        const parts = key.split('/');
        if (parts[0] === 'event_seats') {
          const eventId = parts[1];
          const seat = parts[2];
          state.seats[eventId] = state.seats[eventId] || {};
          if (body[key] === null) delete state.seats[eventId][seat];
          else state.seats[eventId][seat] = body[key];
        }
        if (parts[0] === 'event_regs') {
          const eventId = parts[1];
          const mssv = parts[2];
          state.regs = state.regs || {};
          state.regs[eventId] = state.regs[eventId] || {};
          if (body[key] === null) delete state.regs[eventId][mssv];
          else state.regs[eventId][mssv] = body[key];
        }
      });
      return ok(body);
    }

    // Mọi nhánh khác (tvts_public, tvts_production_data…) trả rỗng để trang
    // không ghi đè dữ liệu test và không bao giờ gọi mạng thật.
    return ok({});
  });
}

async function openStudentBoard(page, state, board) {
  await blockExternalRequests(page);
  state.publicBoard = board;
  await mockFirebase(page, state);
  await seed(page, { local: studentLocalWithBoard(board, state.seats) });
  await page.goto('/index.html');
  await expect(page.locator('#section-student-events')).toBeVisible();
  await expect(page.locator('#ev-list .ev-card').first()).toBeVisible();
}

test.describe('Cổng sinh viên: bảng sự kiện', () => {
  test('mục sự kiện bị ẩn hẳn khi không có sự kiện nào', async ({ page }) => {
    const state = { seats: {} };
    await blockExternalRequests(page);
    await mockFirebase(page, state);
    await seed(page, { local: studentLocalWithBoard({}, {}) });
    await page.goto('/index.html');
    await expect(page.locator('#section-student-events')).toBeHidden();
  });

  test('hiện đủ các trạng thái và số chỗ còn lại (tổng)', async ({ page }) => {
    const state = { seats: { evt_full: { a0: 'uid-nguoi-khac' } } };
    await openStudentBoard(page, state, buildBoard());

    const board = page.locator('#section-student-events');
    await expect(board.getByText('Ngày hội tư vấn Gia Định')).toBeVisible();
    await expect(board.getByText('Còn 3/3 chỗ')).toBeVisible();
    await expect(board.getByText('🟢 Đang mở').first()).toBeVisible();
    await expect(board.getByText('🚫 Đã đủ người')).toBeVisible();
    await expect(board.getByText('⏸️ Đã đóng đăng ký')).toBeVisible();
    await expect(board.getByText('⌛ Hết hạn đăng ký')).toBeVisible();
    await expect(board.getByText('Mang theo áo Ban', { exact: false })).toBeVisible();
    // Hạn đăng ký viết rõ giờ và thứ, không dùng "còn 2 ngày".
    await expect(board.getByText(/Hạn đăng ký: \d{2}:\d{2} (thứ|Chủ)/).first()).toBeVisible();
  });

  test('đăng ký hai bước thành công rồi huỷ được dù đã đủ người', async ({ page }) => {
    const state = { seats: {}, pools: {}, regs: {} };
    await openStudentBoard(page, state, {
      evt_open: buildBoard().evt_open,
      evt_full: buildBoard().evt_full
    });

    await page.fill('#ev-mssv-input', '2299001');
    await page.click('#btn-ev-check-mssv');
    await expect(page.locator('#ev-mssv-name')).toContainText('2299001');

    const card = page.locator('#ev-list .ev-item', { hasText: 'Ngày hội tư vấn Gia Định' });
    const button = card.locator('.ev-action');
    await expect(button).toHaveText('Đăng ký');

    // Bước 1: chỉ đổi nhãn, KHÔNG gửi lên Cloud.
    await button.click();
    await expect(button).toHaveText('Bấm lần nữa để xác nhận đăng ký');
    expect((state.patches || []).length).toBe(0);

    // Bước 2: gửi thật.
    await button.click();
    await expect(card.getByText('✅ Bạn đã đăng ký')).toBeVisible();
    expect((state.patches || []).length).toBe(1);
    const patch = state.patches[0];
    expect(Object.keys(patch).length).toBe(3);
    expect(Object.keys(patch).some(k => k.indexOf('event_regs/evt_open/2299001') === 0)).toBe(true);
    await expect(page.locator('#ev-live')).toContainText('Đăng ký thành công');

    // Huỷ: sự kiện chỉ còn 2 chỗ trống nhưng đó không phải điều kiện (D2).
    const cancel = card.locator('.ev-action');
    await expect(cancel).toHaveText('Huỷ đăng ký');
    await cancel.click();
    await cancel.click();
    await expect(card.getByText('🟢 Đang mở')).toBeVisible();
    await expect(page.locator('#ev-live')).toContainText('Chỗ này đã trống lại');
  });

  test('tranh chỗ cuối: lần ghi đầu bị từ chối thì tự thử chỗ khác', async ({ page }) => {
    const state = { seats: {}, pools: {}, regs: {}, denyFirstPatch: true };
    await openStudentBoard(page, state, { evt_open: buildBoard().evt_open });

    await page.fill('#ev-mssv-input', '2299002');
    await page.click('#btn-ev-check-mssv');

    const card = page.locator('#ev-list .ev-item').first();
    const button = card.locator('.ev-action');
    await button.click();
    await button.click();

    await expect(card.getByText('✅ Bạn đã đăng ký')).toBeVisible();
    expect(state.deniedCount).toBe(1);
    expect((state.patches || []).length).toBe(1);
  });

  test('sự kiện đã đủ người: nút bị khoá và nói rõ lý do', async ({ page }) => {
    const state = { seats: { evt_full: { a0: 'uid-nguoi-khac' } }, pools: {}, regs: {} };
    await openStudentBoard(page, state, { evt_full: buildBoard().evt_full });

    const card = page.locator('#ev-list .ev-item').first();
    await expect(card.getByText('🚫 Đã đủ người')).toBeVisible();
    await expect(card.getByText('Còn 0/1 chỗ')).toBeVisible();
    await expect(card.locator('[aria-disabled="true"]')).toBeVisible();
    expect((state.patches || []).length).toBe(0);
  });

  test('có chia hạn mức: chỉ hiện số chỗ dành cho chính mình', async ({ page }) => {
    const soon = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const board = {
      evt_split: {
        title: 'Tư vấn có hạn mức',
        description: '', date: new Date(soon).toISOString().slice(0, 10),
        timeOfDay: 'morning', startTime: '07:30', endTime: '11:30',
        location: 'Quận 5', workUnits: 1, open: true, deadline: soon,
        seats: { p0: true, p1: true, q0: true, q1: true, q2: true }
      }
    };
    const state = {
      seats: { evt_split: { p0: 'u1', p1: 'u2' } },
      pools: { evt_split: { 2299001: 'q' } },
      regs: {}
    };
    await openStudentBoard(page, state, board);

    const card = page.locator('#ev-list .ev-item').first();
    await expect(card.getByText('Còn 3/5 chỗ')).toBeVisible();

    await page.fill('#ev-mssv-input', '2299001');
    await page.click('#btn-ev-check-mssv');
    await expect(card.getByText('Còn 3/3 chỗ dành cho bạn')).toBeVisible();
    await expect(card.getByText('Còn 3/5 chỗ')).toHaveCount(0);
  });

  test('H24: DOM trang sinh viên không chứa chữ nào về phân loại', async ({ page }) => {
    const soon = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const state = {
      seats: { evt_split: { p0: 'u1' } },
      pools: { evt_split: { 2299001: 'q' } },
      regs: {}
    };
    await openStudentBoard(page, state, {
      evt_split: {
        title: 'Tư vấn có hạn mức',
        description: '', date: new Date(soon).toISOString().slice(0, 10),
        timeOfDay: 'morning', startTime: '07:30', endTime: '11:30',
        location: 'Quận 5', workUnits: 1, open: true, deadline: soon,
        seats: { p0: true, p1: true, q0: true, q1: true }
      }
    });
    await page.fill('#ev-mssv-input', '2299001');
    await page.click('#btn-ev-check-mssv');
    await expect(page.locator('#ev-mssv-name')).toContainText('2299001');

    const html = await page.locator('#section-student-events').innerHTML();
    ['Cũ', 'Mới', 'Tập Sự', 'tập sự', 'Chính Thức', 'nhóm', 'poolOf',
      'badge-old', 'badge-new', 'role-old', 'role-new'].forEach(needle => {
      expect(html.toLowerCase()).not.toContain(needle.toLowerCase());
    });
  });

  test('390px: mục sự kiện không gây tràn ngang', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = { seats: {}, pools: {}, regs: {} };
    await openStudentBoard(page, state, buildBoard());

    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      win: window.innerWidth
    }));
    expect(overflow.doc).toBeLessThanOrEqual(overflow.win + 1);

    // Mọi điểm chạm trong mục phải đạt 44px.
    const small = await page.evaluate(() => {
      const root = document.getElementById('section-student-events');
      if (!root) return [];
      return Array.from(root.querySelectorAll('button, input'))
        .filter(el => el.offsetParent !== null)
        .map(el => {
          const r = el.getBoundingClientRect();
          return { tag: el.tagName, id: el.id, w: Math.round(r.width), h: Math.round(r.height) };
        })
        .filter(item => item.h < 44);
    });
    expect(small).toEqual([]);
  });
});

test.describe('Trang quản trị: sự kiện có đăng ký', () => {
  test('tạo sự kiện chia hạn mức 3/5: ô tổng chỉ đọc và tự cộng', async ({ page }) => {
    await blockExternalRequests(page);
    await seed(page, { local: fixtures.adminLocal, session: fixtures.adminSession });
    await page.goto('/admin.html');
    await page.click('#btn-tab-events');
    await expect(page.locator('#table-events')).toBeVisible();

    await page.click('#btn-add-event');
    await expect(page.locator('#modal-event-form')).toBeVisible();
    await page.fill('#event-input-title', 'Sự kiện E2E có hạn mức');
    await page.fill('#event-input-date', futureDateText());

    await page.check('#event-input-reg-enabled');
    await expect(page.locator('#ev-admin-reg-body')).toBeVisible();

    // Bỏ "Ai cũng đăng ký được" ⇒ hiện hai ô hạn mức, ô tổng thành chỉ đọc.
    await page.uncheck('#event-input-reg-any');
    await expect(page.locator('#event-input-reg-old')).toBeVisible();
    await expect(page.locator('#event-input-reg-new')).toBeVisible();
    expect(await page.locator('#event-input-reg-capacity').getAttribute('readonly')).not.toBeNull();

    await page.fill('#event-input-reg-old', '3');
    await page.fill('#event-input-reg-new', '5');
    await expect(page.locator('#event-input-reg-capacity')).toHaveValue('8');

    await page.click('#admin-event-form button[type="submit"]');
    await expect(page.locator('#modal-event-form')).toBeHidden();

    const row = page.locator('#events-table-body tr', { hasText: 'Sự kiện E2E có hạn mức' });
    await expect(row).toBeVisible();
    await expect(row.getByText('0/8 chỗ')).toBeVisible();
    await expect(row.getByText('Đang mở')).toBeVisible();
  });

  test('bảng người đăng ký đạt bộ a11y H4 và không có nhãn bị cấm', async ({ page }) => {
    await blockExternalRequests(page);
    await seed(page, { local: fixtures.adminLocal, session: fixtures.adminSession });
    await page.goto('/admin.html');
    await page.click('#btn-tab-events');

    await page.click('#btn-add-event');
    await page.fill('#event-input-title', 'Sự kiện E2E mở đăng ký');
    await page.fill('#event-input-date', futureDateText());
    await page.check('#event-input-reg-enabled');
    await page.fill('#event-input-reg-capacity', '4');
    await page.click('#admin-event-form button[type="submit"]');

    const row = page.locator('#events-table-body tr', { hasText: 'Sự kiện E2E mở đăng ký' });
    await row.getByRole('button', { name: /Xem danh sách đăng ký/ }).click();

    const modal = page.locator('#modal-event-registrants');
    await expect(modal).toBeVisible();
    expect(await modal.getAttribute('role')).toBe('dialog');
    expect(await modal.getAttribute('aria-modal')).toBe('true');
    expect(await modal.getAttribute('tabindex')).toBe('-1');
    expect(await modal.getAttribute('aria-labelledby')).toBe('ev-registrants-title');
    await expect(modal.locator('#ev-registrants-title')).toBeVisible();
    await expect(modal.getByText('Chưa có ai đăng ký', { exact: false })).toBeVisible();

    const html = await modal.innerHTML();
    expect(html).not.toContain('Người Cũ');
    expect(html).not.toContain('Phân Loại');
  });
});
