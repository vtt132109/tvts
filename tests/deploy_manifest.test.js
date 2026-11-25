/**
 * ==========================================================================
 * AUTOMATED TEST SUITE: DANH SÁCH FILE DEPLOY KHỚP THẺ SCRIPT & STYLESHEET
 * ==========================================================================
 * Bug thật đã xảy ra hai lần liền: tách module mới ra khỏi admin.js, thêm thẻ
 * <script> vào admin.html, test cục bộ xanh 100% — nhưng GitHub Pages vẫn
 * phục vụ bản cũ, vì workflow deploy liệt kê TAY từng tên file JS cần copy.
 * File mới không nằm trong danh sách đó, nên bước "Chuẩn bị thư mục publish"
 * chết ở vòng kiểm tra và không có bản deploy nào mới.
 *
 * Bộ test này đóng lỗ hổng đó bằng 4 lớp:
 *   1. Tĩnh  — mọi tham chiếu js/ và css/ trong 2 trang đều an toàn & tồn tại.
 *   2. Oracle độc lập — dò thẻ bằng một mẫu LỎNG hơn hẳn bản cài đặt, nên một
 *      cách viết thẻ mà bộ dò của workflow không thấy sẽ làm test ĐỎ chứ
 *      không âm thầm sinh ra trang live 404 với mọi guard vẫn xanh.
 *   3. Module — scripts/clean_code.js kiểm tra ĐÚNG tập file đang được nạp.
 *   4. Hành vi — chạy THẬT khối bash của workflow deploy trong thư mục tạm,
 *      rồi đối chiếu nội dung _site với các thẻ của trang; chứng minh nó biết
 *      THẤT BẠI khi trang nạp file thiếu hoặc tham chiếu sai quy ước; và
 *      chứng minh bước quét rò rỉ thật sự chặn khi bản publish lọt dữ liệu.
 *
 * Nhờ lớp 4 mà deploy không còn là nơi đầu tiên phát hiện lệch danh sách.
 * ========================================================================== */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const cleanCode = require('../scripts/clean_code.js');

const ROOT = path.resolve(__dirname, '..');
const WORKFLOW = path.join(ROOT, '.github', 'workflows', 'static.yml');
const STEP_PUBLISH = 'Chuẩn bị thư mục publish';
const STEP_LEAK = 'Kiểm tra không rò rỉ dữ liệu nhạy cảm';

let passed = 0;
let total = 0;

function runTest(desc, fn) {
  total++;
  try {
    fn();
    passed++;
    console.log(`  ✓ [PASS] ${desc}`);
  } catch (err) {
    console.log(`  ✗ [FAIL] ${desc}`);
    console.log(`        ${err.message}`);
  }
}

// ============================================================================
// TIỆN ÍCH: ĐỌC KHỐI `run:` CỦA MỘT STEP TRONG static.yml
// ============================================================================
/**
 * Bóc khối lệnh bash của một step, parse YAML bằng thụt lề (không thêm
 * dependency npm nào). Trả về script đã bỏ thụt lề chung.
 */
function extractRunBlock(yamlText, stepName) {
  const lines = yamlText.split(/\r?\n/);
  const indentOf = line => line.length - line.replace(/^ */, '').length;

  const startIdx = lines.findIndex(l => l.trim() === `- name: ${stepName}`);
  if (startIdx === -1) throw new Error(`Không tìm thấy step "${stepName}" trong static.yml`);

  const dashIndent = indentOf(lines[startIdx]);
  const keyIndent = dashIndent + 2;

  let runIdx = -1;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (lines[i].trim() === '') continue;
    const ind = indentOf(lines[i]);
    if (ind <= dashIndent) break; // đã sang step khác
    if (ind === keyIndent && /^run:\s*\|\s*$/.test(lines[i].trim())) {
      runIdx = i;
      break;
    }
  }
  if (runIdx === -1) throw new Error(`Step "${stepName}" không có khối "run: |"`);

  const body = [];
  for (let i = runIdx + 1; i < lines.length; i++) {
    if (lines[i].trim() === '') {
      body.push('');
      continue;
    }
    if (indentOf(lines[i]) <= keyIndent) break;
    body.push(lines[i]);
  }

  const indents = body.filter(l => l !== '').map(indentOf);
  if (indents.length === 0) throw new Error(`Khối run của step "${stepName}" rỗng`);
  const minIndent = Math.min(...indents);
  return body.map(l => (l === '' ? '' : l.slice(minIndent))).join('\n').replace(/\s+$/, '') + '\n';
}

