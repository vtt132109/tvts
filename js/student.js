/**
 * ==========================================================================
 * STUDENT PORTAL LOGIC (Trang Người Dùng / Sinh Viên)
 * ==========================================================================
 * Đóng gói trong IIFE để tránh xung đột biến toàn cục.
 * Hỗ trợ tra cứu ca trực và xem lịch trực chung cho Tuần 1 & Tuần 2.
 */

(() => {
  'use strict';

  const { SHIFTS, SHIFT_MAP } = window.SchedulerEngine || {};

  const STORAGE_KEYS = {
    STUDENTS: 'ts_scheduler_students',
    SCHEDULE: 'ts_scheduler_schedule_result',
    TWO_WEEK_SCHEDULE: 'ts_scheduler_two_week_result',
    MONTH_SCHEDULE: 'ts_scheduler_month_result',
    PREV_MONTH_SCHEDULE: 'ts_scheduler_prev_month_result',
    REG_CONFIG: 'ts_scheduler_reg_config',
    SWAP_REQUESTS: 'ts_scheduler_swap_requests',
    WEB_BACKUPS: 'ts_scheduler_web_backups_v1',
    ALL_MONTHS: 'ts_scheduler_all_months_v1',
    ACTIVE_MONTH: 'ts_scheduler_active_month_v1'
  };

  /**
   * Tháng/năm Admin đang áp dụng, ĐỌC THUẦN từ localStorage `ACTIVE_MONTH`
   * (không dự phòng gì). Nhờ vậy readMonthScheduleStore dùng được hàm này mà
   * không tạo vòng lặp getActiveMonth -> readMonthScheduleStore -> getActiveMonth.
   * @returns {{month: number, year: number}|null} null khi Admin chưa ghi khoá này.
   */
  function readStoredActiveMonth() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE_MONTH);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const month = parseInt(parsed.month, 10);
      const year = parseInt(parsed.year, 10);
      if (!month || !year) return null;
      return { month, year };
    } catch (e) {}
    return null;
  }

  /**
   * Tháng/năm đang được Ban Điều Hành áp dụng.
   * Nguồn sự thật duy nhất: localStorage `ACTIVE_MONTH` (do Admin ghi khi chuyển kỳ).
   * Dự phòng: đọc từ chính lịch đang lưu, cuối cùng mới về 10/2026.
   */
  function getActiveMonth() {
    const stored = readStoredActiveMonth();
    let month = stored ? stored.month : null;
    let year = stored ? stored.year : null;

    if (!month || !year) {
      try {
        const sched = readMonthScheduleStore();
        if (sched && sched.month && sched.year) {
          month = parseInt(sched.month, 10);
          year = parseInt(sched.year, 10);
        }
      } catch (e) {}
    }

    if (!month || !year) return { month: 10, year: 2026 };
    return { month, year };
  }

  /** Tháng liền trước tháng đang áp dụng. */
  function getPrevActiveMonth() {
    const cur = getActiveMonth();
    let m = cur.month - 1;
    let y = cur.year;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    return { month: m, year: y };
  }

  /** Nhãn tháng dạng "Tháng 10/2026". */
  function formatMonthLabel(month, year) {
    return `Tháng ${String(month).padStart(2, '0')}/${year}`;
  }

  /** Mã các ngày làm việc trong tuần, theo đúng thứ tự hiển thị. */
  const DAY_KEYS = ['T2', 'T3', 'T4', 'T5', 'T6'];

  /** Số tuần dùng khi KHÔNG đọc được MonthCalendarHelper (chỉ là lưới đỡ). */
  const FALLBACK_WEEK_COUNT = 4;

  /** Nhãn hiển thị cho ngày nghỉ lễ (giữ đúng chuỗi của MonthCalendarHelper). */
  const HOLIDAY_LABEL = 'Nghỉ lễ';

  /**
   * MonthCalendarHelper — nguồn sự thật DUY NHẤT của số tuần N, ngày tháng và
   * ngày lễ. Trả null khi js/month_calendar.js chưa nạp (sandbox test tối giản).
   */
  function calendarHelper() {
    return (window.SchedulerEngine && window.SchedulerEngine.MonthCalendarHelper)
      || window.MonthCalendarHelper
      || null;
  }

  /**
   * Số tuần N của một tháng. CHỈ được lấy qua MonthCalendarHelper.getWeekCount
   * — không suy từ hôm nay, không từ một hằng số, không từ độ dài một mảng.
   * @returns {number} 4 hoặc 5 (4 khi chưa nạp được helper).
   */
  function weekCountOf(month, year) {
    const helper = calendarHelper();
    if (!helper || typeof helper.getWeekCount !== 'function') return FALLBACK_WEEK_COUNT;
    const n = parseInt(helper.getWeekCount(month, year), 10);
    return (n >= 1 && n <= 6) ? n : FALLBACK_WEEK_COUNT;
  }

  /** Số tuần của tháng ĐANG MỞ ĐĂNG KÝ (tháng áp dụng). */
  function regWeekCount() {
    const cur = getActiveMonth();
    return weekCountOf(cur.month, cur.year);
  }

  /** [1, 2, …, N] của tháng đang mở đăng ký. */
  function regWeekNumbers() {
    const out = [];
    for (let w = 1; w <= regWeekCount(); w++) out.push(w);
    return out;
  }

  /** Khung `{1: [], … N: []}` rỗng cho tháng đang mở đăng ký. */
  function emptyMonthlyShifts() {
    const helper = calendarHelper();
    const n = regWeekCount();
    if (helper && typeof helper.emptyWeeklyShape === 'function') {
      return helper.emptyWeeklyShape(n);
    }
    const shape = {};
    for (let w = 1; w <= n; w++) shape[w] = [];
    return shape;
  }

  /**
   * `week` có phải MỘT TUẦN CỤ THỂ của tháng đang mở đăng ký (không phải 'all',
   * không vượt quá N)? Mọi nhánh ghi vào monthlyAvailableShifts phải đi qua
   * hàm này — trước đây các nhánh viết `>= 1 && <= 4`, nên ở tuần 5 nút bấm
   * không rơi vào nhánh nào: ô vẫn tick trên màn hình mà KHÔNG lưu gì.
   */
  function isConcreteRegWeek(week) {
    const w = parseInt(week, 10);
    return !isNaN(w) && w >= 1 && w <= regWeekCount();
  }

  /** Mã ca BỊ ĐÓNG (ngày lễ) của tuần số `week` trong tháng đang mở đăng ký. */
  function closedShiftIdsOfRegWeek(week) {
    const w = parseInt(week, 10);
    if (!(w >= 1)) return [];
    return holidayShiftIdsOf(getCurrentMonthWeeksConfig()[w - 1]);
  }

  /** Ca `shiftId` của tuần `week` có phải ca nghỉ lễ (bị đóng) không? */
  function isClosedShiftOfWeek(week, shiftId) {
    return closedShiftIdsOfRegWeek(week).indexOf(shiftId) >= 0;
  }

  /** Bản sao của `list` đã bỏ mọi ca nghỉ lễ của tuần `week`. */
  function withoutClosedShifts(week, list) {
    const closed = closedShiftIdsOfRegWeek(week);
    const src = Array.isArray(list) ? list : [];
    if (closed.length === 0) return [...src];
    return src.filter(id => closed.indexOf(id) < 0);
  }

  /**
   * Gỡ mọi ca nghỉ lễ khỏi TOÀN BỘ các tuần đang giữ trong bộ nhớ.
   *
   * Hồ sơ cũ (đăng ký trước khi bảng ngày lễ có mặt, hoặc sao chép từ tuần
   * khác) có thể còn ca của ngày lễ. Nếu để nguyên, sinh viên thấy "N ca" mà
   * một ca trong đó không bao giờ được xếp — con số trên trang nói sai.
   */
  function pruneClosedShiftsFromMonth() {
    regWeekNumbers().forEach(w => {
      monthlyAvailableShifts[w] = withoutClosedShifts(w, monthlyAvailableShifts[w]);
    });
  }

  /** Mã ca BỊ ĐÓNG (ngày lễ) của một tuần trong cấu hình. */
  function holidayShiftIdsOf(weekCfg) {
    if (!weekCfg) return [];
    if (Array.isArray(weekCfg.holidayShiftIds)) return weekCfg.holidayShiftIds;
    const helper = calendarHelper();
    if (helper && typeof helper.getHolidayShiftIds === 'function') {
      return helper.getHolidayShiftIds(weekCfg) || [];
    }
    return [];
  }

  /**
   * Chuyển danh sách MonthWeekInfo (của MonthCalendarHelper hoặc của một lịch
   * ĐÃ LƯU) sang cấu hình mà giao diện sinh viên dùng.
   *
   * Năm đầy đủ luôn lấy từ `startFullDate` / `endFullDate` khi có: tuần có thể
   * vắt qua năm mới ở CẢ HAI đầu (tuần 1 tháng 01/2032 bắt đầu 29/12/2031,
   * tuần 5 tháng 12/2026 kết thúc 01/01/2027), nên suy năm từ số tháng là sai.
   *
   * Khi bản lưu KHÔNG kèm ngày đầy đủ (bản đã bị cắt bớt, hoặc bản từ xa chỉ
   * còn 'DD/MM'), năm được suy bằng `nearestYearOf` — gần giữa tháng đang vẽ
   * nhất — nên đúng cho CẢ HAI chiều vắt năm, không chỉ chiều cuối năm.
   */
  function mapWeeksToConfig(weeks, month, year, weekSuffix = '') {
    const fullDayNames = {
      T2: 'Thứ Hai', T3: 'Thứ Ba', T4: 'Thứ Tư', T5: 'Thứ Năm', T6: 'Thứ Sáu'
    };

    return (Array.isArray(weeks) ? weeks : []).map((w, idx) => {
      const days = {};
      DAY_KEYS.forEach(dayKey => {
        const d = (w && w.days && w.days[dayKey]) || {};
        days[dayKey] = {
          name: fullDayNames[dayKey] || d.dayName || dayKey,
          dateStr: d.dateStr || '',
          // Ngày của từng ô cũng phải mang ĐỦ NĂM đúng: resolveShiftDate ưu
          // tiên `fullDate`, nên một fullDate rỗng đẩy nó về `new Date(year,…)`
          // và nhãn "✓ Đã qua / ⏳ Sắp tới" lệch nguyên một năm.
          fullDate: d.fullDate || displayToIsoDate(expandNearYear(d.dateStr, month, year)),
          holiday: d.holiday === true,
          holidayName: d.holidayName || ''
        };
      });

      const startFull = isoToDisplayDate(w && w.startFullDate)
        || expandNearYear(w && w.startDateStr, month, year);
      const endFull = isoToDisplayDate(w && w.endFullDate)
        || expandNearYear(w && w.endDateStr, month, year);
      const weekNumber = parseInt(w && w.weekNumber, 10) || (idx + 1);

      return {
        weekNumber,
        name: `Tuần ${weekNumber}${weekSuffix}`,
        dateRange: `${(w && w.startDateStr) || ''} - ${(w && w.endDateStr) || ''}`,
        fullRange: `${startFull} - ${endFull}`,
        startDateStr: (w && w.startDateStr) || '',
        endDateStr: (w && w.endDateStr) || '',
        startFullDate: (w && w.startFullDate) || days.T2.fullDate || '',
        endFullDate: (w && w.endFullDate) || days.T6.fullDate || '',
        hasHoliday: DAY_KEYS.some(k => days[k].holiday),
        holidayShiftIds: DAY_KEYS.reduce((acc, k) => {
          if (days[k].holiday) acc.push(`${k}_S`, `${k}_C`);
          return acc;
        }, []),
        days
      };
    });
  }

  /** '2027-01-01' -> '01/01/2027'; '' khi chuỗi không đúng định dạng ISO. */
  function isoToDisplayDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
  }

  /** '01/01/2027' -> '2027-01-01'; '' khi chuỗi không đủ ba phần. */
  function displayToIsoDate(display) {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(display || '').trim());
    if (!m) return '';
    return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  }

  /**
   * Năm của một ngày chỉ có 'DD/MM' trong tháng đang vẽ: năm làm cho ngày đó
   * GẦN GIỮA THÁNG nhất, xét cả `year - 1`, `year` và `year + 1`.
   *
   * So số tháng (cách cũ: "tháng cuối < tháng đầu thì +1") chỉ đúng một chiều
   * — chiều tuần KẾT THÚC sang năm sau (tuần 5 của 12/2026 -> 01/01/2027).
   * Chiều còn lại, tuần BẮT ĐẦU từ năm trước (tuần 1 của 01/2032 bắt đầu
   * 29/12/2031), bị lệch cả hai đầu: 29/12 ra 2032 và 02/01 ra 2033. Đo
   * khoảng cách tới giữa tháng đúng cho cả hai chiều và không cần biết đầu nào
   * là đầu nào.
   */
  function nearestYearOf(shortStr, month, year) {
    const parts = String(shortStr || '').split('/');
    const day = parseInt(parts[0], 10);
    const mon = parseInt(parts[1], 10);
    const baseYear = parseInt(year, 10);
    const baseMonth = parseInt(month, 10);
    if (!day || !mon || !baseYear) return baseYear || year;
    if (!baseMonth) return baseYear;

    const anchor = new Date(baseYear, baseMonth - 1, 15).getTime();
    let best = baseYear;
    let bestGap = Infinity;
    [baseYear - 1, baseYear, baseYear + 1].forEach(y => {
      const gap = Math.abs(new Date(y, mon - 1, day).getTime() - anchor);
      if (gap < bestGap) {
        bestGap = gap;
        best = y;
      }
    });
    return best;
  }

  /** 'DD/MM' -> 'DD/MM/YYYY' với năm suy ra bằng `nearestYearOf`. */
  function expandNearYear(shortStr, month, year) {
    return expandShortDate(shortStr, nearestYearOf(shortStr, month, year));
  }

  /**
   * Sinh cấu hình N tuần (4 hoặc 5) cho một tháng bất kỳ từ MonthCalendarHelper.
   * Loại bỏ hoàn toàn việc hardcode ngày tháng trong mã nguồn.
   */
  function buildMonthWeeksConfig(month, year, weekSuffix = '') {
    const helper = calendarHelper();
    if (!helper || typeof helper.getMonthWeeks !== 'function') return [];
    return mapWeeksToConfig(helper.getMonthWeeks(month, year) || [], month, year, weekSuffix);
  }

  /**
   * Danh sách tuần của một lịch ĐÃ LƯU — bản đã lưu là nguồn sự thật cho CHÍNH
   * NÓ (D3). Không bao giờ vẽ vượt quá số tuần nó có, và không bao giờ áp lịch
   * hiện hành lên dữ liệu lưu trữ của một kỳ cũ.
   *
   * Thứ tự ưu tiên:
   *   1. `calendarWeeks` / `weeks[].calendarInfo` đã lưu kèm lịch;
   *   2. số tuần đã lưu KHỚP quy tắc hiện hành -> dùng lịch hiện hành;
   *   3. đã lưu 4 tuần trong khi quy tắc nói 5 (bản lưu trước khi chuyển kỳ,
   *      không kèm lịch) -> đọc lại bằng quy tắc CŨ, đúng ngày của bản lưu.
   */
  function storedWeeksConfig(schedule, month, year) {
    const helper = calendarHelper();
    const stored = (helper && typeof helper.getStoredWeeks === 'function')
      ? helper.getStoredWeeks(schedule)
      : [];
    if (stored.length > 0) return mapWeeksToConfig(stored, month, year);

    const live = buildMonthWeeksConfig(month, year);
    const storedCount = (schedule && Array.isArray(schedule.weeks)) ? schedule.weeks.length : 0;
    if (!storedCount || storedCount === live.length) return live;

    if (storedCount === 4 && helper && typeof helper.getLegacyMonthWeeks === 'function') {
      return mapWeeksToConfig(helper.getLegacyMonthWeeks(month, year) || [], month, year);
    }
    return live.slice(0, storedCount);
  }

  /**
   * Lịch đã công bố của tháng đang áp dụng có LỆCH quy tắc lịch hiện hành
   * không (D4). Có lệch thì cổng sinh viên coi như CHƯA CÔNG BỐ: thà hiện
   * "đang tổng hợp lịch" còn hơn in sai ngày cho cả tháng.
   *
   * So theo tháng ghi TRONG chính bản lưu (không gọi getActiveMonth) để không
   * tạo vòng lặp với getActiveMonth -> readMonthScheduleStore.
   */
  function monthScheduleCalendarIsStale(sched) {
    if (!sched || typeof sched !== 'object') return false;
    const m = parseInt(sched.month, 10);
    const y = parseInt(sched.year, 10);
    if (!m || !y) return false;
    return calendarDisagreesWithRule(sched, m, y);
  }

  /**
   * Bản công bố đang nằm trong store là lịch của MỘT THÁNG KHÁC tháng đang áp
   * dụng (D4). Đây là ca "cũ" mà chốt chặn lịch KHÔNG bắt được: lịch 11/2026
   * hoàn toàn đúng quy tắc của chính nó, nên chỉ so với quy tắc thì nó qua,
   * rồi được vẽ dưới tiêu đề "Tháng 12/2026" — nhãn tuần nói 02/11–06/11 ngay
   * bên dưới tên tháng 12. Cửa sổ này mở rộng nhất đúng lúc chuyển kỳ: D4 loại
   * bỏ lịch tự động của tháng vừa đổi sang 5 tuần, nên tháng áp dụng đã là
   * 12/2026 trong khi `monthSchedule` còn là bản 11/2026.
   *
   * Chỉ so khi CẢ HAI phía nói rõ tháng của mình:
   *   • Admin chưa ghi ACTIVE_MONTH -> getActiveMonth lấy tháng TỪ chính bản
   *     lưu này, hai bên không thể lệch.
   *   • Bản lưu 2 tuần thời kỳ cũ không mang month/year -> không có gì để so.
   */
  function monthScheduleIsForOtherMonth(sched) {
    if (!sched || typeof sched !== 'object') return false;
    const active = readStoredActiveMonth();
    if (!active) return false;
    const m = parseInt(sched.month, 10);
    const y = parseInt(sched.year, 10);
    if (!m || !y) return false;
    return m !== active.month || y !== active.year;
  }

  /**
   * Lịch đã lưu có LỆCH quy tắc lịch tới mức không được vẽ không?
   *
   * Hai mức lệch rất khác nhau, và chỉ một trong hai là "sai ngày":
   *   • 'start-date' — ngày bắt đầu tuần khác quy tắc: LUÔN là sai ngày, mọi
   *     thời kỳ, không được vẽ.
   *   • 'week-count' — thiếu/thừa tuần. Chỉ coi là chặn ở THỜI KỲ MỚI (từ
   *     12/2026), nơi số tuần đổi vì quy tắc đổi, tức bản lưu được tạo bằng
   *     quy tắc cũ và ngày của nó lệch cả tháng. Ở thời kỳ cũ, một bản lưu
   *     ngắn hơn chỉ là lịch chưa xếp đủ tuần: vẽ đúng những tuần nó có
   *     (weekResultOfSchedule không bao giờ đọc vượt weeks.length) vẫn đúng.
   */
  function calendarDisagreesWithRule(schedule, month, year) {
    const helper = calendarHelper();
    if (!helper || typeof helper.compareStoredCalendar !== 'function') return false;
    const cmp = helper.compareStoredCalendar(schedule, month, year);
    if (!cmp || cmp.matches !== false) return false;
    if (cmp.reason === 'start-date') return true;
    return typeof helper.isNewRuleMonth === 'function'
      ? helper.isNewRuleMonth(month, year) === true
      : false;
  }

  /** "05/10" -> "05/10/2026" (năm suy ra từ ngày đầu tháng của tháng đang xét). */
  function expandShortDate(shortStr, fallbackYear) {
    if (!shortStr) return '';
    const parts = String(shortStr).split('/');
    if (parts.length !== 2) return shortStr;
    return `${parts[0]}/${parts[1]}/${fallbackYear}`;
  }

  /** Cấu hình tuần của tháng đang áp dụng (tính động, không hardcode). */
  function getCurrentMonthWeeksConfig() {
    const cur = getActiveMonth();
    return buildMonthWeeksConfig(cur.month, cur.year);
  }

  /**
   * Lịch tháng trước: CHỈ đọc dữ liệu lưu trữ thật (kho ALL_MONTHS, bản sao
   * lưu web, cache tháng trước). Nếu chưa có thì trả null — tuyệt đối không
   * tự sinh lịch mẫu, vì lịch bịa sẽ bị người dùng hiểu là lịch đã chốt.
   */
  function getPrevMonthSchedule() {
    const prev = getPrevActiveMonth();
    const key = `${prev.year}-${String(prev.month).padStart(2, '0')}`;

    // 1. Kho lưu trữ toàn bộ tháng (Admin ghi khi chuyển kỳ)
    try {
      const rawAll = localStorage.getItem(STORAGE_KEYS.ALL_MONTHS);
      if (rawAll) {
        const allMonths = JSON.parse(rawAll) || {};
        if (allMonths[key] && allMonths[key].weeks) {
          return allMonths[key];
        }
      }
    } catch (e) {}

    // 2. Bản sao lưu web
    try {
      const rawBackups = localStorage.getItem(STORAGE_KEYS.WEB_BACKUPS);
      if (rawBackups) {
        const backups = JSON.parse(rawBackups) || [];
        const label = `${String(prev.month).padStart(2, '0')}/${prev.year}`;
        const hit = backups.find(b => b.monthKey === key)
          || backups.find(b => b.name && b.name.includes(label));
        if (hit && hit.payload && hit.payload.monthSchedule) {
          try {
            localStorage.setItem(STORAGE_KEYS.PREV_MONTH_SCHEDULE, JSON.stringify(hit.payload.monthSchedule));
          } catch (e) {}
          return hit.payload.monthSchedule;
        }
      }
    } catch (e) {}

    // 3. Cache cục bộ
    try {
      const cached = localStorage.getItem(STORAGE_KEYS.PREV_MONTH_SCHEDULE);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.month === prev.month && parsed.year === prev.year) {
          return parsed;
        }
      }
    } catch (e) {}

    // 4. Không có dữ liệu lưu trữ thật: trả null để màn hình hiển thị
    // trạng thái trống. KHÔNG gọi SchedulerEngine.runMonthSchedule ở đây —
    // lịch tự sinh không phải lịch Ban Điều Hành đã chốt.
    return null;
  }

  /**
   * Đọc lịch tháng hiện tại từ store (có fallback về bản 2-tuần cũ).
   *
   * D4: bản công bố bị coi như CHƯA CÔNG BỐ trong HAI trường hợp — lịch tuần
   * LỆCH quy tắc hiện hành của chính tháng nó, HOẶC nó là lịch của một tháng
   * khác tháng đang áp dụng. In sai ngày cho cả tháng tệ hơn là hiện trạng
   * thái "đang tổng hợp lịch".
   *
   * Lệch LỊCH thì dừng hẳn (bản lưu của đúng tháng này đã sai ngày). Lệch
   * THÁNG thì chỉ bỏ qua bản đó rồi đi tiếp xuống kho ALL_MONTHS: ở đó có thể
   * có đúng lịch của tháng đang áp dụng, và vẽ nó mới là điều đúng.
   */
  function readMonthScheduleStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.MONTH_SCHEDULE)
        || localStorage.getItem(STORAGE_KEYS.TWO_WEEK_SCHEDULE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (monthScheduleCalendarIsStale(parsed)) return null;
        if (!monthScheduleIsForOtherMonth(parsed)) return parsed;
      }

      // Nhánh công khai có thể chỉ có allMonthSchedules + activeMonth
      // (không kèm monthSchedule). Trước đây portal vì thế hiện "đang tổng
      // hợp lịch" dù lịch tháng đã được công bố trong allMonthSchedules.
      const activeRaw = localStorage.getItem(STORAGE_KEYS.ACTIVE_MONTH);
      const allRaw = localStorage.getItem(STORAGE_KEYS.ALL_MONTHS);
      if (activeRaw && allRaw) {
        const active = JSON.parse(activeRaw);
        const all = JSON.parse(allRaw);
        const month = parseInt(active && active.month, 10);
        const year = parseInt(active && active.year, 10);
        if (month && year && all && typeof all === 'object') {
          const key = `${year}-${String(month).padStart(2, '0')}`;
          const entry = all[key];
          if (entry) {
            return calendarDisagreesWithRule(entry, month, year) ? null : entry;
          }
        }
      }
    } catch (e) {
      console.warn('[Portal] Không đọc được lịch tháng từ bộ nhớ:', e);
    }
    return null;
  }

  /**
   * ==========================================================================
   * H24 — ĐỌC NGƯỜI TRỰC CỦA MỘT CA Ở DẠNG TRUNG TÍNH
   * ==========================================================================
   * Dữ liệu công khai mới công bố `slot.members` — mảng {id, studentId,
   * fullName} đã xếp theo họ tên rồi id, thứ tự KHÔNG phụ thuộc phân loại.
   *
   * Payload CŨ (bản còn trên Cloud, hoặc bản đã nằm trong localStorage của máy
   * sinh viên từ trước) vẫn dùng ba khoá theo vị trí. Hàm này chấp nhận cả hai
   * và LUÔN trả về danh sách đã xếp lại, nên vị trí trong mảng không còn mang
   * thông tin phân loại nào — cổng sinh viên không hiển thị thứ tự gốc.
   *
   * Quy tắc so sánh phải giống buildPublicPayload (so sánh chuỗi thuần, không
   * theo locale) để máy cán bộ và máy sinh viên xếp ra cùng một thứ tự.
   */
  function slotMemberList(slot) {
    if (!slot || typeof slot !== 'object') return [];
    const raw = Array.isArray(slot.members)
      ? slot.members
      : [slot.oldMember, slot.newMember, slot.thirdMember];
    const text = (v) => (v === undefined || v === null ? '' : String(v));
    const list = [];
    const seen = {};
    raw.forEach(member => {
      if (!member || typeof member !== 'object') return;
      const rec = {
        id: text(member.id),
        studentId: text(member.studentId),
        fullName: text(member.fullName),
        phone: text(member.phone)
      };
      if (!rec.id && !rec.studentId && !rec.fullName) return;
      const fingerprint = `${rec.id}|${rec.studentId}|${rec.fullName}`;
      if (seen[fingerprint]) return;
      seen[fingerprint] = true;
      list.push(rec);
    });
    list.sort((a, b) => {
      if (a.fullName !== b.fullName) return a.fullName < b.fullName ? -1 : 1;
      if (a.id !== b.id) return a.id < b.id ? -1 : 1;
      if (a.studentId !== b.studentId) return a.studentId < b.studentId ? -1 : 1;
      return 0;
    });
    return list;
  }

  /** Mức nền của một ca (1 hoặc 2 người). `capacity: 3` là dữ liệu kiểu cũ. */
  function slotBaseCapacity(slot) {
    return slot && Number(slot.capacity) === 1 ? 1 : 2;
  }

  /**
 * Tô trạng thái "ca đã xếp / còn trống" lên các ô tick.
 *
 * Quy trình: sinh viên đăng ký ca rảnh TRƯỚC, Ban Điều Hành xếp ca SAU. Nên
 * thường thì cả 10 ô đều còn trống — nhưng khi Ban Đã chốt lịch, sinh viên
 * cần thấy ngay ca nào đã có người, ca nào còn trống.
 *
 * Gắn class vào `<td>` chứa ô (CSS đã có sẵn .sv-slot-taken / .sv-slot-free).
 * Chỉ đổi class, không đụng tới logic tick — nên việc đăng ký không đổi.
 */
