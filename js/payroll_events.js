/**
 * ==========================================================================
 * SỰ KIỆN NGOẠI KHOÁ & BẢNG CÔNG THÁNG (tách từ js/admin.js — #3.2)
 * ==========================================================================
 * EventManager: đọc/ghi danh sách sự kiện trong localStorage.
 * PayrollCalculator: tính công văn phòng + công sự kiện, xuất CSV/HTML.
 *
 * Phụ thuộc vào admin được truyền qua `deps` (không dùng biến toàn cục):
 *   state, STORAGE_KEYS, escapeHtml, escapeCsvCell, showToast.
 * `escapeHtml` cố ý giữ MỘT bản trong admin.js (test XSS đọc thân hàm đó).
 *
 * Nạp TRƯỚC js/admin.js.
 */

(() => {
  'use strict';

  /**
   * ==========================================================================
   * 0. KHỐI "ĐĂNG KÝ TRỰC TUYẾN" CỦA MỘT SỰ KIỆN
   * ==========================================================================
   * Sức chứa được thực thi ở phía máy chủ bằng danh sách GHẾ (xem
   * js/event_board.js): mỗi ghế là một khoá ghi được một lần. Vì vậy ở đây chỉ
   * cần chuẩn hoá cấu hình, phần "tự đóng khi đủ" không do giao diện quyết.
   *
   * `poolOf` ánh xạ nhóm cộng tác viên sang hai mã ghế MỜ 'p' / 'q'. Ánh xạ
   * sinh NGẪU NHIÊN một lần cho mỗi sự kiện và chỉ nằm ở dữ liệu riêng của cán
   * bộ (localStorage + tvts_production_data). Nhánh công khai chỉ thấy 'p'/'q'
   * nên biết mình ngồi ghế 'p' ở sự kiện này không nói lên điều gì (H24).
   */
  const REG_MAX_SEATS_PER_GROUP = 200;
  const REG_MAX_DESCRIPTION = 500;
  const REG_TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

  const DEFAULT_TIMES = {
    morning: { startTime: '07:30', endTime: '11:30' },
    afternoon: { startTime: '13:00', endTime: '16:30' },
    fullday: { startTime: '07:30', endTime: '16:30' }
  };

  function defaultTimesFor(timeOfDay) {
    return DEFAULT_TIMES[timeOfDay] || DEFAULT_TIMES.morning;
  }

  function clampWholeNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!isFinite(n)) return fallback;
    const rounded = Math.floor(n);
    if (rounded < min) return min;
    if (rounded > max) return max;
    return rounded;
  }

  function normalizeTimeText(value, fallback) {
    const text = String(value === null || value === undefined ? '' : value).trim();
    return REG_TIME_PATTERN.test(text) ? text : fallback;
  }

  /** Mốc bắt đầu sự kiện (ms) — cũng là hạn đăng ký mặc định (Q7). */
  function eventStartMs(dateText, startTime) {
    const date = String(dateText || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 0;
    const parts = date.split('-').map(Number);
    const time = normalizeTimeText(startTime, '07:30').split(':').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2], time[0], time[1], 0, 0);
    const ms = d.getTime();
    return isNaN(ms) ? 0 : ms;
  }

  /** Ánh xạ nhóm → mã ghế mờ, xáo trộn theo từng sự kiện. */
  function randomSeatGroupMap() {
    return Math.random() < 0.5
      ? { old: 'p', new: 'q' }
      : { old: 'q', new: 'p' };
  }

  function isValidSeatGroupMap(value) {
    if (!value || typeof value !== 'object') return false;
    const a = value.old;
    const b = value.new;
    if (a !== 'p' && a !== 'q') return false;
    if (b !== 'p' && b !== 'q') return false;
    return a !== b;
  }

  /**
   * Chuẩn hoá khối `registration`. Giá trị sai/thiếu đều về mặc định an toàn:
   * chưa cho đăng ký (`enabled: false`), nên một bản ghi hỏng không bao giờ
   * tự mở cổng đăng ký.
   *
   * @param {object} raw Khối registration người dùng gửi lên.
   * @param {object} eventData Sự kiện (cần `date`, `timeOfDay`).
   * @param {object} previous Khối registration cũ (giữ `poolOf` đã sinh).
   */
  function normalizeRegistration(raw, eventData, previous) {
    const input = raw && typeof raw === 'object' ? raw : {};
    const prev = previous && typeof previous === 'object' ? previous : {};
    const evt = eventData && typeof eventData === 'object' ? eventData : {};
    const timeOfDay = evt.timeOfDay || 'morning';
    const fallbackTimes = defaultTimesFor(timeOfDay);

    const mode = input.mode === 'split' ? 'split' : 'any';
    const startTime = normalizeTimeText(input.startTime, fallbackTimes.startTime);
    let endTime = normalizeTimeText(input.endTime, fallbackTimes.endTime);
    if (endTime <= startTime) endTime = fallbackTimes.endTime;
    if (endTime <= startTime) endTime = startTime;

    const oldSeats = clampWholeNumber(input.oldSeats, 0, REG_MAX_SEATS_PER_GROUP, 0);
    const newSeats = clampWholeNumber(input.newSeats, 0, REG_MAX_SEATS_PER_GROUP, 0);
    const capacity = mode === 'split'
      ? oldSeats + newSeats
      : clampWholeNumber(input.capacity, 1, REG_MAX_SEATS_PER_GROUP, 10);

    const startMs = eventStartMs(evt.date, startTime);
    let deadline = Number(input.deadline);
    if (!isFinite(deadline) || deadline <= 0) deadline = startMs;
    // Hạn đăng ký không được muộn hơn lúc sự kiện bắt đầu.
    if (startMs > 0 && deadline > startMs) deadline = startMs;

    const description = String(input.description === null || input.description === undefined
      ? '' : input.description).trim().slice(0, REG_MAX_DESCRIPTION);

    const block = {
      enabled: input.enabled === true,
      open: input.open !== false,
      mode: mode,
      capacity: capacity,
      oldSeats: oldSeats,
      newSeats: newSeats,
      deadline: deadline,
      description: description,
      startTime: startTime,
      endTime: endTime
    };

    // Sinh MỘT LẦN rồi giữ nguyên: đổi ánh xạ khi đã có người đăng ký sẽ biến
    // ghế đang ngồi thành ghế "sai nhóm" ở lần ghi kế tiếp.
    if (isValidSeatGroupMap(prev.poolOf)) {
      block.poolOf = { old: prev.poolOf.old, new: prev.poolOf.new };
    } else if (isValidSeatGroupMap(input.poolOf)) {
      block.poolOf = { old: input.poolOf.old, new: input.poolOf.new };
    } else if (mode === 'split') {
      block.poolOf = randomSeatGroupMap();
    }
    return block;
  }

  function create(deps) {
    const { state, STORAGE_KEYS, escapeHtml, escapeCsvCell, showToast } = deps;

    /**
     * ==========================================================================
     * 1. QUẢN LÝ SỰ KIỆN & HOẠT ĐỘNG NGOẠI KIỂM TUYỂN SINH (EVENT MANAGER)
     * ==========================================================================
     */
    const EventManager = {
      getEvents(monthKey) {
        let list = [];
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.EVENTS);
          if (raw) list = JSON.parse(raw);
        } catch (e) {
          console.error('Lỗi khi đọc danh sách sự kiện:', e);
          list = [];
        }
        if (!Array.isArray(list)) list = [];

        // Sắp xếp theo ngày tăng dần
        list.sort((a, b) => {
          const dateA = new Date(a.date || 0).getTime();
          const dateB = new Date(b.date || 0).getTime();
          return dateA - dateB;
        });

        if (monthKey) {
          return list.filter(e => {
            if (e.monthKey === monthKey) return true;
            if (e.date && e.date.startsWith(monthKey)) return true;
            return false;
          });
        }

        return list;
      },

      saveEvents(list) {
        try {
          localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(list));
  window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: [STORAGE_KEYS.EVENTS] } }));
        } catch (err) {
          console.error('Lỗi khi lưu danh sách sự kiện:', err);
          showToast('Lỗi lưu trữ danh sách sự kiện!', 'error');
        }
      },

      addEvent(eventData) {
        if (!eventData || !eventData.title || !eventData.title.trim() || !eventData.date || !eventData.date.trim()) {
          throw new Error('Sự kiện phải có tiêu đề và ngày diễn ra');
        }

        const list = this.getEvents();
        const createdAt = Date.now();
        const timeOfDay = eventData.timeOfDay || 'morning';
        const defaultUnits = timeOfDay === 'fullday' ? 2 : 1;
        const workUnits = (typeof eventData.workUnits === 'number' && !isNaN(eventData.workUnits))
          ? eventData.workUnits
          : defaultUnits;

        const dateStr = eventData.date.trim();
        const monthKey = eventData.monthKey || dateStr.substring(0, 7);

        const newEvent = {
          id: eventData.id || ('evt_' + createdAt + '_' + Math.random().toString(36).slice(2, 8)),
          title: eventData.title.trim(),
          date: dateStr,
          monthKey: monthKey,
          location: (eventData.location || '').trim(),
          timeOfDay: timeOfDay,
          workUnits: workUnits,
          assignedStudentIds: Array.isArray(eventData.assignedStudentIds) ? [...eventData.assignedStudentIds] : [],
          note: (eventData.note || '').trim(),
          createdAt: createdAt
        };
        newEvent.registration = normalizeRegistration(eventData.registration, newEvent, null);
        newEvent.registeredMssvs = Array.isArray(eventData.registeredMssvs)
          ? eventData.registeredMssvs.map(m => String(m)).filter(Boolean)
          : [];

        list.push(newEvent);
        this.saveEvents(list);
        state.events = list;
        return newEvent;
      },

      /**
       * Sửa một sự kiện TẠI CHỖ.
       *
       * Trước đây "sửa" là xoá rồi thêm lại (js/admin.js), nên `createdAt` bị
       * đặt lại mỗi lần sửa. Với đăng ký trực tuyến thì `id` là khoá của ba
       * nhánh trên Firebase, nên bản ghi phải ổn định tuyệt đối.
       *
       * Ném lỗi (thông điệp tiếng Việt, hiện được lên giao diện) trong hai
       * trường hợp người dùng phải biết:
       *   - đổi chế độ hạn mức khi đã có người đăng ký;
       *   - giảm sức chứa xuống dưới số người đã đăng ký.
       */
      updateEvent(id, patch) {
        const list = this.getEvents();
        const idx = list.findIndex(e => e && e.id === id);
        if (idx < 0) return null;

        const current = list[idx];
        const incoming = patch && typeof patch === 'object' ? patch : {};
        const registrants = Array.isArray(current.registeredMssvs) ? current.registeredMssvs : [];
        const prevReg = current.registration && typeof current.registration === 'object'
          ? current.registration
          : {};

        const timeOfDay = incoming.timeOfDay || current.timeOfDay || 'morning';
        const dateStr = String(incoming.date !== undefined ? incoming.date : current.date || '').trim();
        const defaultUnits = timeOfDay === 'fullday' ? 2 : 1;

        const next = {
          id: current.id,
          title: String(incoming.title !== undefined ? incoming.title : current.title || '').trim(),
          date: dateStr,
          monthKey: incoming.monthKey || dateStr.substring(0, 7) || current.monthKey,
          location: String(incoming.location !== undefined ? incoming.location : current.location || '').trim(),
          timeOfDay: timeOfDay,
          workUnits: (typeof incoming.workUnits === 'number' && !isNaN(incoming.workUnits))
            ? incoming.workUnits
            : ((typeof current.workUnits === 'number' && !isNaN(current.workUnits)) ? current.workUnits : defaultUnits),
          assignedStudentIds: Array.isArray(incoming.assignedStudentIds)
            ? [...incoming.assignedStudentIds]
            : (Array.isArray(current.assignedStudentIds) ? [...current.assignedStudentIds] : []),
          note: String(incoming.note !== undefined ? incoming.note : current.note || '').trim(),
          createdAt: current.createdAt || Date.now(),
          registeredMssvs: [...registrants]
        };

        if (!next.title || !next.date) {
          throw new Error('Sự kiện phải có tiêu đề và ngày diễn ra');
        }

        const nextReg = normalizeRegistration(
          incoming.registration !== undefined ? incoming.registration : prevReg,
          next,
          prevReg
        );

        const prevMode = prevReg.mode === 'split' ? 'split' : 'any';
        if (registrants.length > 0 && nextReg.mode !== prevMode) {
          throw new Error('Đã có ' + registrants.length + ' bạn đăng ký sự kiện này nên không đổi được '
            + 'cách chia hạn mức. Hãy gỡ hết người đăng ký, hoặc tạo một sự kiện mới.');
        }
        if (nextReg.enabled && nextReg.capacity < registrants.length) {
          throw new Error('Sức chứa (' + nextReg.capacity + ') nhỏ hơn số người đã đăng ký ('
            + registrants.length + '). Hãy gỡ người khỏi danh sách đăng ký trước khi giảm.');
        }
        next.registration = nextReg;

        list[idx] = next;
        this.saveEvents(list);
        state.events = list;
        return next;
      },

      /** Khối registration đã chuẩn hoá của một sự kiện (bản ghi cũ cũng đọc được). */
      registrationOf(evt) {
        const source = evt && typeof evt === 'object' ? evt : {};
        return normalizeRegistration(source.registration, source, source.registration);
      },

      /** Danh sách MSSV đã đăng ký (đồng bộ từ Cloud). */
      registrantsOf(evt) {
        if (!evt || !Array.isArray(evt.registeredMssvs)) return [];
        return evt.registeredMssvs.map(m => String(m)).filter(Boolean);
      },

      /** Đổi chế độ hạn mức có bị chặn hay không (đã có người đăng ký). */
      isModeLocked(evt) {
        return this.registrantsOf(evt).length > 0;
      },

      /**
       * Sơ đồ ghế của một sự kiện: { a0:true, … } hoặc { p0:true, …, q0:true, … }.
       * Dùng js/event_board.js để admin và sinh viên luôn đếm giống nhau.
       */
      seatPlanOf(evt) {
        const reg = this.registrationOf(evt);
        const board = (typeof window !== 'undefined' && window.EventBoard) ? window.EventBoard : null;
        if (!board) return {};
        if (reg.mode !== 'split') {
          return board.buildSeatPlan({ mode: 'any', capacity: reg.capacity });
        }
        const map = isValidSeatGroupMap(reg.poolOf) ? reg.poolOf : { old: 'p', new: 'q' };
        const groupSizes = {};
        groupSizes[map.old] = reg.oldSeats;
        groupSizes[map.new] = reg.newSeats;
        return board.buildSeatPlan({ mode: 'split', groupSizes: groupSizes });
      },

      /** Mã ghế mờ của một cộng tác viên trong một sự kiện: 'a' | 'p' | 'q'. */
      seatGroupOfStudent(evt, student) {
        const reg = this.registrationOf(evt);
        if (reg.mode !== 'split') return 'a';
        const map = isValidSeatGroupMap(reg.poolOf) ? reg.poolOf : { old: 'p', new: 'q' };
        const role = student && typeof student === 'object' ? student.role : '';
        return role === 'old' ? map.old : map.new;
      },

      /**
       * Ghi lại danh sách MSSV đã đăng ký, lấy từ `tvts_requests/event_regs`.
       *
       * Đây là nguồn duy nhất để đăng ký TỰ ĐỘNG thành công sự kiện: cán bộ
       * "Gỡ" một người khỏi danh sách đăng ký thì ở lần đồng bộ kế tiếp người
       * đó mất công — không cần một màn chấm công riêng.
       *
       * @param {object} regsMap { eventId: { MSSV: {seat, uid, at} } }
       * @returns {{changed:number, total:number}}
       */
      syncRegistrants(regsMap) {
        const map = regsMap && typeof regsMap === 'object' ? regsMap : {};
        const list = this.getEvents();
        let changed = 0;
        let total = 0;

        list.forEach(evt => {
          if (!evt || !evt.id) return;
          const node = map[evt.id];
          const next = (node && typeof node === 'object')
            ? Object.keys(node)
              .filter(mssv => node[mssv] !== null && node[mssv] !== undefined)
              .map(mssv => String(mssv))
              .sort()
            : [];
          total += next.length;
          const prev = Array.isArray(evt.registeredMssvs) ? evt.registeredMssvs.map(String) : [];
          if (prev.length !== next.length || prev.slice().sort().join('|') !== next.join('|')) {
            evt.registeredMssvs = next;
            changed += 1;
          } else {
            evt.registeredMssvs = next;
          }
        });

        if (changed > 0) {
          this.saveEvents(list);
          state.events = list;
        }
        return { changed, total };
      },

      assignStudent(eventId, studentIdOrMssv) {
        const list = this.getEvents();
        const evt = list.find(e => e.id === eventId);
        if (!evt) return false;

        if (!Array.isArray(evt.assignedStudentIds)) {
          evt.assignedStudentIds = [];
        }

        if (evt.assignedStudentIds.includes(studentIdOrMssv)) {
          return false; // Đã tồn tại, tránh trùng lặp
        }

        evt.assignedStudentIds.push(studentIdOrMssv);
        this.saveEvents(list);
        state.events = list;
        return true;
      },

      deleteEvent(id) {
        let list = this.getEvents();
        const initialLen = list.length;
        list = list.filter(e => e.id !== id);
        if (list.length === initialLen) {
          return false;
        }
        this.saveEvents(list);
        state.events = list;
        return true;
      }
    };

    /**
     * Mã ca BỊ ĐÓNG (ngày nghỉ lễ) của một tuần trong lịch tháng.
     *
     * Chỉ đọc lịch ĐÃ LƯU của chính bản lịch đó (D3): `week.calendarInfo`, rồi
     * `monthSchedule.calendarWeeks[wIdx]`. Không tính lại theo lịch hiện hành —
     * bản lưu trữ của tháng cũ phải chấm công đúng như lúc nó được xếp.
     * Chưa nạp được MonthCalendarHelper -> trả [] (không lọc gì, không vỡ).
     * @param {object} week
     * @param {object} monthSchedule
     * @param {number} wIdx
     * @returns {string[]}
     */
    function holidayShiftIdsOf(week, monthSchedule, wIdx) {
      const helper = (typeof window !== 'undefined' && window.MonthCalendarHelper) || null;
      if (!helper || typeof helper.getHolidayShiftIds !== 'function') return [];
      let info = (week && week.calendarInfo) || null;
      if (!info && monthSchedule && Array.isArray(monthSchedule.calendarWeeks)) {
        info = monthSchedule.calendarWeeks[wIdx] || null;
      }
      if (!info && week && week.days) info = week;
      if (!info) return [];
      return helper.getHolidayShiftIds(info) || [];
    }

    /**
     * ==========================================================================
     * 2. BỘ TÍNH CÔNG THÁNG & CHẤM CÔNG CTV (PAYROLL CALCULATOR)
     * ==========================================================================
     */
    const PayrollCalculator = {
      calculateOfficeShifts(student, monthSchedule) {
        if (!student || !monthSchedule) {
          return { count: 0, details: [] };
        }

        const weeks = Array.isArray(monthSchedule.weeks) ? monthSchedule.weeks : [];
        let count = 0;
        const details = [];

        const targetId = student.id;
        const targetMssv = student.studentId;

        weeks.forEach((w, wIdx) => {
          const weekNum = w.weekNumber || w.weekNum || (wIdx + 1);
          const schedTable = w.scheduleTable || {};
          // D2: ngày nghỉ lễ KHÔNG tính công, kể cả khi lịch cũ còn sót người ở
          // ô đó (ô được gán tay trước khi ngày 01/01 thành ngày nghỉ).
          const closedShiftIds = holidayShiftIdsOf(w, monthSchedule, wIdx);

          Object.entries(schedTable).forEach(([shiftId, slot]) => {
            if (!slot) return;
            if (closedShiftIds.indexOf(shiftId) >= 0) return;

            const isMatch = (member) => {
              if (!member) return false;
              return (targetId && member.id === targetId) ||
                     (targetMssv && (member.studentId === targetMssv || member.id === targetMssv));
            };

            if (isMatch(slot.oldMember) || isMatch(slot.newMember) || isMatch(slot.thirdMember)) {
              count += 1;
              const dayKey = slot.dayKey || shiftId.split('_')[0];
              const period = slot.period || (shiftId.endsWith('_S') ? 'S' : 'C');
              const periodName = period === 'S' ? 'Sáng' : 'Chiều';
              details.push(`Tuần ${weekNum}: ${dayKey} ${periodName} (${shiftId})`);
            }
          });
        });

        return { count, details };
      },

      calculateEventWorkUnits(student, events, monthKey) {
        if (!student || !Array.isArray(events)) {
          return { count: 0, workUnits: 0, details: [] };
        }

        let count = 0;
        let totalWorkUnits = 0;
        const details = [];

        const targetId = student.id;
        const targetMssv = student.studentId;

        events.forEach(evt => {
          if (!evt) return;
          if (monthKey) {
            const matchMonth = evt.monthKey === monthKey || (evt.date && evt.date.startsWith(monthKey));
            if (!matchMonth) return;
          }

          // Công sự kiện đếm theo HỢP của hai nguồn, KHÔNG cộng trùng:
          //   - `assignedStudentIds`: cán bộ phân công tay (có từ trước).
          //   - `registeredMssvs`: sinh viên tự đăng ký trực tuyến (đồng bộ từ
          //     tvts_requests/event_regs). Quyết định D3: đăng ký tự vào công.
          // Cán bộ "Gỡ" một người khỏi danh sách đăng ký ⇒ MSSV rời
          // `registeredMssvs` ở lần đồng bộ kế tiếp ⇒ mất công. Đó cũng là cách
          // đánh dấu người vắng mặt.
          const assigned = Array.isArray(evt.assignedStudentIds) ? evt.assignedStudentIds : [];
          const registered = Array.isArray(evt.registeredMssvs) ? evt.registeredMssvs : [];
          const isAssigned = (targetId && (assigned.includes(targetId) || registered.includes(targetId))) ||
                             (targetMssv && (assigned.includes(targetMssv) || registered.includes(targetMssv)));

          if (isAssigned) {
            count += 1;
            const timeOfDay = evt.timeOfDay || 'morning';
            const units = (typeof evt.workUnits === 'number' && !isNaN(evt.workUnits))
              ? evt.workUnits
              : (timeOfDay === 'fullday' ? 2 : 1);

            totalWorkUnits += units;
            details.push({
              id: evt.id,
              title: evt.title,
              date: evt.date,
              timeOfDay: evt.timeOfDay,
              workUnits: units
            });
          }
        });

        return { count, workUnits: totalWorkUnits, details };
      },

      calculateMonthlyPayroll(param1, param2, param3, param4) {
        let students = [];
        let monthSchedule = null;
        let events = [];
        let monthKey = null;

        if (param1 && !Array.isArray(param1) && typeof param1 === 'object') {
          students = param1.students || [];
          monthSchedule = param1.monthSchedule || null;
          events = param1.events || [];
          monthKey = param1.monthKey || null;
        } else {
          students = Array.isArray(param1) ? param1 : [];
          monthSchedule = param2 || null;
          events = Array.isArray(param3) ? param3 : [];
          monthKey = param4 || null;
        }

        const results = [];

        students.forEach(st => {
          const office = this.calculateOfficeShifts(st, monthSchedule);
          const eventData = this.calculateEventWorkUnits(st, events, monthKey);
          const totalWorkUnits = office.count + eventData.workUnits;

          results.push({
            studentId: st.id,
            studentMssv: st.studentId || '',
            fullName: st.fullName || '',
            role: st.role || 'new',
            officeShiftsCount: office.count,
            eventCount: eventData.count,
            eventWorkUnits: eventData.workUnits,
            totalWorkUnits: totalWorkUnits,
            officeShiftDetails: office.details,
            eventDetails: eventData.details
          });
        });

        // Sắp xếp: totalWorkUnits giảm dần, sau đó theo fullName tiếng Việt
        results.sort((a, b) => {
          if (b.totalWorkUnits !== a.totalWorkUnits) {
            return b.totalWorkUnits - a.totalWorkUnits;
          }
          return (a.fullName || '').localeCompare(b.fullName || '', 'vi');
        });

        return results;
      },

      getPayrollSummary(payrollItems) {
        const items = Array.isArray(payrollItems) ? payrollItems : [];
        const totalStudents = items.length;
        const oldStudentsCount = items.filter(p => p.role === 'old').length;
        const newStudentsCount = items.filter(p => p.role === 'new').length;
        const totalOfficeShifts = items.reduce((sum, p) => sum + (p.officeShiftsCount || 0), 0);
        const totalEventUnits = items.reduce((sum, p) => sum + (p.eventWorkUnits || 0), 0);
        const grandTotalWorkUnits = items.reduce((sum, p) => sum + (p.totalWorkUnits || 0), 0);

        return {
          totalStudents,
          oldStudentsCount,
          newStudentsCount,
          totalOfficeShifts,
          totalEventUnits,
          grandTotalWorkUnits
        };
      },

      getPayrollFromBackup(backupItem) {
        if (!backupItem || !backupItem.payload) {
          return {
            backupId: '',
            monthKey: '',
            monthLabel: '',
            createdAt: 0,
            payrollItems: [],
            summary: this.getPayrollSummary([])
          };
        }

        const monthKey = backupItem.monthKey || '2026-10';
        const monthLabel = backupItem.monthLabel || backupItem.name || 'Tháng 10/2026';
        const students = backupItem.payload.students || [];
        const monthSchedule = backupItem.payload.monthSchedule || null;
        const events = backupItem.payload.events || [];

        const payrollItems = this.calculateMonthlyPayroll({
          students,
          monthSchedule,
          events,
          monthKey
        });

        const summary = this.getPayrollSummary(payrollItems);

        return {
          backupId: backupItem.id,
          monthKey: monthKey,
          monthLabel: monthLabel,
          createdAt: backupItem.createdAt,
          payrollItems: payrollItems,
          summary: summary
        };
      },

      exportReport(payrollReport, format = 'csv') {
        const items = payrollReport.payrollItems || [];
        const monthLabel = payrollReport.monthLabel || 'Kỳ Trực';

        if (format === 'csv') {
          const rows = [
            `"BẢNG CHẤM CÔNG CỘNG TÁC VIÊN BAN TƯ VẤN TUYỂN SINH - ${monthLabel}"`,
            `"Xuất ngày: ${new Date().toLocaleDateString('vi-VN')}"`,
            '',
            '"STT","MSSV","Họ và Tên","Số Ca Trực VP","Số Sự Kiện","Công Sự Kiện","Tổng Công Quy Đổi"'
          ];

          items.forEach((item, idx) => {
            rows.push([
            escapeCsvCell(idx + 1),
            escapeCsvCell(item.studentMssv),
            escapeCsvCell(item.fullName),
            escapeCsvCell(item.officeShiftsCount),
            escapeCsvCell(item.eventCount),
            escapeCsvCell(item.eventWorkUnits),
            escapeCsvCell(item.totalWorkUnits)
          ].join(','));
          });

          return '\uFEFF' + rows.join('\r\n');
        }

        if (format === 'html') {
          const rowsHtml = items.map((item, idx) => {
            return `
              <tr>
                <td>${idx + 1}</td>
                <td>${escapeHtml(item.studentMssv)}</td>
                <td>${escapeHtml(item.fullName)}</td>
                <td>${item.officeShiftsCount}</td>
                <td>${item.eventCount}</td>
                <td>${item.eventWorkUnits}</td>
                <td><strong>${item.totalWorkUnits}</strong></td>
              </tr>
            `;
          }).join('');

          return `
            <table class="payroll-report-table">
              <thead>
                <tr>
                  <th>STT</th>
                  <th>MSSV</th>
                  <th>Họ và Tên</th>
                  <th>Trực VP</th>
                  <th>Sự Kiện</th>
                  <th>Công SK</th>
                  <th>Tổng Công</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          `;
        }

        return '';
      }
    };

    return { EventManager, PayrollCalculator };
  }

  // `normalizeRegistration` xuất riêng để kiểm thử được mà không cần dựng
  // state/DOM, và để js/cloud_sync.js đọc cùng một bộ mặc định.
  window.PayrollEvents = { create, normalizeRegistration, eventStartMs, defaultTimesFor };
})();