// ============================================================================
// TIỆN ÍCH: TÌM BASH DÙNG ĐƯỢC
// ============================================================================
/**
 * Trên Windows PHẢI tránh C:\Windows\System32\bash.exe (đó là WSL, thấy hệ
 * thống file khác hẳn) — tìm bash của Git for Windows thay thế.
 */
function findBash() {
  if (process.platform !== 'win32') return 'bash';

  const candidates = [];
  // where.exe là file thật trên Windows — gọi trực tiếp, không qua shell.
  const where = spawnSync('where', ['git'], { encoding: 'utf8' });
  if (where.status === 0 && where.stdout) {
    where.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean).forEach(gitExe => {
      const gitRoot = path.resolve(path.dirname(gitExe), '..');
      candidates.push(path.join(gitRoot, 'bin', 'bash.exe'));
    });
  }
  candidates.push('C:\\Program Files\\Git\\bin\\bash.exe');
  candidates.push('C:\\Program Files (x86)\\Git\\bin\\bash.exe');

  for (const candidate of candidates) {
    if (/\\System32\\/i.test(candidate)) continue;
    if (!fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'echo ok'], { encoding: 'utf8' });
    if (probe.status === 0 && /ok/.test(probe.stdout || '')) return candidate;
  }
  return null;
}

// ============================================================================
// TIỆN ÍCH: THƯ MỤC TẠM MÔ PHỎNG BẢN CHECKOUT
// ============================================================================
/** Thư mục nội bộ mà bước quét rò rỉ phải chặn nếu chúng lọt vào _site. */
const INTERNAL_DIRS = ['data', 'tests', 'tasks', 'scripts', '.antigravity', '.github'];

/**
 * Bản checkout giả: 2 trang + js/ + css/, CỘNG các thư mục nội bộ rỗng và một
 * file CSV mồi ở gốc.
 *
 * Mồi là phần quan trọng: fixture chỉ có trang + js/ + css/ thì bước quét rò
 * rỉ không có gì để tìm, nên xoá hẳn vòng kiểm thư mục nội bộ khỏi workflow
 * vẫn làm test xanh. Có mồi thì khẳng định "_site đúng 5 mục" ở test D mới
 * thật sự chứng minh bước publish không copy thừa.
 */
function createCheckoutFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-manifest-'));
  cleanCode.PAGES.forEach(page => {
    fs.copyFileSync(path.join(ROOT, page), path.join(dir, page));
  });
  ['js', 'css'].forEach(sub => {
    fs.mkdirSync(path.join(dir, sub));
    fs.readdirSync(path.join(ROOT, sub), { withFileTypes: true })
      .filter(entry => entry.isFile())
      .forEach(entry => {
        fs.copyFileSync(path.join(ROOT, sub, entry.name), path.join(dir, sub, entry.name));
      });
  });
  INTERNAL_DIRS.forEach(sub => fs.mkdirSync(path.join(dir, sub)));
  // Mồi CSV: chỉ có dòng tiêu đề, không phải dữ liệu thật.
  fs.writeFileSync(path.join(dir, 'bang_cong_moi.csv'), 'ho_ten,so_ca\n', 'utf8');
  return dir;
}