function paintSlotAvailability() {
  let scheduleTable = null;
  const weekNum = parseInt(currentRegWeek, 10);
  try {
    const month = readMonthScheduleStore();
    // Không bao giờ đọc vượt quá số tuần CỦA BẢN LƯU (D3): tuần 5 của một
    // tháng 4 tuần không được rơi về bảng của tuần 4.
    const weeks = (month && Array.isArray(month.weeks)) ? month.weeks : [];
    const wk = (weekNum >= 1 && weekNum <= weeks.length) ? weeks[weekNum - 1] : null;
    if (wk) scheduleTable = wk.scheduleTable;
  } catch (e) {
    scheduleTable = null;
  }

  // Ca của ngày nghỉ lễ bị ĐÓNG: ô tick phải vô hiệu hoá và nói rõ "Nghỉ lễ",
  // không được để sinh viên tick một ca mà Ban Điều Hành không thể xếp.
  const weekCfg = (weekNum >= 1) ? getCurrentMonthWeeksConfig()[weekNum - 1] : null;
  const closed = new Set(holidayShiftIdsOf(weekCfg));

  document.querySelectorAll('.slot-checkbox').forEach((cb) => {
    const td = cb.closest('td');
    if (!td) return;
    const text = document.getElementById(`slot-text-${cb.value}`);
    const slot = scheduleTable ? scheduleTable[cb.value] : null;

    const isClosed = closed.has(cb.value);
    const toggle = cb.closest('.slot-toggle');
    // Nhãn gốc của ô ("Rảnh Sáng Thứ Hai") phải lấy lại được khi đổi sang một
    // tuần không có lễ, nếu không ô mang mãi nhãn "Nghỉ lễ" của tuần trước.
    if (cb.dataset && !cb.dataset.svBaseLabel) {
      cb.dataset.svBaseLabel = cb.getAttribute('aria-label') || '';
    }
    cb.disabled = isClosed;
    if (toggle) toggle.classList.toggle('sv-slot-holiday', isClosed);
    td.classList.toggle('sv-slot-holiday', isClosed);
    if (isClosed) {
      cb.checked = false;
      if (toggle) toggle.classList.remove('selected');
      td.classList.remove('sv-slot-taken');
      td.classList.remove('sv-slot-free');
      const dayKey = String(cb.value).split('_')[0];
      const holidayName = (weekCfg && weekCfg.days[dayKey] && weekCfg.days[dayKey].holidayName) || '';
      // Ô ma trận chỉ rộng ~50px ở 390px: trong ô chỉ hai chữ "Nghỉ lễ", TÊN
      // ngày lễ nằm ở title + aria-label (và ở Tổng Quan / lịch trực, nơi có
      // chỗ cho cả câu).
      if (text) text.textContent = HOLIDAY_LABEL;
      const fullLabel = holidayName ? `${HOLIDAY_LABEL}: ${holidayName}` : HOLIDAY_LABEL;
      if (toggle) toggle.setAttribute('title', fullLabel);
      cb.setAttribute('aria-label', fullLabel);
      cb.setAttribute('aria-disabled', 'true');
      return;
    }
    cb.removeAttribute('aria-disabled');
    if (toggle) toggle.removeAttribute('title');
    if (cb.dataset && cb.dataset.svBaseLabel) cb.setAttribute('aria-label', cb.dataset.svBaseLabel);

    if (!slot) {
      // Chưa có lịch tháng, hoặc ca này chưa ai nhận → còn trống.
      td.classList.add('sv-slot-free');
      td.classList.remove('sv-slot-taken');
      if (text) text.textContent = 'Còn trống';
      return;
    }

    const full = slot.status === 'full';
    const names = slotMemberList(slot)
      .map((m) => m.fullName)
      .filter(Boolean)
      .map((n) => String(n).split(' ').slice(-2).join(' '));

    td.classList.toggle('sv-slot-taken', full);
    td.classList.toggle('sv-slot-free', !full);

    if (text) {
      // Nêu rõ AI đã nhận để sinh viên biết mình còn cạnh tranh với ai. Ô đang
      // tick của chính mình vẫn bình thường — đây chỉ là thông tin lịch đã xếp.
      // Danh sách tên nằm trong <span class="slot-taken"> riêng để CSS ẩn nó
      // dưới 600px, nơi ô chỉ rộng khoảng 48px: chữ "Đã xếp" vẫn còn, tên thì
      // đã có đủ ở Lịch Trực Chung bên dưới.
      if (full && names.length) {
        text.innerHTML = 'Đã xếp<span class="slot-taken">: '
          + escapeHtml(names.join(', ')) + '</span>';
      } else {
        text.textContent = 'Còn trống';
      }
    }
  });
}

