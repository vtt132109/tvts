/**
 * ==========================================================================
 * MONTH CALENDAR HELPER - HỆ THỐNG XẾP LỊCH BAN TUYỂN SINH HCM-UTE
 * ==========================================================================
 * Nguồn sự thật DUY NHẤT về việc một tháng hành chính gồm những tuần nào
 * (T2 - T6) và gồm BAO NHIÊU tuần (4 HOẶC 5), kèm ngày nghỉ lễ, nhãn hiển
 * thị từng ca, hợp nhất ca rảnh cả tháng và sao chép ca 1 tuần ra cả tháng.
 *
 * QUY TẮC LỊCH — HAI THỜI KỲ, KHÔNG ĐƯỢC TRỘN
 * -------------------------------------------
 *   • TỪ tháng 12/2026 trở đi: một tuần T2-T6 thuộc tháng chứa ngày THỨ NĂM
 *     của nó. Do đó một tháng có 4 hoặc 5 tuần và tuần 1 CÓ THỂ bắt đầu từ
 *     tháng trước: 12/2026 = 30/11, 07/12, 14/12, 21/12, 28/12 (5 tuần, tuần
 *     cuối kết thúc T6 01/01/2027).
 *   • TRƯỚC tháng 12/2026: giữ NGUYÊN quy tắc cũ (tuần 1 = thứ 2 đầu tiên nằm
 *     trong tháng, đúng 4 tuần) để lịch đã chốt của 10/2026 và 11/2026 không
 *     bị dịch ngày khi mở lại. Mốc chuyển kỳ: (năm × 12 + tháng) >= 2026×12+12.
 *
 * Số tuần N chỉ được lấy qua getWeekCount(month, year) — TUYỆT ĐỐI không suy
 * ra từ ngày hôm nay và không hardcode 4 ở bất kỳ nơi nào khác.
 *
 * NGÀY NGHỈ LỄ (HOLIDAYS): ngày đóng cửa, không có ca trực nào. Bộ xếp ca cho
 * những ô đó capacity 0 và KHÔNG tính là ca thiếu người; giao diện hiển thị
 * "Nghỉ lễ"; bảng công không tính giờ.
 *
 * monthlyAvailableShifts là object { 1..N }: thiếu khoá tuần nghĩa là 0 ca
 * (KHÔNG suy diễn, không sao chép tuần khác).
 * Tuân thủ nghiêm ngặt Section 9 trong .antigravity/memory/api-contracts.md.
 */

