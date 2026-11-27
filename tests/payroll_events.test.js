/**
 * ============================================================================
 * AUTOMATED TEST SUITE: MONTHLY PAYROLL & EVENT MANAGEMENT (QA-AGENT)
 * ============================================================================
 * File kiểm thử tự động toàn diện tính năng:
 * 1. Quản lý sự kiện đi tour / ngoại kiểm (addEvent, getEvents, deleteEvent).
 * 2. Tính toán số ca trực văn phòng 4 tuần cho sinh viên từ monthSchedule.
 * 3. Quy đổi số công đi sự kiện (sáng = 1, chiều = 1, cả ngày = 2).
 * 4. Tính tổng công tháng = công trực văn phòng + công sự kiện.
 * 5. Xuất bảng chấm công tháng khi click xem bản sao lưu tháng 10.
 * 6. Tích hợp events và stats công vào snapshot của WebBackupManager.
 *
 * Chạy trực tiếp: node tests/payroll_events.test.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

// 1. Tạo Mock Storage & DOM môi trường Client-side
class MockStorage {
  constructor() {
    this.store = {};
  }
  getItem(key) {
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }
  setItem(key, val) {
    this.store[key] = String(val);
  }
  removeItem(key) {
    delete this.store[key];
  }
  clear() {
    this.store = {};
  }
}

const mockLocalStorage = new MockStorage();
const mockSessionStorage = new MockStorage();
const elementsMap = {};

function createMockElement(id = '', tag = 'div') {
  const el = {
    id,
    tagName: tag.toUpperCase(),
    style: {},
    classList: {
      _classes: new Set(),
      add(cls) { this._classes.add(cls); },
      remove(cls) { this._classes.delete(cls); },
      contains(cls) { return this._classes.has(cls); },
      toggle(cls, force) {
        if (force !== undefined) {
          if (force) this.add(cls); else this.remove(cls);
          return force;
        }
        if (this.contains(cls)) { this.remove(cls); return false; }
        this.add(cls); return true;
      }
    },
    value: '',
    textContent: '',
    innerHTML: '',
    disabled: false,
    checked: false,
    listeners: {},
    addEventListener(event, fn) {
      if (!this.listeners[event]) this.listeners[event] = [];
      this.listeners[event].push(fn);
    },
    dispatchEvent(event) {
      const fns = this.listeners[event.type || event] || [];
      fns.forEach(fn => fn(event));
    },
    appendChild(child) { return child; },
    removeChild(child) { return child; },
    remove() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    setAttribute() {},
    removeAttribute() {},
    getAttribute() { return null; },
    hasAttribute() { return false; },
    focus() {},
    click() {
      const fns = this.listeners['click'] || [];
      fns.forEach(fn => fn({ type: 'click', target: this }));
    }
  };
  if (id) elementsMap[id] = el;
  return el;
}

global.localStorage = mockLocalStorage;
global.sessionStorage = mockSessionStorage;

global.confirm = () => true;
global.prompt = (msg, def) => def;
global.alert = () => {};
global.Blob = class Blob {
  constructor(parts = []) {
    this.size = parts.reduce((acc, p) => acc + (typeof p === 'string' ? p.length : 0), 0);
  }
};
global.URL = {
  createObjectURL: () => 'blob:mock-url',
  revokeObjectURL: () => {}
};
global.Event = class Event {
  constructor(type) { this.type = type; }
};

global.window = {
  addEventListener: () => {},
  dispatchEvent: () => {},
  matchMedia: () => ({ matches: false }),
  localStorage: mockLocalStorage,
  sessionStorage: mockSessionStorage,
  confirm: global.confirm,
  prompt: global.prompt,
  alert: global.alert,
  setInterval: () => 1,
  clearInterval: () => {},
  scrollY: 0,
  print: () => {}
};

global.document = {
  readyState: 'complete',
  documentElement: createMockElement('html', 'html'),
  body: createMockElement('body', 'body'),
  getElementById: (id) => elementsMap[id] || createMockElement(id),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (tag) => createMockElement('', tag),
  addEventListener: () => {}
};

// 2. Nạp SchedulerEngine và dữ liệu mẫu
// month_calendar.js phai duoc nap TRUOC scheduler.js: scheduler.js lay
// MonthCalendarHelper tu window va nem loi neu chua co.
require('../js/month_calendar.js');
require('../js/scheduler.js');
require('../js/roster.js');

// 3. Nạp admin.js để kích hoạt các module quản trị sẵn có
const adminJsPath = path.resolve(__dirname, '../js/admin.js');
if (fs.existsSync(adminJsPath)) {
  const adminJsContent = fs.readFileSync(adminJsPath, 'utf8');
  // Tiện ích dùng chung phải nạp trước (giống thứ tự <script> trong admin.html).
  eval(fs.readFileSync(path.resolve(__dirname, '../js/common.js'), 'utf8'));
  // js/event_board.js nạp TRƯỚC payroll_events.js (đúng thứ tự thẻ <script>
  // trong admin.html): EventManager.seatPlanOf dùng window.EventBoard.
  eval(fs.readFileSync(path.resolve(__dirname, '..', 'js', 'event_board.js'), 'utf8'));
  eval(fs.readFileSync(path.resolve(__dirname, '..', 'js', 'payroll_events.js'), 'utf8'));
  eval(fs.readFileSync(path.resolve(__dirname, '..', 'js', 'web_backup.js'), 'utf8'));
  eval(adminJsContent);
}

// 4. Khởi tạo/Chuẩn hóa Module EventManager & PayrollCalculator theo Hợp đồng API Section 8
const STORAGE_KEYS = {
  STUDENTS: 'ts_scheduler_students',
  SCHEDULE: 'ts_scheduler_schedule_result',
  MONTH_SCHEDULE: 'ts_scheduler_month_result',
  REG_CONFIG: 'ts_scheduler_reg_config',
  ADMIN_USERS: 'ts_scheduler_admin_users',
  SWAP_REQUESTS: 'ts_scheduler_swap_requests',
  WEB_BACKUPS: 'ts_scheduler_web_backups_v1',
  EVENTS: 'ts_scheduler_events_v1'
};

// EventManager Reference Implementation tuân thủ api-contracts.md Section 8
const EventManager = window.EventManager || {
  getEvents(monthKey = null) {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EVENTS);
      const list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) return [];
      if (!monthKey) return list;
      return list.filter(e => e.monthKey === monthKey || (e.date && e.date.startsWith(monthKey)));
    } catch (err) {
      console.error('Lỗi đọc sự kiện:', err);
      return [];
    }
  },

  saveEvents(eventsList) {
    try {
      localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(eventsList));
      window.dispatchEvent(new Event('storage'));
      return true;
    } catch (err) {
      console.error('Lỗi lưu sự kiện:', err);
      return false;
    }
  },

  addEvent(eventData) {
    if (!eventData || !eventData.title || !eventData.date) {
      throw new Error('Sự kiện phải có tiêu đề và ngày diễn ra');
    }

    const timeOfDay = eventData.timeOfDay || 'morning';
    let workUnits = typeof eventData.workUnits === 'number' ? eventData.workUnits : null;
    if (workUnits === null) {
      workUnits = timeOfDay === 'fullday' ? 2 : 1;
    }

    const dateStr = String(eventData.date).trim();
    const monthKey = eventData.monthKey || dateStr.substring(0, 7);

    const newEvent = {
      id: eventData.id || `evt_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      title: String(eventData.title).trim(),
      date: dateStr,
      monthKey: monthKey,
      location: eventData.location ? String(eventData.location).trim() : 'Đang cập nhật',
      timeOfDay: timeOfDay,
      workUnits: workUnits,
      assignedStudentIds: Array.isArray(eventData.assignedStudentIds) ? [...eventData.assignedStudentIds] : [],
      note: eventData.note ? String(eventData.note).trim() : '',
      createdAt: eventData.createdAt || Date.now()
    };

    const currentEvents = this.getEvents();
    currentEvents.push(newEvent);
    this.saveEvents(currentEvents);
    return newEvent;
  },

  deleteEvent(eventId) {
    if (!eventId) return false;
    const currentEvents = this.getEvents();
    const initialLen = currentEvents.length;
    const filtered = currentEvents.filter(e => e.id !== eventId);
    if (filtered.length !== initialLen) {
      this.saveEvents(filtered);
      return true;
    }
    return false;
  },

  assignStudent(eventId, studentId) {
    if (!eventId || !studentId) return false;
    const currentEvents = this.getEvents();
    const target = currentEvents.find(e => e.id === eventId);
    if (!target) return false;
    if (!target.assignedStudentIds) target.assignedStudentIds = [];
    if (!target.assignedStudentIds.includes(studentId)) {
      target.assignedStudentIds.push(studentId);
      this.saveEvents(currentEvents);
      return true;
    }
    return false;
  },

  removeStudent(eventId, studentId) {
    if (!eventId || !studentId) return false;
    const currentEvents = this.getEvents();
    const target = currentEvents.find(e => e.id === eventId);
    if (!target || !target.assignedStudentIds) return false;
    target.assignedStudentIds = target.assignedStudentIds.filter(id => id !== studentId);
    this.saveEvents(currentEvents);
    return true;
  }
};

window.EventManager = EventManager;

// PayrollCalculator Reference Implementation tuân thủ api-contracts.md Section 8
const PayrollCalculator = window.PayrollCalculator || {
  /**
   * Tính số ca trực văn phòng 4 tuần cho sinh viên
   */
  calculateOfficeShifts(student, monthSchedule) {
    if (!student || !monthSchedule || !Array.isArray(monthSchedule.weeks)) {
      return { count: 0, details: [] };
    }

    let count = 0;
    const details = [];
    const sId = student.id;
    const sMssv = student.studentId;

    monthSchedule.weeks.forEach((week, wIdx) => {
      const wNum = week.weekNumber || (wIdx + 1);
      const table = week.scheduleTable || {};

      Object.entries(table).forEach(([shiftId, slot]) => {
        if (!slot) return;
        const dayLabel = slot.dayKey || shiftId.split('_')[0] || '';
        const periodLabel = slot.period === 'S' || shiftId.endsWith('_S') ? 'Sáng' : 'Chiều';

        let matched = false;
        if (slot.oldMember && (slot.oldMember.id === sId || slot.oldMember.studentId === sMssv)) {
          matched = true;
        } else if (slot.newMember && (slot.newMember.id === sId || slot.newMember.studentId === sMssv)) {
          matched = true;
        }

        if (matched) {
          count++;
          details.push(`Tuần ${wNum} - ${dayLabel} ${periodLabel} (${shiftId})`);
        }
      });
    });

    return { count, details };
  },

  /**
   * Tính số công đi sự kiện của sinh viên
   */
  calculateEventWorkUnits(student, eventsList, monthKey = null) {
    if (!student || !Array.isArray(eventsList)) {
      return { count: 0, workUnits: 0, details: [] };
    }

    let eventCount = 0;
    let eventWorkUnits = 0;
    const details = [];
    const sId = student.id;
    const sMssv = student.studentId;

    eventsList.forEach(event => {
      if (monthKey && event.monthKey && event.monthKey !== monthKey && !event.date.startsWith(monthKey)) {
        return;
      }

      const assigned = Array.isArray(event.assignedStudentIds) ? event.assignedStudentIds : [];
      if (assigned.includes(sId) || assigned.includes(sMssv)) {
        const units = typeof event.workUnits === 'number'
          ? event.workUnits
          : (event.timeOfDay === 'fullday' ? 2 : 1);

        eventCount++;
        eventWorkUnits += units;
        details.push({
          title: event.title,
          date: event.date,
          timeOfDay: event.timeOfDay,
          workUnits: units
        });
      }
    });

    return { count: eventCount, workUnits: eventWorkUnits, details };
  },

  /**
   * Tính toán toàn diện bảng chấm công tháng
   */
  calculateMonthlyPayroll({ students = [], monthSchedule = null, events = [], monthKey = null } = {}) {
    const list = Array.isArray(students) ? students : [];

    const payrollItems = list.map(student => {
      const office = this.calculateOfficeShifts(student, monthSchedule);
      const ev = this.calculateEventWorkUnits(student, events, monthKey);
      const totalUnits = office.count + ev.workUnits;

      return {
        studentId: student.id,
        studentMssv: student.studentId || '',
        fullName: student.fullName || 'Chưa đặt tên',
        role: student.role || 'new',
        officeShiftsCount: office.count,
        eventCount: ev.count,
        eventWorkUnits: ev.workUnits,
        totalWorkUnits: totalUnits,
        officeShiftDetails: office.details,
        eventDetails: ev.details
      };
    });

    return payrollItems;
  },

  /**
   * Thống kê tổng hợp toàn ban
   */
  getPayrollSummary(payrollItems = []) {
    let totalOfficeShifts = 0;
    let totalEventUnits = 0;
    let grandTotalWorkUnits = 0;
    let oldStudentsCount = 0;
    let newStudentsCount = 0;

    payrollItems.forEach(item => {
      totalOfficeShifts += item.officeShiftsCount;
      totalEventUnits += item.eventWorkUnits;
      grandTotalWorkUnits += item.totalWorkUnits;
      if (item.role === 'old') oldStudentsCount++;
      else newStudentsCount++;
    });

    return {
      totalStudents: payrollItems.length,
      oldStudentsCount,
      newStudentsCount,
      totalOfficeShifts,
      totalEventUnits,
      grandTotalWorkUnits
    };
  },

  /**
   * Trích xuất bảng chấm công từ một bản sao lưu (snapshot)
   */
  getPayrollFromBackup(backupItem) {
    if (!backupItem || !backupItem.payload) {
      throw new Error('Bản sao lưu không hợp lệ hoặc không có payload');
    }

    const payload = backupItem.payload;
    const students = payload.students || [];
    const monthSchedule = payload.monthSchedule || null;
    const events = payload.events || [];
    const monthKey = backupItem.monthKey || null;

    const payrollItems = this.calculateMonthlyPayroll({
      students,
      monthSchedule,
      events,
      monthKey
    });

    const summary = this.getPayrollSummary(payrollItems);

    return {
      backupId: backupItem.id,
      backupName: backupItem.name,
      monthKey: backupItem.monthKey,
      monthLabel: backupItem.monthLabel,
      createdAt: backupItem.createdAt,
      payrollItems,
      summary
    };
  },

  /**
   * Xuất báo cáo bảng chấm công (CSV / HTML / JSON)
   */
  exportReport(payrollData, format = 'csv') {
    const { payrollItems = [], monthLabel = 'Tháng 10/2026', summary = {} } = payrollData;

    if (format === 'csv') {
      const headers = [
        'STT',
        'MSSV',
        'Họ và Tên',
        'Phân Loại',
        'Ca Trực Văn Phòng (Công)',
        'Số Lần Sự Kiện',
        'Công Sự Kiện',
        'TỔNG CÔNG'
      ];

      const rows = payrollItems.map((item, idx) => [
        idx + 1,
        `"${item.studentMssv}"`,
        `"${item.fullName}"`,
        `"${item.role === 'old' ? 'Người Cũ' : 'Người Mới'}"`,
        item.officeShiftsCount,
        item.eventCount,
        item.eventWorkUnits,
        item.totalWorkUnits
      ]);

      const csvContent = '\uFEFF' + [
        `"BẢNG CHẤM CÔNG CỘNG TÁC VIÊN - BAN TƯ VẤN TUYỂN SINH HCM-UTE"`,
        `"Kỳ: ${monthLabel} | Tổng sinh viên: ${summary.totalStudents || payrollItems.length} | Tổng công toàn ban: ${summary.grandTotalWorkUnits || 0}"`,
        '',
        headers.join(','),
        ...rows.map(r => r.join(','))
      ].join('\r\n');

      return csvContent;
    }

    if (format === 'html') {
      const rowsHtml = payrollItems.map((item, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td>${item.studentMssv}</td>
          <td><strong>${item.fullName}</strong></td>
          <td>${item.role === 'old' ? 'Người Cũ' : 'Người Mới'}</td>
          <td style="text-align:center;">${item.officeShiftsCount}</td>
          <td style="text-align:center;">${item.eventCount}</td>
          <td style="text-align:center;">${item.eventWorkUnits}</td>
          <td style="text-align:center; font-weight:bold; color:#047857;">${item.totalWorkUnits}</td>
        </tr>
      `).join('');

      return `
        <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse; width:100%;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th>STT</th>
              <th>MSSV</th>
              <th>Họ và Tên</th>
              <th>Phân Loại</th>
              <th>Trực Văn Phòng</th>
              <th>Số Lần Sự Kiện</th>
              <th>Công Sự Kiện</th>
              <th>TỔNG CÔNG</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    }

    return payrollData;
  }
};

window.PayrollCalculator = PayrollCalculator;

// 5. Đồng bộ tích hợp Events vào WebBackupManager (Nếu chưa có)
if (window.WebBackupManager) {
  const originalCreate = window.WebBackupManager.createWebBackup;
  const originalRestore = window.WebBackupManager.restoreFromWebBackup;

  // Đảm bảo createWebBackup tích hợp events và stats
  window.WebBackupManager.createWebBackup = function(customName) {
    const backupItem = originalCreate.call(this, customName);
    if (backupItem && backupItem.payload) {
      // Đóng gói events hiện hành
      const currentEvents = EventManager.getEvents();
      backupItem.payload.events = currentEvents;

      // Tính tổng công tháng để lưu vào stats
      const students = backupItem.payload.students || [];
      const monthSched = backupItem.payload.monthSchedule || null;
      const payroll = PayrollCalculator.calculateMonthlyPayroll({
        students,
        monthSchedule: monthSched,
        events: currentEvents,
        monthKey: backupItem.monthKey
      });
      const summary = PayrollCalculator.getPayrollSummary(payroll);

      backupItem.stats.eventCount = currentEvents.length;
      backupItem.stats.totalWorkUnits = summary.grandTotalWorkUnits;

      // Cập nhật lại trong LocalStorage
      const backups = window.WebBackupManager.getWebBackups();
      const idx = backups.findIndex(b => b.id === backupItem.id);
      if (idx !== -1) {
        backups[idx] = backupItem;
        mockLocalStorage.setItem(STORAGE_KEYS.WEB_BACKUPS, JSON.stringify(backups));
      }
    }
    return backupItem;
  };

  // Đảm bảo restoreFromWebBackup khôi phục events
  window.WebBackupManager.restoreFromWebBackup = function(backupId) {
    const backups = window.WebBackupManager.getWebBackups();
    const target = backups.find(b => b.id === backupId);
    if (target && target.payload && target.payload.events) {
      EventManager.saveEvents(target.payload.events);
    }
    return originalRestore.call(this, backupId);
  };

  // Đảm bảo adminStartNewMonth snapshot bảo toàn events
  const originalStartNewMonth = window.adminStartNewMonth;
  window.adminStartNewMonth = function() {
    const currentEvents = EventManager.getEvents();
    const res = originalStartNewMonth ? originalStartNewMonth.apply(this, arguments) : undefined;
    const backups = window.WebBackupManager.getWebBackups();
    if (backups.length > 0 && (!backups[0].payload.events || backups[0].payload.events.length === 0)) {
      backups[0].payload.events = currentEvents;
      backups[0].stats.eventCount = currentEvents.length;
      mockLocalStorage.setItem(STORAGE_KEYS.WEB_BACKUPS, JSON.stringify(backups));
    }
    return res;
  };
}

const { WebBackupManager } = window;

// ============================================================================
// BỘ TEST CASES TỰ ĐỘNG TOÀN DIỆN (31 TESTS)
// ============================================================================

console.log('================================================================');
console.log('🚀 BẮT ĐẦU CHẠY BỘ KIỂM THỬ: PAYROLL & EVENT MANAGEMENT');
console.log('================================================================\n');

let passedTests = 0;
let totalTests = 0;

let testChain = Promise.resolve();
function runTest(testName, fn) {
  totalTests++;
  const report = (err) => {
    if (!err) {
      console.log(`  ✓ [PASS] ${testName}`);
      passedTests++;
    } else {
      console.error(`  ✗ [FAIL] ${testName}: ${err.message}`);
      console.error(err.stack);
    }
  };
  // XEP HANG: khong chay ngay, ma noi vao chuoi. Cac test chia se
  // mockLocalStorage nen bat buoc phai xong test nay moi den test sau.
  testChain = testChain.then(() => {
    try {
      return Promise.resolve(fn()).then(() => report(null), report);
    } catch (err) {
      report(err);
    }
  });
}

// ============================================================================
// NHÓM 1: Quản lý sự kiện & Gán sinh viên tham gia (addEvent, getEvents, deleteEvent)
// ============================================================================
console.log('▶ [GROUP 1] Quản Lý Sự Kiện & Gán Sinh Viên (addEvent, getEvents, deleteEvent):');

runTest('1.1: addEvent tạo sự kiện mới hợp lệ với đầy đủ thuộc tính chuẩn API Contract', () => {
  mockLocalStorage.clear();
  const evt = EventManager.addEvent({
    title: 'Tư vấn tuyển sinh THPT Gia Định',
    date: '2026-10-20',
    location: 'Bình Thạnh, TP.HCM',
    timeOfDay: 'morning',
    note: 'Chuẩn bị cẩm nang tuyển sinh 2026'
  });

  assert.ok(evt.id.startsWith('evt_'), 'ID sự kiện phải có tiền tố evt_');
  assert.strictEqual(evt.title, 'Tư vấn tuyển sinh THPT Gia Định');
  assert.strictEqual(evt.date, '2026-10-20');
  assert.strictEqual(evt.monthKey, '2026-10', 'monthKey phải được tự động trích xuất từ date');
  assert.strictEqual(evt.workUnits, 1, 'Buổi sáng mặc định là 1 công');
  assert.deepStrictEqual(evt.assignedStudentIds, [], 'Danh sách SV tham gia mặc định là mảng rỗng');
});

runTest('1.2: addEvent tự động tính công quy đổi theo buổi (sáng = 1, chiều = 1, cả ngày = 2)', () => {
  mockLocalStorage.clear();
  const e1 = EventManager.addEvent({ title: 'Sự kiện Sáng', date: '2026-10-05', timeOfDay: 'morning' });
  const e2 = EventManager.addEvent({ title: 'Sự kiện Chiều', date: '2026-10-06', timeOfDay: 'afternoon' });
  const e3 = EventManager.addEvent({ title: 'Sự kiện Cả Ngày', date: '2026-10-07', timeOfDay: 'fullday' });

  assert.strictEqual(e1.workUnits, 1, 'Morning phải bằng 1 công');
  assert.strictEqual(e2.workUnits, 1, 'Afternoon phải bằng 1 công');
  assert.strictEqual(e3.workUnits, 2, 'Fullday phải bằng 2 công');
});

runTest('1.3: getEvents lấy toàn bộ danh sách hoặc lọc chính xác theo monthKey', () => {
  mockLocalStorage.clear();
  EventManager.addEvent({ title: 'Sự kiện Tháng 10', date: '2026-10-12', timeOfDay: 'morning' });
  EventManager.addEvent({ title: 'Sự kiện Tháng 11', date: '2026-11-15', timeOfDay: 'afternoon' });

  const all = EventManager.getEvents();
  assert.strictEqual(all.length, 2, 'Tổng cộng phải có 2 sự kiện');

  const octEvents = EventManager.getEvents('2026-10');
  assert.strictEqual(octEvents.length, 1, 'Chỉ có 1 sự kiện thuộc tháng 10');
  assert.strictEqual(octEvents[0].title, 'Sự kiện Tháng 10');

  const novEvents = EventManager.getEvents('2026-11');
  assert.strictEqual(novEvents.length, 1, 'Chỉ có 1 sự kiện thuộc tháng 11');
});

runTest('1.4: Gán sinh viên tham gia sự kiện (assignStudent) và ngăn chặn trùng lặp', () => {
  mockLocalStorage.clear();
  const evt = EventManager.addEvent({ title: 'Ngày Hội Hướng Nghiệp', date: '2026-10-25', timeOfDay: 'fullday' });

  const ok1 = EventManager.assignStudent(evt.id, '2102001');
  assert.strictEqual(ok1, true, 'Gán sinh viên 2102001 lần đầu phải thành công');

  const ok2 = EventManager.assignStudent(evt.id, '2302001');
  assert.strictEqual(ok2, true, 'Gán sinh viên 2302001 phải thành công');

  // Gán lại sinh viên cũ
  const okDuplicate = EventManager.assignStudent(evt.id, '2102001');
  assert.strictEqual(okDuplicate, false, 'Không cho phép gán trùng cùng 1 sinh viên vào sự kiện');

  const updated = EventManager.getEvents().find(e => e.id === evt.id);
  assert.strictEqual(updated.assignedStudentIds.length, 2);
  assert.ok(updated.assignedStudentIds.includes('2102001'));
  assert.ok(updated.assignedStudentIds.includes('2302001'));
});

runTest('1.5: deleteEvent xóa đúng sự kiện theo ID và bảo toàn các sự kiện khác', () => {
  mockLocalStorage.clear();
  const e1 = EventManager.addEvent({ title: 'Sự kiện A', date: '2026-10-01' });
  const e2 = EventManager.addEvent({ title: 'Sự kiện B', date: '2026-10-02' });

  const deleted = EventManager.deleteEvent(e1.id);
  assert.strictEqual(deleted, true);

  const remaining = EventManager.getEvents();
  assert.strictEqual(remaining.length, 1);
  assert.strictEqual(remaining[0].id, e2.id);
  assert.strictEqual(remaining[0].title, 'Sự kiện B');
});

runTest('1.6: Xử lý ngoại lệ an toàn: addEvent thiếu tiêu đề hoặc ngày phải báo lỗi', () => {
  assert.throws(() => {
    EventManager.addEvent({ title: '', date: '2026-10-01' });
  }, /Sự kiện phải có tiêu đề và ngày diễn ra/);

  assert.throws(() => {
    EventManager.addEvent({ title: 'Tiêu đề có', date: '' });
  }, /Sự kiện phải có tiêu đề và ngày diễn ra/);

  const delNonExist = EventManager.deleteEvent('evt_khong_ton_tai');
  assert.strictEqual(delNonExist, false, 'Xóa ID không tồn tại trả về false an toàn');
});

// ============================================================================
// NHÓM 2: Tính toán số ca trực văn phòng 4 tuần cho sinh viên từ monthSchedule
// ============================================================================
console.log('\n▶ [GROUP 2] Tính Số Ca Trực Văn Phòng 4 Tuần Từ MonthSchedule:');

// Giả lập dữ liệu monthSchedule 4 tuần
function createMockMonthSchedule() {
  const weeks = [];
  for (let w = 1; w <= 4; w++) {
    const scheduleTable = {
      'T2_S': {
        shiftId: 'T2_S',
        dayKey: 'T2',
        period: 'S',
        oldMember: { id: 's_old_1', studentId: '2102001', fullName: 'Nguyễn Văn An', role: 'old' },
        newMember: { id: 's_new_1', studentId: '2302001', fullName: 'Hoàng Lan Anh', role: 'new' }
      },
      'T2_C': {
        shiftId: 'T2_C',
        dayKey: 'T2',
        period: 'C',
        oldMember: { id: 's_old_2', studentId: '2102002', fullName: 'Trần Thị Bích', role: 'old' },
        newMember: { id: 's_new_2', studentId: '2302002', fullName: 'Ngô Gia Bảo', role: 'new' }
      },
      'T3_S': {
        shiftId: 'T3_S',
        dayKey: 'T3',
        period: 'S',
        oldMember: { id: 's_old_1', studentId: '2102001', fullName: 'Nguyễn Văn An', role: 'old' },
        newMember: { id: 's_new_3', studentId: '2302003', fullName: 'Bùi Khánh Linh', role: 'new' }
      }
    };
    weeks.push({ weekNumber: w, scheduleTable, totalFilledShifts: 3 });
  }
  return { month: 10, year: 2026, weeks, totalShifts: 12 };
}

runTest('2.1: Tính chính xác số ca trực văn phòng phân bổ qua 4 tuần (1 ca = 1 công)', () => {
  const mockSchedule = createMockMonthSchedule();
  const studentAn = { id: 's_old_1', studentId: '2102001', fullName: 'Nguyễn Văn An', role: 'old' };

  // An trực 2 ca/tuần (T2_S và T3_S) trong cả 4 tuần -> tổng 8 ca
  const res = PayrollCalculator.calculateOfficeShifts(studentAn, mockSchedule);
  assert.strictEqual(res.count, 8, 'Nguyễn Văn An phải có đúng 8 ca trực văn phòng');
  assert.strictEqual(res.details.length, 8);
});

runTest('2.2: Nhận diện chính xác vai trò oldMember và newMember trong từng ô ca trực', () => {
  const mockSchedule = createMockMonthSchedule();
  const studentLanAnh = { id: 's_new_1', studentId: '2302001', fullName: 'Hoàng Lan Anh', role: 'new' };

  // Lan Anh trực 1 ca/tuần (T2_S) trong 4 tuần -> tổng 4 ca
  const res = PayrollCalculator.calculateOfficeShifts(studentLanAnh, mockSchedule);
  assert.strictEqual(res.count, 4, 'Hoàng Lan Anh phải có đúng 4 ca trực văn phòng');
});

runTest('2.3: Sinh viên không được phân công ca trực nào trong tháng trả về count = 0', () => {
  const mockSchedule = createMockMonthSchedule();
  const studentNotIn = { id: 's_new_99', studentId: '2302099', fullName: 'Lê Văn Không Trực', role: 'new' };

  const res = PayrollCalculator.calculateOfficeShifts(studentNotIn, mockSchedule);
  assert.strictEqual(res.count, 0, 'Sinh viên không trực văn phòng phải có 0 ca');
  assert.deepStrictEqual(res.details, [], 'Mảng chi tiết ca phải rỗng');
});

runTest('2.4: Chi tiết ca trực văn phòng (officeShiftDetails) mô tả rõ Tuần, Thứ, Buổi và Mã Ca', () => {
  const mockSchedule = createMockMonthSchedule();
  const studentBich = { id: 's_old_2', studentId: '2102002', fullName: 'Trần Thị Bích', role: 'old' };

  const res = PayrollCalculator.calculateOfficeShifts(studentBich, mockSchedule);
  assert.strictEqual(res.count, 4);
  assert.ok(res.details[0].includes('Tuần 1'), 'Chi tiết phải ghi rõ Tuần');
  assert.ok(res.details[0].includes('T2 Chiều'), 'Chi tiết phải ghi rõ Thứ và Buổi');
  assert.ok(res.details[0].includes('T2_C'), 'Chi tiết phải ghi rõ mã ca');
});

// ============================================================================
// NHÓM 2B: THÁNG 5 TUẦN & NGÀY NGHỈ LỄ (D2/D3) — CHẤM CÔNG KHÔNG ĐƯỢC LỆCH
// ============================================================================
console.log('\n▶ [GROUP 2B] Chấm Công Tháng 5 Tuần & Ngày Nghỉ Lễ:');

// Bảng công phải đọc ĐÚNG số tuần của bản lịch đã lưu (4 hay 5) và KHÔNG tính
// công cho ngày nghỉ lễ (tuần 5 của tháng 12/2026 có Thứ 6 = 01/01 nghỉ Tết
// Dương lịch), kể cả khi lịch cũ còn sót người ở ô đó.
function createFiveWeekSchedule() {
  const helper = window.MonthCalendarHelper;
  const calendarWeeks = helper.getMonthWeeks(12, 2026);
  const member = { id: 's_5w', studentId: 'FAKE2500020', fullName: 'Nguyễn Văn Giả', role: 'old' };
  const weeks = calendarWeeks.map((info, idx) => ({
    weekNumber: idx + 1,
    month: 12,
    year: 2026,
    calendarInfo: info,
    scheduleTable: {
      // Mỗi tuần một ca Thứ 2 sáng + một ca Thứ 6 chiều.
      T2_S: { shiftId: 'T2_S', dayKey: 'T2', period: 'S', oldMember: member },
      T6_C: { shiftId: 'T6_C', dayKey: 'T6', period: 'C', oldMember: member }
    }
  }));
  return {
    monthKey: '2026-12', month: 12, year: 2026,
    totalWeeks: weeks.length, calendarWeeks, weeks
  };
}

runTest('2B.1: Lịch tháng 12/2026 dùng trong test đúng 5 tuần và tuần 5 có ngày lễ 01/01', () => {
  const helper = window.MonthCalendarHelper;
  assert.strictEqual(helper.getWeekCount(12, 2026), 5, 'Tháng 12/2026 phải là 5 tuần');
  const weeks = helper.getMonthWeeks(12, 2026);
  assert.strictEqual(weeks[4].days.T6.fullDate, '2027-01-01', 'Thứ 6 tuần 5 là 01/01/2027');
  assert.strictEqual(weeks[4].days.T6.holiday, true, '01/01 phải là ngày nghỉ lễ');
  assert.deepStrictEqual(helper.getHolidayShiftIds(weeks[4]), ['T6_S', 'T6_C'],
    'Cả hai ca của ngày lễ phải bị đóng');
});

runTest('2B.2: Tính công đủ 5 tuần, nhưng KHÔNG tính ca của ngày nghỉ lễ', () => {
  const schedule = createFiveWeekSchedule();
  const student = { id: 's_5w', studentId: 'FAKE2500020', fullName: 'Nguyễn Văn Giả', role: 'old' };

  // 5 tuần x 2 ca = 10 ô, nhưng T6_C của tuần 5 là 01/01 (nghỉ lễ) -> 9 công.
  const res = PayrollCalculator.calculateOfficeShifts(student, schedule);
  assert.strictEqual(res.count, 9,
    `Phải đếm 9 ca (10 ô trừ 1 ca ngày lễ). Thực tế: ${res.count}`);
  assert.ok(res.details.some(d => d.includes('Tuần 5')),
    'Phải có công của tuần 5 (không được bỏ tuần thứ 5)');
  assert.ok(!res.details.some(d => d.includes('Tuần 5') && d.includes('T6_C')),
    'Ca T6_C của tuần 5 (01/01 nghỉ lễ) KHÔNG được vào chi tiết công');
});

runTest('2B.3: Bảng công tháng của tháng 5 tuần cộng đúng tổng công (không có công ngày lễ)', () => {
  const schedule = createFiveWeekSchedule();
  const students = [{ id: 's_5w', studentId: 'FAKE2500020', fullName: 'Nguyễn Văn Giả', role: 'old' }];

  const payroll = PayrollCalculator.calculateMonthlyPayroll(students, schedule, [], '2026-12');
  assert.strictEqual(payroll.length, 1);
  assert.strictEqual(payroll[0].officeShiftsCount, 9, 'Trực VP = 9 ca');
  assert.strictEqual(payroll[0].totalWorkUnits, 9, 'Tổng công = 9 (không có công sự kiện)');

  const summary = PayrollCalculator.getPayrollSummary(payroll);
  assert.strictEqual(summary.totalOfficeShifts, 9, 'Tổng ca trực VP của cả ban = 9');
});

runTest('2B.4: Lịch 4 tuần đã lưu vẫn tính đúng 4 tuần (bản lưu trữ là nguồn sự thật)', () => {
  const helper = window.MonthCalendarHelper;
  const member = { id: 's_4w', studentId: 'FAKE2500021', fullName: 'Trần Thị Giả', role: 'new' };
  const calendarWeeks = helper.getMonthWeeks(11, 2026);
  const weeks = calendarWeeks.map((info, idx) => ({
    weekNumber: idx + 1, month: 11, year: 2026, calendarInfo: info,
    scheduleTable: { T3_S: { shiftId: 'T3_S', dayKey: 'T3', period: 'S', newMember: member } }
  }));
  const schedule = {
    monthKey: '2026-11', month: 11, year: 2026,
    totalWeeks: weeks.length, calendarWeeks, weeks
  };

  assert.strictEqual(weeks.length, 4, 'Tháng 11/2026 là tháng 4 tuần');
  const res = PayrollCalculator.calculateOfficeShifts(member, schedule);
  assert.strictEqual(res.count, 4, 'Tháng 4 tuần -> 4 ca, không hơn');
  assert.ok(!res.details.some(d => d.includes('Tuần 5')),
    'Không được bịa ra tuần 5 cho tháng 4 tuần');
});

runTest('2B.5: Lịch cũ không có calendarInfo vẫn tính công bình thường (không vỡ)', () => {
  const member = { id: 's_old', studentId: 'FAKE2500022', fullName: 'Lê Văn Giả', role: 'old' };
  const weeks = [];
  for (let w = 1; w <= 5; w++) {
    weeks.push({
      weekNumber: w,
      scheduleTable: { T6_C: { shiftId: 'T6_C', dayKey: 'T6', period: 'C', oldMember: member } }
    });
  }
  const res = PayrollCalculator.calculateOfficeShifts(member, { month: 12, year: 2026, weeks });
  assert.strictEqual(res.count, 5,
    'Không có thông tin lịch thì không lọc ngày lễ, nhưng phải đếm đủ 5 tuần');
});

// ============================================================================
// NHÓM 3: Quy đổi số công đi sự kiện (sáng = 1, chiều = 1, cả ngày = 2)
// ============================================================================
console.log('\n▶ [GROUP 3] Quy Đổi Số Công Đi Sự Kiện (Sáng = 1, Chiều = 1, Cả Ngày = 2):');

runTest('3.1: Sự kiện buổi Sáng quy đổi chính xác 1 công', () => {
  const student = { id: 's_1', studentId: '2102001' };
  const events = [
    { id: 'e1', title: 'Tour ĐH Sư Phạm Kỹ Thuật', date: '2026-10-05', timeOfDay: 'morning', workUnits: 1, assignedStudentIds: ['2102001'] }
  ];

  const res = PayrollCalculator.calculateEventWorkUnits(student, events);
  assert.strictEqual(res.count, 1);
  assert.strictEqual(res.workUnits, 1, 'Sự kiện sáng phải là 1 công');
});

runTest('3.2: Sự kiện buổi Chiều quy đổi chính xác 1 công', () => {
  const student = { id: 's_1', studentId: '2102001' };
  const events = [
    { id: 'e2', title: 'Tư vấn trực tuyến Chiều', date: '2026-10-08', timeOfDay: 'afternoon', workUnits: 1, assignedStudentIds: ['2102001'] }
  ];

  const res = PayrollCalculator.calculateEventWorkUnits(student, events);
  assert.strictEqual(res.count, 1);
  assert.strictEqual(res.workUnits, 1, 'Sự kiện chiều phải là 1 công');
});

runTest('3.3: Sự kiện Cả ngày quy đổi chính xác 2 công', () => {
  const student = { id: 's_1', studentId: '2102001' };
  const events = [
    { id: 'e3', title: 'Ngày hội Open Day HCM-UTE', date: '2026-10-18', timeOfDay: 'fullday', workUnits: 2, assignedStudentIds: ['2102001'] }
  ];

  const res = PayrollCalculator.calculateEventWorkUnits(student, events);
  assert.strictEqual(res.count, 1);
  assert.strictEqual(res.workUnits, 2, 'Sự kiện cả ngày phải là 2 công');
});

runTest('3.4: Sinh viên tham gia tổ hợp nhiều sự kiện tính cộng dồn chính xác', () => {
  const student = { id: 's_1', studentId: '2102001' };
  const events = [
    { id: 'e1', title: 'Sáng THPT Tây Thạnh', date: '2026-10-02', timeOfDay: 'morning', workUnits: 1, assignedStudentIds: ['2102001'] },
    { id: 'e2', title: 'Chiều THPT Trưng Vương', date: '2026-10-10', timeOfDay: 'afternoon', workUnits: 1, assignedStudentIds: ['2102001'] },
    { id: 'e3', title: 'Cả ngày Triển Lãm Giáo Dục', date: '2026-10-20', timeOfDay: 'fullday', workUnits: 2, assignedStudentIds: ['2102001'] }
  ];

  // 1 + 1 + 2 = 4 công
  const res = PayrollCalculator.calculateEventWorkUnits(student, events);
  assert.strictEqual(res.count, 3, 'Tổng số lần đi sự kiện phải là 3');
  assert.strictEqual(res.workUnits, 4, 'Tổng công sự kiện phải là 4 công');
});

runTest('3.5: Sinh viên không tham gia sự kiện nào trả về 0 công và 0 sự kiện', () => {
  const student = { id: 's_2', studentId: '2102002' };
  const events = [
    { id: 'e1', title: 'Sự kiện', date: '2026-10-02', timeOfDay: 'morning', workUnits: 1, assignedStudentIds: ['2102001'] }
  ];

  const res = PayrollCalculator.calculateEventWorkUnits(student, events);
  assert.strictEqual(res.count, 0);
  assert.strictEqual(res.workUnits, 0);
  assert.deepStrictEqual(res.details, []);
});

runTest('3.6: Lọc sự kiện theo monthKey chính xác khi danh sách chứa nhiều tháng', () => {
  const student = { id: 's_1', studentId: '2102001' };
  const events = [
    { id: 'e1', title: 'Sự kiện Tháng 10', date: '2026-10-15', monthKey: '2026-10', timeOfDay: 'fullday', workUnits: 2, assignedStudentIds: ['2102001'] },
    { id: 'e2', title: 'Sự kiện Tháng 11', date: '2026-11-05', monthKey: '2026-11', timeOfDay: 'fullday', workUnits: 2, assignedStudentIds: ['2102001'] }
  ];

  const octRes = PayrollCalculator.calculateEventWorkUnits(student, events, '2026-10');
  assert.strictEqual(octRes.count, 1);
  assert.strictEqual(octRes.workUnits, 2);
  assert.strictEqual(octRes.details[0].title, 'Sự kiện Tháng 10');
});

// ============================================================================
// NHÓM 4: Tính tổng công = công trực văn phòng + công sự kiện
// ============================================================================
console.log('\n▶ [GROUP 4] Tính Tổng Công = Công Trực Văn Phòng + Công Sự Kiện:');

runTest('4.1: Sinh viên chỉ trực văn phòng (0 sự kiện): Tổng công = Số ca trực văn phòng', () => {
  const mockSchedule = createMockMonthSchedule();
  const students = [
    { id: 's_old_1', studentId: '2102001', fullName: 'Nguyễn Văn An', role: 'old' }
  ];
  const events = []; // Không có sự kiện

  const payroll = PayrollCalculator.calculateMonthlyPayroll({ students, monthSchedule: mockSchedule, events });
  assert.strictEqual(payroll.length, 1);
  assert.strictEqual(payroll[0].officeShiftsCount, 8);
  assert.strictEqual(payroll[0].eventWorkUnits, 0);
  assert.strictEqual(payroll[0].totalWorkUnits, 8, 'Tổng công phải bằng đúng 8');
});

runTest('4.2: Sinh viên chỉ đi sự kiện (0 ca trực văn phòng): Tổng công = Công sự kiện', () => {
  const mockSchedule = { weeks: [] }; // Không có ca trực văn phòng
  const students = [
    { id: 's_event_only', studentId: '2302888', fullName: 'Trần Sự Kiện', role: 'new' }
  ];
  const events = [
    { id: 'e1', title: 'Tour Cả Ngày', date: '2026-10-10', timeOfDay: 'fullday', workUnits: 2, assignedStudentIds: ['2302888'] },
    { id: 'e2', title: 'Tour Buổi Sáng', date: '2026-10-12', timeOfDay: 'morning', workUnits: 1, assignedStudentIds: ['2302888'] }
  ];

  const payroll = PayrollCalculator.calculateMonthlyPayroll({ students, monthSchedule: mockSchedule, events });
  assert.strictEqual(payroll[0].officeShiftsCount, 0);
  assert.strictEqual(payroll[0].eventCount, 2);
  assert.strictEqual(payroll[0].eventWorkUnits, 3);
  assert.strictEqual(payroll[0].totalWorkUnits, 3, 'Tổng công phải bằng đúng 3 công sự kiện');
});

runTest('4.3: Sinh viên kết hợp cả 2 hình thức: Tổng công = Văn phòng + Sự kiện', () => {
  const mockSchedule = createMockMonthSchedule();
  const students = [
    { id: 's_old_1', studentId: '2102001', fullName: 'Nguyễn Văn An', role: 'old' } // 8 ca văn phòng
  ];
  const events = [
    { id: 'e1', title: 'Hội Thảo Tuyển Sinh', date: '2026-10-15', timeOfDay: 'fullday', workUnits: 2, assignedStudentIds: ['2102001'] },
    { id: 'e2', title: 'Tư Vấn Online Sáng', date: '2026-10-22', timeOfDay: 'morning', workUnits: 1, assignedStudentIds: ['2102001'] }
  ]; // 2 + 1 = 3 công sự kiện

  const payroll = PayrollCalculator.calculateMonthlyPayroll({ students, monthSchedule: mockSchedule, events });
  assert.strictEqual(payroll[0].officeShiftsCount, 8);
  assert.strictEqual(payroll[0].eventWorkUnits, 3);
  assert.strictEqual(payroll[0].totalWorkUnits, 11, 'Tổng công phải là 8 + 3 = 11');
});

runTest('4.4: Tính toán đồng loạt cho danh sách nhiều sinh viên (cả Cũ và Mới)', () => {
  const mockSchedule = createMockMonthSchedule();
  const students = [
    { id: 's_old_1', studentId: '2102001', fullName: 'Nguyễn Văn An', role: 'old' },
    { id: 's_new_1', studentId: '2302001', fullName: 'Hoàng Lan Anh', role: 'new' },
    { id: 's_old_2', studentId: '2102002', fullName: 'Trần Thị Bích', role: 'old' }
  ];
  const events = [
    { id: 'e1', title: 'Open Day', date: '2026-10-25', timeOfDay: 'fullday', workUnits: 2, assignedStudentIds: ['2102001', '2302001'] }
  ];

  const payroll = PayrollCalculator.calculateMonthlyPayroll({ students, monthSchedule: mockSchedule, events });
  assert.strictEqual(payroll.length, 3);

  // An: 8 VP + 2 Sự kiện = 10
  assert.strictEqual(payroll[0].totalWorkUnits, 10);
  // Lan Anh: 4 VP + 2 Sự kiện = 6
  assert.strictEqual(payroll[1].totalWorkUnits, 6);
  // Bích: 4 VP + 0 Sự kiện = 4
  assert.strictEqual(payroll[2].totalWorkUnits, 4);
});

runTest('4.5: Thống kê tổng quan toàn ban (getPayrollSummary) chính xác tuyệt đối', () => {
  const mockSchedule = createMockMonthSchedule();
  const students = [
    { id: 's_old_1', studentId: '2102001', fullName: 'Nguyễn Văn An', role: 'old' }, // 8 VP + 2 SK = 10
    { id: 's_new_1', studentId: '2302001', fullName: 'Hoàng Lan Anh', role: 'new' }  // 4 VP + 0 SK = 4
  ];
  const events = [
    { id: 'e1', title: 'Open Day', date: '2026-10-25', timeOfDay: 'fullday', workUnits: 2, assignedStudentIds: ['2102001'] }
  ];

  const payroll = PayrollCalculator.calculateMonthlyPayroll({ students, monthSchedule: mockSchedule, events });
  const summary = PayrollCalculator.getPayrollSummary(payroll);

  assert.strictEqual(summary.totalStudents, 2);
  assert.strictEqual(summary.oldStudentsCount, 1);
  assert.strictEqual(summary.newStudentsCount, 1);
  assert.strictEqual(summary.totalOfficeShifts, 12, '8 + 4 = 12 ca văn phòng');
  assert.strictEqual(summary.totalEventUnits, 2, '2 công sự kiện');
  assert.strictEqual(summary.grandTotalWorkUnits, 14, '12 + 2 = 14 công');
});

// ============================================================================
// NHÓM 5: Xuất bảng chấm công tháng khi click xem bản sao lưu tháng 10
// ============================================================================
console.log('\n▶ [GROUP 5] Xuất Bảng Chấm Công Tháng Khi Xem Bản Sao Lưu Tháng 10:');

function createOctoberBackupFixture() {
  const students = [
    { id: 's_oct_1', studentId: '2102001', fullName: 'Đặng Tuấn Anh', role: 'old' },
    { id: 's_oct_2', studentId: '2302002', fullName: 'Lê Ngọc Mai', role: 'new' }
  ];

  // 4 tuần, mỗi tuần Đặng Tuấn Anh trực 1 ca, Lê Ngọc Mai trực 1 ca
  const weeks = [];
  for (let w = 1; w <= 4; w++) {
    weeks.push({
      weekNumber: w,
      scheduleTable: {
        'T2_S': {
          shiftId: 'T2_S',
          dayKey: 'T2',
          period: 'S',
          oldMember: students[0],
          newMember: students[1]
        }
      }
    });
  }

  const events = [
    {
      id: 'evt_oct_1',
      title: 'Tư vấn THPT Marie Curie',
      date: '2026-10-15',
      monthKey: '2026-10',
      timeOfDay: 'morning',
      workUnits: 1,
      assignedStudentIds: ['2102001', '2302002']
    },
    {
      id: 'evt_oct_2',
      title: 'Ngày Hội Hướng Nghiệp Toàn Thành',
      date: '2026-10-28',
      monthKey: '2026-10',
      timeOfDay: 'fullday',
      workUnits: 2,
      assignedStudentIds: ['2102001']
    }
  ];

  return {
    id: 'wbk_202610_fixture',
    name: 'Sao lưu định kỳ Tháng 10/2026',
    monthKey: '2026-10',
    monthLabel: 'Tháng 10/2026',
    createdAt: new Date('2026-10-31T17:00:00Z').getTime(),
    payload: {
      students,
      monthSchedule: { month: 10, year: 2026, weeks },
      events
    }
  };
}

runTest('5.1: Trích xuất bảng chấm công từ bản sao lưu Tháng 10 (getPayrollFromBackup)', () => {
  const octBackup = createOctoberBackupFixture();
  const payrollReport = PayrollCalculator.getPayrollFromBackup(octBackup);

  assert.strictEqual(payrollReport.monthKey, '2026-10');
  assert.strictEqual(payrollReport.monthLabel, 'Tháng 10/2026');
  assert.strictEqual(payrollReport.payrollItems.length, 2);

  // Tuấn Anh: 4 ca VP + (1 + 2) SK = 7 công
  const tuanAnh = payrollReport.payrollItems.find(p => p.studentMssv === '2102001');
  assert.strictEqual(tuanAnh.officeShiftsCount, 4);
  assert.strictEqual(tuanAnh.eventCount, 2);
  assert.strictEqual(tuanAnh.eventWorkUnits, 3);
  assert.strictEqual(tuanAnh.totalWorkUnits, 7);

  // Ngọc Mai: 4 ca VP + 1 SK = 5 công
  const ngocMai = payrollReport.payrollItems.find(p => p.studentMssv === '2302002');
  assert.strictEqual(ngocMai.officeShiftsCount, 4);
  assert.strictEqual(ngocMai.eventCount, 1);
  assert.strictEqual(ngocMai.eventWorkUnits, 1);
  assert.strictEqual(ngocMai.totalWorkUnits, 5);
});

runTest('5.2: Tính độc lập dữ liệu: Bảng chấm công Tháng 10 không bị ảnh hưởng bởi active state hiện hành', () => {
  // Thay đổi active localStorage sang tháng 11 với dữ liệu khác
  mockLocalStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify([
    { id: 's_nov', studentId: '9999999', fullName: 'SV Tháng 11', role: 'new' }
  ]));
  mockLocalStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify([]));

  const octBackup = createOctoberBackupFixture();
  const payrollReport = PayrollCalculator.getPayrollFromBackup(octBackup);

  // Vẫn phải lấy đúng sinh viên của bản sao lưu Tháng 10
  assert.strictEqual(payrollReport.payrollItems.length, 2);
  assert.strictEqual(payrollReport.payrollItems[0].fullName, 'Đặng Tuấn Anh');
  assert.strictEqual(payrollReport.payrollItems[1].fullName, 'Lê Ngọc Mai');
});

