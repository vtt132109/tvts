/**
 * ==============================================================================
 * SCRIPT: AUDIT GIAO DIỆN (bước 0.4 của kế hoạch thiết kế lại giao diện)
 * ==============================================================================
 * Chạy:
 *   node scripts/ui_audit.js --label baseline
 *   node scripts/ui_audit.js --label baseline --inline
 *
 * Cờ:
 *   --label <mã>   Thư mục đích design-preview/_after/<mã>/audit.json (bắt buộc)
 *   --theme light|dark|both   Mặc định both.
 *   --port <số>    Ép cổng server test. Không bao giờ nhận 8137 (lý do như
 *                  scripts/ui_capture.js).
 *   --inline       In thêm bảng kiểm kê style inline kèm cột phân nhóm A/B/C
 *                  theo §3.8 của kế hoạch.
 *   --forced-colors  Chạy thêm một lượt với `forcedColors: 'active'` và đếm
 *                  các bề mặt KHÔNG còn ranh giới nhìn thấy (viền / outline /
 *                  box-shadow). Bắt buộc sau lô 2.7d: bề mặt tonal M3 bỏ bóng
 *                  và để `border-color: transparent`, mà chế độ màu cưỡng bức
 *                  giữ nguyên `transparent` là trong suốt.
 *
 * ĐO NHỮNG GÌ
 *   1. Tương phản WCAG 2.x cho MỌI nút văn bản đang hiển thị, KHÔNG gộp trùng.
 *      Nền thật được ghép qua các lớp tổ tiên bán trong suốt (alpha blending),
 *      nên một dải màu đặt trên `--bg-tint` không còn "đạt" một cách giả tạo.
 *   2. Cuộn ngang ở 320 / 360 / 390 / 768 / 820 / 1023 / 1024 / 1440.
 *      Với trang quản trị, đo ở CẢ BA chế độ xem: từng tuần, toàn cảnh "Cuộn
 *      Ngang", toàn cảnh "Xếp Dọc" (dải 769–1023 là chỗ dễ sót nhất).
 *   3. Chữ nhỏ hơn 12px.
 *   4. Điểm chạm nhỏ hơn 44px khi giả lập `hasTouch`.
 *   5. Control thiếu tên truy cập.
 *   6. Số nút văn bản có chứa emoji.
 *   7. Lỗi console và lỗi trang.
 *
 * Dữ liệu: fixtures giả trong tests/e2e/fixtures.js. Mọi request ra ngoài
 * 127.0.0.1 đều bị chặn.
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

const WIDTHS = [320, 360, 390, 768, 820, 1023, 1024, 1440];

const REG_CONFIG = JSON.stringify({
  mode: 'always_open',
  startTime: '2026-10-01T00:00',
  endTime: '2026-11-30T23:59',
  closedNotice: 'Cổng đăng ký ca trực tạm khóa để ban điều hành chốt danh sách xếp lịch.',
  publishSchedule: true
});

/**
 * Cùng cấu hình nhưng lịch CHƯA công bố, để còn đo được ma trận chọn ca rảnh.
 *
 * Công bố lịch và đăng ký ca rảnh LOẠI TRỪ NHAU (js/student.js), nên với
 * REG_CONFIG ở trên khối #section-student-registration bị ẩn và audit không
 * còn thấy ma trận ca — toàn bộ chữ nhỏ / điểm chạm / tương phản trong đó sẽ
 * tự nhiên "về 0" mà không ai sửa gì. Lượt thứ ba dưới đây đo đúng phần đó.
 */
const REG_CONFIG_UNPUBLISHED = JSON.stringify({
  mode: 'always_open',
  startTime: '2026-10-01T00:00',
  endTime: '2026-11-30T23:59',
  closedNotice: 'Cổng đăng ký ca trực tạm khóa để ban điều hành chốt danh sách xếp lịch.',
  publishSchedule: false
});

