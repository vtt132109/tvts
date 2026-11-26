/**
 * ============================================================================
 * AUTOMATED TEST SUITE: #16 — TIỆN ÍCH DÙNG CHUNG (js/common.js)
 * ============================================================================
 * Bảo vệ việc tách module:
 * 1. formatVNDateTime / getRemainingText chỉ còn MỘT định nghĩa.
 * 2. Hành vi của chúng đúng như bản cũ (không đổi định dạng hiển thị).
 * 3. escapeHtml vẫn nằm trong từng file (bộ test XSS đọc trực tiếp thân hàm)
 *    — nhưng phải GIỐNG HỆT NHAU giữa hai cổng.
 * 4. Thứ tự nạp script trong HTML đúng.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

// 1. Môi trường tối thiểu ----------------------------------------------------
global.window = global.window || {};
eval(fs.readFileSync(path.resolve(__dirname, '../js/common.js'), 'utf8'));

const CU = global.window.CommonUtils;
assert.ok(CU, 'js/common.js phải export window.CommonUtils');

const adminSrc = fs.readFileSync(path.resolve(__dirname, '../js/admin.js'), 'utf8');
const studentSrc = fs.readFileSync(path.resolve(__dirname, '../js/student.js'), 'utf8');
const adminHtml = fs.readFileSync(path.resolve(__dirname, '../admin.html'), 'utf8');
const indexHtml = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
const styleCss = fs.readFileSync(path.resolve(__dirname, '../css/style.css'), 'utf8');

// 2. Test runner ------------------------------------------------------------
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

/** Chạy fn với Date.now() bị đóng băng để kết quả không lệch theo thời gian thực. */
function withFrozenNow(frozenMs, fn) {
  const original = Date.now;
  Date.now = () => frozenMs;
  try {
    return fn();
  } finally {
    Date.now = original;
  }
}

