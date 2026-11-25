/**
 * ==============================================================================
 * SCRIPT: CLEAN & VALIDATE CODEBASE CHO DỰ ÁN BAN TUYỂN SINH HCM-UTE
 * ==============================================================================
 * Chạy: node scripts/clean_code.js
 * Quét toàn bộ mã nguồn:
 * 1. Kiểm tra cú pháp JavaScript
 * 2. Rà soát console.log debug và dead code
 * 3. Kiểm tra tính toàn vẹn thẻ HTML
 * 4. Chạy toàn bộ test suites
 *
 * File này vừa là CLI vừa là module: phần CLI nằm trong `require.main === module`
 * nên tests/deploy_manifest.test.js có thể require() để dùng collectJsFiles()
 * mà không chạy lại bộ kiểm thử.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

/** Hai trang quyết định file nào thực sự được nạp lúc chạy. */
const PAGES = ['index.html', 'admin.html'];

/**
 * Mẫu tên theo quy ước dự án — khớp ĐÚNG mẫu mà workflow deploy chấp nhận:
 * chữ thường, chữ số, dấu gạch dưới và gạch ngang. Hai mẫu phải đối xứng,
 * nếu không một tên kebab-case hợp lệ bên CSS lại bị chặn bên JS.
 */
const JS_REF_PATTERN = /^js\/[a-z0-9_-]+\.js$/;
const CSS_REF_PATTERN = /^css\/[a-z0-9_-]+\.css$/;

/** Tài nguyên ngoài: có scheme (https:, data:) hoặc mở đầu bằng // */
const EXTERNAL_REF_PATTERN = /^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/\/)/;

/**
 * Cắt mọi khối <!-- ... --> khỏi HTML trước khi dò thẻ.
 * Thẻ đã comment lại KHÔNG còn là thẻ đang nạp: nghỉ hưu một module bằng cách
 * comment thẻ rồi xoá file không được làm CI đỏ với thông báo "trang nạp file
 * không tồn tại", và thẻ đã comment cũng không được giữ file chết trong bản
 * publish mãi mãi. Bước [3/4] bên dưới vốn đã cắt comment trước khi đếm <div>.
 *
 * @param {string} html Nội dung HTML thô.
 * @returns {string} HTML đã bỏ phần comment.
 */
function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * Trích mọi tham chiếu tài nguyên NỘI BỘ của các trang HTML.
 *
 * Phải khớp ĐÚNG cách bước "Chuẩn bị thư mục publish" trong
 * .github/workflows/static.yml dò thẻ, nếu không guard cục bộ và workflow sẽ
 * nói hai chuyện khác nhau. Ba điểm quan trọng:
 *   - Nhận cả nháy đơn và nháy kép, cho phép khoảng trắng quanh "=". Bản
 *     trước chỉ khớp đúng chuỗi src=" nên <script src='js/x.js'> không được
 *     tính: file không được publish mà mọi guard vẫn xanh, đúng loại lỗi
 *     404 âm thầm mà lớp kiểm tra này sinh ra để chặn.
 *   - Chỉ dò trong thẻ mở <script>/<link>, nên <img data-src="js/x.js"> hay
 *     một chuỗi "js/x.js" trong văn bản không bị tính là thẻ đang nạp.
 *   - Bỏ qua tham chiếu ngoài (Firebase trên gstatic, font Google, favicon
 *     data URI); mọi tham chiếu nội bộ còn lại phải khớp mẫu an toàn, kể cả
 *     khi nó nằm ngoài js/ và css/ — khi đó safe = false để gọi thành lỗi
 *     chứ không bị bỏ qua âm thầm.
 *
 * @param {string} rootDir Thư mục gốc repo.
 * @param {string[]} pages Danh sách trang cần đọc.
 * @returns {Array<{page: string, kind: string, ref: string, raw: string, safe: boolean}>}
 */