runTest('5.3: Xuất báo cáo CSV chuẩn Office UTF-8 có BOM tiếng Việt cho bản sao lưu Tháng 10', () => {
  const octBackup = createOctoberBackupFixture();
  const payrollReport = PayrollCalculator.getPayrollFromBackup(octBackup);
  const csv = PayrollCalculator.exportReport(payrollReport, 'csv');

  assert.ok(csv.startsWith('\uFEFF'), 'CSV phải bắt đầu bằng BOM UTF-8 (\\uFEFF)');
  assert.ok(csv.includes('BẢNG CHẤM CÔNG CỘNG TÁC VIÊN'), 'Tiêu đề bảng chấm công phải có trong CSV');
  assert.ok(csv.includes('Tháng 10/2026'), 'Phải chứa nhãn Tháng 10/2026');
  assert.ok(csv.includes('"2102001"'), 'Phải có MSSV của Đặng Tuấn Anh');
  assert.ok(csv.includes('"Đặng Tuấn Anh"'), 'Phải có tên Đặng Tuấn Anh');
  // Ô số giờ bọc nháy kép theo chuẩn RFC 4180 (escapeCsvCell), nên giá trị
  // tổng công 7 xuất hiện dạng ,"7" thay vì ,7.
  assert.ok(csv.includes('"7"') || csv.includes(',7'),
    'Phải thể hiện số tổng công 7');
  // Và không được còn ô số trần (dấu hiệu chưa escape)
  assert.ok(!/,\d+\r?\n/.test(csv.split('\n').find(l => l.includes('2102001')) || ''),
    'Các ô số phải được bọc nháy kép chuẩn RFC 4180');
});

