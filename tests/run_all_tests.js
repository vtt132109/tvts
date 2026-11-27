/**
 * ==========================================================================
 * MASTER TEST RUNNER - HỆ THỐNG BAN TUYỂN SINH HCM-UTE
 * ==========================================================================
 * Thực thi tuần tự toàn bộ các bộ kiểm thử tự động của hệ thống:
 * 1. Thuật toán xếp ca Bipartite Matching & Luân phiên 4|5 tuần (Scheduler)
 * 2. Xác thực cán bộ, mã PIN & Bảo mật XSS escapeHtml (Auth & Security)
 * 3. Đóng/mở cổng, cờ publishSchedule & Tra cứu MSSV (Portal Visibility & Lookup)
 * 4. Quản lý sao lưu web 6 tháng & Auto-Pruning (Web Backup Manager)
 * 5. Hồi quy: khóa lại các bug đã phát hiện & sửa
 *    (tháng động, XSS toast, cloud sync event, payload, bảo mật)
 */

const { spawnSync } = require('child_process');
const path = require('path');

const suites = [
  { name: 'Thuật Toán Xếp Ca & Luân Phiên (Scheduler Engine)', script: 'scheduler.test.js' },
  { name: 'Xác Thực, Phân Quyền & Bảo Mật XSS (Auth & Security)', script: 'auth.test.js' },
  { name: 'Cổng Sinh Viên: Đóng/Mở & Tra Cứu MSSV (Portal Visibility & Lookup)', script: 'portal.test.js' },
  { name: 'Lịch Sử Ca Trực Cá Nhân Nhiều Tháng (Student Shift History)', script: 'shift_history.test.js' },
  { name: 'Nhật Ký Thao Tác Quản Trị (Admin Audit Log)', script: 'audit.test.js' },
  { name: 'Lớp Lưu Trữ IndexedDB & Khôi Phục Dữ Liệu (IndexedDB Store)', script: 'store.test.js' },
  { name: 'Tiện Ích Dùng Chung & Chống Lệch Module (Common Utils)', script: 'common.test.js' },
  { name: 'Firebase App Check (Tuỳ Chọn) & Header Bảo Vệ REST', script: 'app_check.test.js' },
  { name: 'Bỏ Login Cục Bộ & Mã Khôi Phục Thiết Bị', script: 'local_lockout.test.js' },
  { name: 'Gán Ca Thủ Công & Xếp Tự Động Phải Né (Manual Assignment)', script: 'manual_assignment.test.js' },
  { name: 'Quản Lý Sao Lưu Web 6 Tháng (Web Backup Manager)', script: 'backup.test.js' },
  { name: 'Quản Lý Sự Kiện & Bảng Chấm Công Tháng (Payroll & Events)', script: 'payroll_events.test.js' },
  { name: 'Lịch Tháng 4|5 Tuần, Ngày Lễ & Chuyển Kỳ (Month Calendar Foundation)', script: 'month_calendar_five_weeks.test.js' },
  { name: 'Đăng Ký Ca Rảnh Trọn Tháng & Hiển Thị Ngày (Monthly Registration)', script: 'monthly_registration.test.js' },
  { name: 'Đồng Bộ Đám Mây Đa Thiết Bị & Khắc Phục Tab Ẩn Danh (Cloud Sync Engine)', script: 'cloud_sync.test.js' },
  { name: 'Xác Thực MSSV Nghiêm Ngặt & Bảo Toàn Danh Sách 30 CTV (Strict MSSV Validation)', script: 'student_strict_validation.test.js' },
  { name: 'Lưu Trữ Đám Mây & Chống Ghi Đè Dữ Liệu Khi Tải Lại Trang (Cloud Persistence & Anti-Overwrite)', script: 'cloud_persistence.test.js' },
  { name: 'Điều Hướng Tháng, Hiển Thị Ngày & Tự Động Sao Lưu (Admin Month Navigation & Auto-Backup)', script: 'admin_month_navigation.test.js' },
  { name: 'Bảng Điều Hành Tháng 5 Tuần, Ngày Lễ & Chuyển Kỳ 12/2026 (Admin Five Weeks)', script: 'admin_five_weeks.test.js' },
  { name: 'Chuyển Kỳ 12/2026 Một Lần: Ca Rảnh Theo Ngày, Gán Tay Từ Lịch & Đẩy Cloud (Calendar Migration Fixes)', script: 'calendar_migration_fixes.test.js' },
  { name: 'Chuyển Kỳ 12/2026: Không Chặn Kéo Cloud, Ca Rảnh Biểu Mẫu Cũ & Nhánh Công Khai (Calendar Migration Publish)', script: 'calendar_migration_publish.test.js' },
  { name: 'Đồng Bộ Tài Khoản Cán Bộ Giữa Hai Máy (Credential Sync E2E)', script: 'credential_sync_e2e.test.js' },
  { name: 'Nhập CSV, Trùng MSSV & Cảnh Báo Vai Trò (CSV Import Validation)', script: 'csv_import.test.js' },
  { name: 'Luồng Hộp Nhập CSV/Google Form: Tháng Cũ, Dấu Số Tuần, Rút Ca & Tên Lệch (CSV Import Flow)', script: 'csv_import_flow.test.js' },
  { name: 'Cổng Sinh Viên: Năm Tuần Cuối, Lịch Tháng Trước & A11y Modal (Portal Bug Guards)', script: 'student_portal_bugs.test.js' },
  { name: 'Cổng Sinh Viên: Tháng 5 Tuần, Ngày Nghỉ Lễ & Lịch Đã Lưu (Student Five Weeks)', script: 'student_five_weeks.test.js' },
  { name: 'Cổng Sinh Viên: Bộ Bước Tuần Cùng Hàng Tiêu Đề (Student Week Row Layout)', script: 'student_week_row.test.js' },
  { name: 'Cổng Sinh Viên: Chốt Chặn D4, Tuần Mở Đầu Sau Cloud & Tra Cứu Tháng Hiện Tại (Student D4 & Week Guards)', script: 'student_d4_week_guards.test.js' },
  { name: 'Giao Tuyến Giữa Các Module Của Tháng 4|5 Tuần (Five Weeks Integration)', script: 'fiveweek_integration.test.js' },
  { name: 'Vá Lỗi Lõi Tháng 4|5 Tuần: Lịch, Sổ Tay Gán Tay & Công Bằng (Five Weeks Core Fixes)', script: 'fiveweek_core_fixes.test.js' },
  { name: 'Bảng Xuất HCM-UTE/CSV & Bảng Ca Rảnh CTV Theo Đúng Kỳ (Admin Export & Editor)', script: 'admin_export_editor.test.js' },
  { name: 'Hồi Quy: Chống Tái Phát Các Bug Đã Sửa (Regression Guard)', script: 'regression_guard.test.js' },
  { name: 'Danh Sách File Deploy Khớp Thẻ Script & Stylesheet (Deploy Manifest Guard)', script: 'deploy_manifest.test.js' },
  { name: 'Hợp Đồng Giao Diện & Ratchet Ngân Sách UI (UI Contract Guard)', script: 'ui_contract.test.js' },
  { name: 'Sơ Đồ Ghế & Bảng Sự Kiện Đăng Ký Trực Tuyến (Event Board)', script: 'event_board.test.js' },
  { name: 'Xoá Sự Kiện Phải Biến Khỏi Trang Sinh Viên: Đẩy Cloud, Cờ Dirty & Bảng Rỗng (Event Delete Sync)', script: 'event_delete_sync.test.js' },
  { name: 'Đồng Bộ Sự Kiện: Riêng Tư tvts_public, Xoá Hết, Xung Đột & Đẩy Treo (Event Sync Hardening)', script: 'event_sync_hardening.test.js' }
];