/** Ghi script ra file .sh (chuẩn hoá LF) rồi chạy bằng bash với cwd = thư mục tạm. */
function runShellBlock(bashExe, dir, script, fileName) {
  fs.writeFileSync(path.join(dir, fileName), script.replace(/\r\n/g, '\n'), 'utf8');
  const result = spawnSync(bashExe, [fileName], { cwd: dir, encoding: 'utf8' });
  return {
    status: result.status,
    output: `${result.stdout || ''}\n${result.stderr || ''}`
  };
}

function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    // Thư mục tạm còn sót không làm sai kết quả test.
  }
}

function listDir(dir) {
  return fs.readdirSync(dir).sort();
}

/**
 * Sửa VĂN BẢN THÔ của một trang trong fixture.
 * Cố ý không đi qua collectPageRefs: nếu lấy danh sách thẻ từ chính bản cài
 * đặt thì ca thử nghiệm sẽ thừa hưởng đúng điểm mù cần phát hiện.
 */
function mutatePage(dir, page, replacer) {
  const file = path.join(dir, page);
  const html = fs.readFileSync(file, 'utf8');
  const next = replacer(html);
  assert.notStrictEqual(next, html, `Không chèn được ca thử nghiệm vào ${page}`);
  fs.writeFileSync(file, next, 'utf8');
}

/**
 * ORACLE ĐỘC LẬP: dò thẻ bằng mẫu lỏng nhất có thể — nháy kép, nháy đơn và cả
 * thuộc tính KHÔNG nháy. Mục đích là không dùng lại mẫu của bản cài đặt, nên
 * cách viết nào collectPageRefs không thấy sẽ hiện ra ở đây.
 *
 * @param {string} html Nội dung HTML thô.
 * @returns {Array<{tag: string, attr: string, value: string}>}
 */
function looseTagRefs(html) {
  const stripped = html.replace(/<!--[\s\S]*?-->/g, '');
  const found = [];
  [
    { tag: 'script', attr: 'src' },
    { tag: 'link', attr: 'href' }
  ].forEach(spec => {
    const re = new RegExp(
      `<${spec.tag}\\b[^>]*?\\s${spec.attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^"'\\s>]+))`,
      'gi'
    );
    let m;
    while ((m = re.exec(stripped)) !== null) {
      const value = [m[1], m[2], m[3]].find(v => v !== undefined);
      found.push({ tag: spec.tag, attr: spec.attr, value });
    }
  });
  return found;
}

// ============================================================================
// CHUẨN BỊ DỮ LIỆU — KHÔNG ĐƯỢC NÉM Ở PHẠM VI MODULE
// ============================================================================
// Đổi tên step trong static.yml là thao tác mà chính bộ test này canh, nên nó
// cũng là thao tác dễ làm phần chuẩn bị này ném nhất. Nếu để ném ở phạm vi
// module thì node in stack trace thô: không có dòng ✗ [FAIL], không có dòng
// TỔNG KẾT, và runner đọc ra "0/0 PASS" rồi vẫn in tiêu đề 100%.
let setupError = null;
let publishBlock = '';
let leakBlock = '';
let pageRefs = [];
let expectedJs = [];
let expectedCss = [];

try {
  const workflowText = fs.readFileSync(WORKFLOW, 'utf8');
  publishBlock = extractRunBlock(workflowText, STEP_PUBLISH);
  leakBlock = extractRunBlock(workflowText, STEP_LEAK);
  pageRefs = cleanCode.collectPageRefs(ROOT);
  expectedJs = [...new Set(pageRefs.filter(r => r.kind === 'js').map(r => path.basename(r.ref)))].sort();
  expectedCss = [...new Set(pageRefs.filter(r => r.kind === 'css').map(r => path.basename(r.ref)))].sort();
} catch (err) {
  setupError = err;
}

/** Mọi test gọi hàm này trước để lỗi chuẩn bị thành một ✗ [FAIL] có tên. */
function requireSetup() {
  if (setupError) {
    throw new Error(`Không chuẩn bị được dữ liệu kiểm thử: ${setupError.message}`);
  }
}