// ---------------------------------------------------------------------------
// 1. Tham số
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const out = { label: '', theme: 'both', port: 0, inline: false, forcedColors: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--label') { out.label = String(next || ''); i++; }
    else if (arg === '--theme') { out.theme = String(next || '').toLowerCase(); i++; }
    else if (arg === '--port') { out.port = Number(next); i++; }
    else if (arg === '--inline') { out.inline = true; }
    else if (arg === '--forced-colors') { out.forcedColors = true; }
    else throw new Error(`Cờ không hiểu: ${arg}`);
  }
  if (!out.label && out.forcedColors) out.label = 'forced-colors';
  if (!out.label) throw new Error('Thiếu --label <mã bước>. Ví dụ: --label baseline');
  if (!/^[A-Za-z0-9._-]+$/.test(out.label)) throw new Error('--label chỉ nhận chữ, số, dấu . _ -');
  if (!['both', 'light', 'dark'].includes(out.theme)) throw new Error('--theme chỉ nhận both | light | dark');
  if (out.port === FORBIDDEN_PORT) throw new Error(`Không bao giờ dùng cổng ${FORBIDDEN_PORT}.`);
  return out;
}

// ---------------------------------------------------------------------------
// 2. Server test (giống ui_capture.js: cổng riêng + xác minh cây mã nguồn)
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
      // Như scripts/ui_capture.js: thiếu setEncoding thì ký tự UTF-8 nhiều byte
      // bị cắt ngang ranh giới chunk sẽ thành U+FFFD, làm lệch số byte đo được.
      res.setEncoding('utf8');
      let body = '';
      res.on('data', c => { body += c; });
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
  child.on('exit', (code) => { exited = code; });

  const deadline = Date.now() + 10000;
  for (;;) {
    if (exited !== null) throw new Error(`Server test thoát sớm (code ${exited}). stderr:\n${stderr.trim() || '(rỗng)'}`);
    if (/EADDRINUSE/.test(stderr)) throw new Error(`Cổng ${port} đã bị chiếm (EADDRINUSE). Dừng lại.`);
    try {
      const res = await httpGet(`http://127.0.0.1:${port}/admin.html`);
      if (res.status === 200) return { child, firstBody: res.body };
    } catch (err) { /* chưa nghe */ }
    if (Date.now() > deadline) { child.kill(); throw new Error(`Server test không lên sau 10s ở cổng ${port}.`); }
    await new Promise(r => setTimeout(r, 150));
  }
}

function assertServedTreeMatchesDisk(servedBody) {
  const onDisk = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  const tokenOf = (html) => (/<script\s+src="js\/admin\.js\?v=([^"]+)"/.exec(html) || [])[1] || null;
  if (tokenOf(servedBody) !== tokenOf(onDisk)) {
    throw new Error('Server đang phục vụ cây mã nguồn KHÁC (token ?v= lệch). Dừng, không đo.');
  }
}