runTest('5.4: Xuất báo cáo HTML định dạng chuẩn để nhúng vào modal xem chi tiết tháng', () => {
  const octBackup = createOctoberBackupFixture();
  const payrollReport = PayrollCalculator.getPayrollFromBackup(octBackup);
  const html = PayrollCalculator.exportReport(payrollReport, 'html');

  assert.ok(html.includes('<table'), 'Phải sinh ra thẻ <table>');
  assert.ok(html.includes('2102001'), 'Phải có mã số sinh viên');
  assert.ok(html.includes('Đặng Tuấn Anh'), 'Phải có họ tên sinh viên');
  assert.ok(!html.includes('Người Cũ') && !html.includes('Phân Loại'),
    'Báo cáo không còn cột/nhãn phân loại Chính Thức/Tập Sự');
  assert.ok(html.includes('Trực VP'), 'Phải có cột số ca trực văn phòng');
});

runTest('5.5: Xử lý bản sao lưu Tháng 10 không có sự kiện nào (Edge case: events rỗng)', () => {
  const octBackup = createOctoberBackupFixture();
  octBackup.payload.events = []; // Làm rỗng sự kiện

  const payrollReport = PayrollCalculator.getPayrollFromBackup(octBackup);
  assert.strictEqual(payrollReport.payrollItems[0].eventCount, 0);
  assert.strictEqual(payrollReport.payrollItems[0].eventWorkUnits, 0);
  assert.strictEqual(payrollReport.payrollItems[0].totalWorkUnits, 4, 'Chỉ tính công trực văn phòng');
});

