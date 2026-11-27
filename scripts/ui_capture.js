/**
 * ==============================================================================
 * SCRIPT: CHỤP ẢNH GIAO DIỆN (bước 0.4 của kế hoạch thiết kế lại giao diện)
 * ==============================================================================
 * Chạy:
 *   node scripts/ui_capture.js --label baseline
 *   node scripts/ui_capture.js --label 1.1 --only admin-01 --theme dark
 *
 * Cờ:
 *   --label <mã>        Tên thư mục đích: design-preview/_after/<mã>/ (bắt buộc)
 *   --only <mẫu>        Chỉ chụp ảnh có tên chứa mẫu này (so khớp không phân
 *                       biệt hoa thường, nhiều mẫu cách nhau bằng dấu phẩy)
 *   --theme both|light|dark
 *                       both  (mặc định) — chụp ĐÚNG bộ 51 tên của
 *                             design-preview/_current: mọi màn ở chế độ sáng,
 *                             cộng cặp admin-14-schedule-dark-* ở chế độ tối.
 *                       light — như trên nhưng bỏ cặp admin-14-schedule-dark-*.
 *                       dark  — chụp MỌI màn với chế độ tối, ghi vào
 *                             <label>/dark/ để không trùng tên với bản sáng.
 *   --port <số>         Ép cổng cho server test. Vẫn áp đủ mọi kiểm tra bên
 *                       dưới, và TUYỆT ĐỐI không nhận 8137.
 *   --print             CHỈ chụp bản IN (bước S7 / A12): ép `media: print`
 *                       rồi ghi cả .png (ảnh toàn trang như trình duyệt dựng
 *                       cho giấy) lẫn .pdf (page.pdf — đúng thứ máy in nhận)
 *                       cho CẢ HAI trang ở CẢ HAI theme, vào
 *                       design-preview/_after/<label>/print/.
 *                       Bỏ qua --theme và --device: bản in không có breakpoint
 *                       màn hình, và KC6 đòi cả hai theme.
 *   --device desktop|mobile|tablet|both
 *                       Mặc định both (1440×900 và 390×844). `tablet` là
 *                       820×1180 — dải 769–1023px mà khối khoá 768 không chạm
 *                       tới, dùng để nghiệm thu bước 1.1. Tên file khi đó có
 *                       hậu tố -tablet nên không đụng bộ tên của _current.
 *
 * VÌ SAO PHẢI TỰ CHỌN CỔNG:
 *   playwright.config.js đặt reuseExistingServer: true ở cổng 8137, nên bất cứ
 *   server nào đang nghe ở đó — kể cả của một checkout khác — sẽ được dùng lại.
 *   Ảnh "trước/sau" chụp từ cây mã nguồn của người khác là ảnh vô nghĩa mà
 *   không ai phát hiện được. Vì vậy script này:
 *     1. Tự xin một cổng trống (listen(0) rồi đọc address().port, không truyền
 *        PORT=0 vì tests/e2e/server.js:6 viết `Number(process.env.PORT) || 8137`
 *        nên 0 sẽ rơi về 8137).
 *     2. Dừng ngay nếu server con báo EADDRINUSE hoặc thoát sớm.
 *     3. Tải /admin.html qua HTTP rồi so với admin.html trên đĩa (so cả token
 *        ?v= lẫn độ dài nội dung). Lệch thì dừng, không chụp.
 *
 * DỮ LIỆU: toàn bộ lấy từ tests/e2e/fixtures.js (dữ liệu giả). Mọi request ra
 * ngoài 127.0.0.1 đều bị chặn, nên không có đường nào ghi được lên Firebase.
 */

const fs = require('fs');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FORBIDDEN_PORT = 8137;

let chromium;
try {
  ({ chromium } = require(path.join(ROOT, 'node_modules', 'playwright')));
} catch (err) {
  ({ chromium } = require(path.join(ROOT, 'node_modules', '@playwright', 'test')));
}
const fixtures = require(path.join(ROOT, 'tests', 'e2e', 'fixtures.js'));