function collectPageRefs(rootDir = ROOT, pages = PAGES) {
  const refs = [];
  pages.forEach(page => {
    const fullPath = path.join(rootDir, page);
    if (!fs.existsSync(fullPath)) {
      // Workflow deploy báo đúng tình huống này bằng một dòng rõ ràng; ở đây
      // cũng phải vậy, không để ENOENT thô làm hỏng cả bộ test.
      throw new Error(`Không tìm thấy trang ${page} trong ${rootDir}`);
    }
    const html = stripHtmlComments(fs.readFileSync(fullPath, 'utf8'));
    [
      { tag: 'script', attr: 'src' },
      { tag: 'link', attr: 'href' }
    ].forEach(spec => {
      const re = new RegExp(
        `<${spec.tag}\\b[^>]*?\\s${spec.attr}\\s*=\\s*["']([^"']*)["']`,
        'gi'
      );
      let m;
      while ((m = re.exec(html)) !== null) {
        const raw = m[1];
        if (EXTERNAL_REF_PATTERN.test(raw)) continue;
        const ref = raw.replace(/\?.*$/, '');
        const kind = ref.startsWith('css/') ? 'css' : 'js';
        const pattern = kind === 'css' ? CSS_REF_PATTERN : JS_REF_PATTERN;
        refs.push({ page, kind, ref, raw, safe: pattern.test(ref) });
      }
    });
  });
  return refs;
}

/**
 * Danh sách file JS cần kiểm tra: hợp của
 *   (a) mọi <script src="js/..."> trong index.html + admin.html, và
 *   (b) mọi file *.js nằm trực tiếp trong js/.
 * Nhờ (a) mà module được nạp nhưng bị xoá khỏi đĩa vẫn bị phát hiện, nhờ (b)
 * mà module mới thêm vào js/ không bao giờ lọt khỏi vòng kiểm tra cú pháp.
 *
 * @param {string} rootDir Thư mục gốc repo.
 * @returns {string[]} Đường dẫn tương đối, đã sắp xếp và bỏ trùng.
 */
