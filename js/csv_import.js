/**
 * ==========================================================================
 * NHẬP CSV DANH SÁCH CTV & GOOGLE FORM (tách từ js/admin.js — #3.3)
 * ==========================================================================
 * Chỉ phân tích văn bản CSV thành danh sách ứng viên + báo cáo lỗi/cảnh báo;
 * KHÔNG đụng DOM hay localStorage. Phụ thuộc duy nhất vào admin là đối tượng
 * `state` (đọc `students`, `currentMonth`, `currentYear`) được truyền vào.
 *
 * Nạp SAU js/scheduler.js và js/month_calendar.js, TRƯỚC js/admin.js.
 */

(() => {
  'use strict';

  /**
   * @param {{state: {students?: Array, currentMonth?: number, currentYear?: number}}} deps
   */
  function create(deps) {
    const state = deps.state;
    const { SHIFTS } = window.SchedulerEngine || {};

    // Báo cáo gần nhất của parseStudentsCsv() — analyzeStudentsCsv() đọc lại
    // để trả về errors/warnings/stats mà không phải parse lần hai.
    let lastCsvReport = null;

    /**
     * Phân tích CSV danh sách CTV.
     *
     * VẪN trả về mảng candidates như hợp đồng cũ: scripts/khoi_phuc_58.js trích
     * thân hàm này và tìm đúng chuỗi `return candidates;`. Báo cáo chi tiết được
     * gắn vào lastCsvReport để analyzeStudentsCsv() đọc lại.
     */
    function parseStudentsCsv(csvText) {
      const candidates = [];
      const errors = [];
      const warnings = [];
      const stats = {
        totalRows: 0,
        validRows: 0,
        duplicateRows: 0,
        ignoredRows: 0,
        roleColumnFound: false
      };
      lastCsvReport = { candidates, errors, warnings, stats };

      if (!csvText || typeof csvText !== 'string') {
        errors.push('Nội dung CSV rỗng hoặc không phải văn bản.');
        return [];
      }
      const cleanText = csvText.replace(/^\uFEFF/, '');
      const lines = cleanText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
      if (lines.length < 2) {
        errors.push('File CSV phải có dòng tiêu đề và ít nhất một dòng dữ liệu.');
        return [];
      }

      const validShiftIds = (SHIFTS || []).map(s => s.id);

      function parseCsvRow(lineStr) {
        const row = [];
        let inQuotes = false;
        let currentVal = '';
        for (let c = 0; c < lineStr.length; c++) {
          const ch = lineStr[c];
          if (ch === '"') {
            inQuotes = !inQuotes;
          } else if (ch === ',' && !inQuotes) {
            row.push(currentVal.trim());
            currentVal = '';
          } else {
            currentVal += ch;
          }
        }
        row.push(currentVal.trim());
        return row.map(v => v.replace(/^"|"$/g, '').trim());
      }

      const headerRowFor = (lineStr) => {
        const idx = { fullName: -1, studentId: -1, phone: -1, role: -1, shifts: -1 };
        parseCsvRow(lineStr).forEach((col, i) => {
          const h = col.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          // Ô email không bao giờ là tiêu đề cột; bỏ qua để tránh chuỗi
          // "…ten@example.com" bị nhận nhầm thành cột "Tên".
          if (h.includes('@')) return;
          if (idx.fullName === -1 && (h.includes('ho ten') || h.includes('ho va ten') || h.includes('ten') || h.includes('fullname') || h.includes('name'))) {
            idx.fullName = i;
          } else if (idx.studentId === -1 && (h.includes('mssv') || h.includes('ma so sinh vien') || h.includes('ma sv') || h.includes('student id') || h.includes('studentid') || h === 'id')) {
            idx.studentId = i;
          } else if (idx.phone === -1 && (h.includes('sdt') || h.includes('dien thoai') || h.includes('phone') || h.includes('so dien thoai') || h.includes('mobile'))) {
            idx.phone = i;
          } else if (idx.role === -1 && (h.includes('vai tro') || h.includes('phan loai') || h.includes('doi tuong') || h.includes('loai') || h.includes('role'))) {
            idx.role = i;
          } else if (idx.shifts === -1 && (h.includes('ca') || h.includes('shift') || h.includes('dang ky'))) {
            idx.shifts = i;
          }
        });
        return idx;
      };

      // Dòng tiêu đề KHÔNG nhất thiết nằm ở dòng 1: file xuất Google Sheets
      // thường có dòng tiêu đề lớn ("DANH SÁCH CTV TVTS") + dòng trống phía trên.
      // Quét tối đa 10 dòng không trống đầu tiên để tìm dòng có cột Họ tên/MSSV.
      let headerLineIndex = -1;
      let colIdx = { fullName: -1, studentId: -1, phone: -1, role: -1, shifts: -1 };
      let scannedRows = 0;
      for (let r = 0; r < lines.length && scannedRows < 10; r++) {
        const ln = lines[r].trim();
        if (!ln) continue;
        scannedRows++;
        const detected = headerRowFor(ln);
        const score = (detected.fullName !== -1 ? 1 : 0) + (detected.studentId !== -1 ? 1 : 0);
        if (score === 2) {
          headerLineIndex = r;
          colIdx = detected;
          break;
        }
        if (score === 1 && headerLineIndex === -1) {
          headerLineIndex = r;
          colIdx = detected;
        }
      }

      // Không nhận ra cả cột Họ tên lẫn MSSV -> chỉ còn cách đoán theo VỊ TRÍ.
      // Việc đoán này chỉ hợp lý khi dữ liệu thật sự trông giống [Họ tên, MSSV].
      const positionalMode = headerLineIndex === -1;
      let startIndex = 0;
      if (positionalMode) {
        const firstDataLine = lines.findIndex(ln => ln.trim());
        const baseIndex = firstDataLine >= 0 ? firstDataLine : 0;
        const firstRow = parseCsvRow(lines[baseIndex] || '');
        colIdx = { fullName: 0, studentId: 1, phone: 2, role: -1, shifts: 4 };
        const looksLikeData = /^\d{5,15}$/.test(firstRow[1] || '') || /^\d{5,15}$/.test(firstRow[0] || '');
        startIndex = looksLikeData ? baseIndex : baseIndex + 1;
      } else {
        if (colIdx.fullName === -1) colIdx.fullName = 0;
        if (colIdx.studentId === -1) colIdx.studentId = 1;
        if (colIdx.phone === -1) colIdx.phone = 2;
        if (colIdx.role === -1) colIdx.role = -1;
        if (colIdx.shifts === -1) colIdx.shifts = -1;
        startIndex = headerLineIndex + 1;
      }

      // ⚠️ NẾU TIÊU ĐỀ CỘT VAI TRÒ TRỐNG, PHẢI ĐOÁN THEO NỘI DUNG CHỨ KHÔNG
      // ĐOÁN THEO VỊ TRÍ.
      //
      // File CSV thật của Ban: "STT,Họ và tên,MSSV,Email," — cột thứ 5 KHÔNG
      // CÓ tên tiêu đề, chỉ chứa giá trị "CTV cũ" / "CTV mới".
      // Trước đây khi không tìm thấy cột vai trò theo tiêu đề, code đoán cứng
      // là cột index 3 — cột đó trong file này là EMAIL. Kết quả đo thật:
      //   58/58 người bị nhận thành Tập Sự (0 Chính Thức)
      // vì địa chỉ email không chứa từ khoá "cũ", và luật 1 Chính Thức +
      // 1 Tập Sự vì thế không thể xếp ca nào.
      if (colIdx.role === -1) {
        // Quét các dòng dữ liệu, tìm cột có giá trị trông như vai trò
        const deGiaiDau = [];
        for (let r = startIndex; r < lines.length && deGiaiDau.length < 12; r++) {
          const ln = lines[r].trim();
          if (!ln) continue;
          deGiaiDau.push(parseCsvRow(ln));
        }

        const laVaiTro = (v) => {
          const s = String(v || '').toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          if (!s) return false;
          return /^(ctv\s*)?(cu|moi|chinh thuc|tap su|tap su|old|new|nguoi cu|nguoi moi)$/
            .test(s.replace(/\s+/g, ' '));
        };

        const soCot = Math.max(...deGiaiDau.map(r => r.length), 0);
        for (let c = 0; c < soCot; c++) {
          // Bỏ qua cột đã gán cho tên/MSSV/SĐT và cột có dạng email
          if (c === colIdx.fullName || c === colIdx.studentId || c === colIdx.phone) continue;
          const gia = deGiaiDau.map(r => r[c]);
          const khop = gia.filter(laVaiTro).length;
          // Cần phần lớn các dòng khớp mới coi là cột vai trò
          if (khop >= Math.max(2, Math.ceil(gia.length * 0.6))) {
            colIdx.role = c;
            break;
          }
        }
      }
      stats.roleColumnFound = colIdx.role !== -1;

      const seenStudentIds = new Set();
      const unknownShiftTokens = new Set();
      const ignoredLineNumbers = [];

      for (let i = startIndex; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        const row = parseCsvRow(line);
        // Excel/Google Sheets hay để lại hàng trăm dòng ",,,,,,," ở cuối file.
        // Đó không phải dòng dữ liệu lỗi — bỏ qua hẳn, không tính ignoredRows.
        if (row.every(cell => !cell)) continue;
        stats.totalRows++;

        let fullName = (row[colIdx.fullName] || '').trim();
        let studentId = (row[colIdx.studentId] || '').trim();
        const phone = (row[colIdx.phone] || '').trim();
        const roleRaw = (row[colIdx.role] || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const shiftsRaw = (row[colIdx.shifts] || '').trim();

        if (/^\d{6,10}$/.test(fullName) && !/^\d{6,10}$/.test(studentId)) {
          const tmp = fullName;
          fullName = studentId;
          studentId = tmp;
        }

        if (!fullName || !studentId) {
          stats.ignoredRows++;
          if (ignoredLineNumbers.length < 8) ignoredLineNumbers.push(i + 1);
          continue;
        }

        // Chế độ đoán theo vị trí chỉ đáng tin khi MSSV trông như MSSV thật và
        // cột 1 không phải email/số điện thoại.
        if (positionalMode && (!/^\d{5,15}$/.test(studentId) || /@/.test(fullName))) {
          stats.ignoredRows++;
          if (ignoredLineNumbers.length < 8) ignoredLineNumbers.push(i + 1);
          continue;
        }

        const idKey = studentId.toLowerCase();
        if (seenStudentIds.has(idKey)) {
          stats.duplicateRows++;
          errors.push(`MSSV "${studentId}" bị trùng trong file (dòng ${i + 1}); dòng trùng đã bị bỏ qua.`);
          continue;
        }
        seenStudentIds.add(idKey);

        // So khớp CẢ GIÁ TRỊ, không dùng includes() rời.
        // Trước đây `roleRaw.includes('cu')` khớp trúng bất kỳ chuỗi nào có
        // chữ "cu" — ví dụ email "nguyencuong@..." hoặc tên "Đặng Thị Cúc"
        // sẽ bị nhận nhầm là Chính Thức.
        const roleText = roleRaw.replace(/\s+/g, ' ');
        const isOld = /^(ctv\s*)?(cu|nguoi cu|chinh thuc|old|kinh nghiem|vet|ct)$/.test(roleText);
        const role = isOld ? 'old' : 'new';

        const availableShifts = [];
        const shiftTokens = shiftsRaw.split(/[,;\s]+/).map(t => t.trim().toUpperCase().replace('-', '_'));

        shiftTokens.forEach(token => {
          if (!token) return;
          if (validShiftIds.includes(token)) {
            if (!availableShifts.includes(token)) availableShifts.push(token);
          } else if (colIdx.shifts !== -1) {
            unknownShiftTokens.add(token);
          }
        });

        const isExisting = (state.students || []).some(s => s.studentId && s.studentId.toLowerCase() === studentId.toLowerCase());

        candidates.push({
          fullName,
          studentId,
          phone,
          role,
          availableShifts,
          isExisting
        });
      }

      if (!stats.roleColumnFound && candidates.length > 0) {
        warnings.push('Không tìm thấy cột vai trò — hệ thống không dùng vai trò để xếp ca, mọi CTV được xếp như nhau.');
      }
      if (stats.ignoredRows > 0) {
        const shown = ignoredLineNumbers.join(', ');
        const more = stats.ignoredRows > ignoredLineNumbers.length ? '…' : '';
        warnings.push(`Đã bỏ qua ${stats.ignoredRows} dòng thiếu Họ tên hoặc MSSV (dòng ${shown}${more}).`);
      }
      if (unknownShiftTokens.size > 0) {
        const tokens = [...unknownShiftTokens];
        warnings.push(`Có ${tokens.length} mã ca không nhận diện được và đã bị bỏ qua: ${tokens.slice(0, 8).join(', ')}${tokens.length > 8 ? '…' : ''}.`);
      }

      if (candidates.length === 0) {
        if (positionalMode) {
          errors.push('Không nhận diện được cột Họ tên/MSSV trong dòng tiêu đề và cũng không có dữ liệu vị trí hợp lệ (cột 1 = Họ tên, cột 2 = MSSV) để nhập.');
        } else {
          errors.push('Không đọc được dòng dữ liệu sinh viên hợp lệ nào từ file.');
        }
      }

      stats.validRows = candidates.length;
      return candidates;
    }

    /**
     * Phân tích CSV kèm báo cáo lỗi/cảnh báo/thống kê theo hợp đồng 11D.
     * @returns {{candidates: Array, errors: string[], warnings: string[], stats: Object}}
     */
    function analyzeStudentsCsv(csvText) {
      const candidates = parseStudentsCsv(csvText);
      const report = lastCsvReport || {
        errors: [],
        warnings: [],
        stats: { totalRows: 0, validRows: 0, duplicateRows: 0, ignoredRows: 0, roleColumnFound: false }
      };
      return {
        candidates,
        errors: report.errors.slice(),
        warnings: report.warnings.slice(),
        stats: Object.assign({}, report.stats)
      };
    }

    /**
     * Đọc một dòng CSV (hỗ trợ ô trong ngoặc kép). Tách riêng khỏi
     * parseStudentsCsv vì scripts/khoi_phuc_58.js trích nguyên thân hàm đó.
     */
    function parseCsvRowSimple(lineStr) {
      const row = [];
      let inQuotes = false;
      let currentVal = '';
      for (let c = 0; c < lineStr.length; c++) {
        const ch = lineStr[c];
        if (ch === '"') {
          if (inQuotes && lineStr[c + 1] === '"') {
            currentVal += '"';
            c++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          row.push(currentVal.trim());
          currentVal = '';
        } else {
          currentVal += ch;
        }
      }
      row.push(currentVal.trim());
      return row.map(v => v.replace(/^"|"$/g, '').trim());
    }

    /**
     * Chuẩn hoá văn bản CSV để so khớp tiêu đề/ô: hạ chữ thường, bỏ dấu, đổi
     * NBSP thành khoảng trắng thường và gộp khoảng trắng liên tiếp.
     *
     * NFD KHÔNG tách được "đ" (U+0111): đó là một CHỮ CÁI có nét gạch, không
     * phải nguyên âm + dấu thanh. Nếu không hạ "đ" về "d" thì tiêu đề mẫu
     * Google Form mới "Đăng ký ca: Tuần 1 (30/11 - 04/12)" chuẩn hoá thành
     * "đang ky ca: tuan 1 (...)" và mọi bộ so khớp viết 'dang ky ca' đều
     * TRƯỢT — file đúng mẫu vẫn bị báo "không nhận diện được".
     */
    function normalizeCsvText(value) {
      return String(value || '')
        .replace(/[    ]/g, ' ')
        .replace(/[​‌‍﻿]/g, '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/đ/g, 'd')
        .replace(/\s+/g, ' ')
        .trim();
    }

    /**
     * Cắt sạch MSSV: Google Form để lại khoảng trắng/NBSP/zero-width ở đầu
     * hoặc cuối ô, khiến MSSV "99000021 " không khớp danh sách CTV.
     */
    function cleanIdentifier(value) {
      return String(value || '')
        .replace(/[    ]/g, ' ')
        .replace(/[​‌‍﻿]/g, '')
        .trim();
    }

    /** Đọc mốc thời gian Google Form: "2026/10/16 9:50:18 CH GMT+7". */
    function parseGoogleFormTimestamp(raw) {
      const s = String(raw || '').trim();
      const m = s.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(SA|CH|AM|PM)?/i);
      if (!m) return 0;
      let hour = parseInt(m[4], 10);
      const marker = (m[7] || '').toUpperCase();
      if (marker === 'CH' || marker === 'PM') {
        if (hour < 12) hour += 12;
      } else if (marker === 'SA' || marker === 'AM') {
        if (hour === 12) hour = 0;
      }
      const date = new Date(
        parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10),
        hour, parseInt(m[5], 10), parseInt(m[6] || 0, 10)
      );
      return date.getTime() || 0;
    }

    /**
     * Một cột "tuần" của file phản hồi Google Form. Chấp nhận CẢ HAI mẫu:
     *  - mẫu cũ : "Ngày 2–6/11/2026 — Chọn các buổi có thể làm"
     *  - mẫu mới: "Đăng ký ca: Tuần 1 (30/11 - 04/12)"
     * Tháng 4 tuần cho 4 cột, tháng 5 tuần cho 5 cột — số cột KHÔNG còn cố định.
     */
    function isWeekColumnHeader(norm) {
      const h = String(norm || '');
      if (!h) return false;
      if (h.includes('chon cac buoi')) return true;
      if (h.startsWith('ngay ') && h.includes('/')) return true;
      if (h.includes('dang ky ca')) return true;
      return /tuan\s*\d+\s*\(/.test(h);
    }

    /** Số tuần ghi trong tiêu đề cột ("… Tuần 5 (28/12 - 01/01)" → 5, 0 nếu không có). */
    function weekNoFromHeader(norm) {
      const m = String(norm || '').match(/tuan\s*(\d+)/);
      const n = m ? parseInt(m[1], 10) : 0;
      return n > 0 ? n : 0;
    }

    /** Một ngày "dd/mm" bất kỳ trong câu chữ của ô phản hồi. */
    const FORM_DATE_RE = /(\d{1,2})\s*\/\s*(\d{1,2})/;

    /**
     * Đọc MỘT lựa chọn trong ô Google Form.
     * Chấp nhận cả hai mẫu ô và mọi biến thể thật đã gặp:
     *  - mẫu cũ : "2/11 (Thứ Hai) — Sáng"
     *  - mẫu mới: "Thứ Tư (02/12) - Ca Chiều", "Thứ Hai (30/11) - Sáng"
     * gạch ngang "-", "–", "—" hay ":", thiếu/có chữ "Ca", thừa khoảng trắng,
     * NBSP, có hoặc không có năm ("02/12/2026").
     *
     * NGÀY VÀ BUỔI phải khớp trong CÙNG một lần match: "[^0-9]*?" không thể
     * nhảy qua chữ số của ngày kế tiếp, nên buổi đọc được luôn là buổi của
     * chính ngày đó. Tìm ngày và tìm buổi bằng hai lượt quét độc lập (ngày
     * ĐẦU TIÊN + chữ "sang/chieu" CUỐI CÙNG của cả ô) từng khiến
     * "2/11 … — Sáng, 4/11 … — Chiều" và cả "… — Sáng (ưu tiên hơn buổi
     * chiều)" trả về ca Chiều mà người đăng ký chưa từng chọn.
     *
     * Trả về {day, month, year (0 = không ghi), period 'S'|'C'} hoặc null.
     */
    function parseFormSelectionToken(normToken) {
      const m = String(normToken || '').match(
        /(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?[^0-9]*?(?:—|–|-|:)\s*(?:ca|buoi)?\s*(sang|chieu)/
      );
      if (!m) return null;
      const day = parseInt(m[1], 10);
      const month = parseInt(m[2], 10);
      if (!(day >= 1 && day <= 31) || !(month >= 1 && month <= 12)) return null;
      const rawYear = m[3] ? parseInt(m[3], 10) : 0;
      return {
        day,
        month,
        year: rawYear >= 1000 ? rawYear : 0,
        period: m[4] === 'sang' ? 'S' : 'C'
      };
    }

    /**
     * Cắt một ô Google Form thành từng lựa chọn riêng.
     * Dấu ";" luôn là ranh giới. Dấu "," CHỈ là ranh giới khi phần sau nó có
     * ngày của chính nó, nhờ vậy:
     *  - ô bị nối bằng dấu phẩy ("2/11 … — Sáng, 4/11 … — Chiều") giữ được ĐỦ
     *    hai lựa chọn thay vì mất một;
     *  - đuôi mô tả không có ngày ("… — Sáng (ưu tiên hơn buổi chiều)" hay
     *    "… — Ca Sáng, Chiều") vẫn dính liền với lựa chọn của nó.
     */
    function splitFormSelectionTokens(cell) {
      const tokens = [];
      String(cell || '').split(';').forEach(segment => {
        let current = '';
        segment.split(',').forEach(piece => {
          if (current && !FORM_DATE_RE.test(piece)) {
            current += ',' + piece;
            return;
          }
          if (current.trim()) tokens.push(current.trim());
          current = piece;
        });
        if (current.trim()) tokens.push(current.trim());
      });
      return tokens;
    }

    /** File CSV phản hồi Google Form: có 4 HOẶC 5 cột tuần (xem isWeekColumnHeader). */
    function isGoogleFormResponseCsv(csvText) {
      if (!csvText || typeof csvText !== 'string') return false;
      const lines = csvText.replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        .split('\n').filter(l => l.trim()).slice(0, 12);
      return lines.some(line => {
        const headers = parseCsvRowSimple(line).map(normalizeCsvText);
        const hasName = headers.some(h => h.includes('ho va ten') || h.includes('ho ten') || h === 'ten' || h.includes('fullname'));
        const hasId = headers.some(h => h.includes('ma so sinh vien') || h.includes('mssv') || h.includes('ma sv'));
        const hasWeek = headers.some(isWeekColumnHeader);
        return hasName && hasId && hasWeek;
      });
    }

    /**
     * Nhập phản hồi Google Form cho ĐÚNG tháng đang mở.
     *
     * Mỗi lựa chọn được ánh xạ theo NGÀY THẬT qua lịch tuần của tháng đích
     * (MonthCalendarHelper.getMonthWeeks) chứ không theo vị trí cột, nên:
     *  - tháng 5 tuần (12/2026: 30/11 → 01/01/2027) nhận đủ 5 tuần;
     *  - "30/11" vẫn thuộc tuần 1 của tháng 12 — KHÔNG bị coi là "khác tháng";
     *  - năm được suy ra từ chính lịch tháng, nên 01/01 là 2027 chứ không 2026.
     * Ngày nghỉ lễ (01/01) bị bỏ qua và đếm riêng.
     */
    function analyzeGoogleFormCsv(csvText, options) {
      const targetMonth = parseInt(options && options.month, 10) || state.currentMonth || 10;
      const targetYear = parseInt(options && options.year, 10) || state.currentYear || 2026;
      const report = {
        candidates: [],
        errors: [],
        warnings: [],
        mode: 'google_form',
        month: targetMonth,
        year: targetYear,
        weekCount: 0,
        weekLabels: [],
        monthRangeLabel: '',
        formWeekColumns: 0,
        unmatchedStudentIds: [],
        stats: {
          totalRows: 0,
          validRows: 0,
          duplicateRows: 0,
          ignoredRows: 0,
          unmatchedRows: 0,
          outOfMonthSelections: 0,
          invalidSelections: 0,
          holidaySelections: 0,
          noShiftsRows: 0,
          unreadableRows: 0,
          holidayOnlyRows: 0,
          roleColumnFound: true
        }
      };

      if (!csvText || typeof csvText !== 'string') {
        report.errors.push('Nội dung CSV rỗng hoặc không phải văn bản.');
        lastCsvReport = report;
        return report;
      }

      const lines = csvText.replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
      let header = null;
      for (let r = 0; r < lines.length && r < 15; r++) {
        if (!lines[r].trim()) continue;
        const cols = parseCsvRowSimple(lines[r]);
        const norms = cols.map(normalizeCsvText);
        const nameIdx = norms.findIndex(h =>
          h.includes('ho va ten') || h.includes('ho ten') || h === 'ten' || h.includes('fullname'));
        const idIdx = norms.findIndex(h =>
          h.includes('ma so sinh vien') || h.includes('mssv') || h.includes('ma sv'));
        const weekIdxs = norms
          .map((h, i) => (isWeekColumnHeader(h) ? i : -1))
          .filter(i => i >= 0);
        const tsIdx = norms.findIndex(h => h.includes('dau thoi gian') || h.includes('timestamp'));
        if (nameIdx >= 0 && idIdx >= 0 && weekIdxs.length > 0) {
          header = {
            row: r,
            nameIdx,
            idIdx,
            weekIdxs,
            tsIdx,
            weekNos: weekIdxs.map(i => weekNoFromHeader(norms[i]))
          };
          break;
        }
      }
      if (!header) {
        report.errors.push('Không nhận diện được file phản hồi Google Form. Cần cột Họ và tên, '
          + 'Mã số sinh viên và các cột tuần theo MỘT trong hai mẫu: '
          + '“Ngày … — Chọn các buổi có thể làm” (mẫu cũ) hoặc '
          + '“Đăng ký ca: Tuần N (dd/mm - dd/mm)” (mẫu mới).');
        lastCsvReport = report;
        return report;
      }
      report.formWeekColumns = header.weekIdxs.length;

      const helper = window.MonthCalendarHelper
        || (window.SchedulerEngine && window.SchedulerEngine.MonthCalendarHelper);
      const monthWeeks = (helper && typeof helper.getMonthWeeks === 'function')
        ? (helper.getMonthWeeks(targetMonth, targetYear) || [])
        : [];
      // SỐ TUẦN chỉ được hỏi lịch tháng, không suy ra từ số cột của file, từ
      // hằng số 4, hay từ ngày hôm nay.
      const weekNums = monthWeeks.map(w => w.weekNumber);
      const byFullDate = {};
      const byDayMonth = {};
      monthWeeks.forEach(week => {
        const days = week.days || {};
        Object.keys(days).forEach(k => {
          const day = days[k];
          if (!day || !day.fullDate) return;
          const info = {
            week: week.weekNumber,
            dayKey: day.dayKey,
            fullDate: day.fullDate,
            holiday: !!day.holiday
          };
          byFullDate[day.fullDate] = info;
          if (day.dateStr) byDayMonth[day.dateStr] = info;
        });
      });
      if (weekNums.length === 0 || Object.keys(byFullDate).length === 0) {
        report.errors.push(`Không dựng được lịch tháng ${targetMonth}/${targetYear} để ánh xạ ngày.`);
        lastCsvReport = report;
        return report;
      }
      report.weekCount = weekNums.length;
      report.weekLabels = monthWeeks.map(w => w.label || `Tuần ${w.weekNumber}`);
      const firstWeek = monthWeeks[0];
      const lastWeek = monthWeeks[monthWeeks.length - 1];
      const dmy = full => {
        const m = String(full || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
      };
      report.monthRangeLabel = `${dmy(firstWeek.startFullDate)} → ${dmy(lastWeek.endFullDate)}`;

      // Cột tuần bị đặt tiêu đề lạ thì KHÔNG được im lặng: cả tuần đó nhập
      // thành rỗng, trông hệt như "không ai đăng ký tuần 5" — đúng kiểu lỗi
      // mà cả đợt chuyển 5 tuần này sinh ra để dẹp. So số cột nhận diện được
      // với số tuần thật của tháng, và nêu TÊN tuần bị thiếu khi tiêu đề có
      // ghi số tuần.
      const headerWeekNos = (header.weekNos || []).filter(n => n > 0);
      const missingWeeks = headerWeekNos.length > 0
        ? weekNums.filter(n => !headerWeekNos.includes(n))
        : [];
      if (report.formWeekColumns < report.weekCount || missingWeeks.length > 0) {
        const missingText = missingWeeks.length > 0
          ? ` Thiếu: ${missingWeeks.map(
            n => report.weekLabels[weekNums.indexOf(n)] || `Tuần ${n}`
          ).join('; ')}.`
          : '';
        report.warnings.push(`Chỉ nhận diện được ${report.formWeekColumns} cột tuần trong file `
          + `nhưng tháng ${targetMonth}/${targetYear} có ${report.weekCount} tuần `
          + `(${report.monthRangeLabel}) — kiểm tra lại tiêu đề cột, dữ liệu của tuần thiếu `
          + `sẽ trống.${missingText}`);
      }

      const pad2 = n => String(n).padStart(2, '0');
      const byMssv = new Map();

      for (let r = header.row + 1; r < lines.length; r++) {
        if (!lines[r].trim()) continue;
        const cols = parseCsvRowSimple(lines[r]);
        if (cols.every(c => !c)) continue;
        report.stats.totalRows++;

        const fullName = cleanIdentifier(cols[header.nameIdx]);
        const studentId = cleanIdentifier(cols[header.idIdx]);
        if (!fullName || !studentId) {
          report.stats.ignoredRows++;
          continue;
        }

        const tsRaw = header.tsIdx >= 0 ? (cols[header.tsIdx] || '').trim() : '';
        const weekly = {};
        weekNums.forEach(n => { weekly[n] = new Set(); });
        let tokenCount = 0;
        let holidayHits = 0;

        header.weekIdxs.forEach(ci => {
          splitFormSelectionTokens(cols[ci] || '').forEach(token => {
            tokenCount++;
            const parsed = parseFormSelectionToken(normalizeCsvText(token));
            if (!parsed) {
              report.stats.invalidSelections++;
              return;
            }
            // Ánh xạ theo NGÀY THẬT: ưu tiên năm ghi trong ô, nếu ô không ghi
            // năm thì tra theo "DD/MM" và để lịch tháng tự quyết định năm
            // (30/11 → 2026, 01/01 → 2027 khi nhập tháng 12/2026).
            const info = parsed.year
              ? byFullDate[`${parsed.year}-${pad2(parsed.month)}-${pad2(parsed.day)}`]
              : byDayMonth[`${pad2(parsed.day)}/${pad2(parsed.month)}`];
            if (!info) {
              report.stats.outOfMonthSelections++;
              return;
            }
            if (info.holiday) {
              report.stats.holidaySelections++;
              holidayHits++;
              return;
            }
            if (!weekly[info.week]) weekly[info.week] = new Set();
            weekly[info.week].add(`${info.dayKey}_${parsed.period}`);
          });
        });

        const stamp = parseGoogleFormTimestamp(tsRaw);
        const existed = byMssv.get(studentId);
        if (existed) {
          report.stats.duplicateRows++;
          if (stamp >= existed.stamp) {
            byMssv.set(studentId, { fullName, studentId, stamp, tsRaw, weekly, tokenCount, holidayHits });
          }
          continue;
        }
        byMssv.set(studentId, { fullName, studentId, stamp, tsRaw, weekly, tokenCount, holidayHits });
      }

      const unmatched = [];
      const noShifts = [];
      const unreadable = [];
      const holidayOnly = [];

      byMssv.forEach(entry => {
        const student = (state.students || []).find(
          s => s.studentId && s.studentId.toLowerCase() === entry.studentId.toLowerCase()
        );
        if (!student) {
          report.stats.unmatchedRows++;
          unmatched.push(entry.studentId);
          return;
        }

        const monthly = {};
        const union = [];
        weekNums.forEach(week => {
          monthly[week] = Array.from(entry.weekly[week] || []);
          monthly[week].forEach(shiftId => {
            if (!union.includes(shiftId)) union.push(shiftId);
          });
        });
        if (union.length === 0) {
          // Tách BA nguyên nhân khác nhau: người không chọn ô nào, người chọn
          // toàn ca rơi vào ngày nghỉ lễ (ngày VẪN thuộc tuần của tháng, chỉ
          // là đóng cửa), và người có chọn nhưng không lựa chọn nào
          // đọc/ánh xạ được. Gộp chung thì admin nhận hai cảnh báo chỏi nhau
          // và bị báo sai nguyên nhân.
          if (entry.tokenCount === 0) {
            report.stats.noShiftsRows++;
            noShifts.push(entry.studentId);
          } else if (entry.holidayHits > 0 && entry.holidayHits === entry.tokenCount) {
            report.stats.holidayOnlyRows++;
            holidayOnly.push(entry.studentId);
          } else {
            report.stats.unreadableRows++;
            unreadable.push(entry.studentId);
          }
          return;
        }

        // Admin chủ động nhập file mới: file phải thắng dữ liệu ca rảnh đang có.
        // Trước đây phản hồi cũ hơn updatedAt bị bỏ qua, khiến nhập file mới
        // nhưng 13 CTV không được cập nhật và F5 trông như "quay về như cũ".
        report.candidates.push({
          fullName: entry.fullName,
          studentId: entry.studentId,
          phone: student.phone || '',
          role: student.role || '',
          monthlyAvailableShifts: monthly,
          availableShifts: union,
          isExisting: true,
          formSubmittedAt: entry.tsRaw
        });
      });

      report.stats.validRows = report.candidates.length;
      report.unmatchedStudentIds = unmatched;
      if (report.stats.outOfMonthSelections > 0) {
        report.warnings.push(`Đã bỏ qua ${report.stats.outOfMonthSelections} lựa chọn không thuộc `
          + `các tuần của tháng ${targetMonth}/${targetYear} (${report.monthRangeLabel}).`);
      }
      if (report.stats.holidaySelections > 0) {
        report.warnings.push(`Đã bỏ qua ${report.stats.holidaySelections} lựa chọn trùng ngày nghỉ lễ.`);
      }
      if (report.stats.invalidSelections > 0) {
        report.warnings.push(`Có ${report.stats.invalidSelections} lựa chọn không đọc được ngày/ca và đã bị bỏ qua.`);
      }
      if (report.stats.duplicateRows > 0) {
        report.warnings.push(`Có ${report.stats.duplicateRows} phản hồi trùng MSSV; đã dùng phản hồi mới nhất.`);
      }
      if (unmatched.length > 0) {
        report.warnings.push(`Có ${unmatched.length} MSSV chưa có trong danh sách CTV nên không được nhập: `
          + `${unmatched.slice(0, 8).join(', ')}${unmatched.length > 8 ? '…' : ''}.`);
      }
      if (unreadable.length > 0) {
        report.warnings.push(`Có ${unreadable.length} người đã chọn ca nhưng không lựa chọn nào `
          + `thuộc các tuần của tháng ${targetMonth}/${targetYear}: `
          + `${unreadable.slice(0, 8).join(', ')}${unreadable.length > 8 ? '…' : ''}.`);
      }
      if (holidayOnly.length > 0) {
        report.warnings.push(`Có ${holidayOnly.length} người chỉ chọn ca rơi vào ngày nghỉ lễ `
          + `nên không có ca nào được nhập: `
          + `${holidayOnly.slice(0, 8).join(', ')}${holidayOnly.length > 8 ? '…' : ''}.`);
      }
      if (noShifts.length > 0) {
        report.warnings.push(`Bỏ qua ${noShifts.length} người không chọn ca nào trong tháng ${targetMonth}/${targetYear}.`);
      }
      if (report.candidates.length === 0) {
        report.errors.push(`Không có CTV nào có ca rảnh trong tháng ${targetMonth}/${targetYear} `
          + `(${report.monthRangeLabel}, ${report.weekCount} tuần) để nhập.`);
      }

      lastCsvReport = report;
      return report;
    }

    return {
      parseStudentsCsv,
      analyzeStudentsCsv,
      isGoogleFormResponseCsv,
      analyzeGoogleFormCsv
    };
  }

  window.CsvImport = { create };
})();
