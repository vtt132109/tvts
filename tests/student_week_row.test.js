/**
 * ============================================================================
 * AUTOMATED TEST SUITE: CỔNG SINH VIÊN — BỘ BƯỚC TUẦN CÙNG HÀNG TIÊU ĐỀ
 * ============================================================================
 * Lỗi người dùng báo (kèm ảnh chụp, cửa sổ máy tính): trong thẻ "Lịch Trực
 * Chung Văn Phòng Tư Vấn Tuyển Sinh", bộ ba nút Tuần trước / Tuần hiện tại /
 * Tuần sau lúc nằm CÙNG HÀNG với tiêu đề, lúc rớt xuống HÀNG HAI — tuỳ nhãn
 * tuần dài hay ngắn:
 *   - "Tuần 1 · 30/11 – 04/12/2026 · tuần đầu có lịch · hôm nay ngoài Tháng
 *     12/2026" -> cả cụm phải rộng hơn chỗ trống, .card-header (flex-wrap)
 *     đẩy NGUYÊN cụm xuống dưới tiêu đề (đo ở 1440px: thấp hơn 63px);
 *   - "Tuần 2 · 07/12 – 11/12/2026" -> vừa, nằm bên phải tiêu đề.
 *
 * Sửa: ở >= 900px header là lưới hai cột không gãy, bộ nút luôn ở trên cùng
 * bên phải, nhãn tuần + pill xuống dòng BÊN TRONG cột phải. Đã kiểm bằng
 * trình duyệt thật ở 1440/1280/1024/900 (cùng hàng, vị trí bộ nút y hệt giữa
 * nhãn dài và nhãn ngắn) và 820/390/320 (giữ hành vi xếp chồng cũ).
 *
 * Suite này khoá các mắt xích CSS/markup của bản sửa đó — node không dàn
 * trang được, nên không thay được ảnh chụp, nhưng một lần "dọn CSS" xoá mất
 * một mắt xích sẽ bị bắt ngay.
 * ============================================================================
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const readSrc = (rel) => fs.readFileSync(path.resolve(ROOT, rel), 'utf8');

const indexHtml = readSrc('index.html');
const cssNoComments = readSrc('css/style.css').replace(/\/\*[\s\S]*?\*\//g, ' ');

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

/** Nội dung (không gồm ngoặc) của khối @media bắt đầu tại `start`. */
function blockBody(text, start) {
  const open = text.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  throw new Error('Khối @media không đóng ngoặc');
}

/** Các khai báo của một selector (khớp đúng chuỗi) bên trong `body`. */
function declsOf(body, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = body.match(new RegExp(`(?:^|[},])\\s*${esc}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `Thiếu quy tắc "${selector}" trong khối @media (min-width: 900px)`);
  return m[1].replace(/\s+/g, ' ').trim();
}

const mediaStarts = [...cssNoComments.matchAll(/@media\s*\(min-width:\s*900px\)/g)].map(m => m.index);
const wideBlock = mediaStarts.map(i => blockBody(cssNoComments, i))
  .find(body => body.includes('.sv-tt-header')) || '';

runTest('Markup: tiêu đề và cụm bước tuần là HAI con trực tiếp của .sv-tt-header', () => {
  const section = indexHtml.match(/<section[^>]*id="section-student-timetable"[\s\S]*?<div class="card-body/);
  assert.ok(section, 'Không tìm thấy thẻ #section-student-timetable');
  const head = section[0];
  assert.ok(/<div class="card-header sv-tt-header">\s*<div class="sv-tt-head-main">\s*<h2 class="card-title">/.test(head),
    'Header phải là .card-header.sv-tt-header, con đầu là .sv-tt-head-main chứa tiêu đề');
  const iTitle = head.indexOf('sv-tt-head-main');
  const iToolbar = head.indexOf('class="sv-tt-toolbar"');
  const iNav = head.indexOf('id="student-week-selector"');
  const iLabel = head.indexOf('id="student-week-label"');
  const iBanner = head.indexOf('id="schedule-status-banner"');
  assert.ok(iTitle >= 0 && iToolbar > iTitle, 'Cụm .sv-tt-toolbar phải đứng sau khối tiêu đề');
  assert.ok(iNav > iToolbar && iLabel > iNav && iBanner > iLabel,
    'Trong .sv-tt-toolbar phải theo thứ tự: bộ nút -> nhãn tuần -> pill trạng thái');
});

runTest('CSS >= 900px: header là lưới hai cột, KHÔNG còn flex-wrap đẩy bộ nút xuống', () => {
  assert.ok(wideBlock, 'Thiếu khối @media (min-width: 900px) cho .sv-tt-header');
  const d = declsOf(wideBlock, '#section-student-timetable > .sv-tt-header');
  assert.ok(/display:\s*grid/.test(d), `Header phải display: grid, đang: ${d}`);
  assert.ok(/grid-template-columns:\s*minmax\(16rem,\s*max-content\)\s+1fr/.test(d),
    `Cột tiêu đề minmax(16rem, max-content) + cột phải 1fr (min auto), đang: ${d}`);
  assert.ok(/align-items:\s*start/.test(d), `Tiêu đề và bộ nút phải canh đỉnh, đang: ${d}`);
});

runTest('CSS >= 900px: cột phải không hẹp hơn bộ nút (min-width: min-content)', () => {
  const d = declsOf(wideBlock, '#section-student-timetable .sv-tt-toolbar');
  assert.ok(/min-width:\s*min-content/.test(d),
    `min-width: 0 cũ cho cột phải co nhỏ hơn bộ ba nút -> tràn khỏi thẻ. Đang: ${d}`);
  assert.ok(/justify-content:\s*flex-end/.test(d), `Bộ nút + nhãn phải dạt phải, đang: ${d}`);
});

runTest('CSS >= 900px: bộ nút luôn ở hàng đầu, nhãn + pill bị ép xuống dưới', () => {
  const nav = declsOf(wideBlock, '#section-student-timetable .sv-tt-weeknav');
  assert.ok(/order:\s*-1/.test(nav), `Bộ nút phải order: -1 (đứng trước mục ngắt dòng), đang: ${nav}`);
  assert.ok(!/flex:\s*1\s+0\s+100%|flex-basis:\s*100%/.test(nav),
    'Không kéo giãn bộ nút 100%: nền rãnh segmented thành một dải xám dài cả cột');
  const brk = declsOf(wideBlock, '#section-student-timetable .sv-tt-toolbar::before');
  assert.ok(/content:\s*""/.test(brk) && /flex:\s*0\s+0\s+100%/.test(brk) && /height:\s*0/.test(brk),
    `Mục ngắt dòng ::before phải rỗng, rộng 100%, cao 0. Đang: ${brk}`);
});

runTest('Màn hẹp: khối cùng hàng không lấn xuống dưới 900px (hành vi xếp chồng cũ giữ nguyên)', () => {
  // Mọi quy tắc nhắm .sv-tt-header / ::before ngắt dòng đều phải nằm TRONG
  // khối >= 900px: lọt ra ngoài là màn điện thoại cũng bị ép lưới hai cột.
  ['.sv-tt-header', '.sv-tt-toolbar::before'].forEach(sel => {
    const count = (text) => text.split(sel).length - 1;
    const total = count(cssNoComments);
    assert.ok(total > 0, `Không thấy "${sel}" trong CSS`);
    assert.strictEqual(total, count(wideBlock),
      `"${sel}" xuất hiện ngoài khối @media (min-width: 900px)`);
  });
});

console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests / (totalTests || 1)) * 100)}%)`);
console.log('================================================================\n');

if (passedTests !== totalTests) process.exit(1);