function collectJsFiles(rootDir = ROOT) {
  const files = new Set();
  collectPageRefs(rootDir)
    .filter(r => r.kind === 'js')
    .forEach(r => files.add(r.ref));

  const jsDir = path.join(rootDir, 'js');
  if (fs.existsSync(jsDir)) {
    fs.readdirSync(jsDir, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
      .forEach(entry => files.add(`js/${entry.name}`));
  }

  return [...files].sort();
}

module.exports = {
  ROOT,
  PAGES,
  JS_REF_PATTERN,
  CSS_REF_PATTERN,
  EXTERNAL_REF_PATTERN,
  stripHtmlComments,
  collectPageRefs,
  collectJsFiles
};

if (require.main === module) {
  console.log('================================================================');
  console.log('🧹 BẮT ĐẦU QUY TRÌNH CLEAN & VALIDATE PROJECT');
  console.log('================================================================');

  // 1. Kiểm tra cú pháp JS
  console.log('\n[1/4] Kiểm tra cú pháp JavaScript:');

  // Trang nạp file không tồn tại hoặc tên không an toàn là LỖI. Trước đây
  // danh sách hardcode + guard fs.existsSync() khiến trường hợp này bị bỏ
  // qua âm thầm, nên deploy mới là nơi đầu tiên phát hiện ra.
  let refFailures = 0;
  let pageRefs;
  try {
    pageRefs = collectPageRefs();
  } catch (e) {
    // Thiếu trang là lỗi cấu hình, phải in một dòng đọc được như workflow
    // deploy làm, không để stack trace ENOENT thô.
    console.error(`  ❌ [Không đọc được trang] ${e.message}`);
    process.exit(1);
  }
  pageRefs.forEach(r => {
    if (!r.safe) {
      console.error(
        `  ❌ [Tham chiếu sai quy ước] ${r.page} nạp "${r.raw}" — chỉ cho phép ` +
        'js/<tên>.js hoặc css/<tên>.css với chữ thường, chữ số, _ và -'
      );
      refFailures++;
    } else if (!fs.existsSync(path.join(ROOT, r.ref))) {
      console.error(`  ❌ [Thiếu file] ${r.page} nạp ${r.ref} nhưng file không tồn tại`);
      refFailures++;
    }
  });
  if (refFailures > 0) {
    console.error(`\n❌ Có ${refFailures} tham chiếu tài nguyên hỏng trong HTML.`);
    process.exit(1);
  }

  const jsFiles = collectJsFiles();

  jsFiles.forEach(file => {
    const fullPath = path.join(ROOT, file);
    try {
      execSync(`node --check "${fullPath}"`);
      console.log(`  ✓ [Cú pháp hợp lệ] ${file}`);
    } catch (e) {
      console.error(`  ❌ [Lỗi cú pháp] ${file}: ${e.message}`);
      process.exit(1);
    }
  });

  // 2. Kiểm tra console.log debug
  console.log('\n[2/4] Rà soát console.log trong mã nguồn cốt lõi:');
  let totalLogs = 0;
  jsFiles.forEach(file => {
    const fullPath = path.join(ROOT, file);
    const lines = fs.readFileSync(fullPath, 'utf8').split('\n');
    lines.forEach(line => {
      if (line.includes('console.log(') && !line.trim().startsWith('//')) {
        totalLogs++;
      }
    });
  });
  console.log(`  ✓ Đã rà soát: Tổng cộng ${totalLogs} lệnh console.log (giữ lại các log thông báo hệ thống và test runners).`);

  // 3. Kiểm tra thẻ đóng HTML
  console.log('\n[3/4] Kiểm tra tính cân bằng thẻ <div> trong HTML:');
  let divBalanceFailures = 0;
  PAGES.forEach(htmlFile => {
    // Không còn guard fs.existsSync ở đây: collectPageRefs() phía trên đã báo
    // lỗi rõ ràng nếu thiếu trang, nên guard cũ chỉ còn tác dụng BỎ QUA âm
    // thầm phần kiểm tra này.
    const fullPath = path.join(ROOT, htmlFile);
    // Loại bỏ comment & <script> trước khi đếm, nếu không thẻ nằm trong
    // comment hoặc trong chuỗi template literal sẽ làm sai lệch đếm.
    const raw = fs.readFileSync(fullPath, 'utf8');
    const content = stripHtmlComments(raw)
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const openDivs = (content.match(/<div[\s>]/gi) || []).length;
    const closeDivs = (content.match(/<\/div>/gi) || []).length;
    if (openDivs === closeDivs) {
      console.log(`  ✓ [HTML Cân Bằng] ${htmlFile}: ${openDivs} <div> và ${closeDivs} </div>`);
    } else {
      // Trước đây chỉ console.warn rồi vẫn exit 0 -> HTML hỏng vẫn pass CI.
      console.error(`  ❌ [Thẻ không cân bằng] ${htmlFile}: ${openDivs} mở vs ${closeDivs} đóng`);
      divBalanceFailures++;
    }
  });

  // 4. Chạy CI Test Harness
  console.log('\n[4/4] Khởi chạy bộ kiểm thử toàn hệ thống (tests/run_all_tests.js):');
  let testFailure = null;
  try {
    const testOutput = execSync('node tests/run_all_tests.js', { encoding: 'utf8', cwd: ROOT });
    const passMatch = testOutput.match(/TỔNG CỘNG:\s*(\d+)\/(\d+)/);
    if (!passMatch) {
      // Không tìm thấy dòng tổng kết nghĩa là output hỏng / mọi suite crash.
      // Trước đây trường hợp này lại bị báo là "thành công".
      testFailure = 'Không đọc được dòng tổng kết kiểm thử — có thể toàn bộ suite đã crash.';
    } else {
      const passed = Number(passMatch[1]);
      const total = Number(passMatch[2]);
      if (passed === total && total > 0) {
        console.log(`  🎉 Kết quả kiểm thử: ${passed}/${total} TESTS ĐẠT CHUẨN (100% SUCCESS)!`);
      } else {
        // Trước đây in "(100% SUCCESS)" bất kể tỉ lệ thực tế.
        testFailure = `Chỉ ${passed}/${total} test đạt — cần xử lý các test thất bại.`;
      }
    }
  } catch (e) {
    testFailure = e.message;
  }

  if (divBalanceFailures > 0) {
    console.error(`\n❌ Có ${divBalanceFailures} file HTML không cân bằng thẻ <div>.`);
  }
  if (testFailure) {
    console.error(`  ❌ Kiểm thử thất bại: ${testFailure}`);
  }
  if (divBalanceFailures > 0 || testFailure) {
    process.exit(1);
  }

  console.log('\n================================================================');
  console.log('✨ DỰ ÁN ĐÃ ĐƯỢC DỌN DẸP VÀ KIỂM ĐỊNH SẴN SÀNG TRIỂN KHAI!');
  console.log('================================================================\n');
}