// ============================================================================
// GROUP 0: ĐỌC ĐƯỢC CÁC NGUỒN MÀ BỘ TEST NÀY SOI
// ============================================================================
runTest('0: Đọc được static.yml (2 step) và 2 trang HTML', () => {
  requireSetup();
  assert.ok(publishBlock.trim().length > 0, `Khối run của step "${STEP_PUBLISH}" rỗng`);
  assert.ok(leakBlock.trim().length > 0, `Khối run của step "${STEP_LEAK}" rỗng`);
});

// ============================================================================
// GROUP 1: THAM CHIẾU TĨNH TRONG HAI TRANG
// ============================================================================
runTest('A: Mọi tham chiếu js/ và css/ trong 2 trang đều an toàn và file có thật', () => {
  requireSetup();
  assert.ok(pageRefs.length > 0, 'Không đọc được tham chiếu nào từ index.html/admin.html');
  assert.ok(expectedJs.length > 0, 'Hai trang phải nạp ít nhất một file JS nội bộ');
  assert.ok(expectedCss.length > 0, 'Hai trang phải nạp ít nhất một stylesheet nội bộ');

  pageRefs.forEach(ref => {
    assert.ok(ref.safe, `${ref.page} nạp tham chiếu sai quy ước: "${ref.raw}"`);
    assert.ok(fs.existsSync(path.join(ROOT, ref.ref)),
      `${ref.page} nạp ${ref.ref} nhưng file không tồn tại trong repo`);
  });
});

runTest('A2: Không thẻ <script src>/<link href> nào ẩn được khỏi bộ dò của bước publish', () => {
  requireSetup();

  cleanCode.PAGES.forEach(page => {
    const internalRefs = pageRefs.filter(r => r.page === page).map(r => r.raw);
    const internalSet = new Set(internalRefs);
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const loose = looseTagRefs(html);

    assert.ok(loose.length > 0, `${page} phải có ít nhất một thẻ mang src/href`);

    let externals = 0;
    loose.forEach(tag => {
      assert.ok(typeof tag.value === 'string' && tag.value !== '',
        `${page} có thẻ <${tag.tag}> mà không đọc được giá trị ${tag.attr}=`);
      if (cleanCode.EXTERNAL_REF_PATTERN.test(tag.value)) {
        externals++;
        return;
      }
      assert.ok(internalSet.has(tag.value),
        `${page}: thẻ <${tag.tag} ${tag.attr}="${tag.value}"> KHÔNG được bộ dò nhìn thấy — ` +
        'bước publish sẽ bỏ qua nó, trang live 404 mà mọi guard vẫn xanh');
    });

    // Đối soát số lượng: thẻ nào oracle đọc không ra giá trị, hoặc bản cài đặt
    // đếm thừa/thiếu, đều lộ ra ở đây.
    assert.strictEqual(loose.length, internalRefs.length + externals,
      `${page}: oracle thấy ${loose.length} thẻ nhưng bộ dò chỉ khớp ` +
      `${internalRefs.length} nội bộ + ${externals} ngoài`);
  });
});