// ---------------------------------------------------------------------------
// 1. Đọc tham số dòng lệnh
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const out = { label: '', only: [], theme: 'both', port: 0, device: 'both', print: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--label') { out.label = String(next || ''); i++; }
    else if (arg === '--only') { out.only = String(next || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean); i++; }
    else if (arg === '--theme') { out.theme = String(next || '').toLowerCase(); i++; }
    else if (arg === '--port') { out.port = Number(next); i++; }
    else if (arg === '--device') { out.device = String(next || '').toLowerCase(); i++; }
    else if (arg === '--print') { out.print = true; }
    else throw new Error(`Cờ không hiểu: ${arg}`);
  }
  if (!out.label) throw new Error('Thiếu --label <mã bước>. Ví dụ: --label baseline');
  if (!/^[A-Za-z0-9._-]+$/.test(out.label)) throw new Error(`--label chỉ nhận chữ, số, dấu . _ - (nhận: ${out.label})`);
  if (!['both', 'light', 'dark'].includes(out.theme)) throw new Error('--theme chỉ nhận both | light | dark');
  if (!['both', 'desktop', 'mobile', 'tablet'].includes(out.device)) throw new Error('--device chỉ nhận both | desktop | mobile | tablet');
  if (out.port === FORBIDDEN_PORT) throw new Error(`Không bao giờ dùng cổng ${FORBIDDEN_PORT}: Playwright dùng lại server ở đó, ảnh có thể là của checkout khác.`);
  if (out.port && (!Number.isInteger(out.port) || out.port < 1024 || out.port > 65535)) {
    throw new Error('--port phải là số nguyên trong khoảng 1024..65535');
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Server test trên cổng riêng
// ---------------------------------------------------------------------------
function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, res => {
      // setEncoding (StringDecoder) BẮT BUỘC: `body += chunk` giải mã TỪNG
      // chunk một, nên một ký tự UTF-8 nhiều byte bị cắt ngang ranh giới chunk
      // sẽ thành U+FFFD và chuỗi phình ra vài byte. assertServedTreeMatchesDisk
      // so đúng số byte, nên lỗi đó làm script tự tố "server phục vụ cây khác"
      // chỉ vì admin.html dài tới một mức nhất định.
      res.setEncoding('utf8');
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.setTimeout(8000, () => req.destroy(new Error('Hết thời gian chờ HTTP: ' + url)));
  });
}

async function startServer(port) {
  const child = spawn(process.execPath, [path.join(ROOT, 'tests', 'e2e', 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  let exited = null;
  child.stderr.on('data', d => { stderr += d.toString(); });
  child.on('exit', (code, signal) => { exited = { code, signal }; });

  const deadline = Date.now() + 10000;
  for (;;) {
    if (exited) {
      throw new Error(`Server test thoát sớm (code ${exited.code}). stderr:\n${stderr.trim() || '(rỗng)'}`);
    }
    if (/EADDRINUSE/.test(stderr)) {
      throw new Error(`Cổng ${port} đã bị chiếm (EADDRINUSE). Dừng lại — nếu chụp tiếp có thể đang chụp server của người khác.`);
    }
    try {
      const res = await httpGet(`http://127.0.0.1:${port}/admin.html`);
      if (res.status === 200) return { child, firstBody: res.body };
    } catch (err) { /* chưa nghe, thử lại */ }
    if (Date.now() > deadline) {
      child.kill();
      throw new Error(`Server test không lên sau 10s ở cổng ${port}. stderr:\n${stderr.trim() || '(rỗng)'}`);
    }
    await new Promise(r => setTimeout(r, 150));
  }
}

/** Nội dung HTTP phải là CHÍNH file trên đĩa của repo này, không phải checkout khác. */
function assertServedTreeMatchesDisk(servedBody) {
  const onDisk = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  const tokenOf = (html) => {
    const m = /<script\s+src="js\/admin\.js\?v=([^"]+)"/.exec(html);
    return m ? m[1] : null;
  };
  const servedToken = tokenOf(servedBody);
  const diskToken = tokenOf(onDisk);
  if (!diskToken) throw new Error('Không đọc được token ?v= của js/admin.js trong admin.html trên đĩa');
  if (servedToken !== diskToken) {
    throw new Error(`Server đang phục vụ cây mã nguồn KHÁC: token ?v= qua HTTP là "${servedToken}", trên đĩa là "${diskToken}". Dừng, không chụp.`);
  }
  const servedLen = Buffer.byteLength(servedBody, 'utf8');
  const diskLen = fs.statSync(path.join(ROOT, 'admin.html')).size;
  if (servedLen !== diskLen) {
    throw new Error(`admin.html qua HTTP dài ${servedLen} byte, trên đĩa ${diskLen} byte. Server không phục vụ cây này. Dừng, không chụp.`);
  }
}

// ---------------------------------------------------------------------------
// 3. Hạ tầng chụp
// ---------------------------------------------------------------------------
const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 820, height: 1180 },
  mobile: { width: 390, height: 844 }
};