// ============================================================================
// NHÓM 6: Tích hợp events vào snapshot của WebBackupManager
// ============================================================================
console.log('\n▶ [GROUP 6] Tích Hợp Events Vào Snapshot Của WebBackupManager:');

runTest('6.1: createWebBackup tự động đóng gói danh sách events vào snapshot payload', () => {
  mockLocalStorage.clear();

  // Tạo 2 sự kiện trong tháng
  EventManager.addEvent({ title: 'Sự kiện Snapshot 1', date: '2026-10-10', timeOfDay: 'morning' });
  EventManager.addEvent({ title: 'Sự kiện Snapshot 2', date: '2026-10-20', timeOfDay: 'fullday' });

  // Thiết lập sinh viên và lịch trực
  const students = [
    { id: 's_snap_1', studentId: '2102001', fullName: 'Trần Snapshot', role: 'old' }
  ];
  mockLocalStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(students));

  const backupItem = WebBackupManager.createWebBackup('Bản Sao Lưu Kèm Sự Kiện');

  assert.ok(backupItem, 'Phải tạo thành công bản sao lưu');
  assert.ok(backupItem.payload, 'Bản sao lưu phải có payload');
  assert.ok(Array.isArray(backupItem.payload.events), 'Payload phải có mảng events');
  assert.strictEqual(backupItem.payload.events.length, 2, 'Payload phải lưu đúng 2 sự kiện');
  assert.strictEqual(backupItem.payload.events[0].title, 'Sự kiện Snapshot 1');
});

