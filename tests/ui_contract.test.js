/**
 * ============================================================================
 * AUTOMATED TEST SUITE: #23 — HỢP ĐỒNG GIAO DIỆN & RATCHET NGÂN SÁCH (bước 0.3)
 * ============================================================================
 * Lưới an toàn cho đợt thiết kế lại giao diện. Suite này KHÔNG kiểm hành vi,
 * nó chỉ khoá những thứ mà một lần "dọn CSS" vô tình rất dễ làm hỏng:
 *
 *  1. Ảnh chụp ID của hai trang: thêm ID mới thì tự do, BỎ một ID thì test đỏ
 *     (mọi getElementById còn lại sẽ trả null trong im lặng).
 *  2. Ratchet ngân sách: style inline, !important, bản vá [data-theme="dark"],
 *     mã hex trần ngoài khối token, modal do JS dựng thiếu bộ thuộc tính a11y.
 *     Chỉ được GIẢM. Giảm được thì hạ mức trong tests/fixtures/ui_budget.json
 *     ở cùng commit.
 *  3. Quy tắc CSS đầu tiên của file vẫn là khối @media print ẩn nhãn vai trò —
 *     đây là thứ duy nhất ngăn chữ "Chính Thức / Tập Sự" lọt lên bản in phát
 *     cho sinh viên.
 *  4. Danh sách cấm vai trò (H24): index.html và js/student.js không được chứa
 *     bất kỳ class/thuộc tính vai trò nào, cũng không được chứa chữ "tập sự".
 *  5. URL Google Fonts khớp đúng từng ký tự (mất một weight là lệch chữ cả
 *     trang, mà không test nào khác bắt được).
 *  6. Token cache của stylesheet khớp token của script, và đủ số thẻ nội bộ.
 *
 * Mốc đo: 2026-11-26. Mọi con số nằm trong tests/fixtures/ui_budget.json kèm
 * regex đếm, để ai cũng đếm lại được bằng tay.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const readSrc = (rel) => fs.readFileSync(path.resolve(ROOT, rel), 'utf8');

const budget = JSON.parse(readSrc('tests/fixtures/ui_budget.json'));
const idSnapshot = JSON.parse(readSrc('tests/fixtures/ui_ids.json'));

const indexHtml = readSrc('index.html');
const adminHtml = readSrc('admin.html');
const css = readSrc('css/style.css');

/**
 * CSS đã bỏ phần comment, nhưng GIỮ NGUYÊN số dòng (thay mọi ký tự trong
 * comment bằng dấu cách, trừ ký tự xuống dòng). Mọi phép đếm ngân sách đều
 * chạy trên bản này: một dòng chú thích viết "KHÔNG dùng !important" hay nhắc
 * tới mã màu #fff không phải là một khai báo, và không được tính vào ratchet.
 */
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g,
  (block) => block.replace(/[^\r\n]/g, ' '));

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

function group(title) {
  console.log(`\n--- ${title} ---`);
}

/** Đếm số lần khớp, không bắt regex có cờ /g thiếu sót. */
function countMatches(text, pattern) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
  return (text.match(re) || []).length;
}

/** Tập ID đang có thật trong một file HTML. */
function collectIds(html) {
  const set = new Set();
  for (const m of html.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)) set.add(m[1]);
  return set;
}

/**
 * Dòng (1-based) của mọi dòng NẰM TRONG hai khối token cấp cao nhất
 * `:root { ... }` và `[data-theme="dark"] { ... }`.
 * Đếm ngoặc để không phải viết cứng số dòng — khối token sẽ dài ra ở GĐ2.
 */
function blockLines(cssText, headerPattern) {
  const lines = cssText.split(/\r?\n/);
  const inside = new Set();
  lines.forEach((line, idx) => {
    if (!headerPattern.test(line)) return;
    let depth = 0;
    for (let i = idx; i < lines.length; i++) {
      inside.add(i + 1);
      for (const ch of lines[i]) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      if (depth === 0) break;
    }
  });
  return inside;
}