// ---------------------------------------------------------------------------
// 3. Bộ đo chạy trong trang
// ---------------------------------------------------------------------------
/* eslint-disable */
const IN_PAGE_AUDIT = function () {
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;

  function parseColor(str) {
    const m = /rgba?\(([^)]+)\)/.exec(str || '');
    if (!m) return null;
    const parts = m[1].split(',').map(s => parseFloat(s.trim()));
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  }

  function over(fg, bg) {
    const a = fg.a + bg.a * (1 - fg.a);
    if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
    return {
      r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
      g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
      b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
      a: a
    };
  }

  /** Ghép nền thật qua mọi lớp tổ tiên bán trong suốt, kết thúc ở màu trang. */
  function effectiveBackground(el) {
    const stack = [];
    let node = el;
    let hasImage = false;
    while (node && node.nodeType === 1) {
      const cs = getComputedStyle(node);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') hasImage = true;
      const c = parseColor(cs.backgroundColor);
      if (c && c.a > 0) {
        stack.push(c);
        if (c.a >= 1) break;
      }
      node = node.parentElement;
    }
    let acc = { r: 255, g: 255, b: 255, a: 1 };
    const docBg = parseColor(getComputedStyle(document.documentElement).backgroundColor);
    if (docBg && docBg.a >= 1) acc = docBg;
    for (let i = stack.length - 1; i >= 0; i--) acc = over(stack[i], acc);
    return { color: acc, hasImage: hasImage };
  }

  function luminance(c) {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }

  function ratio(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  function visible(el) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function describe(el) {
    const id = el.id ? '#' + el.id : '';
    const cls = (el.className && typeof el.className === 'string')
      ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    return el.tagName.toLowerCase() + id + cls;
  }

  function accessibleName(el) {
    const label = el.getAttribute('aria-label');
    if (label && label.trim()) return label.trim();
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const t = labelledBy.split(/\s+/).map(id => (document.getElementById(id) || {}).textContent || '').join(' ');
      if (t.trim()) return t.trim();
    }
    if (el.id) {
      const lab = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lab && lab.textContent.trim()) return lab.textContent.trim();
    }
    const closestLabel = el.closest('label');
    if (closestLabel && closestLabel.textContent.trim()) return closestLabel.textContent.trim();
    const title = el.getAttribute('title');
    if (title && title.trim()) return title.trim();
    const alt = el.getAttribute('alt');
    if (alt && alt.trim()) return alt.trim();
    const text = (el.textContent || '').trim();
    return text;
  }

  // --- 1 + 3: tương phản và cỡ chữ, trên TỪNG nút văn bản -------------------
  const contrast = [];
  const contrastUnknown = [];
  const tinyText = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
  let textNode;
  let textNodeCount = 0;
  while ((textNode = walker.nextNode())) {
    const raw = textNode.nodeValue;
    if (!raw || !raw.trim()) continue;
    const el = textNode.parentElement;
    if (!el) continue;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TITLE' || tag === 'NOSCRIPT') continue;
    if (!visible(el)) continue;
    textNodeCount++;

    const cs = getComputedStyle(el);
    const fontSize = parseFloat(cs.fontSize);
    const weight = parseInt(cs.fontWeight, 10) || 400;
    if (fontSize < 12) {
      tinyText.push({ selector: describe(el), fontSize: Math.round(fontSize * 100) / 100, text: raw.trim().slice(0, 50) });
    }

    const fg = parseColor(cs.color);
    if (!fg) continue;
    const bgInfo = effectiveBackground(el);
    const composed = fg.a < 1 ? over(fg, bgInfo.color) : fg;
    const value = ratio(composed, bgInfo.color);
    const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
    const required = large ? 3 : 4.5;
    if (value + 0.005 < required) {
      const row = {
        selector: describe(el),
        text: raw.trim().slice(0, 50),
        fontSize: Math.round(fontSize * 100) / 100,
        weight: weight,
        color: cs.color,
        background: 'rgb(' + [bgInfo.color.r, bgInfo.color.g, bgInfo.color.b].map(Math.round).join(',') + ')',
        backgroundHasImage: bgInfo.hasImage,
        ratio: Math.round(value * 100) / 100,
        required: required
      };
      // Nền là gradient/ảnh: `backgroundColor` trong suốt nên tỷ lệ tính ra
      // vô nghĩa (chữ trắng trên nút gradient sẽ ra 1:1). Tách riêng để không
      // làm nhiễu danh sách lỗi thật — vẫn phải soi mắt.
      if (bgInfo.hasImage) contrastUnknown.push(row);
      else contrast.push(row);
    }
  }

  // --- 4 + 5 + 6: control -------------------------------------------------
  const CONTROL_SELECTOR = 'button, a[href], input, select, textarea, [role="button"], [role="tab"], [tabindex]:not([tabindex="-1"])';
  const smallTargets = [];
  const missingName = [];
  let emojiButtons = 0;
  let controlCount = 0;
  document.querySelectorAll(CONTROL_SELECTOR).forEach(el => {
    if (!visible(el)) return;
    controlCount++;
    const r = el.getBoundingClientRect();
    const min = Math.min(r.width, r.height);
    if (min < 44) {
      smallTargets.push({
        selector: describe(el),
        width: Math.round(r.width),
        height: Math.round(r.height),
        text: (el.textContent || '').trim().slice(0, 40)
      });
    }
    const name = accessibleName(el);
    if (!name) missingName.push({ selector: describe(el), html: el.outerHTML.slice(0, 120) });
    const text = (el.textContent || '').trim();
    if (text && EMOJI.test(text)) emojiButtons++;
  });

  return {
    textNodeCount: textNodeCount,
    controlCount: controlCount,
    contrastFailures: contrast,
    contrastUnknownBackground: contrastUnknown,
    tinyText: tinyText,
    smallTargets: smallTargets,
    missingAccessibleName: missingName,
    emojiTextControls: emojiButtons,
    overflow: {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflowing: document.documentElement.scrollWidth > window.innerWidth + 1
    }
  };
};
/* eslint-enable */