console.log('╔══════════════════════════════════════════════════════════════════╗');
console.log('║   KIỂM THỬ TOÀN DIỆN DỰ ÁN - BAN TUYỂN SINH HCM-UTE (CI HARNESS) ║');
console.log('╚══════════════════════════════════════════════════════════════════╝\n');

let allPassed = true;
let grandTotalTests = 0;
let grandPassedTests = 0;
const suiteResults = [];

suites.forEach((suite, idx) => {
  console.log(`\n▶ [SUITE ${idx + 1}/${suites.length}] Đang chạy: ${suite.name}...`);
  const scriptPath = path.resolve(__dirname, suite.script);
  const result = spawnSync('node', [scriptPath], { encoding: 'utf8' });

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }

  const match = result.stdout ? result.stdout.match(/(\d+)\/(\d+) TESTS ĐẠT CHUẨN/) : null;
  const passed = match ? parseInt(match[1], 10) : 0;
  const total = match ? parseInt(match[2], 10) : 0;
  grandPassedTests += passed;
  grandTotalTests += total;

  const isSuccess = result.status === 0;
  if (!isSuccess) {
    allPassed = false;
    console.error(`\n❌ SUITE THẤT BẠI: ${suite.name}`);
  }

  suiteResults.push({
    name: suite.name,
    script: suite.script,
    passed,
    total,
    status: isSuccess ? 'PASSED' : 'FAILED'
  });
});

console.log('\n==================================================================');
console.log('📋 BẢNG TỔNG HỢP KIỂM THỬ TOÀN HỆ THỐNG');
console.log('==================================================================');
suiteResults.forEach((s, i) => {
  const icon = s.status === 'PASSED' ? '✓' : '✗';
  console.log(`  ${icon} [Suite ${i + 1}] ${s.name}: ${s.passed}/${s.total} PASS (${s.status})`);
});
console.log('------------------------------------------------------------------');
// Math.floor, KHÔNG phải Math.round: 705/706 làm tròn thành 100% nên tiêu đề
// đọc ra "xanh" trong khi vẫn còn test thất bại.
console.log(`🏆 TỔNG CỘNG: ${grandPassedTests}/${grandTotalTests} TESTS ĐẠT CHUẨN (${Math.floor((grandPassedTests / (grandTotalTests || 1)) * 100)}%)`);
console.log('==================================================================');

if (allPassed) {
  console.log('🎉 TẤT CẢ CÁC BỘ TEST ĐỀU ĐẠT CHUẨN (100% SUCCESS) - SẴN SÀNG TRIỂN KHAI!');
  console.log('==================================================================\n');
  process.exit(0);
} else {
  console.error('⚠️ CÓ TEST THẤT BẠI - VUI LÒNG KIỂM TRA LẠI MÃ NGUỒN!');
  console.log('==================================================================\n');
  process.exit(1);
}