(() => {
  'use strict';

  const MonthCalendarHelper = {
    /** Khoá thứ T2..T6, phải khớp với scheduler.js để 2 bản không phân kỳ */
    DAY_KEYS: ['T2', 'T3', 'T4', 'T5', 'T6'],

    /**
     * Mốc đổi quy tắc lịch: tháng ĐẦU TIÊN áp dụng quy tắc "tuần thuộc tháng
     * chứa ngày thứ Năm". Mọi tháng trước mốc này dùng quy tắc cũ nguyên văn.
     */
    NEW_RULE_FIRST_MONTH: { year: 2026, month: 12 },

    /**
     * Số tuần TỐI ĐA một tháng có thể có dưới quy tắc mới. Dùng cho các chặn
     * phạm vi dùng chung (quy tắc Firebase weekNum 1..5, WEEK_KEYS của
     * cloud_sync) để không nơi nào ghim một con số khác.
     */
    MAX_WEEKS: 5,

    /**
     * Ngày nghỉ lễ cố định theo dạng 'MM-DD' (không phụ thuộc năm).
     * Hiện chỉ có Tết Dương lịch 01/01 — ngày này rơi vào tuần 5 của 12/2026.
     */
    HOLIDAYS: ['01-01'],

    /** Tên hiển thị của từng ngày lễ trong HOLIDAYS. */
    HOLIDAY_NAMES: { '01-01': 'Tết Dương lịch' },

    /** Nhãn ngắn dùng chung cho mọi ô ca thuộc ngày nghỉ lễ. */
    HOLIDAY_LABEL: 'Nghỉ lễ',

    /**
     * Tìm ngày Thứ 2 đầu tiên của một tháng hành chính
     *
     * ⚠️ KHÔNG đổi ngữ nghĩa hàm này: nó là "thứ 2 đầu tiên NẰM TRONG tháng",
     * là mốc của quy tắc CŨ và là API đã công bố (regression_guard 9.7 ghim).
     * Quy tắc mới dùng getMonthWeekStart/getFirstThursday ở dưới.
     * @param {number} year - Năm (vd: 2026)
     * @param {number} month - Tháng từ 1 đến 12 (vd: 10)
     * @returns {Date} Đối tượng Date ứng với Thứ 2 đầu tiên
     */
    getFirstMonday(year, month) {
      const { month: m, year: y } = this.parseMonthYear ? this.parseMonthYear(year, month) : { month: month || 10, year: year || 2026 };
      const d = new Date(y, m - 1, 1);
      const day = d.getDay(); // 0: CN, 1: T2, 2: T3, 3: T4, 4: T5, 5: T6, 6: T7
      let diff = 0;
      if (day === 1) {
        diff = 0;
      } else if (day === 0) {
        diff = 1;
      } else {
        diff = (8 - day) % 7;
      }
      return new Date(y, m - 1, 1 + diff);
    },

    /**
     * Bí danh getFirstMondayOfMonth tương thích với getFirstMonday
     */
    getFirstMondayOfMonth(year, month) {
      return this.getFirstMonday(year, month);
    },

    /**
     * Ngày Thứ 5 ĐẦU TIÊN nằm trong tháng — mốc neo của quy tắc mới.
     * @returns {Date}
     */
    getFirstThursday(arg1, arg2) {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      const first = new Date(year, month - 1, 1);
      const diff = (4 - first.getDay() + 7) % 7; // 4 = Thứ 5
      return new Date(year, month - 1, 1 + diff);
    },

    /**
     * Ngày Thứ 5 CUỐI CÙNG nằm trong tháng — quyết định tháng có 4 hay 5 tuần.
     * @returns {Date}
     */
    getLastThursday(arg1, arg2) {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      const lastDay = new Date(year, month, 0).getDate();
      const last = new Date(year, month - 1, lastDay);
      const back = (last.getDay() - 4 + 7) % 7;
      return new Date(year, month - 1, lastDay - back);
    },

    /**
     * Tháng này có dùng quy tắc MỚI (tuần thuộc tháng chứa ngày thứ Năm) hay
     * quy tắc CŨ (thứ 2 đầu tiên trong tháng, đúng 4 tuần)?
     *
     * ⚠️ Cổng thời kỳ PHẢI tính trên KẾT QUẢ của parseMonthYear, không phải
     * trên tham số thô: getWeekCount('2026-12'), getWeekCount(12, 2026) và
     * getWeekCount(2026, 12) bắt buộc cho cùng một câu trả lời.
     * @returns {boolean}
     */
    isNewRuleMonth(arg1, arg2) {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      const cut = this.NEW_RULE_FIRST_MONTH;
      return (year * 12 + month) >= (cut.year * 12 + cut.month);
    },

    /**
     * Ngày Thứ 2 của TUẦN 1 của tháng, theo đúng quy tắc của thời kỳ.
     * Quy tắc mới: thứ 5 đầu tiên trong tháng trừ 3 ngày (có thể rơi sang
     * tháng trước — 12/2026 bắt đầu 30/11).
     * @returns {Date}
     */
    getMonthWeekStart(arg1, arg2) {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      if (!this.isNewRuleMonth(month, year)) {
        return this.getFirstMonday(year, month);
      }
      const thursday = this.getFirstThursday(month, year);
      return new Date(thursday.getFullYear(), thursday.getMonth(), thursday.getDate() - 3);
    },

    /**
     * SỐ TUẦN N của tháng (4 hoặc 5) — CỬA DUY NHẤT để mã nguồn biết N.
     * Không nơi nào được hardcode 4, suy ra từ today, hay từ độ dài một mảng
     * đã lưu (trừ khi đang render đúng bản đã lưu — xem getStoredWeekCount).
     * @returns {number} 4 hoặc 5
     */
    getWeekCount(arg1, arg2) {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      if (!this.isNewRuleMonth(month, year)) return 4;
      const first = this.getFirstThursday(month, year);
      const last = this.getLastThursday(month, year);
      const days = Math.round((last.getTime() - first.getTime()) / 86400000);
      return Math.round(days / 7) + 1;
    },

    /**
     * Tra cứu ngày cụ thể của một ca trực theo tuần và thứ
     * @param {number|string} arg1 - Năm (vd: 2026) hoặc Tháng (vd: 10)
     * @param {number} [arg2] - Tháng (vd: 10) hoặc Năm (vd: 2026)
     * @param {number} weekNumber - Tuần số (1 - N)
     * @param {string} dayKey - Khóa thứ ('T2' .. 'T6' hoặc mã ca 'T2_S')
     * @returns {object} Thông tin chi tiết ngày cụ thể
     */
    getShiftDate(arg1 = 2026, arg2 = 10, weekNumber = 1, dayKey = 'T2') {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      const cleanKey = String(dayKey || 'T2').split('_')[0].toUpperCase();
      const weeks = this.getMonthWeeks(month, year);
      // Chặn theo SỐ TUẦN THẬT của tháng. Trước đây chặn cứng ở 3 nên tuần 5
      // âm thầm trả về ngày của tuần 4.
      const weekIdx = Math.max(0, Math.min(weeks.length - 1, (parseInt(weekNumber, 10) || 1) - 1));
      const week = weeks[weekIdx];
      if (!week || !week.days || !week.days[cleanKey]) {
        return null;
      }
      return week.days[cleanKey];
    },

    /**
     * Chuẩn hóa tham số đầu vào năm và tháng (hỗ trợ chuỗi '2026-10', '10/2026', hoặc số)
     * @param {string|number} arg1 - Tháng hoặc chuỗi khóa tháng
     * @param {number} [arg2] - Năm (khi arg1 là tháng)
     * @returns {{ month: number, year: number }}
     */
    parseMonthYear(arg1 = 10, arg2 = 2026) {
      let month = 10;
      let year = 2026;

      if (typeof arg1 === 'string') {
        const ym = arg1.match(/^(\d{4})[-/](\d{1,2})$/);
        const my = arg1.match(/^(\d{1,2})[-/](\d{4})$/);
        if (ym) {
          year = parseInt(ym[1], 10);
          month = parseInt(ym[2], 10);
        } else if (my) {
          month = parseInt(my[1], 10);
          year = parseInt(my[2], 10);
        }
      } else if (typeof arg1 === 'number') {
        if (arg1 > 100) {
          // Thứ tự (year, month) — như getFirstMonday(year, month).
          // PHẢI kiểm tra `undefined` chứ không dùng truthy/default:
          // nếu không, khi gọi 1 tham số (getFirstMonday(2026)) thì
          // arg2 nhận giá trị mặc định 2026 và rò vào ô month,
          // biến new Date(2026, 2025, 1) => tháng 6 năm 2194.
          year = arg1;
          month = (typeof arg2 === 'number' && arg2 >= 1 && arg2 <= 12) ? arg2 : 10;
        } else {
          month = arg1;
          year = (typeof arg2 === 'number' && arg2 > 100) ? arg2 : 2026;
        }
      }
      return { month, year };
    },

    /** 'YYYY-MM' của một tháng — khoá kho lịch dùng chung toàn hệ thống. */
    monthKeyOf(arg1, arg2) {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      return `${year}-${String(month).padStart(2, '0')}`;
    },

    /**
     * Ngày này có phải ngày nghỉ lễ (đóng cửa, không có ca trực)?
     * @param {string} fullDate - 'YYYY-MM-DD'
     * @returns {boolean}
     */
    isHoliday(fullDate) {
      const key = this.holidayKeyOf(fullDate);
      return !!key && this.HOLIDAYS.indexOf(key) >= 0;
    },

    /** Tên ngày lễ ('Tết Dương lịch') hoặc '' nếu không phải ngày lễ. */
    getHolidayName(fullDate) {
      const key = this.holidayKeyOf(fullDate);
      if (!key || this.HOLIDAYS.indexOf(key) < 0) return '';
      return this.HOLIDAY_NAMES[key] || this.HOLIDAY_LABEL;
    },

    /** 'YYYY-MM-DD' -> 'MM-DD'; trả '' nếu không đúng định dạng. */
    holidayKeyOf(fullDate) {
      const m = String(fullDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? `${m[2]}-${m[3]}` : '';
    },

    /**
     * Danh sách mã ca BỊ ĐÓNG của một tuần (ngày nghỉ lễ): ['T6_S', 'T6_C'].
     * Dùng chung cho bộ xếp ca (capacity 0), giao diện đăng ký (checkbox
     * disabled) và bảng công (không tính giờ).
     * @param {object} week - một phần tử của getMonthWeeks()
     * @returns {string[]}
     */
    getHolidayShiftIds(week) {
      const out = [];
      if (!week || !week.days || typeof week.days !== 'object') return out;
      this.DAY_KEYS.forEach(key => {
        const day = week.days[key];
        if (!day) return;
        const isClosed = day.holiday === true || this.isHoliday(day.fullDate);
        if (!isClosed) return;
        out.push(`${key}_S`);
        out.push(`${key}_C`);
      });
      return out;
    },

    /**
     * Dựng chi tiết các tuần hành chính của tháng (Thứ 2 đến Thứ 6).
     * Trả về mảng 4 HOẶC 5 MonthWeekInfo với weekNumber dày, 1-based.
     * @param {string|number} [arg1=10]
     * @param {number} [arg2=2026]
     * @returns {Array<object>} Danh sách tuần với đầy đủ ngày và ca trực
     */
    getMonthWeeks(arg1 = 10, arg2 = 2026) {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      return this.buildWeeks(
        this.getMonthWeekStart(month, year),
        this.getWeekCount(month, year)
      );
    },

    /**
     * Lịch theo quy tắc CŨ (thứ 2 đầu tiên trong tháng, đúng 4 tuần) cho BẤT
     * KỲ tháng nào — kể cả tháng sau mốc chuyển kỳ. Chỉ dùng để đọc lại dữ
     * liệu đã lưu trước khi chuyển kỳ (xem planMonthMigration), KHÔNG dùng để
     * dựng lịch mới.
     * @returns {Array<object>}
     */
    getLegacyMonthWeeks(arg1 = 10, arg2 = 2026) {
      const { month, year } = this.parseMonthYear(arg1, arg2);
      return this.buildWeeks(this.getFirstMonday(year, month), 4);
    },

    /**
     * Dựng `count` tuần T2-T6 liên tiếp kể từ ngày thứ 2 `startMonday`.
     * @param {Date} startMonday
     * @param {number} count
     * @returns {Array<object>}
     */
    buildWeeks(startMonday, count) {
      const pad = n => String(n).padStart(2, '0');
      const dayKeys = this.DAY_KEYS;
      const dayNames = {
        T2: 'Thứ 2',
        T3: 'Thứ 3',
        T4: 'Thứ 4',
        T5: 'Thứ 5',
        T6: 'Thứ 6'
      };
      const total = Math.max(1, parseInt(count, 10) || 1);
      const weeks = [];

      for (let w = 1; w <= total; w++) {
        const weekMonday = new Date(
          startMonday.getFullYear(), startMonday.getMonth(), startMonday.getDate() + (w - 1) * 7
        );
        const weekFriday = new Date(
          weekMonday.getFullYear(), weekMonday.getMonth(), weekMonday.getDate() + 4
        );

        const startDay = pad(weekMonday.getDate());
        const startMonth = pad(weekMonday.getMonth() + 1);
        const startDateStr = `${startDay}/${startMonth}`;

        const endDay = pad(weekFriday.getDate());
        const endMonth = pad(weekFriday.getMonth() + 1);
        const endDateStr = `${endDay}/${endMonth}`;

        // ⚠️ Phải lấy NĂM của ngày thứ Sáu thực tế, KHÔNG dùng `year` của tháng
        // được yêu cầu. Tuần cuối của tháng 12/2026 kết thúc 01/01/2027: dùng
        // `year` sẽ in ra "01/01/2026" — nhãn sai, lệch 1 năm.
        const label = `Tuần ${w} (${startDateStr} - ${endDateStr}/${weekFriday.getFullYear()})`;

        const days = {};
        let hasHoliday = false;
        dayKeys.forEach((key, idx) => {
          const curDate = new Date(weekMonday.getFullYear(), weekMonday.getMonth(), weekMonday.getDate() + idx);
          const dStr = `${pad(curDate.getDate())}/${pad(curDate.getMonth() + 1)}`;
          const fDate = `${curDate.getFullYear()}-${pad(curDate.getMonth() + 1)}-${pad(curDate.getDate())}`;
          const dName = dayNames[key];
          const holiday = this.isHoliday(fDate);
          if (holiday) hasHoliday = true;

          days[key] = {
            dayKey: key,
            dayName: dName,
            dateStr: dStr,
            fullDate: fDate,
            holiday,
            holidayName: holiday ? this.getHolidayName(fDate) : '',
            shifts: {
              S: {
                id: `${key}_S`,
                name: 'Sáng',
                time: '07:30 - 11:30',
                fullLabel: `${dName} (${dStr}) - Sáng`
              },
              C: {
                id: `${key}_C`,
                name: 'Chiều',
                time: '13:00 - 16:30',
                fullLabel: `${dName} (${dStr}) - Chiều`
              }
            }
          };
        });

        weeks.push({
          weekNumber: w,
          label,
          startDateStr,
          endDateStr,
          startFullDate: days.T2.fullDate,
          endFullDate: days.T6.fullDate,
          hasHoliday,
          days
        });
      }

      return weeks;
    },

    /**
     * Chỉ mục tra cứu ngày -> tuần của một tháng.
     * `byFullDate` khoá 'YYYY-MM-DD'; `byDayMonth` khoá 'DD/MM' (phản hồi
     * Google Form chỉ mang ngày/tháng, không mang năm — và dưới quy tắc mới
     * một tháng có thể chứa ngày của năm khác).
     * @param {Array<object>} [weeks] - mặc định: getMonthWeeks(month, year)
     * @returns {{byFullDate: object, byDayMonth: object}}
     */
    buildDateIndex(arg1, arg2, weeks) {
      const list = Array.isArray(weeks) ? weeks : this.getMonthWeeks(arg1, arg2);
      const byFullDate = {};
      const byDayMonth = {};
      list.forEach(week => {
        const weekNumber = week && (week.weekNumber || 0);
        Object.keys((week && week.days) || {}).forEach(key => {
          const day = week.days[key];
          if (!day || !day.fullDate) return;
          const info = {
            week: weekNumber,
            dayKey: day.dayKey || key,
            fullDate: day.fullDate,
            holiday: day.holiday === true || this.isHoliday(day.fullDate)
          };
          byFullDate[day.fullDate] = info;
          const dm = day.dateStr || day.fullDate.slice(8, 10) + '/' + day.fullDate.slice(5, 7);
          if (!byDayMonth[dm]) byDayMonth[dm] = info;
        });
      });
      return { byFullDate, byDayMonth };
    },

    /**
     * TUẦN NÀO của tháng chứa ngày này? Cửa duy nhất để quy ngày thật về tuần
     * (dùng cho chuyển kỳ D4, nhập CSV Google Form D6, lịch sử ca).
     *
     * Chấp nhận 'YYYY-MM-DD', 'DD/MM/YYYY' và 'DD/MM' (phản hồi Google Form
     * chỉ mang ngày/tháng). Với 'DD/MM' năm được SUY RA là năm đặt ngày đó vào
     * đúng phạm vi tuần của tháng — nhờ vậy 30/11 và 01/01 của tháng 12/2026
     * cùng tìm được tuần, dù một cái thuộc 2026 và một cái thuộc 2027.
     *
     * @param {string} fullDate - 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'DD/MM'
     * @param {string|number} [arg1] - tháng (hoặc 'YYYY-MM')
     * @param {number} [arg2] - năm
     * @param {Array<object>} [weeks] - danh sách tuần ĐÃ LƯU nếu muốn quy theo
     *   lịch đã lưu thay vì lịch hiện hành (xem getStoredWeeks).
     * @returns {{week: number, weekNumber: number, dayKey: string,
     *            fullDate: string, dateStr: string, holiday: boolean,
     *            holidayName: string, weekInfo: object}|null}
     *   null nếu ngày không nằm trong bất kỳ tuần nào của tháng.
     */
    weekForDate(fullDate, arg1, arg2, weeks) {
      const raw = String(fullDate || '').trim();
      if (!raw) return null;
      const list = Array.isArray(weeks) && weeks.length > 0
        ? weeks
        : this.getMonthWeeks(arg1, arg2);
      const index = this.buildDateIndex(arg1, arg2, list);

      let key = '';
      const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
      const dm = raw.match(/^(\d{1,2})[/-](\d{1,2})$/);
      const pad = n => String(parseInt(n, 10)).padStart(2, '0');
      if (iso) {
        key = `${iso[1]}-${pad(iso[2])}-${pad(iso[3])}`;
      } else if (dmy) {
        key = `${dmy[3]}-${pad(dmy[2])}-${pad(dmy[1])}`;
      } else if (dm) {
        // Không có năm: tra qua chỉ mục 'DD/MM' của chính tháng này, nên năm
        // được chọn là năm mà lịch tháng đó thực sự dùng.
        const hit = index.byDayMonth[`${pad(dm[1])}/${pad(dm[2])}`];
        key = hit ? hit.fullDate : '';
      }
      if (!key) return null;

      const info = index.byFullDate[key];
      if (!info) return null;
      const weekInfo = list.find(w => Number(w && w.weekNumber) === Number(info.week)) || null;
      const day = (weekInfo && weekInfo.days) ? weekInfo.days[info.dayKey] : null;
      return {
        week: info.week,
        weekNumber: info.week,
        dayKey: info.dayKey,
        fullDate: info.fullDate,
        dateStr: (day && day.dateStr) || `${key.slice(8, 10)}/${key.slice(5, 7)}`,
        holiday: info.holiday === true,
        holidayName: this.getHolidayName(info.fullDate),
        weekInfo
      };
    },

    /**
     * Danh sách tuần ĐÃ LƯU của một lịch tháng — bản đã lưu là nguồn sự thật
     * cho chính nó (D3): ưu tiên `calendarWeeks`, sau đó `weeks[].calendarInfo`.
     * @param {object} schedule
     * @returns {Array<object>}
     */
    getStoredWeeks(schedule) {
      if (!schedule || typeof schedule !== 'object') return [];
      if (Array.isArray(schedule.calendarWeeks) && schedule.calendarWeeks.length > 0) {
        return schedule.calendarWeeks;
      }
      if (Array.isArray(schedule.weeks) && schedule.weeks.length > 0) {
        const infos = schedule.weeks.map(w => (w && w.calendarInfo) || null);
        if (infos.every(Boolean)) return infos;
      }
      return [];
    },

    /**
     * SỐ TUẦN của một lịch đã lưu: độ dài mảng tuần đã lưu, KHÔNG tính lại từ
     * lịch hiện hành. Nhờ vậy lịch lưu trữ của tháng cũ không bao giờ bị đọc
     * vượt quá weeks.length.
     * @param {object} schedule
     * @param {number|string} [fallbackMonth]
     * @param {number} [fallbackYear]
     * @returns {number}
     */
    getStoredWeekCount(schedule, fallbackMonth, fallbackYear) {
      if (schedule && Array.isArray(schedule.weeks) && schedule.weeks.length > 0) {
        return schedule.weeks.length;
      }
      const stored = this.getStoredWeeks(schedule);
      if (stored.length > 0) return stored.length;
      if (fallbackMonth === undefined && fallbackYear === undefined) return 0;
      return this.getWeekCount(fallbackMonth, fallbackYear);
    },

    /**
     * Lịch đã lưu có khớp quy tắc lịch hiện hành của tháng đó không?
     * @param {object} schedule
     * @param {number|string} month
     * @param {number} [year]
     * @returns {{matches: boolean, reason: string, storedCount: number, expectedCount: number}}
     */
    compareStoredCalendar(schedule, month, year) {
      const expected = this.getMonthWeeks(month, year);
      const stored = this.getStoredWeeks(schedule);
      const storedLen = stored.length
        || (schedule && Array.isArray(schedule.weeks) ? schedule.weeks.length : 0);
      if (storedLen === 0) {
        return { matches: true, reason: 'empty', storedCount: 0, expectedCount: expected.length };
      }
      if (storedLen !== expected.length) {
        return {
          matches: false, reason: 'week-count', storedCount: storedLen, expectedCount: expected.length
        };
      }
      if (stored.length === 0) {
        // Có weeks nhưng không có thông tin lịch nào để so -> không kết luận lệch.
        return { matches: true, reason: 'no-calendar', storedCount: storedLen, expectedCount: expected.length };
      }
      for (let i = 0; i < expected.length; i++) {
        const a = stored[i] || {};
        const b = expected[i];
        const aStart = a.startFullDate
          || (a.days && a.days.T2 && a.days.T2.fullDate)
          || '';
        if (aStart) {
          if (aStart !== b.startFullDate) {
            return { matches: false, reason: 'start-date', storedCount: storedLen, expectedCount: expected.length };
          }
        } else if (a.startDateStr && a.startDateStr !== b.startDateStr) {
          return { matches: false, reason: 'start-date', storedCount: storedLen, expectedCount: expected.length };
        }
      }
      return { matches: true, reason: 'match', storedCount: storedLen, expectedCount: expected.length };
    },

    /**
     * Lịch đã lưu/đã công bố này có LỆCH quy tắc lịch hiện hành không?
     * Cổng sinh viên dùng để KHÔNG vẽ bản công bố cũ của tháng đang mở
     * (coi như chưa công bố) thay vì vẽ sai ngày.
     * @returns {boolean}
     */
    isStoredCalendarStale(schedule, month, year) {
      return this.compareStoredCalendar(schedule, month, year).matches === false;
    },

    /**
     * Hợp nhất (Union) toàn bộ ca rảnh trong tháng từ cấu trúc monthlyAvailableShifts
     * Khử trùng lặp và giữ nguyên định dạng mảng
     * @param {object} monthlyAvailableShifts - { 1: ['T2_S'], 2: ['T3_C'], ... }
     * @returns {string[]} Mảng ca rảnh hợp nhất
     */
    mergeMonthlyShifts(monthlyAvailableShifts) {
      if (!monthlyAvailableShifts || typeof monthlyAvailableShifts !== 'object') {
        return [];
      }
      const set = new Set();
      // Duyệt qua tất cả các tuần có trong object
      Object.keys(monthlyAvailableShifts).forEach(wKey => {
        const shifts = monthlyAvailableShifts[wKey];
        if (Array.isArray(shifts)) {
          shifts.forEach(shiftId => {
            if (shiftId && typeof shiftId === 'string') {
              set.add(shiftId.trim());
            }
          });
        }
      });
      return Array.from(set);
    },

    /**
     * Danh sách KHOÁ TUẦN dạng chuỗi của một tháng: ['1', '2', ... 'N'].
     * Dùng cho mọi vòng lặp/lọc trên monthlyAvailableShifts thay cho hằng số
     * WEEK_KEYS 4 phần tử.
     * @param {number} totalWeeks
     * @returns {string[]}
     */
    weekKeys(totalWeeks) {
      const weeks = Math.max(1, parseInt(totalWeeks, 10) || 4);
      const out = [];
      for (let w = 1; w <= weeks; w++) out.push(String(w));
      return out;
    },

    /**
     * Object ca rảnh RỖNG đúng số tuần của tháng: { 1: [], ... N: [] }.
     * Đây là hình dạng được ghi xuống localStorage và Firebase, nên phải dựng
     * từ N thật chứ không phải hằng số 4. Thiếu khoá tuần nghĩa là 0 ca.
     * @param {number} totalWeeks
     * @returns {object}
     */
    emptyWeeklyShape(totalWeeks) {
      const weeks = Math.max(1, parseInt(totalWeeks, 10) || 4);
      const out = {};
      for (let w = 1; w <= weeks; w++) out[w] = [];
      return out;
    },

    /**
     * Bí danh cũ của emptyWeeklyShape — giữ cho mã/kiểm thử đã gọi tên này.
     * @param {number} totalWeeks
     * @returns {object}
     */
    createEmptyMonthlyShifts(totalWeeks) {
      return this.emptyWeeklyShape(totalWeeks);
    },

    /**
     * Sao chép ca 1 tuần ra cả tháng (clone week to month)
     * Bảo đảm Deep Copy, không bị đột biến tham chiếu giữa các tuần
     * @param {string[]} sourceWeekShifts - Mảng mã ca nguồn (vd: ['T2_S', 'T4_C'])
     * @param {number} [totalWeeks=4] - Số tuần cần clone; hãy truyền
     *   getWeekCount(month, year). Mặc định 4 chỉ dành cho dữ liệu kiểu cũ
     *   không biết tháng nào.
     * @returns {object} { 1: [...], ... N: [...] }
     */
    cloneWeekToMonth(sourceWeekShifts, totalWeeks = 4) {
      const safeShifts = Array.isArray(sourceWeekShifts)
        ? sourceWeekShifts.filter(s => typeof s === 'string' && s.trim().length > 0)
        : [];
      const result = {};
      const weeks = Math.max(1, parseInt(totalWeeks, 10) || 4);
      for (let w = 1; w <= weeks; w++) {
        result[w] = [...safeShifts];
      }
      return result;
    },

    /**
     * Chuẩn hóa hồ sơ đăng ký của sinh viên theo chuẩn Section 9A:
     * - Tự động tính availableShifts = Union(monthlyAvailableShifts) nếu có
     * - Tự động clone availableShifts thành monthlyAvailableShifts nếu sinh viên kiểu cũ
     * @param {object} studentInput
     * @param {object} [options] - { totalWeeks } hoặc { month, year } để biết N.
     *   Không truyền thì mặc định 4 tuần (đường dữ liệu kiểu cũ).
     * @returns {object} Đối tượng Student hoàn chỉnh
     */
    prepareStudentRegistration(studentInput, options) {
      if (!studentInput || typeof studentInput !== 'object') {
        throw new Error('Dữ liệu sinh viên đăng ký không hợp lệ');
      }
      const student = { ...studentInput };
      const opts = options || {};
      let totalWeeks = parseInt(opts.totalWeeks, 10);
      if (!Number.isFinite(totalWeeks) || totalWeeks < 1) {
        totalWeeks = (opts.month !== undefined || opts.year !== undefined)
          ? this.getWeekCount(opts.month, opts.year)
          : 4;
      }

      if (student.monthlyAvailableShifts && typeof student.monthlyAvailableShifts === 'object') {
        student.availableShifts = this.mergeMonthlyShifts(student.monthlyAvailableShifts);
      } else if (Array.isArray(student.availableShifts)) {
        student.monthlyAvailableShifts = this.cloneWeekToMonth(student.availableShifts, totalWeeks);
      } else {
        student.availableShifts = [];
        student.monthlyAvailableShifts = this.emptyWeeklyShape(totalWeeks);
      }

      // KHÔNG gán `registrationMonth` ở đây. Trước đây có:
      //   if (!student.registrationMonth) student.registrationMonth = '2026-10';
      // nhưng không nơi nào trong toàn hệ thống ĐỌC trường đó — nó chỉ được
      // ghi rồi bị bỏ qua, và giá trị cứng '2026-10' khiến dữ liệu trông như
      // là đã đăng ký cho tháng 10 dù đang xếp tháng khác. Xoá hẳn để dữ liệu
      // không mang thông tin sai; `monthlyAvailableShifts` là nguồn sự thật.
      return student;
    },

    /**
     * ======================================================================
     * CHUYỂN KỲ MỘT LẦN: lịch cũ 4 tuần -> lịch mới của tháng (D4)
     * ======================================================================
     * HÀM THUẦN: không đọc/ghi localStorage, không DOM, không Date.now().
     *
     * Việc cần làm cho một tháng đã có dữ liệu lưu trước khi đổi quy tắc:
     *   1. Dựng lại BỘ KHUNG lịch tháng theo lịch mới (lịch tự động phải xếp
     *      lại — tháng chuyển kỳ chưa có đăng ký nào nên không mất gì).
     *   2. GIỮ các ô "gán tay" theo NGÀY THẬT: (tuần cũ, mã ca) -> ngày thật
     *      trong lịch CŨ ĐÃ LƯU -> tuần MỚI chứa ngày đó. Ngày không còn nằm
     *      trong tháng, hoặc rơi vào ngày nghỉ lễ, bị bỏ và được báo cáo.
     *
     * Gọi lại lần hai KHÔNG đổi gì (idempotent): khi lịch đã lưu khớp lịch
     * hiện hành thì needed = false.
     *
     * @param {object} options
     *   - month, year: tháng cần xét
     *   - schedule: lịch tháng đã lưu (có thể null)
     *   - manualSlots: ô gán tay của ĐÚNG tháng đó { '1': { 'T2_S': {...} } }
     * @returns {object} kế hoạch chuyển kỳ (xem các trường bên dưới)
     */
    planMonthMigration(options) {
      const opts = options || {};
      const { month, year } = this.parseMonthYear(opts.month, opts.year);
      const monthKey = this.monthKeyOf(month, year);
      const weeks = this.getMonthWeeks(month, year);
      const schedule = (opts.schedule && typeof opts.schedule === 'object') ? opts.schedule : null;
      const manualIn = (opts.manualSlots && typeof opts.manualSlots === 'object') ? opts.manualSlots : {};

      const plan = {
        month,
        year,
        monthKey,
        needed: false,
        reason: '',
        weekCount: weeks.length,
        previousWeekCount: 0,
        weeks,
        schedule: null,
        manualSlots: manualIn,
        manualChanged: false,
        kept: 0,
        moved: [],
        dropped: [],
        message: ''
      };

      if (!this.isNewRuleMonth(month, year)) {
        plan.reason = 'legacy-era';
        return plan;
      }

      const compare = this.compareStoredCalendar(schedule, month, year);
      plan.previousWeekCount = compare.storedCount;
      if (compare.matches) {
        plan.reason = compare.reason === 'empty' ? 'no-stored-schedule' : 'already-current';
        return plan;
      }

      plan.needed = true;
      plan.reason = 'rebuilt';

      // Lịch CŨ để đọc ngày thật của từng ô gán tay: ưu tiên bản đã lưu, nếu
      // bản lưu không mang thông tin lịch thì dùng quy tắc cũ của tháng đó.
      let oldWeeks = this.getStoredWeeks(schedule);
      if (oldWeeks.length === 0) oldWeeks = this.getLegacyMonthWeeks(month, year);

      const dateToWeek = {};
      weeks.forEach(week => {
        Object.keys(week.days || {}).forEach(key => {
          const day = week.days[key];
          if (day && day.fullDate) {
            dateToWeek[day.fullDate] = { week: week.weekNumber, dayKey: day.dayKey || key };
          }
        });
      });

      const nextManual = {};
      Object.keys(manualIn).forEach(rawWeek => {
        if (!/^\d+$/.test(String(rawWeek))) return;
        const oldWeekNo = Number(rawWeek);
        const slots = manualIn[rawWeek];
        if (!slots || typeof slots !== 'object') return;
        const oldWeek = oldWeeks.find(w => Number(w && w.weekNumber) === oldWeekNo)
          || oldWeeks[oldWeekNo - 1]
          || null;
        Object.keys(slots).forEach(shiftId => {
          const record = slots[shiftId];
          const dayKey = String(shiftId).split('_')[0].toUpperCase();
          const period = String(shiftId).split('_')[1] || '';
          const oldDay = oldWeek && oldWeek.days ? oldWeek.days[dayKey] : null;
          const fullDate = oldDay && oldDay.fullDate ? oldDay.fullDate : '';
          if (!fullDate) {
            plan.dropped.push({ week: oldWeekNo, shiftId, fullDate: '', cause: 'no-date' });
            return;
          }
          if (this.isHoliday(fullDate)) {
            plan.dropped.push({ week: oldWeekNo, shiftId, fullDate, cause: 'holiday' });
            return;
          }
          const target = dateToWeek[fullDate];
          if (!target) {
            plan.dropped.push({ week: oldWeekNo, shiftId, fullDate, cause: 'outside-month' });
            return;
          }
          const newShiftId = period ? `${target.dayKey}_${period}` : target.dayKey;
          if (!nextManual[target.week]) nextManual[target.week] = {};
          if (nextManual[target.week][newShiftId]) {
            plan.dropped.push({ week: oldWeekNo, shiftId, fullDate, cause: 'conflict' });
            return;
          }
          nextManual[target.week][newShiftId] = record;
          plan.kept++;
          if (target.week !== oldWeekNo || newShiftId !== shiftId) {
            plan.moved.push({
              fromWeek: oldWeekNo, toWeek: target.week, fromShiftId: shiftId, toShiftId: newShiftId, fullDate
            });
          }
        });
      });

      plan.manualSlots = nextManual;
      plan.manualChanged = JSON.stringify(nextManual) !== JSON.stringify(manualIn);

      // Bộ khung lịch mới: giữ tháng/năm + cấu hình, bỏ toàn bộ phân công tự
      // động (tháng phải được xếp lại), tuần rỗng để giao diện bồi đầy ô ca.
      plan.schedule = {
        month,
        year,
        totalWeeks: weeks.length,
        calendarWeeks: weeks,
        weeks: weeks.map(week => ({
          weekNumber: week.weekNumber,
          month,
          year,
          calendarInfo: week,
          scheduleTable: {}
        }))
      };
      if (schedule && schedule.peoplePerShift !== undefined) {
        plan.schedule.peoplePerShift = schedule.peoplePerShift;
      }

      const first = weeks[0];
      const last = weeks[weeks.length - 1];
      let message = `Tháng ${month}/${year} đã chuyển sang ${weeks.length} tuần `
        + `(${first.startDateStr} → ${last.endDateStr}). `
        + `Lịch tự động cần xếp lại; ${plan.kept} ca gán tay đã được giữ theo ngày.`;
      if (plan.dropped.length > 0) {
        message += ` ${plan.dropped.length} ca gán tay không còn ngày hợp lệ đã bị bỏ.`;
      }
      plan.message = message;

      return plan;
    },

    /**
     * Chạy planMonthMigration cho MỌI tháng trong kho lịch cần chuyển kỳ.
     * HÀM THUẦN: nhận bản sao dữ liệu, trả về bản mới; người gọi tự ghi xuống
     * localStorage và hiện thông báo.
     *
     * @param {object} store - { allMonths: { 'YYYY-MM': schedule },
     *                           manualSlots: { 'YYYY-MM': { '1': {...} } } }
     * @returns {{changed: boolean, allMonths: object, manualSlots: object,
     *            plans: Array<object>, messages: string[]}}
     */
    migrateStoredMonths(store) {
      const src = store || {};
      const allMonths = (src.allMonths && typeof src.allMonths === 'object') ? src.allMonths : {};
      const manualMap = (src.manualSlots && typeof src.manualSlots === 'object') ? src.manualSlots : {};
      const nextAll = Object.assign({}, allMonths);
      const nextManual = Object.assign({}, manualMap);
      const plans = [];
      const messages = [];
      let changed = false;

      const keys = new Set(Object.keys(allMonths).filter(k => /^\d{4}-\d{2}$/.test(k)));
      Object.keys(manualMap).forEach(k => {
        if (/^\d{4}-\d{2}$/.test(k)) keys.add(k);
      });

      Array.from(keys).sort().forEach(key => {
        const { month, year } = this.parseMonthYear(key);
        const plan = this.planMonthMigration({
          month,
          year,
          schedule: allMonths[key] || null,
          manualSlots: manualMap[key] || {}
        });
        if (!plan.needed) return;
        plans.push(plan);
        messages.push(plan.message);
        changed = true;
        if (plan.schedule) nextAll[key] = plan.schedule;
        nextManual[key] = plan.manualSlots;
      });

      return { changed, allMonths: nextAll, manualSlots: nextManual, plans, messages };
    }
  };

  // Xuất ra môi trường Browser (window) và Node.js (module.exports)
  if (typeof window !== 'undefined') {
    window.MonthCalendarHelper = MonthCalendarHelper;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MonthCalendarHelper;
  }
})();