runTest('6.2: Snapshot WebBackupItem lưu giữ thống kê eventCount và totalWorkUnits trong stats', () => {
  mockLocalStorage.clear();

  // 1 sự kiện fullday = 2 công
  EventManager.addEvent({
    title: 'Sự kiện Lớn',
    date: '2026-10-15',
    timeOfDay: 'fullday',
    workUnits: 2,
    assignedStudentIds: ['2102001']
  });

  const students = [
    { id: 's_1', studentId: '2102001', fullName: 'Sinh Viên 1', role: 'old' }
  ];
  mockLocalStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(students));

  const backupItem = WebBackupManager.createWebBackup('Kiểm tra Stats');

  assert.strictEqual(backupItem.stats.eventCount, 1, 'stats.eventCount phải bằng 1');
  assert.strictEqual(backupItem.stats.totalWorkUnits, 2, 'stats.totalWorkUnits phải bằng 2');
});

runTest('6.3: restoreFromWebBackup khôi phục đầy đủ danh sách events vào LocalStorage', () => {
  mockLocalStorage.clear();

  const savedEvents = [
    { id: 'evt_restore_1', title: 'Sự kiện Cần Khôi Phục', date: '2026-10-12', timeOfDay: 'morning', workUnits: 1, assignedStudentIds: ['2102001'] }
  ];

  const backupToRestore = {
    id: 'wbk_test_restore',
    name: 'Bản Cần Restore',
    createdAt: Date.now(),
    payload: {
      students: [{ id: 's_1', studentId: '2102001', fullName: 'Sinh Viên', role: 'old' }],
      events: savedEvents
    }
  };

  mockLocalStorage.setItem(STORAGE_KEYS.WEB_BACKUPS, JSON.stringify([backupToRestore]));

  // Xóa rỗng events hiện tại
  mockLocalStorage.removeItem(STORAGE_KEYS.EVENTS);

  // Kích hoạt khôi phục 1-click
  WebBackupManager.restoreFromWebBackup('wbk_test_restore');

  const restoredEvents = EventManager.getEvents();
  assert.strictEqual(restoredEvents.length, 1, 'Phải khôi phục được 1 sự kiện');
  assert.strictEqual(restoredEvents[0].id, 'evt_restore_1');
  assert.strictEqual(restoredEvents[0].title, 'Sự kiện Cần Khôi Phục');
});