// ---------------------------------------------------------------------------
// 4. Chạy audit cho một trang / một theme
// ---------------------------------------------------------------------------
async function openPage(browser, base, { viewport, local, session, testFlag, hasTouch, forcedColors }) {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    hasTouch: !!hasTouch,
    ...(forcedColors ? { forcedColors: 'active' } : {})
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200)); });
  page.on('pageerror', err => consoleErrors.push('pageerror: ' + err.message.slice(0, 200)));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    return route.abort();
  });
  await page.addInitScript(({ local, session, testFlag }) => {
    if (testFlag) window.__TVTS_AUTH_TEST__ = true;
    if (sessionStorage.getItem('tvts_e2e_seeded') === '1') return;
    Object.entries(local || {}).forEach(([k, v]) => localStorage.setItem(k, v));
    Object.entries(session || {}).forEach(([k, v]) => sessionStorage.setItem(k, v));
    sessionStorage.setItem('tvts_e2e_seeded', '1');
  }, { local, session, testFlag });
  return { ctx, page, consoleErrors };
}

async function setTheme(page, theme) {
  await page.evaluate(t => {
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, theme);
  await page.waitForTimeout(300);
}

/** Ba chế độ xem của trang quản trị, để không bỏ sót dải 769–1023. */
async function adminViewModes(page) {
  return [
    {
      name: 'single-week',
      apply: async () => {
        await page.click('#btn-view-single-week').catch(() => {});
        await page.waitForTimeout(500);
      }
    },
    {
      name: 'master-month-horizontal',
      apply: async () => {
        await page.click('#btn-view-master-month').catch(() => {});
        await page.waitForTimeout(600);
        const btn = page.locator('#btn-layout-horizontal');
        if (await btn.count() && await btn.isVisible().catch(() => false)) {
          await btn.click().catch(() => {});
        } else {
          await page.evaluate(() => {
            const c = document.getElementById('admin-master-month-container');
            if (c) { c.classList.remove('layout-vertical'); c.classList.add('layout-horizontal'); }
          });
        }
        await page.waitForTimeout(600);
      }
    },
    {
      name: 'master-month-vertical',
      apply: async () => {
        await page.click('#btn-view-master-month').catch(() => {});
        await page.waitForTimeout(400);
        const btn = page.locator('#btn-layout-vertical');
        if (await btn.count() && await btn.isVisible().catch(() => false)) {
          await btn.click().catch(() => {});
        } else {
          await page.evaluate(() => {
            const c = document.getElementById('admin-master-month-container');
            if (c) { c.classList.remove('layout-horizontal'); c.classList.add('layout-vertical'); }
          });
        }
        await page.waitForTimeout(600);
      }
    }
  ];
}

async function auditPage(browser, base, pageSpec, theme) {
  const result = {
    page: pageSpec.label || pageSpec.file,
    theme: theme,
    overflow: [],
    contrastFailures: [],
    contrastUnknownBackground: [],
    tinyText: [],
    smallTargets: [],
    missingAccessibleName: [],
    emojiTextControls: 0,
    consoleErrors: []
  };

  // --- lượt chính: 1440px, không chạm, đo tương phản / chữ nhỏ / tên truy cập
  {
    const { ctx, page, consoleErrors } = await openPage(browser, base, {
      viewport: { width: 1440, height: 900 },
      local: pageSpec.local,
      session: pageSpec.session,
      testFlag: pageSpec.testFlag
    });
    await page.goto(base + pageSpec.file, { waitUntil: 'load' });
    if (pageSpec.ready) await page.waitForSelector(pageSpec.ready, { state: 'visible', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1800);
    await setTheme(page, theme);
    const data = await page.evaluate(IN_PAGE_AUDIT);
    result.contrastFailures = data.contrastFailures;
    result.contrastUnknownBackground = data.contrastUnknownBackground;
    result.tinyText = data.tinyText;
    result.missingAccessibleName = data.missingAccessibleName;
    result.emojiTextControls = data.emojiTextControls;
    result.textNodeCount = data.textNodeCount;
    result.controlCount = data.controlCount;
    result.consoleErrors = consoleErrors.slice();
    // Request ra ngoài bị CHÍNH script này chặn (Firebase, Google Fonts) cũng
    // hiện ra là lỗi console. Tách ra để con số "lỗi thật" không bị thổi phồng.
    result.consoleErrorsReal = result.consoleErrors.filter(m => !/net::ERR_FAILED|ERR_BLOCKED_BY_CLIENT/.test(m));
    await ctx.close();
  }

  // --- điểm chạm: cùng 390px nhưng giả lập hasTouch
  {
    const { ctx, page } = await openPage(browser, base, {
      viewport: { width: 390, height: 844 },
      local: pageSpec.local,
      session: pageSpec.session,
      testFlag: pageSpec.testFlag,
      hasTouch: true
    });
    await page.goto(base + pageSpec.file, { waitUntil: 'load' });
    if (pageSpec.ready) await page.waitForSelector(pageSpec.ready, { state: 'visible', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await setTheme(page, theme);
    const data = await page.evaluate(IN_PAGE_AUDIT);
    result.smallTargets = data.smallTargets;
    await ctx.close();
  }

  // --- cuộn ngang ở từng bề rộng (admin: cả ba chế độ xem)
  for (const width of WIDTHS) {
    const { ctx, page } = await openPage(browser, base, {
      viewport: { width, height: 900 },
      local: pageSpec.local,
      session: pageSpec.session,
      testFlag: pageSpec.testFlag
    });
    await page.goto(base + pageSpec.file, { waitUntil: 'load' });
    if (pageSpec.ready) await page.waitForSelector(pageSpec.ready, { state: 'visible', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await setTheme(page, theme);

    const modes = pageSpec.isAdmin ? await adminViewModes(page) : [{ name: 'default', apply: async () => {} }];
    for (const mode of modes) {
      await mode.apply();
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));
      result.overflow.push({
        width: width,
        view: mode.name,
        scrollWidth: metrics.scrollWidth,
        innerWidth: metrics.innerWidth,
        overflowBy: Math.max(0, metrics.scrollWidth - metrics.innerWidth),
        overflowing: metrics.scrollWidth > metrics.innerWidth + 1
      });
    }
    await ctx.close();
  }

  return result;
}

// ---------------------------------------------------------------------------
// 4b. Chế độ màu cưỡng bức (--forced-colors)
// ---------------------------------------------------------------------------
/* Bề mặt tonal của M3 bỏ bóng và để `border-color: transparent`. Ở chế độ màu
   cưỡng bức, `transparent` được GIỮ NGUYÊN là trong suốt và nền bị ép về
   Canvas, nên thẻ có thể mất hẳn ranh giới. Hàm này đo đúng một việc: mỗi bề
   mặt đang hiển thị có còn ranh giới nhìn thấy được hay không — viền, outline,
   hoặc box-shadow. */
const SURFACE_SELECTORS = [
  '.card', '.summary-card', '.admin-config-panel', '.personal-duty-card',
  '.backup-stat-card', '.payroll-stat-card', '.personal-shift-card',
  '.mode-radio-card', '.swap-type-card', '.reg-status-banner', '.hero-cluster',
  '.app-footer', '.auth-error-box', '.matrix-gate-notice',
  '.admin-blank-month-notice', '.mssv-detected-card',
  '#schedule-coverage-summary', '#student-schedule-pending-notice'
];

/* eslint-disable */
const IN_PAGE_FORCED_COLORS = (selectors) => {
  const isNone = v => !v || v === 'none' || v === 'transparent' ||
    /^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(v.replace(/\s+/g, ' '));
  const sides = ['Top', 'Right', 'Bottom', 'Left'];
  const rows = [];
  selectors.forEach(sel => {
    let nodes = [];
    try { nodes = Array.from(document.querySelectorAll(sel)); } catch (e) { return; }
    let shown = 0;
    let borderless = 0;
    const samples = [];
    nodes.forEach(el => {
      const box = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      if (box.width < 2 || box.height < 2) return;
      shown++;
      const hasBorder = sides.some(s =>
        parseFloat(cs['border' + s + 'Width']) > 0 && !isNone(cs['border' + s + 'Color']));
      const hasOutline = parseFloat(cs.outlineWidth) > 0 && !isNone(cs.outlineColor);
      const hasShadow = !isNone(cs.boxShadow);
      if (!hasBorder && !hasOutline && !hasShadow) {
        borderless++;
        if (samples.length < 3) {
          samples.push({
            id: el.id || '',
            className: String(el.className || '').slice(0, 80),
            borderTop: cs.borderTopWidth + ' ' + cs.borderTopColor
          });
        }
      }
    });
    if (shown) rows.push({ selector: sel, shown: shown, withoutBoundary: borderless, samples: samples });
  });
  return rows;
};
/* eslint-enable */

async function auditForcedColors(browser, base, pageSpec, theme) {
  const { ctx, page } = await openPage(browser, base, {
    viewport: { width: 1440, height: 900 },
    local: pageSpec.local,
    session: pageSpec.session,
    testFlag: pageSpec.testFlag,
    forcedColors: true
  });
  await page.goto(base + pageSpec.file, { waitUntil: 'load' });
  if (pageSpec.ready) await page.waitForSelector(pageSpec.ready, { state: 'visible', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await setTheme(page, theme);
  const rows = await page.evaluate(IN_PAGE_FORCED_COLORS, SURFACE_SELECTORS);
  await ctx.close();
  return {
    page: pageSpec.label || pageSpec.file,
    theme: theme,
    surfaces: rows,
    surfacesWithoutBoundary: rows.reduce((n, r) => n + r.withoutBoundary, 0)
  };
}

// ---------------------------------------------------------------------------
// 5. Kiểm kê style inline (§3.8)
// ---------------------------------------------------------------------------
function inlineInventory() {
  const files = ['admin.html', 'index.html', 'js/admin.js', 'js/student.js'];
  const rows = [];
  files.forEach(file => {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const lines = text.split(/\r?\n/);
    const isJs = file.endsWith('.js');
    let a = 0;
    let b = 0;
    let c = 0;
    lines.forEach((line, idx) => {
      const matches = line.match(/style="([^"]*)"/g) || [];
      matches.forEach(raw => {
        const body = raw.slice(7, -1);
        // Nhóm A: JS đọc/ghi `display` — KHÔNG BAO GIỜ đổi (§3.8).
        if (/(^|;)\s*display\s*:/.test(body)) { a++; return; }
        if (isJs) { c++; return; }
        b++;
      });
      if (matches.length && process.env.UI_AUDIT_VERBOSE) {
        console.log(`    ${file}:${idx + 1} (${matches.length})`);
      }
    });
    rows.push({ file, total: a + b + c, A_behaviour: a, B_html_presentation: b, C_js_template: c });
  });
  return rows;
}

// ---------------------------------------------------------------------------
// 6. Điều phối
// ---------------------------------------------------------------------------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const port = args.port || await findFreePort();
  if (port === FORBIDDEN_PORT) throw new Error(`Hệ điều hành cấp đúng cổng ${FORBIDDEN_PORT}. Chạy lại.`);
  console.log(`▶ Server test cục bộ ở cổng ${port}`);
  const { child, firstBody } = await startServer(port);
  try {
    assertServedTreeMatchesDisk(firstBody);
    const base = `http://127.0.0.1:${port}`;
    const outDir = path.join(ROOT, 'design-preview', '_after', args.label);
    fs.mkdirSync(outDir, { recursive: true });

    const pages = [
      {
        file: '/index.html',
        isAdmin: false,
        ready: 'h1',
        testFlag: false,
        session: {},
        local: { ...fixtures.studentLocal, ts_scheduler_reg_config: REG_CONFIG }
      },
      {
        file: '/admin.html',
        isAdmin: true,
        ready: '#admin-dashboard-container',
        testFlag: true,
        session: fixtures.adminSession,
        local: { ...fixtures.adminLocal, ts_scheduler_reg_config: REG_CONFIG }
      },
      {
        // Lượt thứ ba: cùng trang sinh viên nhưng lịch chưa công bố, nên khối
        // #section-student-registration (ma trận chọn ca) hiện ra và được đo.
        file: '/index.html',
        label: '/index.html (chưa công bố lịch)',
        isAdmin: false,
        ready: 'h1',
        testFlag: false,
        session: {},
        local: { ...fixtures.studentLocal, ts_scheduler_reg_config: REG_CONFIG_UNPUBLISHED }
      }
    ];
    const themes = args.theme === 'both' ? ['light', 'dark'] : [args.theme];

    const browser = await chromium.launch({ headless: true });
    const results = [];
    const forcedColorsResults = [];
    try {
      for (const theme of themes) {
        for (const spec of pages) {
          console.log(`\n=== ${spec.label || spec.file} · ${theme} ===`);
          const r = await auditPage(browser, base, spec, theme);
          results.push(r);
          const overflowing = r.overflow.filter(o => o.overflowing);
          console.log(`  tương phản AA không đạt: ${r.contrastFailures.length} (+${r.contrastUnknownBackground.length} nền gradient, phải soi mắt)`);
          console.log(`  chữ < 12px:              ${r.tinyText.length}`);
          console.log(`  điểm chạm < 44px:        ${r.smallTargets.length}`);
          console.log(`  thiếu tên truy cập:      ${r.missingAccessibleName.length}`);
          console.log(`  nút văn bản có emoji:    ${r.emojiTextControls}`);
          console.log(`  lỗi console:             ${r.consoleErrorsReal.length} thật / ${r.consoleErrors.length} kể cả request bị chặn`);
          console.log(`  cuộn ngang:              ${overflowing.length}/${r.overflow.length} tổ hợp`);
          overflowing.forEach(o => console.log(`     • ${o.width}px · ${o.view}: dư ${o.overflowBy}px`));
        }
      }
      if (args.forcedColors) {
        console.log('\n=== forced-colors: active (ranh giới của bề mặt không viền) ===');
        for (const theme of themes) {
          for (const spec of pages) {
            const fc = await auditForcedColors(browser, base, spec, theme);
            forcedColorsResults.push(fc);
            console.log(`  ${fc.page} · ${theme}: ${fc.surfacesWithoutBoundary} bề mặt KHÔNG còn ranh giới`);
            fc.surfaces
              .filter(r => r.withoutBoundary > 0)
              .forEach(r => console.log(`     • ${r.selector}: ${r.withoutBoundary}/${r.shown}`));
          }
        }
      }
    } finally {
      await browser.close();
    }

    const report = {
      generatedAt: new Date().toISOString(),
      label: args.label,
      widths: WIDTHS,
      summary: results.map(r => ({
        page: r.page,
        theme: r.theme,
        contrastFailures: r.contrastFailures.length,
        contrastUnknownBackground: r.contrastUnknownBackground.length,
        tinyText: r.tinyText.length,
        smallTargets: r.smallTargets.length,
        missingAccessibleName: r.missingAccessibleName.length,
        emojiTextControls: r.emojiTextControls,
        consoleErrors: r.consoleErrorsReal.length,
        consoleErrorsIncludingBlocked: r.consoleErrors.length,
        overflowCombos: r.overflow.filter(o => o.overflowing).length
      })),
      results: results
    };
    if (args.inline) report.inlineInventory = inlineInventory();
    if (args.forcedColors) report.forcedColors = forcedColorsResults;

    const outFile = path.join(outDir, 'audit.json');
    fs.writeFileSync(outFile, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\n▶ Đã ghi ${outFile}`);

    if (args.inline) {
      console.log('\n▶ Kiểm kê style inline (§3.8)');
      console.log('   file                 tổng    A hành vi   B trình bày HTML   C template JS');
      report.inlineInventory.forEach(r => {
        console.log(`   ${r.file.padEnd(20)} ${String(r.total).padStart(4)}    ${String(r.A_behaviour).padStart(8)}   ${String(r.B_html_presentation).padStart(16)}   ${String(r.C_js_template).padStart(13)}`);
      });
    }
  } finally {
    child.kill();
  }
}

main().catch(err => {
  console.error('\n✗ ' + err.message);
  process.exit(1);
});