/** Đọc lịch tuần (bản cũ 1-tuần) nếu có. */
  function readWeekScheduleStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SCHEDULE);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  /**
   * Máy này đã có dữ liệu THỜI KỲ THÁNG chưa (tháng áp dụng, lịch tháng, kho
   * 2 tuần hoặc kho mọi tháng). Có rồi thì bảng 1 tuần kiểu cũ KHÔNG còn là
   * nguồn lịch hợp lệ: nó không mang tháng/ngày nào, và nó luôn còn nằm trên
   * máy sinh viên (bảng điều hành chép tuần đang xem vào khoá này, Cloud
   * công bố nó, còn lần kéo về không bao giờ xoá khoá đó).
   * Đọc lỗi thì coi như CÓ: thà "chưa công bố" còn hơn vẽ bảng không rõ tháng.
   */
  function hasMonthEraData() {
    try {
      return [
        STORAGE_KEYS.ACTIVE_MONTH,
        STORAGE_KEYS.MONTH_SCHEDULE,
        STORAGE_KEYS.TWO_WEEK_SCHEDULE,
        STORAGE_KEYS.ALL_MONTHS
      ].some(key => !!localStorage.getItem(key));
    } catch (e) {
      return true;
    }
  }

  /**
   * Bảng 1 tuần kiểu cũ, CHỈ khi máy chưa có chút dữ liệu tháng nào.
   *
   * D4: readMonthScheduleStore() trả null cho bản công bố lệch lịch hoặc của
   * tháng khác. Trước đây mọi chỗ đọc lịch rơi tiếp về khoá 1 tuần này, nên
   * chốt chặn bị vượt: bảng của kỳ trước hiện dưới nhãn "Tuần 1 · 30/11 –
   * 04/12/2026" kèm "đã công bố", tuần nào cũng cùng một bảng, tra cứu MSSV
   * đếm ca và hộp Đổi Ca cho gửi đề xuất trỏ vào ngày sai.
   */
  function readLegacyWeekSchedule() {
    return hasMonthEraData() ? null : readWeekScheduleStore();
  }

  /**
   * Lịch ĐÃ CÔNG BỐ của tháng đang áp dụng — MỘT CỬA cho bảng lịch trực, nhãn
   * biên tuần, tra cứu MSSV và hộp Đổi Ca, để chốt chặn D4 không bị vòng qua.
   */
  function currentPublishedSchedule() {
    return readMonthScheduleStore() || readLegacyWeekSchedule();
  }

  /** Lấy danh sách CTV từ store, không ghi đè dữ liệu đang có. */
  function loadAllStudents() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) return list;
      }
    } catch (e) {}
    // Máy chưa có danh sách -> trả mảng rỗng. KHÔNG tự sinh danh sách ở phía
    // sinh viên: danh sách 58 CTV đến từ Cloud hoặc từ CSV của quản trị viên.
    // Trước đây chỗ này rơi về 30 CTV mẫu rồi đẩy lên Cloud, ghi đè danh sách
    // thật. Đã bỏ hoàn toàn.
    return [];
  }

  // State
  let viewWeek = 1;
  // Tháng áp dụng ("năm-tháng") mà `viewWeek` được chọn cho, và người xem đã
  // tự bấm Tuần trước/Tuần sau hay chưa. Dữ liệu Cloud về sau lúc khởi tạo
  // (đổi tháng, 5 -> 4 tuần) thì tuần mở đầu phải được chọn LẠI theo hôm nay.
  let weekResolvedFor = '';
  let userSteppedWeek = false;
  let regConfig = null;
  let isRegOpen = true;
  // Lịch tháng đã được Ban Điều Hành công bố hay chưa (regConfig.publishSchedule).
  let isSchedulePublished = false;
  // Đăng ký ca rảnh và lịch đã công bố LOẠI TRỪ NHAU: công bố lịch rồi là khoá
  // chọn ca, chưa công bố thì mở đăng ký và ẩn lịch.
  let canRegisterShifts = true;
  let detectedStudent = null;
  let currentLookupStudent = null;
  let currentLookupShifts = [];
  let selectedMonth = 'current'; // 'current' (tháng đang áp dụng) | 'prev' (tháng liền trước)

  // Tra cứu MSSV = TÔ ĐỎ ca của mình ngay trên bảng lịch trực (không còn thẻ
  // CTV). `lookupMssv` là bản đã chuẩn hoá (trim + chữ thường) dùng để so
  // khớp; `lookupMssvRaw` là đúng những gì người dùng gõ, chỉ để hiển thị lại
  // (luôn đi qua escapeHtml). KHÔNG lưu vào localStorage: đây là dữ liệu tra
  // cứu nhất thời, không phải hồ sơ.
  let lookupMssv = '';
  let lookupMssvRaw = '';

  // Số ca tô đỏ ĐANG CÓ TRÊN BẢNG VỪA VẼ và số ca của cả tháng. Hai số này do
  // renderCommonSchedule() đo trên ĐÚNG bảng nó vừa in ra, không suy từ
  // `viewWeek`: với kho lưu kiểu cũ (một tuần duy nhất) thì mọi tuần đều vẽ
  // lại cùng một bảng, nên đếm theo `viewWeek` sẽ nói "0 ca" trong khi trên
  // bảng vẫn còn ô đỏ.
  let lookupViewWeekCount = 0;
  let lookupMonthCount = 0;

  // Quản lý ca rảnh từng tuần trong tháng (MONTHREG-02)
  //
  // Khung `{1 … N}` LẤY THEO THÁNG ĐANG ĐĂNG KÝ, không theo hôm nay: tháng 4
  // tuần phải giữ đúng 4 khoá (không được ghi thêm `5: []` vào hồ sơ đã lưu
  // của một kỳ 4 tuần), tháng 5 tuần phải có đủ khoá '5' từ đầu — nếu thiếu,
  // ô tick của tuần 5 sẽ nhận giá trị rồi bị lần đồng bộ sau xoá sạch.
  let currentRegWeek = 1; // 1 … N, hoặc 'all'
  let monthlyAvailableShifts = emptyMonthlyShifts();

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /**
   * Icon sprite (bước 2.8) cho các template dựng bằng chuỗi.
   * Trả '' khi js/common.js chưa nạp — nút vẫn còn đủ CHỮ nhìn thấy, nên mất
   * icon không làm mất thông tin nào.
   */
  function svIcon(name) {
    return (window.CommonUtils && typeof window.CommonUtils.icon === 'function')
      ? window.CommonUtils.icon(name)
      : '';
  }

  // DOM Elements Cache
  let elements = {};

  function cacheDOMElements() {
    elements = {
      // Form Elements
      regForm: document.getElementById('student-reg-form'),
      inputFullName: document.getElementById('input-fullname'),
      inputStudentId: document.getElementById('input-studentid'),
      inputPhone: document.getElementById('input-phone'),
      // Duplicate MSSV Alert Elements
      matrixCheckboxes: document.querySelectorAll('.slot-checkbox'),
      slotToggles: document.querySelectorAll('.slot-toggle'),
      selectedCountDisplay: document.getElementById('selected-shift-count'),
      btnSubmit: document.getElementById('btn-submit-reg'),

      // Gate Locking Elements (Task 1)
      matrixGateNotice: document.getElementById('matrix-gate-notice'),
      studentMatrixArea: document.getElementById('student-matrix-area'),

      // Clear Shift Buttons (Task 3)
      btnClearCurrentWeek: document.getElementById('btn-clear-current-week'),
      btnClearAllShifts: document.getElementById('btn-clear-all-shifts'),

      regTitleMonth: document.getElementById('reg-month-title'),
      regMatrixMonthLabel: document.getElementById('reg-matrix-month-label'),

      // Monthly Registration Tab & Toolbar Elements
      regWeekTabs: document.querySelectorAll('#reg-week-tabs .month-week-tab'),
      currentWeekLabel: document.getElementById('current-week-label'),
      btnQuickCopyAll: document.getElementById('btn-quick-copy-all'),
      monthOverviewContainer: document.getElementById('month-overview-container'),
      dateBadges: {
        T2: document.getElementById('date-badge-T2'),
        T3: document.getElementById('date-badge-T3'),
        T4: document.getElementById('date-badge-T4'),
        T5: document.getElementById('date-badge-T5'),
        T6: document.getElementById('date-badge-T6')
      },
      // Huy hiệu số ca trên từng tab tuần: lấy đủ cả tuần 5 (tháng 5 tuần).
      // Tab nào không có trong tháng thì bị ẩn ở syncRegWeekTabs(), nhưng vẫn
      // được cache ở đây để không phải truy vấn DOM lại khi đổi tháng.
      badgeWeekCounts: {
        1: document.getElementById('badge-week-count-1'),
        2: document.getElementById('badge-week-count-2'),
        3: document.getElementById('badge-week-count-3'),
        4: document.getElementById('badge-week-count-4'),
        5: document.getElementById('badge-week-count-5'),
        all: document.getElementById('badge-week-count-all')
      },

      // Registration Window & Locked State Elements
      regStatusBanner: document.getElementById('student-reg-status-banner'),
      regStatusIcon: document.getElementById('student-reg-status-icon'),
      regStatusTitle: document.getElementById('student-reg-status-title'),
      regStatusDesc: document.getElementById('student-reg-status-desc'),
      regCountdown: document.getElementById('student-reg-countdown'),
      regCountdownTime: document.getElementById('student-reg-countdown-time'),
      matrixLockedNotice: document.getElementById('matrix-locked-notice'),
      shiftMatrixContainer: document.getElementById('shift-matrix-container'),
      matrixQuickToolbar: document.getElementById('matrix-quick-toolbar'),

      // MSSV Status Elements
      mssvLiveTag: document.getElementById('mssv-live-tag'),
      mssvInputHint: document.getElementById('mssv-input-hint'),

      // Quick Selection Buttons
      btnQuickMorning: document.getElementById('btn-quick-morning'),
      btnQuickAfternoon: document.getElementById('btn-quick-afternoon'),
      btnQuickAll: document.getElementById('btn-quick-all'),
      btnQuickClear: document.getElementById('btn-quick-clear'),

      // Điều hướng tuần của lịch trực đã công bố: Tuần trước / hiện tại / sau
      btnWeekPrev: document.getElementById('btn-student-week-prev'),
      btnWeekToday: document.getElementById('btn-student-week-today'),
      btnWeekNext: document.getElementById('btn-student-week-next'),
      weekLabel: document.getElementById('student-week-label'),

      // Banners & Notifications
      regSuccessAlert: document.getElementById('reg-success-alert'),
      regSuccessText: document.getElementById('reg-success-text'),

      // Timetable Display
      timetableGrid: document.getElementById('student-timetable-grid'),
      agendaMobile: document.getElementById('student-agenda-mobile'),
      scheduleUpdateTime: document.getElementById('schedule-update-time'),
      scheduleStatusBanner: document.getElementById('schedule-status-banner'),

      // Hàng tra cứu MSSV (nằm trong thẻ lịch trực, dưới bộ chọn tháng)
      inputLookupMssv: document.getElementById('input-lookup-mssv'),
      btnLookup: document.getElementById('btn-lookup'),
      btnLookupClear: document.getElementById('btn-lookup-clear'),
      lookupResult: document.getElementById('lookup-result'),
      lookupRow: document.getElementById('student-lookup-row'),

      // Swap Request Modal Elements (Task 26)
      modalSwap: document.getElementById('modal-student-swap'),
      formSwap: document.getElementById('form-swap-request'),
      btnCloseSwap: document.getElementById('btn-close-swap-modal'),
      btnCancelSwap: document.getElementById('btn-cancel-swap-modal'),
      inputSwapType: document.getElementById('input-swap-type'),
      typeOptSwap: document.getElementById('type-opt-swap'),
      typeOptCover: document.getElementById('type-opt-cover'),
      selectMyShift: document.getElementById('select-my-shift'),
      selectTargetStudent: document.getElementById('select-target-student'),
      inputSwapReason: document.getElementById('input-swap-reason'),
      swapTargetHint: document.getElementById('swap-target-hint'),
      inputSwapSenderMssv: document.getElementById('input-swap-sender-mssv'),
      btnSwapLoadShifts: document.getElementById('btn-swap-load-shifts'),
      swapSenderStatusMsg: document.getElementById('swap-sender-status-msg'),
      swapSenderRoleBadge: document.getElementById('swap-sender-role-badge'),
      swapMyHistorySection: document.getElementById('swap-my-history-section'),
      swapMyHistoryList: document.getElementById('swap-my-history-list'),

      // Sections & Visibility Containers
      sectionRegistration: document.getElementById('section-student-registration'),
      sectionTimetable: document.getElementById('section-student-timetable'),
      schedulePendingNotice: document.getElementById('student-schedule-pending-notice'),
      swapCallout: document.getElementById('section-student-swap-callout') || document.querySelector('.swap-action-callout'),

      // Toast Container
      toastContainer: document.getElementById('toast-container')
    };
  }

  /**
   * Đảm bảo danh sách 30 CTV HCM-UTE luôn được nạp sẵn vào LocalStorage
   * và tự động đồng bộ lên Đám Mây (Cloud Sync) cho mọi máy tính.
   */
  function ensureOfficialStudentsLoaded() {
    let students = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
      if (raw) students = JSON.parse(raw);
    } catch (e) {
      students = [];
    }

    if (Array.isArray(students) && students.length > 0) {
      // Đã có dữ liệu trong hệ thống -> GIỮ NGUYÊN 100%, TUYỆT ĐỐI KHÔNG GHI ĐÈ!
      return students;
    }

    // KHÔNG còn danh sách mẫu trong mã nguồn (js/roster.js = rỗng): danh sách 58
    // CTV thật do quản trị viên nạp từ CSV và lưu trên Cloud.
    //
    // Trước đây chỗ này tự nạp 30 CTV mẫu rồi ĐẨY LÊN CLOUD. Hậu quả đã xảy ra
    // thật: người mở Cổng Sinh Viên trên máy chưa có danh sách sẽ ghi đè 58 CTV
    // trên Firebase bằng 30 người mẫu — và danh sách mẫu còn mang ca rảnh nạp
    // sẵn, nên còn tệ hơn nữa.
    //
    // Nay: máy trống thì để trống. Danh sách phải đến từ Cloud hoặc từ CSV của
    // quản trị viên — không có đường tự sinh ra danh sách nào ở phía sinh viên.
    return students;
  }

  /** Số ca đã chọn của từng tuần 1…N, theo đúng số tuần của tháng đang mở. */
  function weekShiftCounts() {
    return regWeekNumbers().map(w => (monthlyAvailableShifts[w] || []).length);
  }

  /** "T1: 3 • T2: 0 • … • TN: 2" — số cột bằng đúng số tuần của tháng. */
  function weekBreakdownText(counts) {
    return counts.map((c, idx) => `T${idx + 1}: ${c}`).join(' • ');
  }

  function updateIdentityCardShiftsSummary() {
    const cardShifts = document.getElementById('card-student-shifts-summary');
    if (!cardShifts) return;
    const counts = weekShiftCounts();
    const total = counts.reduce((sum, c) => sum + c, 0);
    cardShifts.textContent = `${total} ca đã chọn (${weekBreakdownText(counts)})`;
  }

  /**
   * Cập nhật trạng thái Khóa / Mở Khóa Ma Trận khi nhập MSSV
   */
  function updateMatrixGateState() {
    handleMssvAutoDetect();
  }

  /**
   * Đồng bộ mọi nhãn ngày tháng trên giao diện theo tháng đang áp dụng.
   * Loại bỏ hoàn toàn việc hiển thị tháng tĩnh viết cứng trong index.html.
   */
  function syncMonthLabelsUI() {
    const curM = getActiveMonth();
    const curLabel = formatMonthLabel(curM.month, curM.year);
    const weeks = getCurrentMonthWeeksConfig();

    // Tiêu đề card đăng ký ca rảnh
    if (elements.regTitleMonth) {
      elements.regTitleMonth.textContent = `Đăng Ký Ca Rảnh Trọn Tháng (${curLabel})`;
    }
    if (elements.regMatrixMonthLabel) {
      elements.regMatrixMonthLabel.textContent = `Ca trực ${curLabel}`;
    }

    // Ngày trên từng tab tuần + ngày trên từng cột ma trận
    weeks.forEach((w, idx) => {
      const tabDates = document.querySelector(`#reg-week-tabs .month-week-tab[data-week="${w.weekNumber}"] .tab-week-dates`);
      if (tabDates) tabDates.textContent = w.dateRange;
      if (idx === 0 && elements.currentWeekLabel) {
        elements.currentWeekLabel.innerHTML = `📍 Đang chọn ca cho: <strong>${escapeHtml(w.name)} (${escapeHtml(w.fullRange)})</strong>`;
      }
    });

    syncRegWeekTabs(weeks.length);
  }

  /**
   * Thanh tab tuần phải có ĐÚNG N thẻ tuần của tháng đang mở (4 hoặc 5).
   *
   * Thẻ ngoài phạm vi bị ẨN BẰNG `hidden` (không phải chỉ `display:none` qua
   * style inline): `hidden` đưa thẻ ra khỏi CẢ chuỗi Tab của bàn phím LẪN cây
   * trợ năng, nên nó không còn là một tab "có thật" mà trình đọc màn hình đếm
   * vào nhóm. Danh sách điều hướng bàn phím cũng lọc theo đúng tập này.
   *
   * @param {number} totalWeeks Số tuần N của tháng đang mở đăng ký.
   */
  function syncRegWeekTabs(totalWeeks) {
    const n = (totalWeeks >= 1 && totalWeeks <= 6) ? totalWeeks : regWeekCount();
    const tabs = document.getElementById('reg-week-tabs');
    if (tabs) tabs.setAttribute('data-week-count', String(n));

    elements.regWeekTabs?.forEach(tab => {
      const raw = tab.getAttribute('data-week');
      if (raw === 'all') {
        const dates = tab.querySelector('.tab-week-dates');
        if (dates) dates.textContent = `Toàn bộ ${n} tuần`;
        return;
      }
      const w = parseInt(raw, 10) || 0;
      const outOfMonth = w < 1 || w > n;
      tab.hidden = outOfMonth;
      if (outOfMonth) {
        tab.setAttribute('tabindex', '-1');
        // Huy hiệu của tuần ngoài tháng phải im lặng: updateSelectedCount chỉ
        // ghi N huy hiệu đầu, nên "2 ca" của tuần 5 cũ sẽ nằm lại trong DOM.
        const badge = tab.querySelector('.tab-week-count');
        if (badge) badge.textContent = '';
      }
    });

    // Tuần đang chọn vừa biến mất khỏi tháng (đổi tháng 5 -> 4 tuần): phải
    // kéo người dùng về một tuần có thật, nếu không ma trận đứng im ở một
    // tuần không tồn tại.
    const active = parseInt(currentRegWeek, 10);
    if (active >= 1 && active > n) switchRegWeek(n);

    // Số tuần N vừa đổi ngay giữa phiên (Admin chuyển kỳ ở tab khác): bỏ các
    // tuần KHÔNG CÒN trong tháng khỏi bộ nhớ rồi vẽ lại bộ đếm. Thiếu bước
    // này, trang vẫn khoe "T5: 2" và "2 ca đã chọn / tháng" cho những ca mà
    // nút Gửi không bao giờ gửi đi (processStudentRegistration chỉ lưu 1…N) —
    // con số trên màn hình nói nhiều hơn bản ghi thật.
    Object.keys(monthlyAvailableShifts).forEach(key => {
      const w = parseInt(key, 10);
      if (!(w >= 1) || w > n) delete monthlyAvailableShifts[key];
    });
    for (let w = 1; w <= n; w++) {
      if (!Array.isArray(monthlyAvailableShifts[w])) monthlyAvailableShifts[w] = [];
    }
    updateSelectedCount();
  }

  /** Các tab tuần ĐANG HIỂN THỊ (dùng cho điều hướng bàn phím ARIA Tabs). */
  function visibleRegWeekTabs() {
    return Array.from(elements.regWeekTabs || []).filter(tab => !tab.hidden);
  }

  function initStudentPortal() {
    cacheDOMElements();
    ensureOfficialStudentsLoaded();
    initThemeToggle();
    evaluateRegistrationWindow();
    syncMonthLabelsUI();
    bindEvents();
    switchRegWeek(1);
    updateSelectedCount();
    updateMatrixGateState();
    // Lịch trực mở sẵn ở tuần chứa hôm nay (không còn mặc định "Tuần 1").
    initTimetableWeekSelection();
    renderCommonSchedule();
    paintSlotAvailability();
    initEventBoard();

    // Cập nhật trạng thái đếm ngược thời gian mở cổng mỗi 30 giây
    setInterval(evaluateRegistrationWindow, 30000);

    // Đồng bộ chéo tab: khi Admin (tab khác) cập nhật dữ liệu
    window.addEventListener('storage', (e) => {
      if (!e.key) return;
      if (e.key === STORAGE_KEYS.SCHEDULE
        || e.key === STORAGE_KEYS.TWO_WEEK_SCHEDULE
        || e.key === STORAGE_KEYS.MONTH_SCHEDULE
        || e.key === STORAGE_KEYS.ALL_MONTHS
        || e.key === STORAGE_KEYS.ACTIVE_MONTH
        || e.key === STORAGE_KEYS.STUDENTS) {
        syncMonthLabelsUI();
        reResolveTimetableWeekIfStale();
        renderCommonSchedule();
        paintSlotAvailability();
        // Dữ liệu lịch vừa đổi: tính lại danh sách ca của MSSV ĐANG TÔ ĐỎ.
        refreshLookupAfterDataChange();
        showToast('Lịch trực vừa được Admin cập nhật thời gian thực!', 'info');
      } else if (e.key === STORAGE_KEYS.REG_CONFIG) {
        evaluateRegistrationWindow();
        showToast('Admin vừa thay đổi thời gian mở cổng đăng ký!', 'info');
      }
    });

    // Cloud Sync kéo dữ liệu mới về: bắt buộc cập nhật giao diện nếu có thay đổi.
    // (Sự kiện storage thuần không mang .key nên không dùng được cho nhánh này.)
    window.addEventListener('ts:data-changed', (e) => {
      const keys = (e.detail && Array.isArray(e.detail.keys)) ? e.detail.keys : [];
      const touched = (key) => !keys.length || keys.includes(key);
      if (touched(STORAGE_KEYS.ACTIVE_MONTH) || touched(STORAGE_KEYS.MONTH_SCHEDULE)
        || touched(STORAGE_KEYS.ALL_MONTHS) || touched(STORAGE_KEYS.SCHEDULE)
        || touched(STORAGE_KEYS.TWO_WEEK_SCHEDULE) || touched(STORAGE_KEYS.STUDENTS)) {
        syncMonthLabelsUI();
        switchRegWeek(currentRegWeek);
        reResolveTimetableWeekIfStale();
        renderCommonSchedule();
        refreshLookupAfterDataChange();
      }
      if (touched(STORAGE_KEYS.STUDENTS)) {
        // Dữ liệu công khai vừa tải xong: mở khoá ma trận nếu sinh viên đã gõ MSSV.
        handleMssvAutoDetect();
      }
      if (touched(STORAGE_KEYS.REG_CONFIG)) evaluateRegistrationWindow();
      if (touched(STORAGE_KEYS.SWAP_REQUESTS) && elements.swapModal?.classList.contains('active')) {
        openSwapModal(null, null, currentLookupStudent?.studentId || null);
      }
    });

    // Cảnh báo đầy dung lượng lưu trữ
    window.addEventListener('ts:storage-full', (e) => {
      const msg = (e.detail && e.detail.message) || 'Bộ nhớ trình duyệt đã đầy!';
      showToast('⚠️ ' + msg, 'error', 8000);
    });
  }

  function bindEvents() {
    // Thanh chuyển Tab tuần (Tuần 1 - Tuần 4 & Xem Cả Tháng)
    elements.regWeekTabs?.forEach(tab => {
      tab.addEventListener('click', (e) => {
        e.preventDefault();
        const targetWeek = tab.getAttribute('data-week');
        switchRegWeek(targetWeek === 'all' ? 'all' : (parseInt(targetWeek, 10) || 1));
      });

      // Điều hướng bằng bàn phím theo chuẩn ARIA Tabs (WAI-ARIA APG):
      // ←/→ chuyển tab liền kề, Home/End về đầu/cuối. Trước đây hoàn toàn
      // không có, nên người dùng bàn phím chỉ có thể chuyển tab bằng Tab+Enter
      // và không có manh mốc trực quan nào rằng đây là nhóm chọn một.
      tab.addEventListener('keydown', (e) => {
        // CHỈ các tab đang hiển thị: tháng 4 tuần thì tab "Tuần 5" bị ẩn và
        // không được nằm trong vòng cuộn ←/→ (nếu không, người dùng bàn phím
        // nhấn phải một lần vào hư không).
        const tabs = visibleRegWeekTabs();
        const idx = tabs.indexOf(tab);
        if (idx < 0 || tabs.length === 0) return;

        let nextIdx = -1;
        switch (e.key) {
          case 'ArrowRight':
          case 'ArrowDown':  nextIdx = (idx + 1) % tabs.length; break;
          case 'ArrowLeft':
          case 'ArrowUp':    nextIdx = (idx - 1 + tabs.length) % tabs.length; break;
          case 'Home':       nextIdx = 0; break;
          case 'End':        nextIdx = tabs.length - 1; break;
          default: return;
        }

        e.preventDefault();
        const target = tabs[nextIdx];
        // Roving tabindex: tab mới chọn phải nhận tiêu điểm.
        target.focus();
        const targetWeek = target.getAttribute('data-week');
        switchRegWeek(targetWeek === 'all' ? 'all' : (parseInt(targetWeek, 10) || 1));
      });
    });

    // Checkbox Ma Trận Ca Rảnh
    elements.matrixCheckboxes?.forEach(cb => {
      cb.addEventListener('change', () => {
        handleShiftCheckboxToggle(cb);
      });
    });

    elements.slotToggles?.forEach(toggle => {
      toggle.addEventListener('click', (e) => {
        const cb = toggle.querySelector('.slot-checkbox');
        if (!cb) return;
        if (e.target !== cb) {
          e.preventDefault();
          cb.checked = !cb.checked;
          handleShiftCheckboxToggle(cb);
        }
      });
    });

    // Quick selection buttons
    // Áp dụng tuần này cho các tuần còn lại
    elements.btnQuickCopyAll?.addEventListener('click', (e) => {
      e.preventDefault();
      handleQuickCopyCurrentWeekToMonth();
    });

    // Tất cả ca Sáng cả tháng
    elements.btnQuickMorning?.addEventListener('click', (e) => {
      e.preventDefault();
      handleQuickMorningAllMonth();
    });

    // Tất cả ca Chiều cả tháng
    elements.btnQuickAfternoon?.addEventListener('click', (e) => {
      e.preventDefault();
      handleQuickAfternoonAllMonth();
    });

    // Chọn Cả Tuần (10 ca)
    elements.btnQuickAll?.addEventListener('click', (e) => {
      e.preventDefault();
      if (!isConcreteRegWeek(currentRegWeek)) {
        showToast(`Vui lòng chọn một tuần cụ thể (Tuần 1 - Tuần ${regWeekCount()}) trước.`, 'warning');
        return;
      }
      // Ô của ngày nghỉ lễ đang `disabled`: không tick, không đếm vào ca rảnh.
      let picked = 0;
      elements.matrixCheckboxes?.forEach(cb => {
        if (cb.disabled) return;
        cb.checked = true;
        picked++;
        updateCheckboxVisual(cb);
      });
      monthlyAvailableShifts[currentRegWeek] = getSelectedShiftsFromDOM();
      updateSelectedCount();
      showToast(`Đã chọn toàn bộ ${picked} ca cho Tuần ${currentRegWeek}!`, 'info');
    });

    // Xóa hết ca rảnh cả tháng
    elements.btnQuickClear?.addEventListener('click', (e) => {
      e.preventDefault();
      handleQuickClearAllMonth();
    });

    // Tự động nhận diện MSSV khi sinh viên gõ hoặc blur
    elements.inputStudentId?.addEventListener('input', () => {
      updateMatrixGateState();
      handleMssvAutoDetect();
    });
    // Sự kiện 'input' đã gọi handleMssvAutoDetect() khi gõ. Nếu 'blur' gọi lại
    // thì lần thứ hai populateStudentData() nạp đè monthlyAvailableShifts từ hồ sơ
    // đã lưu — XOÁ MẤT các ca sinh viên vừa tick.
    //
    // Lỗi này rất dễ gặp: tick xong bấm bất kỳ nút nào (Gửi Đăng Ký, chuyển tuần)
    // → ô MSSV blur → các ô tick bị nạp lại thành ca cũ.
    //
    // Nay chỉ chạy lại khi MSSV thật sự KHÁC với sinh viên đang nhận diện — tức là
    // người dùng sửa xong rồi mới blur. Không có gì đổi thì giữ nguyên lựa chọn.
    elements.inputStudentId?.addEventListener('blur', () => {
      updateMatrixGateState();
      const current = String(elements.inputStudentId?.value || '').trim();
      const detected = String(detectedStudent?.studentId || '').trim();
      if (current && current !== detected) {
        handleMssvAutoDetect();
      }
    });

    // Nút Xóa Ca Tuần Này (Task 3)
    elements.btnClearCurrentWeek?.addEventListener('click', (e) => {
      e.preventDefault();
      clearCurrentWeekShifts();
    });

    // Nút Xóa Toàn Bộ Ca Cả Tháng (Task 3)
    elements.btnClearAllShifts?.addEventListener('click', (e) => {
      e.preventDefault();
      clearAllMonthlyShifts();
    });

    // Gửi Form Đăng Ký (Hỗ trợ cả 2 nút Submit trên màn hình)
    elements.regForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      processStudentRegistration();
    });

    elements.btnSubmit?.addEventListener('click', (e) => {
      e.preventDefault();
      processStudentRegistration();
    });

    // Điều hướng tuần của lịch trực: Tuần trước / Tuần hiện tại / Tuần sau
    elements.btnWeekPrev?.addEventListener('click', () => stepTimetableWeek(-1));
    elements.btnWeekNext?.addEventListener('click', () => stepTimetableWeek(1));
    elements.btnWeekToday?.addEventListener('click', () => goToTodayWeek());

    // Tra cứu MSSV -> tô đỏ ca của mình trên bảng đang xem
    elements.btnLookup?.addEventListener('click', handleLookupMySchedule);
    elements.btnLookupClear?.addEventListener('click', () => {
      if (elements.inputLookupMssv) elements.inputLookupMssv.value = '';
      clearLookupHighlight();
      elements.inputLookupMssv?.focus();
    });
    elements.inputLookupMssv?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleLookupMySchedule();
      }
    });

    // Sự kiện Modal Đề Xuất Đổi Ca (Task 26)
    elements.btnCloseSwap?.addEventListener('click', closeSwapModal);
    elements.btnCancelSwap?.addEventListener('click', closeSwapModal);
    elements.modalSwap?.addEventListener('click', (e) => {
      if (e.target === elements.modalSwap) closeSwapModal();
    });

    elements.typeOptSwap?.addEventListener('click', () => setSwapType('swap'));
    elements.typeOptCover?.addEventListener('click', () => setSwapType('cover'));

    elements.formSwap?.addEventListener('submit', handleSwapFormSubmit);

    // Tải ca trực của người gửi đề xuất đổi ca
    elements.btnSwapLoadShifts?.addEventListener('click', () => {
      const mssv = elements.inputSwapSenderMssv ? elements.inputSwapSenderMssv.value.trim() : '';
      if (!mssv) {
        showToast('Vui lòng nhập MSSV của bạn trước khi bấm tải ca!', 'warning');
        elements.inputSwapSenderMssv?.focus();
        return;
      }
      loadStudentShiftsForSwap(mssv);
    });

    elements.inputSwapSenderMssv?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const mssv = elements.inputSwapSenderMssv ? elements.inputSwapSenderMssv.value.trim() : '';
        if (mssv) loadStudentShiftsForSwap(mssv);
      }
    });

    // Hỗ trợ phím tắt Escape để đóng nhanh modal Đổi ca (Task 3)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        if (elements.modalSwap && (elements.modalSwap.classList.contains('active') || elements.modalSwap.style.display === 'flex' || elements.modalSwap.style.display === 'block')) {
          closeSwapModal();
        }
      }
    });
  }

  // Định nghĩa DUY NHẤT nằm ở js/common.js (nạp trước file này).
  function formatVNDateTime(isoStr) {
    return window.CommonUtils.formatVNDateTime(isoStr);
  }

  function getRemainingText(targetIso) {
    return window.CommonUtils.getRemainingText(targetIso);
  }

  /**
   * Đánh giá trạng thái Cổng Đăng Ký dựa trên cấu hình Admin
   */
  function evaluateRegistrationWindow() {
    let cfg = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.REG_CONFIG);
      if (raw) cfg = JSON.parse(raw);
    } catch (err) {
      console.error(err);
    }

    if (!cfg) {
      cfg = { mode: 'always_open', startTime: '', endTime: '', closedNotice: '' };
    }
    regConfig = cfg;

    const mode = cfg.mode || 'always_open';
    const now = Date.now();
    const start = cfg.startTime ? new Date(cfg.startTime).getTime() : 0;
    const end = cfg.endTime ? new Date(cfg.endTime).getTime() : 0;

    let open = true;
    let title = 'Cổng Đăng Ký Ca Trực Đang Mở';
    let desc = 'Sinh viên vui lòng chọn các ca rảnh trong tuần và nhấn Gửi Đăng Ký.';
    let icon = 'check-circle';
    let bannerClass = 'open';
    let showCountdown = false;
    let countdownText = '';

    if (mode === 'always_open') {
      open = true;
      icon = 'check-circle';
      title = 'Cổng Đăng Ký Ca Trực Đang Mở (Tự Do)';
      desc = 'Hệ thống đang mở nhận đăng ký ca rảnh từ Thứ 2 đến Thứ 6. Bạn có thể đăng ký hoặc cập nhật bất kỳ lúc nào.';
      bannerClass = 'open';
    } else if (mode === 'closed') {
      open = false;
      icon = 'lock';
      title = 'Cổng Đăng Ký Ca Trực Hiện Đang Đóng';
      desc = escapeHtml(cfg.closedNotice) || 'Cổng đăng ký tạm khóa để ban điều hành chốt danh sách xếp lịch.';
      bannerClass = 'closed';
    } else if (mode === 'time_window') {
      if (start && now < start) {
        open = false;
        icon = 'clock';
        title = 'Cổng Đăng Ký Chưa Đến Giờ Mở';
        desc = `Thời gian mở đăng ký bắt đầu từ: <strong>${formatVNDateTime(cfg.startTime)}</strong>. Bạn vẫn có thể xem lịch phân công bên dưới.`;
        bannerClass = 'scheduled';
      } else if (end && now > end) {
        open = false;
        icon = 'lock';
        title = 'Cổng Đăng Ký Đã Hết Hạn';
        desc = escapeHtml(cfg.closedNotice) || `Thời hạn đăng ký đã kết thúc lúc ${formatVNDateTime(cfg.endTime)}. Ban điều hành đã khóa tiếp nhận ca mới.`;
        bannerClass = 'closed';
      } else {
        open = true;
        icon = 'check-circle';
        title = 'Cổng Đăng Ký Ca Trực Đang Mở';
        desc = `Thời hạn nhận đăng ký đến <strong>${formatVNDateTime(cfg.endTime)}</strong>. Hãy nhanh chóng chọn ca rảnh của bạn!`;
        bannerClass = 'open';
        showCountdown = true;
        countdownText = getRemainingText(cfg.endTime);
      }
    }

    isRegOpen = open;

    // ------------------------------------------------------------------
    // CÔNG BỐ LỊCH <-> ĐĂNG KÝ CA RẢNH LÀ HAI TRẠNG THÁI LOẠI TRỪ NHAU
    //
    // Trước đây cổng mở + đã công bố lịch thì BỘ ĐÔI cùng hiện: sinh viên vẫn
    // sửa được ca rảnh sau khi lịch đã chốt, làm lệch bảng phân công đã dán.
    // Nay công bố lịch là khoá chọn ca; muốn đổi thì dùng mục Đổi Ca.
    // ------------------------------------------------------------------
    isSchedulePublished = cfg.publishSchedule === true;
    canRegisterShifts = open && !isSchedulePublished;

    if (open && isSchedulePublished) {
      const publishedMonth = getActiveMonth();
      icon = 'lock';
      title = 'Lịch Trực Đã Công Bố — Đăng Ký Ca Rảnh Đã Khoá';
      desc = `Lịch <strong>${escapeHtml(formatMonthLabel(publishedMonth.month, publishedMonth.year))}</strong>`
        + ' đã công bố nên phần chọn ca rảnh đã khoá. Bạn hãy tra cứu ca trực của mình bên dưới.'
        + ' <strong>Cần đổi ca? Dùng mục Đổi ca.</strong>';
      bannerClass = 'closed';
      showCountdown = false;
      countdownText = '';
    }

    // Cập nhật giao diện Banner Trạng Thái
    if (elements.regStatusBanner) {
      elements.regStatusBanner.className = `reg-status-banner ${bannerClass}`;
    }
    if (elements.regStatusIcon) {
      // `icon` giờ là TÊN symbol trong sprite (#i-*), không còn là emoji: emoji
      // đổi hình theo hệ điều hành và không nhận màu của container trạng thái.
      elements.regStatusIcon.innerHTML = window.CommonUtils && window.CommonUtils.icon
        ? window.CommonUtils.icon(icon)
        : '';
    }
    if (elements.regStatusTitle) elements.regStatusTitle.innerHTML = title;
    if (elements.regStatusDesc) elements.regStatusDesc.innerHTML = desc;

    if (elements.regCountdown) {
      if (showCountdown && countdownText) {
        elements.regCountdown.style.display = 'inline-flex';
        if (elements.regCountdownTime) elements.regCountdownTime.textContent = countdownText;
      } else {
        elements.regCountdown.style.display = 'none';
      }
    }

    // Khóa hoặc Mở ma trận chọn ca rảnh (khoá cả khi lịch đã công bố)
    if (elements.shiftMatrixContainer) {
      if (canRegisterShifts) {
        elements.shiftMatrixContainer.classList.remove('matrix-container-locked');
      } else {
        elements.shiftMatrixContainer.classList.add('matrix-container-locked');
      }
    }

    if (elements.matrixLockedNotice) {
      elements.matrixLockedNotice.style.display = canRegisterShifts ? 'none' : 'flex';
      if (!canRegisterShifts) {
        elements.matrixLockedNotice.innerHTML = isSchedulePublished
          ? '<span>🔒 <strong>Lịch trực đã được công bố nên phần chọn ca rảnh đã khoá.</strong> Bạn hãy nhập MSSV ở ô Tra Cứu trong bảng lịch trực bên dưới để tô đỏ ca của mình. Cần đổi ca? Dùng mục Đổi ca.</span>'
          : '<span>🔒 <strong>Cổng đăng ký hiện đang đóng.</strong> Chức năng chọn ca trực đang tạm khóa. Bạn vẫn có thể nhập MSSV ở trên để xem lại các ca bạn đã chọn trước đó.</span>';
      }
    }

    if (elements.matrixQuickToolbar) {
      elements.matrixQuickToolbar.style.opacity = canRegisterShifts ? '1' : '0.5';
      elements.matrixQuickToolbar.style.pointerEvents = canRegisterShifts ? 'auto' : 'none';
    }

    // Vô hiệu hoá từng ô chọn ca để không sửa được bằng bàn phím khi đã khoá.
    //
    // Hàm này còn chạy lại mỗi 30 giây (setInterval) và mỗi lần Admin đổi cấu
    // hình: nếu chỉ gán `!canRegisterShifts` thì ô của NGÀY NGHỈ LỄ được mở
    // lại sau lần chạy kế tiếp, dù trên màn hình nó vẫn ghi "Nghỉ lễ".
    const closedNow = closedShiftIdsOfRegWeek(currentRegWeek);
    elements.matrixCheckboxes?.forEach(cb => {
      cb.disabled = !canRegisterShifts || closedNow.indexOf(cb.value) >= 0;
    });

    // Cập nhật nhãn nút Submit nếu cổng đóng
    updateSubmitButtonState();

    // Cập nhật ẩn/hiện các phân hệ theo trạng thái cổng và quyền Admin
    updatePortalViewVisibility();
  }

  /**
   * Điều chỉnh hiển thị các phân hệ trên Cổng Sinh Viên theo yêu cầu:
   * 1. Nếu cổng ĐÃ KHÓA: Khóa toàn bộ và ẩn form đăng ký, chỉ để lại ca trực tuần và tìm kiếm ca trực bằng MSSV.
   * 2. Nếu cổng CÒN MỞ và CHƯA CÔNG BỐ LỊCH: Form đăng ký hiển thị, ẩn lịch trực đi.
   * 3. Nếu cổng CÒN MỞ nhưng ĐÃ CÔNG BỐ LỊCH: Khoá chọn ca (ẩn form) và hiện lịch + tra cứu.
   *    Hai trạng thái loại trừ nhau nên sinh viên không sửa được ca rảnh sau khi lịch đã chốt.
   * 4. Chức năng Đổi ca trực: Luôn giữ nguyên ở mọi trạng thái.
   */
  function updatePortalViewVisibility() {
    if (!isRegOpen) {
      // 1. CỔNG ĐÃ KHÓA:
      // Khóa toàn bộ và ẩn form đăng ký
      if (elements.sectionRegistration) {
        elements.sectionRegistration.style.display = 'none';
      }
      // Chỉ để lại ca trực tuần và tìm kiếm ca trực bằng MSSV
      if (elements.sectionTimetable) {
        elements.sectionTimetable.style.display = 'block';
      }
      setLookupRowVisible(true);
      if (elements.schedulePendingNotice) {
        elements.schedulePendingNotice.style.display = 'none';
      }
    } else if (isSchedulePublished) {
      // 2. CỔNG MỞ NHƯNG LỊCH ĐÃ CÔNG BỐ -> KHOÁ ĐĂNG KÝ CA RẢNH:
      // Ẩn form chọn ca, chỉ còn lịch trực + tra cứu MSSV (và Đổi ca bên dưới).
      if (elements.sectionRegistration) {
        elements.sectionRegistration.style.display = 'none';
      }
      if (elements.sectionTimetable) elements.sectionTimetable.style.display = 'block';
      setLookupRowVisible(true);
      if (elements.schedulePendingNotice) elements.schedulePendingNotice.style.display = 'none';
    } else {
      // 3. CỔNG CÒN MỞ VÀ CHƯA CÔNG BỐ LỊCH:
      // Form đăng ký hiển thị để sinh viên điền thông tin và chọn ca rảnh;
      // lịch trực bị ẩn cho tới khi Ban Điều Hành công bố.
      if (elements.sectionRegistration) {
        elements.sectionRegistration.style.display = 'block';
      }
      if (elements.sectionTimetable) elements.sectionTimetable.style.display = 'none';
      setLookupRowVisible(false);
      if (elements.schedulePendingNotice) elements.schedulePendingNotice.style.display = 'block';
    }

    // 3. ĐỔI CA TRỰC THÌ GIỮ NGUYÊN (luôn hiển thị)
    if (elements.swapCallout) {
      elements.swapCallout.style.display = 'flex';
    }
  }

  /**
   * Bật/tắt hàng tra cứu MSSV theo đúng trạng thái của bảng lịch trực.
   *
   * Hàng này nằm TRONG thẻ lịch trực nên khi cả thẻ bị ẩn (cổng đang mở, lịch
   * chưa công bố — xem #student-schedule-pending-notice) thì nó cũng mất theo.
   * Vẫn tắt tường minh để không còn đường nào tra cứu được khi lịch chưa công
   * bố, và để tắt luôn phần tô đỏ đang treo từ lần tra cứu trước.
   */
  function setLookupRowVisible(visible) {
    if (elements.lookupRow) {
      elements.lookupRow.style.display = visible ? 'flex' : 'none';
    }
    if (!visible) clearLookupHighlight({ silent: true });
  }

  function updateSubmitButtonState() {
    if (!elements.btnSubmit) return;

    // Icon lấy từ sprite dùng chung thay cho emoji: emoji không nhận màu
    // on-primary của nút và mỗi hệ điều hành vẽ một kiểu.
    const icon = (name) => (window.CommonUtils && window.CommonUtils.icon)
      ? window.CommonUtils.icon(name)
      : '';

    if (!canRegisterShifts) {
      elements.btnSubmit.disabled = true;
      // Dáng "vô hiệu hoá" do công thức nút M3 lo (nền surface-c-high, chữ
      // on-surface-variant): opacity 0,6 kéo tương phản chữ xuống dưới ngưỡng.
      elements.btnSubmit.style.opacity = '';
      elements.btnSubmit.style.cursor = '';
      elements.btnSubmit.innerHTML = isRegOpen && isSchedulePublished
        ? icon('lock') + '<span>Lịch Đã Công Bố — Đã Khoá Đăng Ký</span>'
        : icon('lock') + '<span>Cổng Đăng Ký Đang Đóng</span>';
    } else {
      elements.btnSubmit.disabled = false;
      elements.btnSubmit.style.opacity = '';
      elements.btnSubmit.style.cursor = '';

      elements.btnSubmit.innerHTML = detectedStudent
        ? icon('send') + '<span>Cập Nhật Ca Trực &amp; Thông Tin</span>'
        : icon('send') + '<span>Gửi Đăng Ký Ca Trực</span>';
    }
  }

  /**
   * Tự động nhận diện MSSV: kiểm tra xem đã từng đăng ký ca rảnh trước đó chưa
   */
  function handleMssvAutoDetect() {
    const rawInput = elements.inputStudentId ? elements.inputStudentId.value.trim() : '';

    const identityCard = document.getElementById('student-identity-card');
    const invalidNotice = document.getElementById('student-invalid-mssv-notice');
    const cardName = document.getElementById('card-student-name');
    const cardMssv = document.getElementById('card-student-mssv');
    const cardMajor = document.getElementById('card-student-major');

    // Khi ô nhập trống hoặc chỉ có 1-2 ký tự: Khóa ma trận và hiển thị hướng dẫn
    if (!rawInput || rawInput.length < 2) {
      clearDetectedStudentState(true);
      if (identityCard) identityCard.style.display = 'none';
      if (invalidNotice) invalidNotice.style.display = 'none';
      if (elements.matrixGateNotice) {
        elements.matrixGateNotice.style.display = 'flex';
        elements.matrixGateNotice.innerHTML = '<span>🔒 Vui lòng nhập Mã Số Sinh Viên (MSSV) của bạn ở trên để bắt đầu chọn ca rảnh.</span>';
      }
      if (elements.studentMatrixArea) {
        elements.studentMatrixArea.classList.add('matrix-locked-state');
      }
      setMssvFieldState(null);
      updateRegStepState();
      return;
    }

    // Luôn lấy từ danh sách 30 CTV HCM-UTE đã nạp sẵn
    const students = ensureOfficialStudentsLoaded();
    const matched = students.find(s => s.studentId && s.studentId.toLowerCase() === rawInput.toLowerCase());

    if (matched) {
      // 1. NHẬP ĐÚNG MSSV TRONG DANH SÁCH 30 CTV
      detectedStudent = matched;

      // Ẩn cảnh báo lỗi, ẩn matrix-gate-notice, mở khóa bảng ca rảnh
      if (invalidNotice) invalidNotice.style.display = 'none';
      if (elements.matrixGateNotice) elements.matrixGateNotice.style.display = 'none';
      if (elements.studentMatrixArea) elements.studentMatrixArea.classList.remove('matrix-locked-state');

      // Viền "đã nhận diện" cho ô nhập (trạng thái đọc từ token, không hex).
      setMssvFieldState('valid');

      // D13 (WCAG 3.3.7 — Redundant entry): MSSV đã nhập một lần thì hai ô còn
      // lại của trang tự có sẵn. Chỉ điền khi ô kia đang TRỐNG, để không ghi đè
      // mã mà sinh viên cố ý gõ khác (tra cứu hộ bạn).
      if (elements.inputLookupMssv && !elements.inputLookupMssv.value.trim()) {
        elements.inputLookupMssv.value = matched.studentId;
      }
      if (elements.inputSwapSenderMssv && !elements.inputSwapSenderMssv.value.trim()) {
        elements.inputSwapSenderMssv.value = matched.studentId;
      }

      // Nạp dữ liệu ca rảnh của sinh viên
      populateStudentData(matched);

      // Hiển thị Thẻ Định Danh Sinh Viên (Họ và tên, MSSV, Ca trực của tháng)
      if (identityCard) {
        identityCard.style.display = 'flex';
        if (cardName) cardName.textContent = matched.fullName || ('Sinh viên ' + matched.studentId);
        if (cardMssv) cardMssv.textContent = matched.studentId;
        if (cardMajor) {
          const detail = [matched.faculty, matched.major].filter(Boolean).join(' - ');
          cardMajor.textContent = detail ? `• ${detail}` : '';
        }
      }
      updateIdentityCardShiftsSummary();
      updateSubmitButtonState();
    } else {
      // 2. NHẬP SAI MSSV (Không có trong danh sách 30 CTV đã nạp sẵn)
      detectedStudent = null;
      if (identityCard) identityCard.style.display = 'none';

      // Khóa bảng chọn ca rảnh
      if (elements.studentMatrixArea) {
        elements.studentMatrixArea.classList.add('matrix-locked-state');
      }

      // Khi sinh viên đã gõ từ 6 ký tự trở lên -> Báo lỗi rõ ràng
      if (rawInput.length >= 6) {
        if (invalidNotice) invalidNotice.style.display = 'block';
        if (elements.matrixGateNotice) {
          elements.matrixGateNotice.style.display = 'flex';
          elements.matrixGateNotice.innerHTML = '<span>⚠️ <strong>Mã số sinh viên không tồn tại:</strong> Vui lòng kiểm tra lại MSSV trong danh sách Ban Tư Vấn Tuyển Sinh HCM-UTE!</span>';
        }
        setMssvFieldState('invalid');
      } else {
        if (invalidNotice) invalidNotice.style.display = 'none';
        if (elements.matrixGateNotice) {
          elements.matrixGateNotice.style.display = 'flex';
          elements.matrixGateNotice.innerHTML = '<span>🔒 Đang nhập MSSV… Bảng chọn ca sẽ mở khóa khi nhập đúng MSSV của bạn.</span>';
        }
        setMssvFieldState(null);
      }

      monthlyAvailableShifts = emptyMonthlyShifts();
      syncCheckboxesWithActiveWeek();
      updateSelectedCount();
      updateSubmitButtonState();
    }

    updateRegStepState();
  }

  /**
   * Trạng thái của ô nhập MSSV: 'valid' | 'invalid' | null.
   *
   * Trước bước S2 hàm này là bốn dòng gán thẳng `style.borderColor = '#10b981'`
   * / `'#ef4444'` — hai mã màu đó không có bản chế độ tối, và `aria-invalid`
   * thì không ai đặt, nên trình đọc màn hình chỉ nghe thấy một ô nhập bình
   * thường trong khi màn hình đang báo đỏ.
   */
  function setMssvFieldState(state) {
    const input = elements.inputStudentId;
    if (!input) return;
    input.classList.toggle('is-valid', state === 'valid');
    input.classList.toggle('is-invalid', state === 'invalid');
    if (state === 'invalid') {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'student-invalid-mssv-notice mssv-input-hint');
    } else {
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', 'mssv-input-hint');
    }
  }

  /**
   * Thanh bước "1 Nhập MSSV · 2 Tick ca rảnh · 3 Gửi đăng ký" (B2).
   *
   * Thẻ đăng ký mang data-sv-step = 1 | 2 | 3 | done; CSS tô bước đã xong và
   * bước đang làm theo giá trị đó, còn aria-current="step" cho trình đọc màn
   * hình biết đang ở bước nào. Trước S2 ba bước luôn trông giống hệt nhau nên
   * chúng chỉ là chữ trang trí.
   */
  function updateRegStepState(forceStep) {
    const card = document.querySelector('.student-reg-card');
    if (!card) return;

    let step = forceStep;
    if (!step) {
      const total = weekShiftCounts().reduce((sum, c) => sum + c, 0);
      if (!detectedStudent) step = '1';
      else if (total === 0) step = '2';
      else step = '3';
    }
    card.setAttribute('data-sv-step', step);

    const order = { '1': 1, '2': 2, '3': 3, done: 4 };
    const current = order[step] || 1;
    card.querySelectorAll('.sv-header-step').forEach((li, idx) => {
      const pos = idx + 1;
      li.classList.toggle('is-done', pos < current);
      li.classList.toggle('is-now', pos === current);
      if (pos === current && step !== 'done') li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
  }

  function populateStudentData(student) {
    if (elements.inputFullName && student.fullName) {
      elements.inputFullName.value = student.fullName;
    }

    // KHÔNG điền SĐT: trang sinh viên không được nhận PII từ nhánh công khai.
    if (elements.inputPhone) {
      elements.inputPhone.value = '';
    }

    // Nạp lại ca rảnh theo từng tuần (monthlyAvailableShifts).
    //
    // Khung đọc về là {1 … N} CỦA THÁNG ĐANG MỞ: hồ sơ đã lưu không mang mốc
    // tháng nào, nên một khoá '5' còn sót của kỳ 5 tuần trước KHÔNG được mang
    // sang một tháng 4 tuần (sẽ thành ca rảnh mà sinh viên chưa bao giờ chọn
    // cho tháng này). Ngược lại, tháng 5 tuần đọc đủ cả khoá '5'.
    const shape = emptyMonthlyShifts();
    const weekNums = regWeekNumbers();
    if (student.monthlyAvailableShifts && typeof student.monthlyAvailableShifts === 'object') {
      weekNums.forEach(w => {
        const list = student.monthlyAvailableShifts[w];
        shape[w] = Array.isArray(list) ? [...list] : [];
      });
    } else if (Array.isArray(student.availableShifts) && student.availableShifts.length > 0) {
      // Tương thích ngược: Điền đều cho cả N tuần
      weekNums.forEach(w => { shape[w] = [...student.availableShifts]; });
    }
    monthlyAvailableShifts = shape;
    pruneClosedShiftsFromMonth();

    syncCheckboxesWithActiveWeek();
    updateSelectedCount();

    if (elements.mssvLiveTag) {
      elements.mssvLiveTag.style.display = 'none';
    }
  }

  function clearDetectedStudentState(resetInputs = false) {
    detectedStudent = null;
    const identityCard = document.getElementById('student-identity-card');
    const invalidNotice = document.getElementById('student-invalid-mssv-notice');
    if (identityCard) identityCard.style.display = 'none';
    if (invalidNotice) invalidNotice.style.display = 'none';

    if (elements.mssvLiveTag) {
      elements.mssvLiveTag.style.display = 'none';
    }
    setMssvFieldState(null);
    elements.matrixCheckboxes?.forEach(cb => {
      const parent = cb.closest('.slot-toggle');
      if (parent) parent.classList.remove('pre-checked');
    });
    if (resetInputs) {
      monthlyAvailableShifts = emptyMonthlyShifts();
      syncCheckboxesWithActiveWeek();
      updateSelectedCount();
    }
    updateSubmitButtonState();
  }

  /**
   * Xóa các ca rảnh đã chọn của tuần hiện tại (Task 3)
   */
  function clearCurrentWeekShifts() {
    if (isConcreteRegWeek(currentRegWeek)) {
      monthlyAvailableShifts[currentRegWeek] = [];
      syncCheckboxesWithActiveWeek();
      updateSelectedCount();
      showToast(`Đã xóa sạch ca rảnh của Tuần ${currentRegWeek}.`, 'info');
    } else {
      showToast(`Vui lòng chọn một tuần cụ thể (Tuần 1 - Tuần ${regWeekCount()}) để xóa ca tuần đó.`, 'warning');
    }
  }

  /**
   * Xóa toàn bộ ca rảnh cả tháng về 0 ca (Task 3)
   */
  function clearAllMonthlyShifts() {
    const confirmed = confirm('Bạn có chắc muốn xóa sạch toàn bộ ca rảnh trong tháng này (về 0 ca)?');
    if (!confirmed) return;

    monthlyAvailableShifts = emptyMonthlyShifts();
    syncCheckboxesWithActiveWeek();
    updateSelectedCount();
    if (currentRegWeek === 'all') {
      renderMonthOverview();
    }

    const studentId = elements.inputStudentId ? elements.inputStudentId.value.trim() : '';
    if (studentId) {
      let students = [];
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
        if (raw) students = JSON.parse(raw);
      } catch (err) {
        students = [];
      }

      const existingIndex = students.findIndex(s => s.studentId && s.studentId.toLowerCase() === studentId.toLowerCase());
      if (existingIndex !== -1) {
        students[existingIndex] = {
          ...students[existingIndex],
          monthlyAvailableShifts: emptyMonthlyShifts(),
          availableShifts: [],
          updatedAt: Date.now()
        };
        localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(students));
        submitRegistrationRequestToCloud(
          students[existingIndex],
          studentId,
          emptyMonthlyShifts(),
          []
        );
        handleMssvAutoDetect();
      }
    }

    showToast('🗑️ Đã xóa sạch toàn bộ ca rảnh trong tháng (về 0 ca)!', 'success');
  }

  /**
   * Cập nhật giao diện nút chọn tháng (Task 4)
   */
  // Bộ chọn tháng đã bỏ (chỉ xem tháng đang áp dụng). Giữ hàm rỗng vì nhiều
  // luồng vẽ lại vẫn gọi nó; không còn nút nào để đánh dấu.
  function updateMonthSwitcherUI() {}

  function handleShiftCheckboxToggle(cb) {
    // Ca của ngày nghỉ lễ không bao giờ được ghi vào ca rảnh, kể cả khi ô bị
    // tick bằng cách nào khác (script, dữ liệu cũ).
    if (cb.disabled || isClosedShiftOfWeek(currentRegWeek, cb.value)) {
      cb.checked = false;
      updateCheckboxVisual(cb);
      return;
    }
    if (isConcreteRegWeek(currentRegWeek)) {
      const activeList = new Set(monthlyAvailableShifts[currentRegWeek] || []);
      if (cb.checked) {
        activeList.add(cb.value);
      } else {
        activeList.delete(cb.value);
      }
      monthlyAvailableShifts[currentRegWeek] = Array.from(activeList);
    }
    updateCheckboxVisual(cb);
    updateSelectedCount();
  }

  function handleQuickCopyCurrentWeekToMonth() {
    const srcWeek = isConcreteRegWeek(currentRegWeek) ? currentRegWeek : 1;
    const currentWeekShifts = [...(monthlyAvailableShifts[srcWeek] || [])];
    
    if (currentWeekShifts.length === 0) {
      showToast(`Tuần ${srcWeek} hiện chưa chọn ca nào để sao chép. Vui lòng chọn ít nhất 1 ca trước!`, 'warning');
      return;
    }

    regWeekNumbers().forEach(w => {
      monthlyAvailableShifts[w] = withoutClosedShifts(w, currentWeekShifts);
    });

    syncCheckboxesWithActiveWeek();
    updateSelectedCount();
    if (currentRegWeek === 'all') {
      renderMonthOverview();
    }
    showToast(`⚡ Đã áp dụng ${currentWeekShifts.length} ca rảnh của Tuần ${srcWeek} cho tất cả các tuần còn lại trong tháng!`, 'success');
  }

  function handleQuickMorningAllMonth() {
    const morningShifts = DAY_KEYS.map(k => `${k}_S`);
    const weeks = regWeekNumbers();
    weeks.forEach(w => {
      const set = new Set(monthlyAvailableShifts[w] || []);
      morningShifts.forEach(s => set.add(s));
      monthlyAvailableShifts[w] = withoutClosedShifts(w, Array.from(set));
    });
    syncCheckboxesWithActiveWeek();
    updateSelectedCount();
    if (currentRegWeek === 'all') {
      renderMonthOverview();
    }
    showToast(`☀️ Đã chọn tất cả ca Sáng (Thứ 2 - Thứ 6) cho cả ${weeks.length} tuần trong tháng!`, 'info');
  }

  function handleQuickAfternoonAllMonth() {
    const afternoonShifts = DAY_KEYS.map(k => `${k}_C`);
    const weeks = regWeekNumbers();
    weeks.forEach(w => {
      const set = new Set(monthlyAvailableShifts[w] || []);
      afternoonShifts.forEach(s => set.add(s));
      monthlyAvailableShifts[w] = withoutClosedShifts(w, Array.from(set));
    });
    syncCheckboxesWithActiveWeek();
    updateSelectedCount();
    if (currentRegWeek === 'all') {
      renderMonthOverview();
    }
    showToast(`⛅ Đã chọn tất cả ca Chiều (Thứ 2 - Thứ 6) cho cả ${weeks.length} tuần trong tháng!`, 'info');
  }

  function handleQuickClearAllMonth() {
    monthlyAvailableShifts = emptyMonthlyShifts();
    syncCheckboxesWithActiveWeek();
    updateSelectedCount();
    if (currentRegWeek === 'all') {
      renderMonthOverview();
    }
    showToast('🔄 Đã xóa toàn bộ ca rảnh trong tháng.', 'info');
  }

  function switchRegWeek(week) {
    currentRegWeek = week;

    // Cập nhật trạng thái active trên thanh Tab
    elements.regWeekTabs?.forEach(tab => {
      const wVal = tab.getAttribute('data-week');
      const isActive = (week === 'all' && wVal === 'all') || (String(week) === wVal);
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
      // ROVING TABINDEX: trong nhóm tab chỉ tab đang chọn mới nằm trong
      // chuỗi Tab. Trước đây cả 5 tab đều tabindex=0 -> người dùng bàn phím
      // phải bấm Tab qua cả 5 tab mới tới được nội dung.
      tab.setAttribute('tabindex', isActive ? '0' : '-1');
      // aria-labelledby của panel phải trỏ tới tab ĐANG CHỌN, không phải
      // tab tuần 1 cố định. Chỉ tab ĐANG CHỌN được ghi: ghi cho mọi tab thì
      // tab cuối (Tuần 5, bị ẩn ở tháng 4 tuần) luôn thắng và panel bị đọc là
      // "Tuần 5" cho một tuần không có trong tháng.
      const panelId = tab.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      if (isActive && panel && tab.id) panel.setAttribute('aria-labelledby', tab.id);
    });

    if (week === 'all') {
      // Ẩn bảng tuần, hiển thị bảng tổng quan cả tháng
      if (elements.shiftMatrixContainer) elements.shiftMatrixContainer.style.display = 'none';
      if (elements.monthOverviewContainer) {
        elements.monthOverviewContainer.style.display = 'grid';
        renderMonthOverview();
      }
      if (elements.currentWeekLabel) {
        const cur = getActiveMonth();
        elements.currentWeekLabel.innerHTML = `📊 Đang xem: <strong>Tổng Quan Lịch Rảnh Trọn ${escapeHtml(formatMonthLabel(cur.month, cur.year))} (${regWeekCount()} Tuần)</strong>`;
      }
    } else {
      // Hiển thị bảng chọn ca tuần cụ thể
      if (elements.shiftMatrixContainer) elements.shiftMatrixContainer.style.display = 'block';
      if (elements.monthOverviewContainer) elements.monthOverviewContainer.style.display = 'none';

      const weekCfg = getCurrentMonthWeeksConfig()[week - 1];
      if (weekCfg) {
        // Cập nhật nhãn tuần & ngày cụ thể
        if (elements.currentWeekLabel) {
          elements.currentWeekLabel.innerHTML = `📍 Đang chọn ca cho: <strong>${escapeHtml(weekCfg.name)} (${escapeHtml(weekCfg.fullRange)})</strong>`;
        }
        // Cập nhật badge ngày trên tiêu đề từng cột T2 -> T6
        DAY_KEYS.forEach(dayKey => {
          const badgeEl = elements.dateBadges ? elements.dateBadges[dayKey] : null;
          if (badgeEl && weekCfg.days[dayKey]) {
            badgeEl.textContent = weekCfg.days[dayKey].dateStr;
          }
          // Cập nhật nhãn trong từng ô ca trực
          const slotTextS = document.getElementById(`slot-text-${dayKey}_S`);
          if (slotTextS && weekCfg.days[dayKey]) {
            slotTextS.textContent = `Sáng (${weekCfg.days[dayKey].dateStr})`;
          }
          const slotTextC = document.getElementById(`slot-text-${dayKey}_C`);
          if (slotTextC && weekCfg.days[dayKey]) {
            slotTextC.textContent = `Chiều (${weekCfg.days[dayKey].dateStr})`;
          }
        });

        // Nhãn vừa ghi đè ở trên là "Sáng (05/10)" — không nói được ca đó đã
        // xếp hay còn trống. Vẽ lại trạng thái từ lịch tháng sau khi cập nhật
        // nhãn ngày.
        paintSlotAvailability();
      }

      syncCheckboxesWithActiveWeek();
    }
  }

  function syncCheckboxesWithActiveWeek() {
    // Tuần 5 của tháng 5 tuần cũng phải đi qua đây: trước đây chặn ở `> 4`
    // nên ma trận tuần 5 luôn vẽ rỗng dù dữ liệu có thật.
    if (!isConcreteRegWeek(currentRegWeek)) return;
    const closed = closedShiftIdsOfRegWeek(currentRegWeek);
    const activeList = monthlyAvailableShifts[currentRegWeek] || [];
    elements.matrixCheckboxes?.forEach(cb => {
      const isChecked = activeList.includes(cb.value) && closed.indexOf(cb.value) < 0;
      cb.checked = isChecked;
      updateCheckboxVisual(cb);
    });
  }

  function renderMonthOverview() {
    if (!elements.monthOverviewContainer) return;

    let html = '';
    getCurrentMonthWeeksConfig().forEach(cfg => {
      const wShifts = monthlyAvailableShifts[cfg.weekNumber] || [];
      const count = wShifts.length;

      html += `
        <div class="overview-week-card">
          <div class="overview-week-header">
            <div>
              <div class="overview-week-title">${escapeHtml(cfg.name)}</div>
              <div class="overview-week-badge">📅 ${escapeHtml(cfg.dateRange)}</div>
            </div>
            <span class="overview-week-count">${count} ca</span>
          </div>
          <div class="overview-days-grid">
      `;

      DAY_KEYS.forEach(dayKey => {
        const dInfo = cfg.days[dayKey];
        const hasS = wShifts.includes(`${dayKey}_S`);
        const hasC = wShifts.includes(`${dayKey}_C`);

        // Ngày nghỉ lễ: cả hai ca đều ĐÓNG. Nói bằng CHỮ ngay trong ô, không
        // để người đọc tự suy ra từ việc hai pill đều xám như ngày chưa chọn.
        const status = dInfo.holiday
          ? `<span class="overview-shift-pill overview-shift-pill--holiday">🎉 ${escapeHtml(HOLIDAY_LABEL)}${dInfo.holidayName ? ` · ${escapeHtml(dInfo.holidayName)}` : ''}</span>`
          : `
              <span class="overview-shift-pill ${hasS ? 'active' : 'inactive'}">
                ${hasS ? '☀️ Sáng' : 'Sáng'}
              </span>
              <span class="overview-shift-pill ${hasC ? 'active' : 'inactive'}">
                ${hasC ? '⛅ Chiều' : 'Chiều'}
              </span>
            `;

        html += `
          <div class="overview-day-row${dInfo.holiday ? ' is-holiday' : ''}">
            <div class="overview-day-info">
              <span>${dInfo.name}</span>
              <span class="overview-day-date">(${dInfo.dateStr})</span>
            </div>
            <div class="overview-shifts-status">${status}</div>
          </div>
        `;
      });

      html += `
          </div>
          <div class="overview-week-action">
            <button type="button" class="btn-overview-edit" onclick="window.studentSwitchToWeek && window.studentSwitchToWeek(${cfg.weekNumber})">
              <span>✏️ Chỉnh sửa ${escapeHtml(cfg.name)}</span>
            </button>
          </div>
        </div>
      `;
    });

    elements.monthOverviewContainer.innerHTML = html;
  }

  /**
   * Chuyển từ chế độ "Xem cả tháng" sang chỉnh sửa một tuần cụ thể.
   * (Nút ✏️ trong bảng tổng quan trước đây gọi hàm này nhưng hàm chưa
   *  tồn tại, khiến nút bấm không có tác dụng gì.)
   * @param {number} week - 1 … N (N = số tuần của tháng đang mở đăng ký)
   */
  window.studentSwitchToWeek = (week) => {
    // Kẹp theo N THẬT: kẹp cứng vào 4 làm nút ✏️ của thẻ "Tuần 5" mở SAI tuần
    // (tuần 4) mà không báo gì.
    const w = Math.min(Math.max(parseInt(week, 10) || 1, 1), regWeekCount());
    switchRegWeek(w);
    if (elements.studentMatrixArea) {
      elements.studentMatrixArea.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  /**
   * Hai nút ‹ › cạnh nhãn tuần (index.html) bước một tuần trong phạm vi 1 … N.
   *
   * Trước đây hai nút đó mang cả biểu thức kẹp `Math.min(..., 4)` NGAY TRONG
   * thuộc tính onclick, nên số tuần của tháng bị viết cứng trong HTML ở một
   * chỗ không ai nghĩ tới. Nay HTML chỉ nói "lùi/tiến một tuần", còn N do
   * MonthCalendarHelper quyết định.
   *
   * @param {number} delta -1 (tuần trước) hoặc +1 (tuần sau).
   */
  window.studentStepRegWeek = (delta) => {
    const n = regWeekCount();
    const step = (parseInt(delta, 10) || 0) < 0 ? -1 : 1;
    const cur = parseInt(currentRegWeek, 10);
    // Đang ở "Cả Tháng": ‹ về tuần cuối, › về Tuần 1.
    const next = isNaN(cur) ? (step < 0 ? n : 1) : cur + step;
    window.studentSwitchToWeek(Math.min(Math.max(next, 1), n));
  };

  function updateCheckboxVisual(cb) {
    const parent = cb.closest('.slot-toggle');
    if (parent) {
      if (cb.checked) {
        parent.classList.add('selected');
      } else {
        parent.classList.remove('selected');
      }
    }
  }

  function updateSelectedCount() {
    const counts = weekShiftCounts();
    const total = counts.reduce((sum, c) => sum + c, 0);

    // Update tab badges (đủ N tuần — tuần 5 có huy hiệu riêng, không gộp vào
    // tuần 4, nếu không con số trên tab nói sai về tuần của nó)
    if (elements.badgeWeekCounts) {
      counts.forEach((c, idx) => {
        const badge = elements.badgeWeekCounts[idx + 1];
        if (badge) badge.textContent = `${c} ca`;
      });
      if (elements.badgeWeekCounts.all) elements.badgeWeekCounts.all.textContent = `${total} ca`;
    }

    // Update main counter
    if (elements.selectedCountDisplay) {
      // <b> bọc riêng con số để S4 phóng to MỘT mình nó (display-s) thay vì
      // cả câu: "40 ca đã chọn / tháng" ở cỡ 32px chiếm hai dòng trên điện
      // thoại. Chuỗi hiển thị không đổi một ký tự nào (E2E so "40 ca đã chọn").
      elements.selectedCountDisplay.innerHTML = `
        <span class="counter-total"><b>${total}</b> ca đã chọn / tháng</span>
        <span class="counter-breakdown">${weekBreakdownText(counts)}</span>
      `;
      try {
        elements.selectedCountDisplay.classList.remove('counter-pop');
        void elements.selectedCountDisplay.offsetWidth;
        elements.selectedCountDisplay.classList.add('counter-pop');
      } catch (e) {}
    }

    updateIdentityCardShiftsSummary();
    updateRegStepState();
  }

  function getSelectedShiftsFromDOM() {
    const selected = [];
    elements.matrixCheckboxes?.forEach(cb => {
      if (cb.checked) selected.push(cb.value);
    });
    return selected;
  }

  /**
   * Gửi đăng ký ca rảnh lên nhánh công khai tvts_requests.
   *
   * Trang sinh viên KHÔNG ghi trực tiếp dữ liệu riêng tư của Ban Tổ Chức
   * (trước đây pushToCloud() đẩy cả danh sách có SĐT/email/ngân hàng). Ca rảnh
   * được cán bộ nhận và gộp TỰ ĐỘNG — sinh viên không phải chờ duyệt.
   */
  function submitRegistrationRequestToCloud(existingStudent, studentId, shifts, availableShifts) {
    if (!window.CloudSyncManager
      || typeof window.CloudSyncManager.submitRegistration !== 'function') {
      return;
    }
    const activeM = getActiveMonth();
    // Khung {1 … N} theo ĐÚNG số tuần của tháng được gửi kèm trong `month`:
    // phía nhận (cloud_sync) đọc được tháng nên suy ra được N, còn ở đây một
    // khung cứng 4 khoá sẽ bỏ rơi tuần 5 ngay trước khi lên mạng.
    const cleanShifts = {};
    regWeekNumbers().forEach(w => {
      cleanShifts[w] = [...((shifts && shifts[w]) || [])];
    });
    window.CloudSyncManager.submitRegistration(studentId, {
      fullName: (existingStudent && existingStudent.fullName) || '',
      month: { month: activeM.month, year: activeM.year },
      shifts: cleanShifts,
      // Firebase bỏ mảng rỗng: đăng ký 0 ca sẽ mất `shifts`. shiftCount giữ lại
      // ý định "đã đăng ký và chọn 0 ca" để Rules chấp nhận và admin xoá ca cũ.
      shiftCount: Object.keys(cleanShifts).reduce((sum, w) => sum + cleanShifts[w].length, 0),
      availableShifts: [...(availableShifts || [])],
      submittedAt: new Date().toISOString(),
      status: 'registered'
    }).then(res => {
      if (res && res.success) {
        showToast('☁️ Đã gửi ca rảnh. Ban Điều Hành sẽ thấy và xếp lịch sau — không cần chờ duyệt.', 'success', 5000);
      } else {
        showToast(
          '⚠️ Chưa gửi được đăng ký lên Đám mây: ' + ((res && res.error) || 'không rõ nguyên nhân'),
          'warning',
          7000
        );
      }
    }).catch(err => {
      console.warn('[Student] Gửi đăng ký lên Cloud thất bại:', err && err.message);
    });
  }

  /**
   * Xử lý lưu đăng ký sinh viên trọn tháng (Section 9 API Contract)
   * Cho phép đăng ký với 0 ca rảnh (nghỉ tháng này / tuần thi) (Task 3)
   * Tuyệt đối KHÔNG tự ý tạo mới sinh viên khi MSSV không có trong danh sách CTV!
   */
  function processStudentRegistration() {
    // CHỐNG ĐUA: Admin có thể vừa công bố lịch (hoặc đóng cổng) trong lúc sinh
    // viên để form mở sẵn hàng chục phút. Đọc lại cấu hình NGAY TRƯỚC KHI GỬI
    // để không ghi ca rảnh lên lịch đã chốt — chặn ở cả tầng logic, không chỉ ở
    // nút bấm bị disable.
    evaluateRegistrationWindow();

    if (!isRegOpen) {
      showToast('Cổng đăng ký ca trực hiện đang đóng, không thể gửi thông tin!', 'warning');
      return;
    }

    if (isSchedulePublished) {
      const lockedMonth = getActiveMonth();
      showToast(
        `🔒 Lịch ${formatMonthLabel(lockedMonth.month, lockedMonth.year)} đã công bố — đăng ký ca rảnh đã khoá.`
        + ' Cần đổi ca? Dùng mục Đổi ca.',
        'warning',
        7000
      );
      return;
    }

    const studentId = elements.inputStudentId ? elements.inputStudentId.value.trim() : '';

    if (!studentId) {
      showToast('Vui lòng nhập Mã số sinh viên (MSSV)!', 'error');
      elements.inputStudentId?.focus();
      return;
    }

    // Luôn lấy từ danh sách 30 CTV HCM-UTE chuẩn đã nạp sẵn
    let students = ensureOfficialStudentsLoaded();

    const existingIndex = students.findIndex(s => s.studentId && s.studentId.toLowerCase() === studentId.toLowerCase());

    // CHẶN BẬC CAO: Nếu MSSV không có trong danh sách CTV nạp sẵn -> BÁO LỖI VÀ DỪNG LẬP TỨC!
    if (existingIndex === -1) {
      const invalidNotice = document.getElementById('student-invalid-mssv-notice');
      if (invalidNotice) invalidNotice.style.display = 'block';
      showToast('⚠️ Mã số sinh viên không tồn tại trong danh sách Ban Tư Vấn Tuyển Sinh! Không thể thêm mới sinh viên.', 'error');
      if (elements.inputStudentId) {
        elements.inputStudentId.focus();
        elements.inputStudentId.style.borderColor = '#ef4444';
      }
      return; // DỪNG LẬP TỨC - TUYỆT ĐỐI KHÔNG TẠO MỚI HAY TĂNG SỐ LƯỢNG SINH VIÊN!
    }

    const existingStudent = students[existingIndex];

    // Ca của ngày nghỉ lễ không bao giờ được gửi đi: Ban Điều Hành không xếp
    // được chúng, mà con số "N ca rảnh" lại tính cả.
    pruneClosedShiftsFromMonth();

    const weekNums = regWeekNumbers();
    const counts = weekShiftCounts();
    const totalMonthShifts = counts.reduce((sum, c) => sum + c, 0);

    // Hợp nhất (Union) toàn bộ ca rảnh trong tháng — ĐỦ N tuần
    const unionShiftsSet = new Set();
    const monthlyToSave = {};
    weekNums.forEach(w => {
      const list = monthlyAvailableShifts[w] || [];
      monthlyToSave[w] = [...list];
      list.forEach(id => unionShiftsSet.add(id));
    });
    const availableShifts = Array.from(unionShiftsSet);

    // Cập nhật bản ghi sinh viên trong danh sách có sẵn
    students[existingIndex] = {
      ...existingStudent,
      monthlyAvailableShifts: monthlyToSave,
      availableShifts: availableShifts,
      updatedAt: Date.now()
    };

    localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(students));
    // Gửi ca rảnh lên Cloud để cán bộ nhận tự động — KHÔNG đẩy toàn bộ danh
    // sách (có PII) từ máy sinh viên lên nhánh dữ liệu riêng tư.
    submitRegistrationRequestToCloud(
      students[existingIndex],
      studentId,
      monthlyAvailableShifts,
      availableShifts
    );

    if (totalMonthShifts === 0) {
      showSuccessBanner(`Đã cập nhật: Bạn đã đăng ký <strong>0 ca rảnh (nghỉ tháng này)</strong> cho CTV: <strong>${escapeHtml(existingStudent.fullName)}</strong> (MSSV: <strong>${escapeHtml(studentId)}</strong>). Ban Điều Hành sẽ thấy đăng ký này và xếp lịch sau — <strong>không cần chờ duyệt</strong>.`);
      showToast('🎉 Đã ghi nhận đăng ký của bạn: 0 ca rảnh (nghỉ tháng này)!', 'success');
    } else {
      const activeM = getActiveMonth();
      showSuccessBanner(`Cập nhật thành công! Đã lưu <strong>${totalMonthShifts} ca rảnh trong ${escapeHtml(formatMonthLabel(activeM.month, activeM.year))}</strong> (${counts.map((c, i) => `T${i + 1}: ${c}`).join(', ')}) cho CTV: <strong>${escapeHtml(existingStudent.fullName)}</strong> (MSSV: <strong>${escapeHtml(studentId)}</strong>). Ban Điều Hành sẽ thấy ca rảnh và xếp lịch sau — <strong>không cần chờ duyệt</strong>.`);
      showToast(`Đã cập nhật ${totalMonthShifts} ca rảnh của bạn trong tháng thành công!`, 'success');
    }

    handleMssvAutoDetect();

    // Chỉ tự tra cứu khi phân hệ Tra Cứu đang hiển thị (cổng đóng hoặc lịch đã
    // công bố). Nhánh "đã công bố" trên thực tế không tới được đây vì đăng ký
    // đã bị khoá ở đầu hàm — giữ lại cho đúng điều kiện hiển thị.
    if (elements.inputLookupMssv && (!isRegOpen || isSchedulePublished)) {
      elements.inputLookupMssv.value = studentId;
      handleLookupMySchedule();
    }
  }

  function showSuccessBanner(message) {
    if (elements.regSuccessAlert && elements.regSuccessText) {
      elements.regSuccessText.innerHTML = message;
      elements.regSuccessAlert.style.display = 'block';
      elements.regSuccessAlert.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    updateRegStepState('done');
  }

  // ==========================================================================
  // ĐIỀU HƯỚNG TUẦN CỦA LỊCH TRỰC ĐÃ CÔNG BỐ
  // (Tuần trước · Tuần hiện tại · Tuần sau — thay 4 nút Tuần 1..Tuần 4)
  // ==========================================================================

  /** 'YYYY-MM-DD' -> Date lúc 00:00 giờ địa phương (null nếu chuỗi không hợp). */
  function parseIsoDateLocal(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || '').trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  /** Số ngày (làm tròn) tính từ mốc 0, dùng để so ngày mà bỏ qua giờ/phút. */
  function dayIndexOf(date) {
    if (!(date instanceof Date) || isNaN(date.getTime())) return NaN;
    return Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86400000);
  }

  /**
   * HÀM THUẦN: tuần nào của một tháng là "tuần hiện tại" so với `today`.
   *
   * Vì sao phải thuần: đây là chỗ duy nhất quyết định lịch mở ra ở tuần nào,
   * và các mốc khó (Thứ Bảy, Chủ Nhật, hôm nay ngoài tháng) không thể thử tay
   * trên giao diện mỗi lần sửa. Bộ kiểm thử Node gọi trực tiếp hàm này qua
   * window.studentTestHelper.resolveTodayWeek().
   *
   * @param {Array} weeks  Cấu hình tuần của buildMonthWeeksConfig():
   *                       [{ weekNumber, days: { T2: {fullDate}, …, T6: {fullDate} } }]
   * @param {Date}  today  Mốc "hôm nay".
   * @returns {{week:number, position:'inside'|'weekend'|'before'|'after'|'unknown'}}
   *          week: số tuần nên mở (đã kẹp vào khoảng dữ liệu có thật).
   *          position: hôm nay nằm trong tuần làm việc ('inside'), rơi vào
   *          T7/CN giữa hai tuần ('weekend'), trước tuần 1 ('before'), sau
   *          tuần cuối ('after'), hoặc không đọc được ngày ('unknown').
   */
  function resolveTodayWeek(weeks, today) {
    const list = Array.isArray(weeks) ? weeks : [];
    if (list.length === 0) return { week: 1, position: 'unknown' };

    const spans = list.map(w => {
      const days = (w && w.days) || {};
      return {
        week: parseInt(w && w.weekNumber, 10) || 1,
        start: dayIndexOf(parseIsoDateLocal(days.T2 && days.T2.fullDate)),
        end: dayIndexOf(parseIsoDateLocal(days.T6 && days.T6.fullDate))
      };
    }).filter(s => !isNaN(s.start) && !isNaN(s.end));

    if (spans.length === 0) return { week: 1, position: 'unknown' };

    const now = dayIndexOf(today instanceof Date ? today : new Date());
    if (isNaN(now)) return { week: spans[0].week, position: 'unknown' };

    const first = spans[0];
    const last = spans[spans.length - 1];
    if (now < first.start) return { week: first.week, position: 'before' };
    if (now > last.end) return { week: last.week, position: 'after' };

    const hit = spans.find(s => now >= s.start && now <= s.end);
    if (hit) return { week: hit.week, position: 'inside' };

    // Còn lại: T7/CN kẹp giữa hai tuần làm việc -> ưu tiên tuần SAU (tuần sắp
    // trực), vì cuối tuần người ta tra lịch để biết thứ Hai tới trực ca nào.
    const next = spans.find(s => s.start > now);
    return { week: (next || last).week, position: 'weekend' };
  }

  /**
   * HÀM THUẦN: chuỗi tuần có thể xem được, xếp theo thời gian.
   *
   * Lịch trực của sinh viên chỉ mở hai tháng: tháng liền trước (nếu máy có
   * lịch lưu trữ thật) và tháng đang áp dụng. Bước qua mép tháng là đi tiếp
   * trong chuỗi này, nên "Tuần trước" ở Tuần 1 tháng hiện tại sẽ nhảy sang
   * tuần CUỐI của tháng trước, và "Tuần sau" ở tuần cuối tháng trước quay về
   * Tuần 1 tháng hiện tại.
   *
   * @param {Array} prevWeeks Cấu hình tuần tháng liền trước (hoặc []).
   * @param {Array} curWeeks  Cấu hình tuần tháng đang áp dụng.
   * @param {boolean} includePrev Có đưa tháng liền trước vào chuỗi hay không
   *        (máy có lịch lưu trữ, HOẶC người xem đang đứng ở tab "Tháng trước"
   *        — khi đó chuỗi vẫn phải có mốc đó để "Tuần sau" quay về được).
   * @returns {Array<{month:'prev'|'current', week:number}>}
   */
  function buildTimetableWeekSequence(prevWeeks, curWeeks, includePrev) {
    const seq = [];
    if (includePrev) {
      (Array.isArray(prevWeeks) ? prevWeeks : []).forEach(w => {
        seq.push({ month: 'prev', week: parseInt(w && w.weekNumber, 10) || 1 });
      });
    }
    (Array.isArray(curWeeks) ? curWeeks : []).forEach(w => {
      seq.push({ month: 'current', week: parseInt(w && w.weekNumber, 10) || 1 });
    });
    return seq;
  }

  /**
   * HÀM THUẦN: bước một tuần trong chuỗi. Trả về null khi đã ở biên (nút
   * tương ứng phải bị vô hiệu hoá, không được bấm vào rồi im lặng không đổi).
   *
   * @param {Array} seq       Chuỗi từ buildTimetableWeekSequence().
   * @param {string} month    'prev' | 'current' — tháng đang xem.
   * @param {number} week     Tuần đang xem.
   * @param {number} delta    -1 (tuần trước) hoặc +1 (tuần sau).
   * @returns {{month:string, week:number}|null}
   */
  function stepWeekSequence(seq, month, week, delta) {
    const list = Array.isArray(seq) ? seq : [];
    const idx = list.findIndex(item => item.month === month && item.week === week);
    if (idx < 0) return null;
    const nextIdx = idx + (delta < 0 ? -1 : 1);
    if (nextIdx < 0 || nextIdx >= list.length) return null;
    return { month: list[nextIdx].month, week: list[nextIdx].week };
  }

  /** Chuỗi tuần hiện hành, tính từ dữ liệu thật đang có trên máy. */
  function currentWeekSequence() {
    // Danh sách tuần theo ĐÚNG lịch đã lưu của từng tháng (D3): tháng 5 tuần
    // cho 5 mốc, tháng lưu trữ 4 tuần chỉ cho 4 mốc — bước tuần không bao giờ
    // đi tới một tuần mà bản lưu không có.
    //
    // Trang sinh viên chỉ xem THÁNG ĐANG ÁP DỤNG (bộ chọn "Tháng trước" đã bỏ):
    // chuỗi chỉ gồm các tuần của tháng hiện tại, Tuần 1 là biên trái.
    const curCfg = weeksConfigOfMonthView('current');
    return buildTimetableWeekSequence([], curCfg, false);
  }

  /** Tháng đang xem có lịch thật trên máy hay không (quyết định cách nói BIÊN). */
  function viewedMonthHasSchedule() {
    try {
      if (selectedMonth === 'prev') return !!getPrevMonthSchedule();
      return !!currentPublishedSchedule();
    } catch (err) {
      return false;
    }
  }

  /** Lịch tháng đang hiển thị trên một trong hai tab tháng ('current' | 'prev'). */
  function scheduleOfMonthView(which) {
    try {
      return which === 'prev' ? getPrevMonthSchedule() : readMonthScheduleStore();
    } catch (err) {
      return null;
    }
  }

  /**
   * Cấu hình tuần của một tab tháng. Có lịch đã lưu thì ĐỌC THEO BẢN LƯU
   * (nguồn sự thật cho chính nó), chưa có lịch thì mới dựng theo quy tắc hiện
   * hành để thanh điều hướng còn chỗ mà đứng.
   */
  function weeksConfigOfMonthView(which) {
    const target = which === 'prev' ? getPrevActiveMonth() : getActiveMonth();
    const sched = scheduleOfMonthView(which);
    if (sched) return storedWeeksConfig(sched, target.month, target.year);
    return buildMonthWeeksConfig(target.month, target.year);
  }

  /** Cấu hình tuần của tháng đang được chọn trên hai tab tháng. */
  function weeksConfigOfSelectedMonth() {
    return weeksConfigOfMonthView(selectedMonth);
  }

  /**
   * Tuần "hiện tại" của tháng đang áp dụng, GIỮ NGUYÊN cả `position`.
   *
   * Phải giữ `position`: `resolveTodayWeek()` đã KẸP tuần về Tuần 1 ('before')
   * hoặc tuần cuối ('after') khi hôm nay nằm ngoài tháng đang áp dụng. Nếu chỉ
   * lấy `.week`, nhãn tuần (vùng aria-live) sẽ nói "tuần này" cho một tuần đã
   * qua từ lâu và nút "Tuần hiện tại" bị bấm xuống sai — tức là đọc cho người
   * dùng trình đọc màn hình một ngày tháng SAI.
   */
  function todayWeekInfo() {
    return resolveTodayWeek(getCurrentMonthWeeksConfig(), new Date());
  }

  /**
   * Kẹp số tuần vào phạm vi tuần CÓ THẬT của tháng đang xem.
   * Thiếu bước này, một tuần ngoài phạm vi khiến stepWeekSequence() trả null
   * ở cả hai chiều -> cả hai nút bước tuần bị tắt và người xem mắc kẹt.
   */
  function clampViewWeek(week, which) {
    const list = weeksConfigOfMonthView(which || selectedMonth);
    const n = list.length || 1;
    const w = parseInt(week, 10) || 1;
    return Math.min(Math.max(w, 1), n);
  }

  /** Mở lịch ở tuần chứa hôm nay (luôn thuộc tháng đang áp dụng). */
  function goToTodayWeek() {
    initTimetableWeekSelection();
    updateMonthSwitcherUI();
    renderCommonSchedule();
  }

  /** Lùi/tiến một tuần, tự nhảy tháng khi đi qua mép tháng. */
  function stepTimetableWeek(delta) {
    const next = stepWeekSequence(currentWeekSequence(), selectedMonth, viewWeek, delta);
    if (!next) return;
    selectedMonth = next.month;
    viewWeek = next.week;
    userSteppedWeek = true;
    updateMonthSwitcherUI();
    renderCommonSchedule();
  }

  /** Khoá "năm-tháng" của tháng đang áp dụng. */
  function activeMonthKey() {
    const cur = getActiveMonth();
    return `${cur.year}-${cur.month}`;
  }

  /**
   * Chọn tuần mở đầu: tuần chứa hôm nay của tháng đang áp dụng.
   * Gọi lúc khởi tạo, khi bấm "Tuần hiện tại", và khi dữ liệu về làm tuần đã
   * chọn hết đúng (xem reResolveTimetableWeekIfStale).
   */
  function initTimetableWeekSelection() {
    selectedMonth = 'current';
    viewWeek = clampViewWeek(todayWeekInfo().week, 'current');
    weekResolvedFor = activeMonthKey();
    userSteppedWeek = false;
  }

  /**
   * Dữ liệu lịch vừa đổi (Cloud kéo về, Admin ở tab khác): chọn lại tuần mở
   * đầu nếu tháng áp dụng đã khác tháng mà `viewWeek` được chọn cho, hoặc
   * người xem chưa tự bước tuần. Trước đây tuần chỉ được chọn MỘT lần lúc
   * khởi tạo theo tháng còn trong bộ nhớ: lần đầu vào trang (tháng dự phòng
   * 10/2026) mở nhầm Tuần 4, còn sau chuyển kỳ 5 -> 4 tuần thì `viewWeek` = 5
   * không tồn tại — bảng báo "đang tổng hợp lịch" dù lịch đã công bố và cả
   * hai nút bước tuần cùng tắt.
   */
  function reResolveTimetableWeekIfStale() {
    if (!userSteppedWeek || weekResolvedFor !== activeMonthKey()) {
      initTimetableWeekSelection();
    }
  }

  /**
   * Nhãn tuần + trạng thái ba nút điều hướng.
   * Trạng thái KHÔNG chỉ nằm ở màu: nút biên mang `disabled` + `aria-disabled`
   * và nhãn chữ ở #student-week-label nói rõ đang xem tuần nào, ngày nào.
   */
  function updateWeekNavUI() {
    const seq = currentWeekSequence();
    const canPrev = !!stepWeekSequence(seq, selectedMonth, viewWeek, -1);
    const canNext = !!stepWeekSequence(seq, selectedMonth, viewWeek, 1);

    const setDisabled = (btn, disabled) => {
      if (!btn) return;
      btn.disabled = disabled;
      btn.setAttribute('aria-disabled', disabled ? 'true' : 'false');
    };
    setDisabled(elements.btnWeekPrev, !canPrev);
    setDisabled(elements.btnWeekNext, !canNext);

    // "Tuần hiện tại" chỉ được bấm xuống khi tuần đang xem THẬT SỰ chứa hôm
    // nay ('inside') hoặc là tuần làm việc sắp tới của cuối tuần này
    // ('weekend'). Hôm nay nằm NGOÀI tháng đang áp dụng ('before' / 'after')
    // thì tuần đã bị kẹp — không được nói đó là "tuần này".
    const todayInfo = todayWeekInfo();
    const todayWeekIsReal = todayInfo.position === 'inside' || todayInfo.position === 'weekend';
    const isOnTodayWeek = selectedMonth === 'current'
      && viewWeek === todayInfo.week
      && todayWeekIsReal;
    if (elements.btnWeekToday) {
      elements.btnWeekToday.classList.toggle('active', isOnTodayWeek);
      elements.btnWeekToday.setAttribute('aria-pressed', isOnTodayWeek ? 'true' : 'false');
    }

    if (elements.weekLabel) {
      // Nhãn phải lấy ĐÚNG tuần đang xem: kẹp cứng vào 4 làm tuần 5 in ra
      // ngày của tuần 4 trong vùng aria-live — đọc cho người dùng trình đọc
      // màn hình một ngày tháng SAI.
      const weeksOfView = weeksConfigOfSelectedMonth();
      const cfg = weeksOfView[clampViewWeek(viewWeek) - 1];
      const monthObj = selectedMonth === 'prev' ? getPrevActiveMonth() : getActiveMonth();
      const monthLabel = formatMonthLabel(monthObj.month, monthObj.year);
      // Biên của chuỗi tuần được nói bằng CHỮ ở đây, không chỉ bằng nút bị
      // mờ đi: nút vô hiệu hoá nhìn gần giống nút thường trong bộ segmented.
      //
      // Tháng đang xem KHÔNG có lịch thì không được nói "tuần đầu/cuối có
      // lịch" — chẳng tuần nào có lịch cả. Nói thẳng là chưa có lịch.
      const edge = [];
      if (!viewedMonthHasSchedule()) {
        edge.push(selectedMonth === 'prev' ? 'chưa có lịch lưu trữ' : 'chưa có lịch công bố');
      } else {
        if (!canPrev) edge.push('tuần đầu có lịch');
        if (!canNext) edge.push('tuần cuối có lịch');
      }
      // Hôm nay ngoài tháng đang áp dụng: nói bằng CHỮ thay cho "tuần này",
      // để người đọc không tưởng tuần đang xem là tuần hiện hành.
      if (!todayWeekIsReal && selectedMonth === 'current' && viewWeek === todayInfo.week) {
        const curMonth = getActiveMonth();
        edge.push(`hôm nay ngoài ${formatMonthLabel(curMonth.month, curMonth.year)}`);
      }

      if (cfg) {
        // Năm lấy từ fullRange để tuần vắt qua năm mới không in sai năm.
        const endFull = String(cfg.fullRange || '').split(' - ')[1] || '';
        const endYear = /\d{4}$/.test(endFull) ? endFull.slice(-4) : String(monthObj.year);
        elements.weekLabel.textContent =
          `Tuần ${cfg.weekNumber} · ${cfg.startDateStr} – ${cfg.endDateStr}/${endYear}`
          + (isOnTodayWeek ? ' · tuần này' : '')
          + (selectedMonth === 'prev' ? ` · ${monthLabel}` : '')
          + (edge.length ? ` · ${edge.join(' · ')}` : '');
      } else {
        elements.weekLabel.textContent = `Tuần ${viewWeek} · ${monthLabel}`
          + (edge.length ? ` · ${edge.join(' · ')}` : '');
      }
    }
  }

  /**
   * Bảng phân công của tuần `week` trong một lịch tháng đã lưu.
   *
   * KHÔNG BAO GIỜ đọc vượt quá `weeks.length` của bản lưu (D3): trước đây chỉ
   * số bị kẹp vào 4, nên với tháng 5 tuần thì "Tuần 5" vẽ ra phân công của
   * TUẦN 4 dưới nhãn "Tuần 5" — sinh viên đọc sai người, sai ngày.
   *
   * Bí danh `week1`/`week2` (dữ liệu kho 2 tuần kiểu cũ) chỉ dùng khi bản lưu
   * KHÔNG có mảng weeks, nếu không nó sẽ hồi sinh lại đúng lỗi trên.
   *
   * @param {object} schedule Lịch tháng đã lưu.
   * @param {number} week Tuần đang xem.
   * @returns {object|null}
   */
  function weekResultOfSchedule(schedule, week) {
    if (!schedule || typeof schedule !== 'object') return null;
    const w = parseInt(week, 10) || 1;
    if (Array.isArray(schedule.weeks) && schedule.weeks.length > 0) {
      return (w >= 1 && w <= schedule.weeks.length) ? schedule.weeks[w - 1] : null;
    }
    if (w === 2 && schedule.week2) return schedule.week2;
    return schedule.week1 || null;
  }

  /**
   * Hiển thị Lịch Trực Chung (Read-Only)
   * Hỗ trợ xem tháng đang áp dụng và tháng liền trước (tự động theo ACTIVE_MONTH)
   */
  function renderCommonSchedule() {
    // Nhãn tuần, trạng thái nút điều hướng và dòng kết quả tra cứu phải cập
    // nhật ở MỌI lần vẽ lại (đổi tuần, đổi tháng, dữ liệu từ Cloud về), nên
    // chúng được móc vào đây chứ không vá vào DOM sau mỗi chỗ gọi.
    //
    // Kẹp `viewWeek` NGAY TẠI ĐÂY để bảng, nhãn tuần, pill trạng thái và chuỗi
    // bước tuần luôn nói về CÙNG một tuần có thật (tháng vừa đổi 5 -> 4 tuần
    // không được để lại Tuần 5 ma).
    viewWeek = clampViewWeek(viewWeek, selectedMonth);
    updateWeekNavUI();
    if (!elements.timetableGrid) {
      lookupViewWeekCount = 0;
      renderLookupStatus();
      return;
    }

    const curMonth = getActiveMonth();
    const prevMonth = getPrevActiveMonth();
    const curLabel = formatMonthLabel(curMonth.month, curMonth.year);
    const prevLabel = formatMonthLabel(prevMonth.month, prevMonth.year);

    let scheduleResult = null;
    try {
      if (selectedMonth === 'prev') {
        const prevSched = getPrevMonthSchedule();
        if (prevSched) {
          scheduleResult = weekResultOfSchedule(prevSched, viewWeek);
        }
      } else {
        const month = readMonthScheduleStore();
        if (month) {
          scheduleResult = weekResultOfSchedule(month, viewWeek);
        } else {
          // D4: bản tháng bị chốt chặn loại thì KHÔNG rơi về bảng 1 tuần cũ.
          scheduleResult = readLegacyWeekSchedule();
        }
      }
    } catch (err) {
      console.error(err);
    }

    const schedule = scheduleResult?.scheduleTable || {};

    // Đếm số ca tô đỏ TRÊN ĐÚNG BẢNG VỪA CHỌN, không suy từ `viewWeek`: kho
    // lưu kiểu cũ chỉ có MỘT tuần và tuần nào cũng vẽ lại cùng bảng đó, nên
    // đếm theo `viewWeek` sẽ nói "tuần đang xem: 0 ca" ngay cạnh những ô đang
    // đỏ trên màn hình.
    lookupViewWeekCount = countLookupInTable(schedule);

    const days = [
      { key: 'T2', name: 'Thứ Hai', sub: 'Thứ 2' },
      { key: 'T3', name: 'Thứ Ba', sub: 'Thứ 3' },
      { key: 'T4', name: 'Thứ Tư', sub: 'Thứ 4' },
      { key: 'T5', name: 'Thứ Năm', sub: 'Thứ 5' },
      { key: 'T6', name: 'Thứ Sáu', sub: 'Thứ 6' }
    ];

    if (!scheduleResult || Object.keys(schedule).length === 0) {
      // Tháng trước có thể chưa từng được lưu trên máy này. Không tự sinh
      // lịch thay thế — hiển thị đúng trạng thái trống của kho lưu trữ.
      const isPrevView = selectedMonth === 'prev';
      const emptyTitle = isPrevView
        ? 'Chưa Có Lịch Lưu Trữ Tháng Trước'
        : 'Ban Điều Hành Đang Tổng Hợp Lịch';
      const emptyDesc = isPrevView
        ? `Không tìm thấy lịch ${escapeHtml(prevLabel)} trong kho lưu trữ trên máy này.`
        : 'Lịch trực chính thức sẽ được công bố tại đây.';

      elements.timetableGrid.innerHTML = `
        <div class="sv-tt-empty">
          <div class="sv-tt-empty-icon" aria-hidden="true">⏳</div>
          <h3 class="sv-tt-empty-title">${emptyTitle}</h3>
          <p class="sv-tt-empty-desc">
            ${emptyDesc}
          </p>
        </div>
      `;
      if (elements.scheduleStatusBanner) {
        elements.scheduleStatusBanner.innerHTML = isPrevView
          ? `<span class="badge sv-tt-status sv-tt-status--neutral">Chưa có lịch lưu trữ</span>`
          : `<span class="badge sv-tt-status sv-tt-status--warn">Đang chờ xếp lịch</span>`;
      }
      // Trên mobile, .timetable-wrapper bị ẩn nên thông báo rỗng phải hiện ở agenda.
      if (elements.agendaMobile) {
        elements.agendaMobile.innerHTML = `
          <div class="sv-agenda-empty-state">
            <div class="sv-tt-empty-icon" aria-hidden="true">⏳</div>
            <strong class="sv-tt-empty-title">${emptyTitle}</strong>
            <span>${emptyDesc}</span>
          </div>
        `;
      }
      renderLookupStatus();
      return;
    }

    if (elements.scheduleStatusBanner) {
      if (selectedMonth === 'prev') {
        elements.scheduleStatusBanner.innerHTML = `<span class="badge sv-tt-status sv-tt-status--archive">⏮️ Lịch Lưu Trữ ${escapeHtml(prevLabel)} (Tuần ${viewWeek})</span>`;
      } else {
        elements.scheduleStatusBanner.innerHTML = `<span class="badge sv-tt-status sv-tt-status--ok">✓ Lịch trực Tuần ${viewWeek} đã công bố</span>`;
      }
    }

    if (elements.scheduleUpdateTime) {
      if (selectedMonth === 'prev') {
        elements.scheduleUpdateTime.textContent = `Lịch Trực Lưu Trữ ${prevLabel} - Tuần ${viewWeek}`;
      } else if (scheduleResult.timestamp) {
        const timeStr = new Date(scheduleResult.timestamp).toLocaleString('vi-VN');
        elements.scheduleUpdateTime.textContent = `Lịch Tuần ${viewWeek} (Cập nhật: ${timeStr})`;
      } else {
        elements.scheduleUpdateTime.textContent = `Lịch Tuần ${viewWeek} (${curLabel})`;
      }
    }

    let gridHtml = '';

    // Ngày cụ thể của từng thứ (05/10, 06/10…) dùng cho agenda mobile, lấy từ
    // LỊCH ĐÃ LƯU của tháng đang xem (D3) và đúng tuần đang xem — không kẹp
    // vào 4, nếu không agenda điện thoại đóng ngày của tuần 4 lên ca tuần 5.
    let weekDates = {};
    let weekClosedShifts = [];
    try {
      const weeksCfg = weeksConfigOfSelectedMonth();
      const wk = weeksCfg[clampViewWeek(viewWeek) - 1];
      if (wk && wk.days) weekDates = wk.days;
      weekClosedShifts = holidayShiftIdsOf(wk);
    } catch (e) {
      weekDates = {};
      weekClosedShifts = [];
    }
    const closedSet = new Set(weekClosedShifts);

    gridHtml += `<div class="grid-cell grid-header"><span class="day-name">Ca / Ngày</span></div>`;
    days.forEach(day => {
      gridHtml += `
        <div class="grid-cell grid-header">
          <span class="day-name">${day.name}</span>
          <span class="day-sub">${day.sub}</span>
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
      gridHtml += renderReadOnlyShiftSlot(shiftId, slot, slotHasLookupMssv(slot), {
        closed: closedSet.has(shiftId),
        holidayName: (weekDates[day.key] && weekDates[day.key].holidayName) || ''
      });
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
      gridHtml += renderReadOnlyShiftSlot(shiftId, slot, slotHasLookupMssv(slot), {
        closed: closedSet.has(shiftId),
        holidayName: (weekDates[day.key] && weekDates[day.key].holidayName) || ''
      });
    });

    elements.timetableGrid.innerHTML = gridHtml;

    if (elements.agendaMobile) {
      elements.agendaMobile.innerHTML = renderAgendaMobile(schedule, days, weekDates);
    }

    renderLookupStatus();
  }

  /**
   * Lịch trực dạng AGENDA cho điện thoại: mỗi ngày một thẻ, hai ca Sáng/Chiều.
   *
   * Bảng lịch chung rộng tối thiểu ~1000px (11 cột). Trên màn hình 375px người
   * dùng phải vuốt ngang gần 3 màn hình mới đọc hết một tuần — mà đây lại là
   * màn hình tra cứu chính. Agenda xếp dọc theo ngày để đọc bằng một ngón tay.
   *
   * @param {Object} schedule   scheduleTable: shiftId -> slot
   * @param {Array}  days       [{key:'T2', name:'Thứ Hai'}, …]
   * @param {Object} weekDates  { T2: {dateStr:'05/10'} … }
   * @returns {string} HTML
   */
  function renderAgendaMobile(schedule, days, weekDates) {
    const periods = [
      { key: 'S', label: '☀️ Sáng', time: '07:30 - 11:30' },
      { key: 'C', label: '🌤️ Chiều', time: '13:00 - 16:30' }
    ];

    return days.map(day => {
      const dateInfo = weekDates[day.key] || {};
      const dateStr = dateInfo.dateStr || '';

      const isHolidayDay = dateInfo.holiday === true;

      const shiftsHtml = periods.map(period => {
        const slot = schedule[`${day.key}_${period.key}`];
        // Ngày nghỉ lễ: nói rõ "Nghỉ lễ" thay cho "Chưa phân công".
        if (isHolidayDay) {
          const name = dateInfo.holidayName ? ` · ${escapeHtml(dateInfo.holidayName)}` : '';
          return `<div class="sv-agenda-shift sv-slot-holiday">
            <div class="sv-agenda-shift-head"><span>${period.label}</span><span>${period.time}</span></div>
            <div class="sv-agenda-empty">🎉 ${escapeHtml(HOLIDAY_LABEL)}${name}</div>
          </div>`;
        }
        const members = [];
        slotMemberList(slot).forEach(member => {
          if (member.fullName) {
            members.push(
              `<li class="sv-agenda-member">
                   <span class="sv-agenda-member-name">${escapeHtml(member.fullName)}</span>
                   <span class="sv-agenda-member-mssv">${escapeHtml(member.studentId || '')}</span>
                 </li>`
            );
          }
        });
        const body = members.length
          ? `<ul class="sv-agenda-members">${members.join('')}</ul>`
          : '<div class="sv-agenda-empty">Chưa phân công</div>';

        const isMine = slotHasLookupMssv(slot);
        return `<div class="sv-agenda-shift${isMine ? ' sv-mine' : ''}">
            <div class="sv-agenda-shift-head"><span>${period.label}</span><span>${period.time}</span></div>
            ${isMine ? lookupMarkerHtml() : ''}
            ${body}
          </div>`;
      }).join('');

      return `<article class="sv-agenda-day${isHolidayDay ? ' is-holiday' : ''}" role="listitem">
          <header class="sv-agenda-day-head">
            <span class="sv-agenda-day-name">${day.name}</span>
            ${dateStr ? `<span class="sv-agenda-day-date">${escapeHtml(dateStr)}</span>` : ''}
          </header>
          ${shiftsHtml}
        </article>`;
    }).join('');
  }

  /**
   * Render Ô Ca Trực: Tuyệt đối KHÔNG có nhãn/huy hiệu phân loại vai trò.
   * Mức nền (1 hoặc 2 người) do cấu hình tháng quyết định; ngoài ra mỗi ca
   * có thể được cán bộ gán tay thêm người thứ 2/thứ 3 — vẫn phải hiển thị đủ.
   *
   * @param {string} shiftId Mã ca ('T2_S'…).
   * @param {Object} slot    Ô lịch trong scheduleTable.
   * @param {boolean} [isMine] Ca này thuộc MSSV đang tra cứu -> tô đỏ.
   * @param {{closed?: boolean, holidayName?: string}} [dayInfo]
   *        Ca của ngày nghỉ lễ: ô phải nói "Nghỉ lễ", KHÔNG phải "Trống" hay
   *        "Đang xếp…" — hai chữ đó khiến người đọc chờ một phân công sẽ không
   *        bao giờ tới.
   */
  function renderReadOnlyShiftSlot(shiftId, slot, isMine = false, dayInfo = null) {
    if (dayInfo && dayInfo.closed) {
      const name = dayInfo.holidayName ? ` · ${escapeHtml(dayInfo.holidayName)}` : '';
      return `<div class="grid-cell shift-duty-slot sv-slot-holiday">`
        + `<div class="empty-state">🎉 ${escapeHtml(HOLIDAY_LABEL)}${name}</div></div>`;
    }
    if (!slot) {
      return `<div class="grid-cell shift-duty-slot"><div class="empty-state">Trống</div></div>`;
    }

    const renderMemberCard = (mem) => {
      if (!mem) {
        return `
          <div class="duty-member-card empty-member sv-member-card sv-member-card--empty">
            <span>Đang xếp…</span>
          </div>
        `;
      }
      // `sv-member-card` được thêm vào CUỐI danh sách class (quy tắc 8): chip
      // thành viên của cổng sinh viên LUÔN trung tính — không có kênh màu nào
      // nói về phân loại cộng tác viên (H24).
      return `
        <div class="duty-member-card sv-member-card" title="${escapeHtml(mem.fullName)}">
          <div class="member-info">
            <span class="member-name">👤 ${escapeHtml(mem.fullName)}</span>
            <span class="member-mssv">MSSV: ${escapeHtml(mem.studentId)}</span>
          </div>
        </div>
      `;
    };

    // capacity 3 là dữ liệu kiểu cũ (2 người nền + 1 người thêm) — hiển thị như nền 2.
    // Chỉ đếm SỐ người so với mức nền: không đọc vị trí nào cả (H24).
    const baseCapacity = slotBaseCapacity(slot);
    const members = slotMemberList(slot);
    const hasBase = members.length >= baseCapacity;
    const extraCount = Math.max(0, members.length - baseCapacity);

    const statusText = hasBase
      ? `${baseCapacity === 1 ? '✓ Đủ 1 bạn' : '✓ Đủ 2 bạn'}${extraCount ? ` · +${extraCount} thêm` : ''}`
      : (baseCapacity === 1 ? 'Đang bố trí' : `Đang bố trí (${members.length}/2)`);

    // Luôn vẽ đủ mức nền (ô trống hiện "Đang xếp…"), cộng thêm người được gán
    // tay vượt mức nền.
    const cards = [];
    const cardCount = Math.max(baseCapacity, members.length);
    for (let i = 0; i < cardCount; i++) {
      cards.push(renderMemberCard(members[i] || null));
    }

    return `
      <div class="grid-cell shift-duty-slot${isMine ? ' sv-mine' : ''}">
        <div class="shift-slot-header">
          <span>${slot.shiftInfo?.dayName || ''}</span>
          <span class="shift-status-pill ${hasBase ? 'full' : 'warning'}">${statusText}</span>
        </div>
        ${isMine ? lookupMarkerHtml() : ''}
        ${cards.join('')}
      </div>
    `;
  }

  // ==========================================================================
  // TRA CỨU MSSV = TÔ ĐỎ CA CỦA MÌNH TRÊN BẢNG LỊCH TRỰC
  // ==========================================================================

  /**
   * Ca này có MSSV đang tra cứu hay không.
   * Dùng ĐÚNG cách so khớp của extractStudentShiftsFromSchedule(): đọc người
   * trực qua slotMemberList() (trung tính, H24), so MSSV sau khi trim + hạ chữ
   * thường — nên bảng tô đỏ và danh sách ca đếm được luôn khớp nhau.
   */
  function slotHasLookupMssv(slot) {
    if (!lookupMssv || !slot) return false;
    return slotMemberList(slot)
      .some(m => String(m.studentId || '').trim().toLowerCase() === lookupMssv);
  }

  /**
   * Dấu "Ca của bạn" đặt trong ô được tô đỏ.
   *
   * Trạng thái KHÔNG được nói bằng màu một mình (WCAG 1.4.1): ô tô đỏ luôn
   * kèm icon + chữ "Ca của bạn" nhìn thấy, một vạch viền bên trái (CSS) và
   * một câu đầy đủ cho trình đọc màn hình.
   */
  function lookupMarkerHtml() {
    return `<span class="sv-mine-tag">${svIcon('user')}<span>Ca của bạn</span>`
      + `<span class="sr-only"> — MSSV ${escapeHtml(lookupMssvRaw)} có ca trực ở đây</span></span>`;
  }

  /** Số ca của MSSV đang tra cứu trong một lịch tháng. */
  function countLookupShifts(scheduleObj) {
    if (!lookupMssv || !scheduleObj) return { total: 0 };
    return { total: extractStudentShiftsFromSchedule(lookupMssv, scheduleObj).length };
  }

  /** Số ô tô đỏ trong MỘT bảng lịch (scheduleTable) — đếm trên bảng thật. */
  function countLookupInTable(table) {
    if (!lookupMssv || !table) return 0;
    return Object.values(table).filter(slot => slotHasLookupMssv(slot)).length;
  }

  /**
   * Dữ liệu lịch vừa đổi (Admin ở tab khác, hoặc Cloud kéo về): tính lại ca
   * của MSSV ĐANG ĐƯỢC TÔ ĐỎ rồi vẽ lại.
   *
   * KHÔNG được gọi handleLookupMySchedule() ở đây: hàm đó đọc Ô NHẬP chứ không
   * đọc state. Một sự kiện nền sẽ áp dụng đúng những gì đang gõ dở trong ô —
   * ô trống thì bắn toast cảnh báo và GIÀNH con trỏ, còn MSSV gõ dở của người
   * khác thì âm thầm tô lại bảng cho một người mà không ai tra cứu.
   */
  function refreshLookupAfterDataChange() {
    if (!lookupMssv) return;
    // Trang sinh viên chỉ xem tháng đang áp dụng (bộ chọn tháng đã bỏ).
    const sched = currentPublishedSchedule();
    if (!sched) {
      // Tháng đang áp dụng vừa đổi sang tháng CHƯA công bố lịch (hoặc lịch bị
      // chốt chặn D4 loại): không có gì để tô, và câu "không tìm thấy ca ...
      // Kiểm tra lại MSSV" sẽ đổ lỗi sai cho người tra cứu. Dọn MSSV đang treo
      // rồi nói đúng như khi bấm "Tra cứu" lúc chưa công bố.
      lookupMssv = '';
      lookupMssvRaw = '';
      currentLookupShifts = [];
      renderCommonSchedule();
      renderLookupNotPublished();
      return;
    }
    currentLookupShifts = extractStudentShiftsFromSchedule(lookupMssv, sched);
    renderCommonSchedule();
  }

  /** Dòng kết quả tra cứu khi tháng đang áp dụng chưa có lịch công bố. */
  function renderLookupNotPublished() {
    renderLookupStatus(
      `${svIcon('warn')}<span><strong>Chưa có lịch trực công bố:</strong> Ban điều hành đang`
      + ' hoàn thiện phân công ca trực. Vui lòng quay lại sau!</span>',
      'warn'
    );
  }

  /**
   * Một dòng kết quả tra cứu (#lookup-result, aria-live="polite").
   * Được gọi lại ở mỗi lần vẽ lịch nên số ca "tuần đang xem" luôn đúng với
   * tuần/tháng đang mở.
   */
  function renderLookupStatus(overrideHtml, overrideVariant) {
    const box = elements.lookupResult;
    if (!box) return;

    // `flex` chứ không phải `block`: .sv-tt-lookup-status là một hàng flex
    // (icon + câu chữ, cách nhau --sp-2). Gán 'block' ở style inline thắng cả
    // stylesheet nên icon dính sát vào chữ.
    if (typeof overrideHtml === 'string') {
      box.innerHTML = overrideHtml;
      box.className = `sv-tt-lookup-status sv-tt-lookup-status--${overrideVariant || 'warn'}`;
      box.style.display = 'flex';
      lookupMonthCount = 0;
      syncLookupClearButton();
      return;
    }

    if (!lookupMssv) {
      box.innerHTML = '';
      box.style.display = 'none';
      lookupMonthCount = 0;
      syncLookupClearButton();
      return;
    }

    const monthObj = getActiveMonth();
    const monthLabel = formatMonthLabel(monthObj.month, monthObj.year);
    const sched = currentPublishedSchedule();
    const counts = countLookupShifts(sched);
    // Số ca của BẢNG ĐANG XEM do renderCommonSchedule() đếm trên đúng bảng nó
    // vừa in ra (xem lookupViewWeekCount), nên không lệch với các ô đang đỏ.
    const inWeek = lookupViewWeekCount;
    lookupMonthCount = counts.total;
    const mssvHtml = `<strong>${escapeHtml(lookupMssvRaw)}</strong>`;

    if (counts.total === 0) {
      box.innerHTML = `${svIcon('info')}<span>Không tìm thấy ca trực của MSSV ${mssvHtml}`
        + ` trong ${escapeHtml(monthLabel)}. Kiểm tra lại MSSV.</span>`;
      box.className = 'sv-tt-lookup-status sv-tt-lookup-status--empty';
    } else {
      box.innerHTML = `${svIcon('check-circle')}<span>MSSV ${mssvHtml} có`
        + ` <strong>${counts.total} ca</strong> trong ${escapeHtml(monthLabel)}`
        + ` · tuần đang xem: <strong>${inWeek} ca</strong> (các ca của bạn được tô đỏ).</span>`;
      box.className = 'sv-tt-lookup-status sv-tt-lookup-status--found';
    }
    box.style.display = 'flex';
    syncLookupClearButton();
  }

  /**
   * Nút dọn kết quả tra cứu.
   *
   * Nhãn đi theo việc có THẬT SỰ tô đỏ được ô nào hay không: tra MSSV không có
   * ca nào thì chẳng có gì để "bỏ tô", mời người ta bỏ tô một thứ không tồn
   * tại là nói sai; khi đó nút chỉ còn việc xoá dòng kết quả.
   */
  function syncLookupClearButton() {
    const btn = elements.btnLookupClear;
    if (!btn) return;
    btn.hidden = !lookupMssv;
    const highlighted = lookupMonthCount > 0;
    const label = highlighted ? 'Bỏ tô' : 'Xoá tra cứu';
    btn.setAttribute('aria-label', highlighted
      ? 'Bỏ tô đỏ các ca vừa tra cứu trên bảng lịch trực'
      : 'Xoá dòng kết quả tra cứu');
    const labelSpan = btn.querySelector('span:not(.sr-only)');
    if (labelSpan && labelSpan.textContent !== label) labelSpan.textContent = label;
  }

  /** Bỏ tô đỏ và dọn dòng kết quả. */
  function clearLookupHighlight(options) {
    const silent = !!(options && options.silent);
    if (!lookupMssv) {
      // Không có gì để dọn: vẫn hạ nút rồi thoát, tránh vẽ lại vô ích.
      if (elements.lookupResult) {
        elements.lookupResult.innerHTML = '';
        elements.lookupResult.style.display = 'none';
      }
      lookupMonthCount = 0;
      syncLookupClearButton();
      return;
    }
    const hadHighlight = lookupMonthCount > 0;
    lookupMssv = '';
    lookupMssvRaw = '';
    currentLookupShifts = [];
    lookupMonthCount = 0;
    renderCommonSchedule();
    if (!silent) {
      showToast(hadHighlight
        ? 'Đã bỏ tô đỏ ca trực tra cứu.'
        : 'Đã xoá kết quả tra cứu.', 'info');
    }
  }

  /**
   * Trích xuất danh sách ca trực của một sinh viên từ bảng lịch bất kỳ.
   *
   * H24: chỉ dùng `slotMemberList()` nên không có khái niệm "người cũ / người
   * mới / người thứ 3" nào ở đây. `partner*` là bạn trực cùng đầu tiên theo thứ
   * tự trung tính, `third*` là người tiếp theo — thuần tự thứ tự hiển thị.
   */
  function extractStudentShiftsFromSchedule(mssv, scheduleObj) {
    if (!scheduleObj || !mssv) return [];
    // Số tuần lấy từ CHÍNH bản lưu (`weekNumber`), không từ vị trí trong mảng:
    // một mảng tuần thưa hoặc đã xếp lại sẽ làm mọi nhãn "Tuần N", mọi lựa
    // chọn trong hộp thoại Đổi Ca và cả lịch sử ca trực lệch đi đúng chỗ hổng.
    let weekTables = [];
    if (scheduleObj.weeks && scheduleObj.weeks.length > 0) {
      weekTables = scheduleObj.weeks.map((w, idx) => ({
        table: w && w.scheduleTable,
        weekNum: parseInt(w && w.weekNumber, 10) || (idx + 1)
      }));
    } else {
      if (scheduleObj.week1) weekTables.push({ table: scheduleObj.week1.scheduleTable, weekNum: 1 });
      if (scheduleObj.week2) weekTables.push({ table: scheduleObj.week2.scheduleTable, weekNum: 2 });
      if (scheduleObj.scheduleTable) {
        weekTables.push({ table: scheduleObj.scheduleTable, weekNum: weekTables.length + 1 });
      }
    }

    const myShifts = [];
    weekTables.forEach(({ table, weekNum }) => {
      if (!table) return;
      Object.entries(table).forEach(([shiftId, slot]) => {
        if (!slot) return;
        const members = slotMemberList(slot);
        // `.trim()` + String(): phải so khớp GIỐNG HỆT slotHasLookupMssv(),
        // nếu không một MSSV lưu kèm khoảng trắng (dữ liệu cũ hoặc payload từ
        // Cloud) sẽ được TÔ ĐỎ trên bảng mà dòng kết quả lại báo "không tìm
        // thấy ca trực" — hai kênh nói ngược nhau về cùng một ô.
        const myIndex = members.findIndex(m => String(m.studentId || '').trim().toLowerCase() === mssv);
        if (myIndex < 0) return;
        const self = members[myIndex];
        const others = members.filter((m, i) => i !== myIndex);
        const partner = others[0] || null;
        const extra = others[1] || null;
        myShifts.push({
          shiftId,
          weekNum,
          shift: slot.shiftInfo || { dayName: shiftId.split('_')[0], period: shiftId.split('_')[1] === 'S' ? 'Sáng' : 'Chiều', time: shiftId.split('_')[1] === 'S' ? '07:30 - 11:30' : '13:00 - 16:30' },
          capacity: slot.capacity === 1 || slot.capacity === 3 ? slot.capacity : 2,
          selfName: self.fullName || '',
          selfMssv: self.studentId || '',
          selfPhone: self.phone || '',
          partnerName: partner ? partner.fullName : 'Chưa có bạn trực cùng',
          partnerMssv: partner ? partner.studentId : '',
          partnerPhone: partner ? partner.phone : '',
          thirdName: extra ? extra.fullName : '',
          thirdMssv: extra ? extra.studentId : '',
          thirdPhone: extra ? extra.phone : ''
        });
      });
    });
    return myShifts;
  }

  /**
   * Tra cứu MSSV: TÔ ĐỎ mọi ca của MSSV đó trên bảng lịch trực đang xem và
   * trên agenda điện thoại, rồi báo số ca bằng một dòng chữ.
   *
   * Không còn dựng "Thẻ Lịch Trực Cộng Tác Viên" nữa (yêu cầu của chủ sở hữu):
   * người tra cứu chỉ cần thấy ngay mình trực ô nào trong tháng, ngay trên
   * bảng họ đang đọc, không phải đọc lại một thẻ riêng bên dưới.
   *
   * MSSV đang tra cứu nằm trong state của module, KHÔNG ghi vào localStorage.
   */
  function handleLookupMySchedule() {
    const raw = elements.inputLookupMssv ? String(elements.inputLookupMssv.value || '').trim() : '';
    if (!raw) {
      // Ô trống = bỏ tô: vừa nhắc bằng toast, vừa dọn phần tô đỏ đang treo.
      showToast('Vui lòng nhập MSSV để tra cứu!', 'warning');
      elements.inputLookupMssv?.focus();
      clearLookupHighlight({ silent: true });
      return;
    }

    // Chưa có lịch nào được công bố thì không có gì để tô. Chỉ xét THÁNG ĐANG
    // ÁP DỤNG: lịch lưu trữ tháng trước không còn xem được trên trang này, nên
    // nó không được làm tắt câu "chưa công bố" rồi báo sai "không tìm thấy".
    const currentSched = currentPublishedSchedule();
    if (!currentSched) {
      lookupMssv = '';
      lookupMssvRaw = '';
      currentLookupShifts = [];
      renderLookupNotPublished();
      return;
    }

    lookupMssvRaw = raw;
    lookupMssv = raw.toLowerCase();

    // Giữ state cho hộp thoại Đổi Ca (nó điền sẵn MSSV vừa tra cứu).
    currentLookupShifts = extractStudentShiftsFromSchedule(lookupMssv, currentSched);
    currentLookupStudent = { studentId: raw, fullName: lookupStudentName(raw) };

    // Vẽ lại lịch: phần tô đỏ và dòng kết quả đều do renderCommonSchedule lo,
    // nên chuyển tuần / chuyển tháng / dữ liệu Cloud về đều tự tô lại đúng.
    renderCommonSchedule();
  }

  /**
   * Họ tên của MSSV tra cứu, chỉ để điền sẵn hộp thoại Đổi Ca.
   * Không hiển thị ở bảng lịch trực và không suy ra phân loại nào (H24).
   */
  function lookupStudentName(mssvRaw) {
    const key = String(mssvRaw || '').trim().toLowerCase();
    if (!key) return '';
    try {
      const hit = loadAllStudents()
        .find(s => s.studentId && String(s.studentId).trim().toLowerCase() === key);
      if (hit && hit.fullName) return hit.fullName;
    } catch (e) {}
    const fromShift = (currentLookupShifts || []).find(s => s.selfName);
    return (fromShift && fromShift.selfName) || '';
  }

  // ==========================================================================
  // LỊCH SỬ CA TRỰC CÁ NHÂN (tổng hợp nhiều tháng)
  // ==========================================================================

  /** Số tháng tối đa đưa vào lịch sử (chống phình DOM khi kho lưu trữ quá dài). */
  const SHIFT_HISTORY_MAX_MONTHS = 24;

  /** '2026-10' — khoá tháng dùng chung với kho lưu trữ của Admin. */
  function monthKeyOf(month, year) {
    const m = parseInt(month, 10);
    const y = parseInt(year, 10);
    if (!m || !y) return '';
    return `${y}-${String(m).padStart(2, '0')}`;
  }

  /** Chuẩn hoá mốc tháng từ khoá 'YYYY-MM' hoặc từ chính object lịch. */
  function resolveMonthMeta(rawKey, schedule) {
    let month = null;
    let year = null;
    const match = /^(\d{4})-(\d{1,2})$/.exec(String(rawKey || '').trim());
    if (match) {
      year = parseInt(match[1], 10);
      month = parseInt(match[2], 10);
    }
    if ((!month || !year) && schedule && typeof schedule === 'object') {
      month = parseInt(schedule.month, 10) || null;
      year = parseInt(schedule.year, 10) || null;
    }
    if (!month || !year || month < 1 || month > 12) return null;
    return {
      key: monthKeyOf(month, year),
      month,
      year,
      label: formatMonthLabel(month, year)
    };
  }

  /**
   * Gom mọi lịch tháng đang có trên máy: kho lưu trữ ALL_MONTHS, các bản sao
   * lưu web, tháng đang áp dụng và cache tháng liền trước.
   *
   * KHÔNG gọi getPrevMonthSchedule() ở đây vì hàm đó có thể tự sinh lịch mẫu —
   * đưa dữ liệu tự sinh vào "lịch sử đã trực" là bịa lịch sử.
   */
  function collectArchivedMonthSchedules() {
    const byKey = new Map();

    const accept = (rawKey, schedule, source) => {
      if (!schedule || typeof schedule !== 'object') return;
      const meta = resolveMonthMeta(rawKey, schedule);
      if (!meta) return;
      const existing = byKey.get(meta.key);
      // Nguồn thật (archive/current/previous) thắng bản sao lưu.
      if (existing && existing.source !== 'backup' && source === 'backup') return;
      byKey.set(meta.key, Object.assign(meta, { schedule, source }));
    };

    // 1. Kho lưu trữ toàn bộ tháng do Admin ghi khi chuyển kỳ
    try {
      const rawAll = localStorage.getItem(STORAGE_KEYS.ALL_MONTHS);
      if (rawAll) {
        const all = JSON.parse(rawAll) || {};
        Object.entries(all).forEach(([key, entry]) => {
          if (!entry) return;
          accept(key, entry.schedule || entry, 'archive');
        });
      }
    } catch (e) {
      // Kho lưu trữ hỏng (JSON lỗi, hết quota...) → coi như chưa có tháng nào.
      // Không log kèm stack: đây là dữ liệu cũ của máy, không phải lỗi code.
      console.warn('[Portal] Bỏ qua kho lưu trữ tháng không đọc được.');
    }

    // 2. Bản sao lưu web (mỗi bản chứa payload.monthSchedule)
    try {
      const rawBackups = localStorage.getItem(STORAGE_KEYS.WEB_BACKUPS);
      if (rawBackups) {
        const backups = JSON.parse(rawBackups) || [];
        backups.forEach(b => {
          const sched = b && b.payload && b.payload.monthSchedule;
          if (sched) accept(b.monthKey || b.key, sched, 'backup');
        });
      }
    } catch (e) {}

    // 3. Tháng đang áp dụng
    const cur = getActiveMonth();
    accept(monthKeyOf(cur.month, cur.year), readMonthScheduleStore(), 'current');

    // 4. Cache tháng liền trước (chỉ đọc, không tự sinh)
    const prev = getPrevActiveMonth();
    try {
      const cachedPrev = localStorage.getItem(STORAGE_KEYS.PREV_MONTH_SCHEDULE);
      if (cachedPrev) {
        const parsed = JSON.parse(cachedPrev);
        if (parsed
          && parseInt(parsed.month, 10) === prev.month
          && parseInt(parsed.year, 10) === prev.year) {
          accept(monthKeyOf(prev.month, prev.year), parsed, 'previous');
        }
      }
    } catch (e) {}

    // Mới nhất lên đầu (khoá 'YYYY-MM' so sánh chuỗi là đủ)
    return Array.from(byKey.values()).sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
  }

  /**
   * Ngày diễn ra ca trực, suy ra từ MonthCalendarHelper.
   * shiftId dạng 'T2_S' -> lấy ngày Thứ Hai của tuần tương ứng.
   */
  function resolveShiftDate(year, month, weekNum, shiftId, schedule) {
    const dayKey = String(shiftId || '').split('_')[0];
    if (!dayKey) return null;

    let weeks = [];
    try {
      // Lịch của CHÍNH tháng đã lưu (D3): tháng lưu trữ 4 tuần không được đọc
      // bằng lịch 5 tuần hiện hành, và ngược lại.
      weeks = (schedule ? storedWeeksConfig(schedule, month, year) : buildMonthWeeksConfig(month, year)) || [];
    } catch (e) {
      return null;
    }

    const week = weeks[parseInt(weekNum, 10) - 1];
    const day = week && week.days ? week.days[dayKey] : null;
    if (!day) return null;

    // `fullDate` mang ĐỦ NĂM, nên ca ngày 01/01 của tuần cuối tháng 12 ra
    // 01/01/2027. Dựng ngày từ 'DD/MM' + năm của tháng cho ra 01/01/2026 và
    // lịch sử ca trực dán nhãn "✓ Đã qua" cho một ca còn chưa tới.
    const fromFull = parseIsoDateLocal(day.fullDate);
    if (fromFull) return fromFull;

    const parts = String(day.dateStr || '').split('/');
    if (parts.length !== 2) return null;
    const d = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (!d || !m) return null;
    return new Date(year, m - 1, d);
  }

  /** Gắn nhãn ngày và trạng thái thời gian (sắp tới / hôm nay / đã qua). */
  function decorateHistoryShift(shift, monthMeta) {
    shift.timing = 'unknown';
    shift.dateLabel = '';

    const date = resolveShiftDate(
      monthMeta.year, monthMeta.month, shift.weekNum, shift.shiftId, monthMeta.schedule
    );
    if (date && !isNaN(date.getTime())) {
      shift.dateLabel = `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const diffDays = Math.round((date.getTime() - today.getTime()) / 86400000);
      if (diffDays > 0) shift.timing = 'upcoming';
      else if (diffDays === 0) shift.timing = 'today';
      else shift.timing = 'past';
    }
    return shift;
  }

  /**
   * Tổng hợp lịch sử trực của một MSSV trên toàn bộ các tháng lưu trong máy.
   * Hàm thuần (chỉ đọc localStorage) — không ghi gì, không gọi mạng.
   */
  function buildStudentShiftHistory(mssv, options) {
    const target = String(mssv || '').trim().toLowerCase();
    const limit = (options && options.limit) || SHIFT_HISTORY_MAX_MONTHS;
    const history = {
      mssv: target,
      months: [],
      totalShifts: 0,
      totalMonths: 0,
      upcomingShifts: 0,
      passedShifts: 0,
      limited: false
    };
    if (!target) return history;

    const all = collectArchivedMonthSchedules();
    const picked = all.slice(0, limit);
    history.limited = all.length > picked.length;

    picked.forEach(meta => {
      const shifts = extractStudentShiftsFromSchedule(target, meta.schedule);
      if (!shifts || shifts.length === 0) return;

      const decorated = shifts
        .map(s => decorateHistoryShift(s, meta))
        .sort((a, b) => {
          if (a.date && b.date) return a.date - b.date;
          if (a.date) return -1;
          if (b.date) return 1;
          return (a.weekNum - b.weekNum) || String(a.shiftId).localeCompare(String(b.shiftId));
        });

      decorated.forEach(s => {
        if (s.timing === 'upcoming' || s.timing === 'today') history.upcomingShifts++;
        else if (s.timing === 'past') history.passedShifts++;
      });

      history.months.push(Object.assign({}, meta, { shifts: decorated, count: decorated.length }));
      history.totalShifts += decorated.length;
    });

    history.totalMonths = history.months.length;
    return history;
  }

  const HISTORY_TIMING_LABELS = {
    upcoming: { text: '⏳ Sắp tới', cls: 'upcoming' },
    today: { text: '📍 Hôm nay', cls: 'today' },
    past: { text: '✓ Đã qua', cls: 'past' },
    unknown: { text: '', cls: 'unknown' }
  };

  /** Khối "Lịch sử ca trực" hiển thị trong Thẻ Cá Nhân. */
  function renderShiftHistorySection(history) {
    const head = `
      <div class="shift-history-head">
        <h4>📜 Lịch sử ca trực của bạn</h4>
        <span class="shift-history-count">${history ? `${history.totalMonths} tháng · ${history.totalShifts} ca` : '0 ca'}</span>
      </div>
    `;

    if (!history || history.totalMonths === 0) {
      return `
        <div class="shift-history-card" id="student-shift-history">
          ${head}
          <div class="shift-history-empty">
            Chưa có dữ liệu ca trực từ các tháng trước. Khi Ban Điều Hành chốt lịch,
            ca trực của bạn sẽ được lưu vào đây để tra cứu lại.
          </div>
        </div>
      `;
    }

    const activeMonth = getActiveMonth();
    const activeKey = monthKeyOf(activeMonth.month, activeMonth.year);

    const monthsHtml = history.months.map(m => {
      const isActive = m.key === activeKey;
      const shiftsHtml = m.shifts.map(s => {
        const badge = HISTORY_TIMING_LABELS[s.timing] || HISTORY_TIMING_LABELS.unknown;
        return `
          <li class="history-shift-item timing-${badge.cls}">
            <span class="history-shift-week">Tuần ${escapeHtml(String(s.weekNum))}</span>
            <span class="history-shift-main">
              <strong>${escapeHtml(s.shift.dayName)}</strong>
              <span class="history-shift-time">${escapeHtml(s.shift.period)} · ${escapeHtml(s.shift.time)}</span>
            </span>
            ${s.dateLabel ? `<span class="history-shift-date">${escapeHtml(s.dateLabel)}</span>` : ''}
            ${badge.text ? `<span class="history-shift-badge">${badge.text}</span>` : ''}
          </li>
        `;
      }).join('');

      return `
        <details class="shift-history-month"${isActive ? ' open' : ''}>
          <summary>
            <span class="history-month-label">${escapeHtml(m.label)}</span>
            ${isActive ? '<span class="history-month-tag">Kỳ hiện tại</span>' : ''}
            <span class="history-month-count">${m.count} ca</span>
          </summary>
          <ul class="history-shift-list">${shiftsHtml}</ul>
        </details>
      `;
    }).join('');

    return `
      <div class="shift-history-card" id="student-shift-history">
        ${head}
        <div class="shift-history-stats">
          <div class="history-stat">
            <span class="history-stat-value">${history.totalShifts}</span>
            <span class="history-stat-label">Tổng ca đã nhận</span>
          </div>
          <div class="history-stat">
            <span class="history-stat-value">${history.totalMonths}</span>
            <span class="history-stat-label">Số tháng tham gia</span>
          </div>
          <div class="history-stat">
            <span class="history-stat-value">${history.upcomingShifts}</span>
            <span class="history-stat-label">Ca sắp tới</span>
          </div>
        </div>
        <div class="shift-history-months">${monthsHtml}</div>
        ${history.limited ? `<div class="shift-history-note">Chỉ hiển thị ${SHIFT_HISTORY_MAX_MONTHS} tháng gần nhất.</div>` : ''}
      </div>
    `;
  }

  /**
   * Quản Lý Modal Đề Xuất Đổi Ca & Nhờ Trực Hộ (Task 26)
   */
  function findStudentAndShiftsByMssv(inputMssv) {
    const mssv = (inputMssv || '').trim().toLowerCase();
    if (!mssv) return { studentInfo: null, myShifts: [], schedulePublished: true };

    // D4: hộp thoại Đổi Ca phải đọc lịch qua ĐÚNG MỘT CỬA với bảng lịch trực và
    // ô tra cứu (readMonthScheduleStore), không đọc thẳng localStorage. Bản
    // công bố lệch lịch — hoặc của tháng khác — bị chốt chặn trả null; đọc
    // thẳng store thì hộp thoại vẫn nạp những ca đó và sinh viên gửi lên Cloud
    // một đề xuất mang cặp (weekNum, shiftId) trỏ vào NGÀY KHÁC ngày thật.
    let weekTables = [];
    let schedulePublished = false;
    try {
      const monthSched = readMonthScheduleStore();
      const sched = monthSched || readLegacyWeekSchedule();
      schedulePublished = !!sched;
      if (monthSched && Array.isArray(monthSched.weeks) && monthSched.weeks.length > 0) {
        // Giữ `weekNumber` của bản lưu: hộp thoại Đổi Ca gửi weekNum lên
        // Cloud, một số tuần lệch là một đề xuất đổi SAI CA.
        weekTables = monthSched.weeks.map((w, idx) => ({
          table: w && w.scheduleTable,
          weekNum: parseInt(w && w.weekNumber, 10) || (idx + 1)
        }));
      } else if (monthSched) {
        if (monthSched.week1) weekTables.push({ table: monthSched.week1.scheduleTable, weekNum: 1 });
        if (monthSched.week2) weekTables.push({ table: monthSched.week2.scheduleTable, weekNum: 2 });
      } else if (sched) {
        weekTables.push({ table: sched.scheduleTable, weekNum: 1 });
      }
    } catch (err) {
      console.error(err);
    }

    let studentInfo = null;
    try {
      const rawStudents = localStorage.getItem(STORAGE_KEYS.STUDENTS);
      if (rawStudents) {
        const list = JSON.parse(rawStudents);
        studentInfo = list.find(s => s.studentId && s.studentId.toLowerCase() === mssv) || null;
      }
    } catch (e) {}

    const myShifts = [];
    function findInTable(table, weekNum) {
      if (!table) return;
      Object.entries(table).forEach(([shiftId, slot]) => {
        if (!slot) return;
        const members = slotMemberList(slot);
        // Cùng cách so khớp với extractStudentShiftsFromSchedule() (trim + hạ
        // chữ thường), để hộp thoại Đổi Ca nạp đúng những ca bảng đang tô đỏ.
        const myIndex = members.findIndex(m => String(m.studentId || '').trim().toLowerCase() === mssv);
        if (myIndex < 0) return;
        const self = members[myIndex];
        const others = members.filter((m, i) => i !== myIndex);
        const partner = others[0] || null;
        const extra = others[1] || null;

        // Không suy ra phân loại từ vị trí trong ca nữa (H24): thẻ cá nhân chỉ
        // cần họ tên + MSSV.
        if (!studentInfo) {
          studentInfo = {
            studentId: self.studentId,
            fullName: self.fullName,
            phone: self.phone || ''
          };
        }

        myShifts.push({
          shiftId,
          weekNum,
          shift: slot.shiftInfo,
          capacity: slot.capacity === 1 || slot.capacity === 3 ? slot.capacity : 2,
          partnerName: partner ? partner.fullName : 'Chưa có bạn trực cùng',
          partnerMssv: partner ? partner.studentId : '',
          partnerPhone: partner ? partner.phone : '',
          thirdName: extra ? extra.fullName : '',
          thirdMssv: extra ? extra.studentId : ''
        });
      });
    }

    weekTables.forEach(({ table, weekNum }) => {
      findInTable(table, weekNum);
    });

    return { studentInfo, myShifts, schedulePublished };
  }

  function loadStudentShiftsForSwap(mssv, preselectedShiftId = null, preselectedWeek = null) {
    if (!mssv) return;
    const { studentInfo, myShifts, schedulePublished } = findStudentAndShiftsByMssv(mssv);

    if (elements.inputSwapSenderMssv) {
      elements.inputSwapSenderMssv.value = mssv;
    }

    // Chưa có lịch công bố nào đọc được (chưa xếp, hoặc bản công bố bị chốt
    // chặn D4 vì lệch lịch / sai tháng): nói ĐÚNG lý do và không mở một ca nào
    // để chọn. Đây cũng là câu mà bảng lịch trực và ô tra cứu đang hiện.
    if (!schedulePublished) {
      currentLookupStudent = studentInfo || null;
      currentLookupShifts = [];
      if (elements.swapSenderStatusMsg) {
        elements.swapSenderStatusMsg.innerHTML = `<span class="sv-swap-status-line sv-swap-status-line--warn">${svIcon('info')}<span>Lịch trực chính thức của tháng này <strong>chưa được công bố</strong>. Ban Điều Hành đang hoàn thiện phân công ca trực — bạn chưa thể đề xuất đổi ca.</span></span>`;
      }
      if (elements.swapSenderRoleBadge) elements.swapSenderRoleBadge.style.display = 'none';
      if (elements.selectMyShift) {
        elements.selectMyShift.innerHTML = `<option value="">-- Lịch trực chưa được công bố --</option>`;
      }
      if (elements.swapMyHistorySection) elements.swapMyHistorySection.style.display = 'none';
      return;
    }

    if (!studentInfo && myShifts.length === 0) {
      if (elements.swapSenderStatusMsg) {
        elements.swapSenderStatusMsg.innerHTML = `<span class="sv-swap-status-line sv-swap-status-line--error">${svIcon('alert')}<span>Không tìm thấy sinh viên hoặc ca trực nào với MSSV: <strong>${escapeHtml(mssv)}</strong>. Bạn vui lòng kiểm tra lại mã số.</span></span>`;
      }
      if (elements.swapSenderRoleBadge) elements.swapSenderRoleBadge.style.display = 'none';
      if (elements.selectMyShift) {
        elements.selectMyShift.innerHTML = `<option value="">-- Không có ca trực khả dụng để đổi --</option>`;
      }
      if (elements.swapMyHistorySection) elements.swapMyHistorySection.style.display = 'none';
      return;
    }

    currentLookupStudent = studentInfo || { studentId: mssv, fullName: 'Sinh viên ' + mssv };
    currentLookupShifts = myShifts;

    if (elements.swapSenderRoleBadge) {
      elements.swapSenderRoleBadge.style.display = 'none';
    }

    if (myShifts.length === 0) {
      if (elements.swapSenderStatusMsg) {
        elements.swapSenderStatusMsg.innerHTML = `<span class="sv-swap-status-line sv-swap-status-line--warn">${svIcon('info')}<span>Chào <strong>${escapeHtml(currentLookupStudent.fullName)}</strong>! Bạn chưa được xếp ca trực nào trong lịch tháng này nên chưa thể đổi ca.</span></span>`;
      }
      if (elements.selectMyShift) {
        elements.selectMyShift.innerHTML = `<option value="">-- Bạn chưa có ca trực nào để đổi --</option>`;
      }
    } else {
      if (elements.swapSenderStatusMsg) {
        elements.swapSenderStatusMsg.innerHTML = `<span class="sv-swap-status-line sv-swap-status-line--ok">${svIcon('check-circle')}<span>Chào <strong>${escapeHtml(currentLookupStudent.fullName)}</strong>! Đã tìm thấy <strong>${myShifts.length}</strong> ca trực sẵn sàng hoán đổi.</span></span>`;
      }

      if (elements.selectMyShift) {
        elements.selectMyShift.innerHTML = myShifts.map(s => {
          const val = `${s.weekNum}__${s.shiftId}`;
          const isSelected = (preselectedShiftId === s.shiftId && preselectedWeek === s.weekNum);
          const hasPartner = !!s.partnerName && s.partnerName !== 'Chưa có bạn trực cùng';
          const companions = [];
          if (hasPartner) companions.push(`Trực cùng: ${s.partnerName}`);
          if (s.thirdName) companions.push(`Cùng ca: ${s.thirdName}`);
          const companionText = companions.length ? companions.join(' · ') : 'Ca 1 người trực';
          return `<option value="${val}" ${isSelected ? 'selected' : ''}>
            Tuần ${s.weekNum} - ${escapeHtml(s.shift?.dayName || '')} (${escapeHtml(s.shift?.period || '')}: ${escapeHtml(s.shift?.time || '')}) | ${escapeHtml(companionText)}
          </option>`;
        }).join('');
      }
    }

    // Nạp danh sách các CTV khác vào select target (Không hiển thị phân loại vai trò)
    let allStudents = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
      if (raw) allStudents = JSON.parse(raw);
    } catch (e) {}

    const otherStudents = allStudents.filter(s => s.studentId && s.studentId.toLowerCase() !== mssv.toLowerCase());
    if (elements.selectTargetStudent) {
      if (otherStudents.length === 0) {
        elements.selectTargetStudent.innerHTML = `<option value="">-- Chưa có CTV khác trong danh sách --</option>`;
      } else {
        elements.selectTargetStudent.innerHTML = `
          <option value="">-- Chọn bạn CTV nhận đổi hoặc trực thay --</option>
          ${otherStudents.map(s => `
            <option value="${escapeHtml(s.studentId)}" data-name="${escapeHtml(s.fullName)}">
              ${escapeHtml(s.fullName)} (${escapeHtml(s.studentId)})
            </option>
          `).join('')}
        `;
      }
    }

    // Hiển thị lịch sử đề xuất của sinh viên này
    renderMySwapHistory(mssv);
  }

  function renderMySwapHistory(mssv) {
    if (!elements.swapMyHistorySection || !elements.swapMyHistoryList) return;
    let allSwaps = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
      if (raw) allSwaps = JSON.parse(raw);
    } catch (e) {}

    const myRequests = allSwaps.filter(r => r.studentId && r.studentId.toLowerCase() === mssv.toLowerCase());
    if (myRequests.length === 0) {
      elements.swapMyHistorySection.style.display = 'none';
      return;
    }

    elements.swapMyHistorySection.style.display = 'block';
    elements.swapMyHistoryList.innerHTML = myRequests.map(r => {
      // Pill trạng thái dùng chung công thức 2.7e (.swap-status-pill): luôn có
      // CHỮ bên cạnh icon, nên màu không phải kênh thông tin duy nhất.
      let statusBadge = `<span class="swap-status-pill swap-status-pending">${svIcon('clock')}<span>Đang chờ BĐH duyệt</span></span>`;
      if (r.status === 'approved') {
        statusBadge = `<span class="swap-status-pill swap-status-approved">${svIcon('check')}<span>Đã phê duyệt</span></span>`;
      } else if (r.status === 'rejected') {
        statusBadge = `<span class="swap-status-pill swap-status-rejected">${svIcon('x')}<span>Đã từ chối</span></span>`;
      }

      return `
        <div class="sv-swap-history-item">
          <div class="sv-swap-history-main">
            <div class="sv-swap-history-shift">
              ${r.swapType === 'cover' ? `${svIcon('users')}<span>Nhờ trực hộ</span>` : `${svIcon('swap')}<span>Đổi ca</span>`}: Tuần ${r.weekNum} (${escapeHtml(r.shiftName)})
            </div>
            <div class="sv-swap-history-meta">
              Người nhận: <strong>${escapeHtml(r.targetStudentName || r.targetStudentId)}</strong> | Lý do: ${escapeHtml(r.reason)}
            </div>
          </div>
          <div>${statusBadge}</div>
        </div>
      `;
    }).join('');
  }

  function openSwapModal(preselectedShiftId = null, preselectedWeek = null, specificMssv = null) {
    if (elements.modalSwap) {
      elements.modalSwap.style.display = 'flex';
      elements.modalSwap.classList.add('active');
    }

    setSwapType('swap');
    if (elements.inputSwapReason) elements.inputSwapReason.value = '';

    const targetMssv = (specificMssv || 
      elements.inputSwapSenderMssv?.value.trim() || 
      currentLookupStudent?.studentId || 
      elements.inputStudentId?.value.trim() || 
      elements.inputLookupMssv?.value.trim() || '').trim();

    if (targetMssv) {
      loadStudentShiftsForSwap(targetMssv, preselectedShiftId, preselectedWeek);
    } else {
      if (elements.inputSwapSenderMssv) {
        elements.inputSwapSenderMssv.value = '';
        setTimeout(() => elements.inputSwapSenderMssv?.focus(), 100);
      }
      if (elements.swapSenderStatusMsg) {
        elements.swapSenderStatusMsg.innerHTML = `💡 Vui lòng nhập MSSV của bạn và bấm <strong>Tải Ca Trực</strong> để tiếp tục.`;
      }
      if (elements.swapSenderRoleBadge) elements.swapSenderRoleBadge.style.display = 'none';
      if (elements.selectMyShift) {
        elements.selectMyShift.innerHTML = `<option value="">-- Vui lòng nhập MSSV và bấm Tải Ca Trực ở trên --</option>`;
      }
      if (elements.swapMyHistorySection) elements.swapMyHistorySection.style.display = 'none';
    }
  }

  function closeSwapModal() {
    if (elements.modalSwap) {
      elements.modalSwap.style.display = 'none';
      elements.modalSwap.classList.remove('active');
    }
  }

  function setSwapType(type) {
    if (elements.inputSwapType) elements.inputSwapType.value = type;
    if (elements.typeOptSwap) elements.typeOptSwap.classList.toggle('active', type === 'swap');
    if (elements.typeOptCover) elements.typeOptCover.classList.toggle('active', type === 'cover');
    if (elements.swapTargetHint) {
      elements.swapTargetHint.textContent = type === 'swap' 
        ? 'Chọn bạn bạn muốn hoán đổi ca cùng.'
        : 'Chọn bạn CTV bạn nhờ vào trực thay ca này cho mình.';
    }
  }

  function handleSwapFormSubmit(e) {
    e.preventDefault();
    if (!currentLookupStudent) {
      showToast('Vui lòng nhập MSSV và bấm "Tải Ca Trực" trước!', 'warning');
      elements.inputSwapSenderMssv?.focus();
      return;
    }

    const myShiftVal = elements.selectMyShift ? elements.selectMyShift.value : '';
    const targetStudentId = elements.selectTargetStudent ? elements.selectTargetStudent.value : '';
    const reason = elements.inputSwapReason ? elements.inputSwapReason.value.trim() : '';
    const swapType = elements.inputSwapType ? elements.inputSwapType.value : 'swap';

    if (!myShiftVal) {
      showToast('Vui lòng chọn ca trực của bạn cần đổi!', 'warning');
      return;
    }
    if (!targetStudentId) {
      showToast('Vui lòng chọn bạn CTV nhận đổi hoặc trực thay!', 'warning');
      return;
    }
    if (!reason) {
      showToast('Vui lòng điền lý do đổi ca / nhờ trực!', 'warning');
      elements.inputSwapReason?.focus();
      return;
    }

    const [weekNumStr, shiftId] = myShiftVal.split('__');
    const weekNum = parseInt(weekNumStr, 10) || 1;
    const targetOpt = elements.selectTargetStudent.selectedOptions[0];
    const targetName = targetOpt?.getAttribute('data-name') || targetStudentId;

    const currentShiftObj = currentLookupShifts.find(s => s.shiftId === shiftId && s.weekNum === weekNum);
    const shiftName = currentShiftObj ? `${currentShiftObj.shift.dayName} (${currentShiftObj.shift.period})` : shiftId;

    const newRequest = {
      id: 'swap_' + Date.now(),
      createdAt: new Date().toISOString(),
      studentId: currentLookupStudent.studentId,
      studentName: currentLookupStudent.fullName,
      // H24: cổng sinh viên KHÔNG biết (và không được biết) phân loại của ai,
      // nên đề xuất đổi ca không mang theo trường vai trò nào.
      swapType, // 'swap' | 'cover'
      weekNum,
      shiftId,
      shiftName,
      targetStudentId,
      targetStudentName: targetName,
      reason,
      status: 'pending',
      adminNote: ''
    };

    let allSwaps = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
      if (raw) allSwaps = JSON.parse(raw);
    } catch (e) {}

    allSwaps.unshift(newRequest);
    localStorage.setItem(STORAGE_KEYS.SWAP_REQUESTS, JSON.stringify(allSwaps));

    // Gửi yêu cầu lên Cloud để cán bộ duyệt (trang sinh viên không ghi dữ liệu riêng tư).
    if (window.CloudSyncManager && typeof window.CloudSyncManager.submitSwap === 'function') {
      window.CloudSyncManager.submitSwap(newRequest).then(res => {
        if (!res || !res.success) {
          showToast(
            '⚠️ Đã lưu trên máy này nhưng chưa gửi được lên Đám mây: '
              + ((res && res.error) || 'không rõ nguyên nhân'),
            'warning',
            7000
          );
        }
      }).catch(err => {
        console.warn('[Student] Gửi đề xuất đổi ca lên Cloud thất bại:', err && err.message);
      });
    }

    // Thông báo đồng bộ sang trang Admin