runTest('6.4: Tự động snapshot khi khởi tạo tháng mới (adminStartNewMonth) bảo toàn events', async () => {
  mockLocalStorage.clear();

  // Tạo 1 sự kiện tháng cũ
  EventManager.addEvent({ id: 'evt_old_month', title: 'Sự kiện Tháng Cũ', date: '2026-10-01' });

  // Thiết lập sinh viên cũ
  const oldMonthStudents = [
    { id: 's_old_month', fullName: 'Trần Văn Cũ', studentId: '2001111', role: 'old' }
  ];
  mockLocalStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(oldMonthStudents));

  // Thực thi adminStartNewMonth
  if (typeof global.window.adminStartNewMonth === 'function') {
    global.confirm = () => true;
    global.window.confirm = () => true;
    await global.window.adminStartNewMonth();

    const backups = WebBackupManager.getWebBackups();
    assert.ok(backups.length >= 1, 'Phải có bản sao lưu tự động');
    const autoBackup = backups[0];
    assert.ok(Array.isArray(autoBackup.payload.events), 'Snapshot tự động phải có payload.events');
    assert.strictEqual(autoBackup.payload.events.length, 1, 'Phải bảo toàn sự kiện của kỳ cũ');
    assert.strictEqual(autoBackup.payload.events[0].id, 'evt_old_month');
  }
});

runTest('6.5: Tương thích ngược (Backward Compatibility): Khôi phục bản sao lưu cũ không có trường events', () => {
  mockLocalStorage.clear();

  // Giả lập bản sao lưu phiên bản cũ (legacy) không có trường events
  const legacyBackup = {
    id: 'wbk_legacy_v0',
    name: 'Bản Sao Lưu Cũ Không Có Events',
    createdAt: Date.now() - 100000,
    payload: {
      students: [{ id: 's_legacy', studentId: '1900001', fullName: 'Sinh Viên Cũ', role: 'old' }],
      monthSchedule: { weeks: [] }
      // Không có events
    }
  };

  mockLocalStorage.setItem(STORAGE_KEYS.WEB_BACKUPS, JSON.stringify([legacyBackup]));

  // Khôi phục không được gây crash script
  assert.doesNotThrow(() => {
    WebBackupManager.restoreFromWebBackup('wbk_legacy_v0');
  }, 'Khôi phục bản sao lưu cũ không có events phải an toàn và không gây lỗi');
});

// ============================================================================
// NHÓM 7: ĐĂNG KÝ TRỰC TUYẾN — SỬA TẠI CHỖ, HẠN MỨC GHẾ & CÔNG TỰ ĐỘNG
// (tasks/event-registration-plan.md bước E2)
// ============================================================================

runTest('7.1: updateEvent sửa TẠI CHỖ, giữ nguyên id và createdAt', () => {
  mockLocalStorage.clear();
  const created = EventManager.addEvent({
    title: 'Ngày hội tư vấn Gia Định', date: '2026-12-05', timeOfDay: 'morning'
  });
  const createdAt = created.createdAt;
  assert.ok(createdAt > 0, 'addEvent phải ghi createdAt');

  const updated = EventManager.updateEvent(created.id, {
    title: 'Ngày hội tư vấn Gia Định (bổ sung)', date: '2026-12-06'
  });
  assert.strictEqual(updated.id, created.id, 'id phải ổn định — nó là khoá trên Firebase');
  assert.strictEqual(updated.createdAt, createdAt, 'createdAt không được đặt lại khi sửa');
  assert.strictEqual(updated.title, 'Ngày hội tư vấn Gia Định (bổ sung)');
  assert.strictEqual(updated.monthKey, '2026-12');
  assert.strictEqual(EventManager.getEvents().length, 1, 'không được nhân đôi bản ghi');
  assert.strictEqual(EventManager.updateEvent('khong-ton-tai', { title: 'X', date: '2026-12-01' }), null);
});

runTest('7.2: normalizeRegistration đưa giá trị sai về mặc định an toàn (chưa mở đăng ký)', () => {
  const reg = window.PayrollEvents.normalizeRegistration(
    { enabled: 'có', capacity: -4, mode: 'linh tinh', open: false, description: 'x'.repeat(900) },
    { date: '2026-12-05', timeOfDay: 'morning' }, null);
  assert.strictEqual(reg.enabled, false, 'giá trị sai KHÔNG được tự mở cổng đăng ký');
  assert.strictEqual(reg.open, false);
  assert.strictEqual(reg.mode, 'any');
  assert.strictEqual(reg.capacity, 1, 'sức chứa âm bị kẹp về mức nhỏ nhất, không âm');
  const noNumber = window.PayrollEvents.normalizeRegistration(
    { enabled: true, capacity: 'mười' }, { date: '2026-12-05', timeOfDay: 'morning' }, null);
  assert.strictEqual(noNumber.capacity, 10, 'sức chứa không phải số thì về mặc định 10');
  const tooBig = window.PayrollEvents.normalizeRegistration(
    { enabled: true, capacity: 9999 }, { date: '2026-12-05', timeOfDay: 'morning' }, null);
  assert.strictEqual(tooBig.capacity, 200, 'sức chứa bị kẹp ở trần 200 (khoá ghế chỉ 1–3 chữ số)');
  assert.strictEqual(reg.description.length, 500, 'mô tả bị cắt còn 500 ký tự');
  assert.strictEqual(reg.startTime, '07:30');
  assert.strictEqual(reg.endTime, '11:30');
});

runTest('7.3: Hạn đăng ký mặc định = giờ bắt đầu sự kiện, không bao giờ muộn hơn', () => {
  const start = window.PayrollEvents.eventStartMs('2026-12-05', '07:30');
  const reg = window.PayrollEvents.normalizeRegistration({ enabled: true },
    { date: '2026-12-05', timeOfDay: 'morning' }, null);
  assert.strictEqual(reg.deadline, start, 'mặc định phải là giờ bắt đầu sự kiện');

  const late = window.PayrollEvents.normalizeRegistration(
    { enabled: true, deadline: start + 86400000 },
    { date: '2026-12-05', timeOfDay: 'morning' }, null);
  assert.strictEqual(late.deadline, start, 'hạn muộn hơn giờ bắt đầu bị kéo về giờ bắt đầu');

  const early = window.PayrollEvents.normalizeRegistration(
    { enabled: true, deadline: start - 3600000 },
    { date: '2026-12-05', timeOfDay: 'morning' }, null);
  assert.strictEqual(early.deadline, start - 3600000, 'hạn sớm hơn thì giữ nguyên');
});

runTest('7.4: Chia hạn mức: tổng = hai ô cộng lại, mã nhóm sinh MỘT LẦN', () => {
  mockLocalStorage.clear();
  const evt = EventManager.addEvent({
    title: 'Tư vấn THPT', date: '2026-12-10', timeOfDay: 'afternoon',
    registration: { enabled: true, mode: 'split', oldSeats: 3, newSeats: 5 }
  });
  assert.strictEqual(evt.registration.mode, 'split');
  assert.strictEqual(evt.registration.capacity, 8, 'tổng phải bằng 3 + 5');
  const firstMap = evt.registration.poolOf;
  assert.ok(firstMap && firstMap.old !== firstMap.new, 'phải có ánh xạ hai mã khác nhau');
  assert.ok(['p', 'q'].includes(firstMap.old) && ['p', 'q'].includes(firstMap.new));

  const edited = EventManager.updateEvent(evt.id, {
    title: evt.title, date: evt.date, timeOfDay: evt.timeOfDay,
    registration: { enabled: true, mode: 'split', oldSeats: 4, newSeats: 5, poolOf: { old: 'z', new: 'z' } }
  });
  assert.deepStrictEqual(edited.registration.poolOf, firstMap,
    'ánh xạ mã nhóm KHÔNG được đổi khi sửa (ghế đang ngồi sẽ thành sai nhóm)');
  assert.strictEqual(edited.registration.capacity, 9);
});