/** Dòng nằm trong hai khối token cấp cao nhất :root và [data-theme="dark"]. */
function tokenBlockLines(cssText) {
  return blockLines(cssText, /^(?::root|\[data-theme="dark"\])\s*\{/);
}

/**
 * Dòng nằm trong một khối `@media print { ... }` cấp cao nhất.
 * Hai ratchet dưới đây CỐ Ý không đếm các dòng này: §3.1 và §3.6 cho phép khối
 * in dùng `!important` (phải thắng cả bản vá chế độ tối) và viết thẳng màu giấy
 * #fff / màu mực #000 thay cho token theme. Gộp chung thì mỗi lần sửa bản in
 * lại buộc phải NỚI ratchet, tức là chính cái tụt lùi mà ratchet sinh ra để chặn.
 */
function printBlockLines(cssText) {
  return blockLines(cssText, /^@media\s+print\s*\{/);
}

console.log('\n╔════════════════════════════════════════════════════════════════╗');
console.log('║  SUITE #23: HỢP ĐỒNG GIAO DIỆN & RATCHET NGÂN SÁCH (BƯỚC 0.3)  ║');
console.log('╚════════════════════════════════════════════════════════════════╝');

// ============================================================================
group('NHÓM 1: ẢNH CHỤP ID (H1) — được thêm, không được bớt');
// ============================================================================

[['index.html', indexHtml], ['admin.html', adminHtml]].forEach(([file, html]) => {
  runTest(`1.${file === 'index.html' ? 1 : 2}: ${file} còn đủ mọi ID trong ảnh chụp`, () => {
    const snapshot = idSnapshot[file];
    assert.ok(Array.isArray(snapshot) && snapshot.length > 50,
      `ui_ids.json thiếu danh sách cho ${file}`);
    const present = collectIds(html);
    const missing = snapshot.filter(id => !present.has(id));
    assert.strictEqual(missing.length, 0,
      `${file} đã mất ${missing.length} ID so với ảnh chụp: ${missing.join(', ')}`
      + ' — mọi getElementById tương ứng sẽ trả null trong im lặng.'
      + ' Nếu đây là chủ ý thì sửa tests/fixtures/ui_ids.json trong cùng commit và ghi lý do.');
  });
});

// ============================================================================
group('NHÓM 2: RATCHET NGÂN SÁCH — số đếm chỉ được giảm');
// ============================================================================

runTest('2.1: Số thuộc tính style="" không tăng (admin.html, index.html, admin.js, student.js)', () => {
  const limits = budget.inlineStyleAttributes.max;
  const over = [];
  Object.entries(limits).forEach(([file, max]) => {
    const actual = countMatches(readSrc(file), /style="/g);
    if (actual > max) over.push(`${file}: ${actual} > ${max}`);
    assert.ok(actual <= max, `${file} có ${actual} style inline, mức cho phép ${max}`);
  });
  assert.strictEqual(over.length, 0, over.join('; '));
});

runTest('2.2: Mức dư của ngân sách style inline bằng 0 (đã hạ mức khi số đếm giảm)', () => {
  // Mốc dư nghĩa là cho phép một lần tụt lùi mà không ai thấy. Khi xoá được
  // style inline thì phải hạ mức trong ui_budget.json ở CÙNG commit.
  const limits = budget.inlineStyleAttributes.max;
  const slack = Object.entries(limits).map(([file, max]) => {
    const actual = countMatches(readSrc(file), /style="/g);
    return { file, actual, max, slack: max - actual };
  }).filter(r => r.slack > 0);
  assert.strictEqual(slack.length, 0,
    'Ngân sách còn dư, phải hạ trong ui_budget.json: '
    + slack.map(r => `${r.file} ${r.actual}/${r.max}`).join(', '));
});

runTest('2.3: Số !important NGOÀI khối @media print không tăng', () => {
  const lines = cssNoComments.split(/\r?\n/);
  const inPrint = printBlockLines(css);
  assert.ok(inPrint.size > 50, 'Không tìm được khối @media print nào — kiểm lại bộ dò khối');
  let actual = 0;
  lines.forEach((line, idx) => {
    if (inPrint.has(idx + 1)) return;
    actual += countMatches(line, /!important/g);
  });
  assert.ok(actual <= budget.cssImportant.max,
    `css/style.css có ${actual} !important ngoài khối in, mức cho phép ${budget.cssImportant.max}`);
  assert.strictEqual(actual, budget.cssImportant.max,
    `Số !important ngoài khối in đã giảm còn ${actual}: hạ mức trong ui_budget.json ở cùng commit`);
});

runTest('2.4: Số bản vá [data-theme="dark"] .x NGOÀI khối in không tăng', () => {
  // Selector `[data-theme="dark"] …` bên trong @media print không phải là một
  // bản vá chế độ tối: nó là thứ GỠ chế độ tối khỏi tờ giấy (xem khối in cuối
  // file, bước 1.2). Đếm gộp thì mỗi lần bịt một kênh màu lộ vai trò lại phải
  // nới ratchet.
  const lines = cssNoComments.split(/\r?\n/);
  const inPrint = printBlockLines(css);
  let actual = 0;
  lines.forEach((line, idx) => {
    if (inPrint.has(idx + 1)) return;
    actual += countMatches(line, /\[data-theme="dark"\]\s+[^{\s]/g);
  });
  assert.ok(actual <= budget.darkThemePatches.max,
    `css/style.css có ${actual} bản vá chế độ tối, mức cho phép ${budget.darkThemePatches.max}`
    + ' — chế độ tối phải đi về token, không phải vá thêm selector.');
  assert.strictEqual(actual, budget.darkThemePatches.max,
    `Số bản vá tối đã giảm còn ${actual}: hạ mức trong ui_budget.json ở cùng commit`);
});

runTest('2.5: Số mã hex trần ngoài khối token (và ngoài khối in) không tăng', () => {
  const lines = cssNoComments.split(/\r?\n/);
  const inToken = tokenBlockLines(css);
  const inPrint = printBlockLines(css);
  assert.ok(inToken.size > 40, 'Không tìm được khối token :root / [data-theme="dark"]');
  let actual = 0;
  lines.forEach((line, idx) => {
    if (inToken.has(idx + 1) || inPrint.has(idx + 1)) return;
    actual += countMatches(line, /#[0-9a-fA-F]{3,8}\b/g);
  });
  assert.ok(actual <= budget.rawHexOutsideTokens.max,
    `css/style.css có ${actual} mã hex trần ngoài khối token, mức cho phép `
    + `${budget.rawHexOutsideTokens.max} — màu phải đi qua var(--token).`);
  assert.strictEqual(actual, budget.rawHexOutsideTokens.max,
    `Số hex trần đã giảm còn ${actual}: hạ mức trong ui_budget.json ở cùng commit`);
});

runTest('2.6: Số modal do JS dựng thiếu bộ thuộc tính a11y (H4) không tăng', () => {
  const jsDir = path.resolve(ROOT, 'js');
  const offenders = [];
  fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).sort().forEach(file => {
    const lines = readSrc(`js/${file}`).split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (!/className\s*=\s*['"`][^'"`]*(modal-overlay|modal-backdrop)[^'"`]*['"`]/.test(line)) return;
      const window20 = lines.slice(idx, idx + 21).join('\n');
      const complete = /setAttribute\(\s*'role'\s*,\s*'dialog'/.test(window20)
        && /setAttribute\(\s*'aria-modal'\s*,\s*'true'/.test(window20)
        && /setAttribute\(\s*'tabindex'\s*,\s*'-1'/.test(window20)
        && /setAttribute\(\s*'aria-labelledby'/.test(window20);
      if (!complete) offenders.push(`js/${file}:${idx + 1}`);
    });
  });
  assert.ok(offenders.length <= budget.jsModalsMissingA11y.max,
    `${offenders.length} modal do JS dựng thiếu bộ H4 (role/aria-modal/tabindex/aria-labelledby), `
    + `mức cho phép ${budget.jsModalsMissingA11y.max}: ${offenders.join(', ')}`);
  assert.strictEqual(offenders.length, budget.jsModalsMissingA11y.max,
    `Số modal thiếu H4 đã giảm còn ${offenders.length}: hạ mức trong ui_budget.json ở cùng commit`);
});

// ============================================================================
group('NHÓM 3: BẢN IN KHÔNG LỘ VAI TRÒ (H19/H24)');
// ============================================================================

runTest('3.1: Quy tắc CSS đầu tiên vẫn là @media print ẩn nhãn vai trò', () => {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const firstRule = withoutComments.trim().split('\n').slice(0, 3).join('\n');
  assert.ok(/^@media\s+print\s*\{/.test(withoutComments.trim()),
    'Quy tắc đầu tiên của css/style.css (sau comment) phải là @media print, thực tế: '
    + withoutComments.trim().slice(0, 80));
  budget.firstCssRule.mustContain.forEach(sel => {
    assert.ok(firstRule.includes(sel),
      `Khối @media print đầu file phải ẩn ${sel}. Đang có:\n${firstRule}`);
  });
  assert.ok(/display:\s*none\s*!important/.test(firstRule),
    'Khối @media print đầu file phải dùng display: none !important');
});

// `js/event_board.js` (bước E1 của tasks/event-registration-plan.md) được nạp
// ở CẢ HAI trang và là nơi tính "còn chỗ hay không", nên nó phải đi qua đúng
// danh sách cấm này: mã nhóm ghế là mã MỜ ('a'/'p'/'q'), không phải vai trò.
[
  ['index.html', 2, () => indexHtml],
  ['js/student.js', 3, () => readSrc('js/student.js')],
  ['js/event_board.js', 5, () => readSrc('js/event_board.js')]
].forEach(([file, num, get]) => {
  runTest(`3.${num}: ${file} không chứa chuỗi vai trò nào (H24)`, () => {
    const src = get();
    const hits = [];
    budget.studentRoleBanList.caseSensitive.forEach(needle => {
      if (src.includes(needle)) hits.push(needle);
    });
    const lower = src.toLowerCase();
    budget.studentRoleBanList.caseInsensitive.forEach(needle => {
      if (lower.includes(needle.toLowerCase())) hits.push(`${needle} (không phân biệt hoa thường)`);
    });
    assert.strictEqual(hits.length, 0,
      `${file} làm lộ vai trò cho sinh viên qua: ${hits.join(', ')}`);
  });
});

runTest('3.4: Danh sách cấm vai trò không bị rút ngắn', () => {
  // Không được "làm xanh" test 3.2/3.3 bằng cách bớt chuỗi khỏi fixture.
  // `data-role=` / `selfRole` / `roleKey` / `studentRole` / `targetStudentRole`
  // thêm ở đợt H24-public (2026-11-26): cổng sinh viên không còn biết vai trò
  // của ai, nên không được xuất hiện lại dưới mọi hình thức.
  const required = ['role-old', 'role-new', 'member-old', 'member-new', 'member-role-tag',
    'data-student-role', 'student-role-badge', 'badge-old', 'badge-new',
    'data-role=', 'selfRole', 'roleKey', 'studentRole', 'targetStudentRole'];
  required.forEach(needle => {
    assert.ok(budget.studentRoleBanList.caseSensitive.includes(needle),
      `ui_budget.json đã bỏ chuỗi cấm "${needle}" khỏi danh sách H24`);
  });
  assert.ok(budget.studentRoleBanList.caseInsensitive.some(s => s.toLowerCase() === 'tập sự'),
    'ui_budget.json phải cấm chữ "tập sự" (không phân biệt hoa thường)');
  // "chính thức" KHÔNG được cấm: đang có trong văn xuôi bình thường.
  assert.ok(!budget.studentRoleBanList.caseInsensitive.some(s => s.toLowerCase().includes('chính thức')),
    '"chính thức" đang có trong văn xuôi ("Lịch trực chính thức…") nên không được đưa vào danh sách cấm');
});

// ============================================================================
group('NHÓM 4: FONT & TOKEN CACHE');
// ============================================================================

runTest('4.1: Hai trang dùng đúng URL Google Fonts ghi trong ui_budget.json', () => {
  const url = budget.fontUrl;
  assert.ok(/wght@[\d;]+/.test(url), 'fontUrl trong ui_budget.json phải nêu rõ danh sách weight');
  [['index.html', indexHtml], ['admin.html', adminHtml]].forEach(([file, html]) => {
    assert.ok(html.includes(url),
      `${file} không chứa đúng URL font "${url}". Mất một weight là lệch chữ cả trang.`
      + ' Đổi font thì sửa fontUrl trong ui_budget.json ở cùng commit.');
  });
});

runTest('4.2: Token ?v= của stylesheet khớp token của script, đủ số thẻ nội bộ', () => {
  const scriptRe = /<script\s+src="(js\/[a-z0-9_-]+\.js)\?v=([^"]+)"/g;
  const cssRe = /<link[^>]+href="(css\/[a-z0-9_-]+\.css)\?v=([^"]+)"/g;
  const tokens = new Set();
  let scripts = 0;
  let sheets = 0;
  [['index.html', indexHtml], ['admin.html', adminHtml]].forEach(([file, html]) => {
    const pageScripts = [...html.matchAll(new RegExp(scriptRe.source, 'g'))];
    const pageSheets = [...html.matchAll(new RegExp(cssRe.source, 'g'))];
    assert.ok(pageScripts.length > 0, `${file} không có thẻ script nội bộ nào gắn ?v=`);
    assert.ok(pageSheets.length > 0, `${file} không có stylesheet nội bộ nào gắn ?v=`);
    scripts += pageScripts.length;
    sheets += pageSheets.length;
    pageScripts.forEach(m => tokens.add(m[2]));
    pageSheets.forEach(m => tokens.add(m[2]));
  });
  assert.strictEqual(tokens.size, 1,
    `Phải dùng MỘT token cho cả script và stylesheet của hai trang, đang có: ${[...tokens].join(', ')}`);
  assert.strictEqual(scripts, budget.cacheToken.internalScriptTags,
    `Đang có ${scripts} thẻ script nội bộ, ui_budget.json ghi ${budget.cacheToken.internalScriptTags}`
    + ' — thêm/bớt module thì sửa con số này ở cùng commit.');
  assert.strictEqual(sheets, budget.cacheToken.internalStylesheetTags,
    `Đang có ${sheets} link CSS nội bộ, ui_budget.json ghi ${budget.cacheToken.internalStylesheetTags}`);
});

runTest('4.3: Không gắn ?v= cho 4 thẻ Firebase ngoài miền', () => {
  [['index.html', indexHtml], ['admin.html', adminHtml]].forEach(([file, html]) => {
    const tagged = [...html.matchAll(/<script[^>]+src="(https?:\/\/[^"]*gstatic[^"]*)\?v=/g)];
    assert.strictEqual(tagged.length, 0,
      `${file} gắn ?v= cho tài nguyên ngoài miền: ${tagged.map(m => m[1]).join(', ')}`);
  });
});

// ============================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests / (totalTests || 1)) * 100)}%)`);
console.log('================================================================\n');

if (passedTests !== totalTests) process.exit(1);