window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: [STORAGE_KEYS.SWAP_REQUESTS] } }));

    closeSwapModal();
    showToast('Đã gửi đề xuất đến Ban Điều Hành! Bạn có thể theo dõi trạng thái trong hộp thoại Đổi Ca.', 'success');
  }

  // API nội bộ cho bộ kiểm thử tự động (không dùng trong giao diện).
  // processStudentRegistration chỉ được gọi qua sự kiện submit của form,
  // nên không có cách nào test trực tiếp mà không chạy cả giao diện.
  window.studentTestHelper = {
    register: (studentId, monthlyShifts) => {
      if (studentId !== undefined && elements.inputStudentId) {
        elements.inputStudentId.value = studentId;
      }
      if (monthlyShifts) {
        const shape = emptyMonthlyShifts();
        regWeekNumbers().forEach(w => { shape[w] = [...(monthlyShifts[w] || [])]; });
        monthlyAvailableShifts = shape;
      }
      return processStudentRegistration();
    },
    getMonthlyShifts: () => monthlyAvailableShifts,
    // Lịch 4|5 tuần: số tuần N, khung {1…N} và danh sách ca nghỉ lễ của tuần.
    getRegWeekCount: regWeekCount,
    // Các nút chọn nhanh: phải phủ ĐỦ N tuần và né ca nghỉ lễ.
    copyCurrentWeekToMonth: handleQuickCopyCurrentWeekToMonth,
    quickMorningAllMonth: handleQuickMorningAllMonth,
    quickAfternoonAllMonth: handleQuickAfternoonAllMonth,
    clearCurrentWeekShifts,
    // Chạy lại mỗi 30 giây trong giao diện: không được mở lại ô nghỉ lễ.
    evaluateRegistrationWindow,
    getEmptyMonthlyShifts: emptyMonthlyShifts,
    getClosedShiftIdsOfRegWeek: closedShiftIdsOfRegWeek,
    // Admin chuyển kỳ ở tab khác: đây là hàm mà listener 'storage' gọi, nên
    // test mô phỏng được việc N đổi ngay giữa phiên đăng ký.
    syncMonthLabelsUI,
    // Lịch đã lưu là nguồn sự thật cho chính nó (D3) + chốt chặn D4.
    getStoredWeeksConfig: storedWeeksConfig,
    getWeekResultOfSchedule: weekResultOfSchedule,
    isMonthScheduleCalendarStale: monthScheduleCalendarIsStale,
    resolveShiftDate,
    loadAllStudents,
    switchRegWeek,
    renderMonthOverview,
    // Cho test hồi quy: cấu hình tuần (ngày bắt đầu/kết thúc đầy đủ) và
    // lịch tháng trước (chỉ đọc kho lưu trữ, không tự sinh).
    getMonthWeeksConfig: (month, year) => buildMonthWeeksConfig(month, year),
    getPrevMonthSchedule,
    readMonthScheduleStore,
    renderReadOnlyShiftSlot,
    extractStudentShiftsFromSchedule,
    // Điều hướng tuần của lịch trực: hai hàm THUẦN để test mọi mốc khó
    // (giữa tuần, T7, CN, trước/sau tháng, bước qua mép tháng).
    resolveTodayWeek,
    buildTimetableWeekSequence,
    stepWeekSequence,
    // Tuần chứa hôm nay KÈM `position`: test phải bắt được trường hợp hôm nay
    // nằm ngoài tháng đang áp dụng (tuần bị kẹp, không phải "tuần này").
    todayWeekInfo,
    // Trạng thái đang xem + MSSV đang được tô đỏ (chỉ ĐỌC, cho e2e/unit test).
    getTimetableView: () => ({
      month: selectedMonth,
      week: viewWeek,
      lookupMssv,
      viewWeekCount: lookupViewWeekCount,
      monthCount: lookupMonthCount
    }),
    stepTimetableWeek,
    goToTodayWeek,
    handleLookupMySchedule,
    // Dữ liệu lịch đổi ở nền: phải vẽ lại theo STATE, không đọc ô nhập.
    refreshLookupAfterDataChange,
    clearLookupHighlight,
    // H24: đọc người trực của một ca ở dạng trung tính (chấp nhận cả payload cũ)
    slotMemberList,
    // Mục "Sự kiện mở đăng ký" (bước E8): cho test dựng lại bảng với dữ liệu giả.
    renderEventBoard: () => {
      evBoardMap = readEventBoardStore();
      renderEventBoard();
    },
    setEventBoardState: (next) => {
      const patch = next && typeof next === 'object' ? next : {};
      if (patch.board !== undefined) evBoardMap = patch.board;
      if (patch.seats !== undefined) evSeatMap = patch.seats;
      if (patch.mssv !== undefined) evMssv = String(patch.mssv || '');
      if (patch.uid !== undefined) evMyUid = String(patch.uid || '');
      if (patch.groups !== undefined) evMyGroups = patch.groups;
      if (patch.regs !== undefined) evMyRegs = patch.regs;
      renderEventBoard();
    },
    getEventBoardCardHtml: () => {
      const list = document.getElementById('ev-list');
      return list ? String(list.innerHTML || '') : '';
    },
    findStudentAndShiftsByMssv,
    // #12: lịch sử ca trực nhiều tháng
    buildShiftHistory: (mssv, options) => buildStudentShiftHistory(mssv, options),
    collectArchivedMonthSchedules,
    renderShiftHistorySection
  };

  window.studentOpenSwapModal = (shiftId = null, weekNum = null, specificMssv = null) => {
    openSwapModal(shiftId, weekNum, specificMssv);
  };

  window.studentOpenSwapDirectly = (specificMssv = null) => {
    openSwapModal(null, null, specificMssv);
  };

  function showToast(message, type = 'info', duration) {
    // LỖI phải được đọc NGAY bởi trình đọc màn hình, không phải đợi đến
    // khi trình đọc rảnh (vùng toast là aria-live="polite").
    if (type === 'error' && window.ModalA11y && typeof window.ModalA11y.announceAlert === 'function') {
      window.ModalA11y.announceAlert(String(message).replace(/<[^>]*>/g, ''));
    }

    if (!elements.toastContainer) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    if (type === 'error') toast.setAttribute('role', 'alert');
    // Bắt buộc escapeHtml: message có thể chứa tên/MSSV do người dùng nhập.
    toast.innerHTML = `
      <span>${type === 'success' ? '✓' : (type === 'error' ? '✕' : 'ℹ')}</span>
      <span>${escapeHtml(String(message))}</span>
    `;

    // S6: nút đóng thật. Chèn TRƯỚC toastContainer.appendChild, vì
    // regression_guard 8.1c chỉ đọc đoạn mã từ `function showToast(` tới dòng
    // appendChild — và vì người đọc chậm hoặc người dùng trình đọc màn hình
    // không nên bị ép chờ hết thời lượng mới dọn được thông báo.
    // Nút được THÊM VÀO, không thay chữ của thông điệp: smoke.spec.js đọc
    // textContent của #toast-container.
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

    // Tôn trọng tham số thời lượng thay vì luôn cứng 3.2 giây.
    const lifetime = Number(duration) > 0 ? Number(duration) : 3200;

    hideTimer = setTimeout(dismiss, lifetime);
  }

  // Quản lý Chế độ Sáng / Tối (Dark / Light Theme Switcher)
  function initThemeToggle() {
    const btnLight = document.getElementById('btn-theme-light');
    const btnDark = document.getElementById('btn-theme-dark');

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
      // Hai kênh cho hai đối tượng đọc: class .active cho CSS (công thức button
      // group M3 chọn theo CẢ .active và [aria-pressed="true"]), aria-pressed
      // cho trình đọc màn hình — trước S1 nút chỉ có class, nên người dùng
      // trình đọc không biết giao diện nào đang bật.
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
   * SỰ KIỆN MỞ ĐĂNG KÝ (mục #section-student-events)
   * ==========================================================================
   * Cổng sinh viên KHÔNG biết phân loại cộng tác viên, và không bao giờ nói tới
   * nó (H24). Bảng sự kiện công khai chỉ có mã chỗ mờ ('a' / 'p' / 'q'), xáo
   * trộn theo từng sự kiện; con số duy nhất được hiện là:
   *   - trước khi nhập MSSV: TỔNG số chỗ còn lại của sự kiện;
   *   - sau khi nhập MSSV đúng: số chỗ còn lại DÀNH CHO BẠN.
   * Không có chữ nào nói "bạn thuộc nhóm nào", và không bao giờ hiện con số của
   * người khác.
   *
   * Sức chứa do máy chủ thực thi (xem database.rules.json): mỗi chỗ là một khoá
   * ghi được một lần. Giao diện chỉ hiển thị; hết chỗ là Rules từ chối ghi.
   */
  const EVENT_BOARD_KEY = 'ts_event_board_v1';
  const EVENT_REFRESH_MS = 60000;
  // Kéo lại BẢNG sự kiện (không chỉ số chỗ) để tab mở lâu / khôi phục từ
  // bfcache bỏ được sự kiện cán bộ đã xoá hoặc đóng. Quay lại tab / pageshow
  // kéo tối đa một lần mỗi EVENT_BOARD_REPULL_MIN_MS; bộ hẹn giờ thưa hơn.
  const EVENT_BOARD_REPULL_MIN_MS = 60000;
  const EVENT_BOARD_TIMER_PULL_MS = 3 * 60000;
  const EV_WEEKDAYS = ['Chủ Nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];

  let evBoardMap = {};
  let evSeatMap = {};
  let evMyRegs = {};
  let evMyGroups = {};
  let evMyUid = '';
  let evMssv = '';
  let evFullName = '';
  let evPendingAction = '';
  let evBusy = false;
  let evRefreshTimer = null;
  let evLastBoardPullAt = 0;
  let evBoardPullInFlight = null;

  function evBoardApi() {
    return window.EventBoard || null;
  }

  function readEventBoardStore() {
    try {
      const raw = localStorage.getItem(EVENT_BOARD_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function evFormatDate(dateText) {
    const text = String(dateText || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const parts = text.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(d.getTime())) return text;
    const p = (n) => String(n).padStart(2, '0');
    return `${EV_WEEKDAYS[d.getDay()]} ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  }

  function evSetLive(message) {
    const live = document.getElementById('ev-live');
    if (live) live.textContent = String(message || '');
  }

  /** Tìm cộng tác viên theo MSSV trong danh bạ công khai (không có phân loại). */
  function evFindStudent(mssv) {
    const id = String(mssv || '').trim();
    if (!id) return null;
    let list = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
      if (raw) list = JSON.parse(raw) || [];
    } catch (e) {
      list = [];
    }
    if (!Array.isArray(list)) return null;
    return list.find(st => st && String(st.studentId || '').trim() === id) || null;
  }

  /** MSSV đang dùng cho mục sự kiện: ô riêng của mục, hoặc ô MSSV của form tra cứu. */
  function evResolveMssv() {
    const own = document.getElementById('ev-mssv-input');
    const typed = own ? String(own.value || '').trim() : '';
    if (typed) return typed;
    const lookup = document.getElementById('input-studentid');
    return lookup ? String(lookup.value || '').trim() : '';
  }

  function evRemainingText(entry) {
    const api = evBoardApi();
    if (!api) return '';
    const seats = entry.seats || {};
    const seatMap = evSeatMap[entry.id] || {};
    const group = evMssv ? (evMyGroups[entry.id] || '') : '';
    const free = api.countFree(seats, seatMap, group);
    const total = api.countSeatsInGroup(seats, group);
    return group
      ? `Còn ${free}/${total} chỗ dành cho bạn`
      : `Còn ${free}/${total} chỗ`;
  }

  const EV_CHIPS = {
    registered: { text: '✅ Bạn đã đăng ký', cls: 'ev-chip-mine' },
    closed: { text: '⏸️ Đã đóng đăng ký', cls: 'ev-chip-off' },
    expired: { text: '⌛ Hết hạn đăng ký', cls: 'ev-chip-off' },
    full: { text: '🚫 Đã đủ người', cls: 'ev-chip-full' },
    open: { text: '🟢 Đang mở', cls: 'ev-chip-open' }
  };

  function evRenderCard(entry) {
    const api = evBoardApi();
    const seatMap = evSeatMap[entry.id] || {};
    const myReg = evMyRegs[entry.id] || null;
    const group = evMssv ? (evMyGroups[entry.id] || '') : '';
    const status = api.statusOf(entry, seatMap, Date.now(), evMyUid, myReg, group);
    const chip = EV_CHIPS[status] || EV_CHIPS.closed;
    const chipId = `ev-chip-${entry.id}`;
    const pending = evPendingAction === entry.id;

    let action = '';
    if (status === 'registered') {
      action = api.canCancel(entry, Date.now())
        ? `<button type="button" class="btn btn-secondary btn-sm ev-btn ev-action"
              data-ev-id="${escapeHtml(entry.id)}" data-ev-act="cancel"
              aria-describedby="${chipId}">${pending ? 'Bấm lần nữa để xác nhận huỷ' : 'Huỷ đăng ký'}</button>`
        : '<p class="ev-hint">Đăng ký đã đóng, liên hệ Ban Tuyển Sinh để huỷ.</p>';
    } else if (status === 'open') {
      action = `<button type="button" class="btn btn-primary btn-sm ev-btn ev-action"
            data-ev-id="${escapeHtml(entry.id)}" data-ev-act="register"
            aria-describedby="${chipId}">${pending ? 'Bấm lần nữa để xác nhận đăng ký' : 'Đăng ký'}</button>`;
    } else if (status === 'full') {
      action = `<button type="button" class="btn btn-secondary btn-sm ev-btn" aria-disabled="true"
            aria-describedby="${chipId}">Đã đủ người</button>`;
    }

    const timeText = api.formatTimeRangeVi(entry);
    const deadlineText = api.formatDeadlineVi(entry.deadline);
    const openForSignup = status === 'open' || status === 'full';

    return `
      <li class="ev-item">
        <article class="ev-card">
          <h3 class="ev-card-title">${escapeHtml(entry.title || 'Sự kiện')}</h3>
          <p class="ev-card-meta">📅 ${escapeHtml(evFormatDate(entry.date))} · ${escapeHtml(timeText)}</p>
          ${entry.location ? `<p class="ev-card-meta">📍 ${escapeHtml(entry.location)}</p>` : ''}
          ${entry.description ? `<p class="ev-card-desc">${escapeHtml(entry.description)}</p>` : ''}
          <p class="ev-card-seats">${escapeHtml(evRemainingText(entry))}</p>
          ${deadlineText && openForSignup ? `<p class="ev-card-meta">⏰ Hạn đăng ký: ${escapeHtml(deadlineText)}</p>` : ''}
          <p class="ev-chip ${chip.cls}" id="${chipId}">${escapeHtml(chip.text)}</p>
          ${action}
        </article>
      </li>
    `;
  }

  function renderEventBoard() {
    const section = document.getElementById('section-student-events');
    const list = document.getElementById('ev-list');
    const api = evBoardApi();
    if (!section || !list || !api) return;

    const entries = api.listBoardEvents(evBoardMap, Date.now());
    if (entries.length === 0) {
      section.style.display = 'none';
      list.innerHTML = '';
      return;
    }
    section.style.display = 'block';
    list.innerHTML = entries.map(evRenderCard).join('');
  }

  /** Đọc lại số chỗ đã có người (một lần gọi cho cả bảng). */
  async function evRefreshSeats(options) {
    const csm = window.CloudSyncManager;
    const api = evBoardApi();
    if (!csm || !api || typeof csm.readEventSeats !== 'function') return false;

    const res = await csm.readEventSeats();
    if (!res || !res.success) {
      if (options && options.loud) evSetLive('Chưa mở đăng ký trực tuyến.');
      return false;
    }
    evSeatMap = res.seats || {};
    evMyUid = res.uid || evMyUid;

    // Đổi máy/trình duyệt thì chỗ không mang uid hiện tại nữa: đọc bản ghi đăng
    // ký của chính mình (Rules cho chủ MSSV đọc) để vẫn thấy và huỷ được.
    if (evMssv && typeof csm.readMyEventReg === 'function') {
      const ids = api.listBoardEvents(evBoardMap, Date.now()).map(e => e.id);
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (api.mySeat(evSeatMap[id] || {}, evMyUid, null)) {
          evMyRegs[id] = null;
          continue;
        }
        const mine = await csm.readMyEventReg(id, evMssv);
        evMyRegs[id] = (mine && mine.success && mine.reg) ? mine.reg : null;
      }
    }
    renderEventBoard();
    return true;
  }

  /**
   * Kéo lại riêng bảng sự kiện công khai. Có bản mới thì cloud_sync phát
   * `ts:data-changed` (chỉ mang khoá bảng) và listener bên dưới vẽ lại — sự
   * kiện đã xoá biến mất. Kéo lỗi thì bảng đang hiện giữ nguyên.
   * @param {number} minIntervalMs 0 = kéo ngay (bỏ qua giới hạn tần suất).
   * @returns {Promise<boolean>} true nếu bảng vừa đổi.
   */
  function evPullBoard(minIntervalMs) {
    const csm = window.CloudSyncManager;
    if (!csm || typeof csm.pullPublicEventBoard !== 'function') return Promise.resolve(false);
    if (evBoardPullInFlight) return evBoardPullInFlight;
    const now = Date.now();
    if (minIntervalMs > 0 && now - evLastBoardPullAt < minIntervalMs) return Promise.resolve(false);
    evLastBoardPullAt = now;
    evBoardPullInFlight = Promise.resolve()
      .then(() => csm.pullPublicEventBoard())
      .then(res => Boolean(res && res.success && res.changed))
      .catch(() => false)
      .then((changed) => {
        evBoardPullInFlight = null;
        return changed;
      });
    return evBoardPullInFlight;
  }

  /** Kéo bảng rồi đọc số chỗ (bảng đổi thì listener ts:data-changed đã đọc). */
  async function evRefreshBoardAndSeats(minIntervalMs) {
    const changed = await evPullBoard(minIntervalMs);
    if (!changed && Object.keys(evBoardMap).length > 0) await evRefreshSeats();
  }

  /**
   * Xác nhận MSSV để hiện số chỗ còn lại DÀNH CHO BẠN.
   *
   * Phải giữ chỗ MSSV trước (`claimMssv`) vì Rules chỉ cho chủ MSSV đọc dòng
   * dữ liệu của chính mình — đây cũng đúng là bước mà việc đăng ký cần, nên
   * không phát sinh thao tác nào thừa. Giữ chỗ thất bại thì mục này vẫn dùng
   * được, chỉ là hiện TỔNG số chỗ còn lại.
   */
  async function evConfirmMssv() {
    const api = evBoardApi();
    const csm = window.CloudSyncManager;
    if (!api) return;

    const id = evResolveMssv();
    const nameBox = document.getElementById('ev-mssv-name');
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(id)) {
      evMssv = '';
      evMyGroups = {};
      if (nameBox) nameBox.textContent = '';
      evSetLive('Hãy nhập đúng MSSV của bạn.');
      renderEventBoard();
      return;
    }

    const student = evFindStudent(id);
    if (!student) {
      evMssv = '';
      evMyGroups = {};
      if (nameBox) nameBox.textContent = '';
      evSetLive('MSSV này không có trong danh sách cộng tác viên. Liên hệ Ban Tuyển Sinh nếu cần.');
      renderEventBoard();
      return;
    }

    evMssv = id;
    evFullName = String(student.fullName || '');
    if (nameBox) nameBox.textContent = `Đang xem với MSSV ${id} — ${evFullName}`;
    evSetLive('Đang kiểm tra số chỗ còn lại cho bạn…');

    evMyGroups = {};
    if (csm && typeof csm.readMyEventSeatGroup === 'function') {
      const claim = (typeof csm.claimMssv === 'function')
        ? await csm.claimMssv(id)
        : { success: true };
      if (claim && claim.success) {
        const entries = api.listBoardEvents(evBoardMap, Date.now());
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const needsCode = Object.keys(entry.seats || {})
            .some(key => key[0] === 'p' || key[0] === 'q');
          if (!needsCode) continue;
          const probe = await csm.readMyEventSeatGroup(entry.id, id);
          if (probe && probe.success && probe.group) evMyGroups[entry.id] = probe.group;
        }
      } else if (claim && claim.forbidden) {
        evSetLive(claim.error || 'MSSV này đang gắn với một thiết bị khác.');
      }
    }

    await evRefreshSeats({ loud: true });
    renderEventBoard();
    evSetLive(`Đã cập nhật số chỗ còn lại cho MSSV ${id}.`);
  }

  function evFocusChip(eventId) {
    const chip = document.getElementById(`ev-chip-${eventId}`);
    if (chip && typeof chip.scrollIntoView === 'function') {
      chip.setAttribute('tabindex', '-1');
      try { chip.focus(); } catch (e) {}
    }
  }

  /** Hai bước, không modal: bấm lần đầu đổi nhãn nút, bấm lần nữa mới gửi. */
  async function handleEventAction(eventId, action) {
    const csm = window.CloudSyncManager;
    if (!csm || evBusy) return;

    if (evPendingAction !== eventId) {
      evPendingAction = eventId;
      renderEventBoard();
      evSetLive(action === 'cancel'
        ? 'Bấm lần nữa để xác nhận huỷ đăng ký.'
        : 'Bấm lần nữa để xác nhận đăng ký.');
      return;
    }
    evPendingAction = '';

    const id = evResolveMssv();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(id)) {
      evSetLive('Hãy nhập MSSV của bạn trước khi đăng ký.');
      renderEventBoard();
      return;
    }
    if (!evMssv || evMssv !== id) {
      await evConfirmMssv();
      if (!evMssv) return;
    }

    evBusy = true;
    evSetLive(action === 'cancel' ? 'Đang huỷ đăng ký…' : 'Đang giữ chỗ cho bạn…');
    let res = null;
    try {
      res = action === 'cancel'
        ? await csm.cancelEventReg(eventId, evMssv)
        : await csm.registerEvent(eventId, evMssv, evFullName);
    } catch (err) {
      res = { success: false, error: 'Không kết nối được Đám mây. Hãy thử lại.' };
    }
    evBusy = false;

    if (res && res.success) {
      const message = action === 'cancel'
        ? 'Đã huỷ đăng ký. Chỗ này đã trống lại.'
        : 'Đăng ký thành công. Bạn đã có chỗ.';
      evSetLive(message);
      showToast(message, 'success');
    } else {
      // Bảng trên máy có thể đã cũ (cán bộ vừa xoá / đóng sự kiện): kéo lại
      // ngay để thẻ biến mất thay vì để sinh viên bấm tiếp vào nút đã chết.
      await evPullBoard(0);
      const gone = !evBoardMap[eventId];
      const message = gone
        ? 'Sự kiện này đã bị huỷ hoặc gỡ khỏi bảng đăng ký.'
        : ((res && res.error) || 'Chưa mở đăng ký trực tuyến.');
      evSetLive(message);
      showToast(message, 'error');
    }

    await evRefreshSeats();
    renderEventBoard();
    evFocusChip(eventId);
  }

  function evScheduleAutoRefresh() {
    if (evRefreshTimer) {
      clearInterval(evRefreshTimer);
      evRefreshTimer = null;
    }
    evRefreshTimer = setInterval(() => {
      if (document.hidden) return;
      if (evBusy) return;
      // Kéo bảng thưa hơn (kể cả khi bảng đang rỗng, để sự kiện mới mở cũng
      // hiện ra); số chỗ vẫn đọc mỗi phút như cũ.
      evRefreshBoardAndSeats(EVENT_BOARD_TIMER_PULL_MS);
    }, EVENT_REFRESH_MS);
  }

  function initEventBoard() {
    if (!evBoardApi()) return;
    evBoardMap = readEventBoardStore();
    // autoInit của cloud_sync vừa kéo cả nhánh công khai lúc tải trang.
    evLastBoardPullAt = Date.now();
    renderEventBoard();

    const btnRefresh = document.getElementById('btn-ev-refresh');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', async () => {
        evSetLive('Đang tải lại số chỗ còn trống…');
        const ok = await evRefreshSeats({ loud: true });
        if (ok) evSetLive('Đã tải lại số chỗ còn trống.');
      });
    }

    const btnCheck = document.getElementById('btn-ev-check-mssv');
    if (btnCheck) btnCheck.addEventListener('click', () => { evConfirmMssv(); });

    const list = document.getElementById('ev-list');
    if (list) {
      list.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('.ev-action') : null;
        if (!btn) return;
        if (btn.getAttribute('aria-disabled') === 'true') return;
        handleEventAction(btn.getAttribute('data-ev-id'), btn.getAttribute('data-ev-act'));
      });
    }

    // Quay lại tab: trước đây chỉ đọc số chỗ, KHÔNG đọc lại bảng — sự kiện
    // cán bộ đã xoá vẫn còn thẻ và nút "Đăng ký" tới khi tải lại trang.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || evBusy) return;
      evRefreshBoardAndSeats(EVENT_BOARD_REPULL_MIN_MS);
    });

    // Trang khôi phục từ bfcache (Back/Forward) không chạy lại autoInit.
    window.addEventListener('pageshow', (e) => {
      if (e && e.persisted && !evBusy) evRefreshBoardAndSeats(EVENT_BOARD_REPULL_MIN_MS);
    });

    // Bảng sự kiện do Cloud ghi vào máy: dựng lại ngay khi có bản mới.
    window.addEventListener('ts:data-changed', (e) => {
      const keys = (e.detail && Array.isArray(e.detail.keys)) ? e.detail.keys : [];
      if (keys.length === 0 || keys.includes(EVENT_BOARD_KEY)) {
        evBoardMap = readEventBoardStore();
        if (evPendingAction && !evBoardMap[evPendingAction]) evPendingAction = '';
        renderEventBoard();
        // Bảng vừa về (lần đầu vào trang, hoặc có sự kiện mới) mà chưa có số
        // chỗ: đọc ngay thay vì hiện "Còn N/N chỗ" tới lượt hẹn giờ kế tiếp.
        if (Object.keys(evBoardMap).length > 0) evRefreshSeats();
      }
    });

    if (Object.keys(evBoardMap).length > 0) {
      evRefreshSeats();
      evScheduleAutoRefresh();
    } else {
      evScheduleAutoRefresh();
    }
  }

  // Phím tắt bí mật dành cho Ban Điều Hành Tuyển Sinh (Ctrl + Shift + A)
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
      e.preventDefault();
      window.location.href = 'admin.html';
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStudentPortal);
  } else {
    initStudentPortal();
  }
})();