/** Cổng đăng ký mở + lịch ĐÃ công bố: lịch trực tuần, tra cứu MSSV, đổi ca. */
const REG_CONFIG = JSON.stringify({
  mode: 'always_open',
  startTime: '2026-10-01T00:00',
  endTime: '2026-11-30T23:59',
  closedNotice: 'Cổng đăng ký ca trực tạm khóa để ban điều hành chốt danh sách xếp lịch.',
  publishSchedule: true
});

/**
 * Cổng đăng ký mở + lịch CHƯA công bố: ma trận chọn ca rảnh.
 *
 * Công bố lịch và đăng ký ca rảnh LOẠI TRỪ NHAU (js/student.js), nên không còn
 * một cấu hình nào cho cả hai cùng hiện. Trước đây REG_CONFIG được chú thích là
 * "hiện đủ các phân hệ"; từ khi có quy tắc loại trừ, ảnh ma trận phải chụp ở
 * một context riêng với publishSchedule = false, nếu không `#input-studentid`
 * nằm trong khối đã ẩn và 4 ảnh ma trận biến mất khỏi bộ 51 tên.
 */
const REG_CONFIG_UNPUBLISHED = JSON.stringify({
  mode: 'always_open',
  startTime: '2026-10-01T00:00',
  endTime: '2026-11-30T23:59',
  closedNotice: 'Cổng đăng ký ca trực tạm khóa để ban điều hành chốt danh sách xếp lịch.',
  publishSchedule: false
});

class Capturer {
  constructor({ outDir, base, only, forceDark }) {
    this.outDir = outDir;
    this.base = base;
    this.only = only;
    this.forceDark = forceDark;
    this.written = [];
    this.skipped = 0;
    this.log = [];
  }

  wants(name) {
    if (!this.only.length) return true;
    const lower = name.toLowerCase();
    return this.only.some(pattern => lower.includes(pattern));
  }

