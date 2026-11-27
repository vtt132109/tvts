/**
 * Helper dùng chung cho các spec Playwright.
 *
 * Trước đây seed() và bộ chặn request ngoài miền nằm trong smoke.spec.js. Bước
 * 0.3 của kế hoạch thiết kế lại giao diện thêm ui.spec.js, nên hai hàm này được
 * tách ra đây để hai spec dùng CÙNG một bản — không nhân đôi rồi lệch nhau.
 * Hành vi giữ nguyên từng dòng so với bản trong smoke.spec.js.
 */

/**
 * Nạp localStorage/sessionStorage giả trước khi trang chạy script.
 * Chỉ seed MỘT lần cho mỗi tab (cờ tvts_e2e_seeded): nếu seed lại ở mỗi reload,
 * các bài test kiểm tra lưu/xoá sẽ luôn thấy dữ liệu fixture cũ và không bắt
 * được lỗi.
 */
async function seed(page, { local, session, testFlag = true, claim = null }) {
  await page.addInitScript(({ local, session, testFlag, claim }) => {
    if (testFlag) window.__TVTS_AUTH_TEST__ = true;
    if (sessionStorage.getItem('tvts_e2e_seeded') === '1') return;
    Object.entries(local || {}).forEach(([key, value]) => localStorage.setItem(key, value));
    Object.entries(session || {}).forEach(([key, value]) => sessionStorage.setItem(key, value));
    if (claim) {
      localStorage.setItem('ts_scheduler_claim_requests_v1', JSON.stringify([claim]));
    }
    sessionStorage.setItem('tvts_e2e_seeded', '1');
  }, { local, session, testFlag, claim });
}

/**
 * Chặn mọi request ra ngoài server test cục bộ (Firebase, Google Fonts…).
 * Test giao diện không được phụ thuộc mạng, và tuyệt đối không được ghi Cloud.
 */
async function blockExternalRequests(page) {
  await page.route('**/*', route => {
    const url = route.request().url();
    // Cho qua MỌI cổng của 127.0.0.1 chứ không chỉ 8137: khi chạy bộ e2e trên
    // một cổng khác (nhiều bản sao worktree chạy song song, mỗi bản một cổng)
    // thì bản cũ chặn luôn chính trang đang test, và mọi bài đều đỏ vì trang
    // không tải được — một thất bại rất khó đoán ra nguyên nhân.
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('data:')) {
      return route.continue();
    }
    return route.abort();
  });
}

module.exports = { seed, blockExternalRequests };