// ============================================================================
// GROUP 2: DANH SÁCH KIỂM TRA CỦA clean_code.js
// ============================================================================
runTest('B: collectJsFiles() phủ cả thẻ <script> của 2 trang lẫn mọi file js/*.js trên đĩa', () => {
  requireSetup();
  const collected = cleanCode.collectJsFiles(ROOT);

  const fromTags = [...new Set(pageRefs.filter(r => r.kind === 'js').map(r => r.ref))].sort();
  fromTags.forEach(ref => {
    assert.ok(collected.includes(ref), `clean_code.js bỏ sót file được trang nạp: ${ref}`);
  });

  const onDisk = fs.readdirSync(path.join(ROOT, 'js'), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
    .map(entry => `js/${entry.name}`)
    .sort();
  onDisk.forEach(ref => {
    assert.ok(collected.includes(ref), `clean_code.js bỏ sót file trong js/: ${ref}`);
  });

  assert.deepStrictEqual(collected, [...collected].sort(), 'Danh sách phải được sắp xếp');
  assert.strictEqual(collected.length, new Set(collected).size, 'Danh sách không được trùng lặp');
});

runTest('B2: clean_code.js và workflow dùng CÙNG mẫu tên, không lệch dấu gạch ngang', () => {
  requireSetup();
  // Trước đây JS cấm dấu "-" mà CSS lại cho phép, không có lý do nào. Hai mẫu
  // lệch nhau thì một tên kebab-case hợp lệ bên CSS lại bị chặn bên JS.
  assert.ok(cleanCode.JS_REF_PATTERN.test('js/web-backup2.js'),
    'Mẫu JS phải cho phép dấu gạch ngang như mẫu CSS');
  assert.ok(cleanCode.CSS_REF_PATTERN.test('css/style-dark.css'),
    'Mẫu CSS phải cho phép dấu gạch ngang');
  assert.ok(!cleanCode.JS_REF_PATTERN.test('js/../data/x.js'), 'Mẫu JS phải chặn thoát thư mục');
  assert.ok(!cleanCode.JS_REF_PATTERN.test('js/Admin.js'), 'Mẫu JS phải chặn chữ hoa');

  assert.ok(publishBlock.includes("'^js/[a-z0-9_-]+\\.js$'"),
    'Khối publish phải dùng đúng mẫu tên JS như clean_code.js (kể cả dấu gạch ngang)');
  assert.ok(publishBlock.includes("'^css/[a-z0-9_-]+\\.css$'"),
    'Khối publish phải dùng đúng mẫu tên CSS như clean_code.js');
});

// ============================================================================
// GROUP 3: KHỐI BASH CỦA WORKFLOW KHÔNG CÒN HARDCODE TÊN MODULE
// ============================================================================
runTest('C: Bước "Chuẩn bị thư mục publish" đọc 2 trang và không liệt kê tay module nào', () => {
  requireSetup();
  assert.ok(/\bindex\.html\b/.test(publishBlock), 'Khối publish phải đọc index.html');
  assert.ok(/\badmin\.html\b/.test(publishBlock), 'Khối publish phải đọc admin.html');

  // CHỈ soi phần LỆNH. Bản trước quét cả chú thích tiếng Việt của bước này,
  // nên một module tên "log", "ref", "module" hay "trang" làm test đỏ oan kèm
  // thông báo nói ngược sự thật, dù bước publish xử lý module đó hoàn hảo.
  const code = publishBlock.split('\n').filter(line => !/^\s*#/.test(line)).join('\n');

  // Đúng hình dạng đã gây ra bug: `for f in cloud_sync month_calendar ...; do`
  assert.ok(!/\bfor\s+\w+\s+in\s+[A-Za-z0-9_]+(\s+[A-Za-z0-9_]+)+\s*;\s*do\b/.test(code),
    'Khối publish vẫn liệt kê tay danh sách module trong một vòng for');

  const basenames = fs.readdirSync(path.join(ROOT, 'js'), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
    .map(entry => entry.name);
  basenames.forEach(name => {
    assert.ok(!code.includes(name),
      `Khối publish vẫn hardcode file "${name}" — thêm module mới sẽ lại làm deploy chết`);
  });

  fs.readdirSync(path.join(ROOT, 'css'), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.css'))
    .forEach(entry => {
      assert.ok(!code.includes(entry.name),
        `Khối publish vẫn hardcode "${entry.name}" — đổi/thêm file CSS sẽ bị 404 âm thầm`);
    });
});

// ============================================================================
// GROUP 4: CHẠY THẬT KHỐI BASH CỦA WORKFLOW (HÀNH VI)
// ============================================================================
const bashExe = findBash();

const BEHAVIOUR_TESTS = [
  ['D', 'Chạy thật khối publish -> _site đúng bằng tập file 2 trang nạp'],
  ['E', 'Khối publish THẤT BẠI khi trang nạp file thiếu hoặc tham chiếu sai quy ước'],
  ['F', 'Bộ dò thẻ không lệ thuộc cách viết: nháy đơn, khoảng trắng quanh "=", thẻ đã comment'],
  ['G', 'Bước quét rò rỉ thật sự chặn khi bản publish lọt thư mục nội bộ hoặc file CSV']
];

if (!bashExe) {
  const reason = 'Không tìm thấy bash dùng được (Git Bash trên Windows / bash trên Linux-macOS)';
  BEHAVIOUR_TESTS.forEach(([id, desc]) => {
    if (process.env.CI || process.env.GITHUB_ACTIONS) {
      // Trên CI thì KHÔNG được bỏ qua: đây chính là nơi khối bash này chạy thật.
      runTest(`${id}: ${desc}`, () => {
        throw new Error(reason);
      });
    } else {
      console.log(`  ⚠ BỎ QUA (không có bash): ${id}: ${desc} — ${reason}`);
    }
  });
} else {
  runTest('D: Chạy thật khối publish -> _site đúng bằng tập file 2 trang nạp', () => {
    requireSetup();
    const dir = createCheckoutFixture();
    try {
      const run = runShellBlock(bashExe, dir, publishBlock, 'publish_step.sh');
      assert.strictEqual(run.status, 0, `Khối publish thất bại:\n${run.output}`);

      const site = path.join(dir, '_site');
      assert.deepStrictEqual(listDir(site), ['.nojekyll', 'admin.html', 'css', 'index.html', 'js'],
        'Thư mục _site chứa đúng 2 trang + .nojekyll + css/ + js/, không gì khác');
      assert.deepStrictEqual(listDir(path.join(site, 'js')), expectedJs,
        '_site/js phải đúng bằng tập JS mà 2 trang nạp (không thiếu, không thừa)');
      assert.deepStrictEqual(listDir(path.join(site, 'css')), expectedCss,
        '_site/css phải đúng bằng tập stylesheet mà 2 trang nạp');

      const leak = runShellBlock(bashExe, dir, leakBlock, 'leak_step.sh');
      assert.strictEqual(leak.status, 0, `Bước quét dữ liệu nhạy cảm báo lỗi:\n${leak.output}`);
    } finally {
      removeDir(dir);
    }
  });

  runTest('E: Khối publish THẤT BẠI khi trang nạp file thiếu hoặc tham chiếu sai quy ước', () => {
    requireSetup();

    // Chạy bản CHƯA chèn lỗi trước. Nếu khối publish đã hỏng từ trước thì hai
    // khẳng định notStrictEqual bên dưới sẽ "đạt" vì lý do sai, rồi thông báo
    // lại đẩy người sửa đi tìm một bug không hề tồn tại.
    const dirClean = createCheckoutFixture();
    try {
      const baseline = runShellBlock(bashExe, dirClean, publishBlock, 'publish_step.sh');
      assert.strictEqual(baseline.status, 0,
        `Khối publish đã hỏng từ TRƯỚC khi chèn ca thử nghiệm:\n${baseline.output}`);
    } finally {
      removeDir(dirClean);
    }

    // E.1 — thẻ <script> trỏ tới file không tồn tại
    const dirMissing = createCheckoutFixture();
    try {
      mutatePage(dirMissing, 'admin.html', html => {
        assert.ok(html.includes('</body>'), 'admin.html phải có thẻ </body> để chèn ca thử nghiệm');
        return html.replace('</body>', '  <script src="js/khong_ton_tai.js?v=x"></script>\n</body>');
      });

      const run = runShellBlock(bashExe, dirMissing, publishBlock, 'publish_step.sh');
      assert.ok(run.status !== 0 && run.output.includes('khong_ton_tai'),
        'Trang nạp js/khong_ton_tai.js thì khối publish phải thất bại VÀ nêu tên file thiếu, ' +
        `nhưng kết quả là status=${run.status}:\n${run.output}`);
    } finally {
      removeDir(dirMissing);
    }

    // E.2 — tham chiếu thoát ra ngoài js/ phải bị chặn, không bị bỏ qua
    const dirUnsafe = createCheckoutFixture();
    try {
      mutatePage(dirUnsafe, 'admin.html', html =>
        html.replace('</body>', '  <script src="js/../data/x.js"></script>\n</body>'));

      const run = runShellBlock(bashExe, dirUnsafe, publishBlock, 'publish_step.sh');
      assert.ok(run.status !== 0 && run.output.includes('../data'),
        'Tham chiếu js/../data/x.js phải làm bước publish thất bại VÀ được nêu tên trong log, ' +
        `nhưng kết quả là status=${run.status}:\n${run.output}`);
    } finally {
      removeDir(dirUnsafe);
    }
  });

  runTest('F: Bộ dò thẻ không lệ thuộc cách viết: nháy đơn, khoảng trắng quanh "=", thẻ đã comment', () => {
    requireSetup();

    // F.1 — nháy đơn. Trước đây bộ dò khớp đúng chuỗi src=" nên thẻ này bị bỏ
    // qua: publish exit 0, _site thiếu module, trang live 404, guard vẫn xanh.
    const dirQuote = createCheckoutFixture();
    try {
      mutatePage(dirQuote, 'admin.html', html =>
        html.replace(/<script src="(js\/[a-z0-9_-]+\.js\?v=[^"]*)"><\/script>/,
          "<script src='$1'></script>"));

      const run = runShellBlock(bashExe, dirQuote, publishBlock, 'publish_step.sh');
      assert.strictEqual(run.status, 0, `Thẻ viết bằng nháy đơn làm khối publish thất bại:\n${run.output}`);
      assert.deepStrictEqual(listDir(path.join(dirQuote, '_site', 'js')), expectedJs,
        'Thẻ viết bằng nháy đơn phải được publish y như thẻ nháy kép');
    } finally {
      removeDir(dirQuote);
    }

    // F.2 — khoảng trắng quanh dấu "="
    const dirSpaced = createCheckoutFixture();
    try {
      mutatePage(dirSpaced, 'admin.html', html =>
        html.replace(/<script src="(js\/[a-z0-9_-]+\.js)/, '<script src = "$1'));

      const run = runShellBlock(bashExe, dirSpaced, publishBlock, 'publish_step.sh');
      assert.strictEqual(run.status, 0, `Thẻ có khoảng trắng quanh "=" làm khối publish thất bại:\n${run.output}`);
      assert.deepStrictEqual(listDir(path.join(dirSpaced, '_site', 'js')), expectedJs,
        'Thẻ có khoảng trắng quanh "=" phải được publish y như thẻ viết sát');
    } finally {
      removeDir(dirSpaced);
    }

    // F.3 — nghỉ hưu module: comment thẻ lại rồi xoá file KHÔNG được làm CI đỏ
    const dirRetired = createCheckoutFixture();
    try {
      mutatePage(dirRetired, 'admin.html', html =>
        html.replace('</body>', '  <!-- <script src="js/da_nghi_huu.js?v=x"></script> -->\n</body>'));

      const run = runShellBlock(bashExe, dirRetired, publishBlock, 'publish_step.sh');
      assert.strictEqual(run.status, 0,
        `Thẻ đã comment cho file không tồn tại vẫn làm deploy chết:\n${run.output}`);
      assert.deepStrictEqual(listDir(path.join(dirRetired, '_site', 'js')), expectedJs,
        'Thẻ đã comment không được ảnh hưởng danh sách publish');
    } finally {
      removeDir(dirRetired);
    }

    // F.4 — ngược lại: thẻ đã comment KHÔNG được giữ file chết trong bản publish
    const dirDead = createCheckoutFixture();
    try {
      fs.writeFileSync(path.join(dirDead, 'js', 'da_nghi_huu.js'), '// module đã nghỉ hưu\n', 'utf8');
      mutatePage(dirDead, 'admin.html', html =>
        html.replace('</body>', '  <!-- <script src="js/da_nghi_huu.js?v=x"></script> -->\n</body>'));

      const run = runShellBlock(bashExe, dirDead, publishBlock, 'publish_step.sh');
      assert.strictEqual(run.status, 0, `Khối publish thất bại:\n${run.output}`);
      assert.deepStrictEqual(listDir(path.join(dirDead, '_site', 'js')), expectedJs,
        'File chỉ còn được tham chiếu trong comment không được publish nữa');
    } finally {
      removeDir(dirDead);
    }

    // F.5 — chốt chặn ĐỘC LẬP: cách viết nào lọt khỏi bộ dò thẻ (ở đây là nạp
    // động trong script nội tuyến) cũng phải làm bước này thất bại, chứ không
    // âm thầm sinh ra trang 404.
    const dirDynamic = createCheckoutFixture();
    try {
      mutatePage(dirDynamic, 'admin.html', html =>
        html.replace('</body>',
          '  <script>var s = document.createElement("script"); s.src = "js/nap_dong.js";</script>\n</body>'));

      const run = runShellBlock(bashExe, dirDynamic, publishBlock, 'publish_step.sh');
      assert.ok(run.status !== 0 && run.output.includes('nap_dong'),
        'Tham chiếu js/nap_dong.js nằm ngoài thẻ <script src> vẫn phải làm bước publish thất bại ' +
        `VÀ được nêu tên trong log, nhưng kết quả là status=${run.status}:\n${run.output}`);
    } finally {
      removeDir(dirDynamic);
    }
  });

  runTest('G: Bước quét rò rỉ thật sự chặn khi bản publish lọt thư mục nội bộ hoặc file CSV', () => {
    requireSetup();
    const dir = createCheckoutFixture();
    try {
      const run = runShellBlock(bashExe, dir, publishBlock, 'publish_step.sh');
      assert.strictEqual(run.status, 0, `Khối publish thất bại:\n${run.output}`);
      const site = path.join(dir, '_site');

      // G.1 — thư mục nội bộ lọt vào bản publish
      fs.mkdirSync(path.join(site, 'data'));
      let leak = runShellBlock(bashExe, dir, leakBlock, 'leak_step.sh');
      assert.ok(leak.status !== 0 && leak.output.includes('data'),
        `_site/data bị publish mà bước quét vẫn báo sạch (status=${leak.status}):\n${leak.output}`);
      fs.rmSync(path.join(site, 'data'), { recursive: true, force: true });

      // G.2 — file CSV (chứa PII) lọt vào bản publish
      fs.writeFileSync(path.join(site, 'bang_cong_moi.csv'), 'ho_ten,so_ca\n', 'utf8');
      leak = runShellBlock(bashExe, dir, leakBlock, 'leak_step.sh');
      assert.ok(leak.status !== 0 && leak.output.includes('csv'),
        `File .csv trong _site mà bước quét vẫn báo sạch (status=${leak.status}):\n${leak.output}`);
      fs.unlinkSync(path.join(site, 'bang_cong_moi.csv'));

      // G.3 — dọn mồi xong phải sạch lại, chứng tỏ 2 ca trên đỏ vì đúng nguyên nhân
      leak = runShellBlock(bashExe, dir, leakBlock, 'leak_step.sh');
      assert.strictEqual(leak.status, 0, `Bản publish sạch mà bước quét vẫn báo lỗi:\n${leak.output}`);
    } finally {
      removeDir(dir);
    }
  });
}

// ============================================================================
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passed}/${total} TESTS ĐẠT CHUẨN (${Math.floor((passed / (total || 1)) * 100)}%)`);
console.log('================================================================\n');

process.exit(passed === total && total > 0 ? 0 : 1);