  async blockExternal(page) {
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(this.base) || url.startsWith('data:') || url.startsWith('blob:')) {
        return route.continue();
      }
      return route.abort();
    });
  }

  async seed(page, { local, session, testFlag = true, claim = null }) {
    await page.addInitScript(({ local, session, testFlag, claim }) => {
      if (testFlag) window.__TVTS_AUTH_TEST__ = true;
      if (sessionStorage.getItem('tvts_e2e_seeded') === '1') return;
      Object.entries(local || {}).forEach(([k, v]) => localStorage.setItem(k, v));
      Object.entries(session || {}).forEach(([k, v]) => sessionStorage.setItem(k, v));
      if (claim) localStorage.setItem('ts_scheduler_claim_requests_v1', JSON.stringify([claim]));
      sessionStorage.setItem('tvts_e2e_seeded', '1');
    }, { local, session, testFlag, claim });
  }

  /**
   * Thanh dính bị kéo vào giữa ảnh fullPage (bài học QA ở §2.4): Chromium chụp
   * fullPage bằng cách cuộn, nên mọi `position: sticky` sẽ xuất hiện lơ lửng
   * giữa trang. Hạ về `static` chỉ trong lượt chụp.
   */
  async freezeSticky(page) {
    await page.addStyleTag({
      content: `.app-header, .sticky-hero-bar, .table-toolbar, .modal-header,
        .master-week-header, .grid-header, thead th {
          position: static !important; top: auto !important; }`
    });
  }

  async unfreezeSticky(page) {
    await page.evaluate(() => {
      document.querySelectorAll('style').forEach(el => {
        if (el.textContent.includes('position: static !important')) el.remove();
      });
    });
  }

  async applyTheme(page) {
    if (!this.forceDark) return;
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      try { localStorage.setItem('ts_scheduler_theme', 'dark'); } catch (e) { /* ignore */ }
    });
    await page.waitForTimeout(400);
  }

  async closeModals(page) {
    await page.evaluate(() => {
      ['adminCloseCloudSyncModal', 'adminCloseMonthSnapshot', 'adminCloseAuditLog'].forEach(fn => {
        try { if (typeof window[fn] === 'function') window[fn](); } catch (e) { /* ignore */ }
      });
      document.querySelectorAll('.modal-overlay, .modal-backdrop').forEach(el => {
        el.classList.remove('active');
        el.style.display = 'none';
      });
      document.body.style.overflow = '';
      document.body.classList.remove('modal-open', 'no-scroll');
    });
    await page.waitForTimeout(300);
  }

  /** Ảnh toàn trang, tên `<name>-<device>.png`. */
  async shot(page, name, device) {
    const file = `${name}-${device}.png`;
    if (!this.wants(file)) { this.skipped++; return; }
    await this.freezeSticky(page);
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(this.outDir, file), fullPage: true });
    await this.unfreezeSticky(page);
    this.written.push(file);
    console.log('  ✓ ' + file);
  }

  /**
   * Bản in: một .pdf (thứ máy in nhận) và một .png (xem nhanh bằng mắt).
   * `emulateMedia` phải đặt TRƯỚC screenshot và được GỠ sau, vì context được
   * dùng lại cho ảnh tiếp theo trong cùng lượt.
   */
  async printShot(page, name) {
    if (!this.wants(name + '.png') && !this.wants(name + '.pdf')) { this.skipped++; return; }
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(400);
    try {
      await page.pdf({
        path: path.join(this.outDir, name + '.pdf'),
        printBackground: true,
        preferCSSPageSize: true
      });
      this.written.push(name + '.pdf');
      console.log('  ✓ ' + name + '.pdf');
    } catch (err) {
      this.log.push(`printShot ${name}.pdf: ${err.message}`);
    }
    try {
      await page.screenshot({ path: path.join(this.outDir, name + '.png'), fullPage: true });
      this.written.push(name + '.png');
      console.log('  ✓ ' + name + '.png');
    } catch (err) {
      this.log.push(`printShot ${name}.png: ${err.message}`);
    }
    await page.emulateMedia({ media: null });
  }

  /** Ảnh chi tiết một phần tử, tên `detail-<name>-<device>.png`. */
  async detail(page, name, device, selector) {
    const file = `detail-${name}-${device}.png`;
    if (!this.wants(file)) { this.skipped++; return; }
    const target = page.locator(selector).first();
    if (await target.count() === 0) {
      this.log.push(`detail ${file}: không tìm thấy ${selector}`);
      return;
    }
    try {
      await target.scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      await target.screenshot({ path: path.join(this.outDir, file) });
      this.written.push(file);
      console.log('  ✓ ' + file);
    } catch (err) {
      this.log.push(`detail ${file}: ${err.message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Kịch bản chụp cho một cỡ màn hình
// ---------------------------------------------------------------------------
async function runDevice(browser, cap, device) {
  const viewport = VIEWPORTS[device];
  const adminLocal = { ...fixtures.adminLocal, ts_scheduler_reg_config: REG_CONFIG };
  const studentLocal = { ...fixtures.studentLocal, ts_scheduler_reg_config: REG_CONFIG };
  const studentLocalUnpublished = {
    ...fixtures.studentLocal,
    ts_scheduler_reg_config: REG_CONFIG_UNPUBLISHED
  };
  const open = async (opts) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', e => cap.log.push(`${device} pageerror: ${e.message}`));
    await cap.blockExternal(page);
    await cap.seed(page, opts);
    return { ctx, page };
  };
  const step = async (title, fn) => {
    try { await fn(); } catch (err) { cap.log.push(`${device} ${title}: ${err.message}`); }
  };

  // ---- CỔNG SINH VIÊN ----
  {
    const { ctx, page } = await open({ local: studentLocal, session: {}, testFlag: false });
    await page.goto(cap.base + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(1800);
    await cap.applyTheme(page);
    await cap.shot(page, 'student-01-initial', device);
    if (device === 'mobile') {
      await cap.detail(page, 'student-header', device, '.app-header');
      await cap.detail(page, 'student-timetable', device, '#section-student-timetable');
      await cap.detail(page, 'student-agenda', device, '#student-agenda-mobile');
    }

    await step('hộp thoại đổi ca', async () => {
      await page.click('#btn-header-open-swap');
      await page.waitForTimeout(800);
      await cap.shot(page, 'student-03-swap-modal', device);
      await cap.closeModals(page);
    });

    await step('tra cứu ca theo MSSV', async () => {
      await page.fill('#input-lookup-mssv', '2102001');
      await page.click('#btn-lookup');
      await page.waitForTimeout(900);
      // GĐ5 gỡ hẳn thẻ #section-student-lookup: ô tra cứu nay là MỘT HÀNG
      // (#student-lookup-row) nằm trong thẻ lịch trực. Chờ id cũ thì locator
      // treo tới hết timeout rồi THROW, và vì throw xảy ra TRƯỚC cap.shot()
      // nên ảnh "student-04-lookup" im lặng không bao giờ được sinh ra.
      await page.locator('#student-lookup-row').scrollIntoViewIfNeeded();
      await cap.shot(page, 'student-04-lookup', device);
    });

    await ctx.close();
  }

  // ---- CỔNG SINH VIÊN · MA TRẬN CHỌN CA (lịch CHƯA công bố) ----
  // Context riêng vì quy tắc loại trừ: đã công bố lịch thì khối đăng ký bị ẩn.
  {
    const { ctx, page } = await open({
      local: studentLocalUnpublished,
      session: {},
      testFlag: false
    });
    await page.goto(cap.base + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(1800);
    await cap.applyTheme(page);

    await step('nhập MSSV để hiện ma trận ca', async () => {
      await page.fill('#input-studentid', '2102001');
      await page.dispatchEvent('#input-studentid', 'input');
      await page.waitForTimeout(1200);
      await page.locator('#cb-T2_S').check({ force: true }).catch(() => {});
      await page.locator('#cb-T4_C').check({ force: true }).catch(() => {});
      await page.waitForTimeout(500);
      await cap.shot(page, 'student-02-mssv-matrix', device);
      if (device === 'mobile') {
        await cap.detail(page, 'student-matrix', device, '#section-student-registration');
        await cap.detail(page, 'student-matrix-grid', device, '#shift-matrix-container');
      }
    });

    await ctx.close();
  }

  // ---- MÀN ĐĂNG NHẬP QUẢN TRỊ ----
  {
    const { ctx, page } = await open({ local: {}, session: {}, testFlag: false });
    await page.goto(cap.base + '/admin.html', { waitUntil: 'load' });
    await page.waitForTimeout(2200);
    await cap.applyTheme(page);
    await cap.shot(page, 'admin-00-login', device);
    await ctx.close();
  }

  // ---- BẢNG ĐIỀU KHIỂN QUẢN TRỊ ----
  {
    const { ctx, page } = await open({
      local: adminLocal, session: fixtures.adminSession, claim: fixtures.pendingClaim
    });
    await page.goto(cap.base + '/admin.html', { waitUntil: 'load' });
    await page.waitForSelector('#admin-dashboard-container', { state: 'visible', timeout: 15000 });
    await page.waitForTimeout(2000);
    await cap.applyTheme(page);

    await cap.shot(page, 'admin-01-schedule-tab', device);
    await cap.detail(page, 'admin-header', device, '.app-header');
    if (device === 'desktop') {
      await cap.detail(page, 'admin-grid', device, '#admin-timetable-grid');
    } else {
      await cap.detail(page, 'admin-timetable-card', device, '.timetable-card');
    }

    await step('toàn cảnh 1 tháng', async () => {
      await page.click('#btn-view-master-month');
      await page.waitForTimeout(1200);
      await cap.shot(page, 'admin-02-master-month', device);
      if (device === 'mobile') {
        await cap.detail(page, 'admin-master-month', device, '#admin-master-month-container');
      }
      await page.click('#btn-view-single-week');
      await page.waitForTimeout(600);
    });

    await step('tab CTV', async () => {
      await page.click('#btn-tab-students');
      await page.waitForTimeout(1200);
      await cap.shot(page, 'admin-03-students-tab', device);
      await cap.detail(page, 'admin-student-table', device, '#table-students');
      if (device === 'mobile') {
        await cap.detail(page, 'admin-table-toolbar', device, '.table-toolbar');
      }
    });

    await step('hộp thoại sửa CTV', async () => {
      await page.locator('#admin-student-table-body button', { hasText: 'Sửa' }).first().click();
      await page.waitForTimeout(900);
      await cap.shot(page, 'admin-04-student-form-modal', device);
      await cap.closeModals(page);
    });

    await step('hộp thoại nhập danh sách', async () => {
      await page.click('#btn-open-import-modal');
      await page.waitForTimeout(800);
      await cap.shot(page, 'admin-05-import-modal', device);
      await cap.closeModals(page);
    });

    await step('tab sự kiện', async () => {
      await page.click('#btn-tab-events');
      await page.waitForTimeout(900);
      await cap.shot(page, 'admin-06-events-tab', device);
      await page.click('#btn-tab-schedule');
      await page.waitForTimeout(600);
    });

    const modals = [
      ['admin-07-backup-center', '#btn-open-backup-center'],
      ['admin-08-cloud-sync', '#btn-open-cloud-sync'],
      ['admin-09-audit-log', '#btn-open-audit-log'],
      ['admin-10-payroll', '#btn-hero-view-payroll'],
      ['admin-11-excel-export', '#btn-open-excel-modal'],
      ['admin-12-swap-mgmt', '#btn-open-swap-mgmt'],
      ['admin-13-user-mgmt', '#btn-open-user-mgmt']
    ];
    for (const [name, trigger] of modals) {
      await step(name, async () => {
        await page.click(trigger);
        await page.waitForTimeout(1100);
        await cap.shot(page, name, device);
        await cap.closeModals(page);
      });
    }

    // Cặp ảnh chế độ tối nằm trong bộ tên của _current, nên lượt "both" và
    // "light" vẫn phải chụp nó ở chế độ tối (riêng "light" thì bỏ hẳn).
    if (!cap.forceDark) {
      await step('chế độ tối ở tab lịch', async () => {
        await page.click('#btn-theme-dark');
        await page.waitForTimeout(1000);
        await cap.shot(page, 'admin-14-schedule-dark', device);
        await page.click('#btn-theme-light');
        await page.waitForTimeout(500);
      });
    } else {
      await cap.shot(page, 'admin-14-schedule-dark', device);
    }

    const metrics = await page.evaluate(() => ({
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      inlineStyleCount: document.querySelectorAll('[style]').length
    }));
    cap.log.push(`${device} metrics ${JSON.stringify(metrics)}`);

    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// 4b. Kịch bản chụp BẢN IN (--print, bước S7 / A12)
// ---------------------------------------------------------------------------
/**
 * Bản in không phụ thuộc bề rộng màn hình, nên lượt này chỉ dùng một viewport
 * (1440×900) và thay vào đó đi hết hai trục thật của KC6: trang (sinh viên /
 * quản trị) × theme (sáng / tối).
 *
 * Ghi HAI dạng cho mỗi tổ hợp:
 *   • `.pdf` từ page.pdf() — đúng thứ máy in nhận, có `@page` và ngắt trang;
 *   • `.png` từ screenshot sau `emulateMedia({ media: 'print' })` — để xem
 *     nhanh bằng mắt mà không phải mở PDF.
 *
 * Trang sinh viên: khối in cũ đặt `body * { visibility: hidden }` rồi chỉ mở
 * lại #personal-duty-card-print-area — phần tử của thẻ CTV đã bị GỠ ở GĐ5.
 * Khối in 11 (css/style.css) mở lại hiển thị cho #section-student-timetable,
 * nên bản in nay LÀ bảng lịch tuần đang xem và không bao giờ được trắng nữa.
 * Vẫn tra cứu MSSV trước khi chụp để ảnh có cả phần tô đỏ in ra bằng viền+chữ.
 */
async function runPrint(browser, cap) {
  const viewport = VIEWPORTS.desktop;
  const studentLocal = { ...fixtures.studentLocal, ts_scheduler_reg_config: REG_CONFIG };
  const adminLocal = { ...fixtures.adminLocal, ts_scheduler_reg_config: REG_CONFIG };

  for (const theme of ['light', 'dark']) {
    const dark = theme === 'dark';

    // ---- CỔNG SINH VIÊN: thẻ lịch trực cá nhân ----
    {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on('pageerror', e => cap.log.push(`print student ${theme} pageerror: ${e.message}`));
      await cap.blockExternal(page);
      await cap.seed(page, { local: studentLocal, session: {}, testFlag: false });
      await page.goto(cap.base + '/index.html', { waitUntil: 'load' });
      await page.waitForTimeout(1800);
      if (dark) {
        await page.evaluate(() => {
          document.documentElement.setAttribute('data-theme', 'dark');
          try { localStorage.setItem('ts_scheduler_theme', 'dark'); } catch (e) { /* ignore */ }
        });
        await page.waitForTimeout(400);
      }
      try {
        await page.fill('#input-lookup-mssv', '2102001');
        await page.click('#btn-lookup');
        await page.waitForTimeout(900);
      } catch (err) {
        cap.log.push(`print student ${theme}: không tra cứu được MSSV (${err.message})`);
      }
      await cap.printShot(page, `print-student-${theme}`);
      await ctx.close();
    }

    // ---- TRANG QUẢN TRỊ: lịch tuần ----
    {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on('pageerror', e => cap.log.push(`print admin ${theme} pageerror: ${e.message}`));
      await cap.blockExternal(page);
      await cap.seed(page, {
        local: adminLocal, session: fixtures.adminSession, claim: fixtures.pendingClaim
      });
      await page.goto(cap.base + '/admin.html', { waitUntil: 'load' });
      await page.waitForSelector('#admin-dashboard-container', { state: 'visible', timeout: 15000 });
      await page.waitForTimeout(2000);
      if (dark) {
        await page.evaluate(() => {
          document.documentElement.setAttribute('data-theme', 'dark');
          try { localStorage.setItem('ts_scheduler_theme', 'dark'); } catch (e) { /* ignore */ }
        });
        await page.waitForTimeout(400);
      }
      await cap.closeModals(page);
      await cap.printShot(page, `print-admin-week-${theme}`);

      // Toàn cảnh 1 tháng: ngắt trang theo tuần (A12).
      try {
        await page.click('#btn-view-master-month');
        await page.waitForTimeout(1200);
        await cap.printShot(page, `print-admin-master-${theme}`);
      } catch (err) {
        cap.log.push(`print admin ${theme}: không mở được toàn cảnh tháng (${err.message})`);
      }
      await ctx.close();
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Điều phối
// ---------------------------------------------------------------------------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const port = args.port || await findFreePort();
  if (port === FORBIDDEN_PORT) {
    throw new Error(`Hệ điều hành cấp đúng cổng ${FORBIDDEN_PORT}. Chạy lại để lấy cổng khác.`);
  }
  console.log(`▶ Server test cục bộ ở cổng ${port} (không dùng ${FORBIDDEN_PORT})`);
  const { child, firstBody } = await startServer(port);
  try {
    assertServedTreeMatchesDisk(firstBody);
    console.log('▶ Đã xác nhận server phục vụ đúng cây mã nguồn trên đĩa');

    const base = `http://127.0.0.1:${port}`;
    const labelDir = path.join(ROOT, 'design-preview', '_after', args.label);
    const outDir = args.print
      ? path.join(labelDir, 'print')
      : (args.theme === 'dark' ? path.join(labelDir, 'dark') : labelDir);
    fs.mkdirSync(outDir, { recursive: true });
    console.log(`▶ Ảnh ghi vào ${outDir}`);

    const cap = new Capturer({
      outDir,
      base,
      only: args.theme === 'light' ? args.only.concat() : args.only,
      forceDark: args.theme === 'dark'
    });
    if (args.theme === 'light') {
      const original = cap.wants.bind(cap);
      cap.wants = (name) => !name.includes('schedule-dark') && original(name);
    }

    const browser = await chromium.launch({ headless: true });
    try {
      if (args.print) {
        console.log('\n=== bản in (media: print) · sinh viên + quản trị · sáng + tối ===');
        await runPrint(browser, cap);
      } else {
        const devices = args.device === 'both' ? ['desktop', 'mobile'] : [args.device];
        for (const device of devices) {
          console.log(`\n=== ${device} (${VIEWPORTS[device].width}×${VIEWPORTS[device].height}) ===`);
          await runDevice(browser, cap, device);
        }
      }
    } finally {
      await browser.close();
    }

    console.log(`\n▶ Đã ghi ${cap.written.length} ảnh, bỏ qua ${cap.skipped} (do --only/--theme)`);
    if (cap.log.length) {
      console.log('▶ Ghi chú:');
      cap.log.forEach(l => console.log('   • ' + l));
    }

    // So bộ tên với _current để không âm thầm thiếu màn nào.
    const currentDir = path.join(ROOT, 'design-preview', '_current');
    if (!args.print && !args.only.length && args.device === 'both' && args.theme !== 'dark' && fs.existsSync(currentDir)) {
      const expected = fs.readdirSync(currentDir).filter(f => f.endsWith('.png')).sort();
      const got = new Set(cap.written);
      const missing = expected.filter(f => !got.has(f) && !(args.theme === 'light' && f.includes('schedule-dark')));
      const extra = cap.written.filter(f => !expected.includes(f)).sort();
      console.log(`▶ So với _current (${expected.length} ảnh): thiếu ${missing.length}, lạ ${extra.length}`);
      if (missing.length) console.log('   thiếu: ' + missing.join(', '));
      if (extra.length) console.log('   lạ:    ' + extra.join(', '));
    }
  } finally {
    child.kill();
  }
}

main().catch(err => {
  console.error('\n✗ ' + err.message);
  process.exit(1);
});