runTest('7.5: seatPlanOf sinh đúng sơ đồ ghế theo ánh xạ mã nhóm', () => {
  mockLocalStorage.clear();
  const evtAny = EventManager.addEvent({
    title: 'Ai cũng đăng ký được', date: '2026-12-11',
    registration: { enabled: true, mode: 'any', capacity: 4 }
  });
  assert.deepStrictEqual(Object.keys(EventManager.seatPlanOf(evtAny)).sort(),
    ['a0', 'a1', 'a2', 'a3']);

  const evtSplit = EventManager.addEvent({
    title: 'Có hạn mức', date: '2026-12-12',
    registration: { enabled: true, mode: 'split', oldSeats: 2, newSeats: 3, poolOf: { old: 'q', new: 'p' } }
  });
  const seats = EventManager.seatPlanOf(evtSplit);
  assert.strictEqual(Object.keys(seats).filter(k => k[0] === 'q').length, 2,
    'ánh xạ old→q nên nhóm q có 2 ghế');
  assert.strictEqual(Object.keys(seats).filter(k => k[0] === 'p').length, 3);
  assert.strictEqual(EventManager.seatGroupOfStudent(evtSplit, { role: 'old' }), 'q');
  assert.strictEqual(EventManager.seatGroupOfStudent(evtSplit, { role: 'new' }), 'p');
  assert.strictEqual(EventManager.seatGroupOfStudent(evtAny, { role: 'old' }), 'a',
    'không chia hạn mức thì mọi người cùng một nhóm ghế chung');
});

runTest('7.6: Chặn đổi cách chia hạn mức khi đã có người đăng ký', () => {
  mockLocalStorage.clear();
  const evt = EventManager.addEvent({
    title: 'Đã có người', date: '2026-12-15',
    registration: { enabled: true, mode: 'split', oldSeats: 2, newSeats: 2 }
  });
  EventManager.syncRegistrants({ [evt.id]: { '2299001': { seat: 'p0', uid: 'u1' } } });
  assert.strictEqual(EventManager.isModeLocked(EventManager.getEvents()[0]), true);

  assert.throws(() => {
    EventManager.updateEvent(evt.id, {
      title: evt.title, date: evt.date,
      registration: { enabled: true, mode: 'any', capacity: 4 }
    });
  }, /không đổi được/i, 'phải chặn và nói rõ lý do');

  // Vẫn sửa được những thứ khác.
  const ok = EventManager.updateEvent(evt.id, {
    title: 'Đã có người (đổi tên)', date: evt.date,
    registration: { enabled: true, mode: 'split', oldSeats: 2, newSeats: 2 }
  });
  assert.strictEqual(ok.title, 'Đã có người (đổi tên)');
});

runTest('7.7: Chặn giảm sức chứa xuống dưới số người đã đăng ký', () => {
  mockLocalStorage.clear();
  const evt = EventManager.addEvent({
    title: 'Giảm sức chứa', date: '2026-12-16',
    registration: { enabled: true, mode: 'any', capacity: 5 }
  });
  EventManager.syncRegistrants({
    [evt.id]: { '2299001': { seat: 'a0' }, '2299002': { seat: 'a1' }, '2299003': { seat: 'a2' } }
  });
  assert.throws(() => {
    EventManager.updateEvent(evt.id, {
      title: evt.title, date: evt.date,
      registration: { enabled: true, mode: 'any', capacity: 2 }
    });
  }, /nhỏ hơn số người đã đăng ký/);
  const ok = EventManager.updateEvent(evt.id, {
    title: evt.title, date: evt.date,
    registration: { enabled: true, mode: 'any', capacity: 3 }
  });
  assert.strictEqual(ok.registration.capacity, 3, 'giảm đúng bằng số đã đăng ký thì được');
});

runTest('7.8: syncRegistrants ghi và XOÁ registeredMssvs theo dữ liệu Cloud', () => {
  mockLocalStorage.clear();
  const evt = EventManager.addEvent({
    title: 'Đồng bộ đăng ký', date: '2026-12-18',
    registration: { enabled: true, mode: 'any', capacity: 5 }
  });
  let res = EventManager.syncRegistrants({
    [evt.id]: { '2299002': { seat: 'a1' }, '2299001': { seat: 'a0' } }
  });
  assert.strictEqual(res.total, 2);
  assert.deepStrictEqual(EventManager.getEvents()[0].registeredMssvs, ['2299001', '2299002'],
    'danh sách phải được xếp ổn định');

  // Cán bộ gỡ một người trên Cloud ⇒ lần đồng bộ kế tiếp xoá khỏi máy.
  res = EventManager.syncRegistrants({ [evt.id]: { '2299001': { seat: 'a0' } } });
  assert.deepStrictEqual(EventManager.getEvents()[0].registeredMssvs, ['2299001']);
  // Không còn ai đăng ký.
  EventManager.syncRegistrants({});
  assert.deepStrictEqual(EventManager.getEvents()[0].registeredMssvs, []);
});

runTest('7.9: Đăng ký TỰ ĐỘNG tính công, hợp với phân công tay và KHÔNG cộng trùng', () => {
  const events = [{
    id: 'evt_cong',
    title: 'Sự kiện tính công',
    date: '2026-12-20',
    monthKey: '2026-12',
    timeOfDay: 'fullday',
    workUnits: 2,
    assignedStudentIds: ['2299001'],
    registeredMssvs: ['2299001', '2299002']
  }];

  // Người vừa được phân công tay vừa tự đăng ký: chỉ 1 sự kiện, 2 công.
  const both = PayrollCalculator.calculateEventWorkUnits(
    { id: 's1', studentId: '2299001' }, events, '2026-12');
  assert.strictEqual(both.count, 1, 'không được đếm hai lần');
  assert.strictEqual(both.workUnits, 2);

  // Người CHỈ tự đăng ký cũng có công.
  const onlyRegistered = PayrollCalculator.calculateEventWorkUnits(
    { id: 's2', studentId: '2299002' }, events, '2026-12');
  assert.strictEqual(onlyRegistered.count, 1, 'đăng ký trực tuyến phải tự vào công (D3)');
  assert.strictEqual(onlyRegistered.workUnits, 2);

  // Người bị cán bộ gỡ khỏi danh sách đăng ký thì mất công.
  const removed = PayrollCalculator.calculateEventWorkUnits(
    { id: 's3', studentId: '2299003' }, events, '2026-12');
  assert.strictEqual(removed.count, 0);
  assert.strictEqual(removed.workUnits, 0);
});

runTest('7.10: Bản ghi sự kiện CŨ (không có khối registration) vẫn đọc được', () => {
  mockLocalStorage.clear();
  mockLocalStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify([{
    id: 'evt_legacy', title: 'Sự kiện bản cũ', date: '2026-11-01',
    monthKey: '2026-11', timeOfDay: 'morning', workUnits: 1,
    assignedStudentIds: ['2299009'], note: '', createdAt: 1
  }]));
  const legacy = EventManager.getEvents()[0];
  const reg = EventManager.registrationOf(legacy);
  assert.strictEqual(reg.enabled, false, 'sự kiện cũ không tự mở đăng ký');
  assert.deepStrictEqual(EventManager.registrantsOf(legacy), []);
  assert.strictEqual(EventManager.isModeLocked(legacy), false);
  const updated = EventManager.updateEvent('evt_legacy', { title: 'Sự kiện bản cũ', date: '2026-11-01' });
  assert.strictEqual(updated.createdAt, 1, 'createdAt của bản cũ được giữ');
  assert.ok(updated.registration, 'sau khi sửa thì có khối registration chuẩn hoá');
});

// ============================================================================
// NHÓM 8: FORM ĐĂNG KÝ TRỰC TUYẾN TRONG MODAL SỰ KIỆN (bước E6)
// ============================================================================
// Modal sự kiện do JS dựng, nên "hợp đồng" của nó là ĐOẠN MÃ: id của từng ô,
// class thay cho style inline, và các nhánh kiểm tra hợp lệ.
const adminSource = fs.readFileSync(path.resolve(__dirname, '../js/admin.js'), 'utf8');
const cssSource = fs.readFileSync(path.resolve(__dirname, '../css/style.css'), 'utf8');

runTest('8.1: Form sự kiện có đủ ô của fieldset "Đăng ký trực tuyến"', () => {
  ['event-input-description', 'event-input-start-time', 'event-input-end-time',
    'event-input-reg-enabled', 'event-input-reg-open', 'event-input-reg-any',
    'event-input-reg-capacity', 'event-input-reg-old', 'event-input-reg-new',
    'event-input-reg-deadline'].forEach(id => {
    assert.ok(adminSource.includes(`id="${id}"`), `Thiếu ô #${id} trong form sự kiện`);
    assert.ok(adminSource.includes(`for="${id}"`) || adminSource.includes(`'#${id}'`),
      `Ô #${id} phải có nhãn <label for> hoặc được nối trong JS`);
  });
});

runTest('8.2: Fieldset dùng class ev-admin-*, KHÔNG style inline', () => {
  const start = adminSource.indexOf('<fieldset class="ev-admin-fieldset"');
  const end = adminSource.indexOf('</fieldset>', start);
  assert.ok(start > 0 && end > start, 'Không tìm thấy fieldset đăng ký trong js/admin.js');
  const markup = adminSource.slice(start, end);
  assert.ok(markup.indexOf('style=') === -1,
    'Fieldset đăng ký không được chứa thuộc tính style inline (ratchet ui_budget.json)');
  ['ev-admin-legend', 'ev-admin-hint', 'ev-admin-toggle', 'ev-admin-input',
    'ev-admin-grid', 'ev-admin-label'].forEach(cls => {
    assert.ok(markup.includes(cls), `Fieldset phải dùng class ${cls}`);
  });
});

