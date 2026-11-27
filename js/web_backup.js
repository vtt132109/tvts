/**
 * ==========================================================================
 * KHO SAO LƯU TRỰC TIẾP TRÊN WEB (tách từ js/admin.js — #3.4)
 * ==========================================================================
 * Đọc/dọn/ghi danh sách bản sao lưu trong localStorage (tối đa 6 bản, 180
 * ngày) và dựng một bản sao lưu mới từ dữ liệu hiện tại.
 *
 * Không đụng DOM trực tiếp; mọi thứ cần từ admin được truyền qua `deps`:
 *   state, STORAGE_KEYS, PayrollCalculator, auditLog, canAutoPushToCloud,
 *   captureMonthSnapshot, mirrorToIndexedDb, pushCloudWithWarning, showToast,
 *   renderWebBackupsTable, updateBackupStats.
 * Phần khôi phục / xoá / giao diện bảng sao lưu vẫn ở admin.js.
 *
 * Nạp TRƯỚC js/admin.js.
 */

(() => {
  'use strict';

  function create(deps) {
    const {
      state, STORAGE_KEYS, PayrollCalculator, auditLog, canAutoPushToCloud,
      captureMonthSnapshot, mirrorToIndexedDb, pushCloudWithWarning, showToast,
      renderWebBackupsTable, updateBackupStats
    } = deps;

    /**
     * ==========================================================================
     * HỆ THỐNG SAO LƯU TRỰC TIẾP TRÊN WEB (TỐI ĐA 6 THÁNG / 180 NGÀY)
     * ==========================================================================
     */
    const MAX_WEB_BACKUPS = 6;
    const RETENTION_PERIOD_MS = 180 * 24 * 60 * 60 * 1000; // 6 tháng (~180 ngày)

    /**
     * Số tuần ghi vào `stats.weekCount` của một bản sao lưu.
     *
     * Thứ tự ưu tiên (D3):
     *   1. Độ dài mảng tuần CỦA CHÍNH bản lịch đang sao lưu
     *      (MonthCalendarHelper.getStoredWeekCount) — bản lưu trữ của tháng cũ
     *      phải giữ nguyên 4 tuần dù lịch hiện hành đã sang kỳ 5 tuần.
     *   2. Số tuần thật của tháng theo lịch (4 hoặc 5) khi chưa có lịch nào.
     * Tuyệt đối không mặc định 4: tháng 12/2026 trở đi có thể là 5 tuần.
     * @param {object} schedule
     * @param {number} month
     * @param {number} year
     * @returns {number}
     */
    function backupWeekCount(schedule, month, year) {
      const stored = (schedule && Array.isArray(schedule.weeks)) ? schedule.weeks.length : 0;
      if (stored > 0) return stored;
      const helper = (typeof window !== 'undefined' && window.MonthCalendarHelper) || null;
      if (!helper) return 0;
      // Tháng của CHÍNH bản lịch được ưu tiên (giống cách `backupMonthKey` lấy
      // monthSched.monthKey trước state), rồi mới đến tháng admin đang xem.
      const schedMonth = schedule ? parseInt(schedule.month, 10) : 0;
      const schedYear = schedule ? parseInt(schedule.year, 10) : 0;
      const n = parseInt(helper.getStoredWeekCount(
        schedule, schedMonth || month, schedYear || year), 10);
      return n >= 0 ? n : 0;
    }

    function getWebBackups() {
      let list = [];
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.WEB_BACKUPS);
        if (raw) list = JSON.parse(raw);
      } catch (e) {
        console.error('Lỗi khi đọc danh sách bản sao lưu web:', e);
        list = [];
      }

      if (!Array.isArray(list)) list = [];

      // Tự động dọn dẹp các bản sao lưu cũ quá 6 tháng (180 ngày)
      const now = Date.now();
      const initialLen = list.length;
      list = list.filter(item => {
        if (!item || !item.createdAt) return false;
        return (now - item.createdAt) <= RETENTION_PERIOD_MS;
      });

      // Sắp xếp mới nhất lên đầu
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      // Giới hạn tối đa 6 bản gần nhất
      if (list.length > MAX_WEB_BACKUPS) {
        list = list.slice(0, MAX_WEB_BACKUPS);
      }

      // Nếu có sự thay đổi do dọn dẹp bản cũ quá 6 tháng, lưu ngược lại
      if (list.length !== initialLen) {
        try {
          localStorage.setItem(STORAGE_KEYS.WEB_BACKUPS, JSON.stringify(list));
        } catch (err) {}
      }

      return list;
    }

    function saveWebBackups(list) {
      try {
        localStorage.setItem(STORAGE_KEYS.WEB_BACKUPS, JSON.stringify(list));
        mirrorToIndexedDb(STORAGE_KEYS.WEB_BACKUPS);
        window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: [STORAGE_KEYS.WEB_BACKUPS] } }));
        if (canAutoPushToCloud()) {
          pushCloudWithWarning();
        }
      } catch (err) {
        console.error('Lỗi khi lưu bản sao lưu web:', err);
        showToast('Lỗi lưu trữ: Bộ nhớ LocalStorage trình duyệt có thể đã đầy!', 'error');
      }
    }

    function createWebBackup(customName) {
      captureMonthSnapshot(state.monthSchedule);
      let swapList = [];
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.SWAP_REQUESTS);
        if (raw) swapList = JSON.parse(raw);
      } catch (e) {}

      const now = new Date();
      const createdAt = Date.now();
      const monthNum = state.currentMonth || (now.getMonth() + 1);
      const yearNum = state.currentYear || now.getFullYear();
      const monthKey = `${yearNum}-${String(monthNum).padStart(2, '0')}`;
      const monthLabel = `Tháng ${String(monthNum).padStart(2, '0')}/${yearNum}`;

      const defaultName = (typeof customName === 'string' && customName.trim())
        ? customName.trim()
        : `Bản Chấm Công & Sao Lưu Tháng ${String(monthNum).padStart(2, '0')}/${yearNum}`;

      let studentList = (state.students && state.students.length > 0) ? state.students : [];
      if (studentList.length === 0) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.STUDENTS);
          if (raw) studentList = JSON.parse(raw) || [];
        } catch (e) {}
      }

      let monthSched = state.monthSchedule;
      if (!monthSched) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.MONTH_SCHEDULE);
          if (raw) monthSched = JSON.parse(raw);
        } catch (e) {}
      }

      if (monthSched && monthSched.monthSnapshot) studentList = monthSched.monthSnapshot.students || studentList;

      let schedRes = state.scheduleResult;
      if (!schedRes) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.SCHEDULE);
          if (raw) schedRes = JSON.parse(raw);
        } catch (e) {}
      }

      let regCfg = state.regConfig;
      if (!regCfg) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.REG_CONFIG);
          if (raw) regCfg = JSON.parse(raw);
        } catch (e) {}
      }

      let adminUserList = (state.adminUsers && state.adminUsers.length > 0) ? state.adminUsers : [];
      if (adminUserList.length === 0) {
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_USERS);
          if (raw) adminUserList = JSON.parse(raw) || [];
        } catch (e) {}
      }

      let eventList = [];
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.EVENTS);
        if (raw) eventList = JSON.parse(raw) || [];
      } catch (e) {}
      if (eventList.length === 0 && state.events && state.events.length > 0) {
        eventList = state.events;
      }

      // ⚠️ Phải truyền monthKey: không có nó, calculateEventWorkUnits KHÔNG lọc
      // theo tháng, nên công của sự kiện MỌI tháng đều cộng vào bản sao lưu của
      // tháng này — tổng công bị thổi phồng theo thời gian.
      const backupMonthKey = monthSched?.monthKey
        || (monthSched?.month && monthSched?.year
          ? `${monthSched.year}-${String(monthSched.month).padStart(2, '0')}`
          : `${state.currentYear || 2026}-${String(state.currentMonth || 10).padStart(2, '0')}`);

      if (monthSched && monthSched.monthSnapshot) {
        regCfg = monthSched.monthSnapshot.regConfig || regCfg;
        eventList = monthSched.monthSnapshot.events || eventList;
      }
      const payroll = PayrollCalculator.calculateMonthlyPayroll(studentList, monthSched, eventList, backupMonthKey);
      const totalWorkUnits = payroll.reduce((sum, item) => sum + (item.totalWorkUnits || 0), 0);

      const backupPayload = {
        // monthKey để về sau lọc đúng công sự kiện của kỳ này. Trước đây
        // payload không có khoá tháng nên khi xem bảng chấm công của một bản
        // sao lưu, công của mọi tháng cộng chung vào.
        monthKey,
        month: monthNum,
        year: yearNum,
        students: studentList,
        monthSchedule: monthSched,
        scheduleResult: schedRes,
        regConfig: regCfg,
        adminUsers: adminUserList,
        swapRequests: swapList,
        events: eventList
      };

      const payloadJson = JSON.stringify(backupPayload);
      const sizeBytes = typeof Blob !== 'undefined' ? new Blob([payloadJson]).size : payloadJson.length;

      const backupItem = {
        id: `wbk_${createdAt}_${Math.random().toString(36).slice(2, 8)}`,
        name: defaultName,
        monthKey: monthKey,
        monthLabel: monthLabel,
        createdAt: createdAt,
        expiresAt: createdAt + RETENTION_PERIOD_MS,
        sizeBytes: sizeBytes,
        stats: {
          studentCount: studentList.length,
          // Số tuần của ĐÚNG bản lịch đang sao lưu (D3: bản đã lưu là nguồn sự
          // thật cho chính nó). Không có lịch thì lấy số tuần thật của tháng
          // (4 hoặc 5) chứ không mặc định 4 — tháng 12/2026 có 5 tuần.
          weekCount: backupWeekCount(monthSched, monthNum, yearNum),
          swapCount: swapList.length,
          adminCount: adminUserList.length,
          eventCount: eventList.length,
          totalWorkUnits: totalWorkUnits
        },
        payload: backupPayload
      };

      let backups = getWebBackups();
      backups.unshift(backupItem);

      if (backups.length > MAX_WEB_BACKUPS) {
        backups = backups.slice(0, MAX_WEB_BACKUPS);
      }

      saveWebBackups(backups);
      renderWebBackupsTable();
      updateBackupStats();

      auditLog('BACKUP_CREATE', `Tạo bản sao lưu "${backupItem.name}" (${monthKey})`);
      return backupItem;
    }

    return {
      MAX_WEB_BACKUPS,
      RETENTION_PERIOD_MS,
      getWebBackups,
      saveWebBackups,
      createWebBackup
    };
  }

  window.WebBackupStore = { create };
})();