/** Lấy thân hàm `function <name>(...) { ... }` trong mã nguồn. */
function extractFunction(src, name) {
  const pattern = new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`);
  const match = pattern.exec(src);
  return match ? match[0] : null;
}

console.log('================================================================');
console.log('🧩 BẮT ĐẦU KIỂM THỬ - TIỆN ÍCH DÙNG CHUNG (#16)');
console.log('================================================================\n');

// ============================================================================
// GROUP 1: MỘT ĐỊNH NGHĨA DUY NHẤT
// ============================================================================
runTest('Tách module: admin.js không còn định nghĩa lại formatVNDateTime', () => {
  const body = extractFunction(adminSrc, 'formatVNDateTime');
  assert.ok(body, 'admin.js phải còn hàm formatVNDateTime (dạng uỷ thác)');
  assert.ok(body.includes('window.CommonUtils.formatVNDateTime'),
    'admin.js phải uỷ thác cho CommonUtils, thay vì tự định nghĩa lại');
  assert.ok(!body.includes('ngày ${day}'),
    'Không được còn bản sao phần định dạng ngày trong admin.js');
});

runTest('Tách module: student.js không còn định nghĩa lại formatVNDateTime', () => {
  const body = extractFunction(studentSrc, 'formatVNDateTime');
  assert.ok(body, 'student.js phải còn hàm formatVNDateTime (dạng uỷ thác)');
  assert.ok(body.includes('window.CommonUtils.formatVNDateTime'));
  assert.ok(!body.includes('ngày ${day}'));
});

runTest('Tách module: admin.js và student.js uỷ thác getRemainingText', () => {
  ['adminSrc', 'studentSrc'].forEach(name => {
    const src = name === 'adminSrc' ? adminSrc : studentSrc;
    const body = extractFunction(src, 'getRemainingText');
    assert.ok(body, `${name} phải còn hàm getRemainingText`);
    assert.ok(body.includes('window.CommonUtils.getRemainingText'),
      `${name} phải uỷ thác cho CommonUtils`);
    assert.ok(!body.includes('Còn ${days}'), `${name} không được giữ bản sao`);
  });
});

// ============================================================================
// GROUP 2: HÀNH VI KHÔNG ĐỔI SO VỚI BẢN CŨ
// ============================================================================
runTest('formatVNDateTime: rỗng/không hợp lệ/đúng định dạng như bản cũ', () => {
  assert.strictEqual(CU.formatVNDateTime(''), '');
  assert.strictEqual(CU.formatVNDateTime(null), '');
  assert.strictEqual(CU.formatVNDateTime(undefined), '');
  assert.strictEqual(CU.formatVNDateTime('không phải ngày'), 'không phải ngày');

  const sample = new Date(2026, 9, 24, 14, 30, 0); // 24/10/2026 14:30 giờ máy
  assert.strictEqual(CU.formatVNDateTime(sample.toISOString()), '14:30 ngày 24/10/2026');
});

runTest('formatVNDateTime: giữ số 0 ở đầu cho giờ/phút/ngày/tháng', () => {
  const sample = new Date(2026, 0, 5, 8, 7, 0); // 05/01/2026 08:07
  assert.strictEqual(CU.formatVNDateTime(sample.toISOString()), '08:07 ngày 05/01/2026');
});

runTest('getRemainingText: mốc đã qua hoặc không hợp lệ -> "Đã hết hạn"', () => {
  const now = Date.now();
  withFrozenNow(now, () => {
    assert.strictEqual(CU.getRemainingText(now - 1000), 'Đã hết hạn');
    assert.strictEqual(CU.getRemainingText(now), 'Đã hết hạn');
    assert.strictEqual(CU.getRemainingText('không phải ngày'), 'Đã hết hạn');
  });
});

runTest('getRemainingText: còn trong ngày -> "Còn X giờ Y phút"', () => {
  const now = Date.now();
  withFrozenNow(now, () => {
    const target = now + (5 * 3600 + 20 * 60) * 1000;
    assert.strictEqual(CU.getRemainingText(target), 'Còn 5 giờ 20 phút');
  });
});

runTest('getRemainingText: còn nhiều ngày -> "Còn X ngày Y giờ"', () => {
  const now = Date.now();
  withFrozenNow(now, () => {
    const target = now + (2 * 24 + 3) * 3600 * 1000;
    assert.strictEqual(CU.getRemainingText(target), 'Còn 2 ngày 3 giờ');
  });
});

// ============================================================================
// GROUP 3: CHỐNG LỆCH GIỮA HAI BẢN escapeHtml
// ============================================================================
runTest('Chống lệch: escapeHtml trong admin.js và student.js phải GIỐNG HỆT nhau', () => {
  const adminEscape = extractFunction(adminSrc, 'escapeHtml');
  const studentEscape = extractFunction(studentSrc, 'escapeHtml');

  assert.ok(adminEscape, 'Thiếu escapeHtml trong admin.js');
  assert.ok(studentEscape, 'Thiếu escapeHtml trong student.js');

  const normalize = code => code.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
  assert.strictEqual(normalize(adminEscape), normalize(studentEscape),
    'Hai bản escapeHtml đã lệch nhau — sửa XSS ở một nơi mà quên nơi kia!');
});

runTest('Chống lệch: escapeHtml vẫn nằm trong từng file (bộ test XSS đọc trực tiếp)', () => {
  // Nếu ai đó "tách" escapeHtml sang common.js, tests/auth.test.js sẽ chỉ còn
  // thấy hàm gọi lại và mất khả năng kiểm chứng đủ 5 thực thể.
  const entities = ['&amp;', '&lt;', '&gt;', '&quot;'];
  [
    { name: 'admin.js', src: adminSrc },
    { name: 'student.js', src: studentSrc }
  ].forEach(file => {
    const body = extractFunction(file.src, 'escapeHtml');
    entities.forEach(entity => {
      assert.ok(body.includes(entity), `${file.name}: escapeHtml thiếu ${entity}`);
    });
    // Dấu nháy đơn có thể viết &#39; hoặc &#039; — miễn là có escape.
    assert.ok(/&#0?39;/.test(body), `${file.name}: escapeHtml chưa escape dấu nháy đơn`);
  });
});

// ============================================================================
// GROUP 4: THỨ TỰ NẠP SCRIPT
// ============================================================================
runTest('Thứ tự nạp: common.js đứng trước admin.js trong admin.html', () => {
  const commonTag = /<script\s+src="js\/common\.js[^"]*"/.exec(adminHtml);
  const adminTag = /<script\s+src="js\/admin\.js[^"]*"/.exec(adminHtml);

  assert.ok(commonTag, 'admin.html phải nạp js/common.js');
  assert.ok(adminTag, 'admin.html phải nạp js/admin.js');
  assert.ok(commonTag.index < adminTag.index, 'common.js phải nạp trước admin.js');
});

runTest('Thứ tự nạp: common.js đứng trước student.js trong index.html', () => {
  const commonTag = /<script\s+src="js\/common\.js[^"]*"/.exec(indexHtml);
  const studentTag = /<script\s+src="js\/student\.js[^"]*"/.exec(indexHtml);

  assert.ok(commonTag, 'index.html phải nạp js/common.js');
  assert.ok(studentTag, 'index.html phải nạp js/student.js');
  assert.ok(commonTag.index < studentTag.index, 'common.js phải nạp trước student.js');
});

runTest('Cache-busting: mọi script VÀ stylesheet nội bộ trong 2 trang dùng cùng một token ?v=', () => {
  const CSS_TAG = /<link[^>]+href="css\/[^"]*\.css\?v=([^"]+)"/g;
  const collect = html => [
    ...(html.match(/<script\s+src="js\/[^"]*\.js\?v=([^"]+)"/g) || []),
    // Stylesheet cũng phải vào bảng so sánh: trước đây chỉ gom token của thẻ
    // <script>, nên css/style.css?v= có thể cũ đi hoặc lệch giữa 2 trang mà
    // mọi test vẫn xanh — người dùng nhận CSS cache cũ ghép với JS mới.
    ...(html.match(CSS_TAG) || [])
  ].map(tag => (/\?v=([^"]+)"/.exec(tag) || [])[1]);

  // Chốt riêng để phần stylesheet không "đạt" một cách rỗng nếu thẻ bị đổi dạng.
  assert.ok(new RegExp(CSS_TAG.source).test(adminHtml),
    'admin.html phải gắn token ?v= cho stylesheet nội bộ');
  assert.ok(new RegExp(CSS_TAG.source).test(indexHtml),
    'index.html phải gắn token ?v= cho stylesheet nội bộ');

  const adminTokens = new Set(collect(adminHtml));
  const indexTokens = new Set(collect(indexHtml));

  assert.ok(adminTokens.size > 0 && indexTokens.size > 0, 'Phải có token ?v= trên script nội bộ');
  assert.strictEqual(adminTokens.size, 1, 'admin.html dùng lẫn nhiều token: ' + [...adminTokens].join(', '));
  assert.strictEqual(indexTokens.size, 1, 'index.html dùng lẫn nhiều token: ' + [...indexTokens].join(', '));
  assert.deepStrictEqual([...adminTokens], [...indexTokens],
    'Hai trang phải dùng cùng token để tránh cache lệch phiên bản');
});

// ============================================================================
// GROUP 5: HẠ TẦNG ICON (bước 2.8)
// ============================================================================
/** Lấy nguyên văn khối sprite `<svg class="icon-sprite">…</svg>` của một trang. */
function extractSprite(html) {
  const match = /<svg class="icon-sprite"[\s\S]*?<\/svg>/.exec(html);
  return match ? match[0] : null;
}

runTest('Sprite icon: hai trang có sprite và GIỐNG HỆT NHAU từng byte', () => {
  const indexSprite = extractSprite(indexHtml);
  const adminSprite = extractSprite(adminHtml);

  assert.ok(indexSprite, 'index.html phải có sprite <svg class="icon-sprite">');
  assert.ok(adminSprite, 'admin.html phải có sprite <svg class="icon-sprite">');
  // So từng byte: sprite lệch nhau nghĩa là một trang thiếu symbol, và
  // <use href="#i-…"> ở trang đó im lặng không vẽ gì — không lỗi, không log.
  assert.strictEqual(indexSprite, adminSprite,
    'Sprite của index.html và admin.html phải giống hệt nhau (sửa thì sửa cả hai)');
  assert.strictEqual(
    (indexHtml.match(/<svg class="icon-sprite"/g) || []).length, 1,
    'index.html chỉ được có đúng một sprite');
  assert.strictEqual(
    (adminHtml.match(/<svg class="icon-sprite"/g) || []).length, 1,
    'admin.html chỉ được có đúng một sprite');
});

runTest('Sprite icon: nằm ngay sau skip link, bị ẩn, không chứa <div>', () => {
  [{ name: 'index.html', html: indexHtml }, { name: 'admin.html', html: adminHtml }].forEach(page => {
    const skipEnd = page.html.indexOf('</a>', page.html.indexOf('class="skip-link"'));
    const spriteAt = page.html.indexOf('<svg class="icon-sprite"');
    assert.ok(skipEnd > 0, `${page.name}: phải có skip link`);
    assert.ok(spriteAt > skipEnd, `${page.name}: sprite phải nằm SAU skip link`);

    // Giữa skip link và sprite chỉ được có khoảng trắng và comment — sprite là
    // phần tử đầu tiên của <body> sau skip link (yêu cầu §3.9 của kế hoạch).
    const between = page.html.slice(skipEnd + 4, spriteAt).replace(/<!--[\s\S]*?-->/g, '').trim();
    assert.strictEqual(between, '',
      `${page.name}: giữa skip link và sprite chỉ được có comment/khoảng trắng, đang có: ${between.slice(0, 60)}`);

    const sprite = extractSprite(page.html);
    assert.ok(/aria-hidden="true"/.test(sprite), `${page.name}: sprite phải có aria-hidden="true"`);
    assert.ok(/focusable="false"/.test(sprite), `${page.name}: sprite phải có focusable="false"`);
    // clean_code.js cân bằng <div>; một <div> lọt vào sprite sẽ phá cân bằng đó.
    assert.ok(!/<\/?div\b/i.test(sprite), `${page.name}: sprite không được chứa <div>`);
  });
});

runTest('Sprite icon: mọi symbol có id tiền tố i-, không trùng, có viewBox; đủ icon thương hiệu', () => {
  const sprite = extractSprite(indexHtml);
  const symbols = [...sprite.matchAll(/<symbol id="([^"]+)" viewBox="([^"]+)"/g)];
  const allSymbolTags = (sprite.match(/<symbol\b/g) || []).length;

  assert.ok(symbols.length >= 20, `Sprite phải có ít nhất 20 symbol, đang có ${symbols.length}`);
  assert.strictEqual(symbols.length, allSymbolTags,
    'Mọi <symbol> phải khai báo id="i-…" và viewBox ngay sau thẻ mở');

  const ids = symbols.map(m => m[1]);
  ids.forEach(id => assert.ok(/^i-[a-z0-9-]+$/.test(id), `id symbol sai mẫu i-<tên>: ${id}`));
  assert.strictEqual(new Set(ids).size, ids.length, 'Có id symbol bị trùng trong sprite');
  symbols.forEach(m => assert.strictEqual(m[2], '0 0 24 24',
    `${m[1]}: nét icon phải vẽ trên lưới 24px (viewBox "0 0 24 24")`));

  ['i-book-open', 'i-shield'].forEach(id =>
    assert.ok(ids.includes(id), `Sprite thiếu ${id} (icon tile thương hiệu)`));
});

runTest('CommonUtils.icon trả <svg class="icon" aria-hidden="true" …><use href="#i-…"/>', () => {
  assert.strictEqual(typeof CU.icon, 'function', 'CommonUtils phải có hàm icon()');
  const out = CU.icon('x');
  assert.ok(out.startsWith('<svg class="icon"'), `icon() phải mở bằng <svg class="icon": ${out}`);
  assert.ok(out.includes('aria-hidden="true"'), 'icon() phải đặt aria-hidden="true"');
  assert.ok(out.includes('focusable="false"'), 'icon() phải đặt focusable="false"');
  assert.ok(out.includes('<use href="#i-x"/>'), `icon('x') phải trỏ #i-x: ${out}`);
  assert.ok(out.endsWith('</svg>'), 'icon() phải đóng thẻ <svg>');
  assert.strictEqual(CU.icon('book-open'), CU.icon('Book-Open'),
    'Tên icon không phân biệt hoa thường');
});