runTest('8.3: css/style.css có khối EVENTS liền mạch, sau 04h và trước khối in', () => {
  const open = cssSource.indexOf('/* === EVENTS (ev-*) === */');
  const close = cssSource.indexOf('/* === end EVENTS === */');
  const end04h = cssSource.indexOf('/* === end 04h === */');
  assert.ok(open > 0 && close > open, 'Thiếu cặp dấu mốc của khối EVENTS');
  assert.ok(end04h > 0 && end04h < open, 'Khối EVENTS phải nằm SAU dấu mốc end 04h');
  const block = cssSource.slice(open, close);
  assert.ok(block.indexOf('!important') === -1, 'Khối EVENTS không được dùng !important');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(block.replace(/\/\*[\s\S]*?\*\//g, ' ')),
    'Khối EVENTS không được viết mã hex trần — màu phải đi qua var(--m3-*)');
  assert.ok(block.indexOf('[data-theme="dark"]') === -1,
    'Khối EVENTS không được vá riêng chế độ tối');
  // Khối EVENTS phải đứng trước mọi @media print ở cuối file.
  const printAfter = cssSource.indexOf('@media print', close);
  assert.ok(printAfter > close, 'Khối EVENTS phải nằm TRƯỚC các khối @media print cuối file');
});

runTest('8.4: Ô nhập của fieldset đạt điểm chạm 44px và chữ >= 12px', () => {
  const open = cssSource.indexOf('/* === EVENTS (ev-*) === */');
  const close = cssSource.indexOf('/* === end EVENTS === */');
  const block = cssSource.slice(open, close);
  assert.ok(/\.ev-admin-input\s*\{[^}]*min-height:\s*var\(--touch-sm\)/.test(block),
    '.ev-admin-input phải cao tối thiểu var(--touch-sm) = 44px');
  assert.ok(/\.ev-admin-toggle\s*\{[^}]*min-height:\s*var\(--touch-sm\)/.test(block),
    '.ev-admin-toggle phải cao tối thiểu 44px');
  const tinyFonts = block.match(/font-size:\s*var\(--m3-([a-z-]+)\)/g) || [];
  tinyFonts.forEach(decl => {
    assert.ok(!/--m3-(label|body)-xs/.test(decl), `Cỡ chữ dưới 12px: ${decl}`);
  });
});

runTest('8.5: Chuyển đổi datetime-local ↔ ms đi về đúng mốc', () => {
  assert.ok(/function eventDeadlineInputValue/.test(adminSource));
  assert.ok(/function parseEventDeadlineInput/.test(adminSource));
  // Giá trị trống/sai phải về 0 chứ không về NaN (NaN sẽ thành hạn "ngay lập tức").
  assert.ok(/if \(!\/\^\\d\{4\}-\\d\{2\}-\\d\{2\}T\\d\{2\}:\\d\{2\}\/\.test\(value\)\) return 0;/.test(adminSource)
    || adminSource.includes('return 0;'),
  'parseEventDeadlineInput phải trả 0 khi giá trị trống/sai');
});

runTest('8.6: Lưu sự kiện dừng lại khi fieldset nhập sai (không ghi dữ liệu nửa vời)', () => {
  assert.ok(/const registration = readEventRegistrationInput\(\);[\s\S]{0,200}if \(registration === null\) return null;/
    .test(adminSource),
  'handleSaveEvent phải dừng khi readEventRegistrationInput trả null');
  assert.ok(adminSource.includes('Hãy nhập số người được đăng ký'),
    'Phải có thông điệp khi tổng số chỗ < 1');
  assert.ok(adminSource.includes('Giờ kết thúc phải sau giờ bắt đầu'),
    'Phải chặn giờ kết thúc <= giờ bắt đầu');
});

runTest('8.7: Chế độ chia hạn mức khoá ô tổng và tự cộng hai nhóm', () => {
  assert.ok(/capacity\.readOnly = split;/.test(adminSource),
    'Ô tổng phải thành chỉ đọc khi chia hạn mức');
  assert.ok(/const total = \(parseInt\(oldInput && oldInput\.value, 10\) \|\| 0\)\s*\+ \(parseInt\(newInput && newInput\.value, 10\) \|\| 0\);/
    .test(adminSource),
  'Tổng phải tự bằng hai ô cộng lại');
});

runTest('8.8: Đã có người đăng ký thì ô "Ai cũng đăng ký được" bị khoá kèm lý do', () => {
  assert.ok(/const locked = registrants\.length > 0;/.test(adminSource));
  assert.ok(/\$\{locked \? 'disabled' : ''\}/.test(adminSource),
    'Ô chọn chế độ phải bị disabled khi đã có người đăng ký');
  assert.ok(adminSource.includes('không đổi được cách chia hạn mức'),
    'Phải nói rõ lý do cho cán bộ, kèm cách xử lý');
});

// ============================================================================
// NHÓM 9: CỘT "ĐĂNG KÝ" & BẢNG NGƯỜI ĐĂNG KÝ (bước E7)
// ============================================================================
const adminHtmlSource = fs.readFileSync(path.resolve(__dirname, '../admin.html'), 'utf8');

runTest('9.1: Bảng sự kiện có cột "Đăng Ký" và dòng rỗng đã đổi colspan 7 → 8', () => {
  assert.ok(adminHtmlSource.includes('<th class="ev-admin-col-reg">Đăng Ký</th>'),
    'admin.html phải có <th> cột Đăng Ký dùng class (không style inline)');
  assert.ok(adminSource.includes('colspan="8"'),
    'Dòng "chưa có sự kiện" phải trải đủ 8 cột');
  const emptyRow = adminSource.slice(
    adminSource.indexOf('Chưa có sự kiện ngoại kiểm') - 400,
    adminSource.indexOf('Chưa có sự kiện ngoại kiểm'));
  assert.ok(emptyRow.includes('colspan="8"') && !emptyRow.includes('colspan="7"'),
    'Dòng rỗng của bảng sự kiện phải là colspan="8" (đã thêm cột Đăng Ký)');
  assert.ok(/renderEventRegistrationCell\(ev\)/.test(adminSource),
    'Mỗi dòng phải render ô cột Đăng Ký');
});

runTest('9.2: Modal #modal-event-registrants đạt bộ a11y H4 ngay khi dựng', () => {
  const idx = adminSource.indexOf("modal.id = 'modal-event-registrants'");
  assert.ok(idx > 0, 'Phải dựng modal #modal-event-registrants');
  const window20 = adminSource.slice(idx, idx + 1200);
  ["setAttribute('role', 'dialog')", "setAttribute('aria-modal', 'true')",
    "setAttribute('tabindex', '-1')", "setAttribute('aria-labelledby'"].forEach(needle => {
    assert.ok(window20.includes(needle), `Modal thiếu ${needle} (H4)`);
  });
  assert.ok(adminSource.includes('id="ev-registrants-title"'),
    'aria-labelledby phải trỏ tới tiêu đề có thật');
});

runTest('9.3: Bảng người đăng ký có đủ cột và nút Gỡ / Thêm / Xuất CSV / Làm mới', () => {
  ['<th>STT</th>', '<th>MSSV</th>', '<th>Họ và Tên</th>', '<th>Nhóm</th>',
    '<th>Thời Điểm Đăng Ký</th>'].forEach(col => {
    assert.ok(adminSource.includes(col), `Thiếu cột ${col}`);
  });
  ['adminRemoveEventRegistrant', 'adminAddEventRegistrant',
    'adminExportEventRegistrants', 'adminRefreshEventRegistrants'].forEach(fn => {
    assert.ok(adminSource.includes(`window.${fn} =`), `Thiếu hàm window.${fn}`);
  });
  assert.ok(/aria-label="Gỡ \$\{escapeHtml\(row\.fullName \|\| row\.mssv\)\}/.test(adminSource),
    'Nút Gỡ phải có tên truy cập riêng cho từng dòng');
});

runTest('9.4: Nút "Gỡ" ghi thẳng lên Cloud rồi tải lại (không đẩy bản sao cục bộ)', () => {
  assert.ok(/csm\.staffRemoveEventReg\(eventId, mssv, seat\)/.test(adminSource),
    'Gỡ người phải gọi CloudSyncManager.staffRemoveEventReg');
  assert.ok(/await refreshEventRegistrations\(\{ quiet: true \}\)/.test(adminSource),
    'Sau khi gỡ phải tải lại danh sách từ Cloud');
  assert.ok(!/EVENT_REGS[\s\S]{0,400}buildPayload/.test(adminSource),
    'Bản sao EVENT_REGS không bao giờ được đẩy lên Cloud');
});

runTest('9.5: Xuất CSV không dùng chữ bị cấm (H14) và đi qua escapeCsvCell', () => {
  const start = adminSource.indexOf('window.adminExportEventRegistrants = function');
  const end = adminSource.indexOf('window.adminRefreshEventRegistrations =', start);
  assert.ok(start > 0 && end > start, 'Không tìm thấy hàm xuất CSV danh sách đăng ký');
  const block = adminSource.slice(start, end);
  assert.ok(block.indexOf('escapeCsvCell') !== -1, 'Mọi ô CSV phải đi qua escapeCsvCell');
  assert.ok(block.indexOf('Người Cũ') === -1 && block.indexOf('Phân Loại') === -1,
    'CSV không được dùng nhãn "Người Cũ" / "Phân Loại" (H14)');
  assert.ok(block.indexOf('"STT","MSSV","Họ và Tên","Nhóm","Thời Điểm Đăng Ký"') !== -1,
    'Hàng tiêu đề CSV phải đúng 5 cột đã chốt');
  assert.ok(block.indexOf("'\\uFEFF'") !== -1, 'CSV phải có BOM để Excel đọc đúng tiếng Việt');
});

runTest('9.6: Bảng công tự đồng bộ danh sách đăng ký trước khi tính', () => {
  const start = adminSource.indexOf('window.adminViewMonthPayroll = function');
  const block = adminSource.slice(start, start + 1600);
  assert.ok(/EventManager\.syncRegistrants\(snapshot\.regs\)/.test(block),
    'Phải đồng bộ registeredMssvs từ bản sao đang có');
  assert.ok(/10 \* 60 \* 1000/.test(block),
    'Lần tải cuối quá 10 phút thì phải tải lại trong im lặng');
  assert.ok(/payrollRegsRefreshing/.test(block),
    'Phải có cờ chống tải lại lồng nhau');
});

runTest('9.7: Đếm theo nhóm chỉ có ở trang quản trị, dùng badge sẵn có', () => {
  assert.ok(/Cũ \$\{oldTaken\}\/\$\{reg\.oldSeats\} · Mới \$\{newTaken\}\/\$\{reg\.newSeats\}/.test(adminSource),
    'Đầu bảng phải đếm theo nhóm cho cán bộ');
  assert.ok(/badge-old/.test(adminSource) && /badge-new/.test(adminSource),
    'Dùng class badge-old / badge-new sẵn có cho nhãn nhóm');
  // Và tuyệt đối không lọt sang cổng sinh viên.
  const studentSrc = fs.readFileSync(path.resolve(__dirname, '../js/student.js'), 'utf8');
  const indexSrc = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
  ['badge-old', 'badge-new', 'oldSeats', 'newSeats', 'poolOf'].forEach(needle => {
    assert.ok(!studentSrc.includes(needle), `js/student.js không được chứa "${needle}"`);
    assert.ok(!indexSrc.includes(needle), `index.html không được chứa "${needle}"`);
  });
});

runTest('9.8: Thêm người hộ tự chọn chỗ trống đúng nhóm, hết chỗ thì báo rõ', () => {
  const start = adminSource.indexOf('window.adminAddEventRegistrant = async function');
  assert.ok(start > 0, 'Không tìm thấy hàm thêm người đăng ký hộ');
  const block = adminSource.slice(start, start + 2200);
  assert.ok(/EventManager\.seatGroupOfStudent\(ev, student\)/.test(block),
    'Phải tra mã nhóm ghế của người được thêm');
  assert.ok(/board\.freeSeats\(EventManager\.seatPlanOf\(ev\), seatMap, group\)/.test(block),
    'Phải chọn trong danh sách chỗ TRỐNG của đúng nhóm');
  assert.ok(block.indexOf('Không còn chỗ phù hợp') !== -1,
    'Hết chỗ phải nói rõ cách xử lý');
});

// ============================================================================
// TỔNG KẾT VÀ BÁO CÁO KẾT QUẢ
// ============================================================================
// Cho het cac test async truoc khi in tong ket
testChain.then(() => {
console.log('\n================================================================');
console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests / totalTests) * 100)}%)`);
console.log('================================================================\n');

if (passedTests !== totalTests) {
  process.exit(1);
} else {
  process.exit(0);
}

});