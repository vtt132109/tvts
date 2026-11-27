/**
 * ==========================================================================
 * ADMIN PORTAL LOGIC (Bảng Điều Hành Quản Trị & Xếp Lịch)
 * ==========================================================================
 * Đóng gói trong IIFE để tránh xung đột biến toàn cục.
 * Danh sách CTV nạp từ file CSV của Ban Tư Vấn — không nhúng sẵn trong mã.
 * Hỗ trợ luân phiên ca theo tuần (Tuần 1 & Tuần 2).
 */

(() => {
  'use strict';

  const { SHIFTS, SHIFT_MAP, runAutoSchedule, runTwoWeekSchedule, runMonthSchedule } = window.SchedulerEngine || {};

  /**
   * Phiên bản bundle đang chạy, đọc từ chính token ?v= của thẻ <script>.
   * Hiển thị nhỏ trên thanh công cụ để biết trình duyệt đang chạy bản cũ hay mới
   * (nguyên nhân phổ biến của "sửa rồi mà vẫn lỗi").
   */
  const ADMIN_BUILD = (() => {
    try {
      const src = (document.currentScript && document.currentScript.src) || '';
      const m = src.match(/[?&]v=([^&]+)/);
      return m ? m[1] : 'dev';
    } catch (e) {
      return 'dev';
    }
  })();

  const STORAGE_KEYS = {
    STUDENTS: 'ts_scheduler_students',
    SCHEDULE: 'ts_scheduler_schedule_result',
    TWO_WEEK_SCHEDULE: 'ts_scheduler_two_week_result',
    MONTH_SCHEDULE: 'ts_scheduler_month_result',
    REG_CONFIG: 'ts_scheduler_reg_config',
    ADMIN_USERS: 'ts_scheduler_admin_users',
    AUTH_TOKEN: 'ts_admin_authenticated',
    CURRENT_USER: 'ts_admin_user_data',
    SWAP_REQUESTS: 'ts_scheduler_swap_requests',
    CLAIM_REQUESTS: 'ts_scheduler_claim_requests_v1',
    CLAIM_REJECTED: 'ts_scheduler_claim_rejected_v1',
    WEB_BACKUPS: 'ts_scheduler_web_backups_v1',
    EVENTS: 'ts_scheduler_events_v1',
    // Bản sao danh sách đăng ký sự kiện đọc từ `tvts_requests` (cán bộ xem/gỡ
    // người). NGUỒN SỰ THẬT là `tvts_requests`, nên khoá này không bao giờ
    // được đẩy lên Cloud — xem js/cloud_sync.js.
    EVENT_REGS: 'ts_event_registrations_v1',
    ALL_MONTHS: 'ts_scheduler_all_months_v1',
    ACTIVE_MONTH: 'ts_scheduler_active_month_v1',
    // Các ô đã được quản trị viên chỉnh tay (đổi nhân sự, duyệt đổi ca).
    // Trước đây runFullSchedule() dựng lại lịch từ đầu ở mọi thao tác
    // (đổi vai trò hàng loạt, nhập danh sách, thêm/xoá SV) nên mọi chỉnh
    // sửa tay biến mất không một dòng cảnh báo.
    MANUAL_SLOTS: 'ts_scheduler_manual_slots',
    // Cấu hình số người mỗi ca theo tháng:
    // { 'YYYY-MM': { peoplePerShift: 1|2 } } — số người CHÍNH do auto xếp;
    // người thêm thứ 2/thứ 3 trong từng ca luôn do cán bộ gán tay.
    SHIFT_CAPACITY: 'ts_scheduler_shift_capacity_v1',
    // Tháng mà `monthlyAvailableShifts` đang thuộc về, định dạng 'YYYY-MM'.
    // Quy tắc nghiệp vụ: mỗi tháng sinh viên đăng ký ca rảnh LẠI TỪ ĐẦU.
    // Khoá này cho biết ca rảnh hiện có là của tháng nào. Khi tháng đang mở
    // khác với khoá này, toàn bộ ca rảnh cũ bị xoá — đúng như mong muốn.
    //
    // Nhờ so KHÓA chứ không so vị trí, quay lại xem tháng cũ KHÔNG làm mất
    // đăng ký: lịch tháng cũ được khôi phục từ kho lịch (ALL_MONTHS) và không
    // đụng vào ca rảnh.
    AVAILABILITY_MONTH: 'ts_scheduler_availability_month_v1'
  };

  // KHÔNG có tài khoản cán bộ mặc định trong mã nguồn.
  // Danh sách cán bộ do người dùng tạo ở màn "Thiết lập lần đầu" (khi máy trống)
  // hoặc nhận từ Cloud / bản sao lưu JSON. Tài khoản thật không bao giờ được
  // commit vào kho công khai.

  const state = {
    students: [],
    currentSchedule: null,
    twoWeekSchedule: null,
    monthSchedule: null,
    viewWeek: 1, // 1..N, N = getCurrentWeekCount() (4 hoặc 5 tuần)
    viewMode: 'single', // 'single' (từng tuần) hoặc 'master' (toàn cảnh cả tháng)
    currentMonth: 10,
    currentYear: 2026,
    importedCandidates: [],
    activeTab: 'tab-schedule-mgmt',
    roleFilter: 'all',
    registrationFilter: 'all',
    searchQuery: '',
    // Sắp xếp bảng Thống Kê Số Ca. key rỗng = thứ tự mặc định (theo tên).
    // Giữ trong state để sống qua mọi lần vẽ lại trong cùng phiên.
    fairnessSort: { key: '', dir: 'asc' },
    reassignModalData: null,
    regConfig: {
      mode: 'always_open',
      startTime: '',
      endTime: '',
      closedNotice: ''
    },
    adminUsers: [],
    currentUser: null,
    isAuthenticated: false,
    // Phiên mở bằng mã khôi phục thiết bị: chỉ dùng dữ liệu cục bộ,
    // KHÔNG tự đẩy lên Cloud (không có phiên Google để xác thực).
    localOnlySession: false,
    events: []
  };

  // Cờ chống bind trùng sự kiện & timer đếm ngược (xem unlockAdminDashboard)
  let dashboardEventsBound = false;
  // Bảng Thống Kê Số Ca được vẽ lại bằng innerHTML nên nút sắp xếp phải dùng
  // uỷ quyền sự kiện trên thẻ bọc; cờ này chặn gắn trùng mỗi lần vẽ lại.
  let fairnessSortBound = false;
  // Cùng lý do, cho bộ đo "vùng cuộn có cuộn được không" khi đổi bề rộng cửa sổ.
  let statsAffordanceResizeBound = false;
  let regLiveStatusTimer = null;
  // Thông báo chuyển kỳ 4 -> 5 tuần, chờ tới lúc có bảng điều khiển để hiện.
  let pendingMigrationNotices = [];
  // Bộ chọn tuần dùng uỷ quyền sự kiện (nút Tuần 5 chỉ hiện ở tháng 5 tuần).
  let weekSelectorBound = false;

  /**
   * ==========================================================================
   * SỐ TUẦN CỦA MỘT THÁNG (4 hoặc 5) — MỘT CỬA DUY NHẤT
   * ==========================================================================
   * Từ 12/2026 một tháng có thể có 5 tuần (tuần thuộc tháng chứa ngày THỨ NĂM
   * của nó). Mọi chỗ trong file này muốn biết "tháng này có mấy tuần" đều phải
   * đi qua các hàm dưới đây; KHÔNG được ghim 4, không được suy từ ngày hôm nay.
   *
   * Thứ tự ưu tiên khi đã có lịch đã lưu: lịch đã lưu là NGUỒN SỰ THẬT cho
   * chính nó (weeks.length / calendarWeeks). Nhờ vậy tháng đã chốt theo quy
   * tắc cũ vẫn vẽ đúng ngày của nó, còn tháng mới dùng lịch mới.
   */
  function getCalendarHelper() {
    return window.MonthCalendarHelper
      || (window.SchedulerEngine && window.SchedulerEngine.MonthCalendarHelper)
      || null;
  }

  /** Nhãn ngày nghỉ lễ dùng chung cho mọi bề mặt admin. */
  function getHolidayLabel() {
    const helper = getCalendarHelper();
    return (helper && helper.HOLIDAY_LABEL) || 'Nghỉ lễ';
  }

  /** Số tuần THEO LỊCH của một tháng (không đọc lịch đã lưu). */
  function getWeekCount(month, year) {
    const helper = getCalendarHelper();
    if (helper && typeof helper.getWeekCount === 'function') {
      const n = helper.getWeekCount(month, year);
      if (n >= 1) return n;
    }
    return 4;
  }

  /** Mảng tuần THEO LỊCH của một tháng. */
  function getCalendarWeeks(month, year) {
    const helper = getCalendarHelper();
    if (helper && typeof helper.getMonthWeeks === 'function') {
      try { return helper.getMonthWeeks(month, year) || []; } catch (e) { return []; }
    }
    return [];
  }

  /** Lịch này có thuộc đúng tháng đang mở không? */
  function scheduleBelongsToMonth(schedule, month, year) {
    if (!schedule || !Array.isArray(schedule.weeks) || schedule.weeks.length === 0) return false;
    const m = Number(schedule.month), y = Number(schedule.year);
    if (!m || !y) return true; // dữ liệu cũ không ghi tháng: coi như của tháng đang mở
    return m === Number(month) && y === Number(year);
  }

  /**
   * Số tuần của lịch đang xem. Lịch đã lưu thắng (D3: không bao giờ chỉ mục
   * vượt weeks.length của nó); chưa có lịch thì lấy theo lịch của tháng.
   */
  function getCurrentWeekCount() {
    const m = state.currentMonth || 10;
    const y = state.currentYear || 2026;
    if (scheduleBelongsToMonth(state.monthSchedule, m, y)) {
      return state.monthSchedule.weeks.length;
    }
    return getWeekCount(m, y);
  }

  /**
   * Mảng tuần để VẼ của tháng đang mở: ưu tiên calendarWeeks đã lưu cùng lịch
   * (tháng chốt theo quy tắc cũ phải giữ nguyên ngày của nó), sau đó mới tính lại.
   */
  function getActiveCalendarWeeks() {
    const m = state.currentMonth || 10;
    const y = state.currentYear || 2026;
    const helper = getCalendarHelper();
    if (helper && typeof helper.getStoredWeeks === 'function'
      && scheduleBelongsToMonth(state.monthSchedule, m, y)) {
      const stored = helper.getStoredWeeks(state.monthSchedule);
      if (Array.isArray(stored) && stored.length > 0) return stored;
    }
    const live = getCalendarWeeks(m, y);
    if (live.length > 0) return live;
    return (state.monthSchedule && state.monthSchedule.calendarWeeks) || [];
  }

  /** Kẹp số tuần người dùng đang xem vào [1..max] thật của tháng. */
  function clampWeekNumber(week, max) {
    const limit = Math.max(1, Number(max) || getCurrentWeekCount());
    const w = Math.max(1, parseInt(week, 10) || 1);
    return Math.min(w, limit);
  }

  /** Khoá tháng 'YYYY-MM'. */
  function monthKeyOf(month, year) {
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  /** Dạng { 1: [], … N: [] } cho tháng đang mở (tuần thiếu = 0 ca). */
  function emptyWeeklyShapeForMonth(month, year) {
    const helper = getCalendarHelper();
    const n = getWeekCount(month ?? state.currentMonth, year ?? state.currentYear);
    if (helper && typeof helper.emptyWeeklyShape === 'function') {
      return helper.emptyWeeklyShape(n);
    }
    const shape = {};
    for (let w = 1; w <= n; w++) shape[w] = [];
    return shape;
  }

  /**
   * Tháng mà BẢNG CA RẢNH trong hồ sơ CTV thể hiện, kèm số tuần và lịch tuần.
   *
   * Ca rảnh thuộc về THÁNG ĐĂNG KÝ (khoá ts_scheduler_availability_month_v1),
   * không phải tháng đang xem: resetAvailabilityIfNewMonth giữ nguyên ca rảnh
   * khi admin lùi về xem một tháng trước đó. Nếu dựng bảng theo tháng đang xem
   * thì đứng ở 11/2026 (4 tuần) mà sửa SĐT của một CTV đã đăng ký 12/2026
   * (5 tuần) là bấm Lưu xoá luôn ca rảnh tuần 5 (28/12–31/12), và bốn thẻ còn
   * lại vẽ ca của tháng 12 dưới ngày của tháng 11.
   * Khoá tháng trống, hỏng hoặc không muộn hơn tháng đang xem -> tháng đang xem
   * (giữ nguyên hành vi cũ, kể cả lịch đã lưu theo quy tắc cũ của tháng đó).
   * @returns {{month: number, year: number, isViewed: boolean,
   *            weekCount: number, calWeeks: Array}}
   */
  function getAvailabilityEditorMonth() {
    const viewM = state.currentMonth || 10;
    const viewY = state.currentYear || 2026;
    const match = /^(\d{4})-(\d{2})$/.exec(readAvailabilityMonthKey() || '');
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]);
      if (m >= 1 && m <= 12 && (y * 100 + m) > (viewY * 100 + viewM)) {
        return { month: m, year: y, isViewed: false, weekCount: getWeekCount(m, y), calWeeks: getCalendarWeeks(m, y) };
      }
    }
    return { month: viewM, year: viewY, isViewed: true, weekCount: getCurrentWeekCount(), calWeeks: getActiveCalendarWeeks() };
  }

  /**
   * Nhân một danh sách ca rảnh "mọi tuần như nhau" ra đủ {1..N} tuần của tháng
   * đang mở. Dùng cho file danh sách CTV (không ghi theo tuần như Google Form).
   * Ca của ngày NGHỈ LỄ (T6_S/T6_C tuần 5 của 12/2026 = 01/01) bị bỏ, giống
   * bảng tick của admin: nhân thẳng thì bộ đếm cộng 2 ca không tồn tại cho
   * mỗi người và dữ liệu rác đó được lưu + đẩy lên Cloud.
   */
  function cloneShiftsToEveryWeek(shifts, month, year) {
    const list = Array.isArray(shifts) ? shifts : [];
    const m = month ?? state.currentMonth;
    const y = year ?? state.currentYear;
    const n = getWeekCount(m, y);
    const weeks = getCalendarWeeks(m, y);
    const shape = {};
    for (let w = 1; w <= n; w++) {
      const closed = getClosedShiftIds(weeks[w - 1]);
      shape[w] = list.filter(id => !closed.includes(id));
    }
    return shape;
  }

  /**
   * Bật/tắt thuộc tính `hidden` an toàn.
   * Mọi bộ kiểm thử eval admin.js trên một DOM giả rất tối giản (có
   * setAttribute nhưng không chắc có removeAttribute), nên phải kiểm tra trước
   * khi gọi — nếu không, một tháng đổi tuần là cả suite đỏ vì TypeError.
   */
  function setElementHidden(el, hidden) {
    if (!el) return;
    if (hidden) {
      if (typeof el.setAttribute === 'function') el.setAttribute('hidden', '');
      return;
    }
    if (typeof el.removeAttribute === 'function') el.removeAttribute('hidden');
    else if (typeof el.setAttribute === 'function') el.hidden = false;
  }

  /**
   * Tổng số ca PHẢI LẤP của tháng đang mở = Σ (số ca mỗi tuần − số ca nghỉ lễ).
   *
   * Ngày lễ có capacity 0 và không bao giờ lấp được, nên nếu để mẫu số là
   * "số tuần × 10" thì một tháng 12/2026 xếp đủ người vẫn hiện "48/50 ca" —
   * trông như thiếu 2 ca trong khi không thiếu gì cả. Con số này phải khớp
   * với `totalShiftsInMonth` của js/scheduler.js (cũng đã trừ ngày lễ).
   */
  function getMonthShiftTotal() {
    const perWeek = (SHIFTS && SHIFTS.length) ? SHIFTS.length : 10;
    const weeks = getActiveCalendarWeeks();
    if (!Array.isArray(weeks) || weeks.length === 0) {
      return getCurrentWeekCount() * perWeek;
    }
    return weeks.reduce((sum, w) => sum + Math.max(0, perWeek - getClosedShiftIds(w).length), 0);
  }

  /**
   * Ô tick ca rảnh ĐANG CÓ trong DOM.
   * Bảng ca rảnh được dựng LẠI mỗi khi số tuần của tháng đổi, nên ảnh chụp
   * NodeList lấy một lần ở init (elements.adminSlotCbs) không còn đúng; nó chỉ
   * còn là mức dự phòng cho DOM giả của bộ kiểm thử.
   */
  function getAdminSlotCheckboxes() {
    const live = document.querySelectorAll('.admin-slot-cb');
    if (live && live.length > 0) return live;
    return (elements && elements.adminSlotCbs) || live || [];
  }

  /**
   * Tick / bỏ tick TOÀN BỘ bảng ca rảnh của hộp thoại CTV.
   * Ô của ngày NGHỈ LỄ bị vô hiệu (D2) nên luôn phải để trống: bản cũ gán
   * `cb.checked = true` cho mọi ô, nên nút "Cả tháng" tick luôn hai ô 01/01
   * của tuần 5 và handleSaveStudentForm lưu thật — bộ đếm của admin báo 50 ca
   * trong một kỳ chỉ có 48 ca mở.
   * @param {boolean} checked
   */
  function setAllAdminSlotCheckboxes(checked) {
    getAdminSlotCheckboxes().forEach((cb) => {
      cb.checked = checked === true && !cb.disabled;
    });
    updateStudentModalShiftSummary();
  }

  /**
   * Gom ca rảnh từ bảng tick thành dạng {1..N}. Ô VÔ HIỆU không bao giờ được
   * ghi, kể cả khi dữ liệu cũ hay một nút chọn hàng loạt nào đó đã tick sẵn.
   * @returns {Object<string, string[]>}
   */
  function collectWeeklyShiftsFromCheckboxes() {
    // Khung {1..N} theo THÁNG ĐĂNG KÝ mà bảng tick đang thể hiện (xem
    // getAvailabilityEditorMonth), không theo tháng đang xem.
    const editorMonth = getAvailabilityEditorMonth();
    const weeklyShifts = {};
    for (let w = 1; w <= editorMonth.weekCount; w++) weeklyShifts[w] = [];
    getAdminSlotCheckboxes().forEach((cb) => {
      if (!cb.checked || cb.disabled) return;
      const week = parseInt(cb.dataset && cb.dataset.week, 10) || 1;
      if (!weeklyShifts[week]) weeklyShifts[week] = [];
      if (!weeklyShifts[week].includes(cb.value)) weeklyShifts[week].push(cb.value);
    });
    return weeklyShifts;
  }

  /** Các ca ĐÓNG (ngày lễ) của một tuần: ['T6_S','T6_C'] hoặc []. */
  function getClosedShiftIds(weekInfo) {
    const helper = getCalendarHelper();
    if (!weekInfo || !helper || typeof helper.getHolidayShiftIds !== 'function') return [];
    try { return helper.getHolidayShiftIds(weekInfo) || []; } catch (e) { return []; }
  }

  /**
   * Các ca ĐÓNG của một phần tử `weeks[i]` đã lưu.
   * Ưu tiên calendarInfo đi kèm chính tuần đó (tháng chốt theo quy tắc cũ phải
   * giữ ngày của nó), rồi tới lịch đã lưu của tháng, cuối cùng mới tính lại.
   */
  function getClosedShiftIdsForWeekData(weekData, scheduleContext) {
    if (!weekData) return [];
    if (weekData.calendarInfo) return getClosedShiftIds(weekData.calendarInfo);
    const helper = getCalendarHelper();
    const idx = (Number(weekData.weekNumber) || 0) - 1;
    if (idx < 0) return [];
    if (scheduleContext && helper && typeof helper.getStoredWeeks === 'function') {
      const stored = helper.getStoredWeeks(scheduleContext);
      if (stored[idx]) return getClosedShiftIds(stored[idx]);
    }
    const month = Number(weekData.month) || Number(scheduleContext && scheduleContext.month) || state.currentMonth || 10;
    const year = Number(weekData.year) || Number(scheduleContext && scheduleContext.year) || state.currentYear || 2026;
    const live = getCalendarWeeks(month, year);
    return live[idx] ? getClosedShiftIds(live[idx]) : [];
  }

  /**
   * Escape một ô theo chuẩn RFC 4180 + chống CSV injection.
   *
   * CSV INJECTION: nếu ô bắt đầu bằng =, +, -, @, TAB hoặc CR, Excel/Google
   * Sheets sẽ hiểu là CÔNG THỨC và thực thi khi người dùng mở file.
   * Tên sinh viên do người dùng nhập ở Cổng Sinh Viên nên hoàn toàn có thể chứa
   * payload như vậy (vd tên =HYPERLINK("http://x","bấm")). Tiền tố ' trung hòa.
   *
   * @param {*} value - Giá trị cần ghi ra CSV
   * @returns {string} Ô đã escape, LUÔN bọc trong dấu nháy kép
   */
  function escapeCsvCell(value) {
    let s = (value === null || value === undefined) ? '' : String(value);
    // Vô hiệu hoá ký tự điều khiển gây lệch cột/dòng
    s = s.replace(/[\r\n\t]+/g, ' ').trim();
    // Chống công thức
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    // Nhân đôi dấu nháy kép theo RFC 4180
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /* -------------------------------------------------------------------------
   * BĂM MẬT KHẨU / PIN (không lưu plaintext, kể cả trên Cloud)
   * -------------------------------------------------------------------------
   * Vì sao tự viết SHA-256 thay vì WebCrypto:
   *  - `crypto.subtle` chỉ có trên secure context; mở thẳng file:// bằng
   *    Chrome/Firefox vẫn phải chạy được (yêu cầu "zero configuration").
   *  - WebCrypto là async, sẽ buộc toàn bộ luồng đăng nhập (và 18 test auth)
   *    chuyển sang Promise — đổi rộng không cần thiết.
   * Thuật toán đã đối chiếu với `crypto.createHash('sha256')` của Node trên
   * 4 vector (rỗng, ASCII, câu dài, tiếng Việt có dấu).
   * ---------------------------------------------------------------------- */
  const CREDENTIAL_KDF_ROUNDS = 3000;

  function rotr32(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  /** SHA-256 (FIPS 180-4) -> chuỗi hex 64 ký tự. */
  function sha256Hex(input) {
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

    // UTF-8
    const bytes = [];
    const str = String(input);
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }

    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    bytes.push(0, 0, 0, 0,
      (bitLen >>> 24) & 0xff, (bitLen >>> 16) & 0xff, (bitLen >>> 8) & 0xff, bitLen & 0xff);

    const w = new Array(64);
    for (let off = 0; off < bytes.length; off += 64) {
      for (let i = 0; i < 16; i++) {
        w[i] = ((bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16)
          | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3]) >>> 0;
      }
      for (let i = 16; i < 64; i++) {
        const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }

      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(x => ('00000000' + x.toString(16)).slice(-8)).join('');
  }

  function generateSalt() {
    const bytes = new Uint8Array(16);
    try {
      const c = (typeof window !== 'undefined' && window.crypto) ? window.crypto : null;
      if (!c || !c.getRandomValues) throw new Error('Không có crypto.getRandomValues');
      c.getRandomValues(bytes);
    } catch (e) {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes).map(b => ('0' + b.toString(16)).slice(-2)).join('');
  }

  /** Băm có muối + lặp (chống rainbow table & làm chậm brute-force). */
  function hashSecret(secret, salt) {
    const s = String(salt);
    let acc = sha256Hex(s + ':' + String(secret));
    for (let i = 0; i < CREDENTIAL_KDF_ROUNDS; i++) acc = sha256Hex(acc + s);
    return acc;
  }

  /** Gán bí mật cho tài khoản dưới dạng hash; xoá plaintext nếu có. */
  function setUserSecret(user, field, value) {
    if (!user) return;
    if (value === undefined || value === null || String(value) === '') {
      delete user[field];
      delete user[field + 'Hash'];
      delete user[field + 'Salt'];
      return;
    }
    const salt = generateSalt();
    user[field + 'Salt'] = salt;
    user[field + 'Hash'] = hashSecret(value, salt);
    delete user[field];
  }

  /** So khớp bí mật: ưu tiên hash, tương thích ngược với plaintext cũ. */
  function verifyUserSecret(user, field, value) {
    if (!user || value === undefined || value === null) return false;
    const hash = user[field + 'Hash'];
    const salt = user[field + 'Salt'];
    if (hash && salt) return hashSecret(value, salt) === hash;
    return user[field] !== undefined && String(user[field]) === String(value);
  }

  /** Tài khoản cũ còn plaintext -> nâng cấp thành hash ngay sau lần đăng nhập đầu. */
  function upgradeLegacyCredentials(user) {
    if (!user) return false;
    let changed = false;
    ['password', 'pin'].forEach(field => {
      if (user[field] !== undefined && user[field] !== null && String(user[field]) !== '' && !user[field + 'Hash']) {
        setUserSecret(user, field, user[field]);
        changed = true;
      }
    });
    if (changed) saveAdminUsers();
    return changed;
  }

  // Tài khoản mặc định cũ từng nằm trong mã nguồn công khai (admin/0000,
  // PIN 9999; diephoi/0000, PIN 8888). Máy đã dùng app có thể vẫn còn chúng
  // trong localStorage — kể cả khi đã được băm thành hash. Phải vô hiệu hoá
  // ngay khi nạp để không tiếp tục là cửa hậu.
  const LEGACY_DEFAULT_ACCOUNTS = [
    { username: 'admin', password: '0000', pin: '9999' },
    { username: 'diephoi', password: '0000', pin: '8888' }
  ];

  function accountUsesSecret(user, field, expected) {
    if (!user || expected === undefined) return false;
    if (user[field + 'Hash']) return verifyUserSecret(user, field, expected);
    return user[field] !== undefined && String(user[field]) === String(expected);
  }

  function isLegacyDefaultAdmin(user) {
    if (!user || !user.username) return false;
    const username = String(user.username).toLowerCase();
    return LEGACY_DEFAULT_ACCOUNTS.some(def => username === def.username
      && (accountUsesSecret(user, 'password', def.password)
        || accountUsesSecret(user, 'pin', def.pin)));
  }

  // Ba tài khoản cũ đã được chủ dự án xác nhận xoá ngày 2026-10-24. Chỉ purge
  // MỘT LẦN trên mỗi trình duyệt (flag bên dưới), để sau này có thể tạo lại
  // username nếu muốn mà không bị xoá lặp lại.
  const RETIRED_ADMIN_USERNAMES = new Set(['thien', 'phuong', 'diephoi']);
  const RETIRED_PURGE_FLAG = 'ts_admin_retired_purge_20261024';

  function purgeRetiredAdminsOnce(list) {
    let alreadyPurged = false;
    try { alreadyPurged = localStorage.getItem(RETIRED_PURGE_FLAG) === '1'; } catch (e) {}
    if (alreadyPurged) return { list, removed: 0, alreadyPurged: true };
    const kept = (Array.isArray(list) ? list : []).filter(
      user => !RETIRED_ADMIN_USERNAMES.has(String((user && user.username) || '').toLowerCase())
    );
    try { localStorage.setItem(RETIRED_PURGE_FLAG, '1'); } catch (e) {}
    return { list: kept, removed: (Array.isArray(list) ? list.length : 0) - kept.length, alreadyPurged: false };
  }

  function findUserByPassword(username, password) {
    const target = String(username || '').trim().toLowerCase();
    if (!target) return null;
    const candidate = state.adminUsers.find(
      u => u && u.username && String(u.username).toLowerCase() === target
    );
    return candidate && verifyUserSecret(candidate, 'password', password) ? candidate : null;
  }

  function findUserByPin(pin) {
    const value = String(pin === null || pin === undefined ? '' : pin).trim();
    if (!value) return null;
    return state.adminUsers.find(u => {
      if (!u) return false;
      if (u.pinHash) return verifyUserSecret(u, 'pin', value);
      return u.pin !== undefined && String(u.pin).trim() === value;
    }) || null;
  }

  // API nội bộ phục vụ kiểm thử & chẩn đoán (không dùng cho UI).
  if (typeof window !== 'undefined') {
    window.AdminCredential = {
      sha256Hex,
      hashSecret,
      verifyUserSecret,
      setUserSecret,
      generateSalt,
      rounds: CREDENTIAL_KDF_ROUNDS
    };
  }

  let elements = {};

  function cacheDOMElements() {
    elements = {
      // Auth Screen Elements
      authScreen: document.getElementById('admin-auth-screen'),
      dashboardContainer: document.getElementById('admin-dashboard-container'),
      tabAuthPwd: document.getElementById('tab-auth-pwd'),
      tabAuthPin: document.getElementById('tab-auth-pin'),
      authTabs: document.getElementById('admin-auth-tabs'),
      authDivider: document.getElementById('admin-auth-divider'),
      adminFirstRun: document.getElementById('admin-first-run'),
      formAdminFirstRun: document.getElementById('form-admin-first-run'),
      firstRunFullName: document.getElementById('first-run-fullname'),
      firstRunUsername: document.getElementById('first-run-username'),
      firstRunPassword: document.getElementById('first-run-password'),
      firstRunPasswordConfirm: document.getElementById('first-run-password-confirm'),
      firstRunPin: document.getElementById('first-run-pin'),
      firstRunPinConfirm: document.getElementById('first-run-pin-confirm'),
      formAuthCredentials: document.getElementById('form-auth-credentials'),
      formAuthPin: document.getElementById('form-auth-pin'),
      inputAuthUsername: document.getElementById('auth-input-username'),
      inputAuthPassword: document.getElementById('auth-input-password'),
      inputAuthPin: document.getElementById('auth-input-pin'),
      authErrorBox: document.getElementById('auth-error-box'),
      authErrorMsg: document.getElementById('auth-error-msg'),
      btnAdminGoogleLogin: document.getElementById('btn-admin-google-login'),
      adminGoogleAuthStatus: document.getElementById('admin-google-auth-status'),
      // Khôi phục thiết bị bằng mã (đường lùi khi không đăng nhập Google được)
      authRecoveryBox: document.getElementById('auth-recovery-box'),
      btnShowRecovery: document.getElementById('btn-show-recovery'),
      authRecoveryForm: document.getElementById('auth-recovery-form'),
      inputRecoveryCode: document.getElementById('input-recovery-code'),
      btnRecoveryLogin: document.getElementById('btn-recovery-login'),
      btnCreateRecoveryCode: document.getElementById('btn-create-recovery-code'),
      btnAdminLogout: document.getElementById('btn-admin-logout'),
      adminUserName: document.getElementById('admin-user-name'),
      adminUserAvatar: document.getElementById('admin-user-avatar'),

      // User Management Modal Elements
      userMgmtModal: document.getElementById('user-mgmt-modal'),
      btnOpenUserMgmt: document.getElementById('btn-open-user-mgmt'),
      btnCloseUserMgmtModal: document.getElementById('btn-close-user-mgmt-modal'),
      tabBtnUserList: document.getElementById('tab-btn-user-list'),
      tabBtnAddUser: document.getElementById('tab-btn-add-user'),
      tabBtnChangePwd: document.getElementById('tab-btn-change-pwd'),
      panelUserList: document.getElementById('panel-user-list'),
      userMgmtTableBody: document.getElementById('user-mgmt-table-body'),
      formAddAdminUser: document.getElementById('form-add-admin-user'),
      formChangeCurrentPwd: document.getElementById('form-change-current-pwd'),

      tabButtons: document.querySelectorAll('.tab-btn'),
      tabContents: document.querySelectorAll('.tab-content'),

      totalStudentsCount: document.getElementById('count-total-students'),
      oldStudentsCount: document.getElementById('count-old-students'),
      newStudentsCount: document.getElementById('count-new-students'),
      availabilityShiftsCount: document.getElementById('count-availability-shifts'),
      filledShiftsCount: document.getElementById('count-filled-shifts'),
      badgeAdminStudentCount: document.getElementById('badge-admin-student-count'),

      btnAutoSchedule: document.getElementById('btn-admin-auto-schedule'),
      btnLoadUtePreset: document.getElementById('btn-load-ute-preset'),
      btnExportCsv: document.getElementById('btn-export-csv'),
      btnPrintSchedule: document.getElementById('btn-print-schedule'),
      btnPrintFairnessStats: document.getElementById('btn-print-fairness-stats'),
      btnWeek1: document.getElementById('btn-admin-week-1'),
      btnWeek2: document.getElementById('btn-admin-week-2'),
      timetableGrid: document.getElementById('admin-timetable-grid'),
      scheduleWarningsBox: document.getElementById('schedule-warnings-box'),
      // Thẻ "Thống Kê Số Ca" cũ thứ hai (#fairness-list-new) đã nghỉ hưu cùng
      // bản danh sách: giờ chỉ còn một bảng duy nhất cho tất cả CTV.
      fairnessListOld: document.getElementById('fairness-list-old'),

      // Month Navigator Elements (Task Month Switcher & Auto-Backup)
      btnPrevMonth: document.getElementById('btn-admin-prev-month'),
      btnNextMonth: document.getElementById('btn-admin-next-month'),
      currentMonthTitle: document.getElementById('admin-current-month-title'),
      monthStatusBadge: document.getElementById('admin-month-status-badge'),
      selectQuickMonth: document.getElementById('admin-select-quick-month'),
      timetableMonthSubtitle: document.getElementById('admin-timetable-month-subtitle'),

      // Registration Config Panel Elements
      regConfigForm: document.getElementById('admin-reg-config-form'),
      adminRegModeRadios: document.querySelectorAll('input[name="adminRegMode"]'),
      adminRegStart: document.getElementById('admin-reg-start'),
      adminRegEnd: document.getElementById('admin-reg-end'),
      adminRegClosedMsg: document.getElementById('admin-reg-closed-msg'),
      adminRegLiveStatus: document.getElementById('admin-reg-live-status'),
      btnSaveRegConfig: document.getElementById('btn-save-reg-config'),
      btnPresetNow: document.getElementById('btn-preset-now'),
      btnPreset3days: document.getElementById('btn-preset-3days'),
      btnPreset5days: document.getElementById('btn-preset-5days'),
      btnPreset7days: document.getElementById('btn-preset-7days'),
      configSaveHint: document.getElementById('config-save-hint'),
      cardModeOpen: document.getElementById('card-mode-open'),
      cardModeTime: document.getElementById('card-mode-time'),
      cardModeClosed: document.getElementById('card-mode-closed'),
      timeWindowContainer: document.getElementById('time-window-inputs-container'),
      inputPublishSchedule: document.getElementById('admin-reg-publish-schedule'),
      publishStatusTag: document.getElementById('admin-publish-status-tag'),
      publishLabel: document.getElementById('admin-reg-publish-label'),
      btnTogglePublishSchedule: document.getElementById('btn-toggle-publish-schedule'),
      btnPublishScheduleIcon: document.getElementById('btn-publish-schedule-icon'),
      btnPublishScheduleText: document.getElementById('btn-publish-schedule-text'),

      studentTableBody: document.getElementById('admin-student-table-body'),
      tableStudents: document.getElementById('table-students'),
      cbStudentSelectAll: document.getElementById('cb-student-select-all'),
      bulkStudentActions: document.getElementById('bulk-student-actions'),
      bulkSelectedCount: document.getElementById('bulk-selected-count'),
      btnBulkClearShifts: document.getElementById('btn-bulk-clear-shifts'),
      btnBulkDeleteStudents: document.getElementById('btn-bulk-delete-students'),
      filterButtons: document.querySelectorAll('.filter-btn'),
      inputSearch: document.getElementById('input-search-student'),
      btnOpenAddStudent: document.getElementById('btn-open-add-student'),
      btnResetData: document.getElementById('btn-reset-data'),

      reassignModal: document.getElementById('reassign-modal'),
      modalCloseBtn: document.getElementById('btn-close-modal'),
      modalCancelBtn: document.getElementById('btn-cancel-modal'),
      modalSaveBtn: document.getElementById('btn-save-modal'),
      modalSlotTitle: document.getElementById('modal-slot-title'),
      modalRoleBadge: document.getElementById('modal-role-badge'),
      modalCandidateSelect: document.getElementById('modal-candidate-select'),

      studentModal: document.getElementById('student-form-modal'),
      studentModalTitle: document.getElementById('student-modal-title'),
      btnCloseStudentModal: document.getElementById('btn-close-student-modal'),
      btnCancelStudentModal: document.getElementById('btn-cancel-student-modal'),
      adminStudentForm: document.getElementById('admin-student-form'),
      editStudentIdInput: document.getElementById('admin-edit-student-id'),
      inputAdminFullName: document.getElementById('admin-input-fullname'),
      inputAdminStudentId: document.getElementById('admin-input-studentid'),
      inputAdminPhone: document.getElementById('admin-input-phone'),
      adminSlotCbs: document.querySelectorAll('.admin-slot-cb'),
      btnAdminQuickAll: document.getElementById('btn-admin-quick-all'),
      btnAdminQuickClear: document.getElementById('btn-admin-quick-clear'),
      btnAdminModalClearShifts: document.getElementById('btn-admin-modal-clear-shifts'),

      // Hero Action Buttons
      btnClearSchedule: document.getElementById('btn-clear-schedule'),
      btnClearWeek: document.getElementById('btn-clear-week'),
      btnClearStudents: document.getElementById('btn-clear-students'),

      // Excel & Google Sheets Export Elements (Mẫu HCM-UTE)
      btnOpenExcelModal: document.getElementById('btn-open-excel-modal'),
      btnQuickCopySheet: document.getElementById('btn-quick-copy-sheet'),
      excelModal: document.getElementById('excel-export-modal'),
      btnCloseExcelModal: document.getElementById('btn-close-excel-modal'),
      exportStartDate: document.getElementById('export-start-date'),
      exportRangeSelect: document.getElementById('export-range-select'),
      btnModalCopyClipboard: document.getElementById('btn-modal-copy-clipboard'),
      btnModalDownloadXls: document.getElementById('btn-modal-download-xls'),
      btnModalDownloadCsv: document.getElementById('btn-modal-download-csv'),
      btnModalPrintSheet: document.getElementById('btn-modal-print-sheet'),
      excelPreviewTableContainer: document.getElementById('excel-preview-table-container'),
      excelCopyStatusHint: document.getElementById('excel-copy-status-hint'),

      // Sticky Hero Bar Elements (Task 17)
      stickyHeroBar: document.getElementById('admin-sticky-hero-bar'),
      stickyStatStudents: document.getElementById('sticky-stat-students'),
      stickyStatFilled: document.getElementById('sticky-stat-filled'),
      stickyStatEmpty: document.getElementById('sticky-stat-empty'),
      stickyPillEmpty: document.getElementById('sticky-pill-empty'),
      btnStickyAutoSchedule: document.getElementById('btn-sticky-auto-schedule'),
      btnStickyQuickCopy: document.getElementById('btn-sticky-quick-copy'),
      btnStickyOpenExcel: document.getElementById('btn-sticky-open-excel'),

      // View Mode Elements (Task 16: Master Month Grid)
      btnViewSingleWeek: document.getElementById('btn-view-single-week'),
      btnViewMasterMonth: document.getElementById('btn-view-master-month'),
      adminSingleWeekControls: document.getElementById('admin-single-week-controls'),
      adminSingleWeekWrapper: document.getElementById('admin-single-week-wrapper'),
      adminMasterMonthWrapper: document.getElementById('admin-master-month-wrapper'),
      adminMasterMonthContainer: document.getElementById('admin-master-month-container'),
      btnMasterScrollLeft: document.getElementById('btn-master-scroll-left'),
      btnMasterScrollRight: document.getElementById('btn-master-scroll-right'),
      btnLayoutHorizontal: document.getElementById('btn-layout-horizontal'),
      btnLayoutVertical: document.getElementById('btn-layout-vertical'),

      // Import Excel / CSV Modal Elements (Task 18)
      importModal: document.getElementById('import-excel-modal'),
      btnOpenImportModal: document.getElementById('btn-open-import-modal'),
      btnOpenFormImport: document.getElementById('btn-open-form-import'),
      btnCloseImportModal: document.getElementById('btn-close-import-modal'),
      btnCancelImport: document.getElementById('btn-cancel-import'),
      btnConfirmImport: document.getElementById('btn-confirm-import'),
      btnDownloadImportTemplate: document.getElementById('btn-download-import-template'),
      importFileDropzone: document.getElementById('import-file-dropzone'),
      inputImportFile: document.getElementById('input-import-file'),
      importPreviewSection: document.getElementById('import-preview-section'),
      importPreviewTbody: document.getElementById('import-preview-tbody'),
      importPreviewCountLabel: document.getElementById('import-preview-count-label'),
      importFileNameLabel: document.getElementById('import-file-name-label'),
      importValidationBox: document.getElementById('import-validation-box'),

      // Theme toggle elements
      btnThemeLight: document.getElementById('btn-theme-light'),
      btnThemeDark: document.getElementById('btn-theme-dark'),

      // Shift Swap Management Elements (Task 26)
      btnOpenSwapMgmt: document.getElementById('btn-open-swap-mgmt'),
      btnStickySwapMgmt: document.getElementById('btn-sticky-swap-mgmt'),
      badgeSwapCount: document.getElementById('badge-swap-count'),
      badgeStickySwapCount: document.getElementById('badge-sticky-swap-count'),
      modalManageSwaps: document.getElementById('modal-manage-swaps'),
      btnCloseSwapMgmtModal: document.getElementById('btn-close-swap-mgmt-modal'),
      btnCloseSwapMgmtFooter: document.getElementById('btn-close-swap-mgmt-footer'),
      btnRefreshSwaps: document.getElementById('btn-refresh-swaps'),
      swapMgmtCountLabel: document.getElementById('swap-mgmt-count-label'),
      tbodyManageSwaps: document.getElementById('tbody-manage-swaps'),

      // Backup & Restore Center Elements (Task 27)
      btnOpenBackupCenter: document.getElementById('btn-open-backup-center'),
      btnStickyBackupCenter: document.getElementById('btn-sticky-backup-center'),
      modalBackupCenter: document.getElementById('modal-backup-center'),
      btnCloseBackupModal: document.getElementById('btn-close-backup-modal'),
      btnCloseBackupFooter: document.getElementById('btn-close-backup-footer'),
      backupTabBtns: document.querySelectorAll('.backup-tab-btn'),
      backupTabContents: document.querySelectorAll('.backup-tab-content'),
      backupStatStudents: document.getElementById('backup-stat-students'),
      backupStatWeeks: document.getElementById('backup-stat-weeks'),
      backupStatSwaps: document.getElementById('backup-stat-swaps'),
      backupStatAdmins: document.getElementById('backup-stat-admins'),
      btnDownloadBackupJson: document.getElementById('btn-download-backup-json'),
      backupFileDropzone: document.getElementById('backup-file-dropzone'),
      inputBackupFile: document.getElementById('input-backup-file'),
      backupPreviewBox: document.getElementById('backup-preview-box'),
      backupPreviewDetails: document.getElementById('backup-preview-details'),
      btnCancelRestorePreview: document.getElementById('btn-cancel-restore-preview'),
      btnConfirmRestore: document.getElementById('btn-confirm-restore'),
      btnStartNewMonth: document.getElementById('btn-start-new-month'),

      // Web Backups (Max 6 Months) Elements
      btnCreateWebBackup: document.getElementById('btn-create-web-backup'),
      webBackupTableBody: document.getElementById('web-backup-table-body'),
      webBackupCountBadge: document.getElementById('web-backup-count-badge'),
      webBackupStorageInfo: document.getElementById('web-backup-storage-info'),

      toastContainer: document.getElementById('toast-container')
    };
  }

  /**
   * Khôi phục dữ liệu nặng từ bản mirror IndexedDB nếu localStorage đã mất (#16).
   * Chỉ điền vào chỗ trống, không bao giờ ghi đè dữ liệu đang có. Chạy 1 lần
   * mỗi phiên (có cờ trong sessionStorage) để tránh vòng lặp tải lại trang.
   */
  function bootstrapIndexedDbRecovery() {
    try {
      if (!window.TvtsStore || typeof window.TvtsStore.restoreMissingAll !== 'function') return;
      if (typeof window.TvtsStore.available === 'function' && !window.TvtsStore.available()) return;
      if (sessionStorage.getItem('ts_store_recovery_done') === '1') return;
    } catch (e) {
      return; // sessionStorage bị chặn: bỏ qua, không đoán mò
    }

    window.TvtsStore.restoreMissingAll().then((restored) => {
      if (!Array.isArray(restored) || restored.length === 0) return;
      try { sessionStorage.setItem('ts_store_recovery_done', '1'); } catch (e) {}
      showToast(
        `♻️ Đã khôi phục ${restored.length} nhóm dữ liệu (lịch sử tháng / sao lưu) từ bộ nhớ trình duyệt. Đang tải lại trang…`,
        'info', 4000
      );
      setTimeout(() => {
        try { window.location.reload(); } catch (e) {}
      }, 1200);
    }).catch(() => { /* không khôi phục được cũng không sao */ });
  }

  function initAdminPortal() {
    buildWeeklyAvailabilityEditor();
    cacheDOMElements();
    initThemeToggle();
    loadAdminUsers();
    renderAuthMode();
    // Trước khi vẽ dữ liệu: nếu localStorage bị mất (hết dung lượng, "Clear site
    // data"), khôi phục từ bản mirror IndexedDB rồi tải lại trang 1 lần.
    bootstrapIndexedDbRecovery();
    bindAuthEvents();
    bindUserMgmtEvents();
    // Máy mới/mất localStorage: tự lấy Web API Key công khai để đăng nhập Google.
    schedulePublicConfigBootstrap();
    // LƯU Ý: bindSwapMgmtEvents / bindBackupCenterEvents / bindCloudSyncEvents
    // cố ý KHÔNG gọi ở đây — chúng đã nằm trong unlockAdminDashboard() và
    // chỉ chạy 1 lần. Gọi ở cả hai nơi sẽ khiến mỗi nút có 2 listener:
    // 1 cú bấm -> 2 bản sao lưu, 2 confirm, 2 file tải xuống.

    // Kiểm tra phiên đăng nhập quản trị trong sessionStorage.
    // Phiên quá 12 giờ bị huỷ: máy dùng chung ở văn phòng không nên giữ quyền
    // admin qua nhiều ngày chỉ vì tab chưa đóng.
    let isAuth = sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN) === 'true';
    if (isAuth && isSessionExpired()) {
      clearAdminSession();
      isAuth = false;
    }
    if (isAuth) {
      try {
        const storedUser = sessionStorage.getItem(STORAGE_KEYS.CURRENT_USER);
        if (storedUser) state.currentUser = JSON.parse(storedUser);
      } catch (err) {
        state.currentUser = state.adminUsers[0] || null;
      }

      // Không tin mỗi cờ sessionStorage: nó có thể bị đặt tay hoặc còn sót
      // sau khi phiên Firebase/Google đã hết. Chỉ mở dashboard khi có phiên
      // Google thật, hoặc trong môi trường test có cờ riêng.
      const currentAuthUser = window.CloudSyncManager
        && typeof window.CloudSyncManager.getCurrentAuthUser === 'function'
        ? window.CloudSyncManager.getCurrentAuthUser()
        : null;
      const hasGoogleSession = !!(currentAuthUser && !currentAuthUser.isAnonymous);
      if (isTestEnv() || hasGoogleSession) {
        state.isAuthenticated = true;
        unlockAdminDashboard();
      } else {
        state.isAuthenticated = false;
        lockAdminDashboard();
        const whenReady = window.CloudSyncManager
          && typeof window.CloudSyncManager.whenAuthReady === 'function'
          ? window.CloudSyncManager.whenAuthReady
          : null;
        if (whenReady) {
          // Firebase có thể đang khôi phục phiên Google sau khi tải lại.
          whenReady(2000).then(user => {
            if (user && !user.isAnonymous && !state.isAuthenticated) {
              state.isAuthenticated = true;
              unlockAdminDashboard();
            } else if (!state.isAuthenticated) {
              clearAdminSession();
              lockAdminDashboard();
            }
          }).catch(() => {
            if (!state.isAuthenticated) {
              clearAdminSession();
              lockAdminDashboard();
            }
          });
        } else {
          clearAdminSession();
        }
      }
    } else {
      lockAdminDashboard();
    }

    window.addEventListener('pagehide', persistLocalStateOnExit);

    // Lắng nghe sự kiện đồng bộ giữa các tab
    window.addEventListener('storage', (e) => {
      if (!state.isAuthenticated) return;
      if (e.key === STORAGE_KEYS.STUDENTS) {
        loadData();
        renderAll();
        showToast('Có sinh viên vừa đăng ký từ Cổng Sinh Viên!', 'info');
      } else if (e.key === STORAGE_KEYS.REG_CONFIG) {
        loadRegConfig();
        renderRegConfigUI();
      } else if (e.key === STORAGE_KEYS.ADMIN_USERS) {
        loadAdminUsers();
        renderUserMgmtTable();
      } else if (e.key === STORAGE_KEYS.SWAP_REQUESTS) {
        updateSwapCountBadges();
        renderSwapRequestsTable();
        showToast('Có đề xuất đổi ca mới từ sinh viên!', 'info');
      } else if (e.key === STORAGE_KEYS.EVENTS) {
        if (typeof EventManager !== 'undefined') {
          state.events = EventManager.getEvents();
        }
      }
    });

    // Cloud Sync kéo dữ liệu về: phải có handler riêng vì sự kiện 'storage'
    // do JS tự phát không mang .key, nên các nhánh e.key === ... ở trên không chạy được.
    window.addEventListener('ts:data-changed', (e) => {
      if (!state.isAuthenticated) return;
      const keys = (e.detail && Array.isArray(e.detail.keys)) ? e.detail.keys : [];
      const touched = (k) => !keys.length || keys.includes(k);

      if (touched(STORAGE_KEYS.STUDENTS) || touched(STORAGE_KEYS.MONTH_SCHEDULE)
        || touched(STORAGE_KEYS.ALL_MONTHS) || touched(STORAGE_KEYS.ACTIVE_MONTH)
        || touched(STORAGE_KEYS.SCHEDULE) || touched(STORAGE_KEYS.TWO_WEEK_SCHEDULE)
        || touched(STORAGE_KEYS.CLAIM_REQUESTS)) {
        loadData();
        renderAll();
        if (typeof window.renderEventsTable === 'function') window.renderEventsTable();
      }
      if (touched(STORAGE_KEYS.REG_CONFIG)) {
        loadRegConfig();
        renderRegConfigUI();
      }
      if (touched(STORAGE_KEYS.ADMIN_USERS)) {
        loadAdminUsers();
        renderUserMgmtTable();
      }
      if (touched(STORAGE_KEYS.SWAP_REQUESTS)) {
        updateSwapCountBadges();
        renderSwapRequestsTable();
      }
      if (touched(STORAGE_KEYS.EVENTS) && typeof EventManager !== 'undefined') {
        state.events = EventManager.getEvents();
        if (typeof window.renderEventsTable === 'function') window.renderEventsTable();
      }
    });

    // Cảnh báo đầy dung lượng lưu trữ
    window.addEventListener('ts:storage-full', (e) => {
      const msg = (e.detail && e.detail.message) || 'Bộ nhớ trình duyệt đã đầy!';
      showToast('⚠️ ' + msg, 'error', 8000);
    });

    // Lượt kéo tự động lúc mở trang (cloud_sync autoInit). Có thể tới TRƯỚC
    // hoặc SAU khi dashboard mở khoá, nên chỉ ghi nhận rồi để
    // resumePendingCloudSync() xử lý khi đã đăng nhập.
    window.addEventListener('ts:cloud-auto-pull', (e) => {
      // Chỉ giữ cờ cần dùng: detail.result.data là NGUYÊN payload riêng tư
      // trên Cloud, không được nằm trong bộ nhớ suốt đời trang.
      const detail = (e && e.detail) || {};
      const result = detail.result || {};
      const publicRetry = detail.publicRetry || null;
      pendingCloudAutoPull = {
        result: { success: Boolean(result.success), skipped: Boolean(result.skipped) },
        publicRetry: publicRetry ? { success: publicRetry.success, error: publicRetry.error } : null
      };
      resumePendingCloudSync();
    });

    // Vừa áp một bản Cloud riêng tư (không phải nhánh công khai): bản đó còn
    // theo lịch 4 tuần cũ thì đẩy kết quả chuyển kỳ lên (publishCalendarMigration).
    window.addEventListener('ts:cloud-synced', (e) => {
      const detail = e && e.detail;
      if (!detail || detail.public) return;
      noteCloudCopyApplied(detail.payload);
    });
  }

  // ---------------------------------------------------------------------------
  // THAY ĐỔI CÒN TREO SAU KHI TẢI LẠI TRANG (sync-rules-privacy-05, admin-ui-07)
  // ---------------------------------------------------------------------------
  // Xoá/sửa sự kiện rồi F5 (hoặc mất mạng, xung đột) trước khi PATCH xong: máy
  // giữ cờ dirty nên lượt kéo tự động bỏ qua — đúng, để sự kiện không sống lại
  // — nhưng trước đây IM LẶNG: không cảnh báo, không thử lại, trang sinh viên
  // vẫn hiện sự kiện cũ. Giờ: cảnh báo, và thử đẩy lại ĐÚNG MỘT lần khi được
  // phép (pushToCloud vẫn kiểm tra xung đột / guard như mọi lần đẩy).
  let pendingCloudAutoPull = null;
  let cloudResumeHandled = false;
  // Đã cảnh báo + thử đẩy lại thay đổi treo trong trang này chưa. Dùng chung
  // cho resumePendingCloudSync và lượt kéo sau đăng nhập Google: đăng nhập ở
  // tab mới mở khoá dashboard (→ resume đẩy lần 1) rồi lượt kéo của chính nó
  // lại bị bỏ qua vì vẫn dirty — không được đẩy lần 2 kèm cảnh báo thứ hai.
  let cloudPendingRetryDone = false;

  function resumePendingCloudSync() {
    if (cloudResumeHandled || !pendingCloudAutoPull || !state.isAuthenticated) return;
    cloudResumeHandled = true;
    const info = pendingCloudAutoPull;
    pendingCloudAutoPull = null;
    const result = info.result || {};

    if (result.success && result.skipped) {
      if (cloudPendingRetryDone) return;
      cloudPendingRetryDone = true;
      // Máy CHƯA từng đồng bộ (lastCloudUpdatedAt = 0) thì pushToCloud không
      // preflight được — tuyệt đối không tự đẩy mù, chỉ cảnh báo.
      let hasSyncedBefore = false;
      try {
        hasSyncedBefore = Number((window.CloudSyncManager.getConfig() || {}).lastCloudUpdatedAt) > 0;
      } catch (e) { hasSyncedBefore = false; }
      if (canAutoPushToCloud() && hasSyncedBefore) {
        showToast(
          'Máy này còn thay đổi CHƯA đẩy lên Cloud từ lần trước (ví dụ xoá/sửa sự kiện) — đang đẩy lại…',
          'warning',
          8000
        );
        pushCloudWithWarning({ successMessage: 'Đã đẩy lại thay đổi còn treo lên Cloud.' });
      } else {
        showToast(
          'Máy này có thay đổi CHƯA đẩy lên Cloud nên chưa kéo dữ liệu Cloud về (giữ bản trên máy). '
            + 'Hãy mở Trung tâm Đồng bộ để đẩy lên hoặc xử lý xung đột.',
          'warning',
          9000
        );
      }
      return;
    }

    if (info.publicRetry && info.publicRetry.success === false) {
      showToast(
        'Trang sinh viên CHƯA được cập nhật từ lần đẩy trước: '
          + (info.publicRetry.error || 'lỗi không rõ')
          + '. Hãy mở Trung tâm Đồng bộ và đẩy lại.',
        'warning',
        9000
      );
    }
  }

  // ---------------------------------------------------------------------------
  // ĐĂNG NHẬP GOOGLE + NHẬN CA RẢNH TỰ ĐỘNG
  // ---------------------------------------------------------------------------
  // Ca rảnh KHÔNG cần cán bộ duyệt từng yêu cầu. Sau khi cán bộ đăng nhập
  // Google (UID nằm trong /staff), app tự kéo yêu cầu và gộp ca rảnh vào danh
  // sách CTV. Lịch trực vẫn chỉ được xếp khi cán bộ bấm nút xếp ca.
  let lastStudentRequestPullAt = 0;

  function getCurrentGoogleStaffUser() {
    if (!window.CloudSyncManager || typeof window.CloudSyncManager.getCurrentAuthUser !== 'function') {
      return null;
    }
    try {
      const user = window.CloudSyncManager.getCurrentAuthUser();
      return user && !user.isAnonymous ? user : null;
    } catch (e) {
      return null;
    }
  }

  function updateAdminGoogleStatus(message, tone) {
    const el = elements.adminGoogleAuthStatus;
    if (!el) return;
    el.textContent = message || '';
    let color = 'var(--text-muted, #64748b)';
    if (tone === 'error') color = '#ef4444';
    else if (tone === 'success') color = '#16a34a';
    else if (tone === 'info') color = '#0284c7';
    el.style.color = color;
    // Một số chế độ dark-mode tự đặt -webkit-text-fill-color; đặt kèm để
    // màu trạng thái (đỏ/xanh) không bị luật kế thừa của trình duyệt che mất.
    el.style.webkitTextFillColor = color;
  }

  async function handleAdminGoogleLogin() {
    hideAuthError();
    if (!window.CloudSyncManager
      || typeof window.CloudSyncManager.signInWithGoogle !== 'function'
      || typeof window.CloudSyncManager.checkStaffAccess !== 'function') {
      showAuthError('Cloud Sync chưa sẵn sàng để đăng nhập Google.');
      return;
    }

    const cfg = window.CloudSyncManager.getConfig();
    if (!cfg || !String(cfg.apiKey || '').trim()) {
      // Máy mới/mất localStorage: tự lấy Web API Key công khai từ Cloud rồi
      // đăng nhập tiếp, không bắt người dùng mở Trung tâm Đồng bộ trước.
      updateAdminGoogleStatus('⏳ Đang lấy Web API Key công khai từ Cloud…', 'info');
      let pub = null;
      try {
        pub = typeof window.CloudSyncManager.pullPublicClientConfig === 'function'
          ? await window.CloudSyncManager.pullPublicClientConfig()
          : null;
      } catch (e) {
        pub = { success: false, error: e.message };
      }
      const freshCfg = window.CloudSyncManager.getConfig();
      if (!freshCfg || !String(freshCfg.apiKey || '').trim()) {
        const msg = 'Chưa lấy được Web API Key từ Cloud'
          + (pub && pub.error ? ': ' + pub.error : '.')
          + ' Bấm "☁️ Kéo Dữ Liệu Mới Nhất Từ Cloud" để thử lại.';
        showAuthError(msg);
        updateAdminGoogleStatus('⚠️ ' + msg, 'error');
        return;
      }
    }

    const btn = elements.btnAdminGoogleLogin;
    const originalText = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span>⏳ Đang mở Google…</span>';
    }
    updateAdminGoogleStatus('⏳ Đang mở bảng chọn tài khoản Google…', 'info');

    try {
      const res = await window.CloudSyncManager.signInWithGoogle();
      if (!res || !res.success) {
        showAuthError((res && res.error) || 'Không đăng nhập được Google.');
        updateAdminGoogleStatus('❌ ' + ((res && res.error) || 'Đăng nhập Google thất bại.'), 'error');
        return;
      }

      const user = res.user || window.CloudSyncManager.getCurrentAuthUser();
      if (!user || !user.uid) {
        showAuthError('Không lấy được UID tài khoản Google.');
        updateAdminGoogleStatus('❌ Không lấy được UID Google.', 'error');
        return;
      }

      updateAdminGoogleStatus('⏳ Đang kiểm tra quyền cán bộ trong /staff hoặc /staff_emails…', 'info');
      const access = await window.CloudSyncManager.checkStaffAccess(user.uid, user.email);
      if (!access || !access.success || !access.allowed) {
        try {
          await window.CloudSyncManager.signOutFirebase();
        } catch (e) {}
        const msg = (access && access.error)
          || `Tài khoản ${user.email || user.uid} chưa được cấp quyền cán bộ. Thêm UID ${user.uid} vào /staff hoặc email ${user.email || ''} vào /staff_emails trên Firebase.`;
        showAuthError(msg);
        updateAdminGoogleStatus('❌ ' + msg, 'error');
        return;
      }

      const adminUser = {
        id: 'google_' + user.uid,
        username: user.email || user.uid,
        fullName: user.displayName || user.email || 'Cán bộ Google',
        role: 'Cán bộ (Google)',
        authProvider: 'google',
        googleUid: user.uid,
        googleEmail: user.email || '',
        staffVia: access.via || 'uid'
      };
      authenticateSuccess(adminUser);
      // Đăng nhập Google = phiên đầy đủ (không còn là phiên khôi phục cục bộ).
      state.localOnlySession = false;
      const viaLabel = access.via === 'email' ? 'email đã cấp trước' : 'UID';

      // Máy mới đăng nhập Google: kéo ngay dữ liệu riêng tư từ Cloud để không
      // làm việc trên danh sách/lịch cũ. Chế độ auto: không hỏi; nếu máy có
      // thay đổi chưa đẩy (ca gán tay…) thì giữ bản trên máy.
      let pulledPrivate = false;
      let skippedPrivate = false;
      try {
        const pullPrivate = await window.CloudSyncManager.pullFromCloud(undefined, { auto: true });
        if (pullPrivate && pullPrivate.success && !pullPrivate.skipped) {
          pulledPrivate = true;
          loadAdminUsers();
          loadData();
          renderAll();
          if (typeof window.renderEventsTable === 'function') window.renderEventsTable();
        } else if (pullPrivate && pullPrivate.success && pullPrivate.skipped) {
          // Máy có thay đổi chưa đẩy (vd. xoá sự kiện mà lần đẩy bị từ chối vì
          // xung đột): giữ bản trên máy nhưng PHẢI báo, nếu không cán bộ tưởng
          // đã có dữ liệu Cloud mới nhất, còn trang sinh viên vẫn hiện bản cũ.
          skippedPrivate = true;
          // Đăng nhập tương tác đã tự cảnh báo: lượt kéo tự động lúc mở trang
          // (nếu tới sau) không cần nhắc lại. Thử đẩy lại một lần nếu máy đã
          // từng đồng bộ (pushToCloud vẫn kiểm tra xung đột như mọi lần).
          // resumePendingCloudSync (chạy trong authenticateSuccess) đã làm việc
          // này rồi thì thôi: tránh đẩy hai lần với hai cảnh báo trái nhau.
          cloudResumeHandled = true;
          if (!cloudPendingRetryDone) {
            cloudPendingRetryDone = true;
            showToast(
              'Máy này có thay đổi CHƯA đẩy lên Cloud nên chưa kéo dữ liệu Cloud về (giữ bản trên máy). '
                + 'Hãy mở Trung tâm Đồng bộ để đẩy lên hoặc xử lý xung đột.',
              'warning',
              9000
            );
            let syncedBefore = false;
            try {
              syncedBefore = Number((window.CloudSyncManager.getConfig() || {}).lastCloudUpdatedAt) > 0;
            } catch (cfgErr) { syncedBefore = false; }
            if (syncedBefore && canAutoPushToCloud()) {
              pushCloudWithWarning({ successMessage: 'Đã đẩy lại thay đổi còn treo lên Cloud.' });
            }
          }
        } else if (pullPrivate && pullPrivate.error) {
          showToast('Không kéo được dữ liệu Cloud: ' + pullPrivate.error, 'warning', 7000);
        }
      } catch (pullErr) {
        console.warn('[Admin] Kéo dữ liệu Cloud sau Google login thất bại:', pullErr && pullErr.message);
      }

      updateAdminGoogleStatus(
        `✅ Đã xác thực ${user.email || user.uid} (qua ${viaLabel}).`
          + (pulledPrivate ? ' Đã kéo dữ liệu Cloud.' : '')
          + (skippedPrivate ? ' Chưa kéo dữ liệu Cloud vì máy có thay đổi chưa đẩy.' : '')
          + ' Ca rảnh sẽ được nhận tự động.',
        'success'
      );
      // Nhận ca rảnh ngay sau khi đăng nhập; không chờ cán bộ bấm duyệt.
      await pullStudentRequests({ silent: false, reason: 'google-login' });
    } catch (err) {
      showAuthError('Lỗi đăng nhập Google: ' + ((err && err.message) || 'không xác định'));
      updateAdminGoogleStatus('❌ Lỗi đăng nhập Google.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalText || '<span>Đăng nhập bằng Google</span>';
      }
    }
  }

  /**
   * Chuẩn hoá khoá tháng ca rảnh về 'YYYY-MM'.
   *
   * Cloud cũ từng ghi khoá này bằng JSON.stringify nên localStorage có thể là
   * `"2026-11"` (kèm ngoặc kép). Nếu so nguyên chuỗi, regex tháng không khớp
   * và resetAvailabilityIfNewMonth tưởng là tháng khác -> xoá sạch ca rảnh.
   */
  function normalizeAvailabilityMonthKey(value) {
    if (value === null || value === undefined) return '';
    let text = String(value).trim();
    if (!text) return '';
    if ((text.startsWith('"') && text.endsWith('"'))
      || (text.startsWith("'") && text.endsWith("'"))) {
      try {
        text = JSON.parse(text);
      } catch (e) {
        text = text.slice(1, -1);
      }
      text = String(text).trim();
    }
    const match = /^(\d{4})-(\d{1,2})$/.exec(text);
    if (match) return `${match[1]}-${String(match[2]).padStart(2, '0')}`;
    return text;
  }

  /** Khoá tháng 'YYYY-MM' mà ca rảnh trên máy đang thuộc về. */
  function readAvailabilityMonthKey() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.AVAILABILITY_MONTH);
      const normalized = normalizeAvailabilityMonthKey(raw);
      // Tự chữa khoá cũ bị bọc ngoặc kép để lần đọc sau không tái phát.
      if (normalized && normalized !== raw) {
        try { localStorage.setItem(STORAGE_KEYS.AVAILABILITY_MONTH, normalized); } catch (e) {}
      }
      return normalized;
    } catch (e) {
      return '';
    }
  }

  /** Ghi khoá tháng dưới dạng chuỗi thô 'YYYY-MM' (không JSON.stringify). */
  function writeAvailabilityMonthKey(value) {
    const normalized = normalizeAvailabilityMonthKey(value);
    if (!normalized) return false;
    try {
      localStorage.setItem(STORAGE_KEYS.AVAILABILITY_MONTH, normalized);
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Kéo yêu cầu từ Cloud và gộp ca rảnh NGAY (không có bước duyệt).
   * Đề xuất đổi ca vẫn được đưa vào hàng chờ để cán bộ duyệt riêng.
   */
  async function pullStudentRequests(options) {
    const opts = options || {};
    const silent = opts.silent === true;
    if (!window.CloudSyncManager
      || typeof window.CloudSyncManager.pullRequests !== 'function'
      || typeof window.CloudSyncManager.applyRequestsPayload !== 'function') {
      if (!silent) showToast('Cloud Sync chưa sẵn sàng!', 'warning');
      return { success: false, error: 'Cloud Sync chưa sẵn sàng.' };
    }
    if (!getCurrentGoogleStaffUser()) {
      if (!silent) {
        showToast('Cần đăng nhập Google (cán bộ) để nhận ca rảnh từ Cloud.', 'warning', 6500);
      }
      return { success: false, error: 'Cần đăng nhập Google (cán bộ).' };
    }

    lastStudentRequestPullAt = Date.now();
    if (!silent) {
      showToast('⏳ Đang tải ca rảnh & yêu cầu đổi ca từ sinh viên…', 'info', 2500);
    }

    const res = await window.CloudSyncManager.pullRequests();
    if (!res || !res.success) {
      if (!silent) {
        showToast('Lỗi tải yêu cầu: ' + ((res && res.error) || 'không rõ nguyên nhân'), 'error', 7000);
      }
      return res || { success: false, error: 'Lỗi tải yêu cầu.' };
    }

    const applied = window.CloudSyncManager.applyRequestsPayload(res.data, {
      // Ca rảnh được đăng ký lại từ đầu mỗi tháng: chỉ gộp đăng ký của đúng
      // tháng mà danh sách ca rảnh trên máy đang quản lý.
      monthKey: readAvailabilityMonthKey()
    });
    if (!applied || !applied.success) {
      if (!silent) {
        showToast('Lỗi gộp yêu cầu: ' + ((applied && applied.error) || 'không rõ nguyên nhân'), 'error', 7000);
      }
      return applied || { success: false, error: 'Lỗi gộp yêu cầu.' };
    }

    loadData();
    renderAll();
    if (typeof renderSwapRequestsTable === 'function') renderSwapRequestsTable();
    if (typeof updateBackupStats === 'function') updateBackupStats();

    const mergedRegistrations = Number(applied.mergedRegistrations) || 0;
    const mergedSwaps = Number(applied.mergedSwaps) || 0;
    if (mergedRegistrations > 0) {
      showToast(
        `✅ Đã nhận ${mergedRegistrations} đăng ký ca rảnh mới. Cán bộ xếp lịch khi sẵn sàng.`,
        'success',
        6500
      );
    } else if (!silent) {
      showToast('ℹ️ Không có đăng ký ca rảnh mới. Danh sách ca rảnh hiện tại được giữ nguyên.', 'info', 5000);
    }
    if (!silent && mergedSwaps > 0) {
      showToast(`🔄 Có ${mergedSwaps} đề xuất đổi ca trong hàng chờ duyệt.`, 'info', 5000);
    }

    return Object.assign({}, res, { applied });
  }

  /** Tự kéo ca rảnh khi mở dashboard nếu trình duyệt đã có phiên Google cán bộ. */
  function scheduleAutoPullStudentRequests() {
    setTimeout(async () => {
      let user = getCurrentGoogleStaffUser();
      if (!user && window.CloudSyncManager
        && typeof window.CloudSyncManager.whenAuthReady === 'function') {
        try { user = await window.CloudSyncManager.whenAuthReady(2500); } catch (e) { user = null; }
      }
      if (!user) return;
      if (Date.now() - lastStudentRequestPullAt < 15000) return;
      pullStudentRequests({ silent: true, reason: 'auto' });
    }, 900);
  }

  /**
   * Máy mới/mất localStorage: tự lấy Web API Key công khai để nút Google dùng
   * được ngay, không bắt người dùng bấm gì. Không ghi đè danh sách CTV.
   */
  function schedulePublicConfigBootstrap() {
    setTimeout(async () => {
      if (!window.CloudSyncManager
        || typeof window.CloudSyncManager.pullPublicClientConfig !== 'function') {
        return;
      }
      const cfg = window.CloudSyncManager.getConfig();
      if (cfg.apiKey) return;
      try {
        const res = await window.CloudSyncManager.pullPublicClientConfig();
        if (res && res.success) {
          const box = document.getElementById('auth-cloud-sync-status');
          if (box) {
            box.style.display = 'block';
            box.textContent = '✅ Đã tự lấy Web API Key từ Cloud. Bấm "Đăng nhập bằng Google" để tiếp tục.';
            box.style.color = '#16a34a';
          }
        }
      } catch (e) {
        console.warn('[Admin] Không tự lấy được Web API Key công khai:', e && e.message);
      }
    }, 300);
  }

  /**
   * Nút "Kéo Dữ Liệu Mới Nhất Từ Cloud" trên màn đăng nhập.
   * Phải chạy được TRƯỚC khi đăng nhập (đặc biệt khi máy trống):
   *   1) đọc clientConfig công khai để có Web API Key;
   *   2) chỉ kéo dữ liệu riêng tư khi đã có phiên Google cán bộ.
   */
  async function adminTriggerAuthCloudPull() {
    const statusBox = document.getElementById('auth-cloud-sync-status');
    const setStatus = (text, color) => {
      if (!statusBox) return;
      statusBox.style.display = 'block';
      statusBox.textContent = text;
      statusBox.style.color = color;
      statusBox.style.webkitTextFillColor = color;
    };

    if (!window.CloudSyncManager) {
      setStatus('⚠️ Module Cloud Sync chưa sẵn sàng.', '#f59e0b');
      return;
    }

    const cfg = window.CloudSyncManager.getConfig();
    if (!cfg.databaseUrl) {
      const msg = 'Chưa cấu hình Firebase URL. Hãy đăng nhập Google (cán bộ) hoặc khôi phục từ bản sao lưu JSON.';
      setStatus('ℹ️ ' + msg, '#f59e0b');
      showToast(msg, 'info');
      return;
    }

    setStatus('⏳ Đang lấy Web API Key công khai từ Đám mây…', '#0284c7');
    let pub = null;
    try {
      pub = typeof window.CloudSyncManager.pullPublicClientConfig === 'function'
        ? await window.CloudSyncManager.pullPublicClientConfig()
        : { success: false, error: 'Bản Cloud Sync này chưa hỗ trợ lấy clientConfig.' };
    } catch (e) {
      pub = { success: false, error: e.message };
    }

    let user = getCurrentGoogleStaffUser();
    if (!user && typeof window.CloudSyncManager.whenAuthReady === 'function') {
      try { user = await window.CloudSyncManager.whenAuthReady(1200); } catch (e) { user = null; }
    }

    if (!user) {
      if (pub && pub.success) {
        setStatus(
          '✅ Đã lấy Web API Key công khai. Bấm "Đăng nhập bằng Google" để kéo tài khoản & dữ liệu riêng tư.',
          '#16a34a'
        );
        showToast('Đã lấy Web API Key công khai từ Cloud. Hãy đăng nhập Google cán bộ.', 'success', 6000);
      } else {
        setStatus('✕ ' + ((pub && pub.error) || 'Không lấy được cấu hình Cloud.'), '#ef4444');
      }
      return;
    }

    setStatus('⏳ Đang kéo tài khoản & dữ liệu riêng tư từ Đám mây…', '#0284c7');
    const res = await window.CloudSyncManager.pullFromCloud(undefined, { auto: true });
    if (res && res.success && !res.skipped) {
      loadAdminUsers();
      renderAuthMode();
      setStatus('✅ Đã đồng bộ tài khoản & dữ liệu mới nhất từ Cloud! Bạn có thể đăng nhập ngay.', '#16a34a');
      showToast('Đã đồng bộ dữ liệu mới nhất từ Cloud!', 'success');
    } else if (res && res.success && res.skipped) {
      setStatus('✅ Đã lấy Web API Key. Máy có thay đổi chưa đẩy nên giữ dữ liệu cục bộ.', '#16a34a');
      showToast('Đã lấy cấu hình Cloud. Giữ dữ liệu cục bộ vì có thay đổi chưa đẩy.', 'info', 6000);
    } else {
      setStatus('✕ Lỗi đồng bộ: ' + ((res && res.error) || 'không rõ nguyên nhân'), '#ef4444');
    }
  }

  window.adminTriggerAuthCloudPull = adminTriggerAuthCloudPull;

  function unlockAdminDashboard() {
    if (elements.authScreen) elements.authScreen.style.display = 'none';
    if (elements.dashboardContainer) elements.dashboardContainer.style.display = 'block';

    updateAdminUserHeader();

    loadData();
    loadRegConfig();

    // CHỈ bind event MỘT LẦN cho toàn vòng đời trang.
    // Trước đây unlockAdminDashboard() chạy cả khi khởi tạo lẫn mỗi lần
    // đăng nhập, khiến cùng một nút có nhiều listener: bấm 1 lần tạo 2 bản
    // sao lưu, gọi 2 confirm(), tải 2 file, và tốn 2/6 ô lưu trữ.
    if (!dashboardEventsBound) {
      dashboardEventsBound = true;
      bindEvents();
      bindRegConfigEvents();
      bindStickyHeroEvents();
      bindViewModeEvents();
      bindImportEvents();
      bindSwapMgmtEvents();
      bindBackupCenterEvents();
      bindCloudSyncEvents();
      bindAuditLogEvents();
      bindShiftCapacityEvents();

      // Cập nhật trạng thái đếm ngược trực tiếp mỗi 30 giây (1 timer duy nhất)
      regLiveStatusTimer = setInterval(updateRegLiveStatus, 30000);
    }

    renderAll();
    renderRegConfigUI();
    updateSwapCountBadges();

    // Nếu đã có phiên Google cán bộ (ví dụ F5 trang), tự nhận ca rảnh mới.
    // Không chặn thao tác: chạy nền, lỗi mạng thì bỏ qua im lặng.
    scheduleAutoPullStudentRequests();

    // Lượt kéo tự động lúc mở trang có thể đã xong trước khi dashboard mở khoá.
    resumePendingCloudSync();
  }

  function lockAdminDashboard() {
    if (elements.authScreen) elements.authScreen.style.display = 'flex';
    if (elements.dashboardContainer) elements.dashboardContainer.style.display = 'none';
    // Mỗi lần hiện màn xác thực, cập nhật xem máy này có mã khôi phục không.
    try { renderRecoveryAvailability(); } catch (e) { /* phần tử chưa sẵn sàng */ }
  }

  /**
   * Lưới an toàn cuối cùng: nếu một thao tác quên gọi save, đóng tab/F5 vẫn
   * giữ dữ liệu đang có trong bộ nhớ xuống localStorage. Không đẩy Cloud ở đây
   * vì pagehide không đủ thời gian cho request mạng.
   */
  function persistLocalStateOnExit() {
    if (!state.isAuthenticated) return;
    try {
      if (Array.isArray(state.students)) {
        localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(state.students));
      }
      if (state.monthSchedule) {
        localStorage.setItem(STORAGE_KEYS.MONTH_SCHEDULE, JSON.stringify(state.monthSchedule));
        localStorage.setItem(STORAGE_KEYS.TWO_WEEK_SCHEDULE, JSON.stringify(state.monthSchedule));
      }
      if (state.currentSchedule) {
        localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(state.currentSchedule));
      }
    } catch (e) { /* hết dung lượng: không chặn trang đóng */ }
  }

  function updateAdminUserHeader() {
    const user = state.currentUser || { fullName: 'Trưởng Ban', role: 'Quản trị viên' };
    if (elements.adminUserName) {
      elements.adminUserName.textContent = user.fullName || user.username;
      elements.adminUserName.title = `${user.fullName} (${user.role})`;
    }
    if (elements.adminUserAvatar) {
      const initial = (user.fullName || user.username || 'A').charAt(0).toUpperCase();
      elements.adminUserAvatar.textContent = initial;
    }

    // Nhãn phiên bản: giúp phát hiện trình duyệt còn chạy bundle cũ.
    // Bước A2 dời nhãn khỏi thanh hồ sơ ở header sang chân hộp thoại Nhật Ký
    // (D12, chữ "Phiên bản giao diện: …"): ở header nó là chữ 10px — lỗi
    // "chữ < 12px" duy nhất của trang trong bản audit mốc — và chen thêm một
    // mẩu chữ vào đúng chỗ hẹp nhất của app bar trên điện thoại.
    // Trình bày đi qua class .admin-build-tag thay cho style.cssText.
    try {
      const slot = document.getElementById('admin-build-slot');
      if (slot && !document.getElementById('admin-build-tag')) {
        const tag = document.createElement('span');
        tag.id = 'admin-build-tag';
        tag.className = 'admin-build-tag';
        tag.title = 'Phiên bản giao diện đang chạy (token ?v= của js/admin.js)';
        tag.textContent = `Phiên bản giao diện: ${ADMIN_BUILD}`;
        slot.appendChild(tag);
      }
    } catch (e) { /* chỉ là nhãn phụ */ }
  }

  function loadAdminUsers() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_USERS);
      if (raw) {
        const list = JSON.parse(raw);
        const legacyFiltered = (Array.isArray(list) ? list : []).filter(user => !isLegacyDefaultAdmin(user));
        const legacyRemoved = (Array.isArray(list) ? list.length : 0) - legacyFiltered.length;
        const retiredResult = purgeRetiredAdminsOnce(legacyFiltered);
        const safeList = retiredResult.list;
        const purgedCount = legacyRemoved + retiredResult.removed;
        state.adminUsers = safeList;
        if (purgedCount > 0) {
          // Không auto-push ở đây: máy có thể chưa đăng nhập Cloud. Người dùng
          // sẽ thấy form Thiết lập lần đầu (nếu không còn tài khoản nào khác).
          try {
            localStorage.setItem(STORAGE_KEYS.ADMIN_USERS, JSON.stringify(safeList));
          } catch (e) {}
          console.warn(`[Security] Đã vô hiệu hoá ${purgedCount} tài khoản không còn được phép (mặc định cũ/đã nghỉ).`);
          auditLog('SECURITY_PURGE', `Vô hiệu hoá ${purgedCount} tài khoản không còn được phép`);
        }
      } else {
        // KHÔNG seed tài khoản mặc định. Máy trống nghĩa là chưa thiết lập:
        // renderAuthMode() sẽ hiện form "Thiết lập lần đầu" để tạo Trưởng ban.
        state.adminUsers = [];
      }

      // Bỏ đăng nhập cục bộ rồi thì hash mật khẩu/PIN còn sót không còn mục
      // đích sử dụng — xoá một lần cho sạch (giữ id/tên/vai trò để hiển thị).
      purgeLocalCredentialsOnce();
    } catch (err) {
      // Dữ liệu hỏng cũng coi như chưa thiết lập — tuyệt đối không rơi về
      // một tài khoản mặc định nào trong mã nguồn.
      state.adminUsers = [];
    }
    renderAuthMode();
  }

  /**
   * Màn xác thực: CHỈ dùng Google Login.
   *
   * Tài khoản cục bộ (username/mật khẩu/PIN) đã bỏ hoàn toàn — mọi ẩn/hiện
   * phức tạp trước đây không còn cần thiết. Email Trưởng ban nằm trong Rules
   * (`/staff_emails` hoặc UID trong `/staff`) là đường cấp quyền duy nhất.
   */
  function renderAuthMode() {
    // Bỏ toàn bộ local account - chỉ hiện Google Login
    // Email vutientai10@gmail.com là account chính duy nhất
    if (elements.authTabs) elements.authTabs.style.display = 'none';
    if (elements.authDivider) elements.authDivider.style.display = 'none';
    if (elements.formAuthCredentials) elements.formAuthCredentials.style.display = 'none';
    if (elements.formAuthPin) elements.formAuthPin.style.display = 'none';
    // Ẩn luôn nút "Tạo Tài Khoản" và form thiết lập lần đầu
    if (elements.btnCreateLocalAccount) elements.btnCreateLocalAccount.style.display = 'none';
    if (elements.adminFirstRun) elements.adminFirstRun.style.display = 'none';
    hideAuthError();
  }

  function saveAdminUsers() {
    localStorage.setItem(STORAGE_KEYS.ADMIN_USERS, JSON.stringify(state.adminUsers));
    if (window.CloudSyncManager && typeof window.CloudSyncManager.triggerAutoPush === 'function') {
      window.CloudSyncManager.triggerAutoPush();
    }
  }

  // ---------------------------------------------------------------------------
  // CHỐNG DÒ MẬT KHẨU / PIN
  // ---------------------------------------------------------------------------
  // PIN chỉ 4 chữ số = 10.000 tổ hợp. Không giới hạn số lần thử thì một người
  // đứng cạnh máy cũng dò ra trong vài phút. Sau 5 lần sai (định dạng hợp lệ)
  // liên tiếp, khoá đăng nhập 60 giây.
  //
  // Chỉ đếm các lần nhập ĐÚNG ĐỊNH DẠNG: gõ rỗng / chữ cái là lỗi nhập liệu,
  // không phải hành vi dò, nên không khoá (và cũng không làm phiền người dùng).
  const LOGIN_GUARD = {
    KEY: 'ts_admin_login_guard',
    MAX_ATTEMPTS: 5,
    LOCK_MS: 60 * 1000,
    SESSION_MAX_MS: 12 * 60 * 60 * 1000,
    SESSION_STARTED_KEY: 'ts_admin_session_started'
  };

  function readLoginGuard() {
    try {
      return JSON.parse(localStorage.getItem(LOGIN_GUARD.KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  function writeLoginGuard(guard) {
    try {
      localStorage.setItem(LOGIN_GUARD.KEY, JSON.stringify(guard));
    } catch (e) {
      // Storage bị chặn: bỏ qua, không chặn đăng nhập của người dùng thật.
    }
  }

  // ==========================================================================
  // BỎ ĐĂNG NHẬP CỤC BỘ + MÃ KHÔI PHỤC THIẾT BỊ
  // ==========================================================================
  // Sản phẩm chỉ còn đăng nhập Google. Hai thứ dưới đây thay thế phần cũ:
  //  1) purgeLocalCredentialsOnce(): xoá hash mật khẩu/PIN còn sót của bản cũ.
  //  2) Mã khôi phục thiết bị: đường lùi khi Google lỗi/mất mạng, chỉ dùng
  //     được trên chính máy đã tạo mã, lưu dạng hash + salt, có giới hạn lần thử.

  const RECOVERY_KEY = 'ts_admin_recovery_v1';
  const LOCAL_CRED_PURGE_KEY = 'ts_admin_local_creds_purged_v1';
  const CREDENTIAL_FIELDS = ['password', 'passwordHash', 'passwordSalt', 'pin', 'pinHash', 'pinSalt'];
  // Bỏ các ký tự dễ nhầm khi đọc/đánh máy lại: 0/O, 1/I/L.
  const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

  /** Đăng nhập cục bộ đã bị gỡ — trả về lỗi rõ ràng thay vì im lặng. */
  function localLoginDisabled() {
    return {
      success: false,
      code: 'LOCAL_LOGIN_DISABLED',
      message: 'Đăng nhập bằng tài khoản cục bộ đã bị gỡ. Vui lòng dùng Google, hoặc mã khôi phục thiết bị.'
    };
  }

  /** Mã khôi phục chỉ được mở cho bộ kiểm thử khi cờ này bật (không bao giờ có trên web). */
  function isTestEnv() {
    try { return window.__TVTS_AUTH_TEST__ === true; } catch (e) { return false; }
  }

  /**
   * Xoá hash mật khẩu/PIN còn sót của bản cũ (một lần mỗi máy).
   * Giữ lại id/username/fullName/role để danh sách cán bộ không bị trống.
   * @returns {boolean} true nếu đã xoá thứ gì đó
   */
  function purgeLocalCredentialsOnce() {
    try {
      if (localStorage.getItem(LOCAL_CRED_PURGE_KEY) === '1') return false;
      // Trong môi trường kiểm thử, giữ nguyên để test luồng đăng nhập cũ.
      if (isTestEnv()) return false;

      let changed = false;
      state.adminUsers = (state.adminUsers || []).map(user => {
        if (!user || typeof user !== 'object') return user;
        const copy = Object.assign({}, user);
        CREDENTIAL_FIELDS.forEach(field => {
          if (Object.prototype.hasOwnProperty.call(copy, field)) {
            delete copy[field];
            changed = true;
          }
        });
        return copy;
      });

      if (changed) {
        try {
          localStorage.setItem(STORAGE_KEYS.ADMIN_USERS, JSON.stringify(state.adminUsers));
        } catch (e) { /* hết dung lượng: đã xoá trong RAM là đủ */ }
      }
      localStorage.setItem(LOCAL_CRED_PURGE_KEY, '1');
      if (changed) auditLog('SETTINGS_UPDATE', 'Đã xoá hash mật khẩu/PIN còn sót của tài khoản cục bộ (bản cũ)');
      return changed;
    } catch (e) {
      return false;
    }
  }

  /** Máy này đã tạo mã khôi phục chưa? */
  function hasRecoveryCode() {
    try {
      const raw = localStorage.getItem(RECOVERY_KEY);
      if (!raw) return false;
      const rec = JSON.parse(raw);
      return !!(rec && rec.hash && rec.salt);
    } catch (e) {
      return false;
    }
  }

  function randomRecoveryCode() {
    let out = '';
    for (let i = 0; i < 12; i++) {
      out += RECOVERY_ALPHABET.charAt(Math.floor(Math.random() * RECOVERY_ALPHABET.length));
    }
    return out.replace(/(.{4})(?=.)/g, '$1-');
  }

  /** Chuẩn hoá mã người dùng nhập: bỏ gạch/space, viết hoa. */
  function normalizeRecoveryCode(input) {
    return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  /**
   * Tạo mã khôi phục mới cho máy này. Chỉ gọi khi đã đăng nhập.
   * @returns {{ code: string }|{ error: string }}
   */
  function createRecoveryCode() {
    if (!state.isAuthenticated) {
      return { error: 'Chỉ tạo được mã khôi phục khi đã đăng nhập.' };
    }
    try {
      const code = randomRecoveryCode();
      const salt = generateSalt();
      localStorage.setItem(RECOVERY_KEY, JSON.stringify({
        salt,
        hash: hashSecret(normalizeRecoveryCode(code), salt),
        createdAt: new Date().toISOString(),
        createdBy: (state.currentUser && (state.currentUser.fullName || state.currentUser.username)) || 'admin'
      }));
      auditLog('PASSWORD_CHANGE', 'Tạo mã khôi phục thiết bị mới');
      return { code };
    } catch (e) {
      return { error: 'Không lưu được mã khôi phục: ' + (e.message || 'lỗi không rõ') };
    }
  }

  /**
   * Kiểm tra mã khôi phục và mở phiên cục bộ nếu đúng.
   * Dùng chung bộ đếm sai/khoá với đăng nhập (LOGIN_GUARD).
   */
  function verifyRecoveryCode(input) {
    const code = normalizeRecoveryCode(input);
    if (!code) return { success: false, message: 'Vui lòng nhập mã khôi phục.' };

    if (rejectIfLoginLocked()) {
      return { success: false, message: 'Tạm khoá do nhập sai quá nhiều lần. Vui lòng thử lại sau.' };
    }

    let rec = null;
    try {
      rec = JSON.parse(localStorage.getItem(RECOVERY_KEY) || 'null');
    } catch (e) { rec = null; }

    if (!rec || !rec.hash || !rec.salt) {
      return { success: false, message: 'Máy này chưa tạo mã khôi phục. Hãy đăng nhập Google rồi tạo mã trước.' };
    }

    const ok = hashSecret(code, rec.salt) === rec.hash;
    if (!ok) {
      registerLoginFailure();
      auditLog('LOGIN_FAILED', 'Sai mã khôi phục thiết bị');
      return { success: false, message: 'Mã khôi phục không đúng.' };
    }

    resetLoginFailures();
    state.localOnlySession = true;
    // Tài khoản đại diện cho phiên khôi phục (không phải tài khoản có mật khẩu).
    const recoveryUser = {
      id: 'recovery-device',
      fullName: 'Khôi phục thiết bị',
      role: 'admin'
    };
    recoveryUser.username = 'recovery';
    authenticateSuccess(recoveryUser);
    auditLog('LOGIN', 'Mở phiên bằng mã khôi phục thiết bị (chỉ dùng dữ liệu cục bộ)');
    showToast(
      '🔑 Đã mở phiên bằng mã khôi phục. Dữ liệu dùng bản trên máy này; Cloud sẽ không được đẩy lên.',
      'info',
      8000
    );
    return { success: true };
  }

  /** Hiện/ẩn khu vực khôi phục trên màn hình xác thực. */
  function renderRecoveryAvailability() {
    if (!elements.authRecoveryBox) return;
    elements.authRecoveryBox.style.display = hasRecoveryCode() ? 'block' : 'none';
  }

  /** Số mili-giây còn bị khoá (0 = không khoá). */
  function getLoginLockRemaining() {
    const guard = readLoginGuard();
    const until = Number(guard.lockedUntil) || 0;
    return until > Date.now() ? until - Date.now() : 0;
  }

  function registerLoginFailure() {
    const guard = readLoginGuard();
    const fails = (Number(guard.fails) || 0) + 1;
    if (fails >= LOGIN_GUARD.MAX_ATTEMPTS) {
      writeLoginGuard({ fails: 0, lockedUntil: Date.now() + LOGIN_GUARD.LOCK_MS });
    } else {
      writeLoginGuard({ fails });
    }
  }

  function resetLoginFailures() {
    writeLoginGuard({ fails: 0 });
  }

  /** Phiên đăng nhập đã quá hạn chưa (mặc định 12 giờ). */
  function isSessionExpired() {
    try {
      const started = Number(sessionStorage.getItem(LOGIN_GUARD.SESSION_STARTED_KEY)) || 0;
      // Phiên tạo trước khi có tính năng này (không có mốc) -> không ép đăng xuất.
      if (!started) return false;
      return Date.now() - started > LOGIN_GUARD.SESSION_MAX_MS;
    } catch (e) {
      return false;
    }
  }

  /**
   * Ghi nhật ký thao tác quản trị (#10).
   * Không bao giờ ném lỗi — nhật ký hỏng/hết dung lượng không được phép làm
   * hỏng thao tác nghiệp vụ đang chạy (AuditLog.log đã tự bọc try/catch).
   */
  function auditLog(action, detail) {
    try {
      if (window.AuditLog && typeof window.AuditLog.log === 'function') {
        window.AuditLog.log(action, detail);
      }
    } catch (e) { /* bỏ qua: nhật ký là phụ, không phải nghiệp vụ */ }
  }

  /**
   * Mirror một key nặng sang IndexedDB sau khi đã ghi localStorage (#16).
   * localStorage vẫn là nguồn đọc chính; IndexedDB chỉ là bản dự phòng dung
   * lượng lớn. Gộp các lần ghi liên tiếp (debounce) để không clone 2–3MB mỗi
   * lần bấm lưu lịch, và không bao giờ ném lỗi.
   */
  const mirrorTimers = {};

  function mirrorToIndexedDb(key, delay = 1200) {
    try {
      if (!window.TvtsStore || typeof window.TvtsStore.mirrorFromLocalStorage !== 'function') return;
      if (typeof window.TvtsStore.available === 'function' && !window.TvtsStore.available()) return;

      clearTimeout(mirrorTimers[key]);
      mirrorTimers[key] = setTimeout(() => {
        try { window.TvtsStore.mirrorFromLocalStorage(key); } catch (e) { /* bỏ qua */ }
      }, delay);
    } catch (e) { /* IndexedDB bị chặn (chế độ riêng tư) — bỏ qua */ }
  }

  /** Xoá sạch dấu vết phiên đăng nhập (token, hồ sơ, mốc thời gian). */
  function clearAdminSession() {    try {
      sessionStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
      sessionStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      sessionStorage.removeItem(LOGIN_GUARD.SESSION_STARTED_KEY);
    } catch (e) {
      // Storage bị chặn: không có gì để xoá.
    }
  }

  /** true nếu đã bị khoá; đồng thời hiển thị thông báo chờ. */
  function rejectIfLoginLocked() {    const remain = getLoginLockRemaining();
    if (!remain) return false;
    showAuthError(
      `Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(remain / 1000)} giây.`
    );
    return true;
  }

  /** PIN hợp lệ về định dạng (4–8 chữ số) — dùng để quyết định có tính là 1 lần thử. */
  function looksLikePin(value) {
    return typeof value === 'string' && /^\d{4,8}$/.test(value.trim());
  }

  /** Mật khẩu hợp lệ về định dạng — không đếm lần bấm nhầm ô trống. */
  function looksLikePassword(value) {
    return typeof value === 'string' && value.trim().length >= 3;
  }

  /**
   * Tạo tài khoản Trưởng ban đầu tiên trên máy chưa có cấu hình.
   * Không có mật khẩu/PIN mặc định: người dùng tự đặt ngay tại đây.
   */
  function handleFirstRunSubmit(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();

    const fullName = elements.firstRunFullName ? elements.firstRunFullName.value.trim() : '';
    const username = elements.firstRunUsername ? elements.firstRunUsername.value.trim().toLowerCase() : '';
    const password = elements.firstRunPassword ? elements.firstRunPassword.value : '';
    const passwordConfirm = elements.firstRunPasswordConfirm ? elements.firstRunPasswordConfirm.value : '';
    const pin = elements.firstRunPin ? elements.firstRunPin.value.trim() : '';
    const pinConfirm = elements.firstRunPinConfirm ? elements.firstRunPinConfirm.value.trim() : '';

    if (!fullName) {
      showAuthError('Vui lòng nhập họ và tên của Trưởng ban.');
      return;
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      showAuthError('Tên đăng nhập phải dài 3–32 ký tự, chỉ gồm chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang.');
      return;
    }
    if (state.adminUsers.some(u => u && String(u.username || '').toLowerCase() === username)) {
      showAuthError(`Tên đăng nhập "${username}" đã tồn tại. Vui lòng chọn tên khác.`);
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      showAuthError('Mật khẩu phải có ít nhất 8 ký tự.');
      return;
    }
    if (password !== passwordConfirm) {
      showAuthError('Mật khẩu xác nhận không khớp.');
      return;
    }
    if (!/^\d{6}$/.test(pin)) {
      showAuthError('Mã PIN phải gồm đúng 6 chữ số.');
      return;
    }
    if (pin !== pinConfirm) {
      showAuthError('Mã PIN xác nhận không khớp.');
      return;
    }

    const user = {
      id: 'usr_' + Date.now(),
      username,
      fullName,
      role: 'Trưởng ban điều hành',
      createdAt: Date.now()
    };
    setUserSecret(user, 'password', password);
    setUserSecret(user, 'pin', pin);

    state.adminUsers.push(user);
    saveAdminUsers();
    auditLog('USER_CREATE', `Tạo tài khoản Trưởng ban đầu tiên "${username}"`);
    if (elements.formAdminFirstRun && typeof elements.formAdminFirstRun.reset === 'function') {
      elements.formAdminFirstRun.reset();
    }
    renderAuthMode();
    authenticateSuccess(user);
    showToast(
      'Đã tạo tài khoản Trưởng ban trên máy này. Nếu Cloud đã có dữ liệu, hãy đăng nhập Google và kéo dữ liệu trước khi đẩy lên Cloud.',
      'info',
      7000
    );
  }

  function bindAuthEvents() {
    // Thiết lập lần đầu khi máy chưa có tài khoản cán bộ nào.
    elements.formAdminFirstRun?.addEventListener('submit', handleFirstRunSubmit);

    // Đăng nhập Google: luôn mở bảng chọn tài khoản (prompt=select_account)
    elements.btnAdminGoogleLogin?.addEventListener('click', handleAdminGoogleLogin);

    // ---- Khôi phục thiết bị bằng mã (đường lùi khi Google lỗi) ----
    renderRecoveryAvailability();

    elements.btnShowRecovery?.addEventListener('click', () => {
      const form = elements.authRecoveryForm;
      if (!form) return;
      const showing = form.style.display !== 'none';
      form.style.display = showing ? 'none' : 'block';
      if (!showing) {
        elements.inputRecoveryCode?.focus();
      }
    });

    const doRecoveryLogin = () => {
      const code = elements.inputRecoveryCode ? elements.inputRecoveryCode.value : '';
      const res = verifyRecoveryCode(code);
      if (!res.success) {
        showAuthError(res.message || 'Mã khôi phục không đúng.');
        if (elements.inputRecoveryCode) elements.inputRecoveryCode.focus();
      } else if (elements.authRecoveryForm) {
        elements.authRecoveryForm.style.display = 'none';
      }
    };

    elements.btnRecoveryLogin?.addEventListener('click', doRecoveryLogin);
    elements.inputRecoveryCode?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doRecoveryLogin();
      }
    });

    // Tạo / đổi mã khôi phục (chỉ khi đã đăng nhập)
    elements.btnCreateRecoveryCode?.addEventListener('click', () => {
      const res = createRecoveryCode();
      const out = document.getElementById('recovery-code-result');
      if (res.error) {
        showToast('⚠️ ' + res.error, 'error', 8000);
        return;
      }
      if (out) out.textContent = res.code;
      showToast(`🔑 Mã khôi phục mới: ${res.code} — hãy ghi lại ngay, chỉ hiện một lần!`, 'success', 15000);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(res.code).catch(() => {});
        }
      } catch (e) { /* clipboard bị chặn: người dùng vẫn thấy mã trên màn hình */ }
      renderRecoveryAvailability();
    });

    // Chuyển tab Đăng nhập: Mật khẩu vs Mã PIN
    elements.tabAuthPwd?.addEventListener('click', () => {
      elements.tabAuthPwd.classList.add('active');
      elements.tabAuthPin?.classList.remove('active');
      if (elements.formAuthCredentials) elements.formAuthCredentials.style.display = 'block';
      if (elements.formAuthPin) elements.formAuthPin.style.display = 'none';
      hideAuthError();
    });

    elements.tabAuthPin?.addEventListener('click', () => {
      elements.tabAuthPin.classList.add('active');
      elements.tabAuthPwd?.classList.remove('active');
      if (elements.formAuthPin) elements.formAuthPin.style.display = 'block';
      if (elements.formAuthCredentials) elements.formAuthCredentials.style.display = 'none';
      hideAuthError();
    });

    // Xử lý đăng nhập Form 1: Username & Password
    elements.formAuthCredentials?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = elements.inputAuthUsername ? elements.inputAuthUsername.value.trim().toLowerCase() : '';
      const password = elements.inputAuthPassword ? elements.inputAuthPassword.value : '';

      if (rejectIfLoginLocked()) return;

      let matched = findUserByPassword(username, password);
      
      // Nếu chưa khớp trong memory local (ví dụ vừa mở tab ẩn danh và cloud pull chưa về kịp):
      if (!matched && window.CloudSyncManager && typeof window.CloudSyncManager.pullFromCloud === 'function') {
        try {
          const res = await window.CloudSyncManager.pullFromCloud();
          if (res.success) {
            loadAdminUsers();
            matched = findUserByPassword(username, password);
          }
        } catch (err) {}
      }

      if (matched) {
        authenticateSuccess(matched);
      } else {
        if (looksLikePassword(password)) registerLoginFailure();
        // Chỉ ghi tên đăng nhập đã thử — TUYỆT ĐỐI không ghi mật khẩu.
        auditLog('LOGIN_FAILED', `Sai mật khẩu cho tài khoản "${username}"`);
        showAuthError('Tên đăng nhập hoặc mật khẩu không chính xác!');
      }
    });

    // Xử lý đăng nhập Form 2: Mã PIN nhanh
    elements.formAuthPin?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = elements.inputAuthPin ? elements.inputAuthPin.value.trim() : '';
      if (rejectIfLoginLocked()) return;
      let matched = findUserByPin(pin);

      // Nếu chưa khớp trong memory local (ví dụ vừa mở tab ẩn danh và cloud pull chưa về kịp):
      if (!matched && window.CloudSyncManager && typeof window.CloudSyncManager.pullFromCloud === 'function') {
        try {
          const res = await window.CloudSyncManager.pullFromCloud();
          if (res.success) {
            loadAdminUsers();
            matched = findUserByPin(pin);
          }
        } catch (err) {}
      }

      if (matched) {
        authenticateSuccess(matched);
      } else {
        if (looksLikePin(pin)) registerLoginFailure();
        // Không ghi giá trị PIN đã nhập.
        auditLog('LOGIN_FAILED', 'Sai mã PIN đăng nhập nhanh');
        showAuthError('Mã PIN không đúng! Vui lòng thử lại hoặc dùng tài khoản.');
      }
    });

    // Tự động ẩn lỗi khi người dùng bắt đầu gõ lại
    elements.inputAuthUsername?.addEventListener('input', hideAuthError);
    elements.inputAuthPassword?.addEventListener('input', hideAuthError);
    elements.inputAuthPin?.addEventListener('input', hideAuthError);

    // Đăng xuất an toàn
    elements.btnAdminLogout?.addEventListener('click', async () => {
      if (confirm('Bạn có chắc chắn muốn đăng xuất khỏi phiên làm việc Quản Trị?')) {
        clearAdminSession();
        state.isAuthenticated = false;
        state.currentUser = null;
        state.localOnlySession = false;
        lockAdminDashboard();
        // Đăng xuất luôn phiên Google để máy dùng chung không giữ quyền Cloud.
        if (window.CloudSyncManager && typeof window.CloudSyncManager.signOutFirebase === 'function') {
          try { await window.CloudSyncManager.signOutFirebase(); } catch (e) {}
        }
        showToast('Đã đăng xuất khỏi hệ thống an toàn!', 'info');
      }
    });

    // Xuất API xác thực cho kiểm thử và tích hợp
    window.AdminAuth = {
      // ⚠️ Đăng nhập cục bộ (username/mật khẩu, PIN) ĐÃ BỊ GỠ khỏi sản phẩm.
      // Hai hàm dưới chỉ còn để bộ kiểm thử chạy lại các luồng cũ; trên web
      // `window.__TVTS_AUTH_TEST__` không bao giờ được đặt nên chúng luôn trả
      // về lỗi LOCAL_LOGIN_DISABLED.
      login: (username, password) => {
        if (!isTestEnv()) return localLoginDisabled();
        if (rejectIfLoginLocked()) {
          return { success: false, message: 'Tạm khoá do nhập sai quá nhiều lần.' };
        }
        const uStr = (username || '').trim().toLowerCase();
        const matched = findUserByPassword(uStr, password);
        if (matched) {
          authenticateSuccess(matched);
          return { success: true, user: matched };
        }
        if (looksLikePassword(password)) registerLoginFailure();
        auditLog('LOGIN_FAILED', `Sai mật khẩu cho tài khoản "${uStr}"`);
        showAuthError('Tên đăng nhập hoặc mật khẩu không chính xác!');
        return { success: false, message: 'Tên đăng nhập hoặc mật khẩu không chính xác!' };
      },
      loginPin: (pin) => {
        if (!isTestEnv()) return localLoginDisabled();
        const pStr = (pin || '').trim();
        if (rejectIfLoginLocked()) {
          return { success: false, message: 'Tạm khoá do nhập sai quá nhiều lần.' };
        }
        const matched = findUserByPin(pStr);
        if (matched) {
          authenticateSuccess(matched);
          return { success: true, user: matched };
        }
        if (looksLikePin(pStr)) registerLoginFailure();
        auditLog('LOGIN_FAILED', 'Sai mã PIN đăng nhập nhanh');
        showAuthError('Mã PIN không đúng! Vui lòng thử lại hoặc dùng tài khoản.');
        return { success: false, message: 'Mã PIN không đúng!' };
      },
      // ---- Mã khôi phục thiết bị (đường lùi khi Google lỗi) ----
      hasRecoveryCode,
      createRecoveryCode,
      verifyRecoveryCode,
      isLocalOnlySession: () => state.localOnlySession === true,
      logout: () => {
        // Ghi nhật ký TRƯỚC khi xoá phiên, nếu không sẽ mất tên người thực hiện.
        auditLog('LOGOUT', 'Đăng xuất khỏi trang quản trị');
        clearAdminSession();
        state.isAuthenticated = false;
        state.currentUser = null;
        lockAdminDashboard();
        if (window.CloudSyncManager && typeof window.CloudSyncManager.signOutFirebase === 'function') {
          try {
            const out = window.CloudSyncManager.signOutFirebase();
            if (out && typeof out.catch === 'function') out.catch(() => {});
          } catch (e) {}
        }
      },
      isAuthenticated: () => state.isAuthenticated,
      getCurrentUser: () => state.currentUser,
      getAdminUsers: () => [...state.adminUsers],
      // Dùng cho kiểm thử & chẩn đoán: phiên đã quá hạn 12 giờ chưa?
      isSessionExpired: () => isSessionExpired(),
      // Dùng cho kiểm thử: chạy lại bước xoá hash mật khẩu/PIN còn sót.
      purgeLocalCredentials: () => purgeLocalCredentialsOnce()
    };
  }

  /**
   * Chỉ giữ các trường KHÔNG bí mật của tài khoản cán bộ.
   * Dùng khi serialize vào sessionStorage — mật khẩu/PIN không bao giờ được
   * ghi ra storage mà script cùng origin (hoặc extension) đọc được.
   */
  function publicUserFields(user) {
    if (!user || typeof user !== 'object') return null;
    return {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role
    };
  }

  /**
   * Cửa DUY NHẤT ghi phiên đăng nhập vào sessionStorage.
   * Mọi nơi khác phải gọi hàm này — nhờ vậy không thể vô tình serialize
   * mật khẩu/PIN của cán bộ ra storage (có test 6.13 canh).
   */
  function persistCurrentUser(user) {
    try {
      sessionStorage.setItem(
        STORAGE_KEYS.CURRENT_USER,
        JSON.stringify(publicUserFields(user))
      );
    } catch (e) {
      // Storage bị chặn (chế độ riêng tư) — phiên vẫn dùng được trong RAM.
    }
  }

  function authenticateSuccess(user) {
    state.isAuthenticated = true;
    state.currentUser = user;
    // Nếu tài khoản còn lưu plaintext (mặc định / dữ liệu cũ) thì băm ngay.
    upgradeLegacyCredentials(user);
    sessionStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, 'true');
    // Đăng nhập thành công -> xoá bộ đếm sai và ghi mốc bắt đầu phiên.
    resetLoginFailures();
    try {
      sessionStorage.setItem(LOGIN_GUARD.SESSION_STARTED_KEY, String(Date.now()));
    } catch (e) { /* storage bị chặn */ }
    // KHÔNG serialize mật khẩu/PIN vào sessionStorage.
    //
    // sessionStorage đọc được từ bất kỳ script cùng origin nào (XSS, extension),
    // và trên máy dùng chung nó tồn tại tới khi đóng tab. Chỉ cần id/username/
    // fullName/role để vẽ header và phân quyền; thông tin xác thực tra lại từ
    // state.adminUsers khi thực sự cần (đổi mật khẩu).
    persistCurrentUser(user);

    auditLog('LOGIN', `Đăng nhập bằng tài khoản "${user.username}" (${user.role || 'staff'})`);

    hideAuthError();
    unlockAdminDashboard();
    showToast(`Xin chào ${user.fullName}! Đăng nhập quản trị thành công.`, 'success');

    // Đã bỏ cảnh báo mật khẩu yếu: nó hiện mỗi lần đăng nhập vì mật khẩu nằm
    // trong mã nguồn công khai, nên cảnh báo luôn bật và chỉ gây mời mắt sau vài
    // lần. Việc đổi mật khẩu vẫn làm được qua nút "🔑 Cấp Quyền & Đổi MK".
  }

  /**
   * Cảnh báo mật khẩu yếu — ĐÃ BỎ theo yêu cầu chủ dự án (2026-10-17).
   * @deprecated Không còn được gọi. Giữ lại để tham chiếu lịch sử.
   */
  function warnIfWeakCredentials() {
    return;
  }

  function showAuthError(msg) {
    if (elements.authErrorBox) {
      elements.authErrorBox.style.display = 'flex';
      if (elements.authErrorMsg) elements.authErrorMsg.textContent = msg;
    }
    try {
      const card = document.querySelector('.auth-card');
      if (card) {
        card.classList.remove('shake-error');
        void card.offsetWidth;
        card.classList.add('shake-error');
        setTimeout(() => card.classList.remove('shake-error'), 600);
      }
    } catch (e) {}
  }

  function hideAuthError() {
    if (elements.authErrorBox) {
      elements.authErrorBox.style.display = 'none';
    }
  }

  function bindUserMgmtEvents() {
    // Mở modal quản lý quyền
    elements.btnOpenUserMgmt?.addEventListener('click', () => {
      renderUserMgmtTable();
      switchUserMgmtTab('list');
      if (elements.userMgmtModal) elements.userMgmtModal.classList.add('active');
    });

    elements.btnCloseUserMgmtModal?.addEventListener('click', () => {
      if (elements.userMgmtModal) elements.userMgmtModal.classList.remove('active');
    });

    elements.userMgmtModal?.addEventListener('click', (e) => {
      if (e.target === elements.userMgmtModal) {
        elements.userMgmtModal.classList.remove('active');
      }
    });

    // Chuyển tab trong modal
    elements.tabBtnUserList?.addEventListener('click', () => switchUserMgmtTab('list'));
    elements.tabBtnAddUser?.addEventListener('click', () => switchUserMgmtTab('add'));
    elements.tabBtnChangePwd?.addEventListener('click', () => switchUserMgmtTab('pwd'));

    // Form thêm cán bộ mới
    elements.formAddAdminUser?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fullName = document.getElementById('add-user-fullname')?.value.trim();
      const username = document.getElementById('add-user-username')?.value.trim().toLowerCase();
      const role = document.getElementById('add-user-role')?.value;
      const password = document.getElementById('add-user-pwd')?.value;
      const pin = document.getElementById('add-user-pin')?.value.trim();

      if (!fullName || !username || !password) {
        showToast('Vui lòng điền đủ họ tên, username và mật khẩu!', 'error');
        return;
      }

      if (state.adminUsers.some(u => u.username.toLowerCase() === username)) {
        showToast(`Tên đăng nhập "${username}" đã tồn tại! Vui lòng chọn tên khác.`, 'error');
        return;
      }

      const newUser = {
        id: 'usr_' + Date.now(),
        username,
        fullName,
        role: role || 'Điều phối viên tuyển sinh',
        createdAt: Date.now()
      };
      // Chỉ lưu hash có muối — không bao giờ lưu mật khẩu/PIN đọc được,
      // kể cả trên máy này. Nhờ vậy payload đẩy lên Cloud cũng chỉ có hash.
      setUserSecret(newUser, 'password', password);
      if (pin) setUserSecret(newUser, 'pin', pin);

      state.adminUsers.push(newUser);
      saveAdminUsers();
      elements.formAddAdminUser.reset();
      renderAuthMode();
      showToast(`Đã cấp quyền truy cập thành công cho cán bộ ${fullName}!`, 'success');
      switchUserMgmtTab('list');
    });

    // Form đổi mật khẩu cho tài khoản hiện tại
    elements.formChangeCurrentPwd?.addEventListener('submit', (e) => {
      e.preventDefault();
      const currentPwd = document.getElementById('pwd-current')?.value;
      const newPwd = document.getElementById('pwd-new')?.value;
      const confirmPwd = document.getElementById('pwd-confirm')?.value;
      const newPin = document.getElementById('pin-new')?.value.trim();

      const user = state.currentUser;
      if (!user) return;

      // state.currentUser được khôi phục từ sessionStorage nên KHÔNG còn chứa
      // mật khẩu (xem publicUserFields). Luôn đối chiếu với bản ghi thật trong
      // danh sách cán bộ, nếu không thì sau khi F5 form đổi mật khẩu sẽ luôn
      // báo "mật khẩu hiện tại không đúng".
      const liveUser = state.adminUsers.find(
        u => (user.id && u.id === user.id) || (user.username && u.username === user.username)
      );
      if (!liveUser) {
        showToast('Không tìm thấy tài khoản cán bộ tương ứng. Vui lòng đăng nhập lại!', 'error');
        return;
      }

      if (!verifyUserSecret(liveUser, 'password', currentPwd)) {
        showToast('Mật khẩu hiện tại không đúng!', 'error');
        return;
      }

      if (!newPwd || newPwd.length < 3) {
        showToast('Mật khẩu mới phải có ít nhất 3 ký tự!', 'error');
        return;
      }

      if (newPwd !== confirmPwd) {
        showToast('Mật khẩu xác nhận không khớp!', 'error');
        return;
      }

      // Cập nhật trong danh sách cán bộ
      const idx = state.adminUsers.findIndex(u => u.id === liveUser.id);
      if (idx !== -1) {
        setUserSecret(state.adminUsers[idx], 'password', newPwd);
        if (newPin) setUserSecret(state.adminUsers[idx], 'pin', newPin);
        saveAdminUsers();

        // Giữ state.currentUser đồng bộ nhưng KHÔNG chứa bí mật.
        state.currentUser = publicUserFields(state.adminUsers[idx]);
        persistCurrentUser(state.currentUser);
      }

      elements.formChangeCurrentPwd.reset();
      showToast('Đã đổi mật khẩu thành công!', 'success');
      // Không ghi mật khẩu/PIN vào nhật ký — chỉ ghi sự kiện.
      auditLog('PASSWORD_CHANGE',
        `Đổi mật khẩu đăng nhập${newPin ? ' và mã PIN' : ''} của tài khoản "${liveUser.username}"`);
      switchUserMgmtTab('list');
    });
  }

  function switchUserMgmtTab(tab) {
    elements.tabBtnUserList?.classList.toggle('active', tab === 'list');
    elements.tabBtnAddUser?.classList.toggle('active', tab === 'add');
    elements.tabBtnChangePwd?.classList.toggle('active', tab === 'pwd');

    if (elements.panelUserList) elements.panelUserList.style.display = tab === 'list' ? 'block' : 'none';
    if (elements.formAddAdminUser) elements.formAddAdminUser.style.display = tab === 'add' ? 'block' : 'none';
    if (elements.formChangeCurrentPwd) elements.formChangeCurrentPwd.style.display = tab === 'pwd' ? 'block' : 'none';

    if (tab === 'list') renderUserMgmtTable();
  }

  function renderUserMgmtTable() {
    if (!elements.userMgmtTableBody) return;
    elements.userMgmtTableBody.innerHTML = '';

    state.adminUsers.forEach((user, index) => {
      const tr = document.createElement('tr');
      const isCurrent = state.currentUser && state.currentUser.username === user.username;

      // `data-label`: bảng này thành thẻ ở ≤767,98px (`.table-as-cards`).
      // `aria-pressed` trên nút mắt: trình đọc màn hình phải biết PIN đang
      // hiện hay đang che, emoji 👁️/🙈 không nói được điều đó.
      tr.innerHTML = `
        <td class="user-cell-num" data-label="STT">${index + 1}</td>
        <td data-label="Tài khoản"><code>${escapeHtml(user.username)}</code> ${isCurrent ? '<span class="badge user-badge-self">Bạn</span>' : ''}</td>
        <td data-label="Họ &amp; tên"><strong>${escapeHtml(user.fullName)}</strong></td>
        <td data-label="Vai trò"><span class="user-cell-role">${escapeHtml(user.role)}</span></td>
        <td data-label="Mã PIN">
          <code class="pin-cell" data-pin="${escapeHtml(user.pin || '')}" data-hidden="1">${user.pin ? '••••' : '—'}</code>
          ${user.pin ? `<button type="button" class="btn-action btn-reveal-pin" data-uid="${escapeHtml(user.id)}" aria-pressed="false" title="Hiện/ẩn mã PIN" aria-label="Hiện hoặc ẩn mã PIN của ${escapeHtml(user.fullName)}">👁️</button>` : ''}
        </td>
        <td data-label="Thao tác">
          ${isCurrent ? '<span class="user-cell-role">Đang dùng</span>' : `
            <button type="button" class="btn-action delete btn-delete-user" data-uid="${escapeHtml(user.id)}" title="Thu hồi quyền truy cập">🗑️</button>
          `}
        </td>
      `;

      elements.userMgmtTableBody.appendChild(tr);
    });

    elements.userMgmtTableBody.querySelectorAll('.btn-delete-user').forEach(btn => {
      btn.addEventListener('click', () => {
        const uid = btn.getAttribute('data-uid');
        const target = state.adminUsers.find(u => u.id === uid);
        if (!target) return;
        if (confirm(`Bạn có chắc muốn thu hồi quyền truy cập của cán bộ "${target.fullName}" (${target.username}) không?`)) {
          state.adminUsers = state.adminUsers.filter(u => u.id !== uid);
          saveAdminUsers();
          renderAuthMode();
          renderUserMgmtTable();
          showToast(`Đã thu hồi quyền của cán bộ ${target.fullName}!`, 'info');
        }
      });
    });

    // Hiện/ẩn mã PIN: mặc định CHE. Bảng này hay được mở ngay tại quầy tư vấn
    // (có sinh viên đứng trước), nên PIN không được hiện sẵn cho người lạ đọc.
    elements.userMgmtTableBody.querySelectorAll('.btn-reveal-pin').forEach(btn => {
      btn.addEventListener('click', () => {
        const row = btn.closest ? btn.closest('tr') : null;
        const cell = row ? row.querySelector('.pin-cell') : null;
        if (!cell) return;
        const isHidden = cell.getAttribute('data-hidden') === '1';
        cell.textContent = isHidden ? (cell.getAttribute('data-pin') || '—') : '••••';
        cell.setAttribute('data-hidden', isHidden ? '0' : '1');
        btn.textContent = isHidden ? '🙈' : '👁️';
        btn.setAttribute('aria-pressed', isHidden ? 'true' : 'false');
      });
    });
  }

  /**
   * Bổ sung `id` còn thiếu hoặc bị trùng cho danh sách CTV.
   * Nguồn dữ liệu Cloud/CSV cũ có bản ghi chỉ có studentId + fullName.
   *
   * @returns {boolean} true nếu có thay đổi (cần ghi lại xuống localStorage)
   */
  function normalizeStudentIds() {
    if (!Array.isArray(state.students)) return false;
    let changed = false;
    const used = new Set();
    state.students.forEach((s, i) => {
      if (!s || typeof s !== 'object') return;
      const before = s.id ? String(s.id).trim() : '';
      let id = before;
      if (!id || used.has(id)) {
        const base = s.studentId ? String(s.studentId).trim() : ('idx' + i);
        id = 's_' + base;
        let n = 1;
        while (used.has(id)) { id = 's_' + base + '_' + (n++); }
        changed = true;
      }
      s.id = id;
      used.add(id);
    });
    return changed;
  }

  function loadData() {
    try {
      const rawStudents = localStorage.getItem(STORAGE_KEYS.STUDENTS);
      let parsedStudents = [];
      try {
        if (rawStudents) parsedStudents = JSON.parse(rawStudents) || [];
      } catch (e) {
        parsedStudents = [];
      }

      if (Array.isArray(parsedStudents) && parsedStudents.length > 0) {
        // Đã có dữ liệu trong LocalStorage/Cloud -> GIỮ NGUYÊN 100%, TUYỆT ĐỐI KHÔNG GHI ĐÈ!
        state.students = parsedStudents;
      } else {
        // Chỉ khi máy hoàn toàn trống chưa có dữ liệu nào (lần đầu tiên mở web) mới nạp mẫu ban đầu
        if (window.SAMPLE_HCM_UTE_STUDENTS && window.SAMPLE_HCM_UTE_STUDENTS.length > 0) {
          state.students = JSON.parse(JSON.stringify(window.SAMPLE_HCM_UTE_STUDENTS));
          saveStudents(true);
        } else {
          state.students = [];
        }
      }

      // Bảo đảm mọi CTV có `id` ổn định và duy nhất. Dữ liệu Cloud cũ có thể
      // thiếu `id`; khi đó mọi option trong hộp thoại gán ca từng có cùng
      // value "undefined" nên chọn ai cũng bị hiểu là "để trống".
      if (normalizeStudentIds()) {
        // Ghi lại ngay để Cloud push / cổng sinh viên cũng thấy id ổn định.
        // KHÔNG dùng saveStudents(): chỉ mở trang không được tự đẩy dữ liệu lên Cloud.
        try {
          localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(state.students));
        } catch (e) { /* hết dung lượng: id vẫn được giữ trong RAM */ }
      }

      const rawMonth = localStorage.getItem(STORAGE_KEYS.MONTH_SCHEDULE) || localStorage.getItem(STORAGE_KEYS.TWO_WEEK_SCHEDULE);
      const rawSchedule = localStorage.getItem(STORAGE_KEYS.SCHEDULE);

      if (rawMonth) {
        state.monthSchedule = JSON.parse(rawMonth);
        state.twoWeekSchedule = state.monthSchedule;
        // Kẹp theo weeks.length THẬT của lịch đã lưu: tháng 5 tuần không được
        // bật về tuần 4 sau mỗi lần tải lại trang.
        const weekIdx = clampWeekNumber(state.viewWeek, (state.monthSchedule.weeks || []).length) - 1;
        state.currentSchedule = state.monthSchedule.weeks?.[weekIdx] || state.monthSchedule.week1 || state.monthSchedule;
      } else if (rawSchedule) {
        state.monthSchedule = null;
        state.twoWeekSchedule = null;
        state.currentSchedule = JSON.parse(rawSchedule);
      } else {
        state.monthSchedule = null;
        state.twoWeekSchedule = null;
        state.currentSchedule = null;
      }

      try {
        const rawActiveMonth = localStorage.getItem(STORAGE_KEYS.ACTIVE_MONTH);
        if (rawActiveMonth) {
          const parsed = JSON.parse(rawActiveMonth);
          if (parsed && parsed.month) state.currentMonth = parseInt(parsed.month, 10);
          if (parsed && parsed.year) state.currentYear = parseInt(parsed.year, 10);
        } else {
          // Dự phòng cho dữ liệu cũ đã lưu dạng chuỗi thay vì JSON.
          // CHỈ ĐỌC, không còn ghi key này nữa.
          const legacy = localStorage.getItem('ts_scheduler_active_month');
          if (legacy) state.currentMonth = parseInt(legacy, 10);
        }
      } catch (e) {}

      if (state.monthSchedule && state.monthSchedule.month) {
        state.currentMonth = state.monthSchedule.month;
        if (state.monthSchedule.year) state.currentYear = state.monthSchedule.year;
      }

      try {
        state.events = EventManager.getEvents();
      } catch (e) {
        state.events = [];
      }

      // Ca rảnh phải thuộc đúng tháng đang mở. Nếu khoá tháng lưu khác tháng
      // này (máy mới mở lại, tháng vừa được đổi từ máy khác), ca rảnh cũ
      // không còn ý nghĩa → xoá để mọi CTV đăng ký lại từ đầu.
      try {
        resetAvailabilityIfNewMonth(state.currentMonth, state.currentYear);
      } catch (e) {
        console.warn('[Admin] Không kiểm tra được tháng của ca rảnh:', e);
      }

      // CHUYỂN KỲ 4 -> 5 TUẦN (D4). Phải chạy TRƯỚC khi áp lại sổ tay gán ca:
      // helper dời các ca gán tay sang tuần mới theo ngày thật, nên sổ tay phải
      // ở dạng mới rồi mới áp vào khung tuần mới.
      let calendarMigrated = false;
      try {
        const migrated = migrateStoredMonthsToCurrentCalendar();
        calendarMigrated = Boolean(migrated && migrated.changed);
        // Khung chuyển kỳ chỉ có weeks rỗng -> bù đủ 10 ô trống mỗi tuần để cán
        // bộ gán tay được ngay. Xét theo TRẠNG THÁI lịch chứ không theo "vừa
        // chuyển kỳ trong lần gọi này": tháng được chuyển kỳ lúc CHƯA mở (đang
        // xem 11/2026) cũng phải đủ ô khi được mở về sau.
        if (migrationRebuiltMonth(migrated, state.currentMonth, state.currentYear)
          || monthScheduleNeedsBlankSlots(state.monthSchedule)) {
          ensureBlankMonthSchedule();
        }
      } catch (e) {
        console.warn('[Admin] Không chuyển được lịch tháng sang quy tắc 5 tuần:', e);
      }

      // Áp lại sổ tay gán ca (kể cả ô đã xoá = tombstone) sau khi nạp/kéo
      // lịch, để ca vừa xoá không bị bản Cloud cũ làm sống lại sau F5.
      if (state.monthSchedule && Array.isArray(state.monthSchedule.weeks)) {
        try { reapplyManualSlots(state.monthSchedule); } catch (e) {
          console.warn('[Admin] Không áp lại được sổ tay gán ca khi nạp dữ liệu:', e);
        }

        // Nếu tháng đã có cấu hình 1/2 người/ca, chuẩn hoá lịch theo cấu hình
        // ngay khi nạp để lưới/KPI/cổng sinh viên không lệch nhau.
        const key = `${state.currentYear}-${String(state.currentMonth).padStart(2, '0')}`;
        if (readShiftCapacityMap()[key]) {
          normalizeConfiguredMonthCapacity(state.monthSchedule);
        }
        state.monthSchedule.weeks.forEach(week => {
          try { recomputeWeekStats(week, state.monthSchedule); } catch (e) {}
        });
        saveSchedule(false, { skipPush: true });
      }
      // Ca rảnh gửi theo biểu mẫu 4 tuần cũ vào tháng đăng ký đã 5 tuần (gộp
      // sau chuyển kỳ, kéo Cloud đã 5 tuần, khôi phục sao lưu): dời theo ngày.
      try { rekeyLegacyFormAvailability(); } catch (e) {
        console.warn('[Admin] Không dời được ca rảnh theo biểu mẫu cũ:', e);
      }
      // Kết quả chuyển kỳ phải lên Cloud — nhưng CHỈ khi bản trên máy đúng là
      // bản Cloud vừa kéo về (xem publishCalendarMigration). KHÔNG đánh dấu
      // dirty lúc nạp trang: làm vậy chặn lượt kéo tự động ngay sau đó.
      if (calendarMigrated) scheduleCalendarMigrationPublish();

      // Nhãn nút phải khớp cấu hình của tháng ngay khi dữ liệu được nạp/kéo về.
      updateShiftCapacityButtonLabel();
    } catch (err) {
      console.error(err);
      state.students = [];
      state.monthSchedule = null;
      state.twoWeekSchedule = null;
      state.currentSchedule = null;
    }
  }

  /**
   * Chỉ tự động đẩy khi Cloud đang bật và có URL.
   * Người dùng có thể tắt Cloud trong Cài đặt (enabled: false); khi đó mọi
   * thao tác lưu cục bộ tuyệt đối không được gọi Firebase, tránh ghi nhầm
   * vào database thật.
   */
  function canAutoPushToCloud() {
    // Phiên mở bằng mã khôi phục: KHÔNG có phiên Google để xác thực nên
    // tuyệt đối không đẩy dữ liệu lên Cloud (tránh ghi đè bằng dữ liệu cũ).
    if (state.localOnlySession) return false;
    if (!window.CloudSyncManager
      || typeof window.CloudSyncManager.getConfig !== 'function'
      || typeof window.CloudSyncManager.pushToCloud !== 'function') {
      return false;
    }
    try {
      const cfg = window.CloudSyncManager.getConfig() || {};
      return Boolean(cfg.enabled && cfg.databaseUrl);
    } catch (e) {
      return false;
    }
  }

  let lastCloudPushWarningAt = 0;
  /**
   * Push nền nhưng KHÔNG im lặng nuốt lỗi: cảnh báo người dùng nếu chưa lên Cloud.
   * Kể cả khi dữ liệu riêng tư đã lên mà PATCH nhánh công khai lỗi — khi đó
   * trang sinh viên vẫn hiện bản cũ (ví dụ sự kiện vừa xoá vẫn còn nút "Đăng
   * ký"). cloud_sync giữ dấu `publicPendingAt` để lần đẩy / lần mở trang sau
   * thử lại.
   * @param {{successMessage?: string}} [options]
   */
  function pushCloudWithWarning(options) {
    if (!window.CloudSyncManager || typeof window.CloudSyncManager.pushToCloud !== 'function') return;
    window.CloudSyncManager.pushToCloud().then((res) => {
      const now = Date.now();
      if (res && !res.success && res.error) {
        if (now - lastCloudPushWarningAt > 5000) {
          lastCloudPushWarningAt = now;
          showToast(
            'Đã lưu trên máy nhưng CHƯA đẩy được lên Cloud: ' + res.error,
            'warning',
            8000
          );
        }
      } else if (res && res.success && res.publicResult && res.publicResult.success === false) {
        if (now - lastCloudPushWarningAt > 5000) {
          lastCloudPushWarningAt = now;
          showToast(
            'Đã lưu lên Cloud riêng tư nhưng CHƯA cập nhật được trang sinh viên: '
              + (res.publicResult.error || 'lỗi không rõ')
              + '. Máy sẽ thử lại ở lần đẩy sau hoặc lần mở trang sau.',
            'warning',
            9000
          );
        }
      } else if (res && res.success && options && options.successMessage) {
        showToast(options.successMessage, 'success', 6000);
      }
    }).catch((err) => {
      console.warn('[CloudSync] Push error:', err && err.message);
    });
  }

  function saveStudents(syncImmediate = true, options) {
    localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(state.students));
    if (options && options.skipPush === true) return;
    if (window.CloudSyncManager) {
      if (syncImmediate && canAutoPushToCloud()) {
        pushCloudWithWarning();
      } else if (typeof window.CloudSyncManager.triggerAutoPush === 'function') {
        window.CloudSyncManager.triggerAutoPush();
      }
    }
  }

  function buildMonthSnapshot(month, year) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    return JSON.parse(JSON.stringify({
      version: 1, capturedAt: Date.now(), month, year,
      students: state.students || [],
      regConfig: state.regConfig,
      shiftCapacity: getMonthCapacity(month, year),
      events: EventManager.getEvents(key)
    }));
  }

  function captureMonthSnapshot(schedule) {
    if (!schedule) return;
    const month = schedule.month || state.currentMonth;
    const year = schedule.year || state.currentYear;
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const sourceKey = readAvailabilityMonthKey();
    if (sourceKey && sourceKey !== key) return; // Đang xem lại tháng cũ: giữ bản chốt.
    schedule.monthSnapshot = buildMonthSnapshot(month, year);
  }

  // Phải ghi thành công TRƯỚC khi xoá đăng ký để sang tháng mới, kể cả chưa xếp lịch.
  function archiveAvailabilityMonth(key) {
    const match = /^(\d{4})-(\d{2})$/.exec(key || '');
    if (!match) throw new Error('Không xác định được tháng của dữ liệu đăng ký');
    const year = Number(match[1]), month = Number(match[2]);
    const all = JSON.parse(localStorage.getItem(STORAGE_KEYS.ALL_MONTHS) || '{}');
    const current = state.monthSchedule;
    const schedule = current && current.month === month && current.year === year
      ? current : (all[key] || { month, year, weeks: [] });
    const archived = JSON.parse(JSON.stringify(schedule));
    archived.monthSnapshot = buildMonthSnapshot(month, year);
    all[key] = archived;
    localStorage.setItem(STORAGE_KEYS.ALL_MONTHS, JSON.stringify(all));
    mirrorToIndexedDb(STORAGE_KEYS.ALL_MONTHS);
    if (window.TvtsStore) window.TvtsStore.invalidateMonthArchive();
    if (current === schedule) current.monthSnapshot = archived.monthSnapshot;
  }

  function getMonthSnapshotReport(schedule = state.monthSchedule) {
    let snapshot = schedule && schedule.monthSnapshot;
    const month = (schedule && schedule.month) || state.currentMonth;
    const year = (schedule && schedule.year) || state.currentYear;
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const sourceKey = readAvailabilityMonthKey();
    if (!snapshot && (sourceKey === key || (!sourceKey && month === state.currentMonth && year === state.currentYear))) {
      snapshot = buildMonthSnapshot(month, year);
    }
    if (!snapshot || !Array.isArray(snapshot.students)) return null;
    const counts = {};
    ((schedule && schedule.weeks) || []).forEach(week => {
      Object.values((week && week.scheduleTable) || {}).forEach(slot => {
        const ids = new Set([slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).map(s => s.id));
        ids.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
      });
    });
    const students = snapshot.students.map(s => ({
      ...s, registeredCount: getRegisteredShiftCount(s), assignedCount: counts[s.id] || 0
    }));
    const registeredCount = students.filter(s => s.registeredCount > 0).length;
    return { ...snapshot, students, registeredCount, unregisteredCount: students.length - registeredCount };
  }

  window.adminOpenMonthSnapshot = function() {
    const modal = document.getElementById('modal-month-snapshot');
    if (!modal) return;
    captureMonthSnapshot(state.monthSchedule);
    const report = getMonthSnapshotReport();
    document.getElementById('month-snapshot-title').textContent = `Hồ sơ tháng ${String(state.currentMonth).padStart(2, '0')}/${state.currentYear}`;
    const content = document.getElementById('month-snapshot-content');
    content.innerHTML = report ? `
      <p>Tổng: <strong>${report.students.length} CTV</strong> · Đã đăng ký ca: <strong>${report.registeredCount}</strong> · Chưa đăng ký ca: <strong>${report.unregisteredCount}</strong></p>
      <p class="modal-lead">Thông tin riêng của tháng này. Số ca trực gồm các ca đã xếp và gán tay.</p>
      <div class="data-table-container"><table class="data-table table-as-cards"><thead><tr><th>Họ và tên</th><th>MSSV</th><th>Ca rảnh đăng ký</th><th>Số ca trực</th><th>Đăng ký ca</th></tr></thead><tbody>
      ${report.students.map(s => `<tr data-student-id="${escapeHtml(s.id)}"><td data-label="Họ và tên">${escapeHtml(s.fullName)}</td><td data-label="MSSV">${escapeHtml(s.studentId)}</td><td data-label="Ca rảnh đăng ký">${s.registeredCount}</td><td data-label="Số ca trực" data-assigned-count>${s.assignedCount}</td><td data-label="Đăng ký ca">${s.registeredCount > 0 ? 'Đã đăng ký' : 'Chưa đăng ký'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p>Tháng này chưa có hồ sơ danh sách đăng ký được lưu. Không thể xác định ai chưa đăng ký từ bảng phân công cũ.</p>';
    modal.style.display = 'flex';
    modal.classList.add('active');
  };

  window.adminCloseMonthSnapshot = function() {
    const modal = document.getElementById('modal-month-snapshot');
    if (modal) { modal.style.display = 'none'; modal.classList.remove('active'); }
  };

  function saveSchedule(syncImmediate = true, options) {
    const coverage = getMonthCoverage(state.monthSchedule);
    if (coverage) {
      state.monthSchedule.combinedStats = coverage.combinedStats;
      state.monthSchedule.uniqueAssignedCount = coverage.uniqueAssignedCount;
      state.monthSchedule.totalStudents = coverage.totalStudents;
      state.monthSchedule.unassignedMonthMembers = coverage.unassignedMembers;
    }
    captureMonthSnapshot(state.monthSchedule);
    if (state.currentSchedule) {
      localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(state.currentSchedule));
    } else {
      localStorage.removeItem(STORAGE_KEYS.SCHEDULE);
    }
    if (state.monthSchedule) {
      localStorage.setItem(STORAGE_KEYS.MONTH_SCHEDULE, JSON.stringify(state.monthSchedule));
      localStorage.setItem(STORAGE_KEYS.TWO_WEEK_SCHEDULE, JSON.stringify(state.monthSchedule));

      const curY = state.currentYear || 2026;
      const curM = state.currentMonth || 10;
      let allMonths = {};
      try {
        const rawAll = localStorage.getItem(STORAGE_KEYS.ALL_MONTHS);
        if (rawAll) allMonths = JSON.parse(rawAll) || {};
      } catch (e) {
        allMonths = {};
      }
      allMonths[`${curY}-${String(curM).padStart(2, '0')}`] = state.monthSchedule;
      try {
        localStorage.setItem(STORAGE_KEYS.ALL_MONTHS, JSON.stringify(allMonths));
        localStorage.setItem(STORAGE_KEYS.ACTIVE_MONTH, JSON.stringify({ month: curM, year: curY }));
        mirrorToIndexedDb(STORAGE_KEYS.ALL_MONTHS);
        // Kho lịch vừa đổi -> bỏ cache RAM của lớp IndexedDB để lần đọc sau
        // (switchAdminMonth) thấy dữ liệu mới nhất.
        if (window.TvtsStore && typeof window.TvtsStore.invalidateMonthArchive === 'function') {
          window.TvtsStore.invalidateMonthArchive();
        }
      } catch (e) {
        // Ghi log thay vì nuốt im lặng: hết dung lượng ở đây từng làm mất lịch tháng.
        console.warn('[Admin] Không ghi được kho lịch tháng:', e && e.message);
      }
    } else {
      localStorage.removeItem(STORAGE_KEYS.MONTH_SCHEDULE);
      localStorage.removeItem(STORAGE_KEYS.TWO_WEEK_SCHEDULE);
    }
    if (window.CloudSyncManager && !(options && options.skipPush === true)) {
      if (syncImmediate && canAutoPushToCloud()) {
        pushCloudWithWarning();
      } else if (typeof window.CloudSyncManager.triggerAutoPush === 'function') {
        window.CloudSyncManager.triggerAutoPush();
      }
    }
  }

  /** Khoá tháng cho sổ tay gán ca, ví dụ '2026-10'. */
  function manualSlotMonthKey(month, year) {
    const m = parseInt(month, 10) || state.currentMonth || 10;
    const y = parseInt(year, 10) || state.currentYear || 2026;
    return `${y}-${String(m).padStart(2, '0')}`;
  }

  /** Đọc cấu hình số người/ca của tất cả các tháng. */
  function readShiftCapacityMap() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.SHIFT_CAPACITY) || '{}') || {};
      return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    } catch (e) {
      return {};
    }
  }

  /**
   * Cấu hình số người CƠ BẢN mỗi ca của một tháng: 1 hoặc 2 (mặc định 2).
   * Người thêm (thứ 2/thứ 3) do admin gán tay trên từng ca; auto không điền.
   * Nếu chưa có cấu hình nhưng lịch đã có slot.capacity thì suy ra từ lịch
   * (máy khác vừa kéo về) để không tự hạ/vượt cấu hình.
   */
  function normalizeSchedulingMode(mode, peoplePerShift) {
    if (mode === 'random' || mode === 'any-role') return mode;
    if (peoplePerShift === 1) return mode === 'new-first' ? 'new-first' : 'any-role';
    return 'balanced';
  }

  /**
   * ƯU TIÊN NHÓM của tháng — trục cấu hình ĐỘC LẬP với chế độ xếp lịch.
   *   'balance' (mặc định) — Cân bằng: chia đều số ca cho mọi người, tỉ lệ
   *                          Cũ/Mới tự tỉ lệ theo quy mô mỗi nhóm.
   *   'new'               — Ưu tiên người Mới.
   *   'old'               — Ưu tiên người Cũ.
   * Ngữ nghĩa đầy đủ (chống đói ca là luật cao nhất, trần "suất công bằng + 1")
   * nằm ở js/scheduler.js — makeFairnessScorer.
   *
   * DI TRÚ DỮ LIỆU CŨ: bản ghi tháng cũ chỉ có `schedulingMode`. Tháng từng
   * chọn 'new-first' được hiểu là đang ưu tiên người Mới; 'any-role',
   * 'balanced', 'random' và bản ghi thiếu trường đều về 'balance'. Nhờ vậy ô
   * chọn mới hiện đúng ý định cũ mà không đổi lịch đã xếp.
   */
  function normalizeGroupPriority(value, schedulingMode) {
    if (value === 'new' || value === 'old' || value === 'balance') return value;
    return schedulingMode === 'new-first' ? 'new' : 'balance';
  }

  /**
   * Ưu tiên nhóm chỉ có tác dụng ở chế độ "Không phân biệt Cũ/Mới" (cả 1 và 2
   * người/ca). Ba chế độ còn lại tự quyết định tỉ lệ Cũ/Mới nên ô chọn bị ẩn:
   *   - 'balanced' (2 người/ca = 1 Mới + 1 Cũ): mỗi ca đã cố định đúng 1 người
   *     mỗi nhóm -> tỉ lệ luôn 50/50, ưu tiên nhóm không đổi được gì.
   *   - 'new-first': bản thân nó ĐÃ là một luật ưu tiên (dành mỗi người Mới
   *     đúng 1 ca/tháng rồi nhường phần còn lại cho người Cũ).
   *   - 'random': phải thật sự ngẫu nhiên.
   */
  function groupPriorityApplies(config) {
    return !!config && config.schedulingMode === 'any-role';
  }

  function getMonthCapacity(month, year, schedule) {
    const m = parseInt(month, 10) || state.currentMonth || 10;
    const y = parseInt(year, 10) || state.currentYear || 2026;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const map = readShiftCapacityMap();
    const stored = map[key];
    if (stored && typeof stored === 'object') {
      const schedulingMode = normalizeSchedulingMode(stored.schedulingMode, stored.peoplePerShift);
      return {
        peoplePerShift: stored.peoplePerShift === 1 ? 1 : 2,
        schedulingMode,
        groupPriority: normalizeGroupPriority(stored.groupPriority, stored.schedulingMode),
        // Mặc định BẬT, kể cả với bản ghi tháng cũ chưa có trường này.
        historyFairness: stored.historyFairness !== false
      };
    }

    // Chỉ suy ra mức nền từ lịch CỦA ĐÚNG THÁNG NÀY. Trước đây lịch tháng cũ
    // vẫn được truyền vào khi chuyển tháng, khiến tháng mới (chưa cấu hình)
    // bị kế thừa nhầm mức 1 người/ca của tháng trước.
    let sched = schedule
      || (state.monthSchedule
        && (!state.monthSchedule.month || state.monthSchedule.month === m)
        ? state.monthSchedule
        : null);
    if (sched) {
      const schedMonth = parseInt(sched.month, 10);
      const schedYear = parseInt(sched.year, 10);
      if ((schedMonth && schedMonth !== m) || (schedYear && schedYear !== y)) {
        sched = null;
      }
    }
    if (sched && Array.isArray(sched.weeks)) {
      const slots = sched.weeks.flatMap(w => Object.values((w && w.scheduleTable) || {}));
      if (slots.length > 0) {
        const hasSingle = slots.some(s => s && s.capacity === 1);
        return {
          peoplePerShift: hasSingle ? 1 : 2,
          schedulingMode: hasSingle ? 'any-role' : 'balanced',
          groupPriority: 'balance',
          historyFairness: true
        };
      }
    }
    return {
      peoplePerShift: 2,
      schedulingMode: 'balanced',
      groupPriority: 'balance',
      historyFairness: true
    };
  }

  /** Lưu cấu hình số người/ca của tháng và phát auto-push (nếu Cloud bật). */
  function saveMonthCapacity(month, year, config) {
    const m = parseInt(month, 10) || state.currentMonth || 10;
    const y = parseInt(year, 10) || state.currentYear || 2026;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const map = readShiftCapacityMap();
    const schedulingMode = (config && config.schedulingMode) || (map[key] && map[key].schedulingMode);
    const previous = (map[key] && typeof map[key] === 'object') ? map[key] : null;
    const rawPriority = (config && config.groupPriority) || (previous && previous.groupPriority);
    // Công bằng liên tháng: chỉ đổi khi lần gọi này nói rõ, nếu không thì giữ
    // giá trị cũ. Thiếu cả hai -> BẬT (mặc định của tính năng).
    const rawHistory = (config && Object.prototype.hasOwnProperty.call(config, 'historyFairness'))
      ? config.historyFairness
      : (previous ? previous.historyFairness : undefined);
    map[key] = {
      peoplePerShift: config && config.peoplePerShift === 1 ? 1 : 2,
      schedulingMode: normalizeSchedulingMode(schedulingMode, config && config.peoplePerShift),
      // Giữ nguyên ưu tiên nhóm khi chỉ đổi 1/2 người/ca; bản ghi cũ chưa có
      // trường này thì suy ra từ chế độ đang lưu (xem normalizeGroupPriority).
      groupPriority: normalizeGroupPriority(rawPriority, previous && previous.schedulingMode),
      historyFairness: rawHistory !== false
    };
    try {
      localStorage.setItem(STORAGE_KEYS.SHIFT_CAPACITY, JSON.stringify(map));
    } catch (e) {}
    // Áp ngay cấu hình vào lịch đang có để số liệu không lệch trước khi
    // người dùng bấm xếp lại tự động.
    if (state.monthSchedule
      && state.currentMonth === m && state.currentYear === y) {
      normalizeConfiguredMonthCapacity(state.monthSchedule);
      saveSchedule(false, { skipPush: true });
    }
    if (window.CloudSyncManager && typeof window.CloudSyncManager.triggerAutoPush === 'function') {
      window.CloudSyncManager.triggerAutoPush();
    }
  }

  /**
   * ==========================================================================
   * CÔNG BẰNG LIÊN THÁNG — CỬA SỔ 3 THÁNG CÓ GIẢM DẦN
   * ==========================================================================
   * Trọng số của tháng M-1 / M-2 / M-3 khi tính "số ca trung bình mỗi tháng"
   * của một CTV. Tháng càng gần càng nặng; quá 3 tháng thì bỏ hẳn (đội ngũ
   * thay đổi liên tục nên lịch sử xa không còn phản ánh công bằng hiện tại).
   */
  const HISTORY_FAIRNESS_WEIGHTS = [1, 0.5, 0.25];

  /** Số ca CHỐT của từng CTV trong MỘT lịch tháng (gồm cả ca gán tay). */
  function countAssignedShiftsByStudent(schedule) {
    const counts = {};
    ((schedule && schedule.weeks) || []).forEach(week => {
      Object.values((week && week.scheduleTable) || {}).forEach(slot => {
        if (!slot) return;
        // Một ô 3 người vẫn chỉ tính 1 ca cho MỖI người (Set chống đếm đôi khi
        // cùng một người nằm ở hai vai trò của cùng một ô).
        const ids = new Set(
          [slot.oldMember, slot.newMember, slot.thirdMember]
            .filter(Boolean)
            .map(member => member.id)
            .filter(Boolean)
        );
        ids.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
      });
    });
    return counts;
  }

  /**
   * Những CTV THỰC SỰ tham gia một tháng: có đăng ký ca rảnh trong hồ sơ tháng
   * đó, hoặc đã được xếp/gán tay ít nhất 1 ca.
   *
   * Đây là mấu chốt để lịch sử không thưởng/phạt oan: người vắng cả tháng
   * (0 đăng ký, 0 ca) KHÔNG được tính số 0 vào trung bình — nếu tính, tháng sau
   * họ sẽ bị dồn ca vì "trung bình thấp"; còn người có đăng ký mà không được ca
   * nào thì số 0 là thật và phải được tính.
   *
   * Tháng cũ chưa có `monthSnapshot` (dữ liệu trước khi có hồ sơ tháng) thì chỉ
   * còn bảng phân công để suy luận: lấy đúng những người có ≥ 1 ca.
   */
  function collectMonthParticipants(schedule, counts) {
    const ids = new Set();
    const snapshot = schedule && schedule.monthSnapshot;
    if (snapshot && Array.isArray(snapshot.students)) {
      snapshot.students.forEach(s => {
        if (s && s.id && getRegisteredShiftCount(s) > 0) ids.add(s.id);
      });
    }
    Object.keys(counts || {}).forEach(id => {
      if ((counts[id] || 0) > 0) ids.add(id);
    });
    return ids;
  }

  /**
   * Quy số ca của MỘT tháng về đơn vị "ca mỗi 4 tuần" trước khi đưa vào lịch sử
   * công bằng liên tháng.
   *
   * Vì sao cần: một tháng 5 tuần cho mọi người nhiều hơn ~25% số ca, nên nếu
   * đem số ca THÔ của nó đi so với các tháng 4 tuần thì cả nhóm tham gia tháng
   * đó bị trừ điểm oan ở tháng sau (xem js/scheduler.js:
   * normalizeMonthCountsPerFourWeeks + FAIRNESS_BASE_WEEKS).
   *
   * Không nạp được SchedulerEngine (sandbox test, trang rút gọn) thì trả về số
   * thô — y như hành vi trước đây, không làm hỏng luồng nào.
   */
  function normalizeMonthCountsForFairness(counts, weekCount, openShifts) {
    const engine = window.SchedulerEngine;
    if (engine && typeof engine.normalizeMonthCountsPerFourWeeks === 'function') {
      try {
        return engine.normalizeMonthCountsPerFourWeeks(counts, weekCount, openShifts) || {};
      } catch (e) { /* dùng số thô */ }
    }
    return counts || {};
  }

  /**
   * Dựng bản đồ "số ca TRUNG BÌNH MỖI THÁNG" của 3 tháng gần nhất để truyền cho
   * bộ xếp ca (`options.historicalCounts`, xem js/scheduler.js).
   *
   * Cách tính, tiền định hoàn toàn (không ngẫu nhiên, không phụ thuộc thời gian):
   *   1. Đọc lịch CHỐT của M-1, M-2, M-3 trong kho lịch ALL_MONTHS.
   *   2. Mỗi tháng có trọng số 1.0 / 0.5 / 0.25 (gần hơn thì nặng hơn).
   *   3. CHUẨN HOÁ VỀ "CA MỖI THÁNG": chia tổng có trọng số cho tổng trọng số
   *      của CHÍNH những tháng mà người đó có tham gia. Nhờ vậy người nghỉ một
   *      tháng không bị kéo trung bình xuống (bị dồn ca) cũng không được kéo lên.
   *   4. CTV MỚI (không có tháng nào trong cửa sổ) nhận TRUNG BÌNH CỦA NHÓM,
   *      không phải 0 — nếu nhận 0 họ sẽ bị dồn ca ngay tháng đầu tiên.
   *
   * @param {number} month Tháng đang xếp (1-12)
   * @param {number} year  Năm đang xếp
   * @param {Array} students Danh sách CTV của tháng đang xếp
   * @returns {{counts: Object, monthsUsed: string[], groupAverage: number}}
   */
  function buildHistoricalShiftCounts(month, year, students) {
    const result = { counts: {}, monthsUsed: [], groupAverage: 0 };
    const roster = Array.isArray(students) ? students.filter(s => s && s.id) : [];
    if (roster.length === 0) return result;

    let archive = {};
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.ALL_MONTHS) || '{}') || {};
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) archive = raw;
    } catch (e) {
      archive = {};
    }

    const pad2 = (n) => String(n).padStart(2, '0');
    const m = parseInt(month, 10) || state.currentMonth || 10;
    const y = parseInt(year, 10) || state.currentYear || 2026;

    const weightedSum = {};  // id -> Σ (trọng số × số ca)
    const weightTotal = {};  // id -> Σ trọng số của các tháng người đó tham gia
    HISTORY_FAIRNESS_WEIGHTS.forEach((weight, idx) => {
      // Date tự lùi năm khi tháng âm (tháng 1 lùi 3 -> tháng 10 năm trước).
      const cursor = new Date(y, m - 1 - (idx + 1), 1);
      const key = `${cursor.getFullYear()}-${pad2(cursor.getMonth() + 1)}`;
      const schedule = archive[key];
      if (!schedule || !Array.isArray(schedule.weeks) || schedule.weeks.length === 0) return;
      const rawCounts = countAssignedShiftsByStudent(schedule);
      // Ai THAM GIA tháng đó vẫn xét trên số thô (chỉ cần > 0), còn số đem đi
      // CÂN ĐO thì quy về 4 tuần theo số tuần thật của chính tháng đó.
      const participants = collectMonthParticipants(schedule, rawCounts);
      if (participants.size === 0) return;
      // Mẫu số phải là số CHỖ CA MỞ THẬT của tháng đó, không phải số tuần:
      // 12/2026 có 5 tuần nhưng chỉ 48 ca mở (01/01 đóng 2 ca), nên quy theo
      // tuần sẽ hạ ~4% số ca của cả nhóm đã trực tháng đó — một lợi thế không
      // có thật ở tháng sau. Tháng 4 tuần không có ngày lễ giữ nguyên hệ số 1.
      const counts = normalizeMonthCountsForFairness(
        rawCounts, schedule.weeks.length, countOpenShiftsOfSchedule(schedule)
      );
      result.monthsUsed.push(key);
      participants.forEach(id => {
        weightedSum[id] = (weightedSum[id] || 0) + weight * (counts[id] || 0);
        weightTotal[id] = (weightTotal[id] || 0) + weight;
      });
    });
    if (result.monthsUsed.length === 0) return result;

    const round3 = (n) => Math.round(n * 1000) / 1000;
    const averages = {};
    let sum = 0;
    let people = 0;
    roster.forEach(s => {
      if (!weightTotal[s.id]) return;
      const avg = round3(weightedSum[s.id] / weightTotal[s.id]);
      averages[s.id] = avg;
      sum += avg;
      people += 1;
    });
    // Không ai trong danh sách hiện tại có lịch sử -> không có gì để so sánh,
    // trả về bản đồ rỗng để bộ xếp ca chạy y như khi tắt tính năng.
    if (people === 0) return { counts: {}, monthsUsed: result.monthsUsed, groupAverage: 0 };

    const groupAverage = round3(sum / people);
    roster.forEach(s => {
      result.counts[s.id] = Object.prototype.hasOwnProperty.call(averages, s.id)
        ? averages[s.id]
        : groupAverage;
    });
    result.groupAverage = groupAverage;
    return result;
  }

  /** Đọc thô sổ tay gán ca: { 'YYYY-MM': { '1': { T2_S: {...} } } }. */
  function readManualSlotMap() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.MANUAL_SLOTS) || '{}') || {};
      return (raw && typeof raw === 'object') ? raw : {};
    } catch (e) {
      return {};
    }
  }

  /**
   * Lấy phần ghi tay của MỘT tháng.
   * Dữ liệu cũ (chưa có khoá tháng, chỉ có { '1': {...} }) được coi là của
   * tháng đang xét — nhờ vậy bản đang chạy không mất các ca đã gán trước đó.
   */
  function getManualSlotBucket(map, month, year) {
    const key = manualSlotMonthKey(month, year);
    if (map[key] && typeof map[key] === 'object') return map[key];
    // Khoá dấu lịch (MANUAL_STAMP_KEY) KHÔNG phải một tuần và cũng không làm
    // mất tư cách "dạng phẳng" của sổ tay cũ.
    const stampKey = manualStampKey();
    const keys = Object.keys(map).filter(k => k !== stampKey);
    const isLegacyFlat = keys.length > 0 && keys.every(k => /^[0-9]+$/.test(k));
    return isLegacyFlat ? map : {};
  }

  /** Tên khoá mang dấu lịch trong sổ tay gán tay của một tháng. */
  function manualStampKey() {
    const helper = getCalendarHelper();
    return (helper && helper.MANUAL_STAMP_KEY) || '__cal';
  }

  /**
   * Ngày thật 'YYYY-MM-DD' của (tuần, ca) theo lịch ĐANG DÙNG của tháng đó.
   * Dùng để đóng ngày vào từng bản ghi gán tay: một ô tự khai được ngày của nó
   * thì không bao giờ bị đọc sai khi số tuần của tháng đổi.
   */
  function manualSlotFullDate(weekNumber, shiftId, month, year) {
    const helper = getCalendarHelper();
    if (!helper || typeof helper.dateInWeekList !== 'function') return '';
    const m = parseInt(month, 10) || state.currentMonth || 10;
    const y = parseInt(year, 10) || state.currentYear || 2026;
    const live = state.monthSchedule;
    let weeks = [];
    if (live && parseInt(live.month, 10) === m && parseInt(live.year, 10) === y) {
      weeks = helper.getStoredWeeks(live);
    }
    if (!Array.isArray(weeks) || weeks.length === 0) {
      weeks = helper.getMonthWeeks(m, y);
    }
    try {
      return helper.dateInWeekList(weeks, weekNumber, shiftId) || '';
    } catch (e) {
      return '';
    }
  }

  /**
   * Dời sổ tay gán tay của tháng đang áp về đúng lịch của LỊCH THÁNG đó, rồi
   * ghi lại. Trả về phần sổ tay (bucket) đã khớp lịch.
   *
   * Vì sao không dựa vào chuyển kỳ D4: D4 chỉ chạy khi LỊCH ĐÃ LƯU lệch. Sổ
   * tay gán tay KHÔNG được đồng bộ lên Cloud, nên máy thứ hai kéo về đúng lịch
   * 5 tuần đã chuyển kỳ (không lệch -> không chuyển kỳ) rồi dán sổ tay 4 tuần
   * của chính nó lên đó: mọi ca gán tay lùi một tuần, im lặng. Việc dời phải
   * ĐỘC LẬP với việc lịch có lệch hay không, và phải nói cho cán bộ biết.
   */
  function alignManualSlotBookForMonth(rawMap, monthSchedule) {
    const helper = getCalendarHelper();
    const bucket = getManualSlotBucket(rawMap, monthSchedule.month, monthSchedule.year);
    if (!helper || typeof helper.alignManualSlots !== 'function') return bucket;
    if (!bucket || Object.keys(bucket).length === 0) return bucket;

    const month = parseInt(monthSchedule.month, 10) || state.currentMonth || 10;
    const year = parseInt(monthSchedule.year, 10) || state.currentYear || 2026;
    // Tháng TRƯỚC mốc chuyển kỳ giữ nguyên văn quy tắc cũ -> không bao giờ dời.
    if (typeof helper.isNewRuleMonth === 'function' && !helper.isNewRuleMonth(month, year)) {
      return bucket;
    }

    let align;
    try {
      align = helper.alignManualSlots(bucket, {
        month, year, weeks: helper.getStoredWeeks(monthSchedule)
      });
    } catch (e) {
      console.warn('[Admin] Không dời được sổ tay gán ca theo lịch của tháng:', e && e.message);
      return bucket;
    }
    if (!align) return bucket;
    if (!align.changed) return align.slots || bucket;

    const key = manualSlotMonthKey(month, year);
    const nextMap = Object.assign({}, rawMap);
    nextMap[key] = align.slots;
    // Sổ tay kiểu cũ (chỉ khoá tuần) vừa được quy về khoá tháng: gỡ khoá trần
    // để không còn hai nguồn cùng nói về một tháng.
    Object.keys(rawMap).forEach(k => {
      if (/^[0-9]+$/.test(k)) delete nextMap[k];
    });
    try {
      localStorage.setItem(STORAGE_KEYS.MANUAL_SLOTS, JSON.stringify(nextMap));
    } catch (e) {
      console.warn('[Admin] Không lưu được sổ tay gán ca sau khi dời theo lịch:', e && e.message);
    }

    const moved = (align.moved || []).length;
    const dropped = (align.dropped || []).length;
    if (moved > 0 || dropped > 0) {
      const text = `Sổ tay ca gán tay của tháng ${month}/${year} đang khoá theo một lịch khác: `
        + `${moved} ca đã được dời về đúng tuần theo NGÀY THẬT`
        + (dropped > 0 ? `, ${dropped} ca không còn ngày hợp lệ đã bị bỏ` : '')
        + '.';
      if (!pendingMigrationNotices.includes(text)) pendingMigrationNotices.push(text);
      try { auditLog('MANUAL_SLOT_REALIGN', text); } catch (e) {}
    }
    return align.slots;
  }

  /**
   * Số chỗ ca MỞ của một lịch đã lưu (số tuần × 10 ca, trừ ô đóng vì ngày lễ).
   * 0 nghĩa là "không đọc được lịch tuần" — người gọi tự lùi về số tuần.
   */
  function countOpenShiftsOfSchedule(schedule) {
    const helper = getCalendarHelper();
    if (!helper || typeof helper.countOpenShifts !== 'function') return 0;
    const weeks = helper.getStoredWeeks(schedule);
    if (!Array.isArray(weeks) || weeks.length === 0) return 0;
    const engine = window.SchedulerEngine;
    const perWeek = (engine && Array.isArray(engine.SHIFTS)) ? engine.SHIFTS.length : 0;
    try {
      return helper.countOpenShifts(weeks, perWeek);
    } catch (e) {
      return 0;
    }
  }

  /**
   * ==========================================================================
   * CHUYỂN KỲ MỘT LẦN: THÁNG 4 TUẦN ĐÃ LƯU -> LỊCH 5 TUẦN (D4)
   * ==========================================================================
   * Tháng 12/2026 (và nói chung mọi tháng từ mốc chuyển kỳ trở đi) đã được lưu
   * theo quy tắc cũ 4 tuần. Khi mở admin, phát hiện và dựng lại khung tuần theo
   * lịch mới, đồng thời DỜI theo NGÀY THẬT:
   *   - các ca "gán tay" (sổ tay của máy này + cờ manuallyEdited trong chính
   *     lịch đã lưu): (tuần cũ, ca) -> ngày thật theo lịch CŨ -> tuần mới;
   *   - ca rảnh theo tuần của CTV nếu tháng chuyển kỳ là tháng đang nhận đăng
   *     ký (xem rekeyAvailabilityAfterMigration).
   * Ca tự động bị bỏ (tháng phải xếp lại).
   *
   * Toàn bộ phép tính nằm ở MonthCalendarHelper (hàm thuần, có kiểm thử
   * riêng); ở đây chỉ đọc/ghi localStorage và hiện thông báo. Chạy hai lần
   * không đổi gì (idempotent): lần sau helper trả changed = false. Thông báo
   * của một tháng chỉ hiện MỘT lần trên máy này (calendarMigrationNoticeKey),
   * kể cả khi Cloud chưa kịp nhận bản đã chuyển và trả lại bản 4 tuần cũ.
   *
   * @param {object} [options]
   *   - allMonths: kho tháng của người gọi (KHÔNG bị sửa tại chỗ)
   *   - liveKey: tháng của lịch đang mở khi lịch đó không mang month/year
   *     (switchAdminMonth: tháng CŨ — state.currentMonth lúc đó đã là tháng đích)
   * @returns {{changed: boolean, allMonths: Object, manualSlots: Object, messages: string[]}}
   */
  function migrateStoredMonthsToCurrentCalendar(options) {
    const opts = options || {};
    const helper = getCalendarHelper();
    const fallback = { changed: false, allMonths: opts.allMonths || null, manualSlots: null, messages: [] };
    if (!helper || typeof helper.migrateStoredMonths !== 'function') return fallback;

    let allMonths;
    if (opts.allMonths && typeof opts.allMonths === 'object') {
      // Bản sao nông: đưa lịch đang mở vào kho KHÔNG được sửa object của người
      // gọi khi không có gì chuyển kỳ (switchAdminMonth dựa vào nó để biết
      // tháng đích có lịch hay chưa).
      allMonths = Object.assign({}, opts.allMonths);
    } else {
      try {
        allMonths = JSON.parse(localStorage.getItem(STORAGE_KEYS.ALL_MONTHS) || '{}') || {};
      } catch (e) {
        allMonths = {};
      }
    }

    // Lịch đang mở là bản MỚI NHẤT của tháng nó (saveSchedule ghi nó vào kho
    // ngay sau đây). Nó có thể chưa kịp vào kho (máy mới nạp từ Cloud), là bản
    // 4 tuần cũ trong khi kho đã có bản mới (khôi phục sao lưu cũ), hoặc mới
    // hơn bản trong kho (ghi kho lỗi): luôn đưa vào theo khoá của CHÍNH NÓ để
    // nó được chuyển kỳ nếu lệch, và không bị bản kho cũ hơn thay thế. Lịch không mang
    // month/year chỉ được quy về tháng do người gọi chỉ định, hoặc tháng đang
    // áp dụng khi nạp trang — không bao giờ quy về tháng ĐÍCH đang chuyển tới.
    const live = state.monthSchedule;
    let liveKey = '';
    if (live && live.month && live.year) {
      liveKey = monthKeyOf(live.month, live.year);
    } else if (opts.liveKey) {
      liveKey = String(opts.liveKey);
    } else if (!opts.allMonths) {
      liveKey = monthKeyOf(state.currentMonth || 10, state.currentYear || 2026);
    }
    if (liveKey && live && Array.isArray(live.weeks)) allMonths[liveKey] = live;

    const manualSlots = readManualSlotMap();

    let result;
    try {
      result = helper.migrateStoredMonths({ allMonths, manualSlots });
    } catch (e) {
      console.warn('[Admin] Không chuyển được lịch tháng sang quy tắc mới:', e && e.message);
      return fallback;
    }
    if (!result || !result.changed) {
      return { changed: false, allMonths, manualSlots, messages: [] };
    }

    // Ghi kho tháng + sổ tay gán ca. Lỗi hết dung lượng KHÔNG được nuốt: nếu
    // không ghi được thì lần mở sau sẽ chuyển lại (vẫn idempotent).
    let persisted = true;
    try {
      localStorage.setItem(STORAGE_KEYS.ALL_MONTHS, JSON.stringify(result.allMonths));
      mirrorToIndexedDb(STORAGE_KEYS.ALL_MONTHS);
      if (window.TvtsStore && typeof window.TvtsStore.invalidateMonthArchive === 'function') {
        window.TvtsStore.invalidateMonthArchive();
      }
    } catch (e) {
      persisted = false;
      console.warn('[Admin] Không lưu được kho lịch sau khi chuyển kỳ 5 tuần:', e && e.message);
    }
    try {
      localStorage.setItem(STORAGE_KEYS.MANUAL_SLOTS, JSON.stringify(result.manualSlots));
    } catch (e) {
      persisted = false;
      console.warn('[Admin] Không lưu được sổ tay gán ca sau khi chuyển kỳ 5 tuần:', e && e.message);
    }

    // CHỈ thay lịch đang mở khi CHÍNH tháng của nó vừa được dựng lại. So sánh
    // object (bản cũ) luôn khác nhau vì kho tháng được parse từ localStorage,
    // nên chuyển kỳ một tháng KHÁC từng thay lịch đang mở bằng bản lưu trữ (có
    // thể cũ hơn) của nó.
    const plans = result.plans || [];
    const livePlan = plans.find(p => p && p.needed && p.monthKey === liveKey);
    const rebuiltLive = livePlan ? result.allMonths[liveKey] : null;
    if (rebuiltLive && live) {
      state.monthSchedule = rebuiltLive;
      state.twoWeekSchedule = rebuiltLive;
      state.viewWeek = clampWeekNumber(state.viewWeek, rebuiltLive.weeks.length);
      state.currentSchedule = rebuiltLive.weeks[state.viewWeek - 1] || rebuiltLive.weeks[0] || null;
      try { localStorage.setItem(STORAGE_KEYS.MONTH_SCHEDULE, JSON.stringify(rebuiltLive)); } catch (e) {}
      try { localStorage.setItem(STORAGE_KEYS.TWO_WEEK_SCHEDULE, JSON.stringify(rebuiltLive)); } catch (e) {}
    }

    // Ca rảnh của tháng đang nhận đăng ký cũng đổi nghĩa theo lịch mới.
    const rekey = rekeyAvailabilityAfterMigration(plans, allMonths);
    if (!rekey.persisted) persisted = false;

    // Mỗi tháng chỉ báo MỘT lần trên máy này (theo dấu lịch đích).
    const announced = readCalendarMigrationNotices();
    const messages = [];
    plans.forEach((plan) => {
      if (!plan || !plan.needed || !plan.message) return;
      const stamp = helper.calendarStampOf(plan.weeks) || 'x';
      if (announced[plan.monthKey] === stamp) return;
      messages.push(plan.message);
      if (persisted) announced[plan.monthKey] = stamp;
    });
    if (rekey.message) messages.push(rekey.message);
    if (!persisted) {
      messages.push('Chưa lưu được kết quả chuyển kỳ vào bộ nhớ trình duyệt — hãy giải phóng dung lượng rồi mở lại trang.');
    }
    writeCalendarMigrationNotices(announced);
    messages.forEach((msg) => {
      if (!pendingMigrationNotices.includes(msg)) pendingMigrationNotices.push(msg);
      try { auditLog('MONTH_CALENDAR_MIGRATE', msg); } catch (e) {}
    });

    return {
      changed: true,
      allMonths: result.allMonths,
      manualSlots: result.manualSlots,
      plans,
      rekeyedStudents: rekey.count,
      messages
    };
  }

  /** Dấu lịch của các tháng ĐÃ báo chuyển kỳ trên máy này: { 'YYYY-MM': 'YYYY-MM-DD' }. */
  // Khai báo bằng hàm (được hoist) chứ không dùng const: loadData có thể chạy trước dòng này.
  function calendarMigrationNoticeKey() { return 'ts_scheduler_calendar_migration_notice_v1'; }
  function readCalendarMigrationNotices() {
    try {
      const raw = JSON.parse(localStorage.getItem(calendarMigrationNoticeKey()) || '{}');
      return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    } catch (e) {
      return {};
    }
  }
  function writeCalendarMigrationNotices(map) {
    try { localStorage.setItem(calendarMigrationNoticeKey(), JSON.stringify(map || {})); } catch (e) {}
  }
  /** Cho tháng này báo chuyển kỳ lại một lần (khôi phục sao lưu cũ). */
  function forgetCalendarMigrationNotice(monthKey) {
    const map = readCalendarMigrationNotices();
    if (!Object.prototype.hasOwnProperty.call(map, monthKey)) return;
    delete map[monthKey];
    writeCalendarMigrationNotices(map);
  }

  /**
   * Dời ca rảnh theo tuần của mọi CTV sang lịch mới theo NGÀY THẬT, nếu tháng
   * đang nhận đăng ký (AVAILABILITY_MONTH) vừa được chuyển kỳ.
   *
   * Lịch nguồn = lịch đã lưu của tháng đó TRƯỚC khi dựng lại (lùi về quy tắc
   * cũ). Chạy đúng MỘT lần cho mỗi CTV: dấu `availabilityCalendar` (ngày Thứ 2
   * của tuần 1 lịch mới) đi kèm bản ghi CTV lên Cloud, nên máy khác hay lần
   * khôi phục lịch cũ sau đó không dời lần hai. Bản ghi đã đăng ký theo lịch
   * MỚI (registeredWeekCount = N mới, khác số tuần lịch cũ) được giữ nguyên.
   *
   * @returns {{count: number, message: string, persisted: boolean}}
   */
  function rekeyAvailabilityAfterMigration(plans, sourceMonths) {
    const out = { count: 0, message: '', persisted: true };
    const helper = getCalendarHelper();
    if (!helper || typeof helper.remapWeeklyAvailability !== 'function') return out;
    const availKey = readAvailabilityMonthKey();
    const plan = (plans || []).find(p => p && p.needed && p.monthKey === availKey);
    if (!plan || !Array.isArray(plan.weeks) || plan.weeks.length === 0) return out;

    const stamp = helper.calendarStampOf(plan.weeks);
    const stored = helper.getStoredWeeks(sourceMonths && sourceMonths[availKey]);
    const sourceWeeks = stored.length > 0 ? stored : helper.getLegacyMonthWeeks(plan.month, plan.year);
    if (!stamp || helper.calendarStampOf(sourceWeeks) === stamp) return out;

    let touched = false;
    let uncovered = [];
    (state.students || []).forEach((s) => {
      if (!s || typeof s !== 'object' || s.availabilityCalendar === stamp) return;
      touched = true;
      const declared = parseInt(s.registeredWeekCount, 10);
      const onNewLayout = declared === plan.weekCount && declared !== sourceWeeks.length;
      const weekly = s.monthlyAvailableShifts;
      const hasAny = weekly && typeof weekly === 'object'
        && Object.values(weekly).some(v => Array.isArray(v) && v.length > 0);
      s.availabilityCalendar = stamp;
      if (onNewLayout || !hasAny) return;
      const remap = helper.remapWeeklyAvailability(weekly, {
        month: plan.month, year: plan.year, weeks: plan.weeks, sourceWeeks
      });
      s.monthlyAvailableShifts = remap.weekly;
      s.availableShifts = helper.mergeMonthlyShifts(remap.weekly);
      if (s.registeredWeekCount !== undefined) s.registeredWeekCount = plan.weekCount;
      uncovered = remap.uncoveredWeeks;
      out.count++;
    });
    if (!touched) return out;

    try {
      localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(state.students));
    } catch (e) {
      out.persisted = false;
      console.warn('[Admin] Không lưu được ca rảnh sau khi dời theo lịch mới:', e && e.message);
    }
    if (out.count > 0) {
      const weekText = uncovered.map((w) => {
        const info = plan.weeks.find(week => Number(week.weekNumber) === Number(w));
        return info ? `Tuần ${w} (${info.startDateStr} → ${info.endDateStr})` : `Tuần ${w}`;
      }).join(', ');
      out.message = `Ca rảnh tháng ${plan.month}/${plan.year} của ${out.count} CTV đã đăng ký theo lịch cũ `
        + 'đã được dời sang tuần mới theo NGÀY THẬT'
        + (weekText ? `; ${weekText} chưa có ai đăng ký — cần thu thêm ca rảnh trước khi xếp lịch.` : '.');
    }
    return out;
  }

  /** Bản ghi ca rảnh theo tuần có ca nào không. */
  function hasWeeklyAvailability(weekly) {
    return Boolean(weekly && typeof weekly === 'object'
      && Object.values(weekly).some(v => Array.isArray(v) && v.length > 0));
  }

  /**
   * Tháng đang nhận đăng ký có lịch CŨ (4 tuần từ Thứ 2 đầu tiên) khác lịch
   * hiện hành không? null = trùng nhau hoặc tháng trước mốc: không có gì để dời.
   */
  function legacyAvailabilityContext() {
    const helper = getCalendarHelper();
    if (!helper || typeof helper.remapWeeklyAvailability !== 'function') return null;
    const key = readAvailabilityMonthKey();
    const match = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    if (!match) return null;
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    if (!helper.isNewRuleMonth(month, year)) return null;
    const weeks = helper.getMonthWeeks(month, year);
    const sourceWeeks = helper.getLegacyMonthWeeks(month, year);
    const stamp = helper.calendarStampOf(weeks);
    if (!stamp) return null;
    if (sourceWeeks.length === weeks.length && helper.calendarStampOf(sourceWeeks) === stamp) return null;
    return { helper, key, month, year, weeks, sourceWeeks, stamp, weekCount: weeks.length };
  }

  /** Dời một bản ghi CTV từ lịch cũ sang lịch mới (sửa tại chỗ). */
  function remapStudentFromLegacy(student, ctx) {
    const remap = ctx.helper.remapWeeklyAvailability(student.monthlyAvailableShifts, {
      month: ctx.month, year: ctx.year, weeks: ctx.weeks, sourceWeeks: ctx.sourceWeeks
    });
    student.monthlyAvailableShifts = remap.weekly;
    student.availableShifts = ctx.helper.mergeMonthlyShifts(remap.weekly);
    student.registeredWeekCount = ctx.weekCount;
    student.availabilityCalendar = ctx.stamp;
    return remap;
  }

  function describeUncoveredWeeks(uncovered, weeks) {
    return (uncovered || []).map((w) => {
      const info = (weeks || []).find(week => Number(week.weekNumber) === Number(w));
      return info ? `Tuần ${w} (${info.startDateStr} → ${info.endDateStr})` : `Tuần ${w}`;
    }).join(', ');
  }

  /**
   * Dời ca rảnh gửi theo biểu mẫu 4 tuần CŨ vào tháng đăng ký đã theo lịch
   * mới — xét theo TRẠNG THÁI bản ghi, chạy ở MỌI lần loadData, không chỉ lần
   * dựng lại khung tháng.
   *
   * Dấu hiệu: registeredWeekCount < N. Biểu mẫu hiện hành luôn tự khai
   * weekCount = N; bản gửi kiểu cũ không khai nên cloud_sync lấy khoá tuần cao
   * nhất (≤ 4). Bao trùm: tháng đã 5 tuần từ bản cũ chưa có bước dời (Cloud,
   * máy khác, sao lưu), và đăng ký cũ được gộp SAU khi đã chuyển kỳ (gộp giữ
   * nguyên dấu availabilityCalendar nên dấu đó không dùng được ở đây). Sau khi
   * dời, registeredWeekCount = N nên không bao giờ dời lần hai. Bản ghi KHÔNG
   * có registeredWeekCount là mơ hồ (gộp từ bản rất cũ hay nhập CSV theo lịch
   * mới) — không đoán, để cán bộ chọn (findAmbiguousLegacyAvailability).
   *
   * @returns {number} số CTV đã dời
   */
  function rekeyLegacyFormAvailability() {
    const ctx = legacyAvailabilityContext();
    if (!ctx) return 0;
    let count = 0;
    let uncovered = [];
    (state.students || []).forEach((s) => {
      if (!s || typeof s !== 'object') return;
      const declared = parseInt(s.registeredWeekCount, 10);
      if (!Number.isFinite(declared) || declared <= 0 || declared >= ctx.weekCount) return;
      if (!hasWeeklyAvailability(s.monthlyAvailableShifts)) return;
      uncovered = remapStudentFromLegacy(s, ctx).uncoveredWeeks;
      count++;
    });
    if (count === 0) return 0;
    try {
      localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(state.students));
    } catch (e) {
      console.warn('[Admin] Không lưu được ca rảnh sau khi dời theo lịch mới:', e && e.message);
    }
    const weekText = describeUncoveredWeeks(uncovered, ctx.weeks);
    const msg = `Ca rảnh tháng ${ctx.month}/${ctx.year} của ${count} CTV gửi theo biểu mẫu 4 tuần cũ `
      + 'đã được dời sang tuần mới theo NGÀY THẬT'
      + (weekText ? `; ${weekText} họ chưa đăng ký — cần thu thêm ca rảnh trước khi xếp lịch.` : '.');
    if (!pendingMigrationNotices.includes(msg)) pendingMigrationNotices.push(msg);
    try { auditLog('MONTH_CALENDAR_MIGRATE', msg); } catch (e) {}
    return count;
  }

  /**
   * CTV có ca rảnh tháng chuyển kỳ mà KHÔNG biết theo lịch nào: không có dấu
   * dời, không có registeredWeekCount. Chỉ xét tháng chuyển kỳ đầu tiên
   * (12/2026): từ tháng sau mọi đăng ký đều đi qua biểu mẫu đã khai số tuần.
   * @returns {{ctx: object, list: Array<object>}|null}
   */
  function findAmbiguousLegacyAvailability() {
    const ctx = legacyAvailabilityContext();
    if (!ctx) return null;
    const cut = ctx.helper.NEW_RULE_FIRST_MONTH;
    if (!cut || ctx.key !== monthKeyOf(cut.month, cut.year)) return null;
    const list = (state.students || []).filter(s => s && typeof s === 'object'
      && s.availabilityCalendar !== ctx.stamp
      && (s.registeredWeekCount === undefined || s.registeredWeekCount === null || s.registeredWeekCount === '')
      && hasWeeklyAvailability(s.monthlyAvailableShifts));
    return { ctx, list };
  }

  /**
   * Cán bộ trả lời mục "ca rảnh theo lịch cũ hay mới": 'remap' = dời theo lịch
   * cũ, 'keep' = đã đúng lịch mới (chỉ đóng dấu). Cả hai đều đóng dấu để mục
   * này không hiện lại.
   * @returns {number} số CTV đã xử lý
   */
  function resolveAmbiguousLegacyAvailability(mode) {
    const found = findAmbiguousLegacyAvailability();
    if (!found || found.list.length === 0) return 0;
    const { ctx, list } = found;
    const remap = mode === 'remap';
    const question = remap
      ? `Dời ca rảnh tháng ${ctx.month}/${ctx.year} của ${list.length} CTV từ lịch 4 tuần cũ sang lịch `
        + `${ctx.weekCount} tuần mới theo ngày thật?`
      : `Giữ nguyên ca rảnh tháng ${ctx.month}/${ctx.year} của ${list.length} CTV (đã nhập theo lịch `
        + `${ctx.weekCount} tuần mới)?`;
    if (typeof window.confirm === 'function' && !window.confirm(question)) return 0;
    list.forEach((s) => {
      if (remap) {
        remapStudentFromLegacy(s, ctx);
      } else {
        s.availabilityCalendar = ctx.stamp;
      }
    });
    saveStudents(true);
    try {
      auditLog('MONTH_CALENDAR_MIGRATE', remap
        ? `Dời ca rảnh ${ctx.month}/${ctx.year} của ${list.length} CTV từ lịch cũ theo ngày thật`
        : `Xác nhận ca rảnh ${ctx.month}/${ctx.year} của ${list.length} CTV đã theo lịch mới`);
    } catch (e) {}
    if (typeof renderAll === 'function') renderAll();
    showToast(remap
      ? `Đã dời ca rảnh của ${list.length} CTV theo lịch mới.`
      : `Đã giữ nguyên ca rảnh của ${list.length} CTV.`, 'success');
    return list.length;
  }

  /** Tháng này vừa được chuyển kỳ trong lần chạy vừa rồi? */
  function migrationRebuiltMonth(migrated, month, year) {
    if (!migrated || !migrated.changed) return false;
    const key = monthKeyOf(month, year);
    return (migrated.plans || []).some(p => p && p.needed && p.monthKey === key);
  }

  /**
   * Lịch tháng (quy tắc mới) có tuần nào THIẾU ô ca không? Đó là dấu hiệu của
   * khung chuyển kỳ chưa được bù ô (weeks[].scheduleTable = {}): chuyển kỳ có
   * thể chạy khi tháng đó chưa mở, nên không thể chỉ dựa vào "vừa chuyển kỳ".
   * Tháng trước mốc chuyển kỳ không bao giờ bị đụng tới.
   */
  function monthScheduleNeedsBlankSlots(schedule) {
    if (!schedule || !Array.isArray(schedule.weeks) || schedule.weeks.length === 0) return false;
    const month = parseInt(schedule.month, 10) || state.currentMonth;
    const year = parseInt(schedule.year, 10) || state.currentYear;
    if (month !== state.currentMonth || year !== state.currentYear) return false;
    const helper = getCalendarHelper();
    if (!helper || typeof helper.isNewRuleMonth !== 'function' || !helper.isNewRuleMonth(month, year)) {
      return false;
    }
    const perWeek = (SHIFTS || []).length;
    if (!perWeek) return false;
    return schedule.weeks.some(week => !week || !week.scheduleTable
      || Object.keys(week.scheduleTable).length < perWeek);
  }

  /** Lịch vừa khôi phục có lệch lịch hiện hành của chính tháng nó không? */
  function isRestoredScheduleStale(schedule) {
    const helper = getCalendarHelper();
    if (!schedule || !Array.isArray(schedule.weeks) || !schedule.month || !schedule.year) return false;
    if (!helper || typeof helper.compareStoredCalendar !== 'function') return false;
    try {
      return helper.compareStoredCalendar(schedule, schedule.month, schedule.year).matches === false;
    } catch (e) {
      return false;
    }
  }

  /**
   * Bản Cloud riêng tư áp gần nhất trong phiên này: còn theo lịch cũ không, và
   * mốc updatedAt của nó. Ghi ở 'ts:cloud-synced' (applyPayload phát SAU
   * 'ts:data-changed', tức sau khi loadData đã chuyển kỳ bản vừa kéo).
   */
  let cloudCalendarSync = { behind: false, updatedAt: 0 };

  /** Kho lịch (kho tháng + lịch đang mở) có tháng nào còn theo lịch cũ không? */
  function storeNeedsCalendarMigration(allMonths, live) {
    const helper = getCalendarHelper();
    if (!helper || typeof helper.migrateStoredMonths !== 'function') return false;
    const store = Object.assign({}, (allMonths && typeof allMonths === 'object') ? allMonths : {});
    if (live && Array.isArray(live.weeks) && live.month && live.year) {
      store[monthKeyOf(live.month, live.year)] = live;
    }
    try {
      return Boolean(helper.migrateStoredMonths({ allMonths: store, manualSlots: {} }).changed);
    } catch (e) {
      return false;
    }
  }

  function localStoreNeedsCalendarMigration() {
    let allMonths = {};
    let live = null;
    try { allMonths = JSON.parse(localStorage.getItem(STORAGE_KEYS.ALL_MONTHS) || '{}') || {}; } catch (e) {}
    try { live = JSON.parse(localStorage.getItem(STORAGE_KEYS.MONTH_SCHEDULE) || 'null'); } catch (e) {}
    return storeNeedsCalendarMigration(allMonths, live);
  }

  /** Lượt kéo Cloud vừa áp một bản riêng tư: ghi nhận nó còn theo lịch cũ không. */
  function noteCloudCopyApplied(payload) {
    if (!payload || typeof payload !== 'object') return;
    cloudCalendarSync = {
      behind: storeNeedsCalendarMigration(
        payload.allMonthSchedules || payload.allMonths, payload.monthSchedule),
      updatedAt: Number(payload.updatedAt) || 0
    };
    if (cloudCalendarSync.behind) scheduleCalendarMigrationPublish();
  }

  /**
   * Hoãn sang lượt sau của vòng sự kiện: pullFromCloud chỉ xoá cờ dirty SAU
   * khi applyPayload (và các sự kiện của nó) chạy xong.
   */
  function scheduleCalendarMigrationPublish() {
    setTimeout(() => {
      try { publishCalendarMigration(); } catch (e) {
        console.warn('[Admin] Không đẩy được kết quả chuyển kỳ lên Cloud:', e && e.message);
      }
    }, 0);
  }

  /**
   * Đẩy kết quả chuyển kỳ lên Cloud, CHỈ khi an toàn:
   *   - bản Cloud vừa kéo trong phiên này còn theo lịch cũ (bản Cloud đã 5 tuần
   *     thì không có gì để đẩy);
   *   - máy không có thay đổi nào khác chưa đẩy và mốc Cloud của máy đúng bằng
   *     bản vừa kéo — tức dữ liệu trên máy = bản Cloud + chuyển kỳ;
   *   - kho trên máy đã theo lịch hiện hành.
   * Chuyển kỳ lúc nạp trang (trước lượt kéo) KHÔNG đẩy và KHÔNG đánh dấu dirty:
   * máy cũ hơn Cloud vẫn được kéo tự động như thường; bản Cloud cũ thì được
   * chuyển kỳ lại khi kéo về rồi mới đẩy. Đánh dấu dirty ngay trước khi đẩy để
   * pushToCloud vẫn chặn xung đột nếu có máy khác ghi chen vào.
   */
  function publishCalendarMigration() {
    if (!cloudCalendarSync.behind || !state.isAuthenticated || !canAutoPushToCloud()) return false;
    const csm = window.CloudSyncManager;
    let cfg = {};
    try { cfg = csm.getConfig() || {}; } catch (e) { return false; }
    if ((Number(cfg.localUpdatedAt) || 0) > 0) return false;
    if (!cloudCalendarSync.updatedAt
      || Number(cfg.lastCloudUpdatedAt) !== cloudCalendarSync.updatedAt) return false;
    if (localStoreNeedsCalendarMigration()) return false;
    cloudCalendarSync = { behind: false, updatedAt: cloudCalendarSync.updatedAt };
    if (typeof csm.markLocalDirty === 'function') {
      try { csm.markLocalDirty(); } catch (e) { /* vẫn đẩy */ }
    }
    pushCloudWithWarning();
    return true;
  }

  /** Hiện MỘT thông báo chuyển kỳ (gộp) khi bảng điều khiển đã sẵn sàng. */
  function flushMigrationNotices() {
    if (pendingMigrationNotices.length === 0) return;
    const text = pendingMigrationNotices.join(' ');
    pendingMigrationNotices = [];
    try { showToast(`🗓️ ${text}`, 'warning', 14000); } catch (e) { console.warn('[Admin]', text); }
  }

  /** Ghi nhận ô ca đã được chỉnh tay, để không mất khi xếp lại lịch.
 * @param {number} weekNumber - 1..4
 * @param {string} shiftId - ví dụ 'T2_S'
 * @param {object} slot - { oldMember, newMember }
 * @param {number} [month] - tháng của lịch đang sửa (mặc định: kỳ đang áp dụng)
 * @param {number} [year]
 */
function recordManualSlot(weekNumber, shiftId, slot, month, year) {
  try {
    const map = readManualSlotMap();
    const key = manualSlotMonthKey(month, year);

    // Dữ liệu cũ dạng phẳng (chỉ khoá tuần) -> chuyển sang dạng theo tháng
    // trước khi ghi. PHẢI sao sang object MỚI: `map[key] = map` tạo một vòng
    // TỰ THAM CHIẾU, JSON.stringify ném lỗi và ô vừa gán tay lặng lẽ không
    // được lưu (try/catch bên dưới nuốt mất).
    if (!map[key]) {
      // PHẢI bốc dữ liệu ra một đối tượng MỚI trước khi xoá khoá cũ. Bản cũ
      // gán `map[key] = map` rồi xoá các khoá số: vì map[key] CHÍNH LÀ map,
      // lần xoá đó xoá luôn thứ vừa định giữ, và map tự trỏ vào mình nên
      // JSON.stringify bên dưới quăng "Converting circular structure to
      // JSON" — catch nuốt lỗi, nên cả ca gán tay vừa tạo cũng mất.
      // Khoá dấu lịch (__cal) không phải khoá tuần, nên không được tính vào
      // phép thử "toàn khoá số" nhận dạng sổ tay kiểu cũ.
      const stampKey = manualStampKey();
      const keys = Object.keys(map).filter(k => k !== stampKey);
      if (keys.length > 0 && keys.every(k => /^[0-9]+$/.test(k))) {
        const movedBook = {};
        keys.forEach(k => { movedBook[k] = map[k]; delete map[k]; });
        map[key] = movedBook;
      } else {
        map[key] = {};
      }
    }

    const wk = String(weekNumber || 1);
    if (!map[key][wk]) map[key][wk] = {};
    // Chỉ lưu tham chiếu nhẹ (id) chứ không nhân bản cả hồ sơ SV,
    // tránh phình localStorage.
    map[key][wk][shiftId] = {
      oldId: slot.oldMember ? slot.oldMember.id : null,
      newId: slot.newMember ? slot.newMember.id : null,
      thirdId: slot.thirdMember ? slot.thirdMember.id : null,
      // NGÀY THẬT của ô này. Số tuần đổi nghĩa khi lịch tháng đổi (tuần 1 của
      // 12/2026 từng là 07/12, nay là 30/11), còn ngày thì không bao giờ.
      fullDate: manualSlotFullDate(weekNumber, shiftId, month, year),
      at: Date.now()
    };
    // Dấu lịch mà cả sổ tay tháng này được khoá theo: nhờ nó, một bản ghi cũ
    // không có `fullDate` vẫn đọc lại được đúng ngày.
    const bookStamp = manualSlotFullDate(1, 'T2', month, year);
    if (bookStamp) map[key][manualStampKey()] = bookStamp;

    localStorage.setItem(STORAGE_KEYS.MANUAL_SLOTS, JSON.stringify(map));
    return true;
  } catch (e) {
    // Ghi thất bại = ca gán tay BIẾN MẤT sau lần xếp lịch sau. Chỉ console.warn
    // thì người dùng không bao giờ biết, nên phải báo ra mặt.
    console.warn('[Admin] Không lưu được ô ca chỉnh tay:', e);
    try {
      showToast('Không lưu được ca gán tay vào bộ nhớ trình duyệt — ca này sẽ mất khi xếp lại lịch. Hãy giải phóng dung lượng rồi gán lại.', 'error', 9000);
    } catch (e2) { /* môi trường không có toast */ }
    return false;
  }
}

/**
 * Áp lại các ô đã được chỉnh tay sau khi xếp lịch tự động.
 *
 * Mỗi chỉnh sửa được kiểm tra lại: sinh viên còn tồn tại không, còn rảnh ca
 * đó không, còn trùng ngày không. Ô không hợp lệ bị bỏ qua và ghi cảnh báo
 * thay vì âm thầm tạo lịch không hợp lệ.
 *
 * @returns {{ applied: number, skipped: string[] }}
 */
function reapplyManualSlots(monthSchedule) {
  const result = { applied: 0, skipped: [] };
  if (!monthSchedule || !monthSchedule.weeks) return result;

  const rawMap = readManualSlotMap();
  // CHỈ áp dụng ca gán tay của ĐÚNG tháng này. Trước đây sổ tay chỉ khoá theo
  // tuần (1..4) nên sang tháng mới vẫn bị áp lại người của tháng cũ.
  //
  // Và trước khi áp, sổ tay phải được DỜI về lịch của chính lịch tháng này —
  // xem alignManualSlotBookForMonth: khoá tuần đổi nghĩa khi lịch đổi, nên dán
  // một sổ tay khoá theo lịch khác lên đây là dời lặng toàn bộ ca gán tay.
  const map = alignManualSlotBookForMonth(rawMap, monthSchedule);
  if (!map || Object.keys(map).length === 0) return result;

  const byId = {};
  state.students.forEach(s => { if (s && s.id) byId[s.id] = s; });

  Object.keys(map).forEach(wk => {
    if (!/^\d+$/.test(wk)) return;
    const weekIdx = parseInt(wk, 10) - 1;
    const weekData = monthSchedule.weeks[weekIdx];
    if (!weekData || !weekData.scheduleTable) return;

    Object.keys(map[wk] || {}).forEach(shiftId => {
      const override = map[wk][shiftId];
      if (!override) return;
      const slot = weekData.scheduleTable[shiftId];
      if (!slot) {
        result.skipped.push(`${wk}/${shiftId}: không có ô ca này`);
        return;
      }

      const resolve = (id) => {
        if (!id) return null;
        const st = byId[id];
        if (!st) {
          result.skipped.push(`${wk}/${shiftId}: CTV #${id} không còn trong danh sách`);
          return undefined; // undefined = lỗi, null = xoá hẳn
        }
        // KHÔNG kiểm tra ca rảnh/vai trò ở đây: ca đã được admin gán tay thì
        // phải được giữ nguyên qua mọi lần auto-schedule. Việc cảnh báo đã
        // diễn ra lúc gán; reapply không được tự ý xoá quyết định thủ công.
        return st;
      };

      const oldM = resolve(override.oldId);
      const newM = resolve(override.newId);
      const thirdM = resolve(override.thirdId);
      if (oldM === undefined || newM === undefined || thirdM === undefined) return;

      const baseCapacity = getMonthCapacity(
        monthSchedule.month, monthSchedule.year, monthSchedule
      ).peoplePerShift;
      slot.capacity = baseCapacity;
      slot.oldMember = oldM;
      slot.newMember = newM;
      slot.thirdMember = thirdM;
      const memberCount = [oldM, newM, thirdM].filter(Boolean).length;
      if (baseCapacity === 1) {
        slot.status = oldM ? 'full' : (memberCount > 0 ? 'partial' : 'empty');
      } else {
        slot.status = (oldM && newM)
          ? 'full'
          : ((oldM || newM) ? 'partial' : 'empty');
      }
      slot.manuallyEdited = true;
      result.applied++;
    });

    recomputeWeekStats(weekData);
  });

  return result;
}

/**
 * Thu các ô đã gán tay từ lịch đang có vào sổ tay của máy này.
 *
 * Sổ tay gán ca chỉ nằm trong localStorage từng máy. Khi lịch được kéo từ
 * Cloud (máy khác đã gán tay) mà sổ tay máy này trống, lần xếp tự động kế tiếp
 * sẽ xoá mất các ô đó. Hàm này đọc cờ `manuallyEdited` có sẵn trong lịch để
 * dựng lại sổ tay trước khi xếp lại.
 *
 * @returns {number} số ô đã bổ sung vào sổ tay
 */
/** Ngày thật của một ô thu từ lịch: ưu tiên lịch của chính lịch tháng đó. */
function harvestedSlotDate(storedWeeks, weekNumber, shiftId, month, year) {
  const helper = getCalendarHelper();
  if (!helper || typeof helper.dateInWeekList !== 'function') return '';
  try {
    const fromStored = helper.dateInWeekList(storedWeeks, weekNumber, shiftId);
    if (fromStored) return fromStored;
    return helper.dateInWeekList(helper.getMonthWeeks(month, year), weekNumber, shiftId) || '';
  } catch (e) {
    return '';
  }
}

function harvestManualSlotsFromSchedule(schedule, month, year) {
  if (!schedule || !Array.isArray(schedule.weeks)) return 0;
  const targetMonth = parseInt(month, 10) || state.currentMonth || 10;
  const targetYear = parseInt(year, 10) || state.currentYear || 2026;
  const schedMonth = parseInt(schedule.month, 10) || targetMonth;
  const schedYear = parseInt(schedule.year, 10) || targetYear;
  if (schedMonth !== targetMonth || schedYear !== targetYear) return 0;

  const map = readManualSlotMap();
  const key = manualSlotMonthKey(schedMonth, schedYear);
  const bucket = (map[key] && typeof map[key] === 'object') ? map[key] : {};
  const helper = getCalendarHelper();
  const storedWeeks = (helper && typeof helper.getStoredWeeks === 'function')
    ? helper.getStoredWeeks(schedule)
    : [];
  let added = 0;

  schedule.weeks.forEach((week, idx) => {
    const table = week && week.scheduleTable;
    if (!table) return;
    Object.keys(table).forEach(shiftId => {
      const slot = table[shiftId];
      if (!slot || slot.manuallyEdited !== true) return;
      const wk = String(idx + 1);
      if (!bucket[wk]) bucket[wk] = {};
      // Đã có bản ghi của máy này thì giữ nguyên — recordManualSlot luôn là
      // bản mới nhất khi người dùng thao tác.
      if (bucket[wk][shiftId]) return;
      bucket[wk][shiftId] = {
        oldId: slot.oldMember && slot.oldMember.id ? slot.oldMember.id : null,
        newId: slot.newMember && slot.newMember.id ? slot.newMember.id : null,
        thirdId: slot.thirdMember && slot.thirdMember.id ? slot.thirdMember.id : null,
        // Các ô này được khoá theo lịch của CHÍNH `schedule`, nên phải mang
        // ngày thật đọc từ lịch đó.
        fullDate: harvestedSlotDate(storedWeeks, wk, shiftId, schedMonth, schedYear),
        at: Date.now(),
        fromSchedule: true
      };
      added++;
    });
  });

  if (added > 0) {
    // Dấu lịch của sổ tay: sổ tay KHÔNG dấu bị coi là do bản cũ ghi (quy tắc
    // 4 tuần) và sẽ bị dời lệch một tuần — xem alignManualSlotBookForMonth.
    const stamp = harvestedSlotDate(storedWeeks, 1, 'T2', schedMonth, schedYear);
    if (stamp) bucket[manualStampKey()] = stamp;
    map[key] = bucket;
    try {
      localStorage.setItem(STORAGE_KEYS.MANUAL_SLOTS, JSON.stringify(map));
    } catch (e) {
      console.warn('[Admin] Không lưu được sổ tay gán ca từ lịch Cloud:', e);
    }
  }
  return added;
}

function runFullSchedule() {
    if (state.students.length === 0) {
      state.currentSchedule = null;
      state.twoWeekSchedule = null;
      state.monthSchedule = null;
      saveSchedule();
      return;
    }

    // Xếp ca trọn vẹn 1 tháng (4 tuần) theo đúng Năm và Tháng đang chọn
    const curY = state.currentYear || 2026;
    const curM = state.currentMonth || 10;

    // Lịch đang có (kể cả vừa kéo từ Cloud) phải được ghi vào sổ tay trước khi
    // dựng lịch mới, nếu không ca gán tay từ máy khác sẽ bị xoá.
    try {
      harvestManualSlotsFromSchedule(state.monthSchedule, curM, curY);
    } catch (e) {
      console.warn('[Admin] Không thu được ca gán tay từ lịch hiện tại:', e);
    }

    const monthEngine = window.SchedulerEngine?.runMonthSchedule || window.SchedulerEngine?.runTwoWeekSchedule;
    // 1/2 người mỗi ca + danh sách ca đặc biệt 3 người của tháng đang mở.
    const capacityConfig = getMonthCapacity(curM, curY, state.monthSchedule);
    // Công bằng LIÊN THÁNG: số ca trung bình mỗi tháng của 3 tháng gần nhất.
    // Tắt công tắc -> bản đồ rỗng -> bộ xếp ca chạy y hệt như trước khi có
    // tính năng này (xem buildHistoricalShiftCounts + js/scheduler.js).
    const history = capacityConfig.historyFairness === false
      ? { counts: {}, monthsUsed: [], groupAverage: 0 }
      : buildHistoricalShiftCounts(curM, curY, state.students);
    const monthResult = monthEngine
      ? monthEngine(state.students, curY, curM, {
        peoplePerShift: capacityConfig.peoplePerShift,
        anyRole: capacityConfig.peoplePerShift === 1 || capacityConfig.schedulingMode === 'any-role',
        schedulingMode: capacityConfig.schedulingMode,
        // Ưu tiên nhóm chỉ gửi xuống khi nó thật sự có tác dụng; các chế độ
        // khác luôn xếp theo 'balance' (xem groupPriorityApplies).
        groupPriority: groupPriorityApplies(capacityConfig)
          ? capacityConfig.groupPriority
          : 'balance',
        manualSlots: getManualSlotBucket(readManualSlotMap(), curM, curY),
        historicalCounts: history.counts
      })
      : null;

    // Áp lại các ô quản trị viên đã chỉnh tay. Trước đây mọi thao tác gọi
    // runFullSchedule() (đổi vai trò hàng loạt, nhập CSV, thêm/xoá SV) đều
    // xoá sạch các đổi nhân sự tay đã được phê duyệt.
    if (monthResult) {
      const reapplied = reapplyManualSlots(monthResult);
      if (reapplied.applied > 0) {
      }
      if (reapplied.skipped.length > 0) {
        console.warn('[Admin] Bỏ qua phân công chỉnh tay không còn hợp lệ:', reapplied.skipped);
        showToast(`⚠️ Có ${reapplied.skipped.length} phân công chỉnh tay không còn hợp lệ (CTV đã bị xoá / ô ca không còn) và đã được bỏ qua. Xem Console để biết chi tiết.`, 'warning', 8000);
      }
      // Chuẩn hoá mức nền + trạng thái cho MỌI ô (engine cũ không gắn capacity),
      // đồng thời tính lại thống kê/tính công bằng ngay sau khi xếp.
      (monthResult.weeks || []).forEach(week => {
        try { recomputeWeekStats(week, monthResult); } catch (e) {}
      });
    }

    state.monthSchedule = monthResult;
    state.twoWeekSchedule = monthResult;

    const weekIdx = clampWeekNumber(state.viewWeek, (monthResult?.weeks || []).length) - 1;
    state.viewWeek = weekIdx + 1;
    state.currentSchedule = monthResult?.weeks?.[weekIdx] || monthResult?.week1 || monthResult;
    saveSchedule();
    updateShiftCapacityButtonLabel();
  }

  function switchAdminWeek(w) {
    // Kẹp vào số tuần THẬT của tháng: bấm "Tuần 5" ở tháng 4 tuần không được
    // rơi vào tuần 1 mà vẫn sáng nhãn "Tuần 5".
    w = clampWeekNumber(w, getCurrentWeekCount());
    state.viewWeek = w;
    document.querySelectorAll('#admin-week-selector .filter-btn').forEach(btn => {
      const btnW = parseInt(btn.getAttribute('data-week'), 10);
      btn.classList.toggle('active', btnW === w);
    });

    if (state.monthSchedule?.weeks?.[w - 1]) {
      state.currentSchedule = state.monthSchedule.weeks[w - 1];
    } else if (state.twoWeekSchedule && w <= 2) {
      // Dữ liệu 2 tuần kiểu cũ chỉ biểu diễn được tuần 1 và 2. Tuần 3+ phải để
      // TRỐNG chứ không được trả về tuần 1 dưới nhãn "Tuần 5".
      state.currentSchedule = (w === 2 ? state.twoWeekSchedule.week2 : state.twoWeekSchedule.week1) || null;
    } else {
      state.currentSchedule = null;
    }
    renderTimetable();
    renderFairness();
    renderStudentTable();
    if (typeof renderUteSheetPreview === 'function') {
      renderUteSheetPreview();
    }
  }

  /**
   * ==========================================================================
   * ĐIỀU HƯỚNG THÁNG & TỰ ĐỘNG SAO LƯU KHI CHUYỂN THÁNG (TASK MONTH SWITCHER)
   * ==========================================================================
   */
  function updateMonthNavigatorUI() {
    const curM = state.currentMonth || 10;
    const curY = state.currentYear || 2026;
    const pad2 = (n) => String(n).padStart(2, '0');

    // 1. Cập nhật tiêu đề tháng trên thẻ điều hướng
    if (elements.currentMonthTitle) {
      if (curM === 1 && curY === 2027) {
        elements.currentMonthTitle.textContent = 'Tháng 01/2027 (Kỳ 13)';
      } else {
        elements.currentMonthTitle.textContent = `Tháng ${pad2(curM)}/${curY}`;
      }
    }

    // 2. Cập nhật tiêu đề phụ trên bảng thời khóa biểu
    if (elements.timetableMonthSubtitle) {
      if (curM === 1 && curY === 2027) {
        elements.timetableMonthSubtitle.textContent = 'Tháng 01/2027 (Kỳ 13)';
      } else {
        elements.timetableMonthSubtitle.textContent = `Tháng ${pad2(curM)}/${curY}`;
      }
    }

    // 3. Cập nhật dropdown chọn nhanh
    if (elements.selectQuickMonth) {
      const targetVal = `${curY}-${pad2(curM)}`;
      if (elements.selectQuickMonth.options && typeof elements.selectQuickMonth.options.length === 'number') {
        let foundOption = false;
        const opts = elements.selectQuickMonth.options;
        for (let i = 0; i < opts.length; i++) {
          if (opts[i] && opts[i].value === targetVal) {
            elements.selectQuickMonth.selectedIndex = i;
            foundOption = true;
            break;
          }
        }
        if (!foundOption && typeof elements.selectQuickMonth.appendChild === 'function') {
          try {
            const opt = document.createElement('option');
            opt.value = targetVal;
            opt.textContent = (curM === 1 && curY === 2027) ? 'Tháng 01/2027 (Kỳ 13)' : `Tháng ${pad2(curM)}/${curY}`;
            elements.selectQuickMonth.appendChild(opt);
          } catch (e) {}
        }
      }
      try {
        elements.selectQuickMonth.value = targetVal;
      } catch (e) {}
    }

    // 4. Cập nhật N nút chọn tuần (Tuần 1 -> Tuần N, N = 4 hoặc 5).
    //    Nút "Tuần 5" nằm sẵn trong admin.html nhưng mang thuộc tính `hidden`;
    //    chỉ tháng 5 tuần mới bỏ `hidden` ra. Nhờ vậy id không bao giờ bị xoá
    //    (ảnh chụp ID trong tests/fixtures/ui_ids.json chỉ cấm BỚT id) và
    //    listener uỷ quyền trên #admin-week-selector luôn bắt được nút mới.
    const calWeeks = getActiveCalendarWeeks();
    const weekCount = getCurrentWeekCount();
    const maxWeekButtons = Math.max(weekCount, 5);
    for (let w = 1; w <= maxWeekButtons; w++) {
      const btn = document.getElementById(`btn-admin-week-${w}`);
      if (!btn) continue;
      const used = w <= weekCount;
      setElementHidden(btn, !used);
      const cal = calWeeks[w - 1];
      if (used && cal) {
        btn.innerHTML = `Tuần ${w} <span class="admin-week-tab-range">(${cal.startDateStr} - ${cal.endDateStr})</span>`;
      } else if (used) {
        btn.innerHTML = `Tuần ${w}`;
      }
    }
    // Tháng mới có ít tuần hơn tháng vừa xem -> đưa người dùng về tuần hợp lệ.
    const clampedWeek = clampWeekNumber(state.viewWeek, weekCount);
    if (clampedWeek !== state.viewWeek) state.viewWeek = clampedWeek;
    document.querySelectorAll('#admin-week-selector .filter-btn').forEach(btn => {
      const btnW = parseInt(btn.getAttribute('data-week'), 10);
      btn.classList.toggle('active', btnW === state.viewWeek);
    });

    // Bảng chọn ca rảnh trong hộp thoại hồ sơ CTV phải có đúng N thẻ tuần.
    buildWeeklyAvailabilityEditor();

    // Ô ngày bắt đầu + phạm vi của bảng xuất HCM-UTE theo kỳ mới: nút sao chép
    // nhanh đọc thẳng hai ô này mà không mở hộp thoại.
    syncExportControlsToMonth();

    updateShiftCapacityButtonLabel();
  }

  /** Cập nhật bộ chọn 1/2 người/ca theo ĐÚNG tháng đang mở. */
  function updateShiftCapacityButtonLabel() {
    const m = state.currentMonth || 10;
    const y = state.currentYear || 2026;
    const cfg = getMonthCapacity(m, y);
    const modeSelect = document.getElementById('admin-scheduling-mode');
    if (modeSelect) {
      modeSelect.value = cfg.schedulingMode;
      const pairedOption = modeSelect.querySelector('option[value="balanced"]');
      if (pairedOption) {
        pairedOption.hidden = cfg.peoplePerShift === 1;
        pairedOption.disabled = cfg.peoplePerShift === 1;
      }
      const newFirstOption = modeSelect.querySelector('option[value="new-first"]');
      if (newFirstOption) {
        newFirstOption.hidden = cfg.peoplePerShift !== 1;
        newFirstOption.disabled = cfg.peoplePerShift !== 1;
      }
    }
    // Ô "Ưu tiên nhóm": chỉ hiện khi nó thật sự đổi được kết quả.
    const prioritySelect = document.getElementById('admin-group-priority');
    const priorityBox = document.getElementById('admin-group-priority-group');
    const applies = groupPriorityApplies(cfg);
    if (prioritySelect) {
      prioritySelect.value = cfg.groupPriority;
      prioritySelect.disabled = !applies;
    }
    if (priorityBox) priorityBox.hidden = !applies;
    // Công bằng liên tháng: không áp dụng cho chế độ Random (phải thật sự
    // ngẫu nhiên), nên ô chọn bị khoá và ẩn ở chế độ đó.
    const historyBox = document.getElementById('admin-history-fairness-group');
    const historyToggle = document.getElementById('admin-history-fairness');
    const historyApplies = cfg.schedulingMode !== 'random';
    if (historyToggle) {
      historyToggle.checked = cfg.historyFairness !== false;
      historyToggle.disabled = !historyApplies;
    }
    if (historyBox) historyBox.hidden = !historyApplies;
    [1, 2].forEach(value => {
      const btn = document.getElementById(`btn-month-capacity-${value}`);
      if (!btn) return;
      const active = cfg.peoplePerShift === value;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const group = document.getElementById('month-capacity-control');
    if (group) {
      group.title = `Tháng ${String(m).padStart(2, '0')}/${y}: đang xếp ${cfg.peoplePerShift} người/ca.`;
    }
  }

  /** Đổi nhanh 1/2 người/ca ngay trên bảng phân công tháng. */
  function setMonthCapacityQuick(value) {
    const peoplePerShift = value === 1 ? 1 : 2;
    const m = state.currentMonth || 10;
    const y = state.currentYear || 2026;
    if (getMonthCapacity(m, y).peoplePerShift === peoplePerShift) {
      updateShiftCapacityButtonLabel();
      return;
    }
    saveMonthCapacity(m, y, { peoplePerShift });
    runFullSchedule();
    renderAll();
    showToast(
      `Đã đặt ${peoplePerShift} người/ca cho tháng ${String(m).padStart(2, '0')}/${y} `
        + 'và xếp lại lịch (giữ nguyên ca gán tay).',
      'success',
      6500
    );
  }

  /**
 * Số tháng tối đa giữ lại trong kho lịch (ts_scheduler_all_months_v1).
 *
 * Mỗi monthSchedule ~108KB với 30 sinh viên. Giữ không giới hạn thì:
 *   24 tháng = 2.5 MB, 36 tháng = 3.8 MB
 * cộng 6 bản sao lưu web (~750KB) là vượt quota localStorage 5MB.
 * Khi vượt, setItem ném QuotaExceededError và bị nuốt bởi try/catch ->
 * mất lịch tháng mà người dùng không hề biết.
 * 24 tháng là ranh giới hợp lý (2 năm lịch trực), vẫn xem được các tháng cũ
 * qua phần lịch sử.
 */
const MAX_MONTH_ARCHIVE = 24;

/**
 * Cắt bớt kho lịch, luôn GIỮ LẠI tháng vừa lưu.
 * @param {Object} archive - Dạng { '2026-10': monthSchedule, ... }
 * @param {string} keepKey - Khoá tháng bắt buộc phải giữ (tháng vừa chuyển khỏi)
 * @returns {Object} Đối tượng đã cắt
 */
function trimMonthArchive(archive, keepKey) {
  if (!archive || typeof archive !== 'object') return {};
  const keys = Object.keys(archive).sort().reverse();
  if (keys.length <= MAX_MONTH_ARCHIVE) return archive;

  const kept = [];
  keys.forEach(k => {
    if (k === keepKey || kept.length < MAX_MONTH_ARCHIVE) kept.push(k);
  });
  const result = {};
  kept.forEach(k => { result[k] = archive[k]; });
  return result;
}

/**
 * Xoá toàn bộ ca rảnh khi sang tháng mới.
 *
 * Quy tắc nghiệp vụ: mỗi tháng sinh viên đăng ký ca rảnh LẠI TỪ ĐẦU. Ca rảnh
 * của tháng trước không mang ý nghĩa với tháng sau, và giữ lại chỉ gây nhầm lẫn
 * — bộ xếp ca có thể dùng nhầm ca của tháng cũ.
 *
 * Dùng khoá `AVAILABILITY_MONTH` để biết ca rảnh hiện có thuộc tháng nào:
 *   - Tháng mới HƠN khoá  → xoá hết, ghi khoá tháng mới.      (sang tháng mới)
 *   - Tháng BẰNG khoá      → giữ nguyên.                     (vẫn tháng này)
 *   - Tháng CŨ HƠN khoá    → giữ nguyên, KHÔNG ghi khoá.     (quay lại xem
 *                                                                tháng cũ — không
 *                                                                được mất ca)
 *
 * So sánh theo giá trị số 'YYYYMM' để xử lý đúng ranh giới năm/tháng
 * (12/2026 → 01/2027). Đây là điểm dễ sai: nếu chỉ so "khác khoá", quay lại
 * tháng trước cũng bị xoá — tức là chỉ muốn xem lại cũng mất đăng ký.
 *
 * @param {number} month - Tháng đang mở (1-12)
 * @param {number} year  - Năm đang mở
 * @returns {{reset: boolean, cleared: number, monthKey: string}} Kết quả để ghi log/toast
 */
function resetAvailabilityIfNewMonth(month, year) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const monthKey = `${year}-${pad2(month)}`;
  const monthNum = (year * 100) + month;

  const storedMonth = readAvailabilityMonthKey() || null;

    // Khoá tháng có thể đến từ 2 nơi:
    //   - localStorage của chính máy này (đã dùng nhiều lần trước)
    //   - Cloud: applyPayload() khôi phục vào localStorage khi máy mới mở lần đầu
    // Đọc ở đây đã bao gồm cả hai. Nếu Cloud chưa kịp tải về, storedMonth vẫn
    // null và nhánh dưới GIỮ NGUYÊN dữ liệu — an toàn hơn xoá nhầm.
  if (!storedMonth) {
    // MÁY MỚI (hoặc localStorage đã bị xoá): KHÔNG có khoá tháng nào để so sánh.
    //
    // Trước đây chỗ này rơi xuống dưới và xoá sạch ca rảnh của MỌI CTV, rồi
    // saveStudents(true) đẩy lên cloud — tức là mở trang quản trị lần đầu
    // trên một máy khác là mất sạch ca rảnh thật. Đã tái hiện được:
    //   58 CTV / 10 lượt ca rảnh thật  ->  0 lượt, khoá tháng tự sinh là 2026-11
    //
    // Vì không biết dữ liệu ca rảnh đang thuộc tháng nào, mà xoá nhầm thì mất
    // thật còn bỏ sót thì chỉ cần bấm "Khởi tạo lịch tháng mới" là xong —
    // thiệt hại không cân bằng nên mặc định KHÔNG xoá.
    if (!writeAvailabilityMonthKey(monthKey)) {
      console.warn('[Admin] Không lưu được tháng của ca rảnh.');
    }
    return { reset: false, cleared: 0, monthKey, reason: 'khong-co-khoa-thang-giu-nguyen' };
  }

  if (storedMonth) {
    const m = /^(\d{4})-(\d{2})$/.exec(storedMonth);
    if (m) {
      const storedNum = (parseInt(m[1], 10) * 100) + parseInt(m[2], 10);
      // Cùng tháng, hoặc đang xem lại tháng đã qua → giữ nguyên ca rảnh.
      if (monthNum <= storedNum) {
        return { reset: false, cleared: 0, monthKey };
      }
    }
  }

  try {
    archiveAvailabilityMonth(storedMonth);
  } catch (error) {
    showToast('Không lưu được hồ sơ tháng cũ. Đã dừng chuyển tháng để bảo toàn đăng ký. Hãy xuất sao lưu hoặc giải phóng bộ nhớ rồi thử lại.', 'error', 10000);
    return { reset: false, cleared: 0, monthKey, error: true };
  }

  // Xoá ca rảnh của mọi CTV. `availableShifts` là dạng đã gộp cả tháng, nên
  // phải xoá cả hai để không còn sót ở đường đọc nào.
  // Khung tuần mới dựng theo SỐ TUẦN của tháng vừa mở (4 hoặc 5).
  // `typeof getWeekCount` chứ không gọi thẳng: bộ kiểm thử hồi quy 9.8 nạp
  // RIÊNG hàm này vào một sandbox chỉ có vài phụ thuộc được tiêm, nên ở đó
  // không có helper lịch và mức dự phòng 4 là đúng.
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(monthKey || '');
  const resetYear = monthMatch ? Number(monthMatch[1]) : (state.currentYear || 2026);
  const resetMonth = monthMatch ? Number(monthMatch[2]) : (state.currentMonth || 10);
  const resetWeekCount = (typeof getWeekCount === 'function')
    ? getWeekCount(resetMonth, resetYear)
    : 4;
  let cleared = 0;
  (state.students || []).forEach((s) => {
    const hadAny = (Array.isArray(s.availableShifts) && s.availableShifts.length > 0)
      || (s.monthlyAvailableShifts
          && Object.values(s.monthlyAvailableShifts).some(v => Array.isArray(v) && v.length > 0));
    if (hadAny) cleared += 1;
    s.availableShifts = [];
    s.monthlyAvailableShifts = { 1: [], 2: [], 3: [], 4: [] };
    // Dấu "biểu mẫu có mấy tuần" thuộc về lần đăng ký vừa bị xoá; giữ lại thì
    // tháng mới báo sai "đăng ký thiếu tuần" (xem findMissingWeekRegistrations).
    delete s.registeredWeekCount;
    // Tháng 5 tuần: bổ sung khoá tuần còn lại (khoá tuần thiếu nghĩa là 0 ca,
    // nhưng để thiếu thì bảng tick của tuần 5 và lịch tháng lệch nhau).
    for (let w = 5; w <= resetWeekCount; w++) s.monthlyAvailableShifts[w] = [];
  });

  if (!writeAvailabilityMonthKey(monthKey)) {
    console.warn('[Admin] Không lưu được tháng của ca rảnh.');
  }

  if (cleared > 0) saveStudents(true);
  return { reset: true, cleared, monthKey };
}

async function switchAdminMonth(targetMonth, targetYear, autoBackup = true) {
    targetMonth = parseInt(targetMonth, 10);
    targetYear = parseInt(targetYear, 10);
    if (!targetMonth || !targetYear) return;

    if (targetMonth === state.currentMonth && targetYear === state.currentYear) {
      return;
    }

    const oldMonth = state.currentMonth || 10;
    const oldYear = state.currentYear || 2026;
    const pad2 = (n) => String(n).padStart(2, '0');

    // 1. Tự động sao lưu tháng cũ nếu có ca trực đã xếp (theo yêu cầu của Tris)
    if (autoBackup && state.monthSchedule && state.monthSchedule.weeks && state.monthSchedule.weeks.length > 0) {
      const backupName = `Bản Chấm Công & Tự Động Sao Lưu Tháng ${pad2(oldMonth)}/${oldYear} (Chuyển kỳ)`;
      try {
        createWebBackup(backupName);
        renderWebBackupsTable();
        showToast(`📦 ĐÃ TỰ ĐỘNG SAO LƯU THÁNG ${pad2(oldMonth)}/${oldYear} VÀO BẢN SAO LƯU WEB & ĐÁM MÂY!`, 'info', 3500);
      } catch (bkErr) {
        console.warn('Lỗi tự động sao lưu khi chuyển tháng:', bkErr);
      }
    }

    // Lưu lịch của tháng cũ vào kho lưu trữ allMonthSchedules
    let allMonths = {};
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ALL_MONTHS);
      if (raw) allMonths = JSON.parse(raw) || {};
    } catch (e) {
      allMonths = {};
    }

    if (state.monthSchedule) {
      allMonths[`${oldYear}-${pad2(oldMonth)}`] = state.monthSchedule;
      try {
        localStorage.setItem(STORAGE_KEYS.ALL_MONTHS, JSON.stringify(allMonths));
        mirrorToIndexedDb(STORAGE_KEYS.ALL_MONTHS);
      } catch (e) {
        // ⚠️ TRƯỚC ĐÂY `catch (e) {}` — lỗi hết dung lượng bị nuốt hoàn toàn.
        // Người dùng thấy thông báo "Đã chuyển sang Tháng X" trong khi lịch
        // tháng cũ đã bị mất vĩnh viễn, không có cảnh báo nào.
        // Mỗi monthSchedule ~108KB; 24 tháng = 2.5MB, 36 tháng = 3.8MB,
        // vượt quota 5MB kèm 6 bản sao lưu web.
        // Thử lại sau khi cắt bớt các tháng cũ nhất (xem MAX_MONTH_ARCHIVE).
        const trimmed = trimMonthArchive(allMonths, `${oldYear}-${pad2(oldMonth)}`);
        try {
          localStorage.setItem(STORAGE_KEYS.ALL_MONTHS, JSON.stringify(trimmed));
          mirrorToIndexedDb(STORAGE_KEYS.ALL_MONTHS);
          showToast(`⚠️ Bộ nhớ đã đầy — đã tự động dọn lịch sử, chỉ giữ ${MAX_MONTH_ARCHIVE} tháng gần nhất (đã lưu lịch tháng ${pad2(oldMonth)}/${oldYear}).`, 'warning', 7000);
        } catch (e2) {
          showToast(`⚠️ BỘ NHỚ TRÌNH DUYỆT ĐÃ ĐẦY — không lưu được lịch tháng ${pad2(oldMonth)}/${oldYear} vào lịch sử. Hãy xoá bớt Sao Lưu cũ trong Trung Tâm Sao Lưu.`, 'error', 9000);
          console.error('[Admin] Không lưu được kho lịch tháng:', e2);
        }
      }
    }

    // 2. Chuyển sang tháng mới
    state.currentMonth = targetMonth;
    state.currentYear = targetYear;
    try {
      // Nguồn sự thật DUY NHẤT cho tháng đang áp dụng.
      // Trước đây còn ghi thêm 2 key legacy (ts_scheduler_active_month/_year)
      // chỉ để admin.js tự đọc lại — nhưng student.js KHÔNG đọc chúng, dẫn tới
      // hai nguồn sự thật song song dễ lệch nhau. Đã gỡ hoàn toàn.
      localStorage.setItem(STORAGE_KEYS.ACTIVE_MONTH, JSON.stringify({ month: targetMonth, year: targetYear }));
    } catch (e) {
      console.warn('[Admin] Không lưu được tháng đang áp dụng:', e);
    }

    // 2b. Sang tháng mới → xoá ca rảnh cũ, mọi CTV đăng ký lại từ đầu.
    // Quay lại xem tháng đã có lịch thì KHÔNG xoá (khoá tháng khớp).
    const availabilityReset = resetAvailabilityIfNewMonth(targetMonth, targetYear);
    if (availabilityReset.error) {
      state.currentMonth = oldMonth;
      state.currentYear = oldYear;
      localStorage.setItem(STORAGE_KEYS.ACTIVE_MONTH, JSON.stringify({ month: oldMonth, year: oldYear }));
      updateMonthNavigatorUI();
      return false;
    }

    // 3. Khôi phục lịch tháng mới nếu đã lưu trước đó, hoặc tự động phân bổ lịch cho tháng mới
    const targetKey = `${targetYear}-${pad2(targetMonth)}`;

    // C1 (#16): localStorage không còn tháng này (bị xoá / hết dung lượng)?
    // Thử bản mirror trong IndexedDB trước khi chấp nhận xếp lại từ đầu.
    let restoredFromIndexedDb = false;
    if (!allMonths[targetKey] && window.TvtsStore
      && typeof window.TvtsStore.getMonthSchedule === 'function') {
      try {
        const fromIdb = await window.TvtsStore.getMonthSchedule(targetMonth, targetYear);
        if (fromIdb && Array.isArray(fromIdb.weeks) && (fromIdb.weeks.length > 0 || fromIdb.monthSnapshot)) {
          allMonths[targetKey] = fromIdb;
          restoredFromIndexedDb = true;
        }
      } catch (e) {
        // Không có mirror cũng không sao, nhưng phải ghi log để không "nuốt" lỗi.
        console.warn('[Admin] Không đọc được kho lịch từ IndexedDB:', e && e.message);
      }
    }

    // Tháng đích có thể đã được lưu theo quy tắc 4 tuần cũ: chuyển kỳ TRƯỚC
    // khi khôi phục, để không bao giờ vẽ một tháng 5 tuần bằng khung 4 tuần.
    let targetWasMigrated = false;
    try {
      // liveKey = tháng CŨ: lịch đang mở vẫn là của tháng cũ (đã cất ở trên),
      // còn state.currentMonth đã là tháng đích — lịch không mang month/year
      // không được bị chép sang tháng đích.
      const migrated = migrateStoredMonthsToCurrentCalendar({
        allMonths, liveKey: `${oldYear}-${pad2(oldMonth)}`
      });
      if (migrated.changed && migrated.allMonths) allMonths = migrated.allMonths;
      targetWasMigrated = migrationRebuiltMonth(migrated, targetMonth, targetYear);
    } catch (e) {
      console.warn('[Admin] Không chuyển được lịch tháng đích sang quy tắc 5 tuần:', e);
    }

    const brandNewMonth = !allMonths[targetKey];
    if (allMonths[targetKey]) {
      state.monthSchedule = allMonths[targetKey];
      state.twoWeekSchedule = allMonths[targetKey];
      const weekIdx = clampWeekNumber(state.viewWeek, (state.monthSchedule.weeks || []).length) - 1;
      state.viewWeek = weekIdx + 1;
      state.currentSchedule = state.monthSchedule.weeks?.[weekIdx] || state.monthSchedule.week1 || state.monthSchedule;
      // Khung chuyển kỳ chỉ có weeks rỗng -> bù ô trống rồi áp lại các ca gán
      // tay đã được dời theo ngày thật. Xét cả khung đã chuyển kỳ từ TRƯỚC
      // (lúc tháng này chưa mở), không chỉ khung vừa dựng trong lần gọi này.
      if (targetWasMigrated || monthScheduleNeedsBlankSlots(state.monthSchedule)) {
        ensureBlankMonthSchedule();
        try {
          reapplyManualSlots(state.monthSchedule);
        } catch (e) {
          console.warn('[Admin] Không áp lại được sổ tay gán ca sau khi chuyển kỳ 5 tuần:', e);
        }
      }
      saveSchedule(true);
      if (restoredFromIndexedDb) {
        showToast(
          `♻️ Đã khôi phục lịch Tháng ${pad2(targetMonth)}/${targetYear} từ bộ nhớ trình duyệt (IndexedDB).`,
          'info',
          6000
        );
      }
    } else {
      runFullSchedule();
    }

    // 4. Cập nhật giao diện
    const monthLabelForReset = `${pad2(targetMonth)}/${targetYear}`;
    if (availabilityReset.reset && availabilityReset.cleared > 0) {
      // Xoá ca rảnh phải nói rõ: người dùng cần biết vì sao mọi đăng ký biến mất.
      showToast(
        `🔄 Đã mở đăng ký ca rảnh cho tháng ${monthLabelForReset}: xoá ca rảnh cũ của ${availabilityReset.cleared} CTV. `
        + 'Các bạn cần tick lại ca rảnh cho tháng này.',
        'info', 6000
      );
    }

    updateMonthNavigatorUI();
    renderAll();

    // 5. Đồng bộ lên Firebase Cloud (chỉ khi Cloud đang bật)
    if (canAutoPushToCloud()) {
      pushCloudWithWarning();
    }

    const monthLabel = (targetMonth === 1 && targetYear === 2027) ? 'Tháng 01/2027 (Kỳ 13)' : `Tháng ${pad2(targetMonth)}/${targetYear}`;
    showToast(`📅 Đã chuyển sang ${monthLabel}! Bảng phân công đã được cập nhật ngày tháng tương ứng.`, 'success', 4000);
    auditLog('MONTH_SWITCH',
      `Chuyển kỳ trực sang ${pad2(targetMonth)}/${targetYear}`
      + (availabilityReset.reset ? ` — reset ca rảnh của ${availabilityReset.cleared} CTV` : ''));

    // Tháng hoàn toàn mới: mở ngay bảng chọn 1/2 người/ca để cán bộ quyết định
    // trước khi nhập liệu. Nếu bỏ qua, mức mặc định (2 người/ca) vẫn được giữ.
    if (brandNewMonth) {
      setTimeout(() => {
        if (state.currentMonth === targetMonth && state.currentYear === targetYear) {
          openShiftCapacityModal(targetMonth, targetYear, { isNewMonth: true });
        }
      }, 350);
    }
  }

  function goToNextMonth() {
    let nextMonth = (state.currentMonth || 10) + 1;
    let nextYear = state.currentYear || 2026;
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    switchAdminMonth(nextMonth, nextYear, true);
  }

  function goToPrevMonth() {
    let prevMonth = (state.currentMonth || 10) - 1;
    let prevYear = state.currentYear || 2026;
    if (prevMonth < 1) {
      prevMonth = 12;
      prevYear -= 1;
    }
    switchAdminMonth(prevMonth, prevYear, true);
  }

  function bindMonthNavigatorEvents() {
    elements.btnPrevMonth?.addEventListener('click', goToPrevMonth);
    elements.btnNextMonth?.addEventListener('click', goToNextMonth);
    elements.selectQuickMonth?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val) {
        const parts = val.split('-');
        if (parts.length === 2) {
          const y = parseInt(parts[0], 10);
          const m = parseInt(parts[1], 10);
          switchAdminMonth(m, y, true);
        }
      }
    });
  }


// ------------------------------------------------------------------
  // XÁC NHẬN 2 BƯỚC cho thao tác xóa sạch dữ liệu
  //
  // confirm() của trình duyệt chỉ có 1 bước: bấm nhầm là mất luôn cả bảng
  // phân công 4 tuần hoặc cả 58 CTV — mà mất thì chỉ khôi phục được từ bản
  // sao lưu trên web, tốn công nhập lại tay. Bước 2 bắt gõ đúng từ khoá
  // để người dùng phải đọc và xác nhận đúng ý mình.
  //
  // Dùng lại class CSS sẵn có (.modal-overlay + .active, .btn-danger-outline,
  // .form-input) nên không phải thêm dòng CSS nào. Ẩn/hiện bằng CẢ thuộc
  // tính `hidden` lẫn class `active` để không phụ thuộc giá trị display mặc
  // định của .modal-overlay.
  // ------------------------------------------------------------------
  let dangerConfirmResolver = null;

  const ensureDangerConfirmModal = () => {
    const existing = document.getElementById('danger-confirm-overlay');
    if (existing) return existing;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'danger-confirm-overlay';
    // H4 (bước A4): bộ thuộc tính a11y phải nằm trên CHÍNH thẻ mang class
    // modal-overlay — js/a11y_modal.js theo dõi thẻ đó và trình đọc màn hình
    // cũng công bố hộp thoại theo thẻ đó. Trước đây bốn thuộc tính nằm ở
    // .modal-box bên trong, nên vỏ ngoài không phải hộp thoại với ai cả.
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('tabindex', '-1');
    overlay.setAttribute('aria-labelledby', 'danger-confirm-title');
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="modal-box">
        <div class="modal-header">
          <h3 class="modal-title" id="danger-confirm-title"></h3>
        </div>
        <div class="modal-body">
          <p id="danger-confirm-msg" class="danger-confirm-msg"></p>
          <ul id="danger-confirm-list" class="danger-confirm-list"></ul>
          <label for="danger-confirm-input" id="danger-confirm-hint" class="danger-confirm-hint"></label>
          <input type="text" id="danger-confirm-input" class="form-input"
                 autocomplete="off" autocapitalize="characters" spellcheck="false">
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" id="danger-confirm-cancel">Huỷ bỏ</button>
          <button type="button" class="btn btn-danger-outline" id="danger-confirm-ok" disabled></button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const input = overlay.querySelector('#danger-confirm-input');
    const okBtn = overlay.querySelector('#danger-confirm-ok');
    input.addEventListener('input', () => {
      const want = (overlay.dataset.keyword || '').toUpperCase();
      okBtn.disabled = input.value.trim().toUpperCase() !== want;
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !okBtn.disabled) { e.preventDefault(); closeDangerConfirm(true); }
      if (e.key === 'Escape') { e.preventDefault(); closeDangerConfirm(false); }
    });
    okBtn.addEventListener('click', () => closeDangerConfirm(true));
    overlay.querySelector('#danger-confirm-cancel').addEventListener('click', () => closeDangerConfirm(false));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeDangerConfirm(false); });
    return overlay;
  };

  function closeDangerConfirm(accepted) {
    const resolver = dangerConfirmResolver;
    dangerConfirmResolver = null;
    const overlay = document.getElementById('danger-confirm-overlay');
    if (overlay) {
      overlay.hidden = true;
      overlay.classList.remove('active');
      overlay.querySelector('#danger-confirm-input').value = '';
      overlay.querySelector('#danger-confirm-ok').disabled = true;
    }
    if (typeof resolver === 'function') resolver(!!accepted);
  }

  // Trả về Promise<boolean>: true = đã gõ đúng từ khoá và bấm nút xác nhận.
  const confirmDangerAction = ({ title, message, losses = [], keyword, confirmLabel }) => {
    // Còn một hộp thoại nào đang mở dở -> coi như huỷ, tránh mất resolver.
    if (dangerConfirmResolver) closeDangerConfirm(false);

    // Môi trường không dựng được DOM thật (unit test dùng mock DOM thiếu
    // querySelector/dataset, hoặc trình duyệt quá cũ): lùi về confirm() gốc để
    // thao tác vẫn chạy được, thay vì treo vô hạn ở một Promise không ai giải.
    const fallBackToNativeConfirm = (err) => {
      console.warn('[confirmDangerAction] Không dựng được hộp thoại, dùng confirm():', err);
      try {
        const bad = document.getElementById('danger-confirm-overlay');
        if (bad && bad.parentElement) bad.parentElement.removeChild(bad);
      } catch (_) { /* không dọn được thì kệ */ }
      return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    };

    let overlay;
    try {
      overlay = ensureDangerConfirmModal();
      if (!overlay.dataset || typeof overlay.querySelector !== 'function') {
        throw new Error('overlay không có dataset/querySelector');
      }
    } catch (err) {
      return fallBackToNativeConfirm(err);
    }

    try {
      overlay.dataset.keyword = keyword;
      overlay.querySelector('#danger-confirm-title').textContent = title;
      overlay.querySelector('#danger-confirm-msg').textContent = message;
      overlay.querySelector('#danger-confirm-hint').textContent = `Gõ đúng "${keyword}" để xác nhận:`;

      const list = overlay.querySelector('#danger-confirm-list');
      list.innerHTML = '';
      losses.forEach((text) => {
        const li = document.createElement('li');
        li.textContent = text;
        list.appendChild(li);
      });

      const okBtn = overlay.querySelector('#danger-confirm-ok');
      okBtn.textContent = confirmLabel;
      okBtn.disabled = true;
      const input = overlay.querySelector('#danger-confirm-input');
      input.value = '';
    } catch (err) {
      return fallBackToNativeConfirm(err);
    }

    overlay.hidden = false;
    overlay.classList.add('active');
    // KHÔNG dùng biến `input` ở đây: nó khai báo bên trong khối try nên không
    // có phạm vi ở ngoài -> ReferenceError. Truy lại qua overlay cho chắc.
    setTimeout(() => overlay.querySelector('#danger-confirm-input')?.focus(), 30);

    return new Promise((resolve) => { dangerConfirmResolver = resolve; });
  };

  // Đếm tổng số lượt ca rảnh đã đăng ký của một danh sách CTV (để hiện trong cảnh báo).
  const countRegisteredShifts = (list) => (list || []).reduce(
    (total, s) => total + Object.values(s.monthlyAvailableShifts || {})
      .reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0),
    0
  );

  /**
   * Đẩy Cloud có bước xác nhận khi guard phát hiện xung đột / thu nhỏ bất thường.
   * Chỉ force sau khi người dùng gõ từ khoá xác nhận; auto-push KHÔNG dùng hàm này.
   */
  async function pushCloudWithOverridePrompt() {
    if (!window.CloudSyncManager || typeof window.CloudSyncManager.pushToCloud !== 'function') {
      return { success: false, error: 'Cloud Sync chưa sẵn sàng.' };
    }
    let res = await window.CloudSyncManager.pushToCloud();
    if (!res || res.success || (!res.guard && !res.conflict)) return res;

    const details = [];
    if (res.conflict) {
      details.push('Cloud có thay đổi mới hơn từ thiết bị khác.');
    } else {
      details.push('Danh sách trên máy đang ít hơn bất thường so với Cloud.');
      if (Number.isFinite(res.localCount) && Number.isFinite(res.remoteCount)) {
        details.push(`CTV trên máy: ${res.localCount} — trên Cloud: ${res.remoteCount}.`);
      }
      if (Number.isFinite(res.localAdminCount)) {
        details.push(`Tài khoản cán bộ trên máy: ${res.localAdminCount} — trên Cloud: ${res.remoteAdminCount}.`);
      }
    }
    const ok = await confirmDangerAction({
      title: res.conflict ? 'Xung đột dữ liệu Cloud' : 'Cảnh báo an toàn dữ liệu',
      message: `${res.error || 'Cloud có dữ liệu khác với máy này.'}\n\nChỉ ghi đè nếu bạn đã kiểm tra và chắc chắn.`,
      losses: details,
      keyword: 'GHI DE CLOUD',
      confirmLabel: 'Ghi Đè Cloud'
    });
    if (!ok) return res;

    res = await window.CloudSyncManager.pushToCloud(null, { force: true });
    if (res && res.success) {
      auditLog('CLOUD_OVERWRITE', 'Người dùng xác nhận ghi đè Cloud sau cảnh báo an toàn dữ liệu');
    }
    return res;
  }

  function bindEvents() {
    bindMonthNavigatorEvents();
    elements.tabButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        switchTab(targetTab);
      });
    });

    elements.filterButtons.forEach(btn => {
      if (btn.hasAttribute('data-filter')) {
        btn.addEventListener('click', () => {
          elements.filterButtons.forEach(b => {
            if (b.hasAttribute('data-filter')) b.classList.remove('active');
          });
          btn.classList.add('active');
          state.roleFilter = btn.getAttribute('data-filter');
          renderStudentTable();
        });
      }
    });

    // Bộ chọn Tuần 1 -> Tuần N (Lịch 1 Tháng).
    // UỶ QUYỀN trên thẻ bọc: nút "Tuần 5" chỉ hiện ở tháng 5 tuần, và cách gắn
    // một-lần-cho-từng-nút cũ khiến mọi nút xuất hiện sau init thành nút chết.
    if (!weekSelectorBound) {
      const weekSelector = document.getElementById('admin-week-selector');
      if (weekSelector) {
        weekSelectorBound = true;
        weekSelector.addEventListener('click', (e) => {
          const btn = e.target.closest ? e.target.closest('.filter-btn') : null;
          if (!btn || !weekSelector.contains(btn)) return;
          switchAdminWeek(parseInt(btn.getAttribute('data-week'), 10) || 1);
        });
      }
    }

    elements.inputSearch?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value.trim().toLowerCase();
      renderStudentTable();
    });

    document.querySelectorAll('[data-registration-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.registrationFilter = btn.getAttribute('data-registration-filter');
        renderStudentTable();
      });
    });

    // Tự động phân bổ lịch
    elements.btnAutoSchedule?.addEventListener('click', () => {
      triggerAutoSchedule(true);
    });

    document.getElementById('admin-scheduling-mode')?.addEventListener('change', (e) => {
      const cfg = getMonthCapacity(state.currentMonth, state.currentYear);
      saveMonthCapacity(state.currentMonth, state.currentYear, {
        ...cfg, schedulingMode: e.target.value
      });
      updateShiftCapacityButtonLabel();
      showToast('Đã lưu chế độ cho tháng này. Bấm Tự động phân bổ lịch để áp dụng.', 'info');
    });

    document.getElementById('admin-group-priority')?.addEventListener('change', (e) => {
      const cfg = getMonthCapacity(state.currentMonth, state.currentYear);
      saveMonthCapacity(state.currentMonth, state.currentYear, {
        ...cfg, groupPriority: e.target.value
      });
      updateShiftCapacityButtonLabel();
      showToast('Đã lưu ưu tiên nhóm cho tháng này. Bấm Tự động phân bổ lịch để áp dụng.', 'info');
    });

    document.getElementById('admin-history-fairness')?.addEventListener('change', (e) => {
      const cfg = getMonthCapacity(state.currentMonth, state.currentYear);
      saveMonthCapacity(state.currentMonth, state.currentYear, {
        ...cfg, historyFairness: e.target.checked === true
      });
      updateShiftCapacityButtonLabel();
      showToast(
        e.target.checked === true
          ? 'Đã bật công bằng theo 3 tháng gần nhất cho tháng này. Bấm Tự động phân bổ lịch để áp dụng.'
          : 'Đã tắt công bằng theo 3 tháng gần nhất cho tháng này. Bấm Tự động phân bổ lịch để áp dụng.',
        'info'
      );
    });


    // Xóa bảng phân công ca trực (vẫn giữ nguyên danh sách sinh viên)
    elements.btnClearSchedule?.addEventListener('click', async () => {      if (!state.currentSchedule && !state.twoWeekSchedule && !state.monthSchedule) {
        showToast('Hiện tại chưa có bảng phân công nào để xóa!', 'info');
        return;
      }
      const weeks = state.monthSchedule?.weeks?.length || getCurrentWeekCount();
      const filled = (state.monthSchedule?.weeks || []).reduce(
        (total, w) => total + Object.values(w.scheduleTable || {})
          .filter((cell) => cell && cell.status === 'full').length,
        0
      );
      const accepted = await confirmDangerAction({
        title: 'Xóa toàn bộ bảng phân công ca trực',
        message: `Bảng phân công ${weeks} tuần sẽ bị xóa sạch. `
          + 'Muốn khôi phục thì phải xếp ca lại từ đầu — ca rảnh CTV đã đăng ký vẫn còn nguyên.',
        losses: [
          `${filled} ca đang có người trực sẽ trống`,
          'Bảng phân công của cả tháng (không chỉ tuần đang xem)',
          'Danh sách CTV và ca rảnh đã đăng ký: GIỮ NGUYÊN',
        ],
        keyword: 'XOA LICH',
        confirmLabel: 'Xóa bảng phân công',
      });
      if (!accepted) return;

      state.currentSchedule = null;
      state.twoWeekSchedule = null;
      state.monthSchedule = null;
      localStorage.removeItem(STORAGE_KEYS.SCHEDULE);
      localStorage.removeItem(STORAGE_KEYS.TWO_WEEK_SCHEDULE);
      localStorage.removeItem(STORAGE_KEYS.MONTH_SCHEDULE);
      saveSchedule();
      renderAll();
      if (typeof renderUteSheetPreview === 'function') {
        renderUteSheetPreview();
      }
      showToast(`Đã xóa sạch toàn bộ bảng phân công ${weeks} tuần! Danh sách sinh viên vẫn được giữ nguyên.`, 'success');
      auditLog('SHIFT_CLEAR', `Xoá toàn bộ bảng phân công ${weeks} tuần (${filled} ca đang có người)`);
    });

    // Xóa toàn bộ sinh viên và lịch trực
    const handleClearAllStudents = async () => {
      if (state.students.length === 0) {
        showToast('Danh sách sinh viên hiện đang trống!', 'info');
        return;
      }
      const totalShifts = countRegisteredShifts(state.students);
      const accepted = await confirmDangerAction({
        title: 'Xóa toàn bộ danh sách CTV',
        message: `Toàn bộ ${state.students.length} CTV sẽ bị xóa khỏi hệ thống. `
          + 'Sau khi xóa, không ai đăng nhập được vào Cổng Đăng Ký nữa.',
        losses: [
          `${state.students.length} hồ sơ CTV`,
          `${totalShifts} lượt ca rảnh đã đăng ký`,
          'Toàn bộ bảng phân công ca trực',
          'Các đề xuất đổi ca đang chờ duyệt',
        ],
        keyword: 'XOA SV',
        confirmLabel: `Xóa ${state.students.length} CTV`,
      });
      if (!accepted) return;

      state.students = [];
      state.currentSchedule = null;
      state.twoWeekSchedule = null;
      state.monthSchedule = null;
      localStorage.removeItem(STORAGE_KEYS.SCHEDULE);
      localStorage.removeItem(STORAGE_KEYS.TWO_WEEK_SCHEDULE);
      localStorage.removeItem(STORAGE_KEYS.MONTH_SCHEDULE);
      saveStudents();
      saveSchedule();
      renderAll();
      if (typeof renderUteSheetPreview === 'function') {
        renderUteSheetPreview();
      }
      showToast('Đã xóa toàn bộ danh sách sinh viên và làm trống hệ thống!', 'info');
      auditLog('STUDENT_DELETE', 'Xoá TOÀN BỘ danh sách CTV và bảng phân công');
    };

    elements.btnClearWeek?.addEventListener('click', clearCurrentWeekAssignments);
    elements.btnClearStudents?.addEventListener('click', handleClearAllStudents);
    elements.btnResetData?.addEventListener('click', handleClearAllStudents);

    elements.btnExportCsv?.addEventListener('click', exportScheduleToCsv);
    // In lịch — chụp bản sao lưu trước, chuyển sang toàn cảnh 4 tuần, rồi mới in.
    //
    // Trước đây nút này gọi thẳng window.print() nên chỉ in đúng tuần đang xem.
    // Nhưng 2 nút chuyển chế độ xem lại bị @media print ẩn đi, nên người dùng
    // không còn cách bấm "Toàn Cảnh 1 Tháng" rồi in — chỉ còn cách in 1 tuần.
    // Vì vậy chuyển chế độ phải nằm TRƯỚC khi in, ở đây.
    elements.btnPrintSchedule?.addEventListener('click', async () => {
      try {
        await createWebBackup('Trước khi in lịch');
      } catch (e) {
        console.warn('[Admin] Không chụp được bản sao lưu trước khi in:', e);
      }

      const masterBtn = elements.btnViewMasterMonth;
      if (masterBtn && !masterBtn.classList.contains('active')) {
        masterBtn.click();
        // Chờ render xong lưới cả tháng (4 HOẶC 5 tuần: tháng 5 tuần nhiều DOM
        // hơn ~25%). Đợi hai khung vẽ rồi mới tới mốc thời gian, để bản in
        // không bắt kịp lúc lưới còn đang dựng.
        await new Promise((r) => {
          const raf = typeof window.requestAnimationFrame === 'function'
            ? window.requestAnimationFrame.bind(window)
            : ((cb) => setTimeout(cb, 16));
          raf(() => raf(() => setTimeout(r, 450)));
        });
      }

      window.print();
    });

    // In RIÊNG bảng Thống Kê Số Ca.
    //
    // Nút "In Lịch (Cả Tháng)" ở trên in ra TỜ LỊCH PHÁT CHO SINH VIÊN (vì vậy
    // mới có quy tắc ẩn nhãn vai trò khi in, dòng 5-7 của css/style.css). Bảng
    // thống kê có họ tên + MSSV + số ca từng tuần của mọi CTV nên nó KHÔNG được
    // tự động đi kèm tờ lịch đó. Lớp `printing-stats` trên <body> là công tắc
    // duy nhất mở khối in của bảng (và tắt mọi phần còn lại của tab lịch), nên
    // bản in mặc định không đổi một trang nào.
    elements.btnPrintFairnessStats?.addEventListener('click', () => {
      const body = document.body;
      if (!body) return;
      body.classList.add('printing-stats');
      const cleanup = () => body.classList.remove('printing-stats');
      // afterprint không chạy ở mọi trình duyệt/kịch bản (huỷ hộp thoại in trên
      // một số bản WebKit), nên luôn có một lần dọn theo thời gian làm lưới an toàn.
      if (typeof window.addEventListener === 'function') {
        window.addEventListener('afterprint', cleanup, { once: true });
      }
      try {
        window.print();
      } finally {
        setTimeout(cleanup, 1000);
      }
    });

    // Mở modal xuất Excel / Google Sheets
    elements.btnOpenExcelModal?.addEventListener('click', () => {
      openExcelModal();
    });

    // Sao chép nhanh bảng để dán vào Google Sheets (Quick Copy 1-Click)
    elements.btnQuickCopySheet?.addEventListener('click', () => {
      copyUteSheetToClipboard(true);
    });

    // Đóng modal Excel
    elements.btnCloseExcelModal?.addEventListener('click', closeExcelModal);
    elements.excelModal?.addEventListener('click', (e) => {
      if (e.target === elements.excelModal) closeExcelModal();
    });

    // Thay đổi cấu hình ngày / phạm vi -> render lại preview bảng tính
    elements.exportStartDate?.addEventListener('change', onExportStartDateChange);
    elements.exportRangeSelect?.addEventListener('change', renderUteSheetPreview);

    // Các nút thao tác trong modal Excel
    elements.btnModalCopyClipboard?.addEventListener('click', () => copyUteSheetToClipboard(false));
    elements.btnModalDownloadXls?.addEventListener('click', downloadUteExcelFile);
    elements.btnModalDownloadCsv?.addEventListener('click', downloadUteCsvFile);
    elements.btnModalPrintSheet?.addEventListener('click', printUteSheet);

    elements.modalCloseBtn?.addEventListener('click', closeReassignModal);
    elements.modalCancelBtn?.addEventListener('click', closeReassignModal);
    elements.modalSaveBtn?.addEventListener('click', saveManualReassignment);
    elements.reassignModal?.addEventListener('click', (e) => {
      if (e.target === elements.reassignModal) closeReassignModal();
    });

    elements.btnOpenAddStudent?.addEventListener('click', openAddStudentModal);
    elements.btnCloseStudentModal?.addEventListener('click', closeStudentModal);
    elements.btnCancelStudentModal?.addEventListener('click', closeStudentModal);
    elements.adminStudentForm?.addEventListener('submit', handleSaveStudentForm);
    elements.studentModal?.addEventListener('click', (e) => {
      if (e.target === elements.studentModal) closeStudentModal();
    });

    // Bảng ca rảnh được DỰNG LẠI mỗi khi số tuần của tháng đổi (4 <-> 5), nên
    // mọi nút thao tác phải truy vấn ô tick NGAY LÚC BẤM. Bản cũ dùng ảnh chụp
    // elements.adminSlotCbs lấy một lần ở init: các ô của tuần 5 có trong DOM
    // nhưng không nút nào thấy, nên tick tuần 5 không bao giờ được lưu.
    elements.btnAdminQuickAll?.addEventListener('click', () => {
      setAllAdminSlotCheckboxes(true);
    });
    elements.btnAdminQuickClear?.addEventListener('click', () => {
      setAllAdminSlotCheckboxes(false);
    });
    elements.btnAdminModalClearShifts?.addEventListener('click', () => {
      setAllAdminSlotCheckboxes(false);
      showToast('Đã xóa tất cả ca chọn trong bảng (đưa về 0 ca). Bấm "Lưu Thông Tin" để hoàn tất.', 'info');
    });
    // Uỷ quyền trên thẻ bọc: ô tick của tuần vừa được dựng thêm vẫn cập nhật
    // được bộ đếm "T1..TN".
    document.getElementById('weekly-availability-editor')?.addEventListener('change', (e) => {
      const cb = e.target;
      if (cb && cb.classList && cb.classList.contains('admin-slot-cb')) {
        updateStudentModalShiftSummary();
      }
    });

    // Bulk Multi-Select Actions (Task 2)
    elements.cbStudentSelectAll?.addEventListener('change', (e) => {
      const isChecked = e.target.checked;
      document.querySelectorAll('.cb-student-row').forEach(cb => {
        cb.checked = isChecked;
      });
      updateBulkStudentActions();
    });

    elements.studentTableBody?.addEventListener('change', (e) => {
      if (e.target && e.target.classList.contains('cb-student-row')) {
        updateBulkStudentActions();
      }
    });

    // Duyệt / từ chối yêu cầu MSSV mới bằng data-attribute + event delegation.
    document.getElementById('pending-claim-box')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-claim-action]');
      if (!btn) return;
      handlePendingClaimAction(
        btn.getAttribute('data-claim-action'),
        btn.getAttribute('data-claim-mssv')
      );
    });

elements.btnBulkClearShifts?.addEventListener('click', async () => {
      const selectedIds = Array.from(document.querySelectorAll('.cb-student-row:checked')).map(cb => cb.dataset.id);
      if (selectedIds.length === 0) {
        showToast('Vui lòng chọn ít nhất 1 sinh viên!', 'warning');
        return;
      }
      const dcclrMany = await confirmDangerAction({
        title: 'Xóa ca rảnh của CTV đã chọn',
        message: `${selectedIds.length} CTV đã chọn sẽ bị xóa sạch toàn bộ ca rảnh, đưa về 0 ca.`,
        losses: [`Toàn bộ ca rảnh của ${selectedIds.length} CTV đã chọn`, 'Hồ sơ CTV: GIỮ NGUYÊN'],
        keyword: 'XOA CA RANH',
        confirmLabel: `Xóa ca rảnh của ${selectedIds.length} CTV`,
      });
      if (!dcclrMany) {
        return;
      }
      state.students.forEach(s => {
        if (selectedIds.includes(s.id)) {
          s.availableShifts = [];
          s.monthlyAvailableShifts = emptyWeeklyShapeForMonth();
          delete s.registeredWeekCount;
          s.updatedAt = Date.now();
        }
      });
      saveStudents();
      runFullSchedule();
      renderAll();
      showToast(`Đã xóa sạch ca rảnh của ${selectedIds.length} sinh viên!`, 'success');
      auditLog('STUDENT_CLEAR', `Xoá ca rảnh của ${selectedIds.length} CTV đã chọn`);
    });

elements.btnBulkDeleteStudents?.addEventListener('click', async () => {
      const selectedIds = Array.from(document.querySelectorAll('.cb-student-row:checked')).map(cb => cb.dataset.id);
      if (selectedIds.length === 0) {
        showToast('Vui lòng chọn ít nhất 1 sinh viên!', 'warning');
        return;
      }
      const dcdelMany = await confirmDangerAction({
        title: 'Xóa CTV đã chọn khỏi danh sách',
        message: `${selectedIds.length} CTV đã chọn sẽ bị xóa khỏi danh sách. Thao tác này không thể hoàn tác.`,
        losses: [`${selectedIds.length} hồ sơ CTV đã chọn`, 'Toàn bộ ca rảnh và lịch trực của họ'],
        keyword: 'XOA NTV',
        confirmLabel: `Xóa ${selectedIds.length} CTV`,
      });
      if (!dcdelMany) {
        return;
      }
      state.students = state.students.filter(s => !selectedIds.includes(s.id));
      saveStudents();
      runFullSchedule();
      renderAll();
      showToast(`Đã xóa ${selectedIds.length} sinh viên khỏi danh sách!`, 'success');
      auditLog('STUDENT_DELETE', `Xoá ${selectedIds.length} CTV đã chọn khỏi danh sách`);
    });

    elements.btnLoadUtePreset?.addEventListener('click', loadUtePresetStudents);

    // Hỗ trợ phím tắt Escape để đóng nhanh các modal quản trị (Task 3)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        // 1. Modal Cấp quyền & Đổi mật khẩu
        if (elements.userMgmtModal?.classList.contains('active')) {
          elements.userMgmtModal.classList.remove('active');
        }
        // 2. Modal Quản lý Đổi ca
        const swapModal = elements.modalManageSwaps || document.getElementById('modal-manage-swaps');
        if (swapModal && (swapModal.classList.contains('active') || swapModal.style.display === 'flex')) {
          closeSwapMgmtModal();
        }
        // 3. Modal Tinh chỉnh phân công ca trực
        if (elements.reassignModal?.classList.contains('active')) {
          closeReassignModal();
        }
        // 4. Modal Thêm / Sửa sinh viên
        if (elements.studentModal?.classList.contains('active')) {
          closeStudentModal();
        }
        // 5. Modal Bảng tính Excel / Google Sheets
        if (elements.excelModal?.classList.contains('active')) {
          closeExcelModal();
        }
        // 6. Modal Nhập Excel / CSV
        if (elements.importModal?.classList.contains('active')) {
          closeImportModal();
        }
        // 7. Modal Sao lưu & Phục hồi dữ liệu
        const backupModal = elements.modalBackupCenter || document.getElementById('modal-backup-center');
        if (backupModal && (backupModal.classList.contains('active') || backupModal.style.display === 'flex')) {
          closeBackupCenterModal();
        }
        // 8. Modal Nhật ký thao tác (#10)
        const auditModal = document.getElementById('modal-audit-log');
        if (auditModal && (auditModal.classList.contains('active') || auditModal.style.display === 'flex')) {
          closeAuditLogModal();
        }
      }
    });
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    elements.tabButtons.forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
    });
    elements.tabContents.forEach(content => {
      content.classList.toggle('active', content.id === tabId);
    });

    // Tab Sự Kiện: nạp dữ liệu mỗi khi mở để luôn thấy bản mới nhất
    if (tabId === 'tab-event-mgmt' && typeof window.renderEventsTable === 'function') {
      window.renderEventsTable();
    }
  }

  function triggerAutoSchedule(animate = true) {
    if (state.students.length === 0) {
      showToast('Chưa có CTV nào trong danh sách. Hãy nhập file CSV danh sách trước khi xếp ca.', 'warning');
      return;
    }

    if (animate && elements.btnAutoSchedule) {
      const originalText = elements.btnAutoSchedule.innerHTML;
      elements.btnAutoSchedule.innerHTML = '<span>⚡ Đang tối ưu thuật toán…</span>';
      elements.btnAutoSchedule.disabled = true;

      setTimeout(() => {
        runFullSchedule();
        elements.btnAutoSchedule.innerHTML = originalText;
        elements.btnAutoSchedule.disabled = false;
        renderAll();
        const mode = getMonthCapacity(state.currentMonth, state.currentYear).schedulingMode;
        const label = mode === 'random' ? 'ngẫu nhiên' : mode === 'new-first' ? 'ưu tiên người Mới' : 'tự động';
        const coverage = getMonthCoverage();
        const missingNew = mode === 'new-first' && coverage && coverage.missingNew.length > 0;
        const msg = coverage
          ? (mode === 'new-first'
            ? `${missingNew ? 'Chưa xếp đủ người Mới' : 'Đã xếp đủ người Mới'}: ${coverage.newAssignedCount}/${coverage.newRegisteredCount} người Mới đăng ký có ca. Tổng ${coverage.assignedRegisteredCount}/${coverage.registeredCount} CTV đăng ký có ca.`
            : `Đã xếp lịch ${label}: ${coverage.assignedRegisteredCount}/${coverage.registeredCount} CTV đăng ký có ca.`)
          : 'Đã hoàn tất phân bổ ca trực!';
        showToast(msg, missingNew ? 'warning' : 'success');
        auditLog('SCHEDULE_RUN', `Xếp lịch tự động cho ${state.students.length} CTV`);
      }, 350);
    } else {
      runFullSchedule();
      renderAll();
      auditLog('SCHEDULE_RUN', `Xếp lịch tự động cho ${state.students.length} CTV`);
    }
  }

  function renderAll() {
    renderSummary();
    renderScheduleCoverage();
    renderStudentTable();
    renderNeedsAction();
    updateMonthNavigatorUI();
    if (state.viewMode === 'master') {
      renderMasterMonthGrid();
    } else {
      renderTimetable();
    }
    renderFairness();
    updateStickyHeroStats();
    // Thông báo chuyển kỳ 4 -> 5 tuần chỉ hiện khi bảng điều khiển đã vẽ xong
    // (loadData chạy trước lúc có chỗ hiện toast).
    flushMigrationNotices();
  }

  function getMonthCoverage(schedule = state.monthSchedule) {
    if (!schedule || !Array.isArray(schedule.weeks)) return null;
    const key = `${schedule.year || state.currentYear}-${String(schedule.month || state.currentMonth).padStart(2, '0')}`;
    const sourceKey = readAvailabilityMonthKey();
    const historical = sourceKey && sourceKey !== key;
    const students = historical ? schedule.monthSnapshot?.students : state.students;
    if (!Array.isArray(students)) return null;
    const perWeek = students.map(() => schedule.weeks.map(() => 0));
    const byId = new Map(students.map((s, i) => [s.id, i]));
    const assigned = new Set();
    let basePlaces = 0;
    schedule.weeks.forEach((week, w) => {
      Object.values(week.scheduleTable || {}).forEach(slot => {
        if (!slot) return;
        // Ca đóng vì ngày lễ không phải một chỗ trực cần lấp.
        if (slot.capacity === 0 || slot.status === 'closed') return;
        basePlaces += slot.capacity === 1 ? 1 : 2;
        const ids = new Set([slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).map(m => m.id));
        ids.forEach(id => {
          assigned.add(id);
          if (byId.has(id)) perWeek[byId.get(id)][w]++;
        });
      });
    });
    const registered = students.filter(s => getRegisteredShiftCount(s) > 0);
    const news = registered.filter(s => s.role === 'new');
    const olds = registered.filter(s => s.role === 'old');
    const combinedStats = {};
    students.forEach((s, i) => {
      const counts = perWeek[i], total = counts.reduce((sum, n) => sum + n, 0);
      combinedStats[s.id] = {
        studentId: s.id, fullName: s.fullName, role: s.role, countsPerWeek: counts,
        // Bốn trường có tên giữ lại cho tương thích; `countsPerWeek` mới là
        // nguồn đúng cho mọi N. Thêm week5Count để tháng 5 tuần không bị
        // báo thiếu ở các chỗ còn đọc theo tên.
        week1Count: counts[0] || 0, week2Count: counts[1] || 0,
        week3Count: counts[2] || 0, week4Count: counts[3] || 0,
        week5Count: counts[4] || 0,
        totalTwoWeeks: (counts[0] || 0) + (counts[1] || 0), totalCount: total, totalMonthCount: total
      };
    });
    return {
      totalStudents: students.length, registeredCount: registered.length,
      assignedRegisteredCount: registered.filter(s => assigned.has(s.id)).length,
      uniqueAssignedCount: assigned.size, basePlaces, combinedStats,
      newRegisteredCount: news.length, newAssignedCount: news.filter(s => assigned.has(s.id)).length,
      oldRegisteredCount: olds.length, oldAssignedCount: olds.filter(s => assigned.has(s.id)).length,
      missingNew: news.filter(s => !assigned.has(s.id)),
      unassignedMembers: students.filter(s => !assigned.has(s.id))
    };
  }

  function renderScheduleCoverage() {
    const box = document.getElementById('schedule-coverage-summary');
    if (!box) return;
    const coverage = getMonthCoverage();
    box.hidden = !coverage;
    if (!coverage) return;
    const priority = getMonthCapacity(state.currentMonth, state.currentYear).schedulingMode === 'new-first';
    const missing = priority && coverage.missingNew.length > 0;
    box.innerHTML = `
      <strong>Kết quả phân bổ: ${coverage.assignedRegisteredCount}/${coverage.registeredCount} CTV đăng ký đã có ca</strong>
      <p style="margin:0.35rem 0;">Mới: <strong>${coverage.newAssignedCount}/${coverage.newRegisteredCount}</strong> · Cũ: <strong>${coverage.oldAssignedCount}/${coverage.oldRegisteredCount}</strong> người đăng ký đã có ca.</p>
      <p style="margin:0.35rem 0;">Tháng này có ${coverage.basePlaces} chỗ trực cơ bản cho ${coverage.registeredCount} người đăng ký.${coverage.registeredCount > coverage.basePlaces ? ' Số người đăng ký vượt số chỗ trực cơ bản.' : ''}</p>
      ${priority ? `<p style="margin:0.35rem 0;"><strong>${missing ? '⚠️ Chưa xếp đủ người Mới có đăng ký.' : '✓ Đã xếp đủ người Mới có đăng ký.'}</strong> Người Cũ chỉ nhận chỗ còn lại và có thể chưa có ca.</p>` : ''}
      ${missing ? `<p style="margin:0.35rem 0;">Cần xử lý: ${coverage.missingNew.map(s => `${escapeHtml(s.fullName)} (${escapeHtml(s.studentId)})`).join(', ')}. Kiểm tra ca rảnh, các ô đang gán tay hoặc tăng số người/ca; hệ thống không xếp ngoài ca đã đăng ký.</p>` : ''}`;
  }

  function renderSummary() {
    const total = state.students.length;
    const oldStudents = state.students.filter(s => s.role === 'old').length;
    const newStudents = state.students.filter(s => s.role === 'new').length;

    if (elements.totalStudentsCount) elements.totalStudentsCount.textContent = total;
    if (elements.oldStudentsCount) elements.oldStudentsCount.textContent = oldStudents;
    if (elements.newStudentsCount) elements.newStudentsCount.textContent = newStudents;
    if (elements.availabilityShiftsCount) {
      elements.availabilityShiftsCount.textContent = countRegisteredShifts(state.students);
    }
    if (elements.badgeAdminStudentCount) elements.badgeAdminStudentCount.textContent = total;

    if (elements.filledShiftsCount) {
      if (state.monthSchedule?.weeks) {
        let totalFull = 0;
        state.monthSchedule.weeks.forEach(w => {
          totalFull += w.summary?.fullShifts || 0;
        });
        // Mẫu số = số tuần THẬT × 10 ca. Ghim 40 thì tháng 5 tuần đủ người
        // hiện "50/40 ca".
        elements.filledShiftsCount.textContent = `${totalFull}/${getMonthShiftTotal()} ca`;
      } else {
        const fullShifts = state.currentSchedule?.summary?.fullShifts || 0;
        elements.filledShiftsCount.textContent = `${fullShifts}/10 ca`;
      }
    }
  }

  function updateBulkStudentActions() {
    const rowCheckboxes = document.querySelectorAll('.cb-student-row');
    const checkedBoxes = document.querySelectorAll('.cb-student-row:checked');
    const count = checkedBoxes.length;
    const bulkBar = elements.bulkStudentActions || document.getElementById('bulk-student-actions');
    const countEl = elements.bulkSelectedCount || document.getElementById('bulk-selected-count');
    const selectAllCb = elements.cbStudentSelectAll || document.getElementById('cb-student-select-all');

    if (countEl) countEl.textContent = count;
    if (bulkBar) {
      bulkBar.style.display = count > 0 ? 'flex' : 'none';
    }
    // Hàng đang chọn được đánh dấu bằng class `is-selected` (bước A7). Ở dạng
    // THẺ (≤1023,98px) không còn hàng kẻ nào để mắt bám theo ô tích, nên chỉ
    // riêng ô tích đã chọn thì gần như không thấy. `tr:has(:checked)` là phần
    // tăng cường, class này mới là đường chính (D19).
    rowCheckboxes.forEach(cb => {
      const row = cb.closest('tr');
      if (row) row.classList.toggle('is-selected', cb.checked);
    });
    if (selectAllCb) {
      if (rowCheckboxes.length === 0) {
        selectAllCb.checked = false;
        selectAllCb.indeterminate = false;
      } else {
        selectAllCb.checked = count === rowCheckboxes.length;
        selectAllCb.indeterminate = count > 0 && count < rowCheckboxes.length;
      }
    }
  }

  /**
 * Khối "Cần xử lý": số liệu SỐNG thay vì checklist tĩnh.
 *
 * Trước đây khối này chỉ là hướng dẫn liên kết tới 3 chỗ khác. Người xếp ca
 * phải tự đi tìm xem ai chưa đăng ký, có bao nhiêu đề xuất đổi ca, cổng đóng
 * lúc nào — mỗi thứ một chỗ. Nay đếm thẳng ở đây.
 *
 * Ô nào không có gì để làm thì ẩn hẳn, không hiện số 0.
 */
/**
 * Những CTV có đăng ký ca rảnh nhưng THIẾU HẲN khoá tuần mà tháng này có.
 * Thuần: chỉ đọc danh sách truyền vào (mặc định state.students).
 *
 * @returns {{count: number, weeks: number[], names: string[]}}
 */
function findMissingWeekRegistrations(students, weekCount) {
  const n = Math.max(1, parseInt(weekCount, 10) || getCurrentWeekCount());
  const list = Array.isArray(students) ? students : (state.students || []);
  const missingWeeks = new Set();
  const names = [];
  list.forEach((s) => {
    if (!s) return;
    const weekly = s.monthlyAvailableShifts;
    if (!weekly || typeof weekly !== 'object') return;
    const hasAny = Object.values(weekly).some(v => Array.isArray(v) && v.length > 0);
    if (!hasAny) return; // chưa đăng ký gì — thuộc mục 1, không phải mục này
    // Biểu mẫu của người gửi có BAO NHIÊU tuần. Vì sao không chỉ xem khoá:
    // cloud_sync bồi mọi tuần thiếu thành [] (D3 "thiếu khoá = 0 ca"), nên sau
    // một vòng qua Cloud bản ghi luôn đủ {1..N} và sự VẮNG khoá không còn nói
    // được gì — cảnh báo này sẽ im lặng với mọi đăng ký đi đường Cloud, tức là
    // với đúng con đường bình thường của sinh viên. Dấu registeredWeekCount do
    // cloud_sync đóng vào giữ lại số tuần THẬT của biểu mẫu đã gửi.
    const declared = parseInt(s.registeredWeekCount, 10);
    const formWeeks = (Number.isFinite(declared) && declared > 0) ? declared : n;
    // Tuần ngoài biểu mẫu chỉ bị coi là thiếu khi nó THẬT SỰ trống: đã có ca
    // trong tuần đó (admin tick bù, nhập lại file đủ tuần) thì người này đã
    // đăng ký tuần đó, dù dấu số tuần còn là của một lần gửi cũ.
    let missing = false;
    for (let w = 1; w <= n; w++) {
      const hasKey = Object.prototype.hasOwnProperty.call(weekly, w)
        || Object.prototype.hasOwnProperty.call(weekly, String(w));
      const filled = hasKey && Array.isArray(weekly[w]) && weekly[w].length > 0;
      if (!hasKey || (w > formWeeks && !filled)) { missing = true; missingWeeks.add(w); }
    }
    if (missing) names.push(String(s.fullName || s.studentId || ''));
  });
  return { count: names.length, weeks: [...missingWeeks].sort((a, b) => a - b), names };
}

/** Câu cảnh báo cho mục "đăng ký thiếu tuần" ('' = không có việc gì). */
function describeMissingWeekRegistrations() {
  const weekCount = getCurrentWeekCount();
  const found = findMissingWeekRegistrations(state.students, weekCount);
  if (found.count === 0) return '';
  const weekLabel = found.weeks.map(w => `Tuần ${w}`).join(', ');
  const sample = found.names.slice(0, 3).join(', ');
  const more = found.count > 3 ? ` và ${found.count - 3} người nữa` : '';
  return `${found.count} CTV đăng ký thiếu ${weekLabel} của tháng ${weekCount} tuần `
    + `(${sample}${more}) — tuần đó đang bị tính là 0 ca rảnh`;
}

function renderNeedsAction() {
  const setItem = (id, text) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = text;
  };

  // 1. CTV chưa đăng ký ca rảnh nào — không xếp được ca cho họ.
  const total = state.students.length;
  const noShift = state.students.filter((s) => {
    const weekly = s.monthlyAvailableShifts
      && Object.values(s.monthlyAvailableShifts).some((arr) => Array.isArray(arr) && arr.length > 0);
    const flat = Array.isArray(s.availableShifts) && s.availableShifts.length > 0;
    return !weekly && !flat;
  }).length;
  if (total === 0) {
    setItem('need-count-no-shift', '');
  } else {
    setItem('need-count-no-shift', noShift > 0
      ? `${noShift}/${total} CTV chưa đăng ký ca rảnh nào`
      : `Tất cả ${total} CTV đã đăng ký ca rảnh`);
  }

  // 1b. CTV đăng ký THIẾU TUẦN so với số tuần của tháng (D3).
  //
  // Dữ liệu gửi theo mẫu 4 tuần vào một tháng 5 tuần không phải là lỗi "chưa
  // đăng ký": người đó có ca ở bốn tuần đầu nhưng tuần cuối bị đọc là 0 ca.
  // Đây là cảnh báo RIÊNG, nếu gộp vào mục 1 thì cán bộ không bao giờ biết.
  const missingWeekText = describeMissingWeekRegistrations();
  setItem('need-count-missing-week', missingWeekText);
  setElementHidden(document.getElementById('need-item-missing-week'), !missingWeekText);

  // 1c. Ca rảnh tháng chuyển kỳ không rõ theo lịch cũ hay mới — cán bộ chọn.
  const ambiguous = findAmbiguousLegacyAvailability();
  const ambiguousList = ambiguous ? ambiguous.list : [];
  const ambiguousText = ambiguousList.length > 0
    ? `${ambiguousList.length} CTV có ca rảnh tháng ${ambiguous.ctx.month}/${ambiguous.ctx.year} không rõ theo lịch nào (`
      + ambiguousList.slice(0, 3).map(s => String(s.fullName || s.studentId || '')).join(', ')
      + (ambiguousList.length > 3 ? ` và ${ambiguousList.length - 3} người nữa` : '') + ')'
    : '';
  setItem('need-count-legacy-availability', ambiguousText);
  setElementHidden(document.getElementById('need-item-legacy-availability'), !ambiguousText);
  [['btn-rekey-legacy-availability', 'remap'], ['btn-keep-legacy-availability', 'keep']].forEach(([id, mode]) => {
    const btn = document.getElementById(id);
    if (!btn || btn.__tvtsLegacyBound) return;
    btn.__tvtsLegacyBound = true;
    btn.addEventListener('click', () => resolveAmbiguousLegacyAvailability(mode));
  });

  // 2. Đề xuất đổi ca chờ duyệt — đọc cùng nguồn với updateSwapCountBadges().
  let pending = 0;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) pending = list.filter((r) => r.status === 'pending').length;
    }
  } catch (e) { pending = 0; }
  setItem('need-count-swap-pending', pending > 0 ? `${pending} đề xuất đổi ca chờ duyệt` : '');

  // 3. Cổng đăng ký đóng lúc nào — và bên nào đang hoạt động.
  //
  // Công bố lịch KHOÁ phần đăng ký ca rảnh, nên khi đã công bố thì giờ đóng cổng
  // không còn là thông tin đáng nói: điều admin cần thấy là "đang khoá đăng ký".
  const cfg = state.regConfig || {};
  if (cfg.publishSchedule === true) {
    setItem('need-reg-deadline-text',
      'Lịch ĐÃ CÔNG BỐ → đăng ký ca rảnh đang KHOÁ (bỏ công bố để mở lại)');
  } else if (cfg.mode === 'always_open') {
    setItem('need-reg-deadline-text', 'Cổng đăng ký đang mở tự do · lịch đang tạm ẩn');
  } else if (cfg.mode === 'always_closed') {
    setItem('need-reg-deadline-text', 'Cổng đăng ký đang đóng');
  } else {
    const fmt = (v) => {
      if (!v) return '';
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) return String(v);
      return d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    };
    const open = fmt(cfg.startTime);
    const close = fmt(cfg.endTime);
    if (open && close) setItem('need-reg-deadline-text', `Cổng mở ${open} · đóng ${close}`);
    else if (close) setItem('need-reg-deadline-text', `Cổng đóng lúc ${close}`);
    else setItem('need-reg-deadline-text', 'Cổng đăng ký theo khung giờ đã đặt');
  }
}

function getRegisteredShiftCount(student) {
    if (!student) return 0;
    const monthly = student.monthlyAvailableShifts;
    if (monthly && typeof monthly === 'object') {
      return Object.values(monthly).reduce(
        (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
        0
      );
    }
    return Array.isArray(student.availableShifts) ? student.availableShifts.length : 0;
}

/**
 * Ca rảnh CTV đã đăng ký trong MỘT tuần cụ thể.
 *
 * availableShifts là hợp của cả 4 tuần, nên không được dùng nó để kết luận
 * "rảnh ca này" cho một tuần: người có T6_C ở tuần 2 vẫn bị coi là rảnh T6_C
 * ở tuần 1. Khi đã có monthlyAvailableShifts, dữ liệu tuần là nguồn sự thật;
 * tuần thiếu dữ liệu nghĩa là tuần đó không đăng ký.
 * Chỉ fallback sang availableShifts cho dữ liệu cũ chưa có cấu trúc tuần.
 */
function getDeclaredShiftsForWeek(student, weekNumber) {
  return window.SchedulerEngine.getAvailableShiftsForWeek(student, parseInt(weekNumber, 10) || 1);
}

/**
 * Thống kê số CTV đã đăng ký ca rảnh cho tháng đang mở.
 * Không đếm dữ liệu ca rảnh còn sót của tháng khác.
 */
function buildWeeklyAvailabilityEditor() {
  const host = document.getElementById('weekly-availability-editor');
  if (!host) return;
  // Dựng theo SỐ TUẦN của tháng đang mở (4 hoặc 5) và dựng LẠI khi con số đó
  // đổi. Bản cũ chốt cứng 4 thẻ và chặn bằng dataset.built nên tháng 5 tuần
  // không có chỗ tick tuần 5.
  // Bảng theo THÁNG ĐĂNG KÝ ca rảnh (thường trùng tháng đang xem).
  const editorMonth = getAvailabilityEditorMonth();
  const weekCount = editorMonth.weekCount;
  const calWeeks = editorMonth.calWeeks;
  // Khoá cache theo CHÍNH LỊCH của tháng, không chỉ số tuần: tiêu đề thẻ ghi
  // khoảng ngày và ô ngày lễ bị vô hiệu đều đổi theo tháng. Khoá cũ
  // String(weekCount) giữ nguyên ngày của 10/2026 cho mọi tháng 4 tuần, và giữ
  // ô 01/01 bị vô hiệu khi nhảy 12/2026 -> 04/2027 (cùng 5 tuần) nên Lưu âm
  // thầm bỏ ca T6 tuần 5 của tháng 4.
  const builtSig = [
    editorMonth.year, editorMonth.month, weekCount,
    calWeeks.slice(0, weekCount).map(w => (w && w.startFullDate) || '').join(',')
  ].join('|');
  if (host.dataset && host.dataset.built === builtSig) return;
  const weekList = [];
  for (let w = 1; w <= weekCount; w++) weekList.push(w);
  const days = [
    { key: 'T2', label: 'T2' }, { key: 'T3', label: 'T3' }, { key: 'T4', label: 'T4' },
    { key: 'T5', label: 'T5' }, { key: 'T6', label: 'T6' }
  ];
  const periods = [{ key: 'S', label: 'Sáng' }, { key: 'C', label: 'Chiều' }];
  // Bước A9: thẻ tuần và bảng ca lấy hình từ css/style.css (khối GĐ4b) thay cho
  // style inline. Hàng tiêu đề PHẢI giữ đúng chuỗi `Ca,T2,T3,T4,T5,T6` và id
  // `admin-cb-w*` — H18 / smoke.spec.js:160-172 đọc cả hai.
  const holidayLabel = getHolidayLabel();
  host.innerHTML = weekList.map(week => {
    const cal = calWeeks[week - 1] || null;
    const range = cal ? ` (${cal.startDateStr} - ${cal.endDateStr})` : '';
    const closed = getClosedShiftIds(cal);
    return `
    <div class="week-slot-card">
      <div class="week-slot-head">
        <strong class="week-slot-name">Tuần ${week}${range}</strong>
        <span id="admin-week-count-${week}" class="week-slot-count">0 ca</span>
      </div>
      <table class="matrix-table week-slot-table" aria-label="Ca rảnh tuần ${week}">
        <thead><tr><th>Ca</th>${days.map(d => `<th>${d.label}</th>`).join('')}</tr></thead>
        <tbody>
          ${periods.map(period => `
            <tr>
              <td>${period.label}</td>
              ${days.map(day => {
                const id = `${day.key}_${period.key}`;
                // Ngày lễ: ô tick bị VÔ HIỆU và ghi rõ "Nghỉ lễ" — không ai
                // đăng ký, không ai bị xếp vào ngày nghỉ.
                const isClosed = closed.indexOf(id) !== -1;
                const closedAttrs = isClosed
                  ? ` disabled aria-disabled="true" title="${holidayLabel}"`
                  : '';
                const closedNote = isClosed
                  ? `<span class="week-slot-holiday">${holidayLabel}</span>`
                  : '';
                return `<td class="${isClosed ? 'week-slot-cell--holiday' : ''}"><input type="checkbox" id="admin-cb-w${week}-${id}" class="admin-slot-cb" data-week="${week}" value="${id}" aria-label="Tuần ${week}, ${period.label} ${day.label}${isClosed ? ' — ' + holidayLabel : ''}"${closedAttrs}>${closedNote}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
  }).join('');
  if (host.dataset) host.dataset.built = builtSig;
  updateStudentModalShiftSummary();
}

function updateStudentModalShiftSummary() {
  const summary = document.getElementById('student-shift-summary');
  if (!summary) return;
  const checkboxes = getAdminSlotCheckboxes();
  // Khung đếm theo SỐ TUẦN thật, không phải 4 khoá cứng: bản cũ vẫn cộng tick
  // của tuần 5 vào `total` nhưng chip "N ca" của tuần đó không bao giờ đổi.
  const editorMonth = getAvailabilityEditorMonth();
  const weekCount = editorMonth.weekCount;
  const counts = {};
  for (let w = 1; w <= weekCount; w++) counts[w] = 0;
  let total = 0;
  checkboxes.forEach(cb => {
    // Ô vô hiệu (ngày nghỉ lễ) không phải một ca đăng ký được, nên không đếm:
    // nếu đếm, chip "Tuần 5 … 10 ca" và dòng "50 lượt ca" lại chỏi với 48 ca
    // thật của kỳ mà KPI và bộ xếp lịch đang báo.
    if (!cb.checked || cb.disabled) return;
    const week = parseInt(cb.dataset && cb.dataset.week, 10) || 1;
    counts[week] = (counts[week] || 0) + 1;
    total++;
  });
  const month = editorMonth.month;
  const year = editorMonth.year;
  // Ca rảnh của tháng đăng ký khác tháng đang xem thì phải nói rõ, để ai sửa
  // hồ sơ ở 11/2026 biết các ô tick là của 12/2026.
  const viewedNote = editorMonth.isViewed ? ''
    : ` (tháng đăng ký; đang xem ${String(state.currentMonth || 10).padStart(2, '0')}/${state.currentYear || 2026})`;
  summary.textContent = `Tháng ${String(month).padStart(2, '0')}/${year}: ${total} lượt ca đã đăng ký${viewedNote}`;
  Object.keys(counts).forEach(week => {
    const el = document.getElementById(`admin-week-count-${week}`);
    if (el) el.textContent = `${counts[week] || 0} ca`;
  });
}

function hasCurrentMonthAvailability() {
  const key = `${state.currentYear || 2026}-${String(state.currentMonth || 10).padStart(2, '0')}`;
  const storedMonth = readAvailabilityMonthKey();
  return !storedMonth || storedMonth === key;
}

function renderStudentRegistrationSummary() {
  const countEl = document.getElementById('student-reg-count');
  if (!countEl) return;

  const month = state.currentMonth || 10;
  const year = state.currentYear || 2026;
  const hasMonthData = hasCurrentMonthAvailability();
  const students = Array.isArray(state.students) ? state.students : [];

  let registered = 0;
  let totalShifts = 0;
  if (hasMonthData) {
    students.forEach(student => {
      const count = getRegisteredShiftCount(student);
      if (count > 0) registered++;
      totalShifts += count;
    });
  }

  const monthLabel = document.getElementById('student-reg-month-label');
  const totalEl = document.getElementById('student-reg-total');
  const shiftsEl = document.getElementById('student-reg-shifts');
  if (monthLabel) monthLabel.textContent = `${String(month).padStart(2, '0')}/${year}`;
  countEl.textContent = String(registered);
  if (totalEl) totalEl.textContent = String(students.length);
  const counts = { all: students.length, registered, unregistered: students.length - registered };
  const labels = { all: 'Tất cả', registered: 'Đã đăng ký ca', unregistered: 'Chưa đăng ký ca' };
  document.querySelectorAll('[data-registration-filter]').forEach(btn => {
    const filter = btn.getAttribute('data-registration-filter');
    btn.textContent = `${labels[filter]} (${counts[filter]})`;
    const active = state.registrationFilter === filter;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  if (shiftsEl) {
    shiftsEl.textContent = hasMonthData
      ? `Tổng lượt ca rảnh: ${totalShifts}`
      : 'Chưa có dữ liệu ca rảnh cho tháng này';
  }
}

function readPendingClaims() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLAIM_REQUESTS) || '[]');
    return Array.isArray(raw) ? raw.filter(c => c && c.mssv) : [];
  } catch (e) {
    return [];
  }
}

function writePendingClaims(list) {
  try {
    localStorage.setItem(STORAGE_KEYS.CLAIM_REQUESTS, JSON.stringify(list));
  } catch (e) { /* hết chỗ: bỏ qua, lần kéo sau sẽ có lại */ }
}

function renderPendingClaims() {
  const box = document.getElementById('pending-claim-box');
  if (!box) return;
  const currentKey = `${state.currentYear || 2026}-${String(state.currentMonth || 10).padStart(2, '0')}`;
  const claims = readPendingClaims().filter(
    claim => !claim.monthKey || claim.monthKey === currentKey
  );
  if (claims.length === 0) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  box.style.display = 'block';
  // Bước A10: chính #pending-claim-box nay là `.tonal-banner--warn` trong
  // admin.html, nên template chỉ dựng phần RUỘT. Bảy mã hex vàng/nâu viết
  // cứng (#fffbeb, #fcd34d, #fde68a, #92400e, #78350f, #a16207, #fff) biến
  // mất cùng lúc — chúng là lý do hộp này loé vàng ở chế độ tối.
  box.innerHTML = `
    <div class="modal-toolbar-row">
      <div class="tonal-banner-title">⏳ Yêu cầu MSSV mới chờ duyệt (${claims.length})</div>
      <div class="tonal-banner-note">Chỉ thêm vào danh sách sau khi cán bộ xác minh đúng người.</div>
    </div>
    <div class="claim-list">
      ${claims.map(claim => {
        const name = claim.fullName || 'Chưa có họ tên';
        const shiftCount = Array.isArray(claim.availableShifts) ? claim.availableShifts.length : 0;
        const month = claim.monthKey || 'không rõ tháng';
        return `
          <div class="claim-row">
            <div class="claim-row-main">
              <strong>${escapeHtml(name)}</strong>
              <span class="claim-row-meta"> · MSSV <code>${escapeHtml(claim.mssv)}</code> · ${escapeHtml(month)} · ${shiftCount} lượt ca</span>
              ${claim.submittedAt ? `<div class="claim-row-time">Gửi lúc ${escapeHtml(claim.submittedAt)}</div>` : ''}
            </div>
            <div class="claim-actions">
              <button type="button" class="btn btn-primary btn-sm" data-claim-action="approve" data-claim-mssv="${escapeHtml(claim.mssv)}">✓ Duyệt &amp; thêm CTV</button>
              <button type="button" class="btn btn-danger-outline btn-sm" data-claim-action="reject" data-claim-mssv="${escapeHtml(claim.mssv)}">Từ chối</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function approvePendingClaim(mssv) {
  const key = String(mssv || '');
  const claims = readPendingClaims();
  const claim = claims.find(c => String(c.mssv) === key);
  if (!claim) {
    showToast('Không tìm thấy yêu cầu MSSV này.', 'warning');
    return false;
  }
  const currentKey = `${state.currentYear || 2026}-${String(state.currentMonth || 10).padStart(2, '0')}`;
  if (claim.monthKey && claim.monthKey !== currentKey) {
    showToast(`Yêu cầu này thuộc ${claim.monthKey}, không phải tháng đang mở.`, 'warning');
    return false;
  }

  const existing = state.students.find(
    s => String(s.studentId || '').toLowerCase() === key.toLowerCase()
  );
  const shifts = claim.shifts && typeof claim.shifts === 'object'
    ? claim.shifts
    : { 1: [], 2: [], 3: [], 4: [] };
  const available = Array.isArray(claim.availableShifts) ? claim.availableShifts : [];
  // Số tuần của biểu mẫu đã gửi đi cùng chính lần gửi này (cloud_sync đóng
  // lên yêu cầu chờ duyệt); bỏ rơi nó thì mục "đăng ký thiếu tuần" mù với
  // mọi CTV được duyệt, còn giữ dấu cũ thì báo sai.
  const claimWeeks = parseInt(claim.registeredWeekCount, 10);
  if (existing) {
    existing.monthlyAvailableShifts = shifts;
    existing.availableShifts = available;
    if (claimWeeks > 0) existing.registeredWeekCount = claimWeeks;
    else delete existing.registeredWeekCount;
    existing.updatedAt = Date.now();
  } else {
    const added = {
      id: 'claim_' + Date.now(),
      studentId: key,
      fullName: claim.fullName || ('CTV ' + key),
      role: 'new',
      availableShifts: available,
      monthlyAvailableShifts: shifts,
      updatedAt: Date.now()
    };
    if (claimWeeks > 0) added.registeredWeekCount = claimWeeks;
    state.students.push(added);
  }
  writePendingClaims(claims.filter(c => String(c.mssv) !== key));
  saveStudents();
  renderAll();
  showToast(`Đã duyệt MSSV ${key} và thêm vào danh sách CTV.`, 'success', 6000);
  auditLog('STUDENT_ADD', `Duyệt MSSV mới ${key} từ yêu cầu đăng ký`);
  return true;
}

function rejectPendingClaim(mssv) {
  const key = String(mssv || '');
  let rejected = [];
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.CLAIM_REJECTED) || '[]');
    rejected = Array.isArray(raw) ? raw.map(String) : [];
  } catch (e) { rejected = []; }
  if (!rejected.includes(key)) rejected.push(key);
  try {
    localStorage.setItem(STORAGE_KEYS.CLAIM_REJECTED, JSON.stringify(rejected.slice(0, 500)));
  } catch (e) {}
  const claims = readPendingClaims();
  writePendingClaims(claims.filter(c => String(c.mssv) !== key));
  renderPendingClaims();
  showToast(`Đã từ chối yêu cầu MSSV ${key}.`, 'info', 5000);
  auditLog('STUDENT_DELETE', `Từ chối yêu cầu MSSV mới ${key}`);
  return true;
}

function handlePendingClaimAction(action, mssv) {
  if (action === 'approve') approvePendingClaim(mssv);
  else if (action === 'reject') rejectPendingClaim(mssv);
}

/**
 * Mảng tuần đang là nguồn sự thật cho mọi thống kê của tháng đang mở.
 * Tách riêng để bảng thống kê và computeMonthlyAssignedCounts() KHÔNG bao giờ
 * đếm trên hai tập dữ liệu khác nhau (tổng tháng phải bằng tổng các cột tuần).
 */
function getStatsSourceWeeks() {
  return (state.monthSchedule && Array.isArray(state.monthSchedule.weeks))
    ? state.monthSchedule.weeks
    : (state.currentSchedule ? [state.currentSchedule] : []);
}

/**
 * Đếm số ca được xếp của từng CTV, bóc theo TỪNG TUẦN.
 * Thuần (pure): chỉ đọc mảng `weeks` truyền vào, không đụng state hay DOM,
 * nên kiểm thử được trực tiếp ở Node.
 *
 * @param {Array} weeks Mảng tuần { weekNumber, scheduleTable }.
 * @returns {{weekNumbers: number[], byStudent: Object}}
 */
function computeWeeklyAssignedCounts(weeks) {
  const list = Array.isArray(weeks) ? weeks.filter(Boolean) : [];
  const weekNumbers = [];
  const byStudent = {};
  list.forEach((week, index) => {
    const num = Number(week.weekNumber) || (index + 1);
    if (!weekNumbers.includes(num)) weekNumbers.push(num);
    Object.values(week.scheduleTable || {}).forEach(slot => {
      if (!slot) return;
      // Set: một người đứng hai vị trí trong CÙNG một ca vẫn chỉ là 1 ca.
      const ids = new Set(
        [slot.oldMember, slot.newMember, slot.thirdMember]
          .filter(Boolean)
          .map(member => member.id)
          .filter(Boolean)
      );
      ids.forEach(id => {
        if (!byStudent[id]) byStudent[id] = {};
        byStudent[id][num] = (byStudent[id][num] || 0) + 1;
      });
    });
  });
  weekNumbers.sort((a, b) => a - b);
  return { weekNumbers, byStudent };
}

function computeMonthlyAssignedCounts() {
  const weekly = computeWeeklyAssignedCounts(getStatsSourceWeeks());
  const counts = {};
  Object.keys(weekly.byStudent).forEach(id => {
    counts[id] = Object.values(weekly.byStudent[id]).reduce((sum, n) => sum + n, 0);
  });
  return counts;
}

/**
 * Làm tròn tới 1 chữ số thập phân (yêu cầu "tối đa 1 số lẻ" của cột chênh lệch).
 *
 * Làm tròn NỬA RA XA SỐ 0, không dùng thẳng Math.round. Math.round đẩy mọi
 * nửa về phía +∞, nên -0,25 ra -0,2 còn +0,25 ra +0,3: cột chênh lệch in ra
 * hai số lệch nhau cho hai người lệch trung bình bằng nhau về hai phía.
 */
function roundToOneDecimal(value) {
  const n = Number(value);
  if (!isFinite(n)) return 0;
  const magnitude = Math.round(Math.abs(n) * 10) / 10;
  // + 0 để 0 âm (-0) không in ra "−0".
  return (n < 0 ? -magnitude : magnitude) + 0;
}

/**
 * Số có dấu, dùng dấu trừ thật (U+2212) và dấu phẩy thập phân kiểu Việt.
 * Ví dụ: 2 -> "+2", -1.5 -> "−1,5", 0 -> "0".
 */
function formatSignedCount(value) {
  const n = roundToOneDecimal(value);
  if (n === 0) return '0';
  const body = String(Math.abs(n)).replace('.', ',');
  return (n > 0 ? '+' : '−') + body;
}

/** Số thập phân kiểu Việt (dấu phẩy), bỏ phần ",0" vô nghĩa. */
function formatDecimalCount(value) {
  return String(roundToOneDecimal(value)).replace('.', ',');
}

/** Số tuần mặc định của một tháng khi chưa có lịch nào để đếm. */
const STATS_DEFAULT_WEEK_NUMBERS = [1, 2, 3, 4];

/**
 * Dựng toàn bộ dữ liệu cho bảng "Thống Kê Số Ca".
 * Thuần (pure): nhận danh sách CTV + mảng tuần, không đọc state, không đụng
 * DOM. Đây là chỗ duy nhất tính tổng / trung bình / chênh lệch nên bộ kiểm thử
 * khoá được công thức mà không cần dựng trang.
 *
 * @param {Array} students Danh sách CTV.
 * @param {Array} weeks Mảng tuần của tháng đang mở.
 * @param {Object} [options] { hasMonthData, countRegistered, weekNumbers }
 *   `weekNumbers` = số tuần mong đợi của tháng (do renderFairness truyền vào)
 *   dùng KHI chưa có lịch nào để đếm; có lịch thì dữ liệu là nguồn sự thật.
 * @returns {{weekNumbers: number[], rows: Array, totals: Object}}
 */
function buildFairnessStatsModel(students, weeks, options) {
  const opts = options || {};
  const countRegistered = typeof opts.countRegistered === 'function'
    ? opts.countRegistered
    : getRegisteredShiftCount;
  // Số ca đăng ký chỉ có nghĩa khi khoá tháng của ca rảnh khớp tháng đang xem.
  const hasMonthData = opts.hasMonthData !== false;
  const weekly = computeWeeklyAssignedCounts(weeks);
  const fallbackWeekNumbers = (Array.isArray(opts.weekNumbers) && opts.weekNumbers.length > 0)
    ? opts.weekNumbers.slice()
    : STATS_DEFAULT_WEEK_NUMBERS.slice();
  const weekNumbers = weekly.weekNumbers.length
    ? weekly.weekNumbers
    : fallbackWeekNumbers;

  const rows = (Array.isArray(students) ? students : []).filter(Boolean).map(student => {
    const perWeek = weekly.byStudent[student.id] || {};
    const weekCounts = weekNumbers.map(num => perWeek[num] || 0);
    const assigned = weekCounts.reduce((sum, n) => sum + n, 0);
    const registered = hasMonthData ? (countRegistered(student) || 0) : 0;
    return {
      id: student.id,
      fullName: String(student.fullName || ''),
      studentId: String(student.studentId || ''),
      role: student.role === 'old' ? 'old' : 'new',
      registered,
      assigned,
      weekCounts,
      // Có đăng ký ca rảnh mà chưa được xếp ca nào -> việc admin phải xử lý.
      unassigned: registered > 0 && assigned === 0,
      deviation: 0
    };
  });

  const totalAssigned = rows.reduce((sum, r) => sum + r.assigned, 0);
  const totalRegistered = rows.reduce((sum, r) => sum + r.registered, 0);
  // MỘT giá trị trung bình duy nhất cho CẢ dòng mô tả, hàng tổng và cột chênh
  // lệch. Nếu cột chênh lệch tính từ trung bình CHƯA làm tròn trong khi chữ in
  // ra là bản ĐÃ làm tròn, người đọc lấy "ca được xếp − trung bình" sẽ ra số
  // khác với số trong cột (5 ca / 4 người: trung bình in 1,3 mà cột ghi +1,8),
  // và tổng các chênh lệch không còn bằng 0.
  const shownAverage = roundToOneDecimal(rows.length ? totalAssigned / rows.length : 0);
  rows.forEach(row => {
    row.deviation = roundToOneDecimal(row.assigned - shownAverage);
  });

  return {
    weekNumbers,
    rows,
    totals: {
      people: rows.length,
      registered: totalRegistered,
      assigned: totalAssigned,
      weekCounts: weekNumbers.map((num, i) => rows.reduce((sum, r) => sum + r.weekCounts[i], 0)),
      averageAssigned: shownAverage,
      unassigned: rows.filter(r => r.unassigned).length
    }
  };
}

/**
 * Bộ so sánh TĂNG DẦN cho từng cột sắp xếp được.
 * Khoá nào không có ở đây thì không sắp xếp được (cột #, cột tuần).
 */
const FAIRNESS_SORT_COMPARATORS = {
  name: (a, b) => a.fullName.localeCompare(b.fullName, 'vi'),
  mssv: (a, b) => a.studentId.localeCompare(b.studentId, 'vi', { numeric: true }),
  // Cũ trước Mới, đúng thứ tự hai nhóm vẫn được nói tới trong trang quản trị.
  role: (a, b) => (a.role === 'old' ? 0 : 1) - (b.role === 'old' ? 0 : 1),
  registered: (a, b) => a.registered - b.registered,
  assigned: (a, b) => a.assigned - b.assigned,
  deviation: (a, b) => a.deviation - b.deviation
};

/**
 * Sắp xếp các hàng thống kê. Thuần và ỔN ĐỊNH: hai hàng bằng nhau giữ nguyên
 * thứ tự gốc (thứ tự mặc định = thứ tự truyền vào) kể cả khi đảo chiều.
 *
 * @param {Array} rows Hàng từ buildFairnessStatsModel().
 * @param {{key: string, dir: string}} [sort]
 * @returns {Array} Mảng MỚI, không sửa mảng gốc.
 */
function sortFairnessStatsRows(rows, sort) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  const key = sort && sort.key;
  const compare = key ? FAIRNESS_SORT_COMPARATORS[key] : null;
  if (!compare) return list;
  const dir = (sort && sort.dir === 'desc') ? -1 : 1;
  return list
    .map((row, index) => ({ row, index }))
    .sort((x, y) => {
      const diff = compare(x.row, y.row);
      // Mốc phụ KHÔNG nhân dir: nhờ vậy sắp xếp luôn ổn định.
      return diff !== 0 ? diff * dir : x.index - y.index;
    })
    .map(entry => entry.row);
}

function renderStudentTable() {
    renderStudentRegistrationSummary();
    renderPendingClaims();
    if (!elements.studentTableBody) return;

    let filtered = [...state.students];

    if (state.registrationFilter !== 'all') {
      const hasMonthData = hasCurrentMonthAvailability();
      filtered = filtered.filter(student => {
        const registered = hasMonthData && getRegisteredShiftCount(student) > 0;
        return state.registrationFilter === 'registered' ? registered : !registered;
      });
    }

    if (state.roleFilter !== 'all') {
      filtered = filtered.filter(s => s.role === state.roleFilter);
    }

    if (state.searchQuery) {
      filtered = filtered.filter(s => 
        s.fullName.toLowerCase().includes(state.searchQuery) ||
        s.studentId.toLowerCase().includes(state.searchQuery)
      );
    }

    if (filtered.length === 0) {
      // Phân biệt 2 nguyên nhân rất khác nhau:
      //  - Chưa nạp danh sách: cần import CSV. Đây là trạng thái bình thường
      //    sau khi gỡ danh sách mẫu 30 người.
      //  - Đã có danh sách nhưng bộ lọc không khớp.
      const rosterEmpty = !state.students || state.students.length === 0;
      elements.studentTableBody.innerHTML = rosterEmpty
        ? `
        <tr>
          <td colspan="7">
            <div class="empty-state">
              <div class="empty-state-icon">📥</div>
              <h3>Danh sách CTV chưa được nạp</h3>
              <p>Danh sách 58 CTV không nằm sẵn trong mã nguồn. Hãy nhập file CSV danh sách một lần — dữ liệu được lưu trong máy và đồng bộ đám mây.</p>
              <p class="empty-state-note">Định dạng CSV: <code>STT, Họ tên, MSSV, Email, Vai trò</code></p>
            </div>
          </td>
        </tr>
      `
        : `
        <tr>
          <td colspan="7">
            <div class="empty-state">
              <div class="empty-state-icon">🔍</div>
              <h3>Không tìm thấy CTV nào khớp bộ lọc</h3>
              <p>Danh sách có ${state.students.length} người nhưng không có ai khớp điều kiện lọc. Xoá bộ lọc hoặc thử từ khoá khác.</p>
            </div>
          </td>
        </tr>
      `;
      updateBulkStudentActions();
      return;
    }

    const assignedCounts = state.currentSchedule?.studentStats || {};
    const monthlyCounts = computeMonthlyAssignedCounts();
    const hasMonthSchedule = !!(state.monthSchedule && Array.isArray(state.monthSchedule.weeks));

    elements.studentTableBody.innerHTML = filtered.map((s, index) => {
      const currentAssigned = assignedCounts[s.id]?.assignedCount || 0;
      const monthlyAssigned = monthlyCounts[s.id] || 0;
      
      const shiftTags = (s.availableShifts || []).map(id => {
        const info = SHIFT_MAP[id];
        return info ? `<span class="shift-tag">${info.dayName} ${info.period}</span>` : '';
      }).join('');

      // `data-label` trên từng ô là thứ làm nên dạng THẺ ở ≤1023,98px (A7):
      // `thead` bị đẩy vào .sr-only nên mỗi ô phải tự mang lại tên cột của
      // mình qua `td[data-label]::before`. Trên desktop thuộc tính này không
      // hiển thị gì cả.
      return `
        <tr>
          <td class="cell-select" data-label="Chọn"><input type="checkbox" class="cb-student-row" data-id="${escapeHtml(s.id)}" aria-label="Chọn ${escapeHtml(s.fullName)}"></td>
          <td class="cell-stt" data-label="STT">#${index + 1}</td>
          <td data-label="Họ và Tên">
            <div class="cell-name">${escapeHtml(s.fullName)} <span class="badge ${s.role === 'old' ? 'badge-old' : 'badge-new'} student-role-badge" data-student-role="${s.role === 'old' ? 'old' : 'new'}">${s.role === 'old' ? 'Cũ' : 'Mới'}</span></div>
            <div class="cell-sub">${s.phone ? 'SĐT: ' + escapeHtml(s.phone) : 'Chưa có SĐT'}</div>
          </td>
          <td data-label="MSSV"><code class="cell-mssv">${escapeHtml(s.studentId)}</code></td>
          <td data-label="Ca Rảnh Đã Đăng Ký">
            <div class="shift-tag-list">${shiftTags}</div>
            <div class="cell-sub">
              Rảnh <strong>${s.availableShifts?.length || 0}</strong> ca
            </div>
          </td>
          <td data-label="Số Ca Trực">
            <strong class="cell-count">${hasMonthSchedule ? monthlyAssigned : currentAssigned}</strong>
            ${hasMonthSchedule ? 'ca tháng này' : 'ca tuần này'}
            ${hasMonthSchedule ? `<div class="cell-sub">Tuần này: ${currentAssigned} ca</div>` : ''}
          </td>
          <td class="col-actions" data-label="Thao Tác">
            <div class="cell-actions">
              <button class="btn btn-secondary btn-sm" onclick="window.adminEditStudent('${escapeHtml(s.id)}')" title="Sửa thông tin & ca rảnh">✏️ Sửa</button>
              <button class="btn btn-warning-outline btn-sm" onclick="window.adminClearStudentShifts('${escapeHtml(s.id)}')" title="Xóa toàn bộ ca rảnh của bạn này (về 0 ca)">🧹 Xóa ca</button>
              <button class="btn btn-danger-outline btn-sm btn-icon" onclick="window.adminDeleteStudent('${escapeHtml(s.id)}')" aria-label="Xóa CTV ${escapeHtml(s.fullName)}" title="Xóa CTV ${escapeHtml(s.fullName)}">🗑️</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    updateBulkStudentActions();
  }

  function renderTimetable() {
    if (!elements.timetableGrid) return;

    const schedule = state.currentSchedule?.scheduleTable || {};
    const days = [
      { key: 'T2', name: 'Thứ Hai', sub: 'Thứ 2' },
      { key: 'T3', name: 'Thứ Ba', sub: 'Thứ 3' },
      { key: 'T4', name: 'Thứ Tư', sub: 'Thứ 4' },
      { key: 'T5', name: 'Thứ Năm', sub: 'Thứ 5' },
      { key: 'T6', name: 'Thứ Sáu', sub: 'Thứ 6' }
    ];

    // Lịch đã lưu là nguồn sự thật cho chính nó (tháng chốt theo quy tắc cũ
    // phải giữ nguyên ngày của nó); chỉ khi chưa có mới tính lại theo lịch mới.
    const calendarWeeks = getActiveCalendarWeeks();

    const currentWeekIdx = clampWeekNumber(state.viewWeek, calendarWeeks.length || getCurrentWeekCount()) - 1;
    const activeWeekCalendar = calendarWeeks[currentWeekIdx] || null;
    const closedShiftIds = getClosedShiftIds(activeWeekCalendar);
    const holidayLabel = getHolidayLabel();

    let gridHtml = '';
    if (state.students.length === 0) {
      gridHtml += `
        <div style="grid-column: 1 / -1; background: #fff7ed; border: 1.5px dashed #f59e0b; border-radius: var(--radius-md); padding: 0.9rem 1rem; color: #9a3412; font-size: 0.85rem; line-height: 1.55;">
          ⚠️ <strong>Chưa có CTV nào trong danh sách</strong> nên chưa thể xếp ca.
          Hãy <button type="button" onclick="document.getElementById('btn-open-import-modal')?.click()" style="background:none;border:none;color:#c2410c;font-weight:800;text-decoration:underline;cursor:pointer;padding:0;">📥 Nhập CSV</button>
          hoặc đăng nhập Google trong <strong>☁️ Đồng Bộ Cloud</strong> để kéo danh sách 58 CTV.
        </div>
      `;
    }

    const weekRangeLabel = activeWeekCalendar ? ` (${activeWeekCalendar.startDateStr} - ${activeWeekCalendar.endDateStr})` : '';
    gridHtml += `
      <div class="grid-cell grid-header">
        <span class="day-name">Ca / Ngày</span>
        <span class="day-sub" style="font-size:0.75rem; color:var(--primary); font-weight:700;">Tuần ${state.viewWeek || 1}${weekRangeLabel}</span>
      </div>
    `;

    days.forEach(day => {
      const dayInfo = activeWeekCalendar?.days?.[day.key];
      const dateDisplay = dayInfo ? dayInfo.dateStr : '';
      const isHolidayDay = !!(dayInfo && dayInfo.holiday);
      const holidayNote = isHolidayDay
        ? `<span class="day-holiday-tag">${holidayLabel}${dayInfo.holidayName ? ' · ' + escapeHtml(dayInfo.holidayName) : ''}</span>`
        : '';
      gridHtml += `
        <div class="grid-cell grid-header${isHolidayDay ? ' is-holiday' : ''}">
          <span class="day-name">${day.name}</span>
          <span class="day-sub" style="font-weight:700; color:var(--primary); background:rgba(99,102,241,0.1); padding:2px 6px; border-radius:4px; margin-top:2px; display:inline-block;">📅 ${dateDisplay || day.sub}</span>
          ${holidayNote}
        </div>
      `;
    });

    // Sáng (07:30 - 11:30)
    gridHtml += `
      <div class="grid-cell period-cell">
        <span class="period-name">☀️ Sáng</span>
        <span class="period-time">07:30 - 11:30</span>
      </div>
    `;
    days.forEach(day => {
      const shiftId = `${day.key}_S`;
      const slot = schedule[shiftId];
      gridHtml += renderShiftSlotHtml(shiftId, slot, closedShiftIds);
    });

    // Chiều (13:00 - 16:30)
    gridHtml += `
      <div class="grid-cell period-cell">
        <span class="period-name">🌤️ Chiều</span>
        <span class="period-time">13:00 - 16:30</span>
      </div>
    `;
    days.forEach(day => {
      const shiftId = `${day.key}_C`;
      const slot = schedule[shiftId];
      gridHtml += renderShiftSlotHtml(shiftId, slot, closedShiftIds);
    });

    elements.timetableGrid.innerHTML = gridHtml;

  }

  function renderShiftSlotHtml(shiftId, slot, closedShiftIds) {
    return buildShiftSlotCardHtml(shiftId, slot, null, closedShiftIds);
  }

  /**
   * Ô ca của NGÀY NGHỈ LỄ: không ai được xếp, không bấm được, không tính công.
   * Vẽ riêng (không đi qua memberCard) nên không sinh thêm điểm bấm
   * adminOpenReassignModal — H25 đếm đúng số điểm bấm của một tháng thường.
   */
  function buildHolidayShiftCardHtml(shiftId) {
    const info = getShiftInfo(shiftId) || { dayName: shiftId, period: '' };
    const label = getHolidayLabel();
    return `
      <div class="grid-cell shift-duty-slot is-holiday" data-shift-id="${escapeHtml(shiftId)}" data-holiday="1">
        <div class="shift-slot-header">
          <span>${escapeHtml(info.dayName || '')}</span>
          <span class="shift-status-pill is-holiday">${label}</span>
        </div>
        <div class="duty-member-card duty-holiday-card">
          <div class="member-info">
            <span class="member-name">${label}</span>
            <span class="member-mssv">Không xếp ca, không tính công</span>
          </div>
        </div>
      </div>`;
  }

  function getSlotBaseCapacity(shiftId, slot) {
    const m = state.currentMonth || 10;
    const y = state.currentYear || 2026;
    const stored = readShiftCapacityMap()[`${y}-${String(m).padStart(2, '0')}`];
    if (stored && typeof stored === 'object') {
      return stored.peoplePerShift === 1 ? 1 : 2;
    }
    // Chưa có cấu hình tháng: tôn trọng capacity đã lưu của từng ô để
    // admin và cổng sinh viên không hiển thị lệch nhau.
    if (slot && slot.capacity === 1) return 1;
    if (slot && (slot.capacity === 2 || slot.capacity === 3)) return 2;
    return getMonthCapacity(m, y).peoplePerShift === 1 ? 1 : 2;
  }

  /**
   * Khi tháng đã có cấu hình 1/2 người/ca, đồng bộ capacity + trạng thái
   * của mọi ô theo cấu hình đó và tính lại summary. Tránh cảnh KPI/lưới/
   * cổng sinh viên mỗi nơi hiển thị một kiểu.
   */
  function normalizeConfiguredMonthCapacity(schedule) {
    if (!schedule || !Array.isArray(schedule.weeks)) return false;
    const m = parseInt(schedule.month, 10) || state.currentMonth || 10;
    const y = parseInt(schedule.year, 10) || state.currentYear || 2026;
    const stored = readShiftCapacityMap()[`${y}-${String(m).padStart(2, '0')}`];
    if (!stored || typeof stored !== 'object') return false;
    const capacity = stored.peoplePerShift === 1 ? 1 : 2;
    let changed = false;

    schedule.weeks.forEach(week => {
      if (!week || !week.scheduleTable) return;
      // Ngày lễ nằm ngoài cấu hình 1/2 người-ca: ca đóng luôn là sức chứa 0.
      const closedShiftIds = getClosedShiftIdsForWeekData(week, schedule);
      Object.keys(week.scheduleTable).forEach(shiftId => {
        const slot = week.scheduleTable[shiftId];
        if (!slot) return;
        if (closedShiftIds.indexOf(shiftId) !== -1) {
          if (slot.capacity !== 0 || slot.status !== 'closed') {
            slot.capacity = 0;
            slot.status = 'closed';
            changed = true;
          }
          return;
        }
        if (slot.capacity !== capacity) {
          slot.capacity = capacity;
          changed = true;
        }
        const status = capacity === 1
          ? (slot.oldMember ? 'full' : ([slot.newMember, slot.thirdMember].some(Boolean) ? 'partial' : 'empty'))
          : ((slot.oldMember && slot.newMember)
            ? 'full'
            : ((slot.oldMember || slot.newMember) ? 'partial' : 'empty'));
        if (slot.status !== status) {
          slot.status = status;
          changed = true;
        }
      });
      try { recomputeWeekStats(week, schedule); } catch (e) {}
    });
    return changed;
  }

  /**
   * Vẽ ô ca: mức nền theo tháng (1/2 người) + tối đa 3 người.
   * Người nền do auto xếp; người thêm (thứ 2/thứ 3) chỉ gán tay.
   */
  function buildShiftSlotCardHtml(shiftId, slot, weekNum, closedShiftIds) {
    // Ngày lễ: ô đóng hẳn (sức chứa 0). Trả về thẻ "Nghỉ lễ" trước mọi thứ
    // khác để không có nút gán nào mở ra được cho ngày đó.
    if (Array.isArray(closedShiftIds) && closedShiftIds.indexOf(shiftId) !== -1) {
      return buildHolidayShiftCardHtml(shiftId);
    }
    const info = (slot && slot.shiftInfo) || getShiftInfo(shiftId) || {};
    const base = getSlotBaseCapacity(shiftId, slot);
    const weekArg = weekNum ? `, ${weekNum}` : '';
    const open = (role) => `window.adminOpenReassignModal('${shiftId}', '${role}'${weekArg})`;
    const oldMem = slot && slot.oldMember ? slot.oldMember : null;
    const newMem = slot && slot.newMember ? slot.newMember : null;
    const thirdMem = slot && slot.thirdMember ? slot.thirdMember : null;
    const memberCount = [oldMem, newMem, thirdMem].filter(Boolean).length;
    const extrasCount = base === 1
      ? [newMem, thirdMem].filter(Boolean).length
      : [thirdMem].filter(Boolean).length;

    // Ô TRỐNG là một nút thật (bước A5): trước đây nó là <div onclick> với
    // `cursor:pointer` ở style inline — bàn phím không tới được và trình đọc
    // màn hình không biết đó là chỗ bấm. Giữ nguyên `onclick` inline (H25:
    // manual_assignment đếm đúng 160 lời gọi adminOpenReassignModal).
    // `o.extraClass` mang `empty-member--third` cho ô "+ Thêm người thứ 3":
    // D8 ẩn ô đó bằng CSS, nó VẪN nằm trong innerHTML nên tổng vẫn là 160.
    const memberCard = (member, openRole, opts) => {
      const o = opts || {};
      if (!member) {
        return `<button type="button" class="duty-member-card empty-member${o.extraClass ? ' ' + o.extraClass : ''}" onclick="${open(openRole)}" title="${escapeHtml(o.emptyTitle || '')}"><span>${escapeHtml(o.emptyLabel || '+ Chưa có')}</span></button>`;
      }
      return `
        <div class="duty-member-card ${o.className || 'role-old'}" title="${escapeHtml(o.title || '')}">
          <div class="member-info">
            <span class="member-role-tag">${escapeHtml(o.tag || '👤 Người trực')}</span>
            <span class="member-name">${escapeHtml(member.fullName)}</span>
            <span class="member-mssv">MSSV: ${escapeHtml(member.studentId)}</span>
          </div>
          <button class="duty-change-btn" onclick="${open(openRole)}" aria-label="Đổi người trực" title="Đổi bạn khác">🔄</button>
        </div>`;
    };

    let statusClass = 'empty';
    let statusLabel = 'Trống';
    let body = '';
    let nextExtraRole = null;

    if (base === 1) {
      body = memberCard(oldMem, 'single', {
        className: 'role-old',
        tag: '👤 Người trực chính',
        title: 'Ca 1 người — người trực chính',
        emptyLabel: '+ Chọn người trực chính',
        emptyTitle: 'Nhấn để chọn người trực chính'
      });
      body += memberCard(newMem, 'new', {
        className: 'role-third',
        tag: '👥 Người thêm thứ 2',
        title: 'Người thêm thứ 2 (gán tay)',
        emptyLabel: '+ Thêm người thứ 2',
        emptyTitle: 'Nhấn để thêm người thứ 2 vào ca'
      });
      body += memberCard(thirdMem, 'third', {
        className: 'role-third',
        tag: '👥 Người thêm thứ 3',
        title: 'Người thêm thứ 3 (gán tay)',
        emptyLabel: '+ Thêm người thứ 3',
        emptyTitle: 'Nhấn để thêm người thứ 3 vào ca',
        extraClass: 'empty-member--third'
      });
      if (oldMem) {
        statusClass = 'full';
        statusLabel = extrasCount > 0 ? `✓ Đủ 1 bạn · +${extrasCount} thêm` : '✓ Đủ 1 bạn';
      } else if (memberCount > 0) {
        statusClass = 'warning';
        statusLabel = 'Thiếu người trực chính';
      }
      nextExtraRole = !newMem ? 'new' : (!thirdMem ? 'third' : null);
    } else {
      body = memberCard(oldMem, 'old', {
        className: 'role-old', tag: '👤 Người trực 1',
        title: 'Người trực thứ nhất', emptyLabel: '+ Chọn người trực 1',
        emptyTitle: 'Nhấn để chọn người trực 1'
      });
      body += memberCard(newMem, 'new', {
        className: 'role-new', tag: '👤 Người trực 2',
        title: 'Người trực thứ hai', emptyLabel: '+ Chọn người trực 2',
        emptyTitle: 'Nhấn để chọn người trực 2'
      });
      body += memberCard(thirdMem, 'third', {
        className: 'role-third', tag: '👥 Người thêm thứ 3',
        title: 'Người thứ 3 xếp thêm (thủ công)',
        emptyLabel: '+ Thêm người thứ 3',
        emptyTitle: 'Nhấn để thêm người thứ 3 vào ca',
        extraClass: 'empty-member--third'
      });
      if (oldMem && newMem) {
        statusClass = 'full';
        statusLabel = extrasCount > 0 ? `✓ Đủ 2 bạn · +${extrasCount} thêm` : '✓ Đủ 2 bạn';
      } else if (oldMem || newMem) {
        statusClass = 'warning';
        statusLabel = 'Thiếu 1 bạn';
      }
      nextExtraRole = !thirdMem ? 'third' : null;
    }

    const statusPill = `<span class="shift-status-pill ${statusClass}">${statusLabel}</span>`;
    // "➕ Thêm người" là nút dạng chữ (btn--text) cao 44px; chuỗi và onclick
    // giữ nguyên từng ký tự (H13, manual_assignment:593 đếm ≥ 40 lần).
    // Bỏ style inline: cỡ 0,72rem = 11,52px là lỗi "chữ < 12px" nhiều nhất
    // của trang quản trị trong bản audit mốc (10/13 dòng).
    const addButton = nextExtraRole
      ? `<button type="button" class="btn btn-secondary btn-sm btn--text add-member-link" onclick="${open(nextExtraRole)}" title="Thêm người vào ca này (tối đa 3 người)">➕ Thêm người</button>`
      : '';

    // `is-${statusClass}` là hook TRẠNG THÁI do JS đặt (§3.4, ghi chú chuyển
    // đổi của bản dựng M3): CSS tô ô thiếu / trống bằng container cảnh báo mà
    // không phải dò `:has(.shift-status-pill.warning)`. Class được THÊM VÀO
    // CUỐI danh sách nên mọi selector cũ vẫn khớp.
    return `
      <div class="grid-cell shift-duty-slot is-${statusClass}" data-shift-id="${escapeHtml(shiftId)}"${weekNum ? ` data-week-number="${weekNum}"` : ''}>
        <div class="shift-slot-header">
          <span>${escapeHtml(info.dayName || '')}</span>
          ${statusPill}
        </div>
        ${body}
        ${addButton}
      </div>`;
  }

  /**
   * Nhãn kèm nghĩa của trạng thái sắp xếp, dùng cho CẢ aria-sort và .sr-only.
   * "none" không có chữ riêng: bản thân tên cột đã là nhãn của nút.
   */
  const FAIRNESS_SORT_ARIA = {
    asc: 'ascending',
    desc: 'descending'
  };

  /** Mô tả từng cột của bảng thống kê (`sort` rỗng = cột không sắp xếp được). */
  function getFairnessStatsColumns(weekNumbers) {
    return [
      { label: '#', sort: '', cls: 'stats-col-index', numeric: true },
      { label: 'Họ tên', sort: 'name', cls: 'stats-col-name' },
      { label: 'MSSV', sort: 'mssv', cls: 'stats-col-mssv' },
      { label: 'Nhóm', sort: 'role', cls: 'stats-col-role' },
      { label: 'Ca rảnh đăng ký', sort: 'registered', numeric: true },
      { label: 'Ca được xếp (tháng)', sort: 'assigned', numeric: true },
      ...weekNumbers.map(num => ({ label: `Tuần ${num}`, sort: '', numeric: true })),
      { label: 'Chênh lệch so với trung bình', sort: 'deviation', numeric: true }
    ];
  }

  /** Một ô tiêu đề: nút bấm được + aria-sort khi cột đó sắp xếp được. */
  function renderFairnessStatsHeadCell(column, sortState) {
    const classes = ['stats-th'];
    if (column.cls) classes.push(column.cls);
    if (column.numeric) classes.push('stats-num');
    if (!column.sort) {
      return `<th scope="col" class="${classes.join(' ')}">${escapeHtml(column.label)}</th>`;
    }
    const active = sortState.key === column.sort;
    const dir = active ? (sortState.dir === 'desc' ? 'desc' : 'asc') : '';
    const ariaSort = active ? FAIRNESS_SORT_ARIA[dir] : 'none';
    classes.push('stats-th--sortable');
    if (active) classes.push('stats-th--sorted');
    const srState = active
      ? `<span class="sr-only"> — đang sắp xếp ${dir === 'desc' ? 'giảm dần' : 'tăng dần'}</span>`
      : '';
    return `<th scope="col" class="${classes.join(' ')}" aria-sort="${ariaSort}">
      <button type="button" class="stats-sort-btn" data-stats-sort="${column.sort}">
        <span class="stats-sort-label">${escapeHtml(column.label)}</span>
        <svg class="icon stats-sort-icon stats-sort-icon--${dir || 'none'}" aria-hidden="true" focusable="false"><use href="#i-chev-down"/></svg>
        ${srState}
      </button>
    </th>`;
  }

  /**
   * Vẽ bảng "Thống Kê Số Ca" — một <table> thật (caption / thead / tbody /
   * tfoot) nằm trong vùng cuộn ngang bấm được bằng bàn phím.
   *
   * Trạng thái sắp xếp nằm ở state.fairnessSort nên nó SỐNG QUA mọi lần vẽ
   * lại (đổi tuần, xếp tự động, gán tay) trong cùng phiên làm việc.
   */
  function renderFairness() {
    if (!elements.fairnessListOld) return;

    // Số ca đăng ký chỉ có nghĩa khi khoá tháng khớp tháng đang xem.
    const currentMonthKey = `${state.currentYear || 2026}-${String(state.currentMonth || 10).padStart(2, '0')}`;
    const availabilityMonthKey = readAvailabilityMonthKey();
    const hasMonthData = !availabilityMonthKey || availabilityMonthKey === currentMonthKey;
    // Không còn chia Chính Thức/Tập Sự: tất cả CTV được theo dõi chung.
    // Thứ tự MẶC ĐỊNH (khi chưa bấm cột nào) là theo tên, như bản danh sách cũ.
    const allMembers = state.students
      .filter(Boolean)
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'vi'));

    // Thống kê tính cho CẢ THÁNG; cột tuần lấy đúng số tuần mà dữ liệu có.
    // Chưa có lịch nào -> vẫn phải đủ N cột tuần của THÁNG ĐANG MỞ (4 hoặc 5).
    const expectedWeekNumbers = [];
    for (let w = 1; w <= getCurrentWeekCount(); w++) expectedWeekNumbers.push(w);
    const model = buildFairnessStatsModel(allMembers, getStatsSourceWeeks(), {
      hasMonthData,
      weekNumbers: expectedWeekNumbers
    });
    const sortState = state.fairnessSort || { key: '', dir: 'asc' };
    const rows = sortFairnessStatsRows(model.rows, sortState);
    const columns = getFairnessStatsColumns(model.weekNumbers);
    const monthLabel = `${state.currentMonth || 10}/${state.currentYear || 2026}`;

    const head = `<thead><tr>${columns
      .map(col => renderFairnessStatsHeadCell(col, sortState))
      .join('')}</tr></thead>`;

    const body = rows.length === 0
      ? `<tbody><tr><td colspan="${columns.length}" class="fairness-empty">Chưa có CTV nào trong danh sách. Hãy nhập danh sách ở tab “Quản Lý Hồ Sơ Sinh Viên”.</td></tr></tbody>`
      : `<tbody>${rows.map((row, index) => {
        // Trạng thái KHÔNG chỉ bằng màu: hàng có thêm chip chữ "Chưa được xếp".
        //
        // Chip nằm ở ô HỌ TÊN, không nằm trong ô số "Ca được xếp (tháng)": dán
        // nó cạnh con số thì nội dung chữ của ô thành "0Chưa được xếp" (ai copy
        // bảng sang Excel, hay Number(innerText) trong test, đều ra NaN) và con
        // số 0 bị đẩy khỏi mép phải của cột, mất luôn thế căn phải.
        const chip = row.unassigned
          ? `<span class="stats-chip-unassigned"><svg class="icon" aria-hidden="true" focusable="false"><use href="#i-warn"/></svg>Chưa được xếp</span>`
          : '';
        const devSr = row.deviation > 0
          ? 'ca cao hơn trung bình'
          : (row.deviation < 0 ? 'ca thấp hơn trung bình' : 'bằng trung bình');
        const weekCells = row.weekCounts
          .map((count, i) => `<td class="stats-num" data-label="Tuần ${model.weekNumbers[i]}">${count}</td>`)
          .join('');
        return `<tr class="stats-row${row.unassigned ? ' stats-row--unassigned' : ''}" data-student-id="${escapeHtml(row.id)}">
          <td class="stats-num stats-col-index" data-label="STT">${index + 1}</td>
          <td class="stats-col-name" data-label="Họ tên"><span class="stats-name">${escapeHtml(row.fullName)}</span>${chip}</td>
          <td class="stats-col-mssv" data-label="MSSV"><code class="stats-mssv">${escapeHtml(row.studentId)}</code></td>
          <td class="stats-col-role" data-label="Nhóm"><span class="badge ${row.role === 'old' ? 'badge-old' : 'badge-new'} student-role-badge" data-student-role="${row.role}">${row.role === 'old' ? 'Cũ' : 'Mới'}</span></td>
          <td class="stats-num" data-label="Ca rảnh đăng ký">${row.registered}</td>
          <td class="stats-num stats-cell-assigned" data-label="Ca được xếp (tháng)">${row.assigned}</td>
          ${weekCells}
          <td class="stats-num stats-cell-dev" data-label="Chênh lệch so với trung bình">${formatSignedCount(row.deviation)}<span class="sr-only"> ${devSr}</span></td>
        </tr>`;
      }).join('')}</tbody>`;

    const footWeekCells = model.totals.weekCounts
      .map((count, i) => `<td class="stats-num" data-label="Tổng tuần ${model.weekNumbers[i]}">${count}</td>`)
      .join('');
    // Ô nhãn chỉ trùm 3 cột (# | Họ tên | MSSV) rồi tới MỘT ô giữ chỗ cho cột
    // "Nhóm". Nếu nhãn trùm luôn 4 cột thì khi bản in ẩn cột Nhóm bằng
    // `display: none`, thead và tbody mất một ô mà tfoot vẫn trùm 4: mọi con số
    // tổng tụt sang phải một cột và ô trung bình rơi ra cột thứ 11 không có
    // tiêu đề. Ô giữ chỗ mang cùng class nên nó biến mất CÙNG LÚC với cột kia.
    const foot = `<tfoot><tr class="stats-foot-row">
      <th scope="row" colspan="3" class="stats-foot-label">Tổng của ${model.totals.people} CTV trong danh sách</th>
      <td class="stats-col-role stats-foot-spacer"></td>
      <td class="stats-num" data-label="Tổng ca rảnh đăng ký">${model.totals.registered}</td>
      <td class="stats-num" data-label="Tổng ca được xếp">${model.totals.assigned}</td>
      ${footWeekCells}
      <td class="stats-num stats-foot-average" data-label="Trung bình ca được xếp">TB ${formatDecimalCount(model.totals.averageAssigned)} ca/người</td>
    </tr></tfoot>`;

    // <caption> giữ NGẮN: nó là `table-caption` nên bề rộng của nó = bề rộng
    // BẢNG (min-width 920px), mà bảng lại nằm trong hộp cuộn ngang. Mấy câu
    // giải thích đặt trong caption bị cắt cụt ở mọi bề rộng 768–1366px: muốn
    // đọc hết phải cuộn ngang chính bảng dữ liệu. Vì vậy phần giải thích nằm ở
    // một <p> NGOÀI hộp cuộn, và bảng trỏ tới nó bằng aria-describedby.
    const caption = `<caption class="stats-caption">Số ca rảnh đã đăng ký và số ca được xếp của từng CTV trong tháng ${escapeHtml(monthLabel)}, bóc theo từng tuần.</caption>`;
    const note = `<p class="stats-table-note" id="stats-table-note">
      Cột “Chênh lệch so với trung bình” so số ca được xếp của một người với mức trung bình ${formatDecimalCount(model.totals.averageAssigned)} ca của ${model.totals.people} CTV trong danh sách.
      Hàng mang nhãn “Chưa được xếp” là người có đăng ký ca rảnh nhưng chưa được xếp ca nào (${model.totals.unassigned} người).
    </p>`;

    elements.fairnessListOld.innerHTML = `${note}<div class="data-table-container stats-table-scroll" role="region" aria-label="Bảng thống kê số ca của tất cả CTV" tabindex="-1">
      <table class="data-table table-as-cards fairness-stats-table" aria-describedby="stats-table-note">
        ${caption}${head}${body}${foot}
      </table>
    </div>`;

    bindFairnessSortHandler();
    bindStatsScrollAffordanceResize();
    updateStatsScrollAffordance();
  }

  /**
   * Vùng cuộn chỉ là CHẶNG TAB khi nó thật sự cuộn được.
   *
   * Bảng vừa khít khung (1440px) hoặc đã xếp thành thẻ (≤767,98px, `overflow:
   * visible`) thì một `tabindex="0"` ở đây chỉ là một chặng Tab không cuộn gì
   * mà vẫn vẽ viền tiêu điểm quanh cả thẻ cao mấy nghìn pixel — và aria-label
   * "cuộn ngang được" nói sai. Đo bề rộng THỰC rồi mới quyết định.
   */
  function updateStatsScrollAffordance() {
    const host = elements.fairnessListOld;
    const scroll = host && host.querySelector ? host.querySelector('.stats-table-scroll') : null;
    if (!scroll) return;
    const scrollable = scroll.scrollWidth > scroll.clientWidth + 1;
    scroll.setAttribute('tabindex', scrollable ? '0' : '-1');
    scroll.setAttribute('aria-label', scrollable
      ? 'Bảng thống kê số ca của tất cả CTV, cuộn ngang được'
      : 'Bảng thống kê số ca của tất cả CTV');
  }

  /**
   * Đổi bề rộng cửa sổ là đổi câu trả lời của updateStatsScrollAffordance():
   * bảng vừa khít ở 1440px sẽ tràn ở 1024px. Gắn MỘT lần.
   */
  function bindStatsScrollAffordanceResize() {
    if (statsAffordanceResizeBound || typeof window.addEventListener !== 'function') return;
    statsAffordanceResizeBound = true;
    let timer = null;
    window.addEventListener('resize', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(updateStatsScrollAffordance, 150);
    });
  }

  /**
   * Gắn MỘT lần bộ xử lý bấm tiêu đề cột lên thẻ bọc (uỷ quyền sự kiện):
   * bảng bị vẽ lại bằng innerHTML nên không thể gắn vào từng nút.
   */
  function bindFairnessSortHandler() {
    const host = elements.fairnessListOld;
    if (!host || fairnessSortBound) return;
    fairnessSortBound = true;
    host.addEventListener('click', (event) => {
      const button = event.target && event.target.closest
        ? event.target.closest('[data-stats-sort]')
        : null;
      if (!button) return;
      const key = button.getAttribute('data-stats-sort');
      if (!key || !FAIRNESS_SORT_COMPARATORS[key]) return;
      const current = state.fairnessSort || { key: '', dir: 'asc' };
      state.fairnessSort = (current.key === key)
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: 'asc' };
      renderFairness();
      // Giữ tiêu điểm trên đúng cột vừa bấm sau khi bảng được vẽ lại.
      const again = host.querySelector(`[data-stats-sort="${key}"]`);
      if (again && typeof again.focus === 'function') again.focus();
    });
  }

  /**
   * Tạo khung lịch N tuần × 10 ca với tất cả ô trống để admin xếp tay
   * (N = 4 hoặc 5, lấy từ MonthCalendarHelper.getWeekCount).
   * Không ghi đè ô đã có; chỉ bổ sung tuần/ca còn thiếu.
   */
  function ensureBlankMonthSchedule() {
    const month = state.currentMonth || 10;
    const year = state.currentYear || 2026;

    if (!state.monthSchedule || !Array.isArray(state.monthSchedule.weeks)) {
      state.monthSchedule = { month, year, weeks: [] };
    }
    state.monthSchedule.month = state.monthSchedule.month || month;
    state.monthSchedule.year = state.monthSchedule.year || year;
    const capacityCfg = getMonthCapacity(month, year, state.monthSchedule);
    // Số tuần cần có: lịch đã lưu dài hơn lịch tháng thì GIỮ NGUYÊN độ dài của
    // nó (không bao giờ cắt bớt dữ liệu thật — xem ghi chú ở cuối hàm).
    const weekCount = Math.max(
      getWeekCount(month, year),
      state.monthSchedule.weeks.length
    );
    const blankCalendar = getCalendarWeeks(month, year);

    for (let w = 1; w <= weekCount; w++) {
      let week = state.monthSchedule.weeks[w - 1];
      if (!week) {
        week = { weekNumber: w, month, year, scheduleTable: {} };
        state.monthSchedule.weeks[w - 1] = week;
      }
      week.weekNumber = week.weekNumber || w;
      week.month = week.month || month;
      week.year = week.year || year;
      if (!week.scheduleTable) week.scheduleTable = {};
      if (!week.calendarInfo) week.calendarInfo = blankCalendar[w - 1] || null;
      // Ca của ngày lễ sinh ra đã ĐÓNG: sức chứa 0, không bao giờ là ca trống.
      const closedShiftIds = getClosedShiftIdsForWeekData(week, state.monthSchedule);

      (SHIFTS || []).forEach((shift) => {
        const isClosed = closedShiftIds.indexOf(shift.id) !== -1;
        if (!week.scheduleTable[shift.id]) {
          week.scheduleTable[shift.id] = {
            shiftId: shift.id,
            shiftInfo: shift,
            capacity: isClosed ? 0 : capacityCfg.peoplePerShift,
            oldMember: null,
            newMember: null,
            thirdMember: null,
            status: isClosed ? 'closed' : 'empty',
            manuallyEdited: false
          };
        } else {
          const slot = week.scheduleTable[shift.id];
          if (!slot.shiftInfo) slot.shiftInfo = shift;
          slot.capacity = isClosed ? 0 : capacityCfg.peoplePerShift;
          if (isClosed) slot.status = 'closed';
          if (slot.thirdMember === undefined) slot.thirdMember = null;
        }
      });
      try { recomputeWeekStats(week); } catch (e) {}
    }

    // ⚠️ KHÔNG cắt mảng tuần ở đây. Bản cũ gọi `.slice(0, 4)`: hàm này được gọi
    // từ adminOpenReassignModal, nên chỉ MỞ hộp thoại gán tay ở một tháng 5
    // tuần là tuần 5 bị xoá, rồi saveSchedule() ghi luôn bản đã mất dữ liệu.
    // Mảng chỉ bị cắt bớt khoảng trống ở đuôi (phần tử rỗng do ghi theo chỉ số).
    state.monthSchedule.weeks = state.monthSchedule.weeks.filter(Boolean);
    state.monthSchedule.totalWeeks = state.monthSchedule.weeks.length;
    state.twoWeekSchedule = state.monthSchedule;
    const idx = clampWeekNumber(state.viewWeek, state.monthSchedule.weeks.length) - 1;
    state.viewWeek = idx + 1;
    state.currentSchedule = state.monthSchedule.weeks[idx] || state.monthSchedule.weeks[0];
    return state.monthSchedule;
  }

  /** Mở nhập CSV khi danh sách CTV rỗng. */
  function promptImportRosterIfEmpty() {
    if (state.students && state.students.length > 0) return false;
    const msg = 'Chưa có CTV nào trong danh sách nên không thể gán ca.\n\n'
      + 'Hãy bấm OK để mở Nhập CSV, hoặc đăng nhập Google trong ☁️ Đồng Bộ Cloud để kéo danh sách 58 CTV.';
    const go = typeof window.confirm === 'function' ? window.confirm(msg) : false;
    if (go) {
      try { document.getElementById('btn-open-import-modal')?.click(); } catch (e) {}
    }
    return true;
  }

  window.adminOpenReassignModal = function(shiftId, role, weekNumber = null) {
    if (promptImportRosterIfEmpty()) return;
    // Tuần phải nằm trong [1..N] của tháng. Bản cũ để số tuần lạ chảy xuống
    // ensureBlankMonthSchedule (khi đó còn cắt mảng về 4) — vừa gán sai tuần
    // vừa mất dữ liệu.
    const requestedWeek = parseInt(weekNumber, 10) || state.viewWeek || 1;
    const weekLimit = Math.max(getCurrentWeekCount(), (state.monthSchedule?.weeks || []).length);
    if (requestedWeek < 1 || requestedWeek > weekLimit) {
      showToast(`Tháng ${String(state.currentMonth || 10).padStart(2, '0')}/${state.currentYear || 2026} chỉ có ${weekLimit} tuần — không mở được Tuần ${requestedWeek}.`, 'warning');
      return;
    }
    const effectiveWeek = requestedWeek;

    // ⚠️ Phải có "lịch THÁNG" thật thì mới gán tay được.
    //
    // Trước đây chỗ này lấy `state.monthSchedule?.weeks?.[w-1] || state.currentSchedule`:
    // máy còn lịch 1 TUẦN kiểu cũ (ts_scheduler_schedule_result) nhưng chưa có
    // lịch tháng -> thao tác gán ghi vào object tuần rời, còn `monthSchedule`
    // vẫn null. Hệ quả: toast báo "Đã lưu" nhưng lưới tháng vẫn trống, và
    // saveSchedule() xoá luôn key tháng -> F5 là mất sạch.
    let targetSchedule = state.monthSchedule?.weeks?.[effectiveWeek - 1];
    const hasMonthWeek = !!(targetSchedule && targetSchedule.scheduleTable);

    if (!hasMonthWeek) {
      // Giữ lại dữ liệu của lịch tuần cũ (nếu có) trước khi ensureBlank ghi đè
      // state.currentSchedule, để không mất ca đã xếp trước đó.
      const legacyWeek = (state.currentSchedule && state.currentSchedule.scheduleTable)
        ? state.currentSchedule
        : null;

      ensureBlankMonthSchedule();
      targetSchedule = state.monthSchedule.weeks[effectiveWeek - 1];

      if (legacyWeek && targetSchedule) {
        Object.keys(legacyWeek.scheduleTable).forEach(sid => {
          const oldSlot = legacyWeek.scheduleTable[sid];
          if (!oldSlot) return;
          if (!(oldSlot.oldMember || oldSlot.newMember || oldSlot.thirdMember)) return;
          const newSlot = targetSchedule.scheduleTable[sid];
          if (!newSlot || newSlot.oldMember || newSlot.newMember) return;
          newSlot.oldMember = oldSlot.oldMember || null;
          newSlot.newMember = oldSlot.newMember || null;
          newSlot.thirdMember = oldSlot.thirdMember || null;
          newSlot.status = (newSlot.oldMember && newSlot.newMember) ? 'full' : 'partial';
        });
        try { recomputeWeekStats(targetSchedule); } catch (e) {}
      }
    }

    state.reassignModalData = { shiftId, role, weekNumber: effectiveWeek, candidates: [] };
    const shiftInfo = getShiftInfo(shiftId) || { dayName: shiftId, period: '', time: '' };
    const base = getSlotBaseCapacity(shiftId, targetSchedule?.scheduleTable?.[shiftId]);
    const roleTitle = base === 1
      ? (role === 'new'
        ? 'Người thêm thứ 2 (gán tay)'
        : role === 'third'
          ? 'Người thêm thứ 3 (gán tay)'
          : 'Người trực chính (1 người/ca)')
      : (role === 'old'
        ? 'Người trực 1'
        : role === 'new'
          ? 'Người trực 2'
          : 'Người thêm thứ 3 (gán tay)');

    if (elements.modalSlotTitle) {
      elements.modalSlotTitle.textContent = `[Tuần ${effectiveWeek}] ${shiftInfo.dayName} (${shiftInfo.period}: ${shiftInfo.time})`;
    }

    if (elements.modalRoleBadge) {
      elements.modalRoleBadge.textContent = roleTitle;
      elements.modalRoleBadge.className = 'badge';
    }

    const eligibleStudents = state.students.filter(Boolean);
    const targetSlot = targetSchedule?.scheduleTable?.[shiftId];
    const currentAssigned = role === 'third'
      ? targetSlot?.thirdMember
      : role === 'single'
        ? (targetSlot?.oldMember || targetSlot?.newMember)
        : targetSlot?.[role === 'old' ? 'oldMember' : 'newMember'];

    let selectHtml = `<option value="">-- Để trống (Chưa gán) --</option>`;
    const monthlyCounts = computeMonthlyAssignedCounts();

    // Xếp thủ công: liệt kê TOÀN BỘ CTV, kể cả người chưa đăng ký ca nào.
    // Không phân biệt vai trò; chỉ ưu tiên người đang gán và người có rảnh ca này.
    const rankStudent = (s) => {
      const isAvailable = getDeclaredShiftsForWeek(s, effectiveWeek).includes(shiftId) ? 1 : 0;
      return (currentAssigned?.id === s.id ? 4 : 0) + isAvailable;
    };
    eligibleStudents.sort((a, b) => {
      const diff = rankStudent(b) - rankStudent(a);
      if (diff !== 0) return diff;
      return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'vi');
    });

    eligibleStudents.forEach((s, idx) => {
      const isAvailable = getDeclaredShiftsForWeek(s, effectiveWeek).includes(shiftId);
      const isSelected = currentAssigned?.id && currentAssigned.id === s.id;
      const availLabel = isAvailable ? '✓ Có rảnh ca này' : '⚠️ Không đăng ký rảnh tuần này';
      const monthlyLabel = ` · ${monthlyCounts[s.id] || 0} ca tháng này`;
      const selectedLabel = isSelected ? ' · Đang gán' : '';

      // value = CHỈ SỐ trong danh sách ứng viên, không phải student.id.
      // Dữ liệu Cloud cũ có thể thiếu `id` (khi đó mọi option cùng value
      // "undefined") khiến thao tác chọn người bị hiểu là "để trống".
      selectHtml += `
        <option value="${idx}" ${isSelected ? 'selected' : ''}>
          ${escapeHtml(s.fullName)} (${escapeHtml(s.studentId)}) - ${availLabel}${monthlyLabel}${selectedLabel}
        </option>
      `;
    });

    // Lưu lại đúng thứ tự ứng viên để lúc lưu đọc được người đã chọn.
    state.reassignModalData.candidates = eligibleStudents.slice();

    if (elements.modalCandidateSelect) {
      elements.modalCandidateSelect.innerHTML = selectHtml;
    }

    elements.reassignModal?.classList.add('active');
  };

  function closeReassignModal() {
    elements.reassignModal?.classList.remove('active');
    state.reassignModalData = null;
  }

  /** Lấy metadata ca an toàn cả khi test/trang không nạp SchedulerEngine. */
  function getShiftInfo(shiftId) {
    const map = (typeof SHIFT_MAP !== 'undefined' && SHIFT_MAP) || {};
    return map[shiftId] || null;
  }

  /**
   * Tìm ca khác CÙNG NGÀY mà một CTV đã được xếp trong tuần.
   * Chỉ tính khi chính CTV đó nằm trong ca kia — không phải "có ai đó cùng ngày".
   */
  function findStudentDayClash(scheduleTable, targetShiftId, studentId) {
    if (!scheduleTable || !studentId) return null;
    const map = (typeof SHIFT_MAP !== 'undefined' && SHIFT_MAP) || {};
    const targetDay = (map[targetShiftId] && map[targetShiftId].dayKey)
      || String(targetShiftId).split('_')[0];
    const hit = Object.entries(scheduleTable).find(([sid, slot]) => {
      if (sid === targetShiftId || !slot) return false;
      const assigned = (slot.oldMember && slot.oldMember.id === studentId)
        || (slot.newMember && slot.newMember.id === studentId)
        || (slot.thirdMember && slot.thirdMember.id === studentId);
      if (!assigned) return false;
      const day = (map[sid] && map[sid].dayKey) || String(sid).split('_')[0];
      return day === targetDay;
    });
    return hit ? { shiftId: hit[0], slot: hit[1] } : null;
  }

  function saveManualReassignment() {
    if (!state.reassignModalData) return;

    const { shiftId, role, weekNumber } = state.reassignModalData;
    const targetSchedule = weekNumber && state.monthSchedule?.weeks?.[weekNumber - 1]
      ? state.monthSchedule.weeks[weekNumber - 1]
      : state.currentSchedule;

    if (!targetSchedule) {
      showToast('Không tìm thấy tuần/lịch cần sửa. Vui lòng tải lại trang rồi thử lại.', 'error');
      return;
    }

    // Đọc người được chọn. Option dùng value = chỉ số trong danh sách ứng viên
    // (xem adminOpenReassignModal) nên không phụ thuộc việc CTV có `id` hay không.
    const rawSelected = elements.modalCandidateSelect ? String(elements.modalCandidateSelect.value) : '';
    const candidates = (state.reassignModalData && state.reassignModalData.candidates) || [];
    let newStudent = null;

    if (rawSelected !== '') {
      const pickedIdx = parseInt(rawSelected, 10);
      if (Number.isInteger(pickedIdx) && candidates[pickedIdx]) {
        newStudent = candidates[pickedIdx];
      } else {
        // Tương thích ngược: option kiểu cũ dùng student.id làm value.
        newStudent = state.students.find(s => s.id === rawSelected) || null;
      }

      if (!newStudent) {
        // KHÔNG được coi là "để trống": đó là cách âm thầm xoá ca của người khác.
        showToast(
          '⚠️ Không xác định được CTV bạn vừa chọn nên chưa ghi gì cả. Vui lòng mở lại ô ca và chọn lại.',
          'error',
          9000
        );
        return;
      }
    }

    let slot = targetSchedule.scheduleTable?.[shiftId];
    if (!slot) {
      const info = getShiftInfo(shiftId) || { id: shiftId, dayName: shiftId, period: '', time: '' };
      slot = {
        shiftId,
        shiftInfo: info,
        capacity: getSlotBaseCapacity(shiftId, null),
        oldMember: null,
        newMember: null,
        thirdMember: null,
        status: 'empty',
        manuallyEdited: false
      };
      targetSchedule.scheduleTable[shiftId] = slot;
    }
    const base = getSlotBaseCapacity(shiftId, slot);
    slot.capacity = base;

    // `state.currentWeek` KHÔNG tồn tại trong state (chỉ có viewWeek), nên
    // nhánh dự phòng cũ luôn rơi về 1 và sổ tay gán ca bị ghi sai tuần.
    const realWeekNumber = clampWeekNumber(
      weekNumber
        || ((state.monthSchedule?.weeks || []).findIndex(w => w === targetSchedule) + 1)
        || state.viewWeek
        || 1,
      Math.max(getCurrentWeekCount(), (state.monthSchedule?.weeks || []).length)
    );

    // XẾP THỦ CÔNG: admin được phép gán bất kỳ CTV nào, kể cả chưa đăng ký
    // rảnh hoặc đã có ca cùng ngày. Chỉ cảnh báo, không chặn cứng.
    const warnings = [];
    if (newStudent) {
      const declared = getDeclaredShiftsForWeek(newStudent, realWeekNumber);
      if (!declared.includes(shiftId)) {
        warnings.push(`${newStudent.fullName} chưa đăng ký rảnh ca ${shiftId} ở tuần ${realWeekNumber}.`);
      }

      const clash = findStudentDayClash(targetSchedule.scheduleTable, shiftId, newStudent.id);
      if (clash) {
        const other = getShiftInfo(clash.shiftId);
        const clashLabel = other
          ? `${other.dayName} (${other.period})`
          : clash.shiftId;
        warnings.push(`${newStudent.fullName} đã được xếp ca ${clashLabel} cùng ngày trong tuần này.`);
      }

      const otherMembers = [slot.oldMember, slot.newMember, slot.thirdMember]
        .filter((member, idx) => {
          if (!member) return false;
          if (role === 'old' && idx === 0) return false;
          if (role === 'new' && idx === 1) return false;
          if (role === 'third' && idx === 2) return false;
          if (role === 'single' && idx === 0) return false;
          return true;
        });
      if (otherMembers.some(member => member.id === newStudent.id)) {
        warnings.push(`${newStudent.fullName} đang ở vị trí khác của chính ca này.`);
      }
    }

    // CẢNH BÁO nhưng KHÔNG CHẶN.
    //
    // Trước đây chỗ này mở hộp thoại xác nhận của trình duyệt. Sau vài lần,
    // Chrome hiện thêm ô "Prevent this page from creating additional dialogs";
    // nếu người dùng tick vào đó thì hộp thoại trả về false NGAY LẬP TỨC -> mọi
    // lần gán ca sau đó đều bị huỷ âm thầm, không có thông báo nào. Đó chính là
    // hiện tượng "không gán được thủ công". Giờ: gán luôn, cảnh báo bằng toast.
    if (role === 'third') {
      slot.thirdMember = newStudent || null;
    } else if (role === 'single') {
      // Chỉ đổi người trực chính; các "người thêm" (nếu có) giữ nguyên.
      slot.oldMember = newStudent || null;
    } else if (role === 'old') {
      slot.oldMember = newStudent || null;
    } else {
      slot.newMember = newStudent || null;
    }

    const memberCount = [slot.oldMember, slot.newMember, slot.thirdMember].filter(Boolean).length;
    if (base === 1) {
      slot.status = slot.oldMember ? 'full' : (memberCount > 0 ? 'partial' : 'empty');
    } else {
      slot.status = (slot.oldMember && slot.newMember)
        ? 'full'
        : ((slot.oldMember || slot.newMember) ? 'partial' : 'empty');
    }

    // Tính lại TOÀN BỘ thống kê của tuần. Trước đây chỉ cập nhật studentStats,
    // còn summary.fullShifts/partialShifts và combinedStats bị đóng băng ->
    // ô "X/40 ca", thanh công bằng, badge "✓ Đủ 10/10 ca" đều sai.
    recomputeWeekStats(targetSchedule);
    // Ghi nhận để lần xếp lịch tự động sau (đổi vai trò hàng loạt, nhập CSV,
    // thêm/xoá SV) không xoá mất thay đổi này.
    slot.manuallyEdited = true;
    recordManualSlot(realWeekNumber, shiftId, slot, targetSchedule.month, targetSchedule.year);
    targetSchedule.timestamp = Date.now();

    state.currentSchedule = targetSchedule;
    state.twoWeekSchedule = state.monthSchedule;

    // Không bao giờ ghi chuỗi "null" vào key tháng: trước đây nếu
    // state.monthSchedule là null thì chỗ này ghi "null" rồi saveSchedule()
    // lại xoá key, nên ca vừa gán biến mất sau khi tải lại trang.
    if (state.monthSchedule && Array.isArray(state.monthSchedule.weeks)) {
      localStorage.setItem(STORAGE_KEYS.MONTH_SCHEDULE, JSON.stringify(state.monthSchedule));
    }
    saveSchedule(true);

    // Đọc lại từ storage để giao diện chắc chắn khớp dữ liệu vừa ghi.
    try {
      const persisted = JSON.parse(localStorage.getItem(STORAGE_KEYS.MONTH_SCHEDULE) || 'null');
      if (persisted && Array.isArray(persisted.weeks)) {
        state.monthSchedule = persisted;
        state.twoWeekSchedule = persisted;
        state.currentSchedule = persisted.weeks[realWeekNumber - 1] || persisted.weeks[0];
      }
    } catch (e) { /* storage lỗi: giữ nguyên state hiện tại */ }

    window.dispatchEvent(new CustomEvent('ts:data-changed', {
      detail: { keys: [STORAGE_KEYS.MONTH_SCHEDULE, STORAGE_KEYS.SCHEDULE] }
    }));

    renderAll();
    closeReassignModal();

    // Nói rõ ĐÃ LƯU VÀO ĐÂU: tháng / tuần / ca / người. Trước đây chỉ báo
    // "Đã lưu thay đổi nhân sự trực!" nên khi lưu nhầm tháng hoặc lưu vào lịch
    // tuần rời, người dùng không có cách nào biết chuyện gì vừa xảy ra.
    const persistedMonth = parseInt((state.monthSchedule && state.monthSchedule.month) || state.currentMonth, 10) || state.currentMonth;
    const persistedYear = parseInt((state.monthSchedule && state.monthSchedule.year) || state.currentYear, 10) || state.currentYear;
    const monthLabelSaved = `Tháng ${String(persistedMonth).padStart(2, '0')}/${persistedYear}`;
    const roleLabelSaved = role === 'third'
      ? 'Người thêm thứ 3'
      : base === 1
        ? (role === 'new' ? 'Người thêm thứ 2' : 'Người trực chính')
        : (role === 'old' ? 'Người trực 1' : 'Người trực 2');

    showToast(
      `✅ Đã lưu ${monthLabelSaved} · Tuần ${realWeekNumber} · ca ${shiftId} (${roleLabelSaved})`
      + ` → ${newStudent ? `${newStudent.fullName} (${newStudent.studentId})` : 'để trống'}`,
      'success',
      6000
    );

    if (persistedMonth !== state.currentMonth || persistedYear !== state.currentYear) {
      showToast(
        `⚠️ Ca này được lưu vào ${monthLabelSaved}, nhưng bạn đang xem `
        + `Tháng ${String(state.currentMonth).padStart(2, '0')}/${state.currentYear}. `
        + 'Hãy chuyển đúng tháng rồi gán lại.',
        'warning',
        10000
      );
    }
    if (warnings.length > 0) {
      // Vẫn gán, nhưng nói rõ vì sao ca này "không chuẩn" để admin biết.
      showToast(
        `⚠️ Đã gán, nhưng cần lưu ý: ${warnings.join(' ')}`,
        'warning',
        9000
      );
    }
    auditLog('SHIFT_ASSIGN',
      `Gán thủ công ca ${shiftId} tuần ${realWeekNumber} cho ${newStudent ? `"${newStudent.fullName}" (${newStudent.studentId})` : 'vị trí trống'}`);
  }

  /**
   * Xóa toàn bộ người đã xếp trong MỘT tuần (giữ capacity/3 người, CTV, ca rảnh).
   * Xóa luôn sổ tay gán ca của tuần đó để auto không áp lại người cũ.
   */
  function clearWeekAssignments(weekNum, month, year) {
    const week = parseInt(weekNum, 10) || state.viewWeek || 1;
    const m = parseInt(month, 10) || state.currentMonth || 10;
    const y = parseInt(year, 10) || state.currentYear || 2026;
    const weekData = state.monthSchedule?.weeks?.[week - 1];
    if (!weekData || !weekData.scheduleTable) {
      return { success: false, cleared: 0, week, error: 'Tuần này chưa có lịch để xóa.' };
    }

    let cleared = 0;
    Object.values(weekData.scheduleTable).forEach(slot => {
      if (!slot) return;
      const hadMember = !!(slot.oldMember || slot.newMember || slot.thirdMember);
      slot.oldMember = null;
      slot.newMember = null;
      slot.thirdMember = null;
      slot.status = 'empty';
      slot.manuallyEdited = false;
      if (hadMember) cleared++;
    });

    try {
      const map = readManualSlotMap();
      const key = manualSlotMonthKey(m, y);
      if (map[key] && map[key][String(week)]) {
        delete map[key][String(week)];
        localStorage.setItem(STORAGE_KEYS.MANUAL_SLOTS, JSON.stringify(map));
      }
    } catch (e) {
      console.warn('[Admin] Không xóa được sổ tay của tuần:', e);
    }

    recomputeWeekStats(weekData);
    state.currentSchedule = weekData;
    state.twoWeekSchedule = state.monthSchedule;
    saveSchedule(true);
    return { success: true, cleared, week, month: m, year: y };
  }

  async function clearCurrentWeekAssignments() {
    // Kẹp theo số tuần THẬT: bản cũ kẹp 4 nên đang xem tuần 5 mà bấm
    // "Xóa Tuần Này" thì tuần 4 bị xoá.
    const week = clampWeekNumber(state.viewWeek, (state.monthSchedule?.weeks || []).length || getCurrentWeekCount());
    const weekData = state.monthSchedule?.weeks?.[week - 1];
    if (!weekData || !weekData.scheduleTable) {
      showToast('Tuần này chưa có lịch để xóa.', 'info');
      return;
    }
    const assigned = Object.values(weekData.scheduleTable)
      .filter(slot => slot && (slot.oldMember || slot.newMember || slot.thirdMember)).length;
    if (assigned === 0) {
      showToast(`Tuần ${week} chưa có người nào được xếp.`, 'info');
      return;
    }
    const cal = weekData.calendarInfo || getActiveCalendarWeeks()[week - 1];
    const range = cal ? ` (${cal.startDateStr} - ${cal.endDateStr})` : '';

    const accepted = await confirmDangerAction({
      title: `Xóa toàn bộ người đã xếp trong Tuần ${week}`,
      message: `Toàn bộ người trong Tuần ${week}${range} sẽ bị xóa để xếp lại. `
        + 'Các tuần khác, danh sách CTV và ca rảnh được giữ nguyên.',
      losses: [
        `${assigned} ca đang có người trực trong tuần này`,
        'Sổ tay gán ca của tuần này',
        'Lịch các tuần khác và danh sách CTV: GIỮ NGUYÊN'
      ],
      keyword: 'XOA TUAN',
      confirmLabel: 'Xóa tuần này'
    });
    if (!accepted) return;

    const res = clearWeekAssignments(week, state.currentMonth, state.currentYear);
    if (!res.success) {
      showToast(res.error || 'Không xóa được tuần này.', 'error');
      return;
    }
    renderAll();
    showToast(
      `Đã xóa ${res.cleared} ca trong Tuần ${week}. Bấm Xếp tự động để xếp lại.`,
      'success',
      7000
    );
    auditLog('SHIFT_CLEAR', `Xóa toàn bộ người đã xếp trong Tuần ${week} (${res.cleared} ca)`);
  }

  function openAddStudentModal() {
    if (!elements.studentModal) return;
    elements.studentModalTitle.textContent = 'Thêm Sinh Viên Mới';
    elements.editStudentIdInput.value = '';
    elements.inputAdminFullName.value = '';
    elements.inputAdminStudentId.value = '';
    if (elements.inputAdminPhone) elements.inputAdminPhone.value = '';
    buildWeeklyAvailabilityEditor();
    getAdminSlotCheckboxes().forEach(cb => cb.checked = false);
    updateStudentModalShiftSummary();

    const roleRadio = document.querySelector('input[name="adminStudentRole"][value="new"]');
    if (roleRadio) roleRadio.checked = true;

    elements.studentModal.classList.add('active');
    elements.inputAdminFullName.focus();
  }

  window.adminEditStudent = function(studentId) {
    const student = state.students.find(s => s.id === studentId);
    if (!student) return;

    elements.studentModalTitle.textContent = 'Chỉnh Sửa Hồ Sơ Sinh Viên';
    elements.editStudentIdInput.value = student.id;
    elements.inputAdminFullName.value = student.fullName;
    elements.inputAdminStudentId.value = student.studentId;
    if (elements.inputAdminPhone) elements.inputAdminPhone.value = student.phone || '';

    const roleRadio = document.querySelector(`input[name="adminStudentRole"][value="${student.role}"]`);
    if (roleRadio) roleRadio.checked = true;

    // Hiển thị đúng ca rảnh của TỪNG TUẦN trong tháng, không chỉ danh sách
    // 10 ca gộp — nếu không, sửa một ca sẽ âm thầm giữ nguyên dữ liệu tuần cũ.
    // Bảng tick phải khớp số tuần của tháng đang mở trước khi đọc giá trị.
    buildWeeklyAvailabilityEditor();
    const flat = new Set(student.availableShifts || []);
    const helper = getCalendarHelper();
    // Dữ liệu cũ chỉ có danh sách gộp: trải ra ĐỦ N tuần, để thẻ tuần 5 cũng
    // được tick sẵn giống bốn tuần kia.
    const weekly = (student.monthlyAvailableShifts && typeof student.monthlyAvailableShifts === 'object')
      ? student.monthlyAvailableShifts
      : ((helper && typeof helper.cloneWeekToMonth === 'function')
        ? helper.cloneWeekToMonth([...flat], getAvailabilityEditorMonth().weekCount)
        : { 1: [...flat], 2: [...flat], 3: [...flat], 4: [...flat] });
    getAdminSlotCheckboxes().forEach(cb => {
      const week = parseInt(cb.dataset && cb.dataset.week, 10) || 1;
      const list = weekly[week] || weekly[String(week)] || [];
      // Ô ngày nghỉ lễ luôn để trống, dù dữ liệu cũ có ghi ca đó: hiện lên
      // một dấu tick không ai bỏ được chỉ làm bộ đếm lệch với sức chứa thật.
      cb.checked = !cb.disabled && Array.isArray(list) && list.includes(cb.value);
    });
    updateStudentModalShiftSummary();

    elements.studentModal.classList.add('active');
  };

  function closeStudentModal() {
    elements.studentModal?.classList.remove('active');
  }

  function handleSaveStudentForm(e) {
    e.preventDefault();

    const editId = elements.editStudentIdInput.value;
    const fullName = elements.inputAdminFullName.value.trim();
    const studentId = elements.inputAdminStudentId.value.trim();
    const phone = elements.inputAdminPhone ? elements.inputAdminPhone.value.trim() : '';
    const role = document.querySelector('input[name="adminStudentRole"]:checked')?.value || 'new';

    const weeklyShifts = collectWeeklyShiftsFromCheckboxes();
    const availableShifts = Array.from(new Set(
      Object.values(weeklyShifts).flat()
    ));

    if (!fullName || !studentId) {
      showToast('Vui lòng nhập đầy đủ Họ tên và MSSV!', 'error');
      return;
    }

    if (editId) {
      const idx = state.students.findIndex(s => s.id === editId);
      if (idx !== -1) {
        const studentToUpdate = state.students[idx];
        state.students[idx] = {
          ...studentToUpdate,
          fullName,
          studentId,
          phone,
          role,
          availableShifts,
          monthlyAvailableShifts: weeklyShifts,
          updatedAt: Date.now()
        };
        // Admin vừa tick lại ĐỦ N tuần của tháng: dấu số tuần của lần gửi
        // trước không còn mô tả bản ghi này nữa ("Sửa → tick bù" phải gỡ được
        // cảnh báo "đăng ký thiếu tuần").
        delete state.students[idx].registeredWeekCount;
        showToast(`Đã cập nhật sinh viên ${fullName}!`, 'success');
        auditLog('STUDENT_UPDATE', `Cập nhật CTV "${fullName}" (${studentId})`);
      }
    } else {
      const existing = state.students.find(s => s.studentId.toLowerCase() === studentId.toLowerCase());
      if (existing) {
        showToast(`MSSV ${studentId} đã tồn tại trong hệ thống!`, 'error');
        elements.inputAdminStudentId.focus();
        return;
      }

      const newStudent = {
        id: 's_' + Date.now(),
        fullName,
        studentId,
        phone,
        role,
        availableShifts,
        monthlyAvailableShifts: weeklyShifts,
        createdAt: Date.now()
      };
      state.students.unshift(newStudent);
      showToast(`Đã thêm thành công bạn ${fullName}!`, 'success');
      auditLog('STUDENT_ADD', `Thêm CTV "${fullName}" (${studentId})`);
    }

    saveStudents();
    runFullSchedule();
    renderAll();
    closeStudentModal();
  }

window.adminClearStudentShifts = async function(studentId) {
    const student = state.students.find(s => s.id === studentId);
    if (!student) return;

      const dcclrOne = await confirmDangerAction({
        title: "Xóa sạch ca rảnh của một CTV",
        message: "Toàn bộ ca rảnh đã đăng ký của CTV này sẽ về 0 ca.",
        losses: ["Toàn bộ ca rảnh đã đăng ký của CTV này — hồ sơ vẫn được giữ"],
        keyword: 'XOA CA',
        confirmLabel: "Xóa sạch ca rảnh",
      });
      if (dcclrOne) {
      student.availableShifts = [];
      student.monthlyAvailableShifts = emptyWeeklyShapeForMonth();
      delete student.registeredWeekCount;
      student.updatedAt = Date.now();
      saveStudents();
      runFullSchedule();
      renderAll();
      showToast(`Đã xóa sạch toàn bộ ca rảnh của bạn ${student.fullName} (về 0 ca)!`, 'success');
      auditLog('STUDENT_CLEAR', `Xoá toàn bộ ca rảnh của CTV "${student.fullName}" (${student.studentId})`);
    }
  };

window.adminDeleteStudent = async function(studentId) {
    const student = state.students.find(s => s.id === studentId);
    if (!student) return;

      const dcdelOne = await confirmDangerAction({
        title: "Xóa CTV khỏi danh sách",
        message: "Hồ sơ CTV này sẽ bị xóa cùng toàn bộ ca rảnh đã đăng ký.",
        losses: ["1 hồ sơ CTV", "Toàn bộ ca rảnh đã đăng ký của người đó"],
        keyword: 'XOA NTV',
        confirmLabel: "Xóa CTV",
      });
      if (dcdelOne) {
      state.students = state.students.filter(s => s.id !== studentId);
      saveStudents();
      runFullSchedule();
      renderAll();
      showToast(`Đã xóa bạn ${student.fullName}!`, 'info');
      auditLog('STUDENT_DELETE', `Xoá CTV "${student.fullName}" (${student.studentId})`);
    }
  };

  /**
   * ==========================================================================
   * 1. GIAO DIỆN SÁNG / TỐI (DARK / LIGHT THEME SWITCHER - TASK 19)
   * ==========================================================================
   */
  function initThemeToggle() {
    const btnLight = elements.btnThemeLight || document.getElementById('btn-theme-light');
    const btnDark = elements.btnThemeDark || document.getElementById('btn-theme-dark');

    function applyTheme(theme) {
      if (theme === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.removeAttribute('data-theme');
      }
      try {
        localStorage.setItem('ts_scheduler_theme', theme);
      } catch (e) {}
      updateThemeUI(theme === 'dark');
    }

    function updateThemeUI(isDark) {
      // `aria-pressed` đi kèm class `active` (§3.5): công thức button group của
      // lô 2.7b chọn theo CẢ HAI, và trình đọc màn hình chỉ nghe được thuộc
      // tính này — class không nói lên trạng thái bật/tắt.
      if (btnLight) {
        btnLight.classList.toggle('active', !isDark);
        btnLight.setAttribute('aria-pressed', String(!isDark));
      }
      if (btnDark) {
        btnDark.classList.toggle('active', isDark);
        btnDark.setAttribute('aria-pressed', String(isDark));
      }
    }

    const currentDark = document.documentElement.getAttribute('data-theme') === 'dark';
    updateThemeUI(currentDark);

    if (btnLight) {
      btnLight.addEventListener('click', () => applyTheme('light'));
    }
    if (btnDark) {
      btnDark.addEventListener('click', () => applyTheme('dark'));
    }

    window.addEventListener('storage', (e) => {
      if (e.key === 'ts_scheduler_theme') {
        const isDark = e.newValue === 'dark';
        if (isDark) {
          document.documentElement.setAttribute('data-theme', 'dark');
        } else {
          document.documentElement.removeAttribute('data-theme');
        }
        updateThemeUI(isDark);
      }
    });
  }

  /**
   * ==========================================================================
   * 2. STICKY HERO TOOLBAR & BẢNG CHỈ SỐ NHANH (TASK 17)
   * ==========================================================================
   */
  function bindStickyHeroEvents() {
    elements.btnStickyAutoSchedule?.addEventListener('click', () => {
      elements.btnAutoSchedule?.click();
    });
    elements.btnStickyQuickCopy?.addEventListener('click', () => {
      elements.btnQuickCopySheet?.click();
    });
    elements.btnStickyOpenExcel?.addEventListener('click', () => {
      elements.btnOpenExcelModal?.click();
    });

    // Ẩn khi ở đỉnh trang, hiện mượt mà khi cuộn xuống quá 220px
    function handleScroll() {
      if (!elements.stickyHeroBar) return;
      if (window.scrollY > 220) {
        elements.stickyHeroBar.classList.add('sticky-active');
      } else {
        elements.stickyHeroBar.classList.remove('sticky-active');
      }
    }

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
  }

  function updateStickyHeroStats() {
    const total = state.students.length;
    if (elements.stickyStatStudents) {
      elements.stickyStatStudents.textContent = `${total} CTV`;
    }

    if (elements.stickyStatFilled) {
      if (state.monthSchedule?.weeks) {
        let totalFull = 0;
        let totalEmpty = 0;
        state.monthSchedule.weeks.forEach(w => {
          totalFull += w.summary?.fullShifts || 0;
          totalEmpty += (w.summary?.emptyShifts || 0) + (w.summary?.partialShifts || 0);
        });
        elements.stickyStatFilled.textContent = `${totalFull}/${getMonthShiftTotal()} ca`;
        if (elements.stickyStatEmpty && elements.stickyPillEmpty) {
          if (totalEmpty > 0) {
            elements.stickyStatEmpty.textContent = `${totalEmpty} ca chưa đủ`;
            elements.stickyPillEmpty.style.display = 'inline-flex';
          } else {
            elements.stickyPillEmpty.style.display = 'none';
          }
        }
      } else {
        const fullShifts = state.currentSchedule?.summary?.fullShifts || 0;
        const emptyShifts = (state.currentSchedule?.summary?.emptyShifts || 0) + (state.currentSchedule?.summary?.partialShifts || 0);
        elements.stickyStatFilled.textContent = `${fullShifts}/10 ca`;
        if (elements.stickyStatEmpty && elements.stickyPillEmpty) {
          if (emptyShifts > 0) {
            elements.stickyStatEmpty.textContent = `${emptyShifts} ca chưa đủ`;
            elements.stickyPillEmpty.style.display = 'inline-flex';
          } else {
            elements.stickyPillEmpty.style.display = 'none';
          }
        }
      }
    }
  }

  /**
   * ==========================================================================
   * 3. CHẾ ĐỘ XEM TOÀN CẢNH MA TRẬN 1 THÁNG (FULL-MONTH MASTER GRID - TASK 16)
   * ==========================================================================
   */
  function bindViewModeEvents() {
    elements.btnViewSingleWeek?.addEventListener('click', () => {
      switchViewMode('single');
    });
    elements.btnViewMasterMonth?.addEventListener('click', () => {
      switchViewMode('master');
    });

    // Nút cuộn trái / phải
    elements.btnMasterScrollLeft?.addEventListener('click', () => {
      const scrollStep = (elements.adminMasterMonthContainer?.querySelector('.master-week-section')?.offsetWidth || 1180) + 24;
      elements.adminMasterMonthContainer?.scrollBy({ left: -scrollStep, behavior: 'smooth' });
    });
    elements.btnMasterScrollRight?.addEventListener('click', () => {
      const scrollStep = (elements.adminMasterMonthContainer?.querySelector('.master-week-section')?.offsetWidth || 1180) + 24;
      elements.adminMasterMonthContainer?.scrollBy({ left: scrollStep, behavior: 'smooth' });
    });

    // Chuyển kiểu hiển thị: Cuộn Ngang ↔ Xếp Dọc
    elements.btnLayoutHorizontal?.addEventListener('click', () => {
      elements.btnLayoutHorizontal.classList.add('active');
      elements.btnLayoutVertical?.classList.remove('active');
      elements.adminMasterMonthContainer?.classList.remove('layout-vertical');
      elements.adminMasterMonthContainer?.classList.add('layout-horizontal');
    });
    elements.btnLayoutVertical?.addEventListener('click', () => {
      elements.btnLayoutVertical.classList.add('active');
      elements.btnLayoutHorizontal?.classList.remove('active');
      elements.adminMasterMonthContainer?.classList.remove('layout-horizontal');
      elements.adminMasterMonthContainer?.classList.add('layout-vertical');
    });

    // Chip chuyển nhanh Tuần 1 -> Tuần N (chip được dựng lại theo tháng trong
    // renderMasterMonthGrid, nên listener phải uỷ quyền trên thẻ bọc).
    document.getElementById('master-nav-chips')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.master-chip-btn');
      if (!btn) return;
      const weekNum = parseInt(btn.dataset.jumpWeek, 10);
      const targetSec = document.getElementById(`master-week-section-${weekNum}`);
      if (targetSec && elements.adminMasterMonthContainer) {
        if (elements.adminMasterMonthContainer.classList.contains('layout-horizontal')) {
          const offsetLeft = targetSec.offsetLeft - elements.adminMasterMonthContainer.offsetLeft;
          elements.adminMasterMonthContainer.scrollTo({ left: offsetLeft, behavior: 'smooth' });
        } else {
          targetSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
      document.querySelectorAll('.master-chip-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });

    // Kéo trượt chuột (Mouse Drag to Scroll) & Lăn chuột ngang (Mouse Wheel)
    const container = elements.adminMasterMonthContainer;
    if (container) {
      let isDown = false;
      let startX = 0;
      let scrollLeft = 0;

      container.addEventListener('mousedown', (e) => {
        if (e.target.closest('button') || e.target.closest('a') || e.target.closest('.modal-content')) return;
        isDown = true;
        startX = e.pageX - container.offsetLeft;
        scrollLeft = container.scrollLeft;
      });

      window.addEventListener('mouseup', () => { isDown = false; });
      container.addEventListener('mouseleave', () => { isDown = false; });

      container.addEventListener('mousemove', (e) => {
        if (!isDown || !container.classList.contains('layout-horizontal')) return;
        e.preventDefault();
        const x = e.pageX - container.offsetLeft;
        const walk = (x - startX) * 1.5;
        container.scrollLeft = scrollLeft - walk;
      });

      // Lăn chuột dọc chuyển thành cuộn ngang tự nhiên khi rê chuột trong bảng
      container.addEventListener('wheel', (e) => {
        if (container.classList.contains('layout-horizontal') && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          container.scrollLeft += e.deltaY;
        }
      }, { passive: false });

      // Tự động kích hoạt chip tuần tương ứng khi cuộn tới
      container.addEventListener('scroll', () => {
        if (!container.classList.contains('layout-horizontal')) return;
        const sections = container.querySelectorAll('.master-week-section');
        let currentWeek = 1;
        sections.forEach((sec, idx) => {
          const offset = sec.offsetLeft - container.offsetLeft;
          if (container.scrollLeft >= offset - 150) {
            currentWeek = idx + 1;
          }
        });
        document.querySelectorAll('.master-chip-btn').forEach(b => {
          b.classList.toggle('active', parseInt(b.dataset.jumpWeek, 10) === currentWeek);
        });
      }, { passive: true });
    }
  }

  function switchViewMode(mode) {
    state.viewMode = mode;
    if (elements.btnViewSingleWeek) {
      elements.btnViewSingleWeek.classList.toggle('active', mode === 'single');
    }
    if (elements.btnViewMasterMonth) {
      elements.btnViewMasterMonth.classList.toggle('active', mode === 'master');
    }

    if (mode === 'single') {
      if (elements.adminSingleWeekControls) elements.adminSingleWeekControls.style.display = 'flex';
      if (elements.adminSingleWeekWrapper) elements.adminSingleWeekWrapper.style.display = 'block';
      if (elements.adminMasterMonthWrapper) elements.adminMasterMonthWrapper.style.display = 'none';
      renderTimetable();
    } else {
      if (elements.adminSingleWeekControls) elements.adminSingleWeekControls.style.display = 'none';
      if (elements.adminSingleWeekWrapper) elements.adminSingleWeekWrapper.style.display = 'none';
      if (elements.adminMasterMonthWrapper) elements.adminMasterMonthWrapper.style.display = 'block';
      renderMasterMonthGrid();
    }
  }

  function renderMasterMonthGrid() {
    if (!elements.adminMasterMonthContainer) return;

    const curMonth = state.currentMonth || 10;
    const curYear = state.currentYear || 2026;

    // Khung tháng trống để VẼ (không ghi vào state/localStorage).
    // Nhờ vậy tháng chưa xếp lịch vẫn có đủ 40 ô bấm được để gán tay,
    // không cần nút "tạo lịch trống" riêng.
    const buildBlankMonthForRender = () => {
      const capacityCfg = getMonthCapacity(curMonth, curYear);
      const weeks = [];
      // N tuần, không phải 4: một tháng 5 tuần chưa xếp lịch mà chỉ vẽ 4 lưới
      // thì tuần 5 KHÔNG thể gán tay được ở đâu cả.
      const blankWeekCount = getWeekCount(curMonth, curYear);
      for (let w = 1; w <= blankWeekCount; w++) {
        const scheduleTable = {};
        (SHIFTS || []).forEach(shift => {
          scheduleTable[shift.id] = {
            shiftId: shift.id,
            shiftInfo: shift,
            capacity: capacityCfg.peoplePerShift,
            oldMember: null,
            newMember: null,
            thirdMember: null,
            status: 'empty'
          };
        });
        weeks.push({ weekNumber: w, month: curMonth, year: curYear, scheduleTable });
      }
      return { month: curMonth, year: curYear, weeks };
    };

    let blankNotice = '';

    if (!state.monthSchedule || !state.monthSchedule.weeks || state.monthSchedule.weeks.length === 0) {
      if (state.students.length === 0) {
        elements.adminMasterMonthContainer.innerHTML = `
          <div style="text-align: center; padding: 3rem 1.5rem; background: var(--bg-card); border: 1px dashed var(--border-color); border-radius: var(--radius-md); width: 100%;">
            <div style="font-size: 2.5rem; margin-bottom: 0.5rem;">📅</div>
            <h3 style="font-size: 1.15rem; color: var(--text-main); margin-bottom: 0.35rem;">Chưa Có Bảng Phân Công Tháng ${String(curMonth).padStart(2, '0')}/${curYear}</h3>
            <p style="font-size:0.88rem; color:#b45309; margin-bottom:0.75rem;">
              ⚠️ Danh sách CTV đang rỗng — hãy nhập CSV hoặc đăng nhập Google để kéo 58 CTV trước, rồi mới gán tay được.
            </p>
            <button type="button" class="btn btn-secondary" onclick="document.getElementById('btn-open-import-modal')?.click()">
              📥 Nhập Danh Sách CTV
            </button>
            <button type="button" class="btn btn-primary" style="margin-left: 0.5rem;" onclick="document.getElementById('btn-admin-auto-schedule')?.click()">
              <span>⚡ Phân Bổ Ngay</span>
            </button>
          </div>
        `;
        return;
      }

      blankNotice = `
        <div class="admin-blank-month-notice">
          <span>✍️ <strong>Tháng ${String(curMonth).padStart(2, '0')}/${curYear} chưa có lịch.</strong>
          Bấm trực tiếp vào ô ca bên dưới để gán tay bất kỳ CTV nào (kể cả người chưa đăng ký rảnh).</span>
          <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('btn-admin-auto-schedule')?.click()">
            ⚡ Tự động phân bổ
          </button>
        </div>
      `;
    }

    // Tháng trống -> dùng khung tạm để vẽ; tháng có lịch -> dùng dữ liệu thật.
    const monthData = (state.monthSchedule && state.monthSchedule.weeks && state.monthSchedule.weeks.length > 0)
      ? state.monthSchedule
      : buildBlankMonthForRender();

    // Lịch đã lưu cùng tháng này là nguồn sự thật cho ngày của nó.
    const helperForMaster = getCalendarHelper();
    let calendarWeeks = [];
    if (helperForMaster && typeof helperForMaster.getStoredWeeks === 'function') {
      calendarWeeks = helperForMaster.getStoredWeeks(monthData) || [];
    }
    if (calendarWeeks.length === 0) calendarWeeks = getCalendarWeeks(curMonth, curYear);
    if (calendarWeeks.length === 0 && monthData.calendarWeeks) calendarWeeks = monthData.calendarWeeks;

    const holidayLabel = getHolidayLabel();

    // Chip "chuyển nhanh tuần": đúng N chip của tháng đang mở. Bản cũ dùng 4
    // chip tĩnh nên tuần 5 có lưới nhưng không có chip, và bộ đồng bộ cuộn
    // ngang lại tô sáng chip 4 khi tuần 5 đang ở trên màn hình.
    const chipHost = document.getElementById('master-nav-chips');
    if (chipHost) {
      chipHost.innerHTML = monthData.weeks.map((weekObj, wIdx) => {
        const num = Number(weekObj && weekObj.weekNumber) || (wIdx + 1);
        const cal = calendarWeeks[wIdx] || null;
        const title = cal ? ` title="${cal.startDateStr} - ${cal.endDateStr}"` : '';
        return `<button type="button" class="master-chip-btn${wIdx === 0 ? ' active' : ''}" data-jump-week="${num}"${title}>Tuần ${num}</button>`;
      }).join('');
    }

    const days = [
      { key: 'T2', name: 'Thứ Hai', sub: 'Thứ 2' },
      { key: 'T3', name: 'Thứ Ba', sub: 'Thứ 3' },
      { key: 'T4', name: 'Thứ Tư', sub: 'Thứ 4' },
      { key: 'T5', name: 'Thứ Năm', sub: 'Thứ 5' },
      { key: 'T6', name: 'Thứ Sáu', sub: 'Thứ 6' }
    ];

    let html = blankNotice;

    monthData.weeks.forEach((weekObj, wIdx) => {
      const weekNum = Number(weekObj && weekObj.weekNumber) || (wIdx + 1);
      const weekCal = calendarWeeks[wIdx] || null;
      // Năm lấy từ NGÀY THẬT của tuần, không phải curYear: tuần 5 của 12/2026
      // kết thúc 01/01/2027, dán "/2026" vào là sai năm trên bản in.
      const weekEndYear = weekCal
        ? ((weekCal.endFullDate && String(weekCal.endFullDate).slice(0, 4)) || curYear)
        : curYear;
      const dateRangeStr = weekCal ? ` (${weekCal.startDateStr} - ${weekCal.endDateStr}/${weekEndYear})` : '';
      const schedule = weekObj.scheduleTable || {};
      const fullCount = weekObj.summary?.fullShifts || 0;
      const closedShiftIds = getClosedShiftIds(weekCal);
      const openShiftCount = Math.max(
        ((SHIFTS && SHIFTS.length) ? SHIFTS.length : 10) - closedShiftIds.length,
        0
      );

      let gridHtml = '';
      gridHtml += `<div class="grid-cell grid-header"><span class="day-name">Ca / Ngày</span></div>`;
      days.forEach(day => {
        const dayInfo = weekCal?.days?.[day.key];
        const dateStr = dayInfo ? dayInfo.dateStr : '';
        const isHolidayDay = !!(dayInfo && dayInfo.holiday);
        gridHtml += `
          <div class="grid-cell grid-header${isHolidayDay ? ' is-holiday' : ''}">
            <span class="day-name">${day.name}</span>
            <span class="day-sub" style="font-weight:700; color:var(--primary); font-size:0.75rem; background:rgba(99,102,241,0.1); padding:2px 6px; border-radius:4px; margin-top:2px; display:inline-block;">📅 ${dateStr || day.sub}</span>
            ${isHolidayDay ? `<span class="day-holiday-tag">${holidayLabel}</span>` : ''}
          </div>
        `;
      });

      // Sáng (07:30 - 11:30)
      gridHtml += `
        <div class="grid-cell period-cell">
          <span class="period-name">☀️ Sáng</span>
          <span class="period-time">07:30 - 11:30</span>
        </div>
      `;
      days.forEach(day => {
        const shiftId = `${day.key}_S`;
        const slot = schedule[shiftId];
        gridHtml += renderShiftSlotHtmlForWeek(shiftId, slot, weekNum, closedShiftIds);
      });

      // Chiều (13:00 - 16:30)
      gridHtml += `
        <div class="grid-cell period-cell">
          <span class="period-name">🌤️ Chiều</span>
          <span class="period-time">13:00 - 16:30</span>
        </div>
      `;
      days.forEach(day => {
        const shiftId = `${day.key}_C`;
        const slot = schedule[shiftId];
        gridHtml += renderShiftSlotHtmlForWeek(shiftId, slot, weekNum, closedShiftIds);
      });

      html += `
        <div class="master-week-section" id="master-week-section-${weekNum}">
          <div class="master-week-header">
            <div class="master-week-title">
              <span>🗓️ Tuần ${weekNum}${dateRangeStr} (${openShiftCount} Ca Trực${closedShiftIds.length > 0 ? ` · ${holidayLabel}` : ''})</span>
              <span class="badge master-week-badge ${fullCount >= openShiftCount ? 'is-full' : 'is-warning'}">
                ${fullCount >= openShiftCount ? `✓ Đủ ${openShiftCount}/${openShiftCount} ca` : `⚠️ Đã lấp đầy ${fullCount}/${openShiftCount} ca`}
              </span>
            </div>
            <button type="button" class="btn btn-secondary btn-sm master-week-open" onclick="window.adminQuickSwitchToSingleWeek(${weekNum})">
              <span>Xem riêng tuần ${weekNum} →</span>
            </button>
          </div>
          <div class="timetable-wrapper">
            <div class="timetable-grid">
              ${gridHtml}
            </div>
          </div>
        </div>
      `;
    });

    elements.adminMasterMonthContainer.innerHTML = html;
  }

  function renderShiftSlotHtmlForWeek(shiftId, slot, weekNum, closedShiftIds) {
    return buildShiftSlotCardHtml(shiftId, slot, weekNum, closedShiftIds);
  }

  window.adminQuickSwitchToSingleWeek = function(w) {
    switchViewMode('single');
    switchAdminWeek(w);
  };

  /**
   * ==========================================================================
   * 4. NHẬP DANH SÁCH SINH VIÊN TỪ EXCEL / CSV (TASK 18)
   * ==========================================================================
   */
  function bindImportEvents() {
    elements.btnOpenImportModal?.addEventListener('click', () => openImportModal('roster'));
    elements.btnOpenFormImport?.addEventListener('click', () => openImportModal('google_form'));
    elements.btnCloseImportModal?.addEventListener('click', closeImportModal);
    elements.btnCancelImport?.addEventListener('click', closeImportModal);
    elements.btnDownloadImportTemplate?.addEventListener('click', downloadImportTemplateCsv);

    elements.importModal?.addEventListener('click', (e) => {
      if (e.target === elements.importModal) closeImportModal();
    });

    const dropzone = elements.importFileDropzone;
    const fileInput = elements.inputImportFile;

    dropzone?.addEventListener('click', () => {
      fileInput?.click();
    });

    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });

    dropzone?.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragover');
    });

    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) {
        handleImportFileSelect(files[0]);
      }
    });

    fileInput?.addEventListener('change', (e) => {
      const files = e.target?.files;
      if (files && files.length > 0) {
        handleImportFileSelect(files[0]);
      }
    });

    elements.btnConfirmImport?.addEventListener('click', confirmImportStudents);
  }

  /**
   * Lịch tuần của tháng đang mở, dùng cho PHẦN CHỮ và BẢNG XEM TRƯỚC của hộp
   * thoại nhập Google Form. Số tuần (4 hoặc 5) chỉ được hỏi MonthCalendarHelper,
   * không suy ra từ hằng số 4 hay từ ngày hôm nay.
   */
  function getImportMonthCalendar() {
    const month = state.currentMonth || 10;
    const year = state.currentYear || 2026;
    const helper = window.MonthCalendarHelper
      || (window.SchedulerEngine && window.SchedulerEngine.MonthCalendarHelper);
    const weeks = (helper && typeof helper.getMonthWeeks === 'function')
      ? (helper.getMonthWeeks(month, year) || [])
      : [];
    const dmy = (full) => {
      const m = String(full || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
    };
    const first = weeks[0];
    const last = weeks[weeks.length - 1];
    return {
      month,
      year,
      monthLabel: `Tháng ${String(month).padStart(2, '0')}/${year}`,
      weekCount: weeks.length,
      rangeLabel: first && last ? `${dmy(first.startFullDate)} → ${dmy(last.endFullDate)}` : '',
      weeks
    };
  }

  function openImportModal(mode) {
    state.importMode = mode === 'google_form' ? 'google_form' : 'roster';
    // Chế độ admin CHỌN khi mở hộp; state.importMode chỉ là kết quả của file
    // vừa đọc. Gộp làm một thì một file form tự nhận dạng xong là hộp "dính"
    // chế độ form và file danh sách chọn tiếp bị chặn.
    state.importModeRequested = state.importMode;
    state.importedCandidates = [];
    if (elements.importPreviewSection) elements.importPreviewSection.style.display = 'none';
    if (elements.importPreviewTbody) elements.importPreviewTbody.innerHTML = '';
    if (elements.importValidationBox) {
      elements.importValidationBox.style.display = 'none';
      elements.importValidationBox.innerHTML = '';
    }
    if (elements.btnConfirmImport) {
      elements.btnConfirmImport.disabled = true;
      elements.btnConfirmImport.style.opacity = '0.6';
    }
    if (elements.inputImportFile) elements.inputImportFile.value = '';

    const hint = document.getElementById('import-mode-hint');
    if (hint) {
      const cal = getImportMonthCalendar();
      const weekText = cal.weekCount > 0
        ? `${cal.weekCount} tuần${cal.rangeLabel ? ` (${escapeHtml(cal.rangeLabel)})` : ''}`
        : 'các tuần của tháng';
      hint.innerHTML = state.importMode === 'google_form'
        ? `<strong>Google Form → ${escapeHtml(cal.monthLabel)}:</strong> chọn file CSV phản hồi có cột Họ và tên, MSSV và các cột tuần. `
          + `Nhận CẢ HAI mẫu: “Ngày … — Chọn các buổi có thể làm” (mẫu cũ) và “Đăng ký ca: Tuần N (dd/mm - dd/mm)” (mẫu mới). `
          + `Mỗi lựa chọn được ánh xạ theo NGÀY THẬT vào ${weekText}, nên ngày đầu/cuối rơi sang tháng khác vẫn vào đúng tuần; ngày nghỉ lễ bị bỏ qua.`
        : 'File danh sách CTV: Họ và tên, MSSV, SĐT, Vai trò, Các ca rảnh. Nếu chọn file phản hồi Google Form, hệ thống vẫn tự nhận dạng.';
    }
    const replaceRadio = document.getElementById('import-mode-replace');
    if (replaceRadio) replaceRadio.disabled = state.importMode === 'google_form';
    const mergeRadio = document.getElementById('import-mode-merge');
    if (mergeRadio) mergeRadio.checked = true;

    elements.importModal?.classList.add('active');
  }

  function closeImportModal() {
    elements.importModal?.classList.remove('active');
    state.importedCandidates = [];
  }

  /**
   * Mở nhập Google Form từ bất kỳ tab nào (nút sticky / hero).
   * Chuyển sang tab Quản Lý Sinh Viên nếu cần rồi mở đúng chế độ form.
   */
  window.adminOpenFormImport = function() {
    try {
      if (typeof window.adminCloseCloudSyncModal === 'function') {
        window.adminCloseCloudSyncModal();
      }
    } catch (e) {}
    const tab = document.getElementById('btn-tab-students');
    if (tab && !tab.classList.contains('active')) {
      tab.click();
    }
    setTimeout(() => openImportModal('google_form'), 100);
  };

  function openShiftCapacityModal(monthArg, yearArg, opts) {
    const month = parseInt(monthArg, 10) || state.currentMonth || 10;
    const year = parseInt(yearArg, 10) || state.currentYear || 2026;
    const cfg = getMonthCapacity(month, year);
    const modal = document.getElementById('modal-shift-capacity');
    if (!modal) return;

    const isNewMonth = !!(opts && opts.isNewMonth);
    const label = document.getElementById('shift-capacity-month-label');
    if (label) {
      label.textContent = isNewMonth
        ? `Tháng ${String(month).padStart(2, '0')}/${year} chưa có lịch — chọn 1 hoặc 2 người/ca`
        : `Tháng ${String(month).padStart(2, '0')}/${year} — áp dụng cho cả ${getWeekCount(month, year)} tuần`;
    }
    modal.querySelectorAll('input[name="shiftCapacityMode"]').forEach(radio => {
      radio.checked = Number(radio.value) === cfg.peoplePerShift;
    });
    const rerun = document.getElementById('shift-capacity-rerun');
    if (rerun) rerun.checked = true;
    modal.style.display = 'flex';
    modal.classList.add('active');
  }

  function closeShiftCapacityModal() {
    const modal = document.getElementById('modal-shift-capacity');
    if (!modal) return;
    modal.style.display = 'none';
    modal.classList.remove('active');
  }

  function saveShiftCapacityFromModal() {
    const month = state.currentMonth || 10;
    const year = state.currentYear || 2026;
    const modeRadio = document.querySelector('input[name="shiftCapacityMode"]:checked');
    const peoplePerShift = modeRadio && modeRadio.value === '1' ? 1 : 2;
    const rerun = document.getElementById('shift-capacity-rerun');
    const shouldRerun = !rerun || rerun.checked;

    saveMonthCapacity(month, year, { peoplePerShift });
    closeShiftCapacityModal();

    const monthLabel = `Tháng ${String(month).padStart(2, '0')}/${year}`;
    if (shouldRerun) {
      runFullSchedule();
      renderAll();
      showToast(
        `Đã lưu ${peoplePerShift} người/ca cho ${monthLabel} và xếp lại lịch (giữ nguyên ca gán tay).`,
        'success',
        7000
      );
    } else {
      renderAll();
      showToast(
        `Đã lưu cấu hình ${peoplePerShift} người/ca cho ${monthLabel}. Bấm Xếp tự động để áp dụng.`,
        'info',
        7000
      );
    }
  }

  window.adminOpenShiftCapacityModal = openShiftCapacityModal;
  window.adminCloseShiftCapacityModal = closeShiftCapacityModal;

  function bindShiftCapacityEvents() {
    document.getElementById('btn-month-capacity-1')?.addEventListener('click', () => setMonthCapacityQuick(1));
    document.getElementById('btn-month-capacity-2')?.addEventListener('click', () => setMonthCapacityQuick(2));
    document.getElementById('btn-shift-capacity-close')?.addEventListener('click', closeShiftCapacityModal);
    document.getElementById('btn-shift-capacity-cancel')?.addEventListener('click', closeShiftCapacityModal);
    document.getElementById('btn-shift-capacity-save')?.addEventListener('click', saveShiftCapacityFromModal);
    document.getElementById('modal-shift-capacity')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeShiftCapacityModal();
    });
  }

  function downloadImportTemplateCsv() {
    const csvContent = '\uFEFF' + [
      'Họ và Tên,Mã Số Sinh Viên,Số Điện Thoại,Các Ca Rảnh (cách nhau bởi dấu phẩy)',
      'Nguyễn Văn A,2102001,0912345678,"T2_S, T2_C, T3_S, T4_C, T5_S, T6_C"',
      'Trần Thị Bích,2302002,0987654321,"T2_S, T3_S, T4_S, T5_S, T6_S"',
      'Lê Hoàng Cường,2102003,0934567890,"T2_S, T3_C, T4_S, T4_C, T5_S, T6_S"'
    ].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mau_danh_sach_ctv_tvts.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Đã tải xuống file mẫu CSV chuẩn UTF-8!', 'success');
  }

  /** Vẽ hộp lỗi/cảnh báo của lần phân tích CSV gần nhất. */
  function renderImportValidation(report) {
    const box = elements.importValidationBox;
    if (!box) return;
    const errors = (report && report.errors) || [];
    const warnings = (report && report.warnings) || [];
    const unknownIds = (report && report.unmatchedStudentIds) || [];
    if (errors.length === 0 && warnings.length === 0 && unknownIds.length === 0) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }

    const stats = (report && report.stats) || {};
    const summary = `Đã đọc ${stats.totalRows || 0} dòng: ${stats.validRows || 0} hợp lệ, `
      + `${stats.duplicateRows || 0} trùng MSSV, ${stats.ignoredRows || 0} bị bỏ qua`
      + `${stats.roleColumnFound === false ? ', không thấy cột vai trò' : ''}.`;

    const errorsHtml = errors.length
      ? `<div class="tonal-banner-title">🚫 ${errors.length} lỗi chặn nhập:</div>
         <ul>${errors.map(msg => `<li>${escapeHtml(msg)}</li>`).join('')}</ul>`
      : '';
    const warningsHtml = warnings.length
      ? `<div class="tonal-banner-title">⚠️ ${warnings.length} cảnh báo (vẫn có thể nhập):</div>
         <ul>${warnings.map(msg => `<li>${escapeHtml(msg)}</li>`).join('')}</ul>`
      : '';
    // Liệt kê ĐẦY ĐỦ các MSSV lạ để admin tự quyết định (thêm CTV mới hay sửa
    // MSSV trong phản hồi), thay vì chỉ thấy câu cảnh báo cắt còn 8 mã.
    const unknownHtml = unknownIds.length
      ? `<div class="tonal-banner-title">🆔 ${unknownIds.length} MSSV chưa có trong danh sách CTV (không được nhập):</div>
         <ul>${unknownIds.map(id => `<li><code>${escapeHtml(id)}</code></li>`).join('')}</ul>`
      : '';

    // Có lỗi chặn → banner đỏ, chỉ có cảnh báo → banner vàng. Trước A10 cả hai
    // trường hợp đều là một hộp vàng với sáu mã hex viết cứng trong template.
    box.classList.toggle('tonal-banner--error', errors.length > 0);
    box.classList.toggle('tonal-banner--warn', errors.length === 0);
    box.innerHTML = `<div class="tonal-banner-note">${escapeHtml(summary)}</div>`
      + errorsHtml + warningsHtml + unknownHtml;
    box.style.display = 'block';
  }

  function handleImportFileSelect(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      showToast('Vui lòng chọn file định dạng .CSV (UTF-8)!', 'warning');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result;
      if (typeof text === 'string') {
        // Tự nhận dạng file phản hồi Google Form (4 hoặc 5 cột tuần, mẫu cũ
        // "Ngày … — Chọn các buổi" hoặc mẫu mới "Đăng ký ca: Tuần N (…)")
        // hoặc file danh sách CTV thông thường. Nút "Nhập Google Form" chỉ
        // gợi ý trước; nội dung file vẫn là yếu tố quyết định.
        const detectedForm = isGoogleFormResponseCsv(text);
        const useForm = detectedForm || state.importModeRequested === 'google_form';
        const report = useForm
          ? analyzeGoogleFormCsv(text, { month: state.currentMonth, year: state.currentYear })
          : analyzeStudentsCsv(text);
        report.mode = useForm ? 'google_form' : 'roster';
        state.importMode = report.mode;
        if (useForm && !detectedForm && report.errors.length > 0) {
          report.errors.push('File này không giống phản hồi Google Form (có thể là file danh sách CTV). '
            + 'Nếu đúng là danh sách, đóng hộp này và dùng nút “Nhập CSV danh sách”.');
        }
        // Ca rảnh trên máy thuộc một tháng MỚI HƠN tháng đang xem: nhập form
        // sẽ đè ca của tháng mới bằng ánh xạ của tháng cũ và kéo lùi khoá
        // tháng; chuyển lại tháng mới là resetAvailabilityIfNewMonth xoá sạch
        // ca rảnh của MỌI CTV. Danh sách CTV thì chỉ cập nhật tên/SĐT/vai trò.
        const aheadKey = getAvailabilityMonthAheadOfView();
        if (aheadKey) {
          const aheadLabel = formatAvailabilityMonthLabel(aheadKey);
          const viewLabel = `${String(state.currentMonth || 10).padStart(2, '0')}/${state.currentYear || 2026}`;
          if (useForm) {
            report.errors.push(`Ca rảnh hiện thuộc tháng ${aheadLabel}, mới hơn tháng đang xem ${viewLabel}. `
              + `Không thể nhập Google Form cho tháng cũ — chuyển sang tháng ${aheadLabel} để nhập.`);
          } else {
            report.warnings.push(`Đang xem tháng ${viewLabel} nhưng ca rảnh hiện thuộc tháng ${aheadLabel}: `
              + 'chỉ cập nhật Họ tên, SĐT, Vai trò; ca rảnh trong file KHÔNG được nhập và ca rảnh đang có được giữ nguyên.');
          }
        }
        // "Thay thế" xoá cả danh sách lẫn ca rảnh — trái với lời hứa "ca rảnh
        // được giữ nguyên" ở trên khi ca rảnh thuộc tháng mới hơn: tắt luôn.
        const replaceRadio = document.getElementById('import-mode-replace');
        if (replaceRadio) {
          const blockReplace = useForm || Boolean(aheadKey);
          replaceRadio.disabled = blockReplace;
          if (blockReplace && replaceRadio.checked) {
            replaceRadio.checked = false;
            const mergeRadio = document.getElementById('import-mode-merge');
            if (mergeRadio) mergeRadio.checked = true;
          }
        }
        renderImportValidation(report);

        if (report.errors.length > 0) {
          state.importedCandidates = [];
          if (elements.importPreviewSection) elements.importPreviewSection.style.display = 'none';
          if (elements.importPreviewTbody) elements.importPreviewTbody.innerHTML = '';
          if (elements.btnConfirmImport) {
            elements.btnConfirmImport.disabled = true;
            elements.btnConfirmImport.style.opacity = '0.6';
          }
          showToast(`File CSV có ${report.errors.length} lỗi. Vui lòng sửa file rồi chọn lại!`, 'error', 6500);
          return;
        }

        if (report.candidates.length === 0) {
          if (elements.btnConfirmImport) {
            elements.btnConfirmImport.disabled = true;
            elements.btnConfirmImport.style.opacity = '0.6';
          }
          showToast('Không đọc được dữ liệu sinh viên nào từ file. Vui lòng kiểm tra lại cấu trúc file!', 'error');
          return;
        }

        state.importedCandidates = report.candidates;
        renderImportPreview(report.candidates, file.name);
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  /**
   * Khoá 'YYYY-MM' của ca rảnh khi nó MỚI HƠN tháng đang xem, '' nếu không.
   * (Xem lại tháng đã qua thì ca rảnh trên máy vẫn là của tháng mới.)
   */
  function getAvailabilityMonthAheadOfView() {
    const stored = readAvailabilityMonthKey();
    const viewed = monthKeyOf(state.currentMonth || 10, state.currentYear || 2026);
    return (/^\d{4}-\d{2}$/.test(stored || '') && stored > viewed) ? stored : '';
  }

  /** '2026-12' → '12/2026'. */
  function formatAvailabilityMonthLabel(key) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    return m ? `${m[2]}/${m[1]}` : String(key || '');
  }

  // Bộ phân tích CSV nằm ở js/csv_import.js. Khởi tạo lười để các test nạp
  // admin.js riêng lẻ (không cần CSV) vẫn chạy khi chưa có window.CsvImport.
  let csvImporter = null;
  function getCsvImporter() {
    if (!csvImporter) {
      if (!window.CsvImport) throw new Error('Thiếu js/csv_import.js (phải nạp trước js/admin.js).');
      csvImporter = window.CsvImport.create({ state });
    }
    return csvImporter;
  }
  const parseStudentsCsv = csvText => getCsvImporter().parseStudentsCsv(csvText);
  const analyzeStudentsCsv = csvText => getCsvImporter().analyzeStudentsCsv(csvText);
  const isGoogleFormResponseCsv = csvText => getCsvImporter().isGoogleFormResponseCsv(csvText);
  const analyzeGoogleFormCsv = (csvText, options) => getCsvImporter().analyzeGoogleFormCsv(csvText, options);

  function renderImportPreview(candidates, filename) {
    if (!elements.importPreviewSection || !elements.importPreviewTbody) return;

    const isForm = state.importMode === 'google_form';
    const cal = getImportMonthCalendar();
    // Số cột tuần trong phần đếm "T1..TN" đi theo LỊCH THÁNG, không cố định 4.
    const previewWeekNums = cal.weeks.map(w => w.weekNumber);
    elements.importPreviewSection.style.display = 'block';
    if (elements.importFileNameLabel) {
      elements.importFileNameLabel.textContent = `File: ${filename}`;
    }
    if (elements.importPreviewCountLabel) {
      elements.importPreviewCountLabel.textContent = isForm
        ? `📋 Google Form → ${cal.monthLabel} (${cal.weekCount} tuần${cal.rangeLabel ? `, ${cal.rangeLabel}` : ''}): ${candidates.length} sinh viên`
        : `📋 Nhận diện được: ${candidates.length} sinh viên hợp lệ`;
    }

    elements.importPreviewTbody.innerHTML = candidates.map((c, idx) => {
      let statusBadge = c.isExisting
        ? `<span class="badge" style="background:#fef3c7; color:#92400e;">🔄 Ghi đè</span>`
        : `<span class="badge" style="background:#d1fae5; color:#065f46;">🌱 Thêm mới</span>`;
      if (c.clearAvailability) {
        statusBadge = '<span class="badge import-badge-clear">🧹 Xoá ca rảnh</span>';
      }
      // Tên trong form khác tên trong danh sách: hiện CẢ HAI để admin bắt
      // được MSSV gõ nhầm sang người khác trước khi xác nhận.
      const formNameNote = c.nameMismatch && c.formFullName
        ? `<span class="import-form-name">Tên trong form: ${escapeHtml(c.formFullName)}</span>`
        : '';
      let shiftCell = `<strong style="color:var(--primary);">${c.availableShifts.length}</strong> ca`;
      if (isForm && c.monthlyAvailableShifts && previewWeekNums.length > 0) {
        const perWeek = previewWeekNums
          .map(n => `T${n}: ${(c.monthlyAvailableShifts[n] || []).length}`)
          .join(' · ');
        shiftCell = `<strong style="color:var(--primary);">${c.availableShifts.length}</strong> ca
          <span style="font-size:0.75rem; color:var(--text-muted); display:block;">${perWeek}</span>`;
      }

      return `
        <tr>
          <td>${idx + 1}</td>
          <td><strong>${escapeHtml(c.fullName)}</strong>${formNameNote}</td>
          <td><code>${escapeHtml(c.studentId)}</code></td>
          <td>${escapeHtml(c.phone || '-')}</td>
          <td>${shiftCell}</td>
          <td>${statusBadge}</td>
        </tr>
      `;
    }).join('');

    if (elements.btnConfirmImport) {
      elements.btnConfirmImport.disabled = false;
      elements.btnConfirmImport.style.opacity = '1';
      elements.btnConfirmImport.innerHTML = isForm
        ? `<span>☁️ Nhập Google Form &amp; Tự Lưu (${candidates.length} Sinh Viên)</span>`
        : `<span>☁️ Xác Nhận Nạp &amp; Tự Lưu (${candidates.length} Sinh Viên)</span>`;
    }
  }

  async function confirmImportStudents() {
    const candidates = state.importedCandidates || [];
    if (candidates.length === 0) return;

    const isFormImport = state.importMode === 'google_form';
    const modeRadio = document.querySelector('input[name="importMode"]:checked');
    const isReplace = !isFormImport && modeRadio && modeRadio.value === 'replace';

    // Đang xem tháng CŨ hơn tháng của ca rảnh (vd ca rảnh 12/2026 đã thu, admin
    // lùi về 11/2026): KHÔNG đụng ca rảnh và KHÔNG kéo lùi khoá tháng — kéo lùi
    // là lần chuyển lại tháng mới xoá sạch ca rảnh của mọi CTV.
    const availabilityAheadKey = getAvailabilityMonthAheadOfView();
    const keepAvailability = Boolean(availabilityAheadKey);
    if (keepAvailability && isFormImport) {
      showToast(`Ca rảnh hiện thuộc tháng ${formatAvailabilityMonthLabel(availabilityAheadKey)}. `
        + 'Không thể nhập Google Form khi đang xem tháng cũ hơn.', 'error', 8000);
      return;
    }
    if (keepAvailability && isReplace) {
      showToast(`Ca rảnh hiện thuộc tháng ${formatAvailabilityMonthLabel(availabilityAheadKey)}. `
        + 'Không thể THAY THẾ danh sách khi đang xem tháng cũ hơn (ca rảnh sẽ mất) — '
        + `chọn “Gộp thêm / Cập nhật” hoặc chuyển sang tháng ${formatAvailabilityMonthLabel(availabilityAheadKey)} trước.`, 'error', 8000);
      return;
    }

    if (isReplace) {
      const ok = await confirmDangerAction({
        title: "Thay thế toàn bộ danh sách CTV",
        message: "Toàn bộ danh sách hiện tại sẽ bị XÓA và thay bằng danh sách trong file. Ca rảnh đã đăng ký của CTV cũ cũng mất theo.",
        losses: ["Toàn bộ danh sách CTV đang có trong hệ thống", "Toàn bộ ca rảnh đã đăng ký của CTV cũ"],
        keyword: 'THAY THE',
        confirmLabel: "Thay thế toàn bộ",
      });
      if (!ok) return;
      state.students = [];
    }

    let addedCount = 0;
    let updatedCount = 0;

    candidates.forEach(c => {
      const existingIdx = state.students.findIndex(s => s.studentId && s.studentId.toLowerCase() === c.studentId.toLowerCase());
      
      // File phản hồi Google Form đã mang sẵn {1..N} theo lịch thật của tháng.
      // File danh sách CTV thì chỉ có một danh sách ca rảnh "mọi tuần như nhau",
      // nên phải nhân ra ĐÚNG số tuần của tháng đang mở — ghim 1..4 là nhập
      // danh sách trong tháng 5 tuần xong tuần 5 rỗng, không ai báo lỗi.
      const monthlyShifts = c.monthlyAvailableShifts || cloneShiftsToEveryWeek(c.availableShifts);

      if (existingIdx !== -1) {
        const prev = state.students[existingIdx];
        const next = {
          ...prev,
          fullName: c.fullName,
          phone: c.phone || prev.phone || '',
          role: c.role || prev.role || 'old',
          updatedAt: Date.now()
        };
        if (!keepAvailability) {
          // Phản hồi mới nhất 0 ca (xem analyzeGoogleFormCsv): XOÁ ca rảnh đang có
          // thay vì lặng lẽ giữ ca người đó đã rút lại.
          const replaces = c.clearAvailability === true || c.availableShifts.length > 0;
          next.availableShifts = c.clearAvailability === true ? []
            : (c.availableShifts.length > 0 ? c.availableShifts : (prev.availableShifts || []));
          next.monthlyAvailableShifts = c.clearAvailability === true ? emptyWeeklyShapeForMonth()
            : (c.availableShifts.length > 0 ? monthlyShifts : (prev.monthlyAvailableShifts || monthlyShifts));
          // Dấu số tuần của biểu mẫu thuộc về ĐÚNG lần nhập đã thay ca rảnh:
          // Google Form đóng số cột tuần của file, danh sách CTV (ca như nhau
          // mọi tuần) và lệnh xoá thì gỡ dấu cũ.
          const formWeeks = parseInt(c.registeredWeekCount, 10);
          if (isFormImport && !c.clearAvailability && formWeeks > 0) next.registeredWeekCount = formWeeks;
          else if (replaces) delete next.registeredWeekCount;
        }
        state.students[existingIdx] = next;
        updatedCount++;
      } else {
        state.students.push({
          id: 's_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
          fullName: c.fullName,
          studentId: c.studentId,
          phone: c.phone || '',
          role: c.role || 'new',
          // Đang xem tháng cũ: ca rảnh trên máy là của tháng mới hơn, nên CTV
          // mới vào với khung trống của tháng đó (ca trong file không nhập).
          availableShifts: keepAvailability ? [] : c.availableShifts,
          monthlyAvailableShifts: keepAvailability
            ? emptyWeeklyShapeForMonth(Number(availabilityAheadKey.slice(5, 7)), Number(availabilityAheadKey.slice(0, 4)))
            : monthlyShifts,
          createdAt: Date.now(),
          // Bắt buộc: nếu thiếu updatedAt, lần F5/kéo Cloud sau có thể bị
          // request cũ ghi đè ca rảnh vừa nhập.
          updatedAt: Date.now()
        });
        addedCount++;
      }
    });

    // Mọi file nhập đều gắn ca rảnh với tháng đang mở. Nếu chỉ đặt khoá này
    // cho Google Form, lần F5 sau khi nhập CSV danh sách có thể bị
    // resetAvailabilityIfNewMonth xoá sạch ca vừa nhập.
    // NGOẠI LỆ: đang xem tháng cũ thì ca rảnh không đổi, khoá giữ nguyên —
    // không bao giờ kéo lùi khoá tháng.
    if (!keepAvailability) {
      writeAvailabilityMonthKey(
        `${state.currentYear || 2026}-${String(state.currentMonth || 10).padStart(2, '0')}`
      );
    }

    saveStudents(true);
    // Đang xem tháng cũ: ca rảnh không đổi, và xếp lại lịch tháng cũ bằng ca
    // rảnh của tháng mới là sai — không xếp lại.
    if (!isFormImport && !keepAvailability) {
      // File danh sách CTV có thể đổi vai trò/ca rảnh -> cần xếp lại.
      runFullSchedule();
    }
    renderAll();
    closeImportModal();

    const monthLabel = `Tháng ${String(state.currentMonth || 10).padStart(2, '0')}/${state.currentYear || 2026}`;
    if (canAutoPushToCloud()) {
      showToast('⏳ Đang lưu dữ liệu và đồng bộ lên Firebase Đám Mây…', 'info', 2500);
      try {
        const syncRes = await window.CloudSyncManager.pushToCloud();
        if (syncRes && syncRes.success) {
          showToast(`☁️ ĐÃ LƯU VÀ ĐỒNG BỘ LÊN CLOUD THÀNH CÔNG! Đã nhập ${candidates.length} CTV${isFormImport ? ' từ Google Form cho ' + monthLabel : ''} (Thêm mới: ${addedCount}, Cập nhật: ${updatedCount}).`, 'success', 6000);
        } else {
          showToast(`Đã lưu cục bộ! Đẩy lên Cloud gặp cảnh báo: ${syncRes?.error || 'Chưa hoàn tất'}`, 'warning', 4000);
        }
      } catch (cloudErr) {
        showToast(`Đã lưu cục bộ! Lỗi kết nối Cloud: ${cloudErr.message}`, 'warning', 4000);
      }
    } else {
      showToast(`Đã tự lưu ${candidates.length} CTV${isFormImport ? ' từ Google Form cho ' + monthLabel : ''} (Thêm mới: ${addedCount}, Cập nhật: ${updatedCount})!`, 'success', 4000);
    }
  }

  /**
   * ==========================================================================
   * 5. QUẢN LÝ & PHÊ DUYỆT ĐỀ XUẤT ĐỔI CA / NHỜ TRỰC HỘ (TASK 26)
   * ==========================================================================
   */
  function bindSwapMgmtEvents() {
    elements.btnOpenSwapMgmt?.addEventListener('click', openSwapMgmtModal);
    elements.btnStickySwapMgmt?.addEventListener('click', openSwapMgmtModal);
    elements.btnCloseSwapMgmtModal?.addEventListener('click', closeSwapMgmtModal);
    elements.btnCloseSwapMgmtFooter?.addEventListener('click', closeSwapMgmtModal);
    elements.btnRefreshSwaps?.addEventListener('click', renderSwapRequestsTable);

    // Không nhúng id yêu cầu vào inline onclick (có thể bị phá chuỗi).
    // Dùng data-attribute + event delegation, id lấy lại qua dataset.
    elements.tbodyManageSwaps?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-swap-action]');
      if (!btn) return;
      const swapId = btn.getAttribute('data-swap-id');
      if (!swapId) return;
      if (btn.getAttribute('data-swap-action') === 'approve') {
        handleApproveSwap(swapId);
      } else if (btn.getAttribute('data-swap-action') === 'reject') {
        handleRejectSwap(swapId);
      }
    });

    elements.modalManageSwaps?.addEventListener('click', (e) => {
      if (e.target === elements.modalManageSwaps) closeSwapMgmtModal();
    });
  }

  function updateSwapCountBadges() {
    let count = 0;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
      if (raw) {
        const list = JSON.parse(raw);
        count = list.filter(r => r.status === 'pending').length;
      }
    } catch (e) {}

    if (elements.badgeSwapCount) {
      elements.badgeSwapCount.textContent = count;
      elements.badgeSwapCount.style.display = count > 0 ? 'inline-flex' : 'none';
    }
    if (elements.badgeStickySwapCount) {
      elements.badgeStickySwapCount.textContent = count;
      elements.badgeStickySwapCount.style.display = count > 0 ? 'inline-flex' : 'none';
    }
    if (elements.swapMgmtCountLabel) {
      elements.swapMgmtCountLabel.textContent = `⏳ Đang chờ duyệt: ${count} yêu cầu`;
    }
  }

  function openSwapMgmtModal() {
    const modal = elements.modalManageSwaps || document.getElementById('modal-manage-swaps');
    renderSwapRequestsTable();
    if (modal) {
      modal.style.display = 'flex';
      modal.classList.add('active');
    }
  }

  function closeSwapMgmtModal() {
    const modal = elements.modalManageSwaps || document.getElementById('modal-manage-swaps');
    if (modal) {
      modal.style.display = 'none';
      modal.classList.remove('active');
    }
  }

  function renderSwapRequestsTable() {
    if (!elements.tbodyManageSwaps) return;
    let list = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}

    updateSwapCountBadges();

    if (list.length === 0) {
      elements.tbodyManageSwaps.innerHTML = `
        <tr>
          <td colspan="8" class="table-empty-cell">
            🌱 Chưa có đề xuất đổi ca hoặc nhờ trực hộ nào từ sinh viên.
          </td>
        </tr>
      `;
      return;
    }

    elements.tbodyManageSwaps.innerHTML = list.map((req, idx) => {
      let statusBadge = '';
      let actionButtons = '';

      if (req.status === 'approved') {
        statusBadge = '<span class="swap-status-pill swap-status-approved">✓ Đã Duyệt</span>';
        actionButtons = '<span style="font-size: 0.78rem; color: var(--success); font-weight: 700;">Đã cập nhật lịch</span>';
      } else if (req.status === 'rejected') {
        statusBadge = '<span class="swap-status-pill swap-status-rejected">✕ Từ Chối</span>';
        actionButtons = '<span style="font-size: 0.78rem; color: var(--text-muted);">Đã hủy</span>';
      } else {
        statusBadge = '<span class="swap-status-pill swap-status-pending">⏳ Chờ Duyệt</span>';
        actionButtons = `
          <div class="swap-row-actions">
            <button type="button" class="btn btn-primary btn-sm" data-swap-action="approve" data-swap-id="${escapeHtml(req.id)}" title="Phê duyệt và tự động đổi lịch 1-click">
              ✓ Duyệt
            </button>
            <button type="button" class="btn btn-danger-outline btn-sm" data-swap-action="reject" data-swap-id="${escapeHtml(req.id)}" aria-label="Từ chối yêu cầu đổi ca" title="Từ chối yêu cầu này">
              ✕
            </button>
          </div>
        `;
      }

      const typeBadge = req.swapType === 'cover'
        ? '<span class="badge swap-type-cover">🤝 Trực Hộ</span>'
        : '<span class="badge swap-type-trade">🔄 Đổi Ca Chéo</span>';

      // `data-label` là thứ công thức `.table-as-cards` (khối GĐ4b) in ra làm
      // nhãn khi bảng 8 cột này biến thành thẻ ở ≤767,98px. Ô cuối để rỗng:
      // hàng nút không cần nhãn.
      return `
        <tr>
          <td class="swap-cell-num" data-label="STT">${idx + 1}</td>
          <td data-label="Người gửi">
            <strong>${escapeHtml(req.studentName)}</strong><br>
            <span class="swap-cell-sub">${escapeHtml(req.studentId)}</span>
          </td>
          <td data-label="Ca cần đổi">
            <span class="badge swap-week-badge">Tuần ${escapeHtml(req.weekNum)}</span><br>
            <span class="swap-cell-shift">${escapeHtml(req.shiftName)}</span>
          </td>
          <td data-label="Người nhận">
            <strong>${escapeHtml(req.targetStudentName)}</strong><br>
            <span class="swap-cell-sub">${escapeHtml(req.targetStudentId)}</span>
          </td>
          <td data-label="Hình thức">${typeBadge}</td>
          <td class="swap-cell-reason" data-label="Lý do" title="${escapeHtml(req.reason)}">
            ${escapeHtml(req.reason)}
          </td>
          <td data-label="Trạng thái">${statusBadge}</td>
          <td class="swap-cell-actions" data-label="">${actionButtons}</td>
        </tr>
      `;
    }).join('');
  }

  function handleApproveSwap(swapId) {
    let list = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}

    const req = list.find(r => r.id === swapId);
    if (!req) {
      showToast('Không tìm thấy đề xuất đổi ca này!', 'error');
      return;
    }

    // CHỐT TRẠNG THÁI: trước đây thiếu mắt này nên bấm "Duyệt" 2 lần, hoặc
    // duyệt lại một đề xuất đã bị từ chối, đều chạy tiếp và báo thành công.
    if (req.status && req.status !== 'pending') {
      showToast(`Đề xuất này đã được xử lý (${req.status === 'approved' ? 'đã duyệt' : 'đã từ chối'})!`, 'warning');
      return;
    }

    // Lấy target student object từ danh sách sinh viên
    const targetStudent = state.students.find(s => s.studentId?.toLowerCase() === req.targetStudentId?.toLowerCase());
    if (!targetStudent) {
      // Trước đây tự tạo object "ma" với id giả (s_target_<mssv>) — id này không
      // khớp state.students nên bảng chấm công KHÔNG BAO GIỜ tính ca cho người này.
      showToast(`Không tìm thấy CTV ${req.targetStudentName || req.targetStudentId} trong danh sách! Vui lòng kiểm tra lại đề xuất.`, 'error');
      return;
    }

    const senderStudent = state.students.find(s => s.studentId?.toLowerCase() === req.studentId?.toLowerCase()) || {
      id: 's_sender_' + req.studentId,
      studentId: req.studentId,
      fullName: req.studentName,
      role: req.studentRole || 'old'
    };

    // Tìm tuần trong state.monthSchedule
    const weekIdx = (req.weekNum || 1) - 1;
    const weekData = state.monthSchedule?.weeks?.[weekIdx];
    if (!weekData || !weekData.scheduleTable) {
      showToast('Không tìm thấy tuần tương ứng trong lịch để áp dụng đề xuất!', 'error');
      return;
    }

    const table = weekData.scheduleTable;
    const slot = table[req.shiftId];
    if (!slot) {
      showToast('Không tìm thấy ca trực cần đổi trong lịch!', 'error');
      return;
    }

    // KIỂM TRA NGƯỜI NHẬN THỰC SỰ RẢNH CA NÀY.
    // Trước đây không kiểm tra gì -> có thể gán người không đăng ký rảnh.
    const shiftMeta = (window.SchedulerEngine?.SHIFT_MAP || {})[req.shiftId];
    const weekNumber = weekIdx + 1;
    const isAvailable = getDeclaredShiftsForWeek(targetStudent, weekNumber).includes(req.shiftId);
    if (!isAvailable) {
      showToast(`${targetStudent.fullName} KHÔNG đăng ký rảnh ${req.shiftId} ở tuần này! Vui lòng kiểm tra lại ca rảnh.`, 'error');
      return;
    }

    // Tránh trùng 2 ca cùng 1 ngày với người nhận.
    const targetDayKey = shiftMeta ? shiftMeta.dayKey : String(req.shiftId).split('_')[0];
    const alreadyThatDay = Object.entries(table).some(([sid, other]) => {
      if (sid === req.shiftId) return false;
      const oKey = (window.SchedulerEngine?.SHIFT_MAP || {})[sid];
      if (!oKey || oKey.dayKey !== targetDayKey) return false;
      return other.oldMember?.id === targetStudent.id
        || other.newMember?.id === targetStudent.id
        || other.thirdMember?.id === targetStudent.id;
    });
    if (alreadyThatDay) {
      showToast(`${targetStudent.fullName} đã có ca khác trong cùng ngày ${targetDayKey}! Vui lòng kiểm tra lại.`, 'error');
      return;
    }

    const senderMssv = String(req.studentId || '').toLowerCase();
    let replaced = false;
    if (slot.oldMember?.studentId?.toLowerCase() === senderMssv) {
      slot.oldMember = targetStudent;
      replaced = true;
    } else if (slot.newMember?.studentId?.toLowerCase() === senderMssv) {
      slot.newMember = targetStudent;
      replaced = true;
    } else if (slot.thirdMember?.studentId?.toLowerCase() === senderMssv) {
      slot.thirdMember = targetStudent;
      replaced = true;
    }

    if (!replaced) {
      showToast('Ca trực này không còn thuộc về CTV gửi đề xuất — có thể lịch đã thay đổi. Đề xuất sẽ được giữ nguyên để Ban rà soát.', 'warning');
      return;
    }

    const base = getSlotBaseCapacity(req.shiftId, slot);
    slot.capacity = base;
    slot.status = base === 1
      ? (slot.oldMember ? 'full' : ([slot.newMember, slot.thirdMember].some(Boolean) ? 'partial' : 'empty'))
      : ((slot.oldMember && slot.newMember) ? 'full' : ((slot.oldMember || slot.newMember) ? 'partial' : 'empty'));
    slot.manuallyEdited = true;

    // Tính lại toàn bộ thống kê của tuần (studentStats + summary).
    // Trước đây bỏ qua bước này -> bảng SV, thanh công bằng và số ca đều lệch.
    recomputeWeekStats(weekData);
    // Giữ lại để không mất khi hệ thống xếp lại lịch tự động.
    recordManualSlot(weekNumber, req.shiftId, slot, weekData.month, weekData.year);

    state.currentSchedule = weekData;
    state.twoWeekSchedule = state.monthSchedule;
    localStorage.setItem(STORAGE_KEYS.MONTH_SCHEDULE, JSON.stringify(state.monthSchedule));
    saveSchedule(true);

    req.status = 'approved';
    req.approvedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEYS.SWAP_REQUESTS, JSON.stringify(list));

    // Đồng bộ sang cổng sinh viên
    window.dispatchEvent(new CustomEvent('ts:data-changed', {
      detail: { keys: [STORAGE_KEYS.MONTH_SCHEDULE, STORAGE_KEYS.SWAP_REQUESTS, STORAGE_KEYS.SCHEDULE] }
    }));

    // Cập nhật trạng thái trên nhánh yêu cầu để sinh viên thấy kết quả duyệt.
    if (window.CloudSyncManager && typeof window.CloudSyncManager.updateSwapRequest === 'function') {
      window.CloudSyncManager.updateSwapRequest(req.id, {
        status: 'approved',
        approvedAt: req.approvedAt
      }).then(res => {
        if (!res || !res.success) {
          showToast(
            '⚠️ Đã duyệt trên máy này nhưng chưa cập nhật được trạng thái lên Cloud: '
              + ((res && res.error) || 'không rõ nguyên nhân'),
            'warning',
            7000
          );
        }
      }).catch(() => {});
    }

    renderSwapRequestsTable();
    renderAll();
    showToast(`Đã phê duyệt đề xuất của CTV ${req.studentName}! Lịch trực đã được tự động cập nhật.`, 'success');
    auditLog('SWAP_APPROVE',
      `Duyệt đổi ca ${req.shiftId} tuần ${req.weekNum}: "${req.studentName}" → "${targetStudent.fullName}"`);
  }

  /**
   * Tính lại studentStats + summary cho một tuần sau khi thay đổi thủ công.
   * @param {object} weekData - Đối tượng tuần trong monthSchedule
   */
  function recomputeWeekStats(weekData, scheduleContext) {
    if (!weekData || !weekData.scheduleTable) return;
    const stats = {};
    state.students.forEach(s => {
      stats[s.id] = {
        studentId: s.id,
        fullName: s.fullName,
        role: s.role,
        assignedCount: 0,
        registeredCount: (s.availableShifts || []).length
      };
    });

    let full = 0, partial = 0, empty = 0;
    const table = weekData.scheduleTable;
    const context = scheduleContext || state.monthSchedule || {
      month: state.currentMonth,
      year: state.currentYear,
      weeks: [weekData]
    };
    const baseCapacity = getMonthCapacity(
      state.currentMonth, state.currentYear, context
    ).peoplePerShift;
    // Ca của NGÀY LỄ đóng hẳn: sức chứa 0, không ai được xếp, và KHÔNG bị đếm
    // là "ca còn trống". Nếu không chặn ở đây thì hàm này ghi đè sức chứa 0 mà
    // bộ xếp ca đã đặt, rồi ngày lễ hiện ra như một ca thiếu người mãi mãi.
    const closedShiftIds = getClosedShiftIdsForWeekData(weekData, context);
    let closed = 0;
    const evictedFromHoliday = [];
    Object.keys(table).forEach(shiftId => {
      const slot = table[shiftId];
      if (!slot) return;
      if (slot.oldMember === undefined) slot.oldMember = null;
      if (slot.newMember === undefined) slot.newMember = null;
      if (slot.thirdMember === undefined) slot.thirdMember = null;
      if (closedShiftIds.indexOf(shiftId) !== -1) {
        if (slot.oldMember || slot.newMember || slot.thirdMember) evictedFromHoliday.push(shiftId);
        slot.capacity = 0;
        slot.status = 'closed';
        slot.oldMember = null;
        slot.newMember = null;
        slot.thirdMember = null;
        closed++;
        return;
      }
      [slot.oldMember, slot.newMember, slot.thirdMember].forEach(member => {
        if (member && stats[member.id]) stats[member.id].assignedCount += 1;
      });
      slot.capacity = baseCapacity;
      if (baseCapacity === 1) {
        slot.status = slot.oldMember
          ? 'full'
          : ([slot.newMember, slot.thirdMember].some(Boolean) ? 'partial' : 'empty');
      } else {
        slot.status = (slot.oldMember && slot.newMember)
          ? 'full'
          : ((slot.oldMember || slot.newMember) ? 'partial' : 'empty');
      }
      if (slot.status === 'full') full++;
      else if (slot.status === 'partial') partial++;
      else empty++;
    });

    // Gỡ người khỏi ca ngày lễ là một thay đổi DỮ LIỆU: không được im lặng.
    if (evictedFromHoliday.length > 0) {
      console.warn(
        `[Admin] Tuần ${weekData.weekNumber || '?'} tháng `
        + `${weekData.month || context.month}/${weekData.year || context.year}: `
        + `gỡ người khỏi ${evictedFromHoliday.length} ca rơi vào ngày nghỉ lễ `
        + `(${evictedFromHoliday.join(', ')}).`
      );
    }

    weekData.studentStats = stats;
    weekData.summary = Object.assign({}, weekData.summary, {
      // totalShifts = số ca MỞ của tuần: ngày lễ không phải một ca phải lấp.
      totalShifts: Object.keys(table).length - closed,
      closedShifts: closed,
      fullShifts: full,
      partialShifts: partial,
      emptyShifts: empty,
      totalStudents: state.students.length,
      oldStudentsCount: state.students.filter(s => s.role === 'old').length,
      newStudentsCount: state.students.filter(s => s.role === 'new').length,
      unassignedStudentsCount: Object.values(stats).filter(x => x.assignedCount === 0).length
    });
  }

  function handleRejectSwap(swapId) {
    let list = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}

    const req = list.find(r => r.id === swapId);
    if (!req) {
      showToast('Không tìm thấy đề xuất đổi ca này!', 'error');
      return;
    }
    if (req.status && req.status !== 'pending') {
      showToast(`Đề xuất này đã được xử lý (${req.status === 'approved' ? 'đã duyệt' : 'đã từ chối'})!`, 'warning');
      return;
    }

    req.status = 'rejected';
    req.rejectedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEYS.SWAP_REQUESTS, JSON.stringify(list));

    window.dispatchEvent(new CustomEvent('ts:data-changed', {
      detail: { keys: [STORAGE_KEYS.SWAP_REQUESTS] }
    }));

    if (window.CloudSyncManager && typeof window.CloudSyncManager.updateSwapRequest === 'function') {
      window.CloudSyncManager.updateSwapRequest(req.id, {
        status: 'rejected',
        rejectedAt: req.rejectedAt
      }).then(res => {
        if (!res || !res.success) {
          showToast(
            '⚠️ Đã từ chối trên máy này nhưng chưa cập nhật được trạng thái lên Cloud: '
              + ((res && res.error) || 'không rõ nguyên nhân'),
            'warning',
            7000
          );
        }
      }).catch(() => {});
    }

    renderSwapRequestsTable();
    showToast(`Đã từ chối đề xuất của CTV ${req.studentName}.`, 'info');
    auditLog('SWAP_REJECT', `Từ chối đổi ca ${req.shiftId} tuần ${req.weekNum} của "${req.studentName}"`);
  }

  /**
   * ==========================================================================
   * 6. TRUNG TÂM SAO LƯU & PHỤC HỒI DỮ LIỆU TUYỂN SINH (TASK 27)
   * ==========================================================================
   */
  let pendingRestoreData = null;

  // ==========================================================================
  // NHẬT KÝ THAO TÁC QUẢN TRỊ (#10) — XEM / LỌC / XUẤT / XOÁ
  // ==========================================================================
  // Nhật ký nằm trong localStorage của máy đang dùng (xem js/audit.js).
  // Đây là công cụ truy vết nội bộ, KHÔNG phải bằng chứng chống sửa đổi:
  // ai mở DevTools cũng sửa được — vì vậy không dùng nó để phân quyền.

  const AUDIT_FILTER = { group: 'all', query: '' };

  function getAuditModal() {
    return document.getElementById('modal-audit-log');
  }

  function renderAuditLog() {
    const listEl = document.getElementById('audit-list-container');
    const summaryEl = document.getElementById('audit-summary');
    if (!listEl || !window.AuditLog) return;

    const stats = window.AuditLog.stats();
    const items = window.AuditLog.list({ group: AUDIT_FILTER.group, query: AUDIT_FILTER.query });

    // renderTimeline đã escapeHtml toàn bộ nội dung động.
    listEl.innerHTML = window.AuditLog.renderTimeline(items);

    if (summaryEl) {
      const groupOption = window.AuditLog.groupOptions().find(o => o.key === AUDIT_FILTER.group);
      const groupLabel = groupOption ? groupOption.label : 'Tất cả';
      summaryEl.textContent = `Hiển thị ${items.length}/${stats.total} dòng · nhóm: ${groupLabel} · `
        + `lưu tối đa ${window.AuditLog.MAX_ENTRIES} dòng trên máy này.`;
    }
  }

  function openAuditLogModal() {
    const modal = getAuditModal();
    if (!modal) return;

    const groupSelect = document.getElementById('audit-group-filter');
    if (groupSelect && groupSelect.options.length === 0 && window.AuditLog) {
      window.AuditLog.groupOptions().forEach(opt => {
        const option = document.createElement('option');
        option.value = opt.key;
        option.textContent = opt.label;
        groupSelect.appendChild(option);
      });
      groupSelect.value = AUDIT_FILTER.group;
    }

    const searchInput = document.getElementById('audit-search-input');
    if (searchInput) searchInput.value = AUDIT_FILTER.query;

    renderAuditLog();
    modal.style.display = 'flex';
    modal.classList.add('active');
    if (searchInput) searchInput.focus();
  }

  function closeAuditLogModal() {
    const modal = getAuditModal();
    if (!modal) return;
    modal.style.display = 'none';
    modal.classList.remove('active');
  }

  function exportAuditLogJson() {
    if (!window.AuditLog) return;
    try {
      const blob = new Blob([window.AuditLog.exportJson()], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `TVTS_NhatKyThaoTac_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast('Đã xuất nhật ký thao tác ra file .json!', 'success');
    } catch (e) {
      showToast('Không xuất được nhật ký: ' + (e.message || 'lỗi không rõ'), 'error');
    }
  }

  async function handleClearAuditLog() {
    if (!window.AuditLog) return;
    const stats = window.AuditLog.stats();
    if (stats.total === 0) {
      showToast('Nhật ký đang trống, không có gì để xoá.', 'info');
      return;
    }

    const accepted = await confirmDangerAction({
      title: 'Xoá toàn bộ nhật ký thao tác',
      message: `Toàn bộ ${stats.total} dòng nhật ký trên máy này sẽ bị xoá. `
        + 'Thao tác xoá chính nó vẫn được ghi lại thành 1 dòng mới.',
      losses: [`${stats.total} dòng nhật ký (không thể khôi phục)`],
      keyword: 'XOA NHAT KY',
      confirmLabel: 'Xoá nhật ký',
    });
    if (!accepted) return;

    const removed = window.AuditLog.clear(state.currentUser);
    renderAuditLog();
    showToast(`Đã xoá ${removed} dòng nhật ký thao tác.`, 'info');
  }

  function bindAuditLogEvents() {
    document.getElementById('btn-open-audit-log')?.addEventListener('click', openAuditLogModal);
    document.getElementById('btn-close-audit-modal')?.addEventListener('click', closeAuditLogModal);
    document.getElementById('btn-close-audit-footer')?.addEventListener('click', closeAuditLogModal);

    const modal = getAuditModal();
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeAuditLogModal();
      });
    }

    document.getElementById('audit-group-filter')?.addEventListener('change', (e) => {
      AUDIT_FILTER.group = e.target.value || 'all';
      renderAuditLog();
    });

    document.getElementById('audit-search-input')?.addEventListener('input', (e) => {
      AUDIT_FILTER.query = e.target.value || '';
      renderAuditLog();
    });

    document.getElementById('btn-export-audit')?.addEventListener('click', exportAuditLogJson);
    document.getElementById('btn-clear-audit')?.addEventListener('click', handleClearAuditLog);
  }

  window.adminOpenAuditModal = openAuditLogModal;
  window.adminCloseAuditModal = closeAuditLogModal;
  window.adminRenderAuditLog = renderAuditLog;

  function bindBackupCenterEvents() {
    elements.btnOpenBackupCenter?.addEventListener('click', openBackupCenterModal);
    elements.btnStickyBackupCenter?.addEventListener('click', openBackupCenterModal);
    elements.btnCloseBackupModal?.addEventListener('click', closeBackupCenterModal);
    elements.btnCloseBackupFooter?.addEventListener('click', closeBackupCenterModal);

    elements.modalBackupCenter?.addEventListener('click', (e) => {
      if (e.target === elements.modalBackupCenter) closeBackupCenterModal();
    });

    elements.backupTabBtns?.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-backup-tab');
        if (targetTab) switchBackupTab(targetTab);
      });
    });

    elements.btnDownloadBackupJson?.addEventListener('click', handleExportBackupJson);

    // Dropzone setup
    const dropzone = elements.backupFileDropzone;
    const fileInput = elements.inputBackupFile;

    dropzone?.addEventListener('click', () => fileInput?.click());
    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const files = e.dataTransfer?.files;
      if (files && files.length > 0) handleBackupFileSelected(files[0]);
    });
    fileInput?.addEventListener('change', (e) => {
      const files = e.target?.files;
      if (files && files.length > 0) handleBackupFileSelected(files[0]);
    });

    elements.btnCancelRestorePreview?.addEventListener('click', () => {
      pendingRestoreData = null;
      if (elements.backupPreviewBox) elements.backupPreviewBox.style.display = 'none';
      if (elements.inputBackupFile) elements.inputBackupFile.value = '';
    });

    elements.btnConfirmRestore?.addEventListener('click', handleConfirmRestore);
    elements.btnStartNewMonth?.addEventListener('click', handleStartNewMonth);
    elements.btnCreateWebBackup?.addEventListener('click', () => handleTriggerCreateWebBackup());
  }

  function openBackupCenterModal() {
    const modal = elements.modalBackupCenter || document.getElementById('modal-backup-center');
    updateBackupStats();
    renderWebBackupsTable();
    switchBackupTab('tab-web-backups');
    if (modal) {
      modal.style.display = 'flex';
      modal.classList.add('active');
    }
  }

  function closeBackupCenterModal() {
    const modal = elements.modalBackupCenter || document.getElementById('modal-backup-center');
    if (modal) {
      modal.style.display = 'none';
      modal.classList.remove('active');
    }
    pendingRestoreData = null;
    if (elements.backupPreviewBox) elements.backupPreviewBox.style.display = 'none';
  }

  function switchBackupTab(targetTabId) {
    if (elements.backupTabBtns) {
      elements.backupTabBtns.forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-backup-tab') === targetTabId);
      });
    }
    if (elements.backupTabContents) {
      elements.backupTabContents.forEach(content => {
        content.style.display = content.id === targetTabId ? 'block' : 'none';
      });
    }
  }

  function updateBackupStats() {
    if (elements.backupStatStudents) {
      elements.backupStatStudents.textContent = (state.students || []).length;
    }
    if (elements.backupStatWeeks) {
      const weeks = state.monthSchedule?.weeks?.length || getCurrentWeekCount();
      elements.backupStatWeeks.textContent = weeks;
    }
    if (elements.backupStatSwaps) {
      let swapCount = 0;
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
        if (raw) swapCount = JSON.parse(raw).length;
      } catch (e) {}
      elements.backupStatSwaps.textContent = swapCount;
    }
    if (elements.backupStatAdmins) {
      elements.backupStatAdmins.textContent = (state.adminUsers || []).length;
    }
  }

  function handleExportBackupJson() {
    let swapList = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
      if (raw) swapList = JSON.parse(raw);
    } catch (e) {}

    const backupPayload = {
      meta: {
        appName: 'Hệ Thống Phân Công Lịch Trực Ban TVTS HCM-UTE',
        version: '2.6',
        exportedAt: new Date().toISOString(),
        exportedBy: state.currentUser ? state.currentUser.fullName : 'Admin'
      },
      students: state.students || [],
      monthSchedule: state.monthSchedule || null,
      scheduleResult: state.scheduleResult || null,
      regConfig: state.regConfig || null,
      adminUsers: state.adminUsers || [],
      swapRequests: swapList,
      // Trước đây 3 key này KHÔNG được xuất, dù handleConfirmRestore đọc
      // chúng. Hậu quả: khôi phục "100%" mà mất sạch sự kiện (mất luôn
      // phần eventWorkUnits trong bảng chấm công) và hiển thị lịch khôi
      // phục dưới sai nhãn tháng.
      events: state.events || [],
      activeMonth: (function () {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.ACTIVE_MONTH) || 'null'); }
        catch (e) { return { month: state.currentMonth, year: state.currentYear }; }
      })(),
      allMonths: (function () {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.ALL_MONTHS) || '{}'); }
        catch (e) { return {}; }
      })()
    };

    const jsonString = JSON.stringify(backupPayload, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const timeStr = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
    
    const link = document.createElement('a');
    link.href = url;
    link.download = `TVTS_Backup_${dateStr}_${timeStr}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast('Đã tải xuống bản sao lưu (.json) an toàn thành công!', 'success');
  }

  function handleBackupFileSelected(file) {
    if (!file) return;
    if (!file.name.endsWith('.json')) {
      showToast('Vui lòng chọn file sao lưu định dạng .json!', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        if (!parsed || (!parsed.students && !parsed.monthSchedule && !parsed.meta)) {
          showToast('File JSON không đúng cấu trúc sao lưu của hệ thống!', 'error');
          return;
        }

        pendingRestoreData = parsed;

        const studentCount = (parsed.students || []).length;
        const weekCount = (parsed.monthSchedule?.weeks || []).length;
        const swapCount = (parsed.swapRequests || []).length;
        const exportedAt = parsed.meta?.exportedAt ? formatVNDateTime(parsed.meta.exportedAt) : 'Không xác định';

        if (elements.backupPreviewDetails) {
          elements.backupPreviewDetails.innerHTML = `
            <div>• <strong>Tên file:</strong> ${escapeHtml(file.name)} (${(file.size / 1024).toFixed(1)} KB)</div>
            <div>• <strong>Thời gian tạo backup:</strong> ${escapeHtml(exportedAt)}</div>
            <div>• <strong>Dữ liệu nhận diện:</strong> ${studentCount} CTV, ${weekCount} tuần xếp lịch, ${swapCount} đề xuất đổi ca</div>
            <div style="margin-top: 0.5rem; color: #b45309; font-weight: 600;">
              ⚠️ Lưu ý: Khi bấm "Xác Nhận Khôi Phục", toàn bộ dữ liệu hiện tại sẽ được cập nhật đồng bộ theo bản sao lưu này.
            </div>
          `;
        }

        if (elements.backupPreviewBox) elements.backupPreviewBox.style.display = 'block';
        showToast('Đã đọc và xác thực file sao lưu hợp lệ!', 'info');
        // Ghi nhật ký NGAY khi file hợp lệ (chưa khôi phục) để biết ai đã nạp
        // file gì; thao tác ghi đè thật vẫn được ghi riêng ở handleConfirmRestore.
        auditLog('BACKUP_IMPORT', `Nạp file sao lưu "${file.name}" (${studentCount} CTV, ${weekCount} tuần)`);
      } catch (err) {
        showToast('Lỗi khi đọc file sao lưu: File bị hỏng hoặc định dạng JSON sai!', 'error');
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

async function handleConfirmRestore() {
    if (!pendingRestoreData) {
      showToast('Không có dữ liệu hợp lệ để khôi phục!', 'error');
      return;
    }

    try {
      if (pendingRestoreData.students) {
        state.students = pendingRestoreData.students;
        localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(state.students));
      }
      if (pendingRestoreData.monthSchedule) {
        state.monthSchedule = pendingRestoreData.monthSchedule;
        localStorage.setItem(STORAGE_KEYS.MONTH_SCHEDULE, JSON.stringify(state.monthSchedule));
      }
      if (pendingRestoreData.scheduleResult) {
        state.scheduleResult = pendingRestoreData.scheduleResult;
        localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(state.scheduleResult));
      }
      if (pendingRestoreData.regConfig) {
        state.regConfig = pendingRestoreData.regConfig;
        localStorage.setItem(STORAGE_KEYS.REG_CONFIG, JSON.stringify(state.regConfig));
      }
      if (pendingRestoreData.adminUsers && pendingRestoreData.adminUsers.length > 0) {
        state.adminUsers = pendingRestoreData.adminUsers;
        localStorage.setItem(STORAGE_KEYS.ADMIN_USERS, JSON.stringify(state.adminUsers));
      }
      if (pendingRestoreData.swapRequests) {
        state.swapRequests = pendingRestoreData.swapRequests;
        localStorage.setItem(STORAGE_KEYS.SWAP_REQUESTS, JSON.stringify(state.swapRequests));
      }
      // Sự kiện cũng phải được khôi phục: bảng chấm công cộng eventWorkUnits,
      // và sự kiện còn sót lại tham chiếu sinh viên đã bị xoá sẽ tiếp tục
      // đóng góp công cho những người không còn tồn tại.
      if (Array.isArray(pendingRestoreData.events)) {
        state.events = pendingRestoreData.events;
        localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(state.events));
      }

      // ⚠️ state.currentSchedule / twoWeekSchedule phải được tính lại.
      // Trước đây chỉ ghi storage rồi renderAll() — mà renderAll() đọc
      // state.currentSchedule (đang giữ lịch CŨ trong RAM), nên thông báo
      // "khôi phục 100%" hiện ra trong khi bảng vẫn là dữ liệu trước khi
      // khôi phục. Chỉ tải lại trang mới thấy dữ liệu mới.
      state.twoWeekSchedule = state.monthSchedule;
      state.currentSchedule = state.monthSchedule
        ? (state.monthSchedule.weeks?.[state.currentWeek - 1]
          || state.monthSchedule.weeks?.[0]
          || state.monthSchedule)
        : null;

      // Khôi phục cả kỳ đang áp dụng và kho lịch các tháng khác
      if (pendingRestoreData.activeMonth) {
        try {
          const am = typeof pendingRestoreData.activeMonth === 'string'
            ? JSON.parse(pendingRestoreData.activeMonth)
            : pendingRestoreData.activeMonth;
          if (am && am.month) {
            state.currentMonth = parseInt(am.month, 10);
            if (am.year) state.currentYear = parseInt(am.year, 10);
            localStorage.setItem(STORAGE_KEYS.ACTIVE_MONTH, JSON.stringify(am));
          }
        } catch (e) { /* dữ liệu tháng không hợp lệ -> giữ nguyên kỳ hiện tại */ }
      }
      if (pendingRestoreData.allMonths && typeof pendingRestoreData.allMonths === 'object') {
        localStorage.setItem(STORAGE_KEYS.ALL_MONTHS, JSON.stringify(pendingRestoreData.allMonths));
        mirrorToIndexedDb(STORAGE_KEYS.ALL_MONTHS);
      }

      window.dispatchEvent(new CustomEvent('ts:data-changed', {
        detail: {
          keys: [
            STORAGE_KEYS.STUDENTS, STORAGE_KEYS.MONTH_SCHEDULE, STORAGE_KEYS.SCHEDULE,
            STORAGE_KEYS.REG_CONFIG, STORAGE_KEYS.ADMIN_USERS, STORAGE_KEYS.SWAP_REQUESTS,
            STORAGE_KEYS.EVENTS, STORAGE_KEYS.ACTIVE_MONTH, STORAGE_KEYS.ALL_MONTHS
          ]
        }
      }));

      renderAll();
      renderRegConfigUI();
      updateBackupStats();
      updateSwapCountBadges();
      closeBackupCenterModal();

      showToast('Khôi phục toàn bộ hệ thống từ bản sao lưu thành công 100%!', 'success');
      auditLog('BACKUP_RESTORE',
        `Khôi phục dữ liệu từ file .json (${pendingRestoreData?.students?.length || 0} CTV)`);
    } catch (err) {
      showToast('Đã có lỗi xảy ra trong quá trình ghi dữ liệu khôi phục!', 'error');
    }
  }

async function handleStartNewMonth() {
      const newMonthWeekCount = getWeekCount(state.currentMonth, state.currentYear);
      const dcreset = await confirmDangerAction({
        title: "Khởi tạo lịch tháng mới",
        message: `Bảng lịch ${newMonthWeekCount} tuần sẽ được làm sạch và xếp mới. Danh sách CTV đã đăng ký được giữ nguyên.`,
        losses: ["Bảng phân công ca trực hiện tại của cả tháng"],
        keyword: 'TAO LICH MOI',
        confirmLabel: "Khởi tạo lịch tháng mới",
      });
      if (!dcreset) return;

    // Tự động lưu 1 snapshot vào Web Backups trước khi reset
    const now = new Date();
    const monthTag = `Tháng ${now.getMonth() + 1}/${now.getFullYear()}`;
    createWebBackup(`Tự động lưu trữ trước khi sang tháng mới (${monthTag})`);

    // Tự động tải 1 bản snapshot file về máy
    handleExportBackupJson();

    // Làm sạch bảng N tuần (N = 4 hoặc 5 theo lịch của tháng đang mở).
    // Ghi CẢ `weekNumber` (mọi nơi khác đọc khoá này) và giữ `weekNum` cho
    // tương thích dữ liệu cũ; kèm calendarInfo để tháng này tự biết ngày của nó.
    const cleanCalendar = getCalendarWeeks(state.currentMonth, state.currentYear);
    const cleanWeeks = [];
    for (let w = 1; w <= newMonthWeekCount; w++) {
      cleanWeeks.push({
        weekNumber: w,
        weekNum: w,
        weekLabel: `Tuần ${w}`,
        month: state.currentMonth,
        year: state.currentYear,
        calendarInfo: cleanCalendar[w - 1] || null,
        scheduleTable: {},
        stats: { totalAssignedShifts: 0, fullyFilledCount: 0, emptyCount: (SHIFTS && SHIFTS.length) || 10 },
        isClean: true
      });
    }

    state.monthSchedule = {
      createdAt: Date.now(),
      totalWeeks: newMonthWeekCount,
      month: state.currentMonth,
      year: state.currentYear,
      calendarWeeks: cleanCalendar,
      weeks: cleanWeeks
    };

    state.scheduleResult = {
      createdAt: Date.now(),
      scheduleTable: {},
      stats: { totalAssignedShifts: 0, fullyFilledCount: 0, emptyCount: (SHIFTS && SHIFTS.length) || 10 }
    };

    localStorage.setItem(STORAGE_KEYS.MONTH_SCHEDULE, JSON.stringify(state.monthSchedule));
    localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(state.scheduleResult));
    localStorage.removeItem(STORAGE_KEYS.SWAP_REQUESTS);
    state.swapRequests = [];

    // ⚠️ THIẾU SO VỚI CÁC ĐƯỜNG KHÁC: renderTimetable() đọc
    // state.currentSchedule.scheduleTable và renderStudentTable() đọc
    // state.currentSchedule.studentStats. Nếu chỉ xoá storage mà không
    // cập nhật 2 biến này, bảng điều khiển VẪN HIỆN LỊCH CŨ trong khi
    // dữ liệu trên đĩa đã bị xoá — và lần saveSchedule() kế tiếp sẽ ghi đè
    // lịch tháng mới bằng lịch cũ.
    state.twoWeekSchedule = state.monthSchedule;
    state.currentSchedule = state.monthSchedule.weeks[0];

    // Bảng phân công đã bị xoá sạch -> sổ tay gán ca của tháng này cũng phải
    // xoá, nếu không lần "xếp tự động" sau sẽ áp lại đúng những người vừa bị xoá.
    try {
      const manualMap = readManualSlotMap();
      const resetKey = manualSlotMonthKey(state.monthSchedule.month, state.monthSchedule.year);
      if (manualMap[resetKey]) {
        delete manualMap[resetKey];
        localStorage.setItem(STORAGE_KEYS.MANUAL_SLOTS, JSON.stringify(manualMap));
      }
    } catch (e) { /* không xoá được cũng không chặn nghiệp vụ */ }

    window.dispatchEvent(new CustomEvent('ts:data-changed', {
      detail: { keys: [STORAGE_KEYS.MONTH_SCHEDULE, STORAGE_KEYS.SCHEDULE, STORAGE_KEYS.SWAP_REQUESTS] }
    }));

    renderAll();
    updateBackupStats();
    updateSwapCountBadges();
    closeBackupCenterModal();

    showToast('Đã khởi tạo kỳ trực tháng mới thành công! Danh sách sinh viên vẫn được bảo toàn nguyên vẹn.', 'success');
    auditLog('MONTH_RESET', `Khởi tạo kỳ trực mới: xoá bảng phân công, giữ ${state.students.length} CTV`);
  }

  // Sự kiện & bảng công nằm ở js/payroll_events.js (nạp trước admin.js).
  // Thiếu module thì để null: các test nạp admin.js riêng lẻ không dùng tới.
  const payrollModule = window.PayrollEvents
    ? window.PayrollEvents.create({ state, STORAGE_KEYS, escapeHtml, escapeCsvCell, showToast })
    : null;
  if (!payrollModule) console.error('Thiếu js/payroll_events.js (phải nạp trước js/admin.js).');
  const EventManager = payrollModule ? payrollModule.EventManager : null;
  const PayrollCalculator = payrollModule ? payrollModule.PayrollCalculator : null;

  // Kho sao lưu nằm ở js/web_backup.js (nạp trước admin.js). Phần khôi phục,
  // xoá và bảng giao diện vẫn ở dưới đây.
  const webBackupStore = window.WebBackupStore
    ? window.WebBackupStore.create({
      state, STORAGE_KEYS, PayrollCalculator, auditLog, canAutoPushToCloud,
      captureMonthSnapshot, mirrorToIndexedDb, pushCloudWithWarning, showToast,
      renderWebBackupsTable, updateBackupStats
    })
    : null;
  if (!webBackupStore) console.error('Thiếu js/web_backup.js (phải nạp trước js/admin.js).');
  const MAX_WEB_BACKUPS = webBackupStore ? webBackupStore.MAX_WEB_BACKUPS : 6;
  const RETENTION_PERIOD_MS = webBackupStore ? webBackupStore.RETENTION_PERIOD_MS : 0;
  const getWebBackups = (...args) => webBackupStore.getWebBackups(...args);
  const saveWebBackups = (...args) => webBackupStore.saveWebBackups(...args);
  const createWebBackup = (...args) => webBackupStore.createWebBackup(...args);

  function handleTriggerCreateWebBackup(customName) {
    const now = new Date();
    const monthNum = now.getMonth() + 1;
    const yearNum = now.getFullYear();
    const finalName = (typeof customName === 'string' && customName.trim())
      ? customName.trim()
      : `Bản Chấm Công & Sao Lưu Tháng ${monthNum}/${yearNum}`;

    const backupItem = createWebBackup(finalName);
    showToast(`Đã tạo bản sao lưu "${backupItem.name}" thành công!`, 'success');
    return backupItem;
  }

  function renderWebBackupsTable() {
    const tbody = elements.webBackupTableBody || document.getElementById('web-backup-table-body');
    const badge = elements.webBackupCountBadge || document.getElementById('web-backup-count-badge');
    const storageInfo = elements.webBackupStorageInfo || document.getElementById('web-backup-storage-info');

    if (!tbody) return;

    const backups = getWebBackups();

    if (badge) {
      badge.textContent = `${backups.length} / ${MAX_WEB_BACKUPS} bản`;
      badge.style.color = backups.length >= MAX_WEB_BACKUPS ? '#b45309' : 'var(--text-main)';
    }

    let totalBytes = 0;
    backups.forEach(b => { totalBytes += (b.sizeBytes || 0); });

    if (storageInfo) {
      const kb = (totalBytes / 1024).toFixed(1);
      storageInfo.textContent = `Dung lượng đã dùng: ${kb} KB | Lưu trữ tối đa 6 tháng (${backups.length}/${MAX_WEB_BACKUPS} kỳ)`;
    }

    if (backups.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="table-empty-cell">
            <div class="payroll-empty-icon">📭</div>
            <div class="table-empty-title">Chưa có bản sao lưu nào được lưu trên web</div>
            <div class="table-empty-sub">Nhấn nút bên dưới để tạo ngay bản snapshot đầu tiên của hệ thống.</div>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.adminTriggerCreateWebBackup && window.adminTriggerCreateWebBackup()">
              💾 Tạo Bản Sao Lưu Đầu Tiên
            </button>
          </td>
        </tr>
      `;
      return;
    }

    const now = Date.now();

    tbody.innerHTML = backups.map((item, idx) => {
      const createdDate = new Date(item.createdAt);
      const createdStr = `${String(createdDate.getHours()).padStart(2, '0')}:${String(createdDate.getMinutes()).padStart(2, '0')} ngày ${createdDate.getDate()}/${createdDate.getMonth() + 1}/${createdDate.getFullYear()}`;
      
      const diffMs = (item.expiresAt || (item.createdAt + RETENTION_PERIOD_MS)) - now;
      const remDays = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
      const expiryText = remDays > 0 ? `Còn ${remDays} ngày` : 'Sắp hết hạn';

      const sizeKb = ((item.sizeBytes || 0) / 1024).toFixed(1);
      const stats = item.stats || { studentCount: 0, weekCount: 4, swapCount: 0, adminCount: 2 };

      // `data-label`: bảng sao lưu thành thẻ ở ≤767,98px (`.table-as-cards`).
      return `
        <tr>
          <td class="backup-cell-num" data-label="STT">${idx + 1}</td>
          <td data-label="Bản sao lưu">
            <a href="javascript:void(0)" onclick="window.adminViewMonthPayroll && window.adminViewMonthPayroll('${escapeHtml(item.id)}')" class="backup-payroll-link" title="Bấm để xem Bảng Chấm Công chi tiết của tháng này">
              <span class="backup-cell-name">${escapeHtml(item.name)}</span>
            </a>
            <div class="backup-cell-badges">
              <button type="button" onclick="window.adminViewMonthPayroll && window.adminViewMonthPayroll('${escapeHtml(item.id)}')" class="badge backup-month-badge" title="Xem Bảng Chấm Công tháng này">
                🗓️ ${escapeHtml(item.monthLabel || 'Kỳ trực')} &bull; Xem công
              </button>
            </div>
          </td>
          <td data-label="Thời gian tạo">
            <div class="backup-cell-strong">${escapeHtml(createdStr)}</div>
            <div class="backup-cell-expiry">
              ⏳ Hạn lưu: ${escapeHtml(expiryText)} (Tối đa 6 tháng)
            </div>
          </td>
          <td data-label="Dữ liệu">
            <div class="backup-cell-stat">
              👥 <strong>${stats.studentCount}</strong> CTV &bull; 📅 <strong>${stats.weekCount}</strong> tuần
            </div>
            <div class="backup-cell-substat">
              🎟️ <strong>${stats.eventCount || 0}</strong> SK &bull; 💼 <strong>${stats.totalWorkUnits || 0}</strong> công
            </div>
            <div class="backup-cell-substat">
              🔄 ${stats.swapCount} đề xuất &bull; 🔑 ${stats.adminCount || 2} cán bộ
            </div>
          </td>
          <td class="backup-cell-size" data-label="Dung lượng">
            ${sizeKb} KB
          </td>
          <td data-label="">
            <div class="backup-row-actions">
              <button type="button" class="btn btn-secondary btn-sm btn-view-payroll-highlight" onclick="window.adminViewMonthPayroll && window.adminViewMonthPayroll('${escapeHtml(item.id)}')" title="Xem bảng chấm công tổng hợp CTV trong tháng này">
                👁️ Xem Bảng Công
              </button>
              <button type="button" class="btn btn-primary btn-sm" onclick="window.adminRestoreFromWebBackup('${escapeHtml(item.id)}')" title="Khôi phục nhanh 1-click về bản sao lưu này">
                🔄 Khôi Phục
              </button>
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.adminDownloadSingleWebBackup('${escapeHtml(item.id)}')" title="Tải file JSON về máy tính" style="font-size: 0.76rem; padding: 0.25rem 0.45rem;">
                ⬇️
              </button>
              <button type="button" class="btn btn-danger-outline btn-sm" onclick="window.adminDeleteWebBackup('${escapeHtml(item.id)}')" title="Xóa bản sao lưu này" style="font-size: 0.76rem; padding: 0.25rem 0.45rem;">
                🗑️
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

async function handleRestoreFromWebBackup(backupId) {
    const backups = getWebBackups();
    const target = backups.find(b => b.id === backupId);
    if (!target || !target.payload) {
      showToast('Không tìm thấy bản sao lưu hợp lệ!', 'error');
      return;
    }

    const createdDate = new Date(target.createdAt);
    const dateStr = `${createdDate.toLocaleDateString('vi-VN')} ${String(createdDate.getHours()).padStart(2, '0')}:${String(createdDate.getMinutes()).padStart(2, '0')}`;

      const dcrestore = await confirmDangerAction({
        title: "Khôi phục hệ thống từ bản sao lưu",
        message: "Toàn bộ dữ liệu đang có trên trình duyệt sẽ bị THAY THẾ bằng bản sao lưu này.",
        losses: ["Toàn bộ danh sách CTV hiện tại", "Toàn bộ ca rảnh và lịch trực hiện tại", "Mọi thay đổi chưa được lưu lên sao lưu"],
        keyword: 'KHOI PHUC',
        confirmLabel: "Khôi phục và ghi đè",
      });
      if (!dcrestore) return;

    try {
      const payload = target.payload;

      if (payload.students) {
        state.students = payload.students;
        localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(state.students));
      }
      if (payload.monthSchedule) {
        state.monthSchedule = payload.monthSchedule;
        localStorage.setItem(STORAGE_KEYS.MONTH_SCHEDULE, JSON.stringify(state.monthSchedule));
      }
      if (payload.scheduleResult) {
        state.scheduleResult = payload.scheduleResult;
        localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(state.scheduleResult));
      }
      if (payload.regConfig) {
        state.regConfig = payload.regConfig;
        localStorage.setItem(STORAGE_KEYS.REG_CONFIG, JSON.stringify(state.regConfig));
      }
      if (payload.adminUsers && payload.adminUsers.length > 0) {
        state.adminUsers = payload.adminUsers;
        localStorage.setItem(STORAGE_KEYS.ADMIN_USERS, JSON.stringify(state.adminUsers));
      }
      if (payload.swapRequests) {
        localStorage.setItem(STORAGE_KEYS.SWAP_REQUESTS, JSON.stringify(payload.swapRequests));
      }
      if (payload.events) {
        state.events = payload.events;
        localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(state.events));
      }

window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: [STORAGE_KEYS.EVENTS] } }));

      // Bản sao lưu từ TRƯỚC mốc chuyển kỳ mang lịch 4 tuần cũ: nạp lại ngay để
      // chuyển kỳ (khung mới + ca gán tay theo ngày) chạy trong phiên này, thay
      // vì vẽ lịch cũ rồi để sổ tay gán tay bị dời theo lịch cũ.
      // Máy đã báo chuyển kỳ tháng này từ trước vẫn phải báo LẠI: lịch tự động
      // của bản vừa khôi phục bị bỏ, cán bộ cần biết (không chỉ "100%").
      // Không đẩy Cloud: khôi phục vẫn chỉ nằm trên máy tới lần sửa kế tiếp.
      const restoredStale = isRestoredScheduleStale(payload.monthSchedule);
      if (restoredStale) {
        forgetCalendarMigrationNotice(monthKeyOf(payload.monthSchedule.month, payload.monthSchedule.year));
        loadData();
        flushMigrationNotices();
      }

      renderAll();
      renderRegConfigUI();
      updateBackupStats();
      updateSwapCountBadges();
      renderWebBackupsTable();
      closeBackupCenterModal();

      if (restoredStale) {
        showToast(`Đã khôi phục từ "${target.name}". Lịch tháng ${payload.monthSchedule.month}/`
          + `${payload.monthSchedule.year} trong bản sao lưu theo lịch cũ nên đã được dựng lại theo lịch mới `
          + '— lịch tự động cần xếp lại (xem thông báo chuyển kỳ).', 'warning', 9000);
      } else {
        showToast(`Đã khôi phục toàn bộ hệ thống từ "${target.name}" thành công 100%!`, 'success');
      }
      auditLog('BACKUP_RESTORE', `Khôi phục toàn bộ dữ liệu từ bản sao lưu "${target.name}"`);
    } catch (err) {
      console.error('Lỗi khôi phục web backup:', err);
      showToast('Đã có lỗi xảy ra trong quá trình ghi dữ liệu khôi phục!', 'error');
    }
  }

  function handleDownloadSingleWebBackup(backupId) {
    const backups = getWebBackups();
    const target = backups.find(b => b.id === backupId);
    if (!target || !target.payload) {
      showToast('Không tìm thấy dữ liệu bản sao lưu!', 'error');
      return;
    }

    const backupPayload = {
      meta: {
        appName: 'Hệ Thống Phân Công Lịch Trực Ban TVTS HCM-UTE',
        version: '2.5',
        backupId: target.id,
        backupName: target.name,
        monthKey: target.monthKey,
        exportedAt: new Date(target.createdAt).toISOString(),
        exportedBy: state.currentUser ? state.currentUser.fullName : 'Admin'
      },
      ...target.payload
    };

    const jsonString = JSON.stringify(backupPayload, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const safeName = (target.name || 'WebBackup').replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9]/g, '_');
    const link = document.createElement('a');
    link.href = url;
    link.download = `TVTS_${safeName}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(`Đã tải xuống file sao lưu "${target.name}" (.json)!`, 'success');
  }

async function handleDeleteWebBackup(backupId) {
    const backups = getWebBackups();
    const target = backups.find(b => b.id === backupId);
    if (!target) return;

      const dcbackup = await confirmDangerAction({
        title: "Xóa bản sao lưu",
        message: "Bản sao lưu này sẽ bị xóa khỏi trình duyệt và không thể khôi phục lại.",
        losses: ["1 bản sao lưu (dữ liệu CTV + lịch trực trong bản sao đó)"],
        keyword: 'XOA BACKUP',
        confirmLabel: "Xóa bản sao lưu",
      });
      if (!dcbackup) {
        return;
      }

    const updated = backups.filter(b => b.id !== backupId);
    saveWebBackups(updated);
    renderWebBackupsTable();
    updateBackupStats();
    showToast(`Đã xóa bản sao lưu "${target.name}" khỏi web!`, 'info');
    auditLog('BACKUP_DELETE', `Xoá bản sao lưu "${target.name}" (${target.monthKey || 'không rõ kỳ'})`);
  }

  /**
   * ==========================================================================
   * 3. XEM BẢNG CHẤM CÔNG THÁNG & MODAL PAYROLL
   * ==========================================================================
   */
  function handleViewMonthPayroll(backupId) {
    let students = [];
    let monthSchedule = null;
    let events = [];
    let monthLabel = '';
    // Khoá tháng đang xem, ví dụ '2026-10'. Bắt buộc để lọc công sự kiện
    // theo đúng kỳ — xem calculateEventWorkUnits.
    let monthKey = null;

    if (backupId && backupId !== 'current') {
      const backups = getWebBackups();
      const target = backups.find(b => b.id === backupId);
      if (!target || !target.payload) {
        showToast('Không tìm thấy dữ liệu bản sao lưu hợp lệ!', 'error');
        return null;
      }
      students = target.payload.students || [];
      monthSchedule = target.payload.monthSchedule || null;
      events = target.payload.events || [];
      monthLabel = target.name || target.monthLabel || 'Kỳ Sao Lưu';
      // Bản sao lưu có thể đã mang monthKey do createWebBackup ghi kèm
      monthKey = target.payload.monthKey
        || target.monthKey
        || (monthSchedule?.monthKey
          || (monthSchedule?.month && monthSchedule?.year
            ? `${monthSchedule.year}-${String(monthSchedule.month).padStart(2, '0')}`
            : null));
    } else {
      // Dữ liệu tháng hiện tại
      students = (state.students && state.students.length > 0) ? state.students : [];
      if (students.length === 0) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
          if (raw) students = JSON.parse(raw) || [];
        } catch (e) {}
      }
      monthSchedule = state.monthSchedule;
      if (!monthSchedule) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.MONTH_SCHEDULE);
          if (raw) monthSchedule = JSON.parse(raw);
        } catch (e) {}
      }
      events = EventManager.getEvents();
      // Bắt buộc lọc theo kỳ: nếu không, công sự kiện của MỌI tháng cộng vào
      // bảng "Tháng X/YYYY" đang xem và tổng côg bị thổi phồng.
      monthKey = monthSchedule?.monthKey
        || (monthSchedule?.month && monthSchedule?.year
          ? `${monthSchedule.year}-${String(monthSchedule.month).padStart(2, '0')}`
          : `${state.currentYear || 2026}-${String(state.currentMonth || 10).padStart(2, '0')}`);
      const now = new Date();
      monthLabel = `Tháng ${now.getMonth() + 1}/${now.getFullYear()} (Hiện Tại)`;
    }

    const payrollData = PayrollCalculator.calculateMonthlyPayroll(students, monthSchedule, events, monthKey);
    // Số tuần THẬT của kỳ đang xem (bản sao lưu có thể là tháng 4 tuần cũ).
    const payrollWeekCount = (monthSchedule && Array.isArray(monthSchedule.weeks) && monthSchedule.weeks.length > 0)
      ? monthSchedule.weeks.length
      : getCurrentWeekCount();
    renderMonthlyPayrollModal(payrollData, monthLabel, payrollWeekCount);
    return payrollData;
  }

  function renderMonthlyPayrollModal(payrollData, monthLabel, weekCount) {
    const payrollWeeks = Math.max(1, parseInt(weekCount, 10) || getCurrentWeekCount());
    let modal = document.getElementById('modal-monthly-payroll');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-monthly-payroll';
      modal.className = 'modal-overlay modal-backdrop';
      // H4 (bước A11): bộ bốn thuộc tính phải nằm trên CHÍNH thẻ mang class
      // modal-overlay — js/a11y_modal.js theo dõi thẻ đó để bẫy focus, và
      // trình đọc màn hình cũng công bố hộp thoại theo thẻ đó. aria-labelledby
      // trỏ vào #monthly-payroll-title, id có thật trong innerHTML bên dưới.
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('tabindex', '-1');
      modal.setAttribute('aria-labelledby', 'monthly-payroll-title');
      modal.style.display = 'none';
      document.body.appendChild(modal);
    }

    const totalStudents = payrollData.length;
    const totalWorkUnits = payrollData.reduce((sum, item) => sum + (item.totalWorkUnits || 0), 0);
    const totalOfficeShifts = payrollData.reduce((sum, item) => sum + (item.officeShiftsCount || 0), 0);
    const totalEventUnits = payrollData.reduce((sum, item) => sum + (item.eventWorkUnits || 0), 0);

    modal.innerHTML = `
      <div class="modal-box" style="max-width: 980px; width: 95vw; max-height: 90vh; display: flex; flex-direction: column; padding: 0; overflow: hidden; border-radius: 16px; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.35); background: var(--bg-card, #ffffff);">
        
        <!-- Modal Header -->
        <div class="modal-header" style="background: linear-gradient(135deg, #1e1b4b, #3730a3); color: #ffffff; padding: 1.25rem 1.5rem; display: flex; justify-content: space-between; align-items: center;">
          <div>
            <h3 class="modal-title" id="monthly-payroll-title" style="color: #ffffff; font-size: 1.15rem; font-weight: 800; display: flex; align-items: center; gap: 0.5rem; margin: 0;">
              <span>📊 Bảng Chấm Công & Phân Bổ Công Tác Tuyển Sinh</span>
            </h3>
            <p style="font-size: 0.84rem; color: #c7d2fe; margin-top: 0.25rem; margin-bottom: 0;">
              🗓️ <strong>${escapeHtml(monthLabel)}</strong> &bull; Tổng hợp ${payrollWeeks} tuần trực văn phòng &amp; các đợt đi tour/sự kiện
            </p>
          </div>
          <button type="button" class="modal-close-btn" onclick="window.adminCloseMonthPayroll && window.adminCloseMonthPayroll()" style="color: #ffffff; background: rgba(255,255,255,0.15); border: none; font-size: 1.5rem; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center;">&times;</button>
        </div>

        <!-- Modal Body with Scroll -->
        <div class="modal-body" style="padding: 1.25rem 1.5rem; overflow-y: auto; flex: 1;">
          
          <!-- Summary Metrics Cards -->
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.85rem; margin-bottom: 1.25rem;">
            <div style="background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 10px; padding: 0.85rem 1rem;">
              <div style="font-size: 0.78rem; color: #64748b; font-weight: 600; text-transform: uppercase;">👥 Tổng Số CTV</div>
              <div style="font-size: 1.45rem; font-weight: 800; color: #1e293b; margin-top: 0.2rem;">${totalStudents} <span style="font-size: 0.85rem; font-weight: 600; color: #64748b;">sinh viên</span></div>
            </div>
            <div style="background: #ecfdf5; border: 1.5px solid #a7f3d0; border-radius: 10px; padding: 0.85rem 1rem;">
              <div style="font-size: 0.78rem; color: #047857; font-weight: 600; text-transform: uppercase;">💼 Tổng Công Toàn Đoàn</div>
              <div style="font-size: 1.45rem; font-weight: 800; color: #065f46; margin-top: 0.2rem;">${totalWorkUnits} <span style="font-size: 0.85rem; font-weight: 600; color: #047857;">công</span></div>
            </div>
            <div style="background: #eef2ff; border: 1.5px solid #c7d2fe; border-radius: 10px; padding: 0.85rem 1rem;">
              <div style="font-size: 0.78rem; color: #4338ca; font-weight: 600; text-transform: uppercase;">🏢 Trực Văn Phòng (${payrollWeeks} Tuần)</div>
              <div style="font-size: 1.45rem; font-weight: 800; color: #312e81; margin-top: 0.2rem;">${totalOfficeShifts} <span style="font-size: 0.85rem; font-weight: 600; color: #4338ca;">ca</span></div>
            </div>
            <div style="background: #fffbeb; border: 1.5px solid #fde68a; border-radius: 10px; padding: 0.85rem 1rem;">
              <div style="font-size: 0.78rem; color: #b45309; font-weight: 600; text-transform: uppercase;">🎟️ Công Sự Kiện / Tour</div>
              <div style="font-size: 1.45rem; font-weight: 800; color: #92400e; margin-top: 0.2rem;">${totalEventUnits} <span style="font-size: 0.85rem; font-weight: 600; color: #b45309;">công</span></div>
            </div>
          </div>

          <!-- Search & Filter Controls -->
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-wrap: wrap; gap: 0.75rem;">
            <div style="position: relative; flex: 1; min-width: 240px; max-width: 400px;">
              <input type="text" id="payroll-search-input" placeholder="🔍 Tìm theo Tên hoặc MSSV…" style="width: 100%; padding: 0.5rem 0.85rem; border: 1.5px solid #cbd5e1; border-radius: 8px; font-size: 0.88rem; outline: none;">
            </div>
            <div style="display: flex; gap: 0.4rem;">
              <button type="button" class="btn btn-secondary btn-sm payroll-role-filter active" data-role="all" style="font-weight: 700;">Tất cả (${totalStudents})</button>
            </div>
          </div>

          <!-- Table Container -->
          <div style="border: 1px solid #e2e8f0; border-radius: 10px; overflow-x: auto; background: #ffffff;">
            <table class="user-mgmt-table" style="margin: 0; min-width: 780px; width: 100%; border-collapse: collapse;" id="payroll-main-table">
              <thead style="background: #f1f5f9;">
                <tr>
                  <th style="width: 50px; text-align: center; padding: 0.65rem 0.5rem;">STT</th>
                  <th style="width: 110px; padding: 0.65rem 0.75rem;">MSSV</th>
                  <th style="padding: 0.65rem 0.75rem;">Họ và Tên</th>
                  <th style="width: 100px; text-align: center; padding: 0.65rem 0.5rem;">Trực VP (ca)</th>
                  <th style="width: 100px; text-align: center; padding: 0.65rem 0.5rem;">Sự Kiện (lần)</th>
                  <th style="width: 100px; text-align: center; padding: 0.65rem 0.5rem;">Công SK</th>
                  <th style="width: 110px; text-align: center; padding: 0.65rem 0.5rem; background: #f0fdf4;">TỔNG CÔNG</th>
                  <th style="padding: 0.65rem 0.75rem;">Chi Tiết Phân Bổ</th>
                </tr>
              </thead>
              <tbody id="payroll-table-body">
                ${renderPayrollRows(payrollData)}
              </tbody>
            </table>
          </div>

        </div>

        <!-- Modal Footer -->
        <div class="modal-footer" style="padding: 0.85rem 1.5rem; background: #f8fafc; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
          <div style="font-size: 0.82rem; color: #64748b;">
            💡 <em>Quy đổi: 1 ca trực văn phòng = 1 công. Đi sự kiện: Buổi = 1 công, Cả ngày = 2 công.</em>
          </div>
          <div style="display: flex; gap: 0.5rem;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.print()" style="font-weight: 700;">
              🖨️ In Bảng Chấm Công
            </button>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.adminCloseMonthPayroll && window.adminCloseMonthPayroll()" style="font-weight: 700;">
              Đóng
            </button>
          </div>
        </div>

      </div>
    `;

    modal.style.display = 'flex';

    // Hook search & filter in modal
    const searchInput = modal.querySelector('#payroll-search-input');
    const filterBtns = modal.querySelectorAll('.payroll-role-filter');
    const tbody = modal.querySelector('#payroll-table-body');

    let currentRole = 'all';
    let currentSearch = '';

    function filterAndRender() {
      const filtered = payrollData.filter(item => {
        if (currentRole !== 'all' && item.role !== currentRole) return false;
        if (currentSearch) {
          const s = currentSearch.toLowerCase();
          const matchName = (item.fullName || '').toLowerCase().includes(s);
          const matchMssv = (item.studentMssv || '').toLowerCase().includes(s);
          if (!matchName && !matchMssv) return false;
        }
        return true;
      });
      tbody.innerHTML = renderPayrollRows(filtered);
    }

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        currentSearch = e.target.value.trim();
        filterAndRender();
      });
    }

    filterBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        filterBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentRole = btn.getAttribute('data-role') || 'all';
        filterAndRender();
      });
    });
  }

  function renderPayrollRows(list) {
    if (!list || list.length === 0) {
      return `
        <tr>
          <td colspan="8" style="text-align: center; padding: 2rem; color: #64748b;">
            Không tìm thấy dữ liệu chấm công phù hợp.
          </td>
        </tr>
      `;
    }

    return list.map((item, idx) => {
      const officeDetails = item.officeShiftDetails && item.officeShiftDetails.length > 0
        ? item.officeShiftDetails.join(', ')
        : 'Chưa có ca';

      const eventDetails = item.eventDetails && item.eventDetails.length > 0
        ? item.eventDetails.map(e => `${e.title} (${e.workUnits} công)`).join('; ')
        : '';

      const detailText = [
        officeDetails !== 'Chưa có ca' ? `🏢 ${officeDetails}` : null,
        eventDetails ? `🎟️ ${eventDetails}` : null
      ].filter(Boolean).join(' | ') || 'Chưa phân bổ';

      return `
        <tr style="border-bottom: 1px solid #f1f5f9;">
          <td style="text-align: center; font-weight: 600; color: #64748b; padding: 0.6rem 0.5rem;">${idx + 1}</td>
          <td style="font-weight: 700; color: #334155; font-size: 0.86rem; padding: 0.6rem 0.75rem;">${escapeHtml(item.studentMssv || '—')}</td>
          <td style="font-weight: 700; color: #0f172a; font-size: 0.9rem; padding: 0.6rem 0.75rem;">${escapeHtml(item.fullName)}</td>
          <td style="text-align: center; font-weight: 600; color: #3730a3; padding: 0.6rem 0.5rem;">${item.officeShiftsCount}</td>
          <td style="text-align: center; font-weight: 600; color: #92400e; padding: 0.6rem 0.5rem;">${item.eventCount}</td>
          <td style="text-align: center; font-weight: 600; color: #b45309; padding: 0.6rem 0.5rem;">${item.eventWorkUnits}</td>
          <td style="text-align: center; font-weight: 800; font-size: 1rem; color: #065f46; background: #f0fdf4; padding: 0.6rem 0.5rem;">
            <span style="background: #10b981; color: #ffffff; padding: 0.2rem 0.65rem; border-radius: 9999px; display: inline-block;">
              ${item.totalWorkUnits}
            </span>
          </td>
          <td style="font-size: 0.78rem; color: #64748b; line-height: 1.4; padding: 0.6rem 0.75rem; max-width: 250px;">
            ${escapeHtml(detailText)}
          </td>
        </tr>
      `;
    }).join('');
  }

  /**
   * ==========================================================================
   * 4. QUẢN LÝ MODAL THÊM / SỬA / XÓA SỰ KIỆN NGOẠI KIỂM
   * ==========================================================================
   */
  /**
   * ==========================================================================
   * 4a. ĐĂNG KÝ TRỰC TUYẾN — FIELDSET TRONG FORM SỰ KIỆN
   * ==========================================================================
   * Markup dùng CLASS `ev-admin-*` (css/style.css, khối EVENTS), KHÔNG style
   * inline: ratchet `tests/fixtures/ui_budget.json` đang ở mức đúng bằng số
   * thuộc tính style inline hiện có, nên thêm một cái là test đỏ.
   *
   * Cán bộ ĐƯỢC thấy hạn mức từng nhóm (đây là trang quản trị). Chỉ nhánh công
   * khai và trang sinh viên mới bị cấm (H24).
   */
  /** ms → giá trị cho <input type="datetime-local"> theo giờ máy. */
  function eventDeadlineInputValue(ms) {
    const stamp = Number(ms);
    if (!isFinite(stamp) || stamp <= 0) return '';
    const d = new Date(stamp);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
      + `T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  /** Giá trị <input type="datetime-local"> → ms (0 nếu trống/sai). */
  function parseEventDeadlineInput(text) {
    const value = String(text || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return 0;
    const ms = new Date(value).getTime();
    return isNaN(ms) ? 0 : ms;
  }

  function buildEventRegistrationFieldset(ev) {
    const source = ev && typeof ev === 'object' ? ev : {};
    const reg = EventManager && typeof EventManager.registrationOf === 'function'
      ? EventManager.registrationOf(source)
      : { enabled: false, open: true, mode: 'any', capacity: 10, oldSeats: 0, newSeats: 0, deadline: 0, description: '', startTime: '07:30', endTime: '11:30' };
    const registrants = EventManager && typeof EventManager.registrantsOf === 'function'
      ? EventManager.registrantsOf(source)
      : [];
    const locked = registrants.length > 0;
    const isAny = reg.mode !== 'split';

    const lockNote = locked
      ? `Đã có ${registrants.length} bạn đăng ký: không đổi được cách chia hạn mức, `
        + 'và không giảm được tổng số người xuống dưới con số này. Gỡ người trong bảng '
        + '"Đăng ký" trước nếu cần.'
      : 'Sinh viên chỉ thấy TỔNG số chỗ còn lại, không thấy hạn mức từng nhóm.';

    return `
      <fieldset class="ev-admin-fieldset">
        <legend class="ev-admin-legend">🗓️ Đăng Ký Trực Tuyến</legend>
        <p class="ev-admin-hint" id="ev-admin-reg-note">${escapeHtml(lockNote)}</p>

        <label class="ev-admin-toggle" for="event-input-reg-enabled">
          <input type="checkbox" id="event-input-reg-enabled" class="ev-admin-check" ${reg.enabled ? 'checked' : ''}>
          <span class="ev-admin-toggle-text">Cho sinh viên đăng ký sự kiện này</span>
        </label>

        <div class="ev-admin-reg-body" id="ev-admin-reg-body" ${reg.enabled ? '' : 'hidden'}>
          <label class="ev-admin-toggle" for="event-input-reg-open">
            <input type="checkbox" id="event-input-reg-open" class="ev-admin-check" ${reg.open ? 'checked' : ''}>
            <span class="ev-admin-toggle-text">Mở đăng ký (tắt là đóng ngay sau khi đẩy lên Cloud)</span>
          </label>

          <label class="ev-admin-toggle" for="event-input-reg-any">
            <input type="checkbox" id="event-input-reg-any" class="ev-admin-check" ${isAny ? 'checked' : ''} ${locked ? 'disabled' : ''}>
            <span class="ev-admin-toggle-text">Ai cũng đăng ký được (không chia hạn mức theo nhóm)</span>
          </label>

          <div class="ev-admin-field">
            <label class="ev-admin-label" for="event-input-description">Mô tả cho sinh viên (tối đa 500 ký tự)</label>
            <textarea id="event-input-description" class="ev-admin-input ev-admin-textarea" maxlength="500"
              placeholder="Ví dụ: Mang theo áo Ban, tập trung 07:15 tại cổng chính.">${escapeHtml(reg.description || '')}</textarea>
          </div>

          <div class="ev-admin-grid">
            <div class="ev-admin-field">
              <label class="ev-admin-label" for="event-input-reg-capacity">Tổng số người</label>
              <input type="number" id="event-input-reg-capacity" class="ev-admin-input" min="1" max="200" step="1"
                value="${Number(reg.capacity) || 10}" ${isAny ? '' : 'readonly'}>
            </div>
            <div class="ev-admin-field ev-admin-split-field" id="ev-admin-field-old" ${isAny ? 'hidden' : ''}>
              <label class="ev-admin-label" for="event-input-reg-old">Số chỗ nhóm Cũ</label>
              <input type="number" id="event-input-reg-old" class="ev-admin-input" min="0" max="200" step="1"
                value="${Number(reg.oldSeats) || 0}" ${isAny ? 'disabled' : ''}>
            </div>
            <div class="ev-admin-field ev-admin-split-field" id="ev-admin-field-new" ${isAny ? 'hidden' : ''}>
              <label class="ev-admin-label" for="event-input-reg-new">Số chỗ nhóm Mới</label>
              <input type="number" id="event-input-reg-new" class="ev-admin-input" min="0" max="200" step="1"
                value="${Number(reg.newSeats) || 0}" ${isAny ? 'disabled' : ''}>
            </div>
          </div>

          <div class="ev-admin-grid">
            <div class="ev-admin-field">
              <label class="ev-admin-label" for="event-input-start-time">Giờ bắt đầu</label>
              <input type="time" id="event-input-start-time" class="ev-admin-input" value="${escapeHtml(reg.startTime || '')}">
            </div>
            <div class="ev-admin-field">
              <label class="ev-admin-label" for="event-input-end-time">Giờ kết thúc</label>
              <input type="time" id="event-input-end-time" class="ev-admin-input" value="${escapeHtml(reg.endTime || '')}">
            </div>
            <div class="ev-admin-field">
              <label class="ev-admin-label" for="event-input-reg-deadline">Hạn đăng ký</label>
              <input type="datetime-local" id="event-input-reg-deadline" class="ev-admin-input"
                value="${escapeHtml(eventDeadlineInputValue(reg.deadline))}">
            </div>
          </div>

          <p class="ev-admin-hint">Tự đóng khi đủ người (không có danh sách chờ). Sinh viên huỷ hoặc
            đổi ý được bất cứ lúc nào tới khi đăng ký đóng; huỷ thì chỗ trống lại.
            Để trống hạn đăng ký thì hệ thống lấy đúng giờ bắt đầu sự kiện.</p>
        </div>
      </fieldset>
    `;
  }

  /** Nối các ô của fieldset đăng ký: hiện/ẩn, tổng = Cũ + Mới. */
  function wireEventRegistrationFieldset(modal) {
    if (!modal) return;
    const enabled = modal.querySelector('#event-input-reg-enabled');
    const body = modal.querySelector('#ev-admin-reg-body');
    const any = modal.querySelector('#event-input-reg-any');
    const capacity = modal.querySelector('#event-input-reg-capacity');
    const oldField = modal.querySelector('#ev-admin-field-old');
    const newField = modal.querySelector('#ev-admin-field-new');
    const oldInput = modal.querySelector('#event-input-reg-old');
    const newInput = modal.querySelector('#event-input-reg-new');

    if (enabled && body) {
      enabled.addEventListener('change', () => {
        body.hidden = !enabled.checked;
      });
    }

    const syncSplit = () => {
      if (!any || !capacity) return;
      const split = !any.checked;
      if (oldField) oldField.hidden = !split;
      if (newField) newField.hidden = !split;
      if (oldInput) oldInput.disabled = !split;
      if (newInput) newInput.disabled = !split;
      capacity.readOnly = split;
      if (split) {
        const total = (parseInt(oldInput && oldInput.value, 10) || 0)
          + (parseInt(newInput && newInput.value, 10) || 0);
        capacity.value = String(total);
      }
    };

    if (any) any.addEventListener('change', syncSplit);
    [oldInput, newInput].forEach(input => {
      if (input) input.addEventListener('input', syncSplit);
    });
  }

  /**
   * Đọc fieldset đăng ký thành khối `registration`.
   * `undefined` = form không có fieldset (gọi từ test/API), `null` = nhập sai.
   * Giờ mặc định và trần hạn đăng ký do `normalizeRegistration` tính từ chính
   * bản ghi sự kiện (ngày + buổi), nên ở đây không cần truyền lại.
   */
  function readEventRegistrationInput() {
    const enabled = document.getElementById('event-input-reg-enabled');
    if (!enabled) return undefined;

    const open = document.getElementById('event-input-reg-open');
    const any = document.getElementById('event-input-reg-any');
    const capacity = document.getElementById('event-input-reg-capacity');
    const oldInput = document.getElementById('event-input-reg-old');
    const newInput = document.getElementById('event-input-reg-new');
    const deadline = document.getElementById('event-input-reg-deadline');
    const description = document.getElementById('event-input-description');
    const startTime = document.getElementById('event-input-start-time');
    const endTime = document.getElementById('event-input-end-time');

    const mode = (any && !any.checked) ? 'split' : 'any';
    const oldSeats = parseInt(oldInput && oldInput.value, 10) || 0;
    const newSeats = parseInt(newInput && newInput.value, 10) || 0;
    const total = mode === 'split'
      ? oldSeats + newSeats
      : (parseInt(capacity && capacity.value, 10) || 0);

    if (enabled.checked && total < 1) {
      showToast('Hãy nhập số người được đăng ký (ít nhất 1 chỗ).', 'error');
      return null;
    }
    const start = String((startTime && startTime.value) || '').trim();
    const end = String((endTime && endTime.value) || '').trim();
    if (enabled.checked && start && end && end <= start) {
      showToast('Giờ kết thúc phải sau giờ bắt đầu.', 'error');
      return null;
    }

    return {
      enabled: enabled.checked === true,
      open: !open || open.checked === true,
      mode: mode,
      capacity: total,
      oldSeats: oldSeats,
      newSeats: newSeats,
      deadline: parseEventDeadlineInput(deadline && deadline.value),
      description: String((description && description.value) || ''),
      startTime: start,
      endTime: end
    };
  }

  function handleOpenAddEventModal(eventData) {
    let modal = document.getElementById('modal-event-form');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-event-form';
      modal.className = 'modal-overlay modal-backdrop';
      // H4 (bước A8, giữ sau khi gộp A11): bộ thuộc tính a11y nằm trên CHÍNH
      // vỏ mang class modal-overlay. js/a11y_modal.js theo dõi thẻ này để bẫy
      // focus, và trình đọc màn hình chỉ công bố "hộp thoại" khi thẻ đó khai
      // báo. aria-labelledby trỏ tới #modal-event-form-title ở dưới. A11 thêm
      // cùng bộ thuộc tính này (trỏ #event-form-title) — chỉ giữ MỘT bản, bản
      // của A8, vì A8 cũng viết lại tiêu đề thành .ev-form-title.
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('tabindex', '-1');
      modal.setAttribute('aria-labelledby', 'modal-event-form-title');
      modal.style.display = 'none';
      document.body.appendChild(modal);
    }

    const students = (state.students && state.students.length > 0) ? state.students : [];
    const ev = eventData || {};
    const assignedIds = new Set(ev.assignedStudentIds || []);

    const studentsHtml = students.length > 0
      ? students.map(st => {
          const isChecked = assignedIds.has(st.id) || (st.studentId && assignedIds.has(st.studentId));
          return `
            <label class="ev-pick-row">
              <input type="checkbox" class="event-student-cb" value="${escapeHtml(st.id)}" ${isChecked ? 'checked' : ''}>
              <span class="ev-pick-name">${escapeHtml(st.fullName)}</span>
              <span class="ev-pick-mssv">(${escapeHtml(st.studentId || '')})</span>
            </label>
          `;
        }).join('')
      : '<div class="ev-pick-empty">Chưa có sinh viên nào trong danh sách.</div>';

    modal.innerHTML = `
      <div class="modal-box ev-form-panel">
        <div class="modal-header ev-form-header">
          <div>
            <h3 class="modal-title ev-form-title" id="modal-event-form-title">
              🎟️ ${ev.id ? 'Chỉnh Sửa Sự Kiện / Tour' : 'Thêm Sự Kiện / Tour Tuyển Sinh'}
            </h3>
            <p class="ev-form-subtitle">
              Ghi nhận các hoạt động đi tour ngoại kiểm để tính công tự động vào bảng chấm công tháng
            </p>
          </div>
          <button type="button" class="modal-close-btn" onclick="window.adminCloseEventModal && window.adminCloseEventModal()" aria-label="Đóng">&times;</button>
        </div>

        <form id="admin-event-form" class="ev-form" onsubmit="event.preventDefault(); window.adminSaveEvent && window.adminSaveEvent();">
          <input type="hidden" id="event-input-id" value="${escapeHtml(ev.id || '')}">
          <div class="modal-body ev-form-body">

            <div class="form-group ev-form-group">
              <label class="form-label" for="event-input-title">Tên Sự Kiện / Chương Trình <span class="required">*</span></label>
              <input type="text" id="event-input-title" class="form-input" placeholder="Ví dụ: Tư vấn tuyển sinh THPT Gia Định" value="${escapeHtml(ev.title || '')}" required>
            </div>

            <div class="ev-form-grid">
              <div class="form-group">
                <label class="form-label" for="event-input-date">Ngày Diễn Ra <span class="required">*</span></label>
                <input type="date" id="event-input-date" class="form-input" value="${escapeHtml(ev.date || new Date().toISOString().split('T')[0])}" required>
              </div>
              <div class="form-group">
                <label class="form-label" for="event-input-timeofday">Buổi / Khung Giờ</label>
                <select id="event-input-timeofday" class="form-input">
                  <option value="morning" ${ev.timeOfDay === 'morning' ? 'selected' : ''}>Sáng (07:30 - 11:30) [1 công]</option>
                  <option value="afternoon" ${ev.timeOfDay === 'afternoon' ? 'selected' : ''}>Chiều (13:00 - 16:30) [1 công]</option>
                  <option value="fullday" ${ev.timeOfDay === 'fullday' ? 'selected' : ''}>Cả ngày (07:30 - 16:30) [2 công]</option>
                </select>
              </div>
            </div>

            <div class="ev-form-grid">
              <div class="form-group">
                <label class="form-label" for="event-input-workunits">Số Công Quy Đổi</label>
                <input type="number" id="event-input-workunits" class="form-input" min="0.5" step="0.5" value="${ev.workUnits || (ev.timeOfDay === 'fullday' ? 2 : 1)}">
              </div>
              <div class="form-group">
                <label class="form-label" for="event-input-location">Địa Điểm</label>
                <input type="text" id="event-input-location" class="form-input" placeholder="Ví dụ: Bình Thạnh, TP.HCM" value="${escapeHtml(ev.location || '')}">
              </div>
            </div>

            <div class="form-group ev-form-group">
              <label class="form-label" for="event-input-note">Ghi Chú</label>
              <input type="text" id="event-input-note" class="form-input" placeholder="Ghi chú thêm về trang thiết bị, phương tiện…" value="${escapeHtml(ev.note || '')}">
            </div>

            ${buildEventRegistrationFieldset(ev)}

            <div class="form-group">
              <div class="ev-pick-head">
                <label class="form-label ev-pick-label">
                  👥 Chọn Sinh Viên CTV Tham Gia:
                </label>
                <div class="ev-pick-actions">
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-event-select-all">Chọn tất cả</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-event-deselect-all">Bỏ chọn</button>
                </div>
              </div>
              <div class="ev-pick-list">
                ${studentsHtml}
              </div>
            </div>

          </div>

          <div class="modal-footer ev-form-footer">
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.adminCloseEventModal && window.adminCloseEventModal()">Hủy Bỏ</button>
            <button type="submit" class="btn btn-primary btn-sm ev-form-save">
              💾 Lưu Sự Kiện
            </button>
          </div>
        </form>
      </div>
    `;

    modal.style.display = 'flex';

    // Auto update work units when timeOfDay changes
    const timeSelect = modal.querySelector('#event-input-timeofday');
    const workInput = modal.querySelector('#event-input-workunits');
    if (timeSelect && workInput) {
      timeSelect.addEventListener('change', () => {
        workInput.value = timeSelect.value === 'fullday' ? 2 : 1;
      });
    }

    const btnSelectAll = modal.querySelector('#btn-event-select-all');
    const btnDeselectAll = modal.querySelector('#btn-event-deselect-all');
    if (btnSelectAll) {
      btnSelectAll.addEventListener('click', () => {
        modal.querySelectorAll('.event-student-cb').forEach(cb => cb.checked = true);
      });
    }
    if (btnDeselectAll) {
      btnDeselectAll.addEventListener('click', () => {
        modal.querySelectorAll('.event-student-cb').forEach(cb => cb.checked = false);
      });
    }

    wireEventRegistrationFieldset(modal);
  }

  function handleSaveEvent(eventData) {
    let payload = eventData;
    if (!payload || !payload.title) {
      const idInput = document.getElementById('event-input-id');
      const titleInput = document.getElementById('event-input-title');
      const dateInput = document.getElementById('event-input-date');
      const timeInput = document.getElementById('event-input-timeofday');
      const workInput = document.getElementById('event-input-workunits');
      const locInput = document.getElementById('event-input-location');
      const noteInput = document.getElementById('event-input-note');
      const checkedBoxes = document.querySelectorAll('.event-student-cb:checked');

      if (!titleInput || !titleInput.value.trim()) {
        showToast('Vui lòng nhập tên sự kiện!', 'error');
        return null;
      }

      const assignedStudentIds = Array.from(checkedBoxes).map(cb => cb.value);

      const registration = readEventRegistrationInput();
      // null = người dùng nhập sai (đã hiện toast), dừng lại để họ sửa.
      if (registration === null) return null;

      payload = {
        id: idInput?.value || undefined,
        title: titleInput.value.trim(),
        date: dateInput?.value || new Date().toISOString().split('T')[0],
        timeOfDay: timeInput?.value || 'morning',
        workUnits: parseFloat(workInput?.value) || (timeInput?.value === 'fullday' ? 2 : 1),
        location: locInput?.value?.trim() || '',
        note: noteInput?.value?.trim() || '',
        assignedStudentIds: assignedStudentIds
      };
      if (registration !== undefined) payload.registration = registration;
    }

    // Sửa = cập nhật TẠI CHỖ, không còn "xoá rồi thêm lại".
    //
    // Cặp xoá+thêm giữ được `id` nhưng đặt lại `createdAt`, và quan trọng hơn:
    // nó xoá mất `registration.poolOf` cùng `registeredMssvs`. Với đăng ký trực
    // tuyến thì `id` là khoá của ba nhánh trên Firebase, nên bản ghi phải ổn
    // định tuyệt đối.
    let savedItem;
    try {
      savedItem = payload.id
        ? EventManager.updateEvent(payload.id, payload)
        : EventManager.addEvent(payload);
    } catch (err) {
      showToast(err && err.message ? err.message : 'Không lưu được sự kiện!', 'error');
      return null;
    }
    if (!savedItem) {
      showToast('Không tìm thấy sự kiện cần sửa!', 'error');
      return null;
    }

    closeEventModal();
    showToast(`Đã lưu sự kiện "${savedItem.title}" thành công!`, 'success');
    publishEventChange();
    return savedItem;
  }

  /**
   * Cán bộ vừa thêm / sửa / xoá sự kiện: đưa thay đổi lên Cloud để bảng sự
   * kiện công khai (`tvts_public/eventBoard`, dựng lại trong pushToCloud) bỏ
   * hoặc cập nhật sự kiện đó trên trang sinh viên.
   *
   * 1. Đánh dấu "máy có thay đổi chưa đẩy" NGAY (đồng bộ): nếu tải lại trang
   *    trước khi đẩy xong, lượt kéo tự động sẽ giữ bản trên máy thay vì kéo
   *    bản Cloud cũ về — trước đây sự kiện vừa xoá "sống lại" theo đường này.
   * 2. Đẩy giống saveStudents (tôn trọng canAutoPushToCloud / phiên khôi phục).
   *
   * KHÔNG gắn vào 'ts:data-changed': lượt kéo Cloud cũng phát sự kiện đó, gắn
   * vào sẽ thành vòng lặp kéo → đẩy.
   */
  function publishEventChange() {
    const csm = window.CloudSyncManager;
    if (!csm) return;
    if (typeof csm.markLocalDirty === 'function') {
      try { csm.markLocalDirty(); } catch (e) { /* không đánh dấu được thì vẫn đẩy */ }
    }
    if (canAutoPushToCloud()) pushCloudWithWarning();
  }

async function handleDeleteEvent(id) {
      const dcevent = await confirmDangerAction({
        title: "Xóa sự kiện",
        message: "Sự kiện này sẽ bị xóa cùng toàn bộ công của các bạn tham gia.",
        losses: ["Sự kiện", "Mọi bản ghi công của người tham gia"],
        keyword: 'XOA SK',
        confirmLabel: "Xóa sự kiện",
      });
      if (!dcevent) {
        return;
      }
    const updated = EventManager.deleteEvent(id);
    if (!updated) {
      showToast('Không tìm thấy sự kiện cần xóa!', 'error');
      return updated;
    }
    showToast('Đã xóa sự kiện thành công!', 'info');
    publishEventChange();
    return updated;
  }

  function closeEventModal() {
    const modal = document.getElementById('modal-event-form');
    if (modal) modal.style.display = 'none';
  }

  window.adminApproveSwap = (swapId) => handleApproveSwap(swapId);
  window.adminRejectSwap = (swapId) => handleRejectSwap(swapId);
  window.adminOpenSwapModal = () => openSwapMgmtModal();
  window.adminCloseSwapModal = () => closeSwapMgmtModal();
  window.adminOpenBackupModal = () => openBackupCenterModal();
  window.adminCloseBackupModal = () => closeBackupCenterModal();
  window.adminTriggerCreateWebBackup = (customName) => handleTriggerCreateWebBackup(customName);
  window.adminRestoreFromWebBackup = (id) => handleRestoreFromWebBackup(id);
  window.adminDownloadSingleWebBackup = (id) => handleDownloadSingleWebBackup(id);
  window.adminDeleteWebBackup = (id) => handleDeleteWebBackup(id);
  window.adminStartNewMonth = () => handleStartNewMonth();
  window.adminOpenAddEventModal = (eventData) => handleOpenAddEventModal(eventData);
  window.adminSaveEvent = (eventData) => handleSaveEvent(eventData);
  window.adminDeleteEvent = (id) => handleDeleteEvent(id);
  window.adminCloseEventModal = () => closeEventModal();

  // API nội bộ cho bộ kiểm thử tự động (không dùng trong giao diện).
  window.adminTestHelper = {
    loadData,
    saveStudents,
    saveSchedule,
    runFullSchedule,
    switchAdminMonth,
    getMonthCapacity,
    getMonthSnapshotReport,
    getMonthCoverage,
    saveMonthCapacity,
    setMonthCapacityQuick,
    normalizeGroupPriority,
    groupPriorityApplies,
    updateShiftCapacityButtonLabel,
    // Dùng cho kiểm thử: công bằng liên tháng (cửa sổ 3 tháng có giảm dần).
    HISTORY_FAIRNESS_WEIGHTS,
    buildHistoricalShiftCounts,
    countAssignedShiftsByStudent,
    // Dùng cho kiểm thử giao diện: dựng lại lưới tháng / lưới tuần.
    renderMasterMonthGrid,
    renderTimetable,
    // Dùng cho kiểm thử: sổ tay gán ca theo tháng.
    recordManualSlot,
    reapplyManualSlots,
    harvestManualSlotsFromSchedule,
    clearWeekAssignments,
    // Dùng cho kiểm thử: chuẩn hoá id CTV + vẽ bảng CTV.
    normalizeStudentIds,
    renderStudentTable,
    renderStudentRegistrationSummary,
    renderFairness,
    getRegisteredShiftCount,
    computeMonthlyAssignedCounts,
    // Dùng cho kiểm thử: bộ dựng dữ liệu + sắp xếp của bảng Thống Kê Số Ca.
    computeWeeklyAssignedCounts,
    buildFairnessStatsModel,
    sortFairnessStatsRows,
    formatSignedCount,
    formatDecimalCount,
    normalizeConfiguredMonthCapacity,
    renderPendingClaims,
    approvePendingClaim,
    rejectPendingClaim,
    findMissingWeekRegistrations,
    describeMissingWeekRegistrations,
    renderNeedsAction,
    // Dùng cho kiểm thử: tháng 4|5 tuần, ngày lễ và chuyển kỳ 12/2026.
    getWeekCount,
    getCurrentWeekCount,
    getActiveCalendarWeeks,
    getMonthShiftTotal,
    ensureBlankMonthSchedule,
    switchAdminWeek,
    updateMonthNavigatorUI,
    buildWeeklyAvailabilityEditor,
    updateStudentModalShiftSummary,
    migrateStoredMonthsToCurrentCalendar,
    generateUteExportData,
    getExportMonthSpan,
    openExcelModal,
    syncExcelRangeOptions,
    buildUteTsvString,
    setAllAdminSlotCheckboxes,
    collectWeeklyShiftsFromCheckboxes,
    renderSummary,
    clearWeekAssignmentsForTest: clearWeekAssignments,
    getState: () => ({ ...state })
  };

  // Chẩn đoán & kiểm thử nhập CSV: giữ đúng chữ ký parseStudentsCsv() cũ
  // (trả về mảng) và bổ sung analyzer có báo cáo lỗi/cảnh báo/thống kê.
  window.csvImportTestHelper = {
    parseStudentsCsv,
    analyzeStudentsCsv,
    isGoogleFormResponseCsv,
    analyzeGoogleFormCsv,
    // Luồng hộp nhập (mở → chọn file → xác nhận) cho kiểm thử hồi quy.
    openImportModal,
    handleImportFileSelect,
    renderImportPreview,
    confirmImportStudents,
    cloneShiftsToEveryWeek,
    getAvailabilityMonthAheadOfView
  };

  window.EventManager = EventManager;
  window.PayrollCalculator = PayrollCalculator;
  window.WebBackupManager = {
    getWebBackups,
    createWebBackup,
    restoreFromWebBackup: handleRestoreFromWebBackup,
    deleteWebBackup: handleDeleteWebBackup,
    adminViewMonthPayroll: handleViewMonthPayroll,
    MAX_WEB_BACKUPS,
    RETENTION_PERIOD_MS
  };

  /**
   * ==========================================================================
   * TIỆN ÍCH SAO LƯU NHANH & SỰ KIỆN & CHẤM CÔNG THÁNG (PAYROLL-01 & 02)
   * ==========================================================================
   */
  window.adminQuickBackupCurrentMonth = function() {
    const now = new Date();
    const monthNum = now.getMonth() + 1;
    const yearNum = now.getFullYear();
    const monthLabel = `Tháng ${monthNum}/${yearNum}`;
    const name = `Bản sao lưu ${monthLabel} (${String(now.getHours()).padStart(2, '0')}h${String(now.getMinutes()).padStart(2, '0')})`;
    createWebBackup(name);
    showToast(`Đã tạo bản sao lưu nhanh cho ${monthLabel} trên web thành công!`, 'success');
  };

  window.renderEventsTable = function() {
    const tbody = document.getElementById('events-table-body');
    const badge = document.getElementById('badge-events-count');
    if (!tbody) return;

    const events = EventManager.getEvents();
    if (badge) {
      badge.textContent = `${events.length} sự kiện`;
    }

    if (events.length === 0) {
      tbody.innerHTML = `
        <tr class="ev-empty-row">
          <td colspan="8">
            <div class="empty-state">
              <div class="empty-state-icon">🎟️</div>
              <h3>Chưa có sự kiện ngoại kiểm nào được tạo</h3>
              <p>Thêm sự kiện đi tour để tự động tính công cho cộng tác viên.</p>
              <button type="button" class="btn btn-primary btn-sm" aria-haspopup="dialog" onclick="window.adminOpenAddEventModal && window.adminOpenAddEventModal()">
                🎟️ Thêm Sự Kiện Đầu Tiên
              </button>
            </div>
          </td>
        </tr>
      `;
      return;
    }

    // Lookup tên CTV
    let studentList = state.students || [];
    if (!studentList || studentList.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
        if (raw) studentList = JSON.parse(raw) || [];
      } catch (e) {}
    }
    const stMap = new Map();
    studentList.forEach(s => {
      stMap.set(s.id, s.fullName);
      if (s.studentId) stMap.set(s.studentId, s.fullName);
    });

    tbody.innerHTML = events.map((ev, idx) => {
      const assignedNames = (ev.assignedStudentIds || []).map(id => stMap.get(id) || id).slice(0, 3).join(', ');
      const moreCount = (ev.assignedStudentIds || []).length > 3 ? ` +${(ev.assignedStudentIds || []).length - 3}` : '';
      const sessionLabel = ev.timeOfDay === 'morning' ? 'Sáng (1 công)' : (ev.timeOfDay === 'afternoon' ? 'Chiều (1 công)' : 'Cả ngày (2 công)');

      // `data-label` trên từng ô: ở ≤1023,98px bảng sự kiện cũng chuyển sang
      // dạng thẻ như bảng CTV (A7), `thead` vào .sr-only nên mỗi ô phải tự
      // mang lại tên cột của mình.
      return `
        <tr>
          <td class="ev-cell-stt" data-label="STT">${idx + 1}</td>
          <td data-label="Tên Sự Kiện">
            <div class="ev-cell-title">${escapeHtml(ev.title)}</div>
            ${ev.note ? `<div class="ev-cell-sub">${escapeHtml(ev.note)}</div>` : ''}
          </td>
          <td data-label="Ngày Diễn Ra">
            <div class="ev-cell-date">${escapeHtml(ev.date)}</div>
          </td>
          <td class="ev-cell-session" data-label="Buổi">
            <span class="badge ev-session-badge">
              ${escapeHtml(sessionLabel)}
            </span>
          </td>
          <td data-label="Địa Điểm">
            <div class="ev-cell-text">${escapeHtml(ev.location || '-')}</div>
          </td>
          <td data-label="CTV Tham Gia">
            <div class="ev-cell-count-line">
              👥 ${(ev.assignedStudentIds || []).length} bạn
            </div>
            <div class="ev-cell-sub" title="${escapeHtml((ev.assignedStudentIds || []).map(id => stMap.get(id) || id).join(', '))}">
              ${escapeHtml(assignedNames + moreCount)}
            </div>
          </td>
          ${renderEventRegistrationCell(ev)}
          <td class="ev-cell-actions" data-label="Thao Tác">
            <button type="button" class="btn btn-secondary btn-sm btn-icon" aria-haspopup="dialog" onclick="window.adminEditEvent && window.adminEditEvent('${escapeHtml(ev.id)}')" aria-label="Sửa sự kiện ${escapeHtml(ev.title)}" title="Sửa thông tin sự kiện này">
              ✏️
            </button>
            <button type="button" class="btn btn-danger-outline btn-sm btn-icon" onclick="window.adminDeleteEvent && window.adminDeleteEvent('${escapeHtml(ev.id)}')" aria-label="Xóa sự kiện ${escapeHtml(ev.title)}" title="Xóa sự kiện này">
              🗑️
            </button>
          </td>
        </tr>
      `;
    }).join('');
  };


  /**
   * ==========================================================================
   * 4b. DANH SÁCH ĐĂNG KÝ SỰ KIỆN (cột "Đăng Ký" + bảng người đăng ký)
   * ==========================================================================
   * Nguồn sự thật là `tvts_requests/event_regs` trên Cloud. Máy cán bộ chỉ giữ
   * BẢN SAO ở khoá EVENT_REGS (do CloudSyncManager.applyRequestsPayload ghi khi
   * bấm "Nhận ca rảnh" hoặc "Làm mới" trong bảng này), nên nút "Gỡ" ghi thẳng
   * lên Cloud rồi tải lại — không bao giờ đẩy bản sao cục bộ lên đè.
   */
  function getEventRegsSnapshot() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EVENT_REGS);
      if (!raw) return { regs: {}, seats: {}, fetchedAt: 0 };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return { regs: {}, seats: {}, fetchedAt: 0 };
      return {
        regs: (parsed.regs && typeof parsed.regs === 'object') ? parsed.regs : {},
        seats: (parsed.seats && typeof parsed.seats === 'object') ? parsed.seats : {},
        fetchedAt: Number(parsed.fetchedAt) || 0
      };
    } catch (e) {
      return { regs: {}, seats: {}, fetchedAt: 0 };
    }
  }

  /** Bảng đăng ký của MỘT sự kiện, đã nối với danh bạ CTV. */
  function getEventRegistrantRows(eventId) {
    const snapshot = getEventRegsSnapshot();
    const node = snapshot.regs[eventId];
    if (!node || typeof node !== 'object') return [];

    let students = state.students || [];
    if (!students || students.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
        if (raw) students = JSON.parse(raw) || [];
      } catch (e) { students = []; }
    }
    const byMssv = new Map();
    (students || []).forEach(st => {
      if (st && st.studentId) byMssv.set(String(st.studentId), st);
    });

    return Object.keys(node)
      .filter(mssv => node[mssv] && typeof node[mssv] === 'object')
      .map(mssv => {
        const row = node[mssv];
        const student = byMssv.get(String(mssv)) || null;
        return {
          mssv: String(mssv),
          seat: String(row.seat || ''),
          at: Number(row.at) || 0,
          fullName: (student && student.fullName) || String(row.fullName || ''),
          role: student ? (student.role === 'old' ? 'old' : 'new') : ''
        };
      })
      .sort((a, b) => (a.at - b.at) || (a.mssv < b.mssv ? -1 : 1));
  }

  function eventRegistrationStatusLabel(ev, takenCount) {
    const reg = EventManager.registrationOf(ev);
    const board = window.EventBoard;
    if (!reg.enabled) return { text: 'Chưa bật', chip: 'ev-admin-chip-off' };
    if (reg.open !== true) return { text: 'Đã đóng', chip: 'ev-admin-chip-off' };
    if (reg.deadline > 0 && Date.now() >= reg.deadline) {
      return { text: 'Hết hạn', chip: 'ev-admin-chip-off' };
    }
    const total = board ? board.seatCount(EventManager.seatPlanOf(ev)) : reg.capacity;
    if (takenCount >= total && total > 0) return { text: 'Đã đủ', chip: 'ev-admin-chip-full' };
    return { text: 'Đang mở', chip: 'ev-admin-chip-open' };
  }

  function renderEventRegistrationCell(ev) {
    const reg = EventManager.registrationOf(ev);
    const board = window.EventBoard;
    const total = board ? board.seatCount(EventManager.seatPlanOf(ev)) : (reg.capacity || 0);
    const taken = getEventRegistrantRows(ev.id).length;
    const status = eventRegistrationStatusLabel(ev, taken);
    const idAttr = escapeHtml(ev.id);

    if (!reg.enabled) {
      return `
        <td class="ev-admin-cell-reg" data-label="Đăng Ký">
          <span class="ev-admin-chip ev-admin-chip-off">${escapeHtml(status.text)}</span>
        </td>
      `;
    }

    return `
      <td class="ev-admin-cell-reg" data-label="Đăng Ký">
        <div class="ev-admin-cell-count">${taken}/${total} chỗ</div>
        <span class="ev-admin-chip ${status.chip}">${escapeHtml(status.text)}</span>
        <button type="button" class="btn btn-secondary btn-sm ev-admin-cell-btn"
                onclick="window.adminOpenEventRegistrants && window.adminOpenEventRegistrants('${idAttr}')"
                title="Xem danh sách đăng ký của sự kiện này"
                aria-label="Xem danh sách đăng ký: ${escapeHtml(ev.title || '')}">
          👥 Danh sách
        </button>
      </td>
    `;
  }

  function closeEventRegistrantsModal() {
    const modal = document.getElementById('modal-event-registrants');
    if (modal) modal.style.display = 'none';
  }

  function renderEventRegistrantsModal(eventId) {
    const ev = EventManager.getEvents().find(e => e.id === eventId);
    if (!ev) {
      showToast('Không tìm thấy sự kiện!', 'error');
      return;
    }

    let modal = document.getElementById('modal-event-registrants');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-event-registrants';
      modal.className = 'modal-overlay modal-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('tabindex', '-1');
      modal.setAttribute('aria-labelledby', 'ev-registrants-title');
      modal.style.display = 'none';
      document.body.appendChild(modal);
    }

    const reg = EventManager.registrationOf(ev);
    const board = window.EventBoard;
    const seatPlan = EventManager.seatPlanOf(ev);
    const total = board ? board.seatCount(seatPlan) : (reg.capacity || 0);
    const rows = getEventRegistrantRows(eventId);
    const snapshot = getEventRegsSnapshot();
    const fetchedText = snapshot.fetchedAt > 0
      ? new Date(snapshot.fetchedAt).toLocaleString('vi-VN')
      : 'chưa tải lần nào';

    // Đếm theo nhóm — cán bộ ĐƯỢC thấy, sinh viên thì không (H24).
    let groupSummary = '';
    if (reg.mode === 'split' && board) {
      const map = (reg.poolOf && reg.poolOf.old) ? reg.poolOf : { old: 'p', new: 'q' };
      const oldTaken = rows.filter(r => r.seat && r.seat[0] === map.old).length;
      const newTaken = rows.filter(r => r.seat && r.seat[0] === map.new).length;
      groupSummary = `Cũ ${oldTaken}/${reg.oldSeats} · Mới ${newTaken}/${reg.newSeats}`;
    }

    // Người chưa đăng ký, để cán bộ thêm hộ.
    let students = state.students || [];
    if (!students || students.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
        if (raw) students = JSON.parse(raw) || [];
      } catch (e) { students = []; }
    }
    const registeredSet = new Set(rows.map(r => r.mssv));
    const candidates = (students || [])
      .filter(st => st && st.studentId && !registeredSet.has(String(st.studentId)))
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'vi'));

    const rowsHtml = rows.length > 0
      ? rows.map((row, idx) => `
          <tr>
            <td class="ev-admin-num" data-label="STT">${idx + 1}</td>
            <td class="ev-admin-mono" data-label="MSSV">${escapeHtml(row.mssv)}</td>
            <td data-label="Họ và tên">${escapeHtml(row.fullName || '—')}</td>
            <td data-label="Phân loại">${row.role ? `<span class="badge ${row.role === 'old' ? 'badge-old' : 'badge-new'}">${row.role === 'old' ? 'Cũ' : 'Mới'}</span>` : '—'}</td>
            <td class="ev-admin-mono" data-label="Thời gian">${row.at > 0 ? escapeHtml(new Date(row.at).toLocaleString('vi-VN')) : '—'}</td>
            <td class="ev-admin-num" data-label="">
              <button type="button" class="btn btn-danger-outline btn-sm ev-admin-cell-btn"
                      onclick="window.adminRemoveEventRegistrant && window.adminRemoveEventRegistrant('${escapeHtml(eventId)}','${escapeHtml(row.mssv)}','${escapeHtml(row.seat)}')"
                      aria-label="Gỡ ${escapeHtml(row.fullName || row.mssv)} khỏi danh sách đăng ký">
                Gỡ
              </button>
            </td>
          </tr>
        `).join('')
      : `<tr><td colspan="6" class="ev-admin-empty">Chưa có ai đăng ký. Bấm "Làm mới" để tải danh sách từ Đám mây.</td></tr>`;

    modal.innerHTML = `
      <div class="modal-box ev-admin-panel">
        <div class="modal-header ev-admin-panel-head">
          <div>
            <h3 class="modal-title" id="ev-registrants-title">👥 Danh sách đăng ký — ${escapeHtml(ev.title || '')}</h3>
            <p class="ev-admin-hint">${rows.length}/${total} chỗ${groupSummary ? ' · ' + escapeHtml(groupSummary) : ''}
              · Danh sách cập nhật lúc ${escapeHtml(fetchedText)}</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm"
                  onclick="window.adminCloseEventRegistrants && window.adminCloseEventRegistrants()"
                  aria-label="Đóng danh sách đăng ký">Đóng</button>
        </div>

        <div class="modal-body ev-admin-panel-body">
          <p class="ev-admin-hint">Gỡ một người cũng là cách đánh dấu vắng mặt: ở lần đồng bộ kế
            tiếp người đó mất công sự kiện. Sinh viên chỉ thấy tổng số chỗ còn lại.</p>

          <div class="ev-admin-toolbar">
            <button type="button" class="btn btn-secondary btn-sm ev-admin-cell-btn"
                    onclick="window.adminRefreshEventRegistrants && window.adminRefreshEventRegistrants('${escapeHtml(eventId)}')">
              🔄 Làm mới
            </button>
            <button type="button" class="btn btn-secondary btn-sm ev-admin-cell-btn"
                    onclick="window.adminExportEventRegistrants && window.adminExportEventRegistrants('${escapeHtml(eventId)}')">
              ⬇️ Xuất CSV
            </button>
          </div>

          <div class="ev-admin-toolbar">
            <label class="ev-admin-label" for="ev-registrants-add-select">Thêm người đã đăng ký hộ</label>
            <select id="ev-registrants-add-select" class="ev-admin-input ev-admin-select">
              <option value="">— Chọn cộng tác viên —</option>
              ${candidates.map(st => `<option value="${escapeHtml(st.studentId)}">${escapeHtml(st.fullName || '')} (${escapeHtml(st.studentId)})</option>`).join('')}
            </select>
            <button type="button" class="btn btn-primary btn-sm ev-admin-cell-btn"
                    onclick="window.adminAddEventRegistrant && window.adminAddEventRegistrant('${escapeHtml(eventId)}')">
              ➕ Thêm
            </button>
          </div>

          <div class="data-table-container">
            <table class="data-table ev-admin-reg-table table-as-cards">
              <thead>
                <tr>
                  <th>STT</th>
                  <th>MSSV</th>
                  <th>Họ và Tên</th>
                  <th>Nhóm</th>
                  <th>Thời Điểm Đăng Ký</th>
                  <th>Thao Tác</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      </div>
    `;
    modal.style.display = 'flex';
  }

  /** Tải lại danh sách đăng ký từ Cloud rồi đồng bộ vào công sự kiện. */
  async function refreshEventRegistrations(options) {
    const quiet = Boolean(options && options.quiet === true);
    const csm = window.CloudSyncManager;
    if (!csm || typeof csm.pullRequests !== 'function') {
      if (!quiet) showToast('Chưa nạp được module Đồng bộ Cloud.', 'error');
      return { success: false };
    }
    const res = await csm.pullRequests();
    if (!res || !res.success) {
      if (!quiet) showToast(`Không tải được danh sách đăng ký: ${(res && res.error) || ''}`, 'error');
      return { success: false };
    }
    csm.applyRequestsPayload(res.data || {});
    const snapshot = getEventRegsSnapshot();
    const sync = EventManager.syncRegistrants(snapshot.regs);
    state.events = EventManager.getEvents();
    if (typeof window.renderEventsTable === 'function') window.renderEventsTable();
    return { success: true, changed: sync.changed, total: sync.total };
  }

  window.adminOpenEventRegistrants = (eventId) => renderEventRegistrantsModal(eventId);
  window.adminCloseEventRegistrants = () => closeEventRegistrantsModal();

  window.adminRefreshEventRegistrants = async function(eventId) {
    const res = await refreshEventRegistrations();
    if (!res.success) return;
    showToast(`Đã tải danh sách đăng ký (${res.total} lượt).`, 'success');
    renderEventRegistrantsModal(eventId);
  };

  window.adminRemoveEventRegistrant = async function(eventId, mssv, seat) {
    const csm = window.CloudSyncManager;
    if (!csm || typeof csm.staffRemoveEventReg !== 'function') {
      showToast('Chưa nạp được module Đồng bộ Cloud.', 'error');
      return;
    }
    const res = await csm.staffRemoveEventReg(eventId, mssv, seat);
    if (!res || !res.success) {
      showToast(`Không gỡ được: ${(res && res.error) || ''}`, 'error');
      return;
    }
    showToast(`Đã gỡ ${mssv} khỏi danh sách đăng ký. Chỗ này đã trống lại.`, 'success');
    await refreshEventRegistrations({ quiet: true });
    renderEventRegistrantsModal(eventId);
  };

  window.adminAddEventRegistrant = async function(eventId) {
    const select = document.getElementById('ev-registrants-add-select');
    const mssv = select ? String(select.value || '').trim() : '';
    if (!mssv) {
      showToast('Hãy chọn một cộng tác viên để thêm.', 'error');
      return;
    }
    const csm = window.CloudSyncManager;
    const board = window.EventBoard;
    const ev = EventManager.getEvents().find(e => e.id === eventId);
    if (!csm || !board || !ev) {
      showToast('Chưa nạp được module cần thiết.', 'error');
      return;
    }

    let students = state.students || [];
    if (!students || students.length === 0) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
        if (raw) students = JSON.parse(raw) || [];
      } catch (e) { students = []; }
    }
    const student = (students || []).find(st => st && String(st.studentId) === mssv) || null;
    const group = EventManager.seatGroupOfStudent(ev, student);
    const snapshot = getEventRegsSnapshot();
    const seatMap = snapshot.seats[eventId] || {};
    const free = board.freeSeats(EventManager.seatPlanOf(ev), seatMap, group);
    if (free.length === 0) {
      showToast('Không còn chỗ phù hợp. Hãy tăng sức chứa hoặc gỡ người khác trước.', 'error');
      return;
    }

    const res = await csm.staffAddEventReg(eventId, mssv, free[0],
      (student && student.fullName) || '');
    if (!res || !res.success) {
      showToast(`Không thêm được: ${(res && res.error) || ''}`, 'error');
      return;
    }
    showToast(`Đã thêm ${(student && student.fullName) || mssv} vào danh sách đăng ký.`, 'success');
    await refreshEventRegistrations({ quiet: true });
    renderEventRegistrantsModal(eventId);
  };

  window.adminExportEventRegistrants = function(eventId) {
    const ev = EventManager.getEvents().find(e => e.id === eventId);
    if (!ev) {
      showToast('Không tìm thấy sự kiện!', 'error');
      return;
    }
    const rows = getEventRegistrantRows(eventId);
    const lines = [
      `"DANH SÁCH ĐĂNG KÝ - ${String(ev.title || '').replace(/"/g, '""')}"`,
      `"Ngày diễn ra: ${String(ev.date || '')}"`,
      '',
      '"STT","MSSV","Họ và Tên","Nhóm","Thời Điểm Đăng Ký"'
    ];
    rows.forEach((row, idx) => {
      lines.push([
        escapeCsvCell(idx + 1),
        escapeCsvCell(row.mssv),
        escapeCsvCell(row.fullName || ''),
        escapeCsvCell(row.role === 'old' ? 'Cũ' : (row.role === 'new' ? 'Mới' : '')),
        escapeCsvCell(row.at > 0 ? new Date(row.at).toLocaleString('vi-VN') : '')
      ].join(','));
    });

    const csv = '\uFEFF' + lines.join('\r\n');
    try {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `dang-ky-su-kien-${String(ev.date || '')}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
      showToast(`Đã xuất ${rows.length} dòng đăng ký.`, 'success');
    } catch (e) {
      showToast('Không xuất được tệp CSV trên trình duyệt này.', 'error');
    }
  };

  window.adminRefreshEventRegistrations = (options) => refreshEventRegistrations(options);

  /** Chống tải lại lồng nhau khi bảng công tự dựng lại sau đồng bộ. */
  let payrollRegsRefreshing = false;

  window.adminEditEvent = function(id) {
    const ev = EventManager.getEvents().find(e => e.id === id);
    if (!ev) {
      showToast('Không tìm thấy sự kiện cần sửa!', 'error');
      return;
    }
    handleOpenAddEventModal(ev);
  };

  // Quản lý Modal Bảng Chấm Công Tháng
  let activePayrollData = {
    list: [],
    monthLabel: '',
    // Số tuần của kỳ đang xem (4 hoặc 5) — chỉ dùng cho NHÃN; con số công đã
    // do PayrollCalculator tính theo đúng mảng tuần nên vốn không phụ thuộc N.
    weekCount: 4,
    currentFilter: 'all',
    currentSearch: ''
  };

  window.adminViewCurrentMonthPayroll = function() {
    window.adminViewMonthPayroll(null);
  };

  window.adminViewMonthPayroll = function(backupId = null) {
    const modal = document.getElementById('modal-month-payroll');
    if (!modal) return;
    if (!backupId) captureMonthSnapshot(state.monthSchedule);

    // Đăng ký sự kiện tự vào công (D3), nên bảng công phải đọc danh sách đăng ký
    // MỚI NHẤT. Đồng bộ ngay từ bản sao đang có (rẻ), rồi nếu lần tải cuối đã
    // quá 10 phút thì tải lại trong im lặng và dựng lại bảng khi có dữ liệu.
    if (!backupId) {
      const snapshot = getEventRegsSnapshot();
      EventManager.syncRegistrants(snapshot.regs);
      const stale = Date.now() - snapshot.fetchedAt > 10 * 60 * 1000;
      if (stale && !payrollRegsRefreshing) {
        payrollRegsRefreshing = true;
        refreshEventRegistrations({ quiet: true })
          .then(res => {
            payrollRegsRefreshing = false;
            if (res && res.success && res.changed > 0) window.adminViewMonthPayroll(null);
          })
          .catch(() => { payrollRegsRefreshing = false; });
      }
    }

    let students = state.students || [];
    let monthSchedule = state.monthSchedule;
    let events = EventManager.getEvents();
    // Nhãn tháng phải theo kỳ đang áp dụng, KHÔNG dùng new Date()
    // (sai khi Ban Điều Hành đang xem kỳ 11/12/2026 trong năm 2027).
    const curM = state.currentMonth || 10;
    const curY = state.currentYear || 2026;
    let monthLabel = `Tháng ${String(curM).padStart(2, '0')}/${curY}`;

    if (backupId) {
      const backups = getWebBackups();
      const target = backups.find(b => b.id === backupId);
      if (target && target.payload) {
        students = target.payload.students || [];
        monthSchedule = target.payload.monthSchedule;
        events = target.payload.events || [];
        monthLabel = target.monthLabel || target.name || 'Kỳ đã lưu';
      }
    } else {
      if (!students || students.length === 0) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
          if (raw) students = JSON.parse(raw) || [];
        } catch (e) {}
      }
      if (!monthSchedule) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.MONTH_SCHEDULE);
          if (raw) monthSchedule = JSON.parse(raw);
        } catch (e) {}
      }
    }

    // Lọc công sự kiện theo kỳ đang xem — không có monthKey thì mọi tháng cộng chung
    const payrollMonthKey = monthSchedule?.monthKey
      || (monthSchedule?.month && monthSchedule?.year
        ? `${monthSchedule.year}-${String(monthSchedule.month).padStart(2, '0')}`
        : `${state.currentYear || 2026}-${String(state.currentMonth || 10).padStart(2, '0')}`);
    if (!backupId && monthSchedule && monthSchedule.monthSnapshot) {
      students = monthSchedule.monthSnapshot.students || students;
      events = monthSchedule.monthSnapshot.events || events;
    }
    const payrollList = PayrollCalculator.calculateMonthlyPayroll(students, monthSchedule, events, payrollMonthKey);

    activePayrollData.list = payrollList;
    activePayrollData.monthLabel = monthLabel;
    activePayrollData.weekCount = (monthSchedule && Array.isArray(monthSchedule.weeks) && monthSchedule.weeks.length > 0)
      ? monthSchedule.weeks.length
      : getCurrentWeekCount();
    activePayrollData.currentFilter = 'all';
    activePayrollData.currentSearch = '';

    // Cập nhật tiêu đề modal
    const titleEl = document.getElementById('month-payroll-title');
    if (titleEl) {
      titleEl.textContent = `📋 BẢNG CHẤM CÔNG CTV - ${monthLabel.toUpperCase()}`;
    }

    // Tính 4 ô chỉ số
    let totalOfficeShifts = 0;
    let totalEventUnits = 0;
    let grandTotalUnits = 0;

    payrollList.forEach(p => {
      totalOfficeShifts += (p.officeShiftsCount || 0);
      totalEventUnits += (p.eventWorkUnits || 0);
      grandTotalUnits += (p.totalWorkUnits || 0);
    });

    const statStudents = document.getElementById('payroll-stat-total-students');
    const statOffice = document.getElementById('payroll-stat-office-shifts');
    const statEvents = document.getElementById('payroll-stat-event-units');
    const statTotal = document.getElementById('payroll-stat-total-units');

    if (statStudents) statStudents.textContent = payrollList.length;
    if (statOffice) statOffice.textContent = totalOfficeShifts;
    if (statEvents) statEvents.textContent = totalEventUnits;
    if (statTotal) statTotal.textContent = grandTotalUnits;

    // Reset bộ lọc & tìm kiếm
    const searchInput = document.getElementById('input-search-payroll');
    if (searchInput) {
      searchInput.value = '';
      searchInput.oninput = function(e) {
        activePayrollData.currentSearch = (e.target.value || '').trim().toLowerCase();
        renderPayrollTableRows();
      };
    }

    document.querySelectorAll('#payroll-role-filters .filter-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-payroll-filter') === 'all');
      btn.onclick = function() {
        document.querySelectorAll('#payroll-role-filters .filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activePayrollData.currentFilter = btn.getAttribute('data-payroll-filter') || 'all';
        renderPayrollTableRows();
      };
    });

    renderPayrollTableRows();

    modal.style.display = 'flex';
    modal.classList.add('active');
  };

  function renderPayrollTableRows() {
    const tbody = document.getElementById('tbody-month-payroll');
    const footerSummary = document.getElementById('payroll-footer-summary-text');
    if (!tbody) return;

    let filtered = activePayrollData.list;

    // Lọc theo vai trò
    if (activePayrollData.currentFilter === 'old') {
      filtered = filtered.filter(p => p.role === 'old');
    } else if (activePayrollData.currentFilter === 'new') {
      filtered = filtered.filter(p => p.role === 'new');
    }

    // Lọc theo từ khóa tìm kiếm
    if (activePayrollData.currentSearch) {
      const q = activePayrollData.currentSearch;
      filtered = filtered.filter(p => 
        (p.fullName || '').toLowerCase().includes(q) || 
        (p.studentMssv || '').toLowerCase().includes(q)
      );
    }

    if (footerSummary) {
      footerSummary.textContent = `Hiển thị ${filtered.length} / ${activePayrollData.list.length} CTV trong danh sách`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="table-empty-cell">
            <div class="payroll-empty-icon">🔍</div>
            <div>Không tìm thấy CTV nào khớp với điều kiện lọc</div>
          </td>
        </tr>
      `;
      return;
    }

    // `data-label`: bảng chấm công thành thẻ ở ≤767,98px (`.table-as-cards`).
    // Ô "Đi Sự Kiện" giữ `style="display: none"` của bản cũ — JS bật nó cùng
    // lúc với cột <th id="th-payroll-events">, đây là nhóm A của §3.8.
    tbody.innerHTML = filtered.map((item, idx) => {
      return `
        <tr>
          <td class="payroll-cell-num" data-label="STT">${idx + 1}</td>
          <td data-label="Họ và tên">
            <div class="payroll-cell-name">${escapeHtml(item.fullName)}</div>
          </td>
          <td data-label="MSSV">
            <code class="payroll-cell-mssv">${escapeHtml(item.studentMssv || '-')}</code>
          </td>
          <td class="payroll-cell-center" data-label="Số ca trực">
            <span class="badge-office-shifts">
              🏢 ${item.officeShiftsCount || 0} ca
            </span>
          </td>
          <td class="payroll-cell-center" data-label="Đi sự kiện" style="display: none;">
            <span class="badge-event-shifts">
              🎟️ ${item.eventCount || 0} buổi (${item.eventWorkUnits || 0} công)
            </span>
          </td>
          <td class="payroll-cell-center" data-label="Tổng công">
            <span class="badge-total-work">
              ${item.totalWorkUnits || 0}
            </span>
          </td>
          <td class="payroll-cell-center" data-label="">
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.adminOpenPayrollStudentDetail('${escapeHtml(item.studentId)}')" title="Xem chi tiết các ca trực của bạn này">
              👁️ Chi tiết
            </button>
          </td>
        </tr>
      `;
    }).join('');
  }

  window.adminCloseMonthPayroll = function() {
    const modal = document.getElementById('modal-month-payroll');
    if (modal) {
      modal.style.display = 'none';
      modal.classList.remove('active');
    }
  };

  window.adminPrintMonthPayroll = function() {
    document.body.classList.add('printing-payroll');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-payroll');
    }, 1000);
  };

  window.adminExportMonthPayrollExcel = function() {
    const list = activePayrollData.list || [];
    const monthLabel = activePayrollData.monthLabel || 'Thang';
    const payrollWeeks = Math.max(1, parseInt(activePayrollData.weekCount, 10) || getCurrentWeekCount());

    let rowsHtml = list.map((item, idx) => `
      <tr>
        <td style="text-align: center; border: 1px solid #000; padding: 5px;">${idx + 1}</td>
        <td style="border: 1px solid #000; padding: 5px;">${escapeHtml(item.fullName)}</td>
        <td style="text-align: center; border: 1px solid #000; padding: 5px; mso-number-format: '\\@';">${escapeHtml(item.studentMssv)}</td>
        <td style="text-align: center; border: 1px solid #000; padding: 5px;">${item.officeShiftsCount || 0}</td>
        <td style="text-align: center; border: 1px solid #000; padding: 5px;">${item.eventCount || 0}</td>
        <td style="text-align: center; border: 1px solid #000; padding: 5px;">${item.eventWorkUnits || 0}</td>
        <td style="text-align: center; font-weight: bold; border: 1px solid #000; padding: 5px; background-color: #d1fae5;">${item.totalWorkUnits || 0}</td>
      </tr>
    `).join('');

    const excelDoc = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" 
            xmlns:x="urn:schemas-microsoft-com:office:excel" 
            xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
        <style>
          table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11pt; }
          th { background-color: #c2dfd3; font-weight: bold; border: 1px solid #000; padding: 6px; }
          td { border: 1px solid #000; padding: 5px; }
        </style>
      </head>
      <body>
        <table style="width: 100%;">
          <thead>
            <tr>
              <th colspan="7" style="font-size: 14pt; height: 35px; background: #ffffff; text-align: center; border: none; font-weight: bold;">
                BẢNG CHẤM CÔNG CỘNG TÁC VIÊN TUYỂN SINH - ${escapeHtml(monthLabel.toUpperCase())}
              </th>
            </tr>
            <tr>
              <th>STT</th>
              <th>Họ và Tên</th>
              <th>MSSV</th>
              <th>Ca Trực VP (${payrollWeeks} Tuần)</th>
              <th>Số Buổi Sự Kiện</th>
              <th>Công Sự Kiện</th>
              <th>TỔNG CÔNG</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </body>
      </html>
    `;

    const blob = new Blob(['\uFEFF' + excelDoc], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Bang_Cham_Cong_CTV_${monthLabel.replace(/[^a-zA-Z0-9]/g, '_')}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast('Đã xuất file Excel Bảng Chấm Công (.xls) thành công!', 'success');
  };

  window.adminOpenPayrollStudentDetail = function(studentId) {
    const modal = document.getElementById('modal-payroll-student-detail');
    if (!modal) return;

    const item = (activePayrollData.list || []).find(p => p.studentId === studentId || p.studentMssv === studentId);
    if (!item) return;

    const nameEl = document.getElementById('payroll-detail-student-name');
    const metaEl = document.getElementById('payroll-detail-student-meta');
    const officeCountEl = document.getElementById('payroll-detail-office-count');
    const officeListEl = document.getElementById('payroll-detail-office-list');
    const eventCountEl = document.getElementById('payroll-detail-event-count');
    const eventListEl = document.getElementById('payroll-detail-event-list');

    if (nameEl) nameEl.textContent = `👤 Chi Tiết Công Trực: ${item.fullName}`;
    if (metaEl) metaEl.textContent = `MSSV: ${item.studentMssv || '-'} • Cộng tác viên`;
    if (officeCountEl) officeCountEl.textContent = `${item.officeShiftsCount || 0} ca`;
    if (eventCountEl) eventCountEl.textContent = `${item.eventCount || 0} sự kiện (${item.eventWorkUnits || 0} công)`;

    if (officeListEl) {
      if (item.officeShiftDetails && item.officeShiftDetails.length > 0) {
        officeListEl.innerHTML = item.officeShiftDetails.map(d => `<li>${escapeHtml(d)}</li>`).join('');
      } else {
        officeListEl.innerHTML = '<li style="color: var(--text-muted);">Không có ca trực văn phòng nào trong tháng.</li>';
      }
    }

    if (eventListEl) {
      if (item.eventDetails && item.eventDetails.length > 0) {
        eventListEl.innerHTML = item.eventDetails.map(ev => `
          <li>
            <strong>${escapeHtml(ev.title)}</strong> &bull; Ngày: ${escapeHtml(ev.date || '-')} &bull; <span style="color: #db2777; font-weight: 700;">+${ev.workUnits} công</span>
          </li>
        `).join('');
      } else {
        eventListEl.innerHTML = '<li style="color: var(--text-muted);">Chưa tham gia sự kiện ngoại kiểm nào.</li>';
      }
    }

    modal.style.display = 'flex';
    modal.classList.add('active');
  };

  window.adminClosePayrollStudentDetail = function() {
    const modal = document.getElementById('modal-payroll-student-detail');
    if (modal) {
      modal.style.display = 'none';
      modal.classList.remove('active');
    }
  };

  /**
   * ==========================================================================
   * QUẢN LÝ CẤU HÌNH THỜI GIAN MỞ CỔNG ĐĂNG KÝ (ADMIN)
   * ==========================================================================
   */
  function toDateTimeLocalString(date) {
    if (!date) return '';
    const d = new Date(date);
    if (isNaN(d.getTime())) return '';
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  }

  // Định nghĩa DUY NHẤT nằm ở js/common.js (nạp trước file này) — trước đây
  // hai cổng chép nguyên xi nhau nên sửa lỗi ở một nơi là nơi kia vẫn sai.
  function formatVNDateTime(isoStr) {
    return window.CommonUtils.formatVNDateTime(isoStr);
  }

  function getRemainingText(targetIso) {
    return window.CommonUtils.getRemainingText(targetIso);
  }

  function loadRegConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.REG_CONFIG);
      if (raw) {
        state.regConfig = JSON.parse(raw);
        state.regConfig.publishSchedule = state.regConfig.publishSchedule === true;
      } else {
        const now = new Date();
        const end = new Date(Date.now() + 7 * 24 * 3600 * 1000);
        state.regConfig = {
          mode: 'always_open',
          startTime: toDateTimeLocalString(now),
          endTime: toDateTimeLocalString(end),
          closedNotice: 'Cổng đăng ký ca trực tạm khóa để ban điều hành chốt danh sách xếp lịch.',
          publishSchedule: false
        };
        saveRegConfig(false);
      }
    } catch (err) {
      console.error(err);
    }
  }

  function saveRegConfig(notify = true) {
    localStorage.setItem(STORAGE_KEYS.REG_CONFIG, JSON.stringify(state.regConfig));
    if (notify) {
      showToast('Đã lưu cấu hình thời gian mở cổng đăng ký!', 'success');
      auditLog('SETTINGS_UPDATE',
        `Cập nhật cấu hình cổng đăng ký: ${state.regConfig.mode}`
        + `, công bố lịch: ${state.regConfig.publishSchedule ? 'BẬT' : 'TẮT'}`);
      if (elements.configSaveHint) {
        elements.configSaveHint.textContent = `✓ Đã lưu lúc ${new Date().toLocaleTimeString('vi-VN')}`;
        setTimeout(() => {
          if (elements.configSaveHint) elements.configSaveHint.textContent = '';
        }, 4000);
      }
    }
    updateRegLiveStatus();
    // Cờ công bố đổi hẳn câu trả lời của khối "Cần xử lý" (đang khoá đăng ký hay
    // không), nên vẽ lại ngay thay vì đợi renderAll() lần sau.
    if (Array.isArray(state.students)) renderNeedsAction();
  }

  /**
   * Trạng thái công bố ĐÃ LƯU (không phải trạng thái ô chọn đang gõ dở).
   *
   * Ô chọn "Công bố lịch" đổi `state.regConfig.publishSchedule` ngay khi tick để
   * nhãn/thẻ trạng thái cập nhật tức thì, nên không thể dùng state để biết
   * "trước đó đã công bố chưa". Đọc lại bản đã lưu mới cho câu trả lời đúng.
   */
  function readSavedPublishSchedule() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.REG_CONFIG);
      if (raw) return JSON.parse(raw).publishSchedule === true;
    } catch (err) {
      console.warn('[RegConfig] Không đọc được cấu hình đã lưu:', err && err.message);
    }
    return false;
  }

  /**
   * Xin xác nhận trước khi đổi cờ công bố lịch.
   *
   * CÔNG BỐ LỊCH và ĐĂNG KÝ CA RẢNH loại trừ nhau trên Cổng Sinh Viên: công bố
   * là KHOÁ phần chọn ca, bỏ công bố là MỞ LẠI. Bấm nhầm nút này làm cả 58 CTV
   * mất quyền sửa ca rảnh (hoặc ngược lại, sửa được ca đã xếp), nên phải xác
   * nhận chứ không đổi âm thầm.
   */
  function confirmPublishScheduleChange(nextPublished) {
    if (nextPublished) {
      return confirmDangerAction({
        title: '📢 Công bố lịch trực cho sinh viên?',
        message: 'Công bố lịch sẽ KHOÁ phần chọn ca rảnh trên Cổng Sinh Viên.\n'
          + 'Bỏ công bố sau này sẽ MỞ LẠI đăng ký ca rảnh.',
        losses: [
          'Sinh viên KHÔNG gửi / sửa được ca rảnh nữa',
          'Cổng Sinh Viên chuyển sang xem Lịch trực + Tra cứu MSSV',
          'Muốn đổi ca, sinh viên phải dùng mục Đổi Ca'
        ],
        keyword: 'CONGBO',
        confirmLabel: 'Công bố & khoá đăng ký'
      });
    }
    return confirmDangerAction({
      title: '🔓 Bỏ công bố lịch trực?',
      message: 'Bỏ công bố sẽ ẩn lịch trực khỏi Cổng Sinh Viên và MỞ LẠI phần chọn ca rảnh.',
      losses: [
        'Sinh viên sửa được ca rảnh, kể cả ca đã xếp vào lịch',
        'Lịch trực tuần + Tra cứu MSSV bị ẩn khỏi Cổng Sinh Viên'
      ],
      keyword: 'MOLAI',
      confirmLabel: 'Bỏ công bố & mở lại đăng ký'
    });
  }

  function renderRegConfigUI() {
    if (!elements.adminRegModeRadios) return;

    elements.adminRegModeRadios.forEach(radio => {
      radio.checked = radio.value === state.regConfig.mode;
    });

    updateModeCardStyles(state.regConfig.mode);

    if (elements.adminRegStart) {
      elements.adminRegStart.value = state.regConfig.startTime || '';
    }
    if (elements.adminRegEnd) {
      elements.adminRegEnd.value = state.regConfig.endTime || '';
    }
    if (elements.adminRegClosedMsg) {
      elements.adminRegClosedMsg.value = state.regConfig.closedNotice || '';
    }

    // Cập nhật trạng thái hiển thị lịch trực trên Cổng Sinh Viên
    const isPublished = state.regConfig.publishSchedule === true;
    if (elements.inputPublishSchedule) {
      elements.inputPublishSchedule.checked = isPublished;
    }
    if (elements.publishLabel) {
      elements.publishLabel.textContent = isPublished
        ? 'Đang công bố lịch (đăng ký ca rảnh đã khoá)'
        : 'Tạm ẩn lịch trực (sinh viên đang đăng ký được)';
    }
    if (elements.publishStatusTag) {
      elements.publishStatusTag.textContent = isPublished ? 'Đang Công Bố · Khoá Đăng Ký' : 'Đang Tạm Ẩn · Mở Đăng Ký';
      elements.publishStatusTag.style.background = isPublished ? '#ecfdf5' : '#fef2f2';
      elements.publishStatusTag.style.color = isPublished ? '#047857' : '#dc2626';
      elements.publishStatusTag.style.borderColor = isPublished ? '#a7f3d0' : '#fecaca';
    }
    if (elements.btnTogglePublishSchedule) {
      elements.btnTogglePublishSchedule.style.background = isPublished ? '#ecfdf5' : '#eef2ff';
      elements.btnTogglePublishSchedule.style.color = isPublished ? '#047857' : '#4338ca';
      elements.btnTogglePublishSchedule.style.borderColor = isPublished ? '#10b981' : '#a5b4fc';
    }
    if (elements.btnPublishScheduleIcon) {
      elements.btnPublishScheduleIcon.textContent = isPublished ? '👁️' : '📢';
    }
    if (elements.btnPublishScheduleText) {
      elements.btnPublishScheduleText.textContent = isPublished
        ? 'Đang Công Bố (Bấm Để Mở Lại Đăng Ký)'
        : 'Công Bố Lịch Cho SV (Khoá Đăng Ký)';
    }

    updateRegLiveStatus();
  }

  function updateModeCardStyles(selectedMode) {
    elements.cardModeOpen?.classList.toggle('active', selectedMode === 'always_open');
    elements.cardModeTime?.classList.toggle('active', selectedMode === 'time_window');
    elements.cardModeClosed?.classList.toggle('active', selectedMode === 'closed');
  }

  /**
   * Mô tả trạng thái KẾT HỢP mà sinh viên đang thấy.
   *
   * Công bố lịch và đăng ký ca rảnh loại trừ nhau, nên chỉ nói "cổng đang mở" là
   * nói thiếu: cổng mở mà lịch đã công bố thì sinh viên vẫn KHÔNG đăng ký được.
   *
   * @param {boolean} portalOpen Cổng đăng ký có đang trong thời gian mở.
   * @returns {string} Câu mô tả cho badge / khối "Cần xử lý".
   */
  function describeStudentPortalState(portalOpen) {
    const published = state.regConfig.publishSchedule === true;
    if (published) {
      return 'Lịch ĐÃ CÔNG BỐ → sinh viên chỉ xem lịch, đăng ký ca rảnh ĐANG KHOÁ';
    }
    return portalOpen
      ? 'Lịch đang TẠM ẨN → sinh viên ĐANG ĐĂNG KÝ được ca rảnh'
      : 'Lịch đang TẠM ẨN nhưng cổng đóng → sinh viên không đăng ký được';
  }

  function updateRegLiveStatus() {
    if (!elements.adminRegLiveStatus) return;

    const mode = state.regConfig.mode;
    const now = Date.now();
    const start = state.regConfig.startTime ? new Date(state.regConfig.startTime).getTime() : 0;
    const end = state.regConfig.endTime ? new Date(state.regConfig.endTime).getTime() : 0;

    elements.adminRegLiveStatus.className = 'admin-config-status-badge';

    let portalOpen = true;
    let main = '';

    if (mode === 'always_open') {
      portalOpen = true;
      main = '🟢 Cổng Đang Mở Tự Do (Luôn mở)';
    } else if (mode === 'closed') {
      portalOpen = false;
      main = '🔴 Cổng Đang Đóng (Khóa bởi Admin)';
    } else if (mode === 'time_window') {
      if (start && now < start) {
        portalOpen = false;
        main = `⏳ Chưa Mở (Bắt đầu: ${formatVNDateTime(state.regConfig.startTime)})`;
      } else if (end && now > end) {
        portalOpen = false;
        main = `🔴 Đã Hết Hạn Đăng Ký (${formatVNDateTime(state.regConfig.endTime)})`;
      } else {
        portalOpen = true;
        const remaining = end ? getRemainingText(state.regConfig.endTime) : '';
        main = `🟢 Đang Mở Cho Sinh Viên (${remaining})`;
      }
    } else {
      return;
    }

    // Lịch đã công bố thì phần đăng ký bị khoá -> badge phải báo "closed" dù
    // chế độ cổng vẫn là mở, nếu không admin tưởng sinh viên đang đăng ký được.
    const published = state.regConfig.publishSchedule === true;
    if (published) {
      elements.adminRegLiveStatus.classList.add('closed');
    } else if (portalOpen) {
      elements.adminRegLiveStatus.classList.add('open');
    } else if (mode === 'time_window' && start && now < start) {
      elements.adminRegLiveStatus.classList.add('scheduled');
    } else {
      elements.adminRegLiveStatus.classList.add('closed');
    }

    elements.adminRegLiveStatus.innerHTML =
      `<span>${main}</span><span class="admin-config-status-sub">${describeStudentPortalState(portalOpen)}</span>`;
  }

  function bindRegConfigEvents() {
    elements.adminRegModeRadios.forEach(radio => {
      radio.addEventListener('change', () => {
        state.regConfig.mode = radio.value;
        updateModeCardStyles(radio.value);
        updateRegLiveStatus();
      });
    });

    // Nút toggle công bố lịch trên thanh Header/Hero
    elements.btnTogglePublishSchedule?.addEventListener('click', async () => {
      const nextPublished = !state.regConfig.publishSchedule;
      const accepted = await confirmPublishScheduleChange(nextPublished);
      if (!accepted) {
        showToast('Đã huỷ — giữ nguyên trạng thái công bố lịch.', 'info');
        return;
      }
      state.regConfig.publishSchedule = nextPublished;
      saveRegConfig(true);
      renderRegConfigUI();
window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: [STORAGE_KEYS.REG_CONFIG] } }));
      const msg = nextPublished
        ? '📢 Đã CÔNG BỐ lịch trực — phần đăng ký ca rảnh của sinh viên đã KHOÁ.'
        : '🔓 Đã BỎ CÔNG BỐ lịch trực — phần đăng ký ca rảnh đã MỞ LẠI cho sinh viên.';
      showToast(msg, nextPublished ? 'success' : 'info');
    });

    // Checkbox toggle trong form cấu hình
    elements.inputPublishSchedule?.addEventListener('change', (e) => {
      state.regConfig.publishSchedule = e.target.checked;
      renderRegConfigUI();
    });

    elements.btnPresetNow?.addEventListener('click', () => {
      const nowStr = toDateTimeLocalString(new Date());
      if (elements.adminRegStart) elements.adminRegStart.value = nowStr;
      state.regConfig.startTime = nowStr;
      showToast('Đã đặt thời gian bắt đầu là bây giờ', 'info');
      updateRegLiveStatus();
    });

    elements.btnPreset3days?.addEventListener('click', () => {
      const end = new Date(Date.now() + 3 * 24 * 3600 * 1000);
      const endStr = toDateTimeLocalString(end);
      if (elements.adminRegEnd) elements.adminRegEnd.value = endStr;
      state.regConfig.endTime = endStr;
      showToast('Đã gia hạn đóng cổng: +3 ngày', 'info');
      updateRegLiveStatus();
    });

    elements.btnPreset5days?.addEventListener('click', () => {
      const end = new Date(Date.now() + 5 * 24 * 3600 * 1000);
      const endStr = toDateTimeLocalString(end);
      if (elements.adminRegEnd) elements.adminRegEnd.value = endStr;
      state.regConfig.endTime = endStr;
      showToast('Đã gia hạn đóng cổng: +5 ngày', 'info');
      updateRegLiveStatus();
    });

    elements.btnPreset7days?.addEventListener('click', () => {
      const end = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      const endStr = toDateTimeLocalString(end);
      if (elements.adminRegEnd) elements.adminRegEnd.value = endStr;
      state.regConfig.endTime = endStr;
      showToast('Đã gia hạn đóng cổng: +7 ngày (1 tuần)', 'info');
      updateRegLiveStatus();
    });

    elements.regConfigForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const selectedMode = document.querySelector('input[name="adminRegMode"]:checked')?.value || 'always_open';
      const startTime = elements.adminRegStart ? elements.adminRegStart.value : '';
      const endTime = elements.adminRegEnd ? elements.adminRegEnd.value : '';
      const closedNotice = elements.adminRegClosedMsg ? elements.adminRegClosedMsg.value.trim() : '';
      const publishSchedule = elements.inputPublishSchedule ? elements.inputPublishSchedule.checked : (state.regConfig.publishSchedule === true);

      if (selectedMode === 'time_window' && startTime && endTime) {
        if (new Date(startTime).getTime() >= new Date(endTime).getTime()) {
          showToast('Thời gian kết thúc phải diễn ra sau thời gian bắt đầu!', 'error');
          return;
        }
      }

      // Đổi cờ công bố từ form cũng phải xác nhận như nút toggle: cùng một hệ
      // quả (khoá / mở lại đăng ký ca rảnh của sinh viên).
      const wasPublished = readSavedPublishSchedule();
      if (publishSchedule !== wasPublished) {
        const accepted = await confirmPublishScheduleChange(publishSchedule);
        if (!accepted) {
          state.regConfig.publishSchedule = wasPublished;
          renderRegConfigUI();
          showToast('Đã huỷ — giữ nguyên trạng thái công bố lịch. Cấu hình chưa được lưu.', 'info');
          return;
        }
      }

      state.regConfig = {
        mode: selectedMode,
        startTime,
        endTime,
        closedNotice: closedNotice || 'Cổng đăng ký ca trực tạm khóa để ban điều hành chốt danh sách xếp lịch.',
        publishSchedule
      };

      saveRegConfig(true);
      renderRegConfigUI();
window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: [STORAGE_KEYS.REG_CONFIG] } }));
    });
  }

  function exportScheduleToCsv() {
    if (!state.currentSchedule) {
      showToast('Chưa có lịch trực nào để xuất!', 'warning');
      return;
    }

    const schedule = state.currentSchedule.scheduleTable;
    let csvContent = '\uFEFF';
    csvContent += 'STT,Thứ,Buổi,Khung Giờ,Người Trực 1,MSSV Người Trực 1,Người Trực 2 / Người Thêm,MSSV Người Trực 2 / Người Thêm,Người Thứ 3 (Gán Tay),MSSV Người Thứ 3,Mức Nền (Người/Ca),Trạng Thái Ca\r\n';

    // Ca của ngày NGHỈ LỄ (01/01) đóng hẳn: in "Nghỉ lễ" như lưới và bảng
    // HCM-UTE. Bản cũ in hai ca thứ 6 của tuần 5 kỳ 12/2026 thành "Chưa có",
    // mức nền 2, "Trống ca" — như thể còn thiếu 4 người trực ngày lễ.
    const csvClosedIds = getClosedShiftIdsForWeekData(state.currentSchedule, state.monthSchedule);
    const csvHolidayLabel = getHolidayLabel();

    SHIFTS.forEach((shift, index) => {
      const slot = schedule[shift.id];
      if (csvClosedIds.indexOf(shift.id) !== -1 || slot?.status === 'closed') {
        csvContent += [
          escapeCsvCell(index + 1),
          escapeCsvCell(shift.dayName),
          escapeCsvCell(shift.period),
          escapeCsvCell(shift.time),
          escapeCsvCell(csvHolidayLabel), escapeCsvCell('-'),
          escapeCsvCell(csvHolidayLabel), escapeCsvCell('-'),
          escapeCsvCell('-'), escapeCsvCell('-'),
          escapeCsvCell(0),
          escapeCsvCell(csvHolidayLabel)
        ].join(',') + '\r\n';
        return;
      }
      // capacity 3 là dữ liệu kiểu cũ: 2 người nền + 1 người thêm.
      const capacity = slot?.capacity === 1 ? 1 : 2;
      const oldName = slot?.oldMember?.fullName || 'Chưa có';
      const oldMssv = slot?.oldMember?.studentId || '-';
      const newName = slot?.newMember?.fullName || (capacity === 2 ? 'Chưa có' : '-');
      const newMssv = slot?.newMember?.studentId || '-';
      const thirdName = slot?.thirdMember?.fullName || '-';
      const thirdMssv = slot?.thirdMember?.studentId || '-';
      const memberCount = [slot?.oldMember, slot?.newMember, slot?.thirdMember].filter(Boolean).length;
      const extrasCount = capacity === 1
        ? [slot?.newMember, slot?.thirdMember].filter(Boolean).length
        : (slot?.thirdMember ? 1 : 0);
      const hasBase = capacity === 1
        ? !!slot?.oldMember
        : !!(slot?.oldMember && slot?.newMember);
      let statusText = 'Trống ca';
      if (memberCount > 0) {
        statusText = hasBase
          ? `Đủ ${capacity} bạn${extrasCount > 0 ? ` + ${extrasCount} thêm` : ''}`
          : `Thiếu người nền${extrasCount > 0 ? ` (+${extrasCount} thêm)` : ''}`;
      }

      // escapeCsvCell: chống CSV injection + escape đúng chuẩn RFC 4180.
      // Trước đây dấu " trong tên làm hỏng cột, và tên bắt đầu "=" bị Excel
      // hiểu thành công thức khi mở file.
      csvContent += [
        escapeCsvCell(index + 1),
        escapeCsvCell(shift.dayName),
        escapeCsvCell(shift.period),
        escapeCsvCell(shift.time),
        escapeCsvCell(oldName),
        escapeCsvCell(oldMssv),
        escapeCsvCell(newName),
        escapeCsvCell(newMssv),
        escapeCsvCell(thirdName),
        escapeCsvCell(thirdMssv),
        escapeCsvCell(capacity),
        escapeCsvCell(statusText)
      ].join(',') + '\r\n';
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    // Tên file kèm khoảng ngày: "Tuần 1" của 12/2026 là 30/11-04/12, không
    // đoán được từ số tuần.
    const csvWeekCal = getActiveCalendarWeeks()[(state.viewWeek || 1) - 1];
    const csvRange = csvWeekCal
      ? `_${String(csvWeekCal.startDateStr).replace('/', '-')}_${String(csvWeekCal.endDateStr).replace('/', '-')}`
      : '';
    link.setAttribute('download', `Lich_Truc_Tuyen_Sinh_Tuan_${state.viewWeek}${csvRange}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(`Đã tải file CSV lịch trực Tuần ${state.viewWeek}!`, 'success');
  }

  /**
   * ==========================================================================
   * BẢNG TÍNH XUẤT EXCEL & SAO CHÉP GOOGLE SHEETS CHUẨN HCM-UTE 2026
   * ==========================================================================
   */
  /** 'YYYY-MM-DD' -> Date giờ địa phương (null nếu không đọc được). */
  function parseIsoDateLocal(iso) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(iso || '').trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  /**
   * KHOẢNG NGÀY THẬT của kỳ đang xem: thứ 2 của tuần 1 -> thứ 6 của tuần cuối.
   * Kỳ 12/2026 là 30/11/2026 -> 01/01/2027 (33 ngày liên tục), kỳ 04/2027 bắt
   * đầu 29/03, kỳ 06/2027 bắt đầu 31/05. Mọi phạm vi của bảng xuất HCM-UTE
   * phải neo vào đây, KHÔNG neo vào ngày 1 của tháng dương lịch — ngày 1 có
   * thể nằm giữa tuần 1 và làm mất cả ngày trực đầu kỳ lẫn cuối kỳ.
   * @returns {{weeks: Array, weekCount: number, startIso: string,
   *            endIso: string, dayCount: number}|null}
   */
  function getExportMonthSpan() {
    const weeks = getActiveCalendarWeeks();
    if (!Array.isArray(weeks) || weeks.length === 0) return null;
    const firstWeek = weeks[0];
    const lastWeek = weeks[weeks.length - 1];
    const start = parseIsoDateLocal(firstWeek && firstWeek.startFullDate);
    const end = parseIsoDateLocal(lastWeek && lastWeek.endFullDate);
    if (!start || !end) return null;
    const days = Math.round((end - start) / 86400000) + 1;
    return {
      weeks,
      weekCount: weeks.length,
      startIso: firstWeek.startFullDate,
      endIso: lastWeek.endFullDate,
      dayCount: days > 0 ? days : weeks.length * 7
    };
  }

  /** 'YYYY-MM-DD' -> 'DD/MM' cho nhãn gọn trên ô chọn phạm vi. */
  function isoToDayMonth(iso) {
    const s = String(iso || '');
    return s.length === 10 ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : s;
  }

  /**
   * Ô chọn phạm vi xuất phải nói đúng kỳ ĐANG xem: nhãn ghi khoảng ngày thật,
   * và tuỳ chọn của một tuần không tồn tại bị vô hiệu (tháng 4 tuần không có
   * Tuần 5; tháng 5 tuần thì "4 Tuần Hành Chính" chỉ là lựa chọn cắt bớt có ý
   * thức, không còn là mặc định).
   */
  function syncExcelRangeOptions() {
    const select = elements.exportRangeSelect;
    if (!select || typeof select.querySelectorAll !== 'function') return;
    const opts = Array.from(select.querySelectorAll('option') || []);
    if (opts.length === 0) return;
    const span = getExportMonthSpan();
    const weekCount = span ? span.weekCount : getCurrentWeekCount();
    let selectedGotDisabled = false;
    opts.forEach((opt) => {
      const val = opt.value || '';
      const perWeek = /^5days_w(\d+)$/.exec(val);
      let disabled = false;
      if (perWeek) {
        const n = parseInt(perWeek[1], 10);
        disabled = n > weekCount;
        const cal = span && span.weeks[n - 1];
        opt.textContent = cal
          ? `5 ngày hành chính (Tuần ${n}: ${cal.startDateStr} - ${cal.endDateStr})`
          : `5 ngày hành chính (Tuần ${n}: kỳ này không có)`;
      } else if (val === '30days_month') {
        opt.textContent = span
          ? `🗓️ Trọn Vẹn 1 Kỳ (${span.dayCount} ngày liên tục ${isoToDayMonth(span.startIso)} → ${isoToDayMonth(span.endIso)}, có T7, CN)`
          : '🗓️ Trọn Vẹn 1 Kỳ (toàn bộ ngày liên tục, có T7, CN)';
      } else if (val === '20days_4weeks') {
        disabled = weekCount < 4;
      } else if (val === '25days_5weeks') {
        disabled = weekCount < 5;
      }
      opt.disabled = disabled;
      if (disabled) opt.setAttribute('disabled', '');
      else opt.removeAttribute('disabled');
      if (disabled && select.value === val) selectedGotDisabled = true;
    });
    if (selectedGotDisabled) select.value = '30days_month';
  }

  /**
   * Kéo ô "Ngày Bắt Đầu" về ngày trực đầu kỳ nếu nó nằm ngoài kỳ đang xem, và
   * gỡ phạm vi của tuần mà kỳ này không có. Ngày tự chọn TRONG kỳ được giữ.
   */
  function syncExportControlsToMonth() {
    const span = getExportMonthSpan();
    const input = elements.exportStartDate;
    let snapped = false;
    if (span && input) {
      const v = String(input.value || '');
      if (!v || v < span.startIso || v > span.endIso) {
        snapped = Boolean(v) && v !== span.startIso;
        input.value = span.startIso;
      }
    }
    syncExcelRangeOptions();
    return snapped;
  }

  /**
   * Người dùng gõ ngày bắt đầu: ngày ngoài kỳ đang xem bị generateUteExportData
   * bỏ qua, nên ô nhập phải được kéo về ngày trực đầu kỳ NGAY lúc đó (và báo),
   * để ô nhập và bảng xuất luôn nói cùng một ngày.
   */
  function onExportStartDateChange() {
    if (syncExportControlsToMonth()) {
      const m = state.currentMonth || 10;
      const y = state.currentYear || 2026;
      showToast(
        `Ngày bắt đầu nằm ngoài kỳ ${String(m).padStart(2, '0')}/${y} — đã đưa về ngày trực đầu kỳ`,
        'info'
      );
    }
    renderUteSheetPreview();
  }

  function openExcelModal() {
    if (!elements.excelModal) {
      elements.excelModal = document.getElementById('excel-export-modal');
    }
    if (!elements.excelModal) return;
    if (elements.exportStartDate) {
      // Ô nhập ngày phải mặc định theo NGÀY TRỰC ĐẦU KỲ, không phải ngày 1 của
      // tháng dương lịch: tuần 1 của 12/2026 bắt đầu 30/11 nên mặc định cũ
      // ("YYYY-MM-01") cắt mất 30/11 ở đầu và 31/12 + 01/01 ở cuối khỏi bảng
      // đăng ký chính thức HCM-UTE. Kỳ 04/2027 mất luôn 29/03, 30/03, 31/03.
      const curM = state.currentMonth || 10;
      const curY = state.currentYear || 2026;
      const pad2 = (n) => String(n).padStart(2, '0');
      const span = getExportMonthSpan();
      elements.exportStartDate.value = (span && span.startIso)
        || `${curY}-${pad2(curM)}-01`;
    }
    syncExcelRangeOptions();
    renderUteSheetPreview();
    elements.excelModal.classList.add('active');
  }

  function closeExcelModal() {
    if (!elements.excelModal) {
      elements.excelModal = document.getElementById('excel-export-modal');
    }
    elements.excelModal?.classList.remove('active');
  }

  window.openExcelModal = openExcelModal;
  window.closeExcelModal = closeExcelModal;
  window.loadUtePresetStudents = loadUtePresetStudents;

  function loadUtePresetStudents() {
    const uteList = window.SAMPLE_HCM_UTE_STUDENTS || [];
    if (uteList.length === 0) {
      // Danh sách mẫu đã được gỡ (js/roster.js). Nạp danh sách 30 người cũ ở
      // đây sẽ XOÁ danh sách thật đã nạp từ CSV.
      showToast('Đã gỡ danh sách mẫu. Hãy dùng nút "Nhập CSV" để nạp danh sách CTV thật.', 'warning');
      return;
    }

    state.students = JSON.parse(JSON.stringify(uteList));
    saveStudents();
    runFullSchedule();
    renderAll();
    openExcelModal();
    showToast('Đã nạp 16 CTV HCM-UTE chuẩn theo ảnh thực tế và mở bảng tính!', 'success');
  }

  function generateUteExportData() {
    // Dự phòng theo NGÀY TRỰC ĐẦU KỲ (openExcelModal đã điền sẵn ô nhập).
    const pad2d = (n) => String(n).padStart(2, '0');
    const exportSpan = getExportMonthSpan();
    const fallbackStart = (exportSpan && exportSpan.startIso)
      || `${state.currentYear || 2026}-${pad2d(state.currentMonth || 10)}-01`;
    let rangeMode = elements.exportRangeSelect?.value || '30days_month';
    // Phạm vi của một tuần mà kỳ này không có (Tuần 5 / "5 tuần" ở kỳ 4 tuần)
    // -> trọn kỳ, đúng như syncExcelRangeOptions làm khi mở hộp thoại. Nút sao
    // chép nhanh không mở hộp thoại nên có thể còn giữ lựa chọn của kỳ trước.
    const wantedWeekMatch = /^5days_w(\d+)$/.exec(rangeMode);
    if (exportSpan && ((wantedWeekMatch && parseInt(wantedWeekMatch[1], 10) > exportSpan.weekCount)
      || (rangeMode === '25days_5weeks' && exportSpan.weekCount < 5))) {
      rangeMode = '30days_month';
    }

    let daysToGenerate = (exportSpan && exportSpan.dayCount) || 30;
    let onlyWorkdays = false;
    let forceWeek = null;

    if (rangeMode === '30days_month') {
      // "Trọn vẹn 1 kỳ" = đúng số ngày liên tục của kỳ (33 ngày với 12/2026),
      // không phải con số 30 cứng của tháng dương lịch.
      daysToGenerate = (exportSpan && exportSpan.dayCount) || 30;
      onlyWorkdays = false;
    } else if (rangeMode === '20days_4weeks') {
      daysToGenerate = 20;
      onlyWorkdays = true;
    } else if (rangeMode === '25days_5weeks') {
      daysToGenerate = 25;
      onlyWorkdays = true;
    } else if (rangeMode === '14days_full') {
      daysToGenerate = 14;
      onlyWorkdays = false;
    } else if (rangeMode === '10days_2weeks') {
      daysToGenerate = 10;
      onlyWorkdays = true;
    } else if (rangeMode === '5days_w1') {
      daysToGenerate = 5;
      onlyWorkdays = true;
      forceWeek = 1;
    } else if (rangeMode === '5days_w2') {
      daysToGenerate = 5;
      onlyWorkdays = true;
      forceWeek = 2;
    } else if (rangeMode === '5days_w3') {
      daysToGenerate = 5;
      onlyWorkdays = true;
      forceWeek = 3;
    } else if (rangeMode === '5days_w4') {
      daysToGenerate = 5;
      onlyWorkdays = true;
      forceWeek = 4;
    } else if (rangeMode === '5days_w5') {
      daysToGenerate = 5;
      onlyWorkdays = true;
      forceWeek = 5;
    }

    // "Tuần N" phải neo vào thứ 2 của CHÍNH tuần N. Bản cũ lấy ngày trong ô
    // nhập (mặc định là đầu tháng dương lịch) nên in bảng của tuần 5 lên dãy
    // ngày của tuần 1 — người của tuần 5 bị gán sai ngày trên tờ chính thức.
    const forcedWeekCal = (forceWeek && exportSpan) ? exportSpan.weeks[forceWeek - 1] : null;
    // Ô "Ngày Bắt Đầu" chỉ được điền khi mở hộp thoại (openExcelModal); nút
    // sao chép nhanh đọc nó khi nó còn giá trị gốc 2026-07-01 của admin.html
    // hoặc ngày đầu của kỳ đã xem trước đó -> cả tờ HCM-UTE thành "Không thuộc
    // kỳ" mà toast vẫn báo đã sao chép. Ngày nằm NGOÀI kỳ đang xem thì bỏ, neo
    // về ngày trực đầu kỳ. (Chuỗi ISO so sánh được theo thứ tự từ điển.)
    const typedStart = String(elements.exportStartDate?.value || '').trim();
    const typedStartUsable = /^\d{4}-\d{2}-\d{2}$/.test(typedStart)
      && (!exportSpan || (typedStart >= exportSpan.startIso && typedStart <= exportSpan.endIso));
    const startDateVal = (forcedWeekCal && forcedWeekCal.startFullDate)
      || (typedStartUsable ? typedStart : '')
      || fallbackStart;

    // Parse ngày bắt đầu an toàn
    const parts = String(startDateVal).split('-');
    let curDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    if (isNaN(curDate.getTime())) {
      curDate = new Date(2026, 6, 1); // 01/07/2026
    }

    // Bảng ca của TỪNG tuần, đúng N tuần của tháng (4 hoặc 5). Hai mức dự
    // phòng cho dữ liệu 2 tuần kiểu cũ chỉ áp cho tuần 3 và 4 như trước.
    const exportMonthWeeks = state.monthSchedule?.weeks || [];
    const exportWeekCount = Math.max(exportMonthWeeks.length, getCurrentWeekCount());
    const legacyFallback = (idx) => {
      if (idx === 2) return state.monthSchedule?.weeks?.[0]?.scheduleTable;
      if (idx === 3) return state.monthSchedule?.weeks?.[1]?.scheduleTable;
      if (idx === 0) return state.twoWeekSchedule?.week1?.scheduleTable;
      if (idx === 1) return state.twoWeekSchedule?.week2?.scheduleTable;
      return null;
    };
    const weekTables = [];
    for (let i = 0; i < exportWeekCount; i++) {
      weekTables.push(
        exportMonthWeeks[i]?.scheduleTable
        || legacyFallback(i)
        || state.currentSchedule?.scheduleTable
        || {}
      );
    }

    // Tuần của một ngày phải tra theo NGÀY THẬT trong lịch tháng, không suy từ
    // bộ đếm ngày: dưới quy tắc "tuần thuộc tháng chứa ngày thứ năm", tuần 1 của
    // 12/2026 bắt đầu 30/11 nên đếm theo thứ tự ngày là lệch tuần.
    const exportCalendarWeeks = getActiveCalendarWeeks();
    const exportHelper = getCalendarHelper();
    const dateLookupReady = !!(exportHelper && typeof exportHelper.weekForDate === 'function');
    const weekIndexForDate = (dateObj) => {
      if (!dateLookupReady) return -1;
      const iso = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
      try {
        const hit = exportHelper.weekForDate(
          iso,
          state.currentMonth || 10,
          state.currentYear || 2026,
          exportCalendarWeeks.length > 0 ? exportCalendarWeeks : undefined
        );
        if (!hit || !hit.week) return -1;
        return Math.min(hit.week, weekTables.length) - 1;
      } catch (e) {
        return -1;
      }
    };

    const rows = [];
    let addedCount = 0;
    let loopGuard = 0;

    const dayKeyMap = { 1: 'T2', 2: 'T3', 3: 'T4', 4: 'T5', 5: 'T6' };

    // 25 ngày hành chính trải trên 33 ngày lịch, nên mức chặn 70 vòng cũ vừa
    // đủ nhưng không còn dư cho kỳ dài hơn; nới thẳng theo số ngày cần xuất.
    const loopLimit = Math.max(70, daysToGenerate * 2 + 14);

    while (addedCount < daysToGenerate && loopGuard < loopLimit) {
      loopGuard++;
      const dayOfWeek = curDate.getDay(); // 0: CN, 1: T2, ..., 6: T7

      if (onlyWorkdays && (dayOfWeek === 0 || dayOfWeek === 6)) {
        curDate.setDate(curDate.getDate() + 1);
        continue;
      }

      addedCount++;
      const stt = addedCount;
      const dd = String(curDate.getDate()).padStart(2, '0');
      const mm = String(curDate.getMonth() + 1).padStart(2, '0');
      const yyyy = curDate.getFullYear();
      const dateStr = `${dd}/${mm}/${yyyy}`;

      // Ngày KHÔNG thuộc tuần nào của kỳ thì bảng phải ghi rõ là ngoài kỳ.
      // Bản cũ kẹp về tuần CUỐI (`Math.min(lastWeekIdx, …)`) nên 04/01/2027 in
      // nguyên danh sách người của tuần 5 lên tờ đăng ký chính thức HCM-UTE —
      // đúng loại dữ liệu BỊA đã được gỡ khỏi phần cuối tuần bên dưới.
      const lastWeekIdx = Math.max(weekTables.length - 1, 0);
      const byDateWeekIdx = weekIndexForDate(curDate);
      let activeTable = null;
      let outOfRange = false;
      if (forceWeek && forceWeek >= 1 && forceWeek <= weekTables.length) {
        // "Tuần N" chỉ được in người của tuần N lên ĐÚNG ngày của tuần N.
        if (!dateLookupReady || byDateWeekIdx === forceWeek - 1) {
          activeTable = weekTables[forceWeek - 1];
        } else {
          outOfRange = true;
        }
      } else if (byDateWeekIdx >= 0) {
        activeTable = weekTables[byDateWeekIdx];
      } else if (!dateLookupReady) {
        // Không có helper lịch (môi trường rút gọn): giữ cách đếm cũ.
        activeTable = weekTables[
          onlyWorkdays
            ? Math.min(lastWeekIdx, Math.floor((addedCount - 1) / 5))
            : Math.min(lastWeekIdx, Math.floor((addedCount - 1) / 7))
        ] || weekTables[0];
      } else {
        outOfRange = true;
      }
      if (!activeTable) activeTable = {};

      let morningText = '';
      let afternoonText = '';
      let noteText = '';

      const isoForDay = `${yyyy}-${mm}-${dd}`;
      const isHolidayDay = !!(exportHelper && typeof exportHelper.isHoliday === 'function'
        && exportHelper.isHoliday(isoForDay));

      if (outOfRange && dayOfWeek >= 1 && dayOfWeek <= 5) {
        // Để TRỐNG hai ô ca và ghi chú rõ ngoài kỳ: không được mượn bảng của
        // tuần khác để lấp.
        morningText = '';
        afternoonText = '';
        noteText = `Không thuộc kỳ ${pad2d(state.currentMonth || 10)}/${state.currentYear || 2026}`;
      } else if (isHolidayDay && dayOfWeek >= 1 && dayOfWeek <= 5) {
        // Ngày lễ: không ai trực, bảng phải ghi rõ chứ không để trống.
        const holidayName = (exportHelper && typeof exportHelper.getHolidayName === 'function')
          ? exportHelper.getHolidayName(isoForDay) : '';
        const text = holidayName ? `${getHolidayLabel()} - ${holidayName}` : getHolidayLabel();
        morningText = text;
        afternoonText = text;
      } else if (dayOfWeek >= 1 && dayOfWeek <= 5) {
        // Thứ 2 đến Thứ 6
        const dayKey = dayKeyMap[dayOfWeek];
        const morningSlot = activeTable[`${dayKey}_S`];
        const afternoonSlot = activeTable[`${dayKey}_C`];

        const mList = [];
        if (morningSlot?.oldMember) mList.push(`${morningSlot.oldMember.fullName} - ${morningSlot.oldMember.studentId}`);
        if (morningSlot?.newMember) mList.push(`${morningSlot.newMember.fullName} - ${morningSlot.newMember.studentId}`);
        if (morningSlot?.thirdMember) mList.push(`${morningSlot.thirdMember.fullName} - ${morningSlot.thirdMember.studentId} (người thứ 3)`);
        morningText = mList.join('\n');

        const aList = [];
        if (afternoonSlot?.oldMember) aList.push(`${afternoonSlot.oldMember.fullName} - ${afternoonSlot.oldMember.studentId}`);
        if (afternoonSlot?.newMember) aList.push(`${afternoonSlot.newMember.fullName} - ${afternoonSlot.newMember.studentId}`);
        if (afternoonSlot?.thirdMember) aList.push(`${afternoonSlot.thirdMember.fullName} - ${afternoonSlot.thirdMember.studentId} (người thứ 3)`);
        afternoonText = aList.join('\n');
      } else {
        // Thứ 7 / Chủ Nhật: KHÔNG có ca trực trong hệ thống (chỉ T2–T6).
        // Trước đây chọn ngẫu nhiên 2 sinh viên và nhân đôi cho cả sáng lẫn
        // chiều — tạo dữ liệu BỊA trên bảng đăng ký chính thức HCM-UTE.
        // Nay ghi rõ "Không trực" để bảng phản ánh đúng thực tế.
        morningText = 'Không trực cuối tuần';
        afternoonText = 'Không trực cuối tuần';
      }

      rows.push({
        stt,
        dateStr,
        dayOfWeek,
        morningText,
        afternoonText,
        noteText,
        // Cuối tuần vốn không thuộc tuần nào trong lịch ca; nó có dòng riêng
        // ("Không trực cuối tuần") nên không đánh dấu là ngoài kỳ.
        outOfRange: outOfRange && dayOfWeek >= 1 && dayOfWeek <= 5
      });

      curDate.setDate(curDate.getDate() + 1);
    }

    return rows;
  }

  function renderUteSheetPreview() {
    if (!elements.excelPreviewTableContainer) return;

    const rows = generateUteExportData();

    let html = `
      <table class="ute-sheet-table">
        <thead>
          <tr>
            <th colspan="9" class="ute-title-row">
              CỘNG TÁC VIÊN ĐĂNG KÝ TRỰC PHÒNG VÀ THAM GIA HOẠT ĐỘNG TƯ VẤN TUYỂN SINH
            </th>
          </tr>
          <tr>
            <th class="ute-th-green ute-col-stt">STT</th>
            <th class="ute-th-green ute-col-date">NGÀY</th>
            <th class="ute-th-green ute-col-time" style="width: 80px;">THỜI GIAN</th>
            <th class="ute-th-green ute-col-desc" style="width: 90px;">NỘI DUNG</th>
            <th class="ute-th-yellow ute-col-shift" style="width: 220px;">TRỰC VĂN PHÒNG TVTS CA SÁNG<br>(7H30-11H30)</th>
            <th class="ute-th-yellow ute-col-shift" style="width: 220px;">TRỰC VĂN PHÒNG TVTS CA CHIỀU<br>(13H-16H30)</th>
            <th class="ute-th-white" style="width: 120px;">TƯ VẤN SỰ KIỆN</th>
            <th class="ute-th-white" style="width: 100px;">DẪN TOUR</th>
            <th class="ute-th-white" style="width: 100px;">GHI CHÚ</th>
          </tr>
        </thead>
        <tbody>
    `;

    rows.forEach(r => {
      const morningSafe = (r.morningText || '').split('\n').map(l => escapeHtml(l)).join('<br>');
      const afternoonSafe = (r.afternoonText || '').split('\n').map(l => escapeHtml(l)).join('<br>');
      const noteSafe = escapeHtml(r.noteText || '');

      html += `
        <tr>
          <td class="ute-col-stt">${r.stt}</td>
          <td class="ute-col-date">${r.dateStr}</td>
          <td style="text-align: center;"></td>
          <td></td>
          <td class="ute-cell-multiline">${morningSafe}</td>
          <td class="ute-cell-multiline">${afternoonSafe}</td>
          <td></td>
          <td></td>
          <td>${noteSafe}</td>
        </tr>
      `;
    });

    html += `
        </tbody>
      </table>
    `;

    elements.excelPreviewTableContainer.innerHTML = html;
  }

  function buildUteHtmlTable(rows) {
    let html = `
      <table style="border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11pt; border: 1px solid #000000; width: 100%;">
        <thead>
          <tr>
            <th colspan="9" style="text-align: center; font-weight: bold; font-size: 13pt; height: 35px; border: 1px solid #000000; vertical-align: middle; background-color: #ffffff; text-transform: uppercase;">
              CỘNG TÁC VIÊN ĐĂNG KÝ TRỰC PHÒNG VÀ THAM GIA HOẠT ĐỘNG TƯ VẤN TUYỂN SINH
            </th>
          </tr>
          <tr>
            <th style="background-color: #c2dfd3; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 45px;">STT</th>
            <th style="background-color: #c2dfd3; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 95px;">NGÀY</th>
            <th style="background-color: #c2dfd3; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 85px;">THỜI GIAN</th>
            <th style="background-color: #c2dfd3; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 95px;">NỘI DUNG</th>
            <th style="background-color: #ffff00; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 230px;">TRỰC VĂN PHÒNG TVTS CA SÁNG<br>(7H30-11H30)</th>
            <th style="background-color: #ffff00; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 230px;">TRỰC VĂN PHÒNG TVTS CA CHIỀU<br>(13H-16H30)</th>
            <th style="background-color: #ffffff; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 120px;">TƯ VẤN SỰ KIỆN</th>
            <th style="background-color: #ffffff; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 100px;">DẪN TOUR</th>
            <th style="background-color: #ffffff; font-weight: bold; text-align: center; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; width: 100px;">GHI CHÚ</th>
          </tr>
        </thead>
        <tbody>
    `;

    rows.forEach(r => {
      const morningLines = (r.morningText || '').split('\n').map(l => escapeHtml(l)).join('<br style="mso-data-placement: same-cell;">');
      const afternoonLines = (r.afternoonText || '').split('\n').map(l => escapeHtml(l)).join('<br style="mso-data-placement: same-cell;">');
      const noteCell = escapeHtml(r.noteText || '');

      html += `
        <tr>
          <td style="text-align: center; font-weight: bold; border: 1px solid #000000; padding: 6px 8px; vertical-align: top;">${r.stt}</td>
          <td style="text-align: center; font-weight: bold; border: 1px solid #000000; padding: 6px 8px; vertical-align: top; mso-number-format: '\\@';">${r.dateStr}</td>
          <td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top;"></td>
          <td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top;"></td>
          <td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top; white-space: pre-line; mso-data-placement: same-cell; mso-number-format: '\\@';">${morningLines}</td>
          <td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top; white-space: pre-line; mso-data-placement: same-cell; mso-number-format: '\\@';">${afternoonLines}</td>
          <td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top;"></td>
          <td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top;"></td>
          <td style="border: 1px solid #000000; padding: 6px 8px; vertical-align: top;">${noteCell}</td>
        </tr>
      `;
    });

    html += `
        </tbody>
      </table>
    `;

    return html;
  }

  function buildUteTsvString(rows) {
    let tsv = 'CỘNG TÁC VIÊN ĐĂNG KÝ TRỰC PHÒNG VÀ THAM GIA HOẠT ĐỘNG TƯ VẤN TUYỂN SINH\t\t\t\t\t\t\t\t\r\n';
    tsv += 'STT\tNGÀY\tTHỜI GIAN\tNỘI DUNG\t"TRỰC VĂN PHÒNG TVTS CA SÁNG\n(7H30-11H30)"\t"TRỰC VĂN PHÒNG TVTS CA CHIỀU\n(13H-16H30)"\tTƯ VẤN SỰ KIỆN\tDẪN TOUR\tGHI CHÚ\r\n';

    rows.forEach(r => {
      const morningEscaped = r.morningText ? `"${r.morningText.replace(/"/g, '""')}"` : '';
      const afternoonEscaped = r.afternoonText ? `"${r.afternoonText.replace(/"/g, '""')}"` : '';
      // Ghi chú đi kèm dấu ngoặc kép: CSV đổi Tab thành dấu phẩy nên chuỗi
      // "Không thuộc kỳ 12/2026" không được tách cột.
      const noteEscaped = r.noteText ? `"${String(r.noteText).replace(/"/g, '""')}"` : '';

      tsv += `${r.stt}\t${r.dateStr}\t\t\t${morningEscaped}\t${afternoonEscaped}\t\t\t${noteEscaped}\r\n`;
    });

    return tsv;
  }

  async function copyUteSheetToClipboard(isQuick = false) {
    const rows = generateUteExportData();
    const htmlTable = buildUteHtmlTable(rows);
    const tsvData = buildUteTsvString(rows);

    let copied = false;

    try {
      if (navigator.clipboard && window.ClipboardItem) {
        const blobHtml = new Blob([htmlTable], { type: 'text/html' });
        const blobText = new Blob([tsvData], { type: 'text/plain' });
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': blobHtml,
            'text/plain': blobText
          })
        ]);
        copied = true;
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(tsvData);
        copied = true;
      }
    } catch (err) {
      console.warn('Clipboard write failed, using textarea fallback', err);
      const ta = document.createElement('textarea');
      ta.value = tsvData;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand('copy');
      document.body.removeChild(ta);
    }

    if (copied) {
      const targetBtn = isQuick ? elements.btnQuickCopySheet : elements.btnModalCopyClipboard;
      if (targetBtn) {
        const origText = targetBtn.innerHTML;
        targetBtn.innerHTML = '<span>✓ ĐÃ SAO CHÉP THÀNH CÔNG!</span>';
        targetBtn.style.background = '#059669';
        setTimeout(() => {
          targetBtn.innerHTML = origText;
          targetBtn.style.background = '';
        }, 2500);
      }

      if (elements.excelCopyStatusHint) {
        elements.excelCopyStatusHint.innerHTML = '<span style="color: #059669; font-weight: 700;">✓ Đã sao chép vào Clipboard! Hãy mở Google Sheets hoặc Excel và nhấn <strong>Ctrl + V</strong> (Dán) ngay!</span>';
      }

      showToast('Đã sao chép toàn bộ bảng! Chỉ cần sang Google Sheets hoặc Excel nhấn Ctrl + V là ăn ngay!', 'success');
    } else {
      showToast('Không thể tự động sao chép. Vui lòng cho phép quyền truy cập Clipboard!', 'error');
    }
  }

  function downloadUteExcelFile() {
    const rows = generateUteExportData();
    const htmlTable = buildUteHtmlTable(rows);

    const excelDoc = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" 
            xmlns:x="urn:schemas-microsoft-com:office:excel" 
            xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>CTV_Truc_Phong_TVTS_2026</x:Name>
                <x:WorksheetOptions>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <style>
          table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11pt; }
          td, th { border: 1px solid #000000; padding: 6px 8px; vertical-align: top; mso-number-format: "\\@"; }
          br { mso-data-placement: same-cell; }
        </style>
      </head>
      <body>
        ${htmlTable}
      </body>
      </html>
    `;

    const blob = new Blob(['\uFEFF' + excelDoc], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `CTV_Dang_Ky_Truc_Phong_TVTS_HCM-UTE_2026.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast('Đã tải xuống file Excel (.xls) chuẩn mẫu HCM-UTE!', 'success');
  }

  function downloadUteCsvFile() {
    const rows = generateUteExportData();
    const tsvData = buildUteTsvString(rows);
    // Thay đổi Tab thành Phẩy cho CSV
    const csvContent = '\uFEFF' + tsvData.split('\r\n').map(line => {
      return line.split('\t').join(',');
    }).join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `CTV_Dang_Ky_Truc_Phong_TVTS_HCM-UTE_2026.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast('Đã tải xuống file CSV tiếng Việt UTF-8!', 'success');
  }

  function printUteSheet() {
    window.print();
  }

  function showToast(message, type = 'info', duration) {
    // LỖI phải được đọc NGAY bởi trình đọc màn hình, không phải đợi đến
    // khi trình đọc rảnh. Vùng toast là aria-live="polite" nên thông báo
    // lỗi trước đây bị bỏ qua nếu người dùng đang nghe nội dung khác.
    if (type === 'error' && window.ModalA11y && typeof window.ModalA11y.announceAlert === 'function') {
      window.ModalA11y.announceAlert(String(message).replace(/<[^>]*>/g, ''));
    }

    if (!elements.toastContainer) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    if (type === 'error') toast.setAttribute('role', 'alert');
    // Bắt buộc escapeHtml: message có thể chứa tên/MSSV/thông báo lỗi Cloud
    // do người dùng nhập hoặc từ dịch vụ ngoài trả về.
    toast.innerHTML = `
      <span>${type === 'success' ? '✓' : (type === 'error' ? '✕' : 'ℹ')}</span>
      <span>${escapeHtml(String(message))}</span>
    `;

    // A12: nút đóng thật, đối xứng với js/student.js (S6). Chèn TRƯỚC
    // toastContainer.appendChild, vì regression_guard 8.1c chỉ đọc đoạn mã từ
    // `function showToast(` tới dòng appendChild — và vì cảnh báo xin 9 giây
    // không nên ép người dùng chờ hết thời lượng mới dọn được.
    // Nút được THÊM VÀO, không thay chữ của thông điệp: smoke.spec.js đọc
    // textContent của #toast-container. Chữ ký hàm không đổi.
    let hideTimer = null;
    const dismiss = () => {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = null;
      toast.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      setTimeout(() => toast.remove(), 300);
    };
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-sm toast-close';
    closeBtn.setAttribute('aria-label', 'Đóng thông báo');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', dismiss);
    toast.appendChild(closeBtn);

    elements.toastContainer.appendChild(toast);

    // Thời gian hiển thị: trước đây tham số thứ 3 của showToast bị BỎ QUA hoàn
    // toàn và luôn cứng 3200ms. Vì vậy cảnh báo "bộ nhớ trình duyệt đã đầy" xin
    // 9 giây lại biến mất sau 3.2 giây — người dùng không kịp đọc.
    const lifetime = Number(duration) > 0 ? Number(duration) : 3200;

    hideTimer = setTimeout(dismiss, lifetime);
  }

  /**
   * ==========================================================================
   * LIÊN KẾT GIAO DIỆN ĐỒNG BỘ ĐÁM MÂY (FIREBASE CLOUD SYNC UI BINDINGS)
   * ==========================================================================
   */
  function bindCloudSyncEvents() {
    function updateCloudUIStatus() {
      const cfg = window.CloudSyncManager ? window.CloudSyncManager.getConfig() : null;
      const isEnabled = Boolean(cfg && cfg.enabled && cfg.databaseUrl);
      // Dấu hiệu BỀN cho thay đổi còn treo (toast thì biến mất sau vài giây).
      let pendingNote = '';
      try {
        const pending = (isEnabled && typeof window.CloudSyncManager.getPendingSyncState === 'function')
          ? window.CloudSyncManager.getPendingSyncState() : null;
        if (pending && pending.localDirty) pendingNote = 'Máy này có thay đổi CHƯA đẩy lên Cloud.';
        else if (pending && pending.publicPending) pendingNote = 'Trang sinh viên CHƯA được cập nhật từ lần đẩy trước.';
      } catch (e) { pendingNote = ''; }
      const icon = document.getElementById('badge-cloud-header-icon');
      if (icon) {
        icon.textContent = isEnabled ? (pendingNote ? '🟠' : '🟢') : '☁️';
        icon.setAttribute('title', pendingNote);
      }

      const indicator = document.getElementById('cloud-status-indicator');
      const title = document.getElementById('cloud-status-title');
      const desc = document.getElementById('cloud-status-desc');
      const lastSyncEl = document.getElementById('cloud-last-sync-time');

      if (indicator) indicator.style.background = isEnabled ? '#22c55e' : '#94a3b8';
      if (title) title.textContent = isEnabled ? '🟢 Đám Mây: Đang Kết Nối & Tự Động Đồng Bộ' : 'Chế độ Cục bộ (Local-Only)';
      if (desc) {
        desc.textContent = isEnabled
          ? `Đã liên kết với Firebase: ${cfg.databaseUrl}` + (pendingNote ? ` — ⚠️ ${pendingNote}` : '')
          : 'Dữ liệu hiện chỉ lưu trên trình duyệt máy này. Kích hoạt Cloud để dùng chung mọi máy tính.';
      }
      if (lastSyncEl && cfg && cfg.lastSyncTime) {
        const d = new Date(cfg.lastSyncTime);
        lastSyncEl.textContent = `Lần đồng bộ gần nhất: ${d.toLocaleTimeString()} ngày ${d.toLocaleDateString()}`;
      }
    }

    /** Hiển thị trạng thái đăng nhập Google của cán bộ trong modal Cloud. */
    function updateGoogleAuthStatus() {
      const statusEl = document.getElementById('cloud-google-auth-status');
      const loginBtn = document.getElementById('btn-cloud-google-login');
      const logoutBtn = document.getElementById('btn-cloud-google-logout');
      let user = null;
      try {
        user = (window.CloudSyncManager
          && typeof window.CloudSyncManager.getCurrentAuthUser === 'function')
          ? window.CloudSyncManager.getCurrentAuthUser()
          : null;
      } catch (e) { user = null; }

      if (statusEl) {
        if (user) {
          statusEl.textContent = `✅ Đã đăng nhập: ${user.email || user.uid} — UID: ${user.uid}`;
          statusEl.style.color = '#16a34a';
          statusEl.title = 'Thêm UID này vào node /staff trên Firebase Console để cấp quyền ghi.';
        } else {
          statusEl.textContent = '⛔ Chưa đăng nhập Google — chưa thể đọc/ghi dữ liệu riêng tư.';
          statusEl.style.color = '#b45309';
          statusEl.title = '';
        }
      }
      if (loginBtn) loginBtn.style.display = user ? 'none' : '';
      if (logoutBtn) logoutBtn.style.display = user ? '' : 'none';
    }

    /** Cảnh báo nếu dữ liệu riêng tư lên Cloud nhưng nhánh công khai bị lỗi. */
    function notifyPublicSyncResult(res) {
      if (res && res.publicResult && res.publicResult.success === false) {
        showToast(
          '⚠️ Dữ liệu riêng tư đã lên Cloud nhưng nhánh công khai lỗi: ' + res.publicResult.error,
          'warning',
          7000
        );
      }
    }

    window.addEventListener('ts:cloud-status', updateCloudUIStatus);
    window.addEventListener('ts:cloud-status', updateGoogleAuthStatus);
    updateGoogleAuthStatus();

    // Cập nhật UI khi Firebase khôi phục phiên Google sau khi tải lại trang.
    try {
      if (window.firebase && typeof window.firebase.auth === 'function') {
        const firebaseAuth = window.firebase.auth();
        if (firebaseAuth && typeof firebaseAuth.onAuthStateChanged === 'function') {
          firebaseAuth.onAuthStateChanged(() => {
            updateGoogleAuthStatus();
            updateCloudUIStatus();
          });
        }
      }
    } catch (e) {}
    window.addEventListener('ts:cloud-synced', () => {
      loadAdminUsers();
      if (state.isAuthenticated) {
        loadData();
        renderAll();
        renderUserMgmtTable();
        updateBackupStats();
        // Bản Cloud riêng tư có thể chưa có ca rảnh vừa đăng ký (nguồn sự thật
        // là tvts_requests). Nhận lại yêu cầu ngay sau khi kéo để không bị
        // bản students cũ ghi đè mất ca rảnh.
        setTimeout(() => pullStudentRequests({ silent: true, reason: 'cloud-synced' }), 250);
      }
    });

    updateCloudUIStatus();

    // Mở Modal Cấu hình Cloud Sync
    window.adminOpenCloudSyncModal = function() {
      const modal = document.getElementById('modal-cloud-sync');
      if (!modal) return;
      const cfg = window.CloudSyncManager ? window.CloudSyncManager.getConfig() : {};
      const enabledInput = document.getElementById('cloud-input-enabled');
      const urlInput = document.getElementById('cloud-input-url');
      const pathInput = document.getElementById('cloud-input-path');
      const keyInput = document.getElementById('cloud-input-key');
      const appCheckInput = document.getElementById('cloud-input-appcheck');
      const autosyncInput = document.getElementById('cloud-input-autosync');

      if (enabledInput) enabledInput.checked = Boolean(cfg.enabled);
      if (urlInput) urlInput.value = cfg.databaseUrl || '';
      if (pathInput) pathInput.value = cfg.syncPath || 'tvts_production_data';
      if (keyInput) keyInput.value = cfg.apiKey || '';
      if (appCheckInput) appCheckInput.value = cfg.appCheckSiteKey || '';
      if (autosyncInput) autosyncInput.checked = cfg.autoSync !== false;

      updateCloudUIStatus();
      updateGoogleAuthStatus();
      modal.style.display = 'flex';
      modal.classList.add('active');
      if (typeof refreshStaffEmails === 'function') refreshStaffEmails();
    };

    window.adminCloseCloudSyncModal = function() {
      const modal = document.getElementById('modal-cloud-sync');
      if (modal) {
        modal.style.display = 'none';
        modal.classList.remove('active');
      }
    };

    // Đóng khi click backdrop
    const modal = document.getElementById('modal-cloud-sync');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) window.adminCloseCloudSyncModal();
      });
    }

    // Nút Lưu Cấu Hình
    document.getElementById('btn-cloud-save-cfg')?.addEventListener('click', () => {
      const enabled = document.getElementById('cloud-input-enabled')?.checked;
      const databaseUrl = document.getElementById('cloud-input-url')?.value.trim();
      const syncPath = document.getElementById('cloud-input-path')?.value.trim() || 'tvts_production_data';
      const apiKey = document.getElementById('cloud-input-key')?.value.trim();
      const appCheckSiteKey = document.getElementById('cloud-input-appcheck')?.value.trim() || '';
      const autoSync = document.getElementById('cloud-input-autosync')?.checked;

      if (enabled && !databaseUrl) {
        showToast('Vui lòng nhập đường dẫn Firebase Database URL!', 'error');
        return;
      }

      if (window.CloudSyncManager) {
        window.CloudSyncManager.saveConfig({ enabled, databaseUrl, syncPath, apiKey, appCheckSiteKey, autoSync });
        showToast(
          appCheckSiteKey
            ? 'Đã lưu cấu hình Cloud + App Check. Nếu đã bật Enforce trong Console, request sẽ gửi kèm X-Firebase-AppCheck.'
            : 'Đã lưu cấu hình Đồng bộ Đám mây thành công!',
          'success'
        );
        updateCloudUIStatus();
        updateGoogleAuthStatus();
      }
    });

    // ---- Cấp quyền cán bộ theo email -------------------------------------
    // Ghi trực tiếp /staff_emails/<email> = true qua Firebase, nên không phải
    // mở Console tạo node bằng tay. Điều kiện: tài khoản đang đăng nhập phải
    // có quyền (OWNER_EMAIL trong Rules hoặc đã nằm trong /staff, /staff_emails).
    const staffEmailListEl = document.getElementById('staff-email-list');
    const staffEmailStatusEl = document.getElementById('staff-email-status');

    function setStaffEmailStatus(text, isError) {
      if (!staffEmailStatusEl) return;
      staffEmailStatusEl.textContent = text || '';
      staffEmailStatusEl.style.color = isError ? 'var(--danger)' : 'var(--text-muted)';
    }

    function renderStaffEmailList(emails) {
      if (!staffEmailListEl) return;
      staffEmailListEl.innerHTML = '';
      if (!emails || emails.length === 0) {
        const li = document.createElement('li');
        li.textContent = 'Chưa cấp quyền cho email nào khác.';
        li.style.cssText = 'font-size:0.8rem;color:var(--text-muted);font-style:italic;';
        staffEmailListEl.appendChild(li);
        return;
      }
      emails.forEach(email => {
        const li = document.createElement('li');
        li.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:.5rem;'
          + 'font-size:.84rem;background:var(--bg-subtle);border:1px solid var(--border-color);'
          + 'border-radius:8px;padding:.4rem .6rem;';

        const span = document.createElement('span');
        span.textContent = email; // email là dữ liệu từ Cloud -> dùng textContent, không chèn HTML
        span.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-action delete';
        btn.textContent = '🗑️';
        btn.title = 'Thu hồi quyền của ' + email;
        btn.setAttribute('aria-label', 'Thu hồi quyền của ' + email);
        btn.addEventListener('click', async () => {
          if (!confirm(`Thu hồi quyền truy cập dữ liệu Cloud của "${email}"?`)) return;
          btn.disabled = true;
          const res = await window.CloudSyncManager.revokeStaffEmail(email);
          if (res.success) {
            showToast(`Đã thu hồi quyền của ${email}.`, 'info');
            auditLog('ACCOUNT_REVOKE', `Thu hồi quyền Cloud của email "${email}"`);
            await refreshStaffEmails();
          } else {
            showToast('Không thu hồi được: ' + res.error, 'error');
            btn.disabled = false;
          }
        });

        li.appendChild(span);
        li.appendChild(btn);
        staffEmailListEl.appendChild(li);
      });
    }

    async function refreshStaffEmails() {
      if (!window.CloudSyncManager || typeof window.CloudSyncManager.listStaffEmails !== 'function') return;
      // Chưa đăng nhập Google thì không gọi Firebase (tránh hiện lỗi 401 khó hiểu).
      const authUser = typeof window.CloudSyncManager.getCurrentAuthUser === 'function'
        ? window.CloudSyncManager.getCurrentAuthUser()
        : null;
      if (!authUser || authUser.isAnonymous) {
        renderStaffEmailList([]);
        setStaffEmailStatus('Đăng nhập Google (cán bộ) để xem và cấp quyền.');
        return;
      }
      setStaffEmailStatus('Đang tải danh sách…');
      const res = await window.CloudSyncManager.listStaffEmails();
      if (res.success) {
        renderStaffEmailList(res.emails);
        setStaffEmailStatus(`Có ${res.emails.length} email được cấp quyền.`);
      } else {
        renderStaffEmailList([]);
        setStaffEmailStatus(res.error || 'Không tải được danh sách.', true);
      }
    }

    document.getElementById('btn-grant-staff-email')?.addEventListener('click', async () => {
      if (!window.CloudSyncManager || typeof window.CloudSyncManager.grantStaffEmail !== 'function') return;
      const input = document.getElementById('staff-email-input');
      const email = input ? input.value.trim() : '';
      if (!email) {
        showToast('Vui lòng nhập email cần cấp quyền!', 'error');
        return;
      }

      const btn = document.getElementById('btn-grant-staff-email');
      if (btn) btn.disabled = true;
      setStaffEmailStatus('Đang cấp quyền…');
      const res = await window.CloudSyncManager.grantStaffEmail(email);
      if (btn) btn.disabled = false;

      if (res.success) {
        showToast(`Đã cấp quyền cho ${res.email}. Người này chỉ cần đăng nhập Google bằng email đó.`, 'success');
        auditLog('ACCOUNT_GRANT', `Cấp quyền Cloud cho email "${res.email}"`);
        if (input) input.value = '';
        await refreshStaffEmails();
      } else {
        setStaffEmailStatus(res.error || 'Cấp quyền thất bại.', true);
        showToast('Cấp quyền thất bại: ' + res.error, 'error');
      }
    });

    document.getElementById('btn-refresh-staff-emails')?.addEventListener('click', refreshStaffEmails);

    // Nút Kiểm Tra Kết Nối
    document.getElementById('btn-cloud-test-conn')?.addEventListener('click', async () => {
      const databaseUrl = document.getElementById('cloud-input-url')?.value.trim();
      const syncPath = document.getElementById('cloud-input-path')?.value.trim() || 'tvts_production_data';
      const apiKey = document.getElementById('cloud-input-key')?.value.trim();

      if (!databaseUrl) {
        showToast('Vui lòng nhập URL Firebase để kiểm tra kết nối!', 'error');
        return;
      }

      showToast('Đang kiểm tra kết nối tới Firebase…', 'info');
      if (window.CloudSyncManager) {
        const cfgNow = window.CloudSyncManager.getConfig();
        const res = await window.CloudSyncManager.testConnection(Object.assign({}, cfgNow, {
          databaseUrl,
          syncPath,
          apiKey
        }));
        if (res.success) {
          showToast(res.message, 'success');
        } else {
          showToast(res.message, 'error');
        }
      }
    });

    // Đăng nhập Google cho cán bộ (thay tài khoản Email/Password dùng chung)
    document.getElementById('btn-cloud-google-login')?.addEventListener('click', async () => {
      if (!window.CloudSyncManager) return;
      const keyInput = document.getElementById('cloud-input-key');
      const urlInput = document.getElementById('cloud-input-url');
      const apiKey = keyInput ? keyInput.value.trim() : '';
      if (!apiKey) {
        showToast('Vui lòng nhập Web API Key (Project settings → General) trước khi đăng nhập Google!', 'error', 6000);
        if (keyInput) keyInput.focus();
        return;
      }
      const cfg = window.CloudSyncManager.getConfig();
      window.CloudSyncManager.saveConfig({
        apiKey: apiKey,
        databaseUrl: (urlInput && urlInput.value.trim()) || cfg.databaseUrl
      });
      showToast('Đang mở cửa sổ đăng nhập Google…', 'info');
      const res = await window.CloudSyncManager.signInWithGoogle();
      if (res && res.success) {
        updateGoogleAuthStatus();
        updateCloudUIStatus();
        const user = res.user || {};
        showToast(
          `Đăng nhập Google thành công (${user.email || user.uid}). `
            + `Thêm UID ${user.uid} vào node /staff trên Firebase Console để cấp quyền ghi dữ liệu.`,
          'success',
          9000
        );
      } else {
        showToast('Lỗi đăng nhập Google: ' + ((res && res.error) || 'không xác định'), 'error', 7000);
      }
    });

    document.getElementById('btn-cloud-google-logout')?.addEventListener('click', async () => {
      if (window.CloudSyncManager && typeof window.CloudSyncManager.signOutFirebase === 'function') {
        await window.CloudSyncManager.signOutFirebase();
      }
      updateGoogleAuthStatus();
      showToast('Đã đăng xuất Google khỏi trình duyệt này.', 'info');
    });

    // Sinh viên đổi máy/trình duyệt: xoá ràng buộc MSSV ↔ phiên ẩn danh cũ
    // để lần lưu tiếp theo trên thiết bị mới được giữ chỗ.
    document.getElementById('btn-cloud-release-mssv')?.addEventListener('click', async () => {
      const input = document.getElementById('cloud-release-mssv');
      const mssv = input ? input.value.trim() : '';
      if (!mssv) {
        showToast('Nhập MSSV cần giải phóng.', 'warning');
        if (input) input.focus();
        return;
      }
      if (!window.CloudSyncManager
        || typeof window.CloudSyncManager.releaseMssvOwner !== 'function') {
        showToast('Cloud Sync chưa sẵn sàng!', 'warning');
        return;
      }
      if (typeof confirm === 'function'
        && !confirm(`Giải phóng MSSV ${mssv} khỏi phiên đăng ký cũ?\n\n`
          + 'Sinh viên cần mở lại cổng và bấm lưu ca rảnh để giữ chỗ cho thiết bị mới.')) {
        return;
      }
      const res = await window.CloudSyncManager.releaseMssvOwner(mssv);
      if (res && res.success) {
        if (input) input.value = '';
        showToast(
          `Đã giải phóng MSSV ${mssv}. Sinh viên mở lại cổng và lưu ca rảnh để đăng ký lại.`,
          'success',
          7000
        );
      } else {
        showToast('Lỗi giải phóng MSSV: ' + ((res && res.error) || 'không rõ nguyên nhân'), 'error', 8000);
      }
    });

    // Nhận ca rảnh & yêu cầu đổi ca do sinh viên gửi.
    // Ca rảnh được gộp tự động, KHÔNG hỏi duyệt và KHÔNG tự xếp lịch.
    document.getElementById('btn-cloud-pull-requests')?.addEventListener('click', async () => {
      await pullStudentRequests({ silent: false, reason: 'manual' });
    });

    // Nút Đẩy dữ liệu lên Cloud
    document.getElementById('btn-cloud-modal-push')?.addEventListener('click', async () => {
      if (!window.CloudSyncManager) return;
      showToast('Đang đẩy dữ liệu lên Firebase Đám mây…', 'info');
      const res = await pushCloudWithOverridePrompt();
      if (res.success) {
        showToast('Đẩy toàn bộ dữ liệu lên Đám mây thành công!', 'success');
        notifyPublicSyncResult(res);
        updateCloudUIStatus();
      } else {
        showToast('Lỗi đẩy dữ liệu: ' + res.error, 'error');
      }
    });

    // Nút Kéo dữ liệu từ Cloud về máy này
    document.getElementById('btn-cloud-modal-pull')?.addEventListener('click', async () => {
      if (!window.CloudSyncManager) return;
      showToast('Đang kéo dữ liệu từ Firebase Đám mây về…', 'info');
      const res = await window.CloudSyncManager.pullFromCloud();
      if (res.success) {
        loadAdminUsers();
        renderAuthMode();
        loadData();
        renderAll();
        renderUserMgmtTable();
        updateBackupStats();
        showToast('Đã kéo và nạp dữ liệu mới nhất từ Đám mây thành công!', 'success');
        updateCloudUIStatus();
      } else {
        showToast('Lỗi kéo dữ liệu: ' + res.error, 'error');
      }
    });

    // Xử lý Quick Cloud Pull ở màn hình đăng nhập (Tab Ẩn Danh).
    // window.adminTriggerAuthCloudPull đã được gán ở phạm vi module để nút
    // hoạt động cả trước khi đăng nhập; không gán lại ở đây.

    // Đồng bộ tức thì lên Cloud qua các nút bấm ☁️ Lưu Lên Cloud
    window.adminForceSyncCloud = async function() {
      const saveBtn = document.getElementById('btn-sticky-save-cloud');
      const saveLabel = document.getElementById('btn-sticky-save-cloud-label');
      if (saveBtn && saveBtn.disabled) return;
      const originalLabel = saveLabel ? saveLabel.innerHTML : '';
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.style.opacity = '0.7';
      }
      if (saveLabel) saveLabel.innerHTML = '⏳ Đang lưu &amp; đẩy…';

      try {
        if (!window.CloudSyncManager) {
          showToast('⚠️ Hệ thống Cloud Sync chưa sẵn sàng!', 'warning');
          return;
        }
        // Phiên khôi phục cục bộ cố ý không có quyền đẩy Cloud.
        if (state.localOnlySession) {
          showToast('Phiên khôi phục cục bộ không đẩy Cloud được. Hãy đăng nhập Google cán bộ.', 'warning', 8000);
          return;
        }
        const cfg = window.CloudSyncManager.getConfig() || {};
        if (!cfg.enabled || !cfg.databaseUrl) {
          showToast('Đồng bộ Cloud đang tắt hoặc chưa cấu hình URL. Bật trong Trung tâm Đồng bộ trước.', 'warning', 8000);
          return;
        }
        let user = null;
        if (typeof window.CloudSyncManager.whenAuthReady === 'function') {
          try { user = await window.CloudSyncManager.whenAuthReady(1200); } catch (e) { user = null; }
        } else if (typeof window.CloudSyncManager.getCurrentAuthUser === 'function') {
          user = window.CloudSyncManager.getCurrentAuthUser();
        }
        if (!user || user.isAnonymous) {
          showToast('Cần đăng nhập Google cán bộ để đẩy Cloud. Mở "Đồng Bộ Cloud" để đăng nhập.', 'warning', 9000);
          return;
        }

        showToast('⏳ Đang lưu và đẩy dữ liệu lên Firebase Đám Mây…', 'info', 2000);
        // Lưu cục bộ trước, nhưng chặn push tự động để chỉ có MỘT lần push
        // bên dưới (tránh hai request chồng nhau gây xung đột giả).
        saveStudents(true, { skipPush: true });
        saveSchedule(true, { skipPush: true });
        const res = await pushCloudWithOverridePrompt();
        if (res && res.success) {
          showToast('☁️ ĐÃ LƯU VÀ ĐỒNG BỘ LÊN CLOUD THÀNH CÔNG! Dữ liệu đã an toàn trên mọi thiết bị và không bị mất khi tải lại trang.', 'success', 5000);
          notifyPublicSyncResult(res);
          updateCloudUIStatus();
          if (saveLabel) saveLabel.innerHTML = '✅ Đã lưu Cloud';
        } else {
          showToast('Lỗi đẩy dữ liệu lên Cloud: ' + ((res && res.error) || 'Không xác định'), 'error', 4000);
        }
      } catch (err) {
        showToast('Lỗi đẩy dữ liệu lên Cloud: ' + err.message, 'error', 4000);
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.style.opacity = '1';
        }
        if (saveLabel) {
          setTimeout(() => {
            saveLabel.innerHTML = originalLabel || '☁️ Lưu &amp; Đẩy Cloud';
          }, 2500);
        }
      }
    };

    // Bắt sự kiện cho các nút Lưu Lên Cloud
    document.getElementById('btn-hero-sync-cloud')?.addEventListener('click', window.adminForceSyncCloud);
    document.getElementById('btn-sync-students-cloud')?.addEventListener('click', window.adminForceSyncCloud);
  }

  window.adminSwitchMonth = (month, year, autoBackup = true) => switchAdminMonth(month, year, autoBackup);
  window.adminGoToNextMonth = () => goToNextMonth();
  window.adminGoToPrevMonth = () => goToPrevMonth();

  window.adminReloadAdminUsers = function() {
    loadAdminUsers();
    renderUserMgmtTable();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdminPortal);
  } else {
    initAdminPortal();
  }
})();