runTest('CommonUtils.icon lọc tên: không chèn được HTML lạ vào innerHTML', () => {
  const SHAPE = /^<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-[a-z0-9-]+"\/><\/svg>$/;
  ['cal"><img src=x onerror=alert(1)>', 'cal endar', 'ĐĂNG-ký', '../../x'].forEach(dirty => {
    const out = CU.icon(dirty);
    assert.ok(SHAPE.test(out), `icon(${JSON.stringify(dirty)}) phải giữ đúng khuôn, đang trả: ${out}`);
  });
  assert.strictEqual(CU.icon(''), '', 'icon("") phải trả chuỗi rỗng');
  assert.strictEqual(CU.icon(null), '', 'icon(null) phải trả chuỗi rỗng');
  assert.strictEqual(CU.icon('!!!'), '', 'Tên không còn ký tự hợp lệ thì trả chuỗi rỗng');
});

runTest('CSS icon: .icon dùng currentColor, .icon-sprite bị ẩn, tile thương hiệu bo bất đối xứng', () => {
  const block = /\/\* === ICONS \(2\.8\) === \*\/[\s\S]*?\/\* === end ICONS === \*\//.exec(styleCss);
  assert.ok(block, 'css/style.css phải có đúng một khối liền mạch "=== ICONS (2.8) ===" … "=== end ICONS ==="');
  const css = block[0];

  assert.ok(/\.icon-sprite\s*\{[^}]*width:\s*0[^}]*\}/.test(css.replace(/\s+/g, ' ')),
    '.icon-sprite phải thu về 0×0 để sprite không chiếm chỗ');
  assert.ok(/\.icon\s*\{[\s\S]*?stroke:\s*currentColor/.test(css),
    '.icon phải tô nét bằng currentColor (tự hợp cả hai theme)');
  assert.ok(/\.icon\s*\{[\s\S]*?fill:\s*none/.test(css), '.icon phải đặt fill: none');
  assert.ok(/border-radius:\s*22px\s+8px\s+22px\s+8px/.test(css),
    'Tile thương hiệu phải bo bất đối xứng 22px 8px 22px 8px');
});

runTest('Tile thương hiệu: hai trang dùng icon sprite thay emoji', () => {
  const brandIndex = /<div class="brand-icon"[^>]*>([\s\S]*?)<\/div>/.exec(indexHtml);
  const brandAdmin = /<div class="brand-icon"[^>]*>([\s\S]*?)<\/div>/.exec(adminHtml);

  assert.ok(brandIndex, 'index.html phải còn .brand-icon');
  assert.ok(brandAdmin, 'admin.html phải còn .brand-icon');
  assert.ok(brandIndex[1].includes('<use href="#i-book-open"/>'),
    'Tile thương hiệu trang sinh viên phải dùng icon book-open');
  assert.ok(brandAdmin[1].includes('<use href="#i-shield"/>'),
    'Tile thương hiệu trang quản trị phải dùng icon shield');
  [['index.html', brandIndex[1]], ['admin.html', brandAdmin[1]]].forEach(([name, inner]) => {
    assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(inner), `${name}: tile thương hiệu không còn emoji`);
    assert.ok(/aria-hidden="true"/.test(inner), `${name}: icon tile phải aria-hidden (chữ h1 đã mang nghĩa)`);
  });
});

// ============================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests / (totalTests || 1)) * 100)}%)`);
console.log('================================================================\n');

if (passedTests !== totalTests) process.exit(1);
