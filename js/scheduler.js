/**
 * ==========================================================================
 * SCHEDULER ENGINE: Thuật toán Tự động Phân bổ Lịch trực Công bằng
 * ==========================================================================
 * Hệ Thống Quản Lý & Xếp Lịch Trực Ban Tuyển Sinh HCM-UTE
 * Đóng gói trong IIFE thuần túy, không phụ thuộc thư viện ngoài.
 *
 * Tính năng lõi:
 * 1. Maximum Bipartite Matching (Đường tăng luồng DFS) cho ghép cặp tối ưu
 * 2. Phân bổ theo luật Ban Tuyển Sinh: Mỗi ca trực gồm đúng 1 Người Cũ + 1 Người Mới
 * 3. Luân phiên đa tuần (solveMultiWeekSchedule - 4 hoặc 5 tuần / trọn tháng) chống đói ca (Anti-Starvation)
 * 4. Tự động cân bằng tải (Fairness Balancing) theo số ca lũy kế
 * 5. Xử lý an toàn tuyệt đối toàn bộ trường hợp biên (Graceful Edge-Case Handling)
 */

(() => {
  'use strict';

  // Danh mục 10 ca trực hành chính chuẩn (Thứ 2 đến Thứ 6: Sáng 07:30-11:30 & Chiều 13:00-16:30)
  const SHIFTS = [
    { id: 'T2_S', dayKey: 'T2', dayName: 'Thứ 2', period: 'Sáng', time: '07:30 - 11:30' },
    { id: 'T2_C', dayKey: 'T2', dayName: 'Thứ 2', period: 'Chiều', time: '13:00 - 16:30' },
    { id: 'T3_S', dayKey: 'T3', dayName: 'Thứ 3', period: 'Sáng', time: '07:30 - 11:30' },
    { id: 'T3_C', dayKey: 'T3', dayName: 'Thứ 3', period: 'Chiều', time: '13:00 - 16:30' },
    { id: 'T4_S', dayKey: 'T4', dayName: 'Thứ 4', period: 'Sáng', time: '07:30 - 11:30' },
    { id: 'T4_C', dayKey: 'T4', dayName: 'Thứ 4', period: 'Chiều', time: '13:00 - 16:30' },
    { id: 'T5_S', dayKey: 'T5', dayName: 'Thứ 5', period: 'Sáng', time: '07:30 - 11:30' },
    { id: 'T5_C', dayKey: 'T5', dayName: 'Thứ 5', period: 'Chiều', time: '13:00 - 16:30' },
    { id: 'T6_S', dayKey: 'T6', dayName: 'Thứ 6', period: 'Sáng', time: '07:30 - 11:30' },
    { id: 'T6_C', dayKey: 'T6', dayName: 'Thứ 6', period: 'Chiều', time: '13:00 - 16:30' }
  ];

  // Từ điển tra cứu ca trực O(1) theo mã ID
  const SHIFT_MAP = SHIFTS.reduce((acc, shift) => {
    acc[shift.id] = shift;
    return acc;
  }, {});

  /**
   * Chuyển đổi mã ca trực thành tên hiển thị thân thiện tiếng Việt
   * @param {string|object} shiftOrId - Mã ca (vd: 'T2_S') hoặc object ca trực
   * @param {boolean} includeTime - Có hiển thị kèm khung giờ (vd: 07:30 - 11:30)
   * @returns {string} Tên ca trực (vd: "Thứ 2 - Sáng (07:30 - 11:30)")
   */
  function getShiftName(shiftOrId, includeTime = true) {
    if (!shiftOrId) return '';
    const shift = typeof shiftOrId === 'string' ? SHIFT_MAP[shiftOrId] : shiftOrId;
    if (!shift) return String(shiftOrId);
    if (shift.dayName && shift.period) {
      if (includeTime && shift.time) {
        return `${shift.dayName} - ${shift.period} (${shift.time})`;
      }
      return `${shift.dayName} - ${shift.period}`;
    }
    return String(shiftOrId);
  }

  /**
   * ==========================================================================
   * ƯU TIÊN NHÓM (groupPriority) — 'balance' | 'new' | 'old'
   * ==========================================================================
   * Một trục cấu hình ĐỘC LẬP với `schedulingMode`. Nó chỉ trả lời câu hỏi
   * "khi nhiều người cùng rảnh một ca thì ai được chọn trước", chứ không đổi
   * số người mỗi ca cũng không đổi cách ghép cặp.
   *
   * Ngữ nghĩa CHÍNH XÁC (áp dụng cho mọi ca mà bộ xếp được chọn tự do trong
   * một nhóm ứng viên trộn Cũ/Mới — tức chế độ "Không phân biệt Cũ/Mới" và
   * chế độ 1 người/ca; xem phần cuối về 'balanced' và 'random'):
   *
   *   1. CHỐNG ĐÓI CA LÀ LUẬT CAO NHẤT. Người chưa có ca nào trong cả chu kỳ
   *      luôn được chọn trước người đã có ≥ 1 ca, KỂ CẢ khi người đó thuộc
   *      nhóm KHÔNG được ưu tiên. Nhờ vậy "mọi người đăng ký đều có ≥ 1 ca
   *      khi ca rảnh cho phép" không bao giờ bị tùy chọn ưu tiên phá vỡ.
   *   2. Trong cùng một mức (cùng đã/chưa có ca), nhóm được ưu tiên đi trước
   *      — nhưng chỉ khi tổng ca hiện tại của người đó còn DƯỚI TRẦN ưu tiên
   *      `priorityLimit = floor(tổng chỗ trực / số người đăng ký) + 1`
   *      ("suất công bằng + 1"). Vượt trần thì người đó mất quyền đi trước và
   *      phải xếp hàng theo tổng ca như mọi người khác. Đây chính là câu
   *      "không ai trong nhóm ưu tiên nhận quá suất công bằng + 1 trước khi
   *      nhóm còn lại được dùng".
   *   3. Hết hai mức trên thì so: tổng ca lũy kế cả tháng → số ca trong tuần
   *      đang xếp → số ca rảnh đã đăng ký (người đăng ký ít ca được ưu tiên
   *      vì họ khó xếp hơn). Toàn bộ là so sánh số nguyên tiền định
   *      (deterministic): cùng đầu vào luôn ra cùng lịch.
   *
   * 'balance' (mặc định): bỏ hẳn bước 2 — mọi người được đối xử y hệt nhau nên
   *   số ca được chia đều nhất có thể, và vì thế tỉ lệ Cũ/Mới tự động tỉ lệ
   *   với quy mô mỗi nhóm (nhóm đông hơn nhận nhiều ca hơn theo đúng tỉ lệ).
   *   Thứ tự so sánh của 'balance' TRÙNG KHỚP với thuật toán trước đây
   *   (cờ chống đói ca chỉ là hàm đơn điệu của tổng ca), nên lịch các tháng cũ
   *   không đổi.
   *
   * KHÔNG áp dụng ở hai chế độ sau, và giao diện ẩn luôn ô chọn:
   *   - 'balanced' (2 người/ca = 1 Mới + 1 Cũ): mỗi ca ĐÃ cố định đúng 1 người
   *     mỗi nhóm nên tỉ lệ Cũ/Mới luôn là 50/50; ưu tiên nhóm không thể đổi
   *     được gì. Giữ nguyên quy tắc ghép cặp, đây là luật nghiệp vụ.
   *   - 'random': bản chất là chọn ngẫu nhiên, thêm ưu tiên thì không còn
   *     ngẫu nhiên nữa.
   */
  const GROUP_PRIORITY_VALUES = ['balance', 'new', 'old'];

  function normalizeGroupPriority(value) {
    return (value === 'new' || value === 'old') ? value : 'balance';
  }

  // Trọng số xếp hạng theo thứ tự TỪ VỰNG, gói trong một số thực duy nhất.
  // Mỗi bậc phải lớn hơn tổng giá trị tối đa của mọi bậc dưới nó.
  const W_STARVED = 1e9; // 1. chưa có ca nào trong chu kỳ -> đi trước
  const W_GROUP = 1e7;   // 2. thuộc nhóm ưu tiên và còn dưới trần -> đi trước
  const W_TOTAL = 5000;  // 3. tổng ca lũy kế cả tháng
  const W_WEEK = 1000;   // 4. số ca trong tuần đang xếp
  const W_ROLE = 200;    // 5. cân bằng vai trò (chỉ dùng khi groupPriority='balance')
  // 6. số ca rảnh đã đăng ký: trọng số 1

  /**
   * Dựng hàm tính điểm công bằng. Điểm càng NHỎ càng được chọn trước.
   * @param {string} groupPriority 'balance' | 'new' | 'old'
   * @param {number} priorityLimit Trần ưu tiên (suất công bằng + 1)
   * @returns {(cand: object, total: number, current: number, roleBias?: number) => number}
   */
  function makeFairnessScorer(groupPriority, priorityLimit) {
    const priority = normalizeGroupPriority(groupPriority);
    const limit = (Number.isFinite(priorityLimit) && priorityLimit > 0)
      ? priorityLimit
      : Infinity;
    return function score(cand, total, current, roleBias) {
      const starved = total === 0 ? 0 : 1;
      const role = cand && cand.role === 'old' ? 'old' : 'new';
      const favored = priority === 'balance' || (role === priority && total < limit);
      return (starved * W_STARVED)
        + (favored ? 0 : W_GROUP)
        + (total * W_TOTAL)
        + (current * W_WEEK)
        // Cân bằng vai trò chỉ có nghĩa khi KHÔNG ưu tiên nhóm nào; khi đã
        // chọn ưu tiên thì chính nó quyết định tỉ lệ Cũ/Mới.
        + (priority === 'balance' ? (roleBias || 0) * W_ROLE : 0)
        + ((cand && cand.availableShifts && cand.availableShifts.length) || 0);
    };
  }

  /**
   * Trần ưu tiên của một chu kỳ: suất công bằng (số chỗ trực / số người thật
   * sự có đăng ký) làm tròn xuống, cộng 1.
   */
  function computePriorityLimit(totalPlaces, students) {
    const eligible = (Array.isArray(students) ? students : [])
      .filter(s => s && (s.availableShifts || []).length > 0).length;
    if (eligible <= 0 || !(totalPlaces > 0)) return Infinity;
    return Math.floor(totalPlaces / eligible) + 1;
  }

  /**
   * ==========================================================================
   * BỘ GIẢI TỐI ƯU CẢ THÁNG: LUỒNG CỰC ĐẠI CHI PHÍ NHỎ NHẤT (min-cost max-flow)
   * ==========================================================================
   * Thay cho thuật toán greedy từng ca/từng tuần trước đây. Greedy chọn tốt
   * nhất TẠI MỖI BƯỚC nên có thể bỏ sót phương án tốt hơn của cả tháng; bộ giải
   * này mô hình hoá TRỌN THÁNG thành một mạng luồng và trả về nghiệm TỐI ƯU
   * CHỨNG MINH ĐƯỢC cho hàm mục tiêu dưới đây (định lý: thuật toán đường ngắn
   * nhất liên tiếp — successive shortest paths — cho luồng chi phí nhỏ nhất ở
   * MỌI giá trị luồng, nên nghiệm cuối là min-cost max-flow).
   *
   * MÔ HÌNH MẠNG (một mạng duy nhất cho cả N tuần của tháng):
   *
   *   nguồn ──(các cung đơn vị, chi phí LỒI tăng dần)──▶ [người i]
   *        ──(1 cung miễn phí + 1 cung phạt rất nặng)──▶ [người i × tuần w × ngày d]
   *        ─────────────────(sức chứa 1, miễn phí)────▶ [chỗ trực của ca]
   *        ─────────(sức chứa = số chỗ của ca)───────▶ đích
   *
   * - Nút "người × ngày" có 1 cung MIỄN PHÍ: đó chính là ràng buộc "một người
   *   không trực 2 ca cùng ngày". Cung thứ hai cùng ngày tồn tại nhưng mang
   *   phí W_FLOW_SAMEDAY lớn hơn MỌI tổng chi phí khả dĩ khác, nên chỉ được
   *   dùng khi đó là cách DUY NHẤT để lấp thêm một chỗ trực — đúng hành vi
   *   "buộc xếp trùng ngày và cảnh báo" của bản cũ, nhưng giờ chỉ xảy ra khi
   *   thật sự không tránh được.
   * - Chỗ trực mang vai trò: 2 người/ca kiểu "1 Mới + 1 Cũ" = một chỗ chỉ nhận
   *   Cũ + một chỗ chỉ nhận Mới; "Không phân biệt" = chỗ chung; 1 người/ca =
   *   một chỗ chung. Ca đã gán tay KHÔNG sinh chỗ nào (xem phần ô gán tay).
   *
   * HÀM MỤC TIÊU, theo đúng thứ tự ưu tiên (mã hoá bằng các bậc trọng số, mỗi
   * bậc lớn hơn tổng tối đa của mọi bậc dưới nó):
   *   0. Lấp được NHIỀU CHỖ TRỰC NHẤT  (đây là "max-flow", mục tiêu bậc nhất).
   *   1. Tránh trùng ngày              (W_FLOW_SAMEDAY).
   *   2. Chống đói ca: nhiều người có ≥ 1 ca nhất (W_FLOW_STARVED — ca ĐẦU
   *      TIÊN của bất kỳ ai luôn rẻ hơn ca thứ hai của bất kỳ ai).
   *   3. Ưu tiên nhóm trong trần "suất công bằng + 1" (W_FLOW_GROUP).
   *   4. Công bằng: chi phí LỒI (2t-1) cho ca thứ t của một người — tổng của
   *      nó đúng bằng Σ(số ca)², nên tối thiểu hoá nó chính là tối thiểu hoá
   *      độ lệch; khi ca rảnh cho phép thì chênh lệch max-min ≤ 1. Có cộng cả
   *      số ca đã gán tay (baseCounts) và số ca TRUNG BÌNH MỖI THÁNG của các
   *      tháng trước (historyCounts — công bằng liên tháng, chỉ dịch BẬC 4 này
   *      chứ không dịch bậc 2/bậc 3).
   *   5. Hoà điểm: thứ tự dựng cung cố định (theo thứ tự danh sách CTV, tuần
   *      tăng dần, ca theo thứ tự SHIFTS) + chỉ cải thiện khi NGẶT nhỏ hơn.
   *      Vì vậy cùng đầu vào luôn ra cùng một lịch (deterministic).
   *
   * Chế độ 'random' KHÔNG đi qua bộ giải này (phải thật sự ngẫu nhiên).
   */
  const W_FLOW_SAMEDAY = 1e12; // bậc 1: trùng ngày
  const W_FLOW_STARVED = 1e9;  // bậc 2: chống đói ca
  const W_FLOW_GROUP = 1e6;    // bậc 3: ưu tiên nhóm
  // bậc 4: công bằng lồi, trọng số 1 — (2t-1) ≤ ~160 với 80 chỗ trực.

  /**
   * Trần của "số ca trung bình mỗi tháng" được cộng vào bậc 4 (xem
   * normalizeHistoryBias). Bậc 4 phải luôn NHỎ HƠN bậc 3 (W_FLOW_GROUP = 1e6),
   * nên độ lệch liên tháng không bao giờ được phép lật ngược ưu tiên nhóm hay
   * chống đói ca dù kho lịch cũ có số liệu bất thường.
   */
  const MAX_FLOW_HISTORY_BIAS = 100;

  /**
   * Chuẩn hoá một giá trị lịch sử liên tháng: số thực KHÔNG ÂM, làm tròn 3 chữ
   * số thập phân (tiền định) và chặn trần. Giá trị âm bị bỏ vì chi phí cung
   * xuôi của mạng luồng phải ≥ 0 (Dijkstra + thế năng Johnson khởi tạo bằng 0).
   */
  function normalizeHistoryBias(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(MAX_FLOW_HISTORY_BIAS, Math.round(n * 1000) / 1000);
  }

  /**
   * Đơn vị chuẩn của công bằng LIÊN THÁNG: số ca trên 4 TUẦN.
   * Một tháng 5 tuần có nhiều chỗ trực hơn 25%, nên so trực tiếp "số ca tháng
   * trước" giữa một tháng 5 tuần và một tháng 4 tuần sẽ phạt oan tất cả những
   * người đã trực trong tháng dài.
   */
  const FAIRNESS_BASE_WEEKS = 4;

  /**
   * Số CHỖ CA MỞ của một tháng theo danh sách tuần của nó: số tuần × 10 ca,
   * TRỪ những ô bị đóng vì ngày nghỉ lễ. Mượn MonthCalendarHelper để chỉ có
   * MỘT nơi biết ngày nào đóng.
   * @param {Array<object>} weeks - calendarWeeks của tháng
   * @returns {number} 0 nếu không đọc được danh sách tuần
   */
  function countOpenShiftsInMonth(weeks) {
    if (!Array.isArray(weeks) || weeks.length === 0) return 0;
    if (!MonthCalendarHelper || typeof MonthCalendarHelper.countOpenShifts !== 'function') {
      return weeks.length * SHIFTS.length;
    }
    try {
      return MonthCalendarHelper.countOpenShifts(weeks, SHIFTS.length);
    } catch (e) {
      return weeks.length * SHIFTS.length;
    }
  }

  /**
   * Quy số ca của MỘT tháng đã lưu về đơn vị "ca / 4 tuần làm việc đầy".
   *
   * Mẫu số ĐÚNG là số CHỖ CA MỞ thật của tháng đó, không phải số tuần: 12/2026
   * có 5 tuần nhưng chỉ 48 ca mở (01/01 đóng 2 ca), không phải 50. Chia theo
   * tuần (×4/5 = 0.8) hạ số ca của cả nhóm đã trực tháng đó đi ~4% so với mức
   * đúng (×40/48), tức cho họ một lợi thế không có thật ở tháng sau — sai đúng
   * cái mục đích mà phép quy đổi này tồn tại để sửa.
   *
   * Thiếu `openShiftCount` (dữ liệu cũ, bản lưu không mang lịch tuần) thì lùi
   * về hệ số theo tuần — hành vi cũ, không làm hỏng luồng nào.
   * Dùng TRƯỚC khi nhân trọng số lịch sử (xem buildHistoricalShiftCounts
   * trong js/admin.js). Tháng 4 tuần không có ngày lễ giữ nguyên hệ số 1.
   * @param {object} counts - { [studentId]: số ca thật trong tháng đó }
   * @param {number} weekCount - số tuần THẬT của tháng đó (schedule.weeks.length)
   * @param {number} [openShiftCount] - số chỗ ca MỞ thật (countOpenShiftsInMonth)
   * @returns {object} bản đồ mới đã quy đổi, làm tròn 3 chữ số thập phân
   */
  function normalizeMonthCountsPerFourWeeks(counts, weekCount, openShiftCount) {
    const out = {};
    if (!counts || typeof counts !== 'object') return out;
    const weeks = parseInt(weekCount, 10);
    const open = parseInt(openShiftCount, 10);
    let factor = 1;
    if (Number.isFinite(open) && open > 0) {
      factor = (FAIRNESS_BASE_WEEKS * SHIFTS.length) / open;
    } else if (Number.isFinite(weeks) && weeks > 0) {
      factor = FAIRNESS_BASE_WEEKS / weeks;
    }
    Object.keys(counts).forEach(id => {
      const raw = counts[id];
      // CHỈ nhận số (hoặc chuỗi số, vì dữ liệu đi qua JSON). null/''/true đều
      // bị Number() biến thành 0/1 — nhận chúng là bịa ra một con số lịch sử.
      if (typeof raw !== 'number' && typeof raw !== 'string') return;
      if (typeof raw === 'string' && raw.trim() === '') return;
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      out[id] = Math.round(n * factor * 1000) / 1000;
    });
    return out;
  }

  /**
   * ==========================================================================
   * GIẢM CHẤN CÔNG BẰNG LIÊN THÁNG (một tháng chỉ bù được một phần)
   * ==========================================================================
   * Trần của ĐỘ LỆCH lịch sử, tính theo phần của suất chia đều:
   *   limit = HISTORY_BIAS_SHARE_RATIO × (tổng chỗ trực / số CTV đã đăng ký)
   *
   * Vì sao phải có trần: chi phí bậc 4 là 2(t + b) − 1, nên nghiệm tối ưu cân
   * bằng CHI PHÍ BIÊN giữa mọi người, tức là t_i + b_i ≈ hằng số. Suy ra
   *   t_i ≈ (tổng chỗ / số người) − (b_i − trung bình b)
   * Nói cách khác: độ lệch lịch sử ĐƯỢC TRỪ THẲNG vào số ca tháng này, một ca
   * lịch sử đổi một ca hiện tại. Không chặn thì một tháng bất thường (ai đó
   * trực 20 ca còn người khác 5 ca) sẽ bị bù HẾT trong đúng một tháng và người
   * đó gần như mất trắng ca — đổi một bất công thành một bất công ngược lại.
   * Chặn ở 0.3 suất chia đều thì mỗi tháng chỉ dịch tối đa ±30% suất, phần dư
   * tự chảy sang tháng sau (lịch sử tháng sau vẫn còn lệch).
   */
  const HISTORY_BIAS_SHARE_RATIO = 0.3;

  /**
   * Phần đuôi CỐ ĐỊNH của cảnh báo "còn người chưa có ca trong tuần".
   * Dùng chung một chuỗi để markClosedShifts tìm và viết lại được đúng cảnh
   * báo đó sau khi đóng ô ngày lễ (nếu không, câu chữ và summary lệch nhau).
   */
  const UNASSIGNED_WEEK_WARNING_MARK = 'CTV chưa được xếp ca nào trong tuần này.';

  /** Làm tròn 3 chữ số thập phân — mọi phép tính lịch sử đều tiền định. */
  function round3(value) {
    return Math.round(value * 1000) / 1000;
  }

  /**
   * Giảm chấn bản đồ lịch sử liên tháng trước khi nó vào chi phí bậc 4.
   *
   * Các bước (tiền định hoàn toàn, không phụ thuộc thứ tự khoá của object):
   *   1. Chuẩn hoá từng giá trị (normalizeHistoryBias: ≥ 0, chặn trần, 3 số lẻ).
   *   2. Lấy ĐỘ LỆCH so với trung bình nhóm — chỉ độ lệch mới có ý nghĩa, cộng
   *      cùng một hằng số cho mọi người không đổi nghiệm (xem công thức trên).
   *   3. CHẶN độ lệch ở ±limit.
   *   4. Dời về trung bình 0 rồi CO LẠI nếu cần, để bảo đảm điều kiện thật sự
   *      cần: |b_i − trung bình b| ≤ limit. Bước 3 một mình chưa đủ — chặn xong
   *      thì trung bình bị lệch đi, và chính (b_i − trung bình b) mới là phần
   *      bị trừ vào số ca.
   *   5. Dời lên +limit để mọi giá trị ≥ 0 (chi phí cung luồng phải ≥ 0). Dời
   *      cùng một hằng số cho mọi người nên không đổi nghiệm.
   *
   * Không ai có lịch sử, hoặc mọi người cùng mức -> trả về bản đồ TOÀN 0, tức
   * là chạy y hệt như khi tắt tính năng.
   *
   * @param {Object} rawCounts  { [studentId]: số ca trung bình mỗi tháng }
   * @param {string[]} studentIds Danh sách CTV của tháng đang xếp (thứ tự cố định)
   * @param {number} totalSeats Tổng số chỗ trực auto của cả chu kỳ
   * @returns {Object} { [studentId]: độ lệch đã giảm chấn, ≥ 0 }
   */
  function dampenHistoryBias(rawCounts, studentIds, totalSeats) {
    const ids = Array.isArray(studentIds) ? studentIds.filter(Boolean) : [];
    const result = {};
    if (ids.length === 0) return result;
    ids.forEach(id => { result[id] = 0; });

    const source = (rawCounts && typeof rawCounts === 'object') ? rawCounts : {};
    const raw = ids.map(id => normalizeHistoryBias(source[id]));

    const seats = Number(totalSeats);
    const fairShare = (Number.isFinite(seats) && seats > 0) ? seats / ids.length : 0;
    // Trần không bao giờ được để 2 × limit vượt trần chuẩn hoá, nếu không
    // normalizeHistoryBias ở bước dựng cung sẽ cắt mất một phần độ lệch.
    const limit = Math.min(
      MAX_FLOW_HISTORY_BIAS / 2,
      round3(HISTORY_BIAS_SHARE_RATIO * fairShare)
    );
    if (!(limit > 0)) return result;

    const mean = raw.reduce((sum, v) => sum + v, 0) / ids.length;
    const clamped = raw.map(v => Math.max(-limit, Math.min(limit, v - mean)));
    const clampedMean = clamped.reduce((sum, v) => sum + v, 0) / ids.length;
    const centered = clamped.map(v => v - clampedMean);
    const peak = centered.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    if (!(peak > 0)) return result; // cùng mức lịch sử -> không có gì để dịch
    const scale = peak > limit ? limit / peak : 1;

    ids.forEach((id, i) => {
      // +limit để không âm; độ lệch thực tế vẫn là centered[i] × scale.
      result[id] = round3(centered[i] * scale + limit);
    });
    return result;
  }

  /** Mạng luồng chi phí nhỏ nhất, danh sách kề theo thứ tự chèn (deterministic). */
  function FlowNetwork(numNodes) {
    this.n = numNodes;
    this.adj = Array.from({ length: numNodes }, () => []);
    this.to = [];
    this.cap = [];
    this.cost = [];
  }

  FlowNetwork.prototype.addEdge = function addEdge(u, v, cap, cost) {
    const idx = this.to.length;
    this.to.push(v); this.cap.push(cap); this.cost.push(cost);
    this.to.push(u); this.cap.push(0); this.cost.push(-cost);
    this.adj[u].push(idx);
    this.adj[v].push(idx + 1);
    return idx;
  };

  /**
   * Successive Shortest Paths + thế năng Johnson (Dijkstra có hàng đợi ưu tiên).
   * Mọi chi phí cung xuôi đều ≥ 0 nên thế năng ban đầu = 0, không cần Bellman-Ford.
   * @returns {{flow: number, cost: number}}
   */
  FlowNetwork.prototype.minCostMaxFlow = function minCostMaxFlow(source, sink) {
    const n = this.n;
    const pot = new Float64Array(n);
    const dist = new Float64Array(n);
    const prevEdge = new Int32Array(n);
    const done = new Uint8Array(n);
    let totalFlow = 0;
    let totalCost = 0;

    for (;;) {
      dist.fill(Infinity);
      prevEdge.fill(-1);
      done.fill(0);
      dist[source] = 0;
      // Hàng đợi ưu tiên nhị phân; hoà điểm theo chỉ số nút -> tiền định.
      const heap = [[0, source]];
      const push = (d, v) => {
        heap.push([d, v]);
        let i = heap.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heap[p][0] < heap[i][0]
            || (heap[p][0] === heap[i][0] && heap[p][1] <= heap[i][1])) break;
          const tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp;
          i = p;
        }
      };
      const pop = () => {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length > 0) {
          heap[0] = last;
          let i = 0;
          for (;;) {
            const l = 2 * i + 1;
            const r = l + 1;
            let m = i;
            if (l < heap.length && (heap[l][0] < heap[m][0]
              || (heap[l][0] === heap[m][0] && heap[l][1] < heap[m][1]))) m = l;
            if (r < heap.length && (heap[r][0] < heap[m][0]
              || (heap[r][0] === heap[m][0] && heap[r][1] < heap[m][1]))) m = r;
            if (m === i) break;
            const tmp = heap[m]; heap[m] = heap[i]; heap[i] = tmp;
            i = m;
          }
        }
        return top;
      };

      while (heap.length > 0) {
        const [d, u] = pop();
        if (done[u]) continue;
        done[u] = 1;
        const arcs = this.adj[u];
        for (let k = 0; k < arcs.length; k++) {
          const e = arcs[k];
          if (this.cap[e] <= 0) continue;
          const v = this.to[e];
          if (done[v]) continue;
          const nd = d + this.cost[e] + pot[u] - pot[v];
          if (nd < dist[v]) {
            dist[v] = nd;
            prevEdge[v] = e;
            push(nd, v);
          }
        }
      }

      if (!(dist[sink] < Infinity)) break;
      for (let i = 0; i < n; i++) {
        if (dist[i] < Infinity) pot[i] += dist[i];
      }

      let bottleneck = Infinity;
      for (let v = sink; v !== source;) {
        const e = prevEdge[v];
        if (this.cap[e] < bottleneck) bottleneck = this.cap[e];
        v = this.to[e ^ 1];
      }
      for (let v = sink; v !== source;) {
        const e = prevEdge[v];
        this.cap[e] -= bottleneck;
        this.cap[e ^ 1] += bottleneck;
        totalCost += bottleneck * this.cost[e];
        v = this.to[e ^ 1];
      }
      totalFlow += bottleneck;
    }

    return { flow: totalFlow, cost: totalCost };
  };

  /**
   * Chi phí của ca thứ `t` (tính cả ca lũy kế trước đó) của một người.
   * Phải KHÔNG GIẢM theo t để mạng luồng dùng đúng thứ tự các cung đơn vị
   * (tính lồi là điều kiện để successive shortest paths cho nghiệm tối ưu).
   */
  function flowUnitCost(role, t, groupPriority, priorityLimit, historyBias) {
    const starved = t > 1 ? W_FLOW_STARVED : 0;
    const favored = groupPriority === 'balance'
      || (role === groupPriority && t <= priorityLimit);
    // `historyBias` (số ca trung bình mỗi tháng của các tháng trước) CHỈ dịch
    // bậc 4. Nó KHÔNG được cộng vào `t`, vì `t` còn quyết định hai bậc trên:
    // cờ chống đói ca (t > 1) và trần ưu tiên nhóm (t <= priorityLimit). Trộn
    // lịch sử vào `t` sẽ khiến người có lịch sử dày bị coi như "đã có ca" ngay
    // từ ca đầu tiên của tháng này, phá cả chống đói ca lẫn chế độ
    // 'new-first' (trần ưu tiên = 1).
    return starved + (favored ? 0 : W_FLOW_GROUP)
      + (2 * (t + (historyBias || 0)) - 1);
  }

  const FLOW_DAY_KEYS = ['T2', 'T3', 'T4', 'T5', 'T6'];

  /**
   * Dựng và giải mạng luồng cho cả chu kỳ, rồi trả về "bản kế hoạch" mà các
   * hàm xếp ca bên dưới đọc thay cho vòng lặp greedy.
   *
   * @param {object} spec
   *   students        {Array} đã normalize
   *   numWeeks        {number}
   *   availForWeek    {(student, week) => string[]} ca rảnh của đúng tuần
   *   seatsFor        {(week, shiftId) => Array<{role: 'old'|'new'|null, cap: number}>}
   *   blockedDays     {{[week]: {[studentId]: string[]}}} ngày đã bị ca gán tay chiếm
   *   baseCounts      {{[studentId]: number}} ca đã có trước trong CHÍNH tháng
   *                   này (ô đã gán tay)
   *   historyCounts   {{[studentId]: number}} số ca TRUNG BÌNH MỖI THÁNG của
   *                   các tháng trước (công bằng liên tháng, chỉ dịch bậc 4)
   *   groupPriority   'balance' | 'new' | 'old'
   *   priorityLimit   {number}
   *   perPersonCap    {(student) => number} trần số ca cả chu kỳ của một người
   * @returns {{byWeek: object, sameDay: Set<string>, flow: number, cost: number}}
   *   byWeek[week][shiftId] = { old, new, generic: [] }
   *   sameDay chứa `${week}|${shiftId}|${studentId}` của các ca BUỘC trùng ngày.
   */
  function solveFlowPlan(spec) {
    const students = spec.students || [];
    const numWeeks = Math.max(1, spec.numWeeks || 1);
    const byWeek = {};
    const sameDay = new Set();
    for (let w = 1; w <= numWeeks; w++) byWeek[w] = {};
    if (students.length === 0) return { byWeek, sameDay, flow: 0, cost: 0 };

    const groupPriority = normalizeGroupPriority(spec.groupPriority);
    const priorityLimit = (Number.isFinite(spec.priorityLimit) && spec.priorityLimit > 0)
      ? spec.priorityLimit
      : Infinity;

    // --- 1. Liệt kê chỗ trực của từng ca trong từng tuần -------------------
    const seatList = []; // { week, shiftId, role, cap, node }
    for (let w = 1; w <= numWeeks; w++) {
      SHIFTS.forEach(shift => {
        const seats = spec.seatsFor(w, shift.id) || [];
        seats.forEach(seat => {
          seatList.push({
            week: w,
            shiftId: shift.id,
            dayKey: shift.dayKey,
            role: seat.role || null,
            cap: seat.cap || 1,
            node: -1
          });
        });
      });
    }
    if (seatList.length === 0) return { byWeek, sameDay, flow: 0, cost: 0 };

    // --- 2. Ca rảnh theo tuần + các chỗ mà mỗi người đủ điều kiện ----------
    const availByWeek = students.map(s => {
      const perWeek = [];
      for (let w = 1; w <= numWeeks; w++) {
        perWeek.push(new Set(spec.availForWeek(s, w) || []));
      }
      return perWeek;
    });
    const blocked = spec.blockedDays || {};
    const eligibleSeats = students.map((s, i) => {
      const role = s.role === 'old' ? 'old' : 'new';
      return seatList.map((seat, seatIdx) => {
        if (seat.role && seat.role !== role) return -1;
        if (!availByWeek[i][seat.week - 1].has(seat.shiftId)) return -1;
        const blockedList = (blocked[seat.week] || {})[s.id];
        if (Array.isArray(blockedList) && blockedList.includes(seat.dayKey)) return -1;
        return seatIdx;
      }).filter(idx => idx >= 0);
    });

    // --- 3. Dựng mạng ------------------------------------------------------
    // Chỉ tạo nút cho những người/ngày thật sự có chỗ trực khả dĩ.
    let nodeCount = 2; // 0 = nguồn, 1 = đích
    const SOURCE = 0;
    const SINK = 1;
    const personNode = [];
    const dayNode = []; // dayNode[i][week-1][dayIdx]
    students.forEach((s, i) => {
      if (eligibleSeats[i].length === 0) {
        personNode.push(-1);
        dayNode.push(null);
        return;
      }
      personNode.push(nodeCount++);
      const perWeek = [];
      for (let w = 1; w <= numWeeks; w++) perWeek.push(FLOW_DAY_KEYS.map(() => -1));
      dayNode.push(perWeek);
      eligibleSeats[i].forEach(seatIdx => {
        const seat = seatList[seatIdx];
        const dayIdx = FLOW_DAY_KEYS.indexOf(seat.dayKey);
        if (dayIdx < 0) return;
        if (perWeek[seat.week - 1][dayIdx] === -1) {
          perWeek[seat.week - 1][dayIdx] = nodeCount++;
        }
      });
    });
    seatList.forEach(seat => { seat.node = nodeCount++; });

    const net = new FlowNetwork(nodeCount);
    const personUnitEdges = []; // personUnitEdges[i] = [edgeIdx...] theo thứ tự ca 1,2,3...
    const baseCounts = spec.baseCounts || {};
    const historyCounts = spec.historyCounts || {};
    students.forEach((s, i) => {
      personUnitEdges.push([]);
      if (personNode[i] === -1) return;
      const role = s.role === 'old' ? 'old' : 'new';
      const hardCap = spec.perPersonCap ? spec.perPersonCap(s) : Infinity;
      const maxUnits = Math.min(eligibleSeats[i].length, hardCap);
      const base = baseCounts[s.id] || 0;
      const historyBias = normalizeHistoryBias(historyCounts[s.id]);
      for (let k = 1; k <= maxUnits; k++) {
        personUnitEdges[i].push(net.addEdge(
          SOURCE, personNode[i], 1,
          flowUnitCost(role, base + k, groupPriority, priorityLimit, historyBias)
        ));
      }
    });

    // Cung "người -> người×ngày": một suất miễn phí (không trùng ngày) và một
    // suất phạt rất nặng (buộc trùng ngày, chỉ dùng khi không còn cách khác).
    const dayPenaltyEdge = {}; // `${i}|${w}|${dayIdx}` -> edgeIdx của cung bị phạt
    students.forEach((s, i) => {
      if (personNode[i] === -1) return;
      for (let w = 1; w <= numWeeks; w++) {
        FLOW_DAY_KEYS.forEach((_, dayIdx) => {
          const node = dayNode[i][w - 1][dayIdx];
          if (node === -1) return;
          net.addEdge(personNode[i], node, 1, 0);
          dayPenaltyEdge[`${i}|${w}|${dayIdx}`] = net.addEdge(
            personNode[i], node, 1, W_FLOW_SAMEDAY
          );
        });
      }
    });

    // Cung "người×ngày -> chỗ trực" và "chỗ trực -> đích".
    const seatInEdges = seatList.map(() => []); // { edge, studentIdx }
    students.forEach((s, i) => {
      if (personNode[i] === -1) return;
      eligibleSeats[i].forEach(seatIdx => {
        const seat = seatList[seatIdx];
        const dayIdx = FLOW_DAY_KEYS.indexOf(seat.dayKey);
        if (dayIdx < 0) return;
        const node = dayNode[i][seat.week - 1][dayIdx];
        if (node === -1) return;
        const edge = net.addEdge(node, seat.node, 1, 0);
        seatInEdges[seatIdx].push({ edge, studentIdx: i });
      });
    });
    seatList.forEach(seat => { net.addEdge(seat.node, SINK, seat.cap, 0); });

    // --- 4. Giải -----------------------------------------------------------
    const flowResult = net.minCostMaxFlow(SOURCE, SINK);

    // --- 5. Đọc nghiệm -----------------------------------------------------
    const slotOf = (week, shiftId) => {
      if (!byWeek[week][shiftId]) {
        byWeek[week][shiftId] = { old: null, new: null, generic: [] };
      }
      return byWeek[week][shiftId];
    };
    seatList.forEach((seat, seatIdx) => {
      seatInEdges[seatIdx].forEach(({ edge, studentIdx }) => {
        // Cung xuôi có sức chứa 1; đã dùng thì cap còn 0.
        if (net.cap[edge] > 0) return;
        // Bản kế hoạch chỉ lưu MÃ ĐỊNH DANH, không lưu object sinh viên: mỗi
        // tuần sẽ tự tra lại trong danh sách CTV đã chuẩn hoá của chính nó, nên
        // object nằm trong bảng phân công vẫn là object của đúng tuần đó.
        const id = students[studentIdx].id;
        const target = slotOf(seat.week, seat.shiftId);
        if (seat.role === 'old') target.old = id;
        else if (seat.role === 'new') target.new = id;
        else target.generic.push(id);
      });
    });
    // Ca nào BUỘC trùng ngày thì ghi lại để cảnh báo đúng như bản cũ.
    Object.entries(dayPenaltyEdge).forEach(([key, edge]) => {
      if (net.cap[edge] > 0) return;
      const [iStr, wStr, dayStr] = key.split('|');
      const student = students[Number(iStr)];
      const week = Number(wStr);
      const dayKey = FLOW_DAY_KEYS[Number(dayStr)];
      // Chỉ cảnh báo MỘT lần cho mỗi lần buộc trùng ngày: gắn cờ vào ca muộn
      // hơn trong ngày (đúng như bản greedy — ca thứ hai mới là ca bị buộc).
      const hits = SHIFTS.filter(sh => {
        if (sh.dayKey !== dayKey) return false;
        const slot = byWeek[week][sh.id];
        return !!slot && (slot.old === student.id || slot.new === student.id
          || slot.generic.indexOf(student.id) >= 0);
      });
      if (hits.length > 0) {
        sameDay.add(`${week}|${hits[hits.length - 1].id}|${student.id}`);
      }
    });

    return { byWeek, sameDay, flow: flowResult.flow, cost: flowResult.cost };
  }

  /**
   * Chế độ 'random' là chế độ DUY NHẤT không đi qua bộ giải luồng.
   * `options.useFlow === false` giữ lại đường greedy cũ — CHỈ dùng để bộ kiểm
   * thử đối chiếu "greedy cũ vs luồng mới"; giao diện không bao giờ truyền nó.
   */
  function flowApplies(options) {
    if (options && options.useFlow === false) return false;
    return !(options && options.schedulingMode === 'random');
  }

  /**
   * Dựng bản kế hoạch tối ưu cho cả chu kỳ từ options của bộ xếp ca.
   * Dịch chế độ xếp lịch sang cấu hình "chỗ trực" của mạng luồng.
   */
  function buildCycleFlowPlan(safeStudents, numWeeks, options, extra) {
    const opt = options || {};
    const info = extra || {};
    const cap = opt.peoplePerShift === 1 ? 1 : 2;
    const genericMode = !!(opt.anyRole || opt.schedulingMode === 'any-role'
      || opt.schedulingMode === 'new-first');
    const newFirst = cap === 1 && opt.schedulingMode === 'new-first';
    const thirdSet = new Set(Array.isArray(opt.thirdShifts) ? opt.thirdShifts : []);
    const fixedSlots = info.fixedSlots || new Set();

    const seatsFor = (week, shiftId) => {
      if (fixedSlots.has(`${week}:${shiftId}`)) return [];
      if (genericMode) return [{ role: null, cap }];
      if (cap === 1) {
        // Ca đặc biệt 3 người ở mức nền 1: auto chỉ xếp 1 Cũ + 1 Mới, người
        // thứ 3 do admin gán tay (giữ đúng hành vi cũ).
        return thirdSet.has(shiftId)
          ? [{ role: 'old', cap: 1 }, { role: 'new', cap: 1 }]
          : [{ role: null, cap: 1 }];
      }
      // 2 người/ca kiểu "1 Mới + 1 Cũ" (kể cả ca đặc biệt 3 người).
      return [{ role: 'old', cap: 1 }, { role: 'new', cap: 1 }];
    };

    // 'new-first' = luật ưu tiên riêng: mỗi người Mới ĐÚNG 1 ca trong cả chu
    // kỳ (trần số ca = 1) và được chọn trước người Cũ (ưu tiên nhóm 'new' với
    // trần 1). Mạng luồng tái hiện đúng kết quả của bước ghép cặp cực đại cũ,
    // nhưng tối ưu cho CẢ THÁNG thay vì từng tuần.
    return solveFlowPlan({
      students: safeStudents,
      numWeeks,
      availForWeek: info.availForWeek
        || ((student, week) => getAvailableShiftsForWeek(student, week)),
      seatsFor,
      blockedDays: info.blockedDays || {},
      baseCounts: info.baseCounts || {},
      historyCounts: info.historyCounts || {},
      groupPriority: newFirst ? 'new' : opt.groupPriority,
      priorityLimit: newFirst ? 1 : opt.priorityLimit,
      perPersonCap: newFirst
        ? (student => (student.role === 'new' ? 1 : Infinity))
        : null
    });
  }

  /** Cắt bản kế hoạch cả chu kỳ xuống đúng một tuần, dạng mà các hàm xếp đọc. */
  function narrowFlowPlanToWeek(plan, week) {
    const result = { old: {}, new: {}, generic: {}, sameDay: new Set() };
    if (!plan) return result;
    Object.entries((plan.byWeek && plan.byWeek[week]) || {}).forEach(([shiftId, slot]) => {
      if (slot.old) result.old[shiftId] = slot.old;
      if (slot.new) result.new[shiftId] = slot.new;
      if (slot.generic && slot.generic.length > 0) result.generic[shiftId] = slot.generic;
    });
    (plan.sameDay || new Set()).forEach(key => {
      const parts = String(key).split('|');
      if (Number(parts[0]) === week) result.sameDay.add(`${parts[1]}|${parts[2]}`);
    });
    return result;
  }

  /**
   * Maximum Bipartite Matching bằng đường tăng luồng DFS (Augmenting Path)
   * Ghép cặp cực đại giữa tập sinh viên ưu tiên và tập ca trực khả dụng.
   * Xử lý an toàn:
   * - Tập ứng viên rỗng hoặc tập ca rỗng.
   * - Ứng viên không có ca rảnh hoặc ca không hợp lệ.
   * - Ứng viên đã có ca trong currentMatches tránh bị gán lặp (double-booking).
   */
  function maxBipartiteMatch(candidates, shiftIds, currentMatches = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0 || !Array.isArray(shiftIds) || shiftIds.length === 0) {
      return { ...(currentMatches || {}) };
    }

    const match = { ...(currentMatches || {}) }; // shiftId -> candId
    const candMap = new Map();
    candidates.forEach(c => {
      if (c && c.id) candMap.set(c.id, c);
    });

    const validShiftSet = new Set(shiftIds);

    function dfs(cand, visited) {
      if (!cand || !cand.id) return false;
      const avail = cand.availableShifts || [];
      for (const shiftId of avail) {
        if (!validShiftSet.has(shiftId) || visited.has(shiftId)) continue;
        visited.add(shiftId);

        const currentOccupantId = match[shiftId];
        // Nếu ca chưa có ai nhận HOẶC người đang giữ ca có thể tìm được ca rảnh khác
        if (!currentOccupantId || (candMap.has(currentOccupantId) && dfs(candMap.get(currentOccupantId), visited))) {
          match[shiftId] = cand.id;
          return true;
        }
      }
      return false;
    }

    const assignedCands = new Set(Object.values(match));
    for (const cand of candidates) {
      if (!cand || !cand.id || assignedCands.has(cand.id)) continue;
      if (dfs(cand, new Set())) {
        assignedCands.add(cand.id);
      }
    }

    return match;
  }

  /**
   * Phân bổ ca cho một nhóm thành viên (Người cũ hoặc Người mới)
   * Tích hợp:
   * 1. Bipartite Matching cho các sinh viên ưu tiên (ít ca nhất).
   * 2. Greedy Heuristic đa trọng số (Fairness + Minimum Remaining Values MRV).
   * 3. Augmenting Swaps tối ưu hoán đổi chống đói ca.
   */
  function scheduleGroupShifts(members, roleName, priorityStudentIds = [], historicalCounts = {}, shiftIdsOverride, plan) {
    const safeMembers = Array.isArray(members) ? members.filter(Boolean) : [];
    const roleLabel = roleName === 'old' ? 'Người Cũ' : 'Người Mới';
    const shiftIds = (Array.isArray(shiftIdsOverride) && shiftIdsOverride.length > 0)
      ? shiftIdsOverride.slice()
      : SHIFTS.map(s => s.id);

    const result = {
      assignments: {}, // shiftId -> Student
      counts: {},      // studentId -> number of assigned shifts in this week
      unassigned: [],  // ca trống của nhóm
      warnings: []
    };

    // Kiểm tra trường hợp nhóm rỗng
    if (safeMembers.length === 0) {
      shiftIds.forEach(id => result.unassigned.push(id));
      result.warnings.push(`Không có thành viên nào thuộc nhóm ${roleLabel}.`);
      return result;
    }

    // Khởi tạo bộ đếm
    safeMembers.forEach(m => {
      if (m && m.id) {
        result.counts[m.id] = 0;
      }
    });

    // Bản đồ ca rảnh
    const memberAvailMap = new Map();
    safeMembers.forEach(m => {
      if (m && m.id) {
        memberAvailMap.set(m.id, new Set(m.availableShifts || []));
      }
    });

    const safePriorityIds = Array.isArray(priorityStudentIds) ? priorityStudentIds : [];
    const safeHistCounts = historicalCounts || {};

    // Kiểm tra nếu tất cả thành viên đều không đăng ký ca rảnh nào
    const totalAvailCount = safeMembers.reduce((sum, m) => sum + (m.availableShifts?.length || 0), 0);
    if (totalAvailCount === 0) {
      shiftIds.forEach(id => result.unassigned.push(id));
      result.warnings.push(`Tất cả thành viên nhóm ${roleLabel} đều chưa đăng ký ca rảnh nào.`);
      return result;
    }

    // BƯỚC 0: Nếu bộ giải luồng cả tháng đã cho sẵn phương án TỐI ƯU thì chỉ
    // việc đọc lại — không chạy greedy nữa. Mọi cảnh báo/thống kê bên dưới vẫn
    // giữ nguyên định dạng cũ.
    if (plan && plan.assignments) {
      const planned = plan.assignments;
      const sameDaySet = plan.sameDay || new Set();
      const byId = new Map(safeMembers.filter(m => m && m.id).map(m => [m.id, m]));
      SHIFTS.filter(s => shiftIds.includes(s.id)).forEach(shift => {
        const student = byId.get(planned[shift.id]) || null;
        if (!student) {
          result.unassigned.push(shift.id);
          return;
        }
        result.assignments[shift.id] = student;
        result.counts[student.id] = (result.counts[student.id] || 0) + 1;
        if (sameDaySet.has(`${shift.id}|${student.id}`)) {
          const siblingId = shift.id.endsWith('_S') ? `${shift.dayKey}_C` : `${shift.dayKey}_S`;
          result.warnings.push(
            `Ca ${shift.id}: không còn ứng viên nào rảnh khác — buộc phải xếp `
            + `${student.fullName || student.id} dù đã có ca ${siblingId} cùng ngày `
            + '(trùng ngày). Hãy thêm CTV hoặc cập nhật ca rảnh.');
        }
      });
      if (result.unassigned.length > 0 && safeMembers.length > 0) {
        result.warnings.push(`Có ${result.unassigned.length} ca trực chưa tìm được ${roleLabel} phù hợp (${result.unassigned.join(', ')}).`);
      }
      return result;
    }

    // BƯỚC 1: Nếu có danh sách ưu tiên, ghép trước bằng Bipartite Matching
    if (safePriorityIds.length > 0) {
      const priorityMembers = safeMembers
        .filter(m => m && m.id && safePriorityIds.includes(m.id))
        .sort((a, b) => ((safeHistCounts[a.id] || 0) - (safeHistCounts[b.id] || 0)));

      if (priorityMembers.length > 0) {
        const priorityMatches = maxBipartiteMatch(priorityMembers, shiftIds, result.assignments);
        for (const [sId, candId] of Object.entries(priorityMatches)) {
          if (!result.assignments[sId]) {
            const student = safeMembers.find(m => m && m.id === candId);
            if (student) {
              result.assignments[sId] = student;
              result.counts[student.id] = (result.counts[student.id] || 0) + 1;
            }
          }
        }
      }
    }

    // BƯỚC 2: Phân bổ các ca còn lại bằng Greedy Heuristic (MRV + Fairness lũy kế)
    const remainingShifts = SHIFTS.filter(s => shiftIds.includes(s.id) && !result.assignments[s.id]);

    const shiftCandidates = {};
    remainingShifts.forEach(shift => {
      shiftCandidates[shift.id] = safeMembers.filter(m => {
        const set = memberAvailMap.get(m.id);
        return set && set.has(shift.id);
      });
    });

    // Sắp xếp ca khó trước (MRV: ca có ít ứng viên rảnh nhất giải quyết trước)
    const sortedShifts = [...remainingShifts].sort((a, b) => {
      return (shiftCandidates[a.id]?.length || 0) - (shiftCandidates[b.id]?.length || 0);
    });

    for (const shift of sortedShifts) {
      const candidates = shiftCandidates[shift.id] || [];
      if (candidates.length === 0) {
        result.unassigned.push(shift.id);
        continue;
      }

      let bestCandidate = null;
      let minScore = Infinity;
      let fallbackCandidate = null;
      let fallbackScore = Infinity;

      // Ca đối lưu trong cùng ngày (Sáng <-> Chiều)
      const siblingShiftId = shift.id.endsWith('_S')
        ? `${shift.dayKey}_C`
        : `${shift.dayKey}_S`;

      for (const cand of candidates) {
        const currentCount = result.counts[cand.id] || 0;
        const histCount = safeHistCounts[cand.id] || 0;
        const totalSoFar = histCount + currentCount;
        const alreadySameDay = result.assignments[siblingShiftId]?.id === cand.id;

        // Trọng số tối ưu hoá (KHÔNG còn trộn phạt trùng ngày vào đây):
        // 1. Tổng số ca lũy kế cả tháng (5000) - bảo đảm cân bằng tổng
        // 2. Số ca trong tuần hiện tại (1000) - chia đều trong tuần
        // 3. Số ca rảnh của ứng viên (1) - tie-breaker
        const score = (totalSoFar * 5000) + (currentCount * 1000) + (cand.availableShifts?.length || 0);

        // ⚠️ RÀNG BUỘC CỨNG: một người không thể trực CẢ 2 ca (sáng + chiều)
        // trong cùng một ngày. Trước đây trùng ngày chỉ là phạt 400 điểm, nhỏ
        // hơn nhiều so với currentCount*1000, nên hành vi LUÔN thắng ->
        // đã xảy ra tình huống 1 Tập Sự phải trực 10 ca/tuần
        // (T2_S+T2_C, T3_S+T3_C, ... T6_S+T6_C) mà KHÔNG có cảnh báo.
        // Nay: ưu tiên tuyệt đối người CHƯA trực trong ngày; chỉ dùng
        // người đã trực khi thực sự không còn lựa chọn nào khác.
        if (!alreadySameDay) {
          if (score < minScore) {
            minScore = score;
            bestCandidate = cand;
          }
        } else if (score < fallbackScore) {
          fallbackScore = score;
          fallbackCandidate = cand;
        }
      }

      if (!bestCandidate) {
        bestCandidate = fallbackCandidate;
        if (bestCandidate) {
          result.warnings.push(
            `Ca ${shift.id}: không còn ứng viên nào rảnh khác — buộc phải xếp ` +
            `${bestCandidate.fullName || bestCandidate.id} dù đã có ca ${siblingShiftId} cùng ngày ` +
            `(trùng ngày). Hãy thêm CTV hoặc cập nhật ca rảnh.`);
        }
      }

      if (bestCandidate) {
        result.assignments[shift.id] = bestCandidate;
        result.counts[bestCandidate.id] = (result.counts[bestCandidate.id] || 0) + 1;
      } else {
        result.unassigned.push(shift.id);
      }
    }

    // BƯỚC 3: Tối ưu hoán đổi chống đói ca (Anti-Starvation Swaps)
    // Nếu có bạn còn 0 ca trong khi có bạn khác được phân >= 2 ca tại ca bạn này cũng rảnh
    let improved = true;
    let iter = 0;
    while (improved && iter < 15) {
      improved = false;
      iter++;
      const zeroMems = safeMembers.filter(m => (result.counts[m.id] || 0) === 0);
      if (zeroMems.length === 0) break;

      for (const zeroMem of zeroMems) {
        const avail = zeroMem.availableShifts || [];
        for (const sId of avail) {
          const occ = result.assignments[sId];
          if (occ && occ.id !== zeroMem.id && (result.counts[occ.id] || 0) >= 2) {
            result.assignments[sId] = zeroMem;
            result.counts[zeroMem.id] = (result.counts[zeroMem.id] || 0) + 1;
            result.counts[occ.id] = Math.max(0, (result.counts[occ.id] || 0) - 1);
            improved = true;
            break;
          }
        }
        if (improved) break;
      }
    }

    if (result.unassigned.length > 0 && safeMembers.length > 0) {
      result.warnings.push(`Có ${result.unassigned.length} ca trực chưa tìm được ${roleLabel} phù hợp (${result.unassigned.join(', ')}).`);
    }

    return result;
  }

  /** Ca rảnh của đúng tuần. Firebase có thể bỏ tuần rỗng hoặc trả null.
   * Có cấu trúc tháng thì tuần thiếu/null là 0 ca, không dùng hợp cả tháng.
   * Chỉ dữ liệu cũ chưa có cấu trúc tháng mới dùng availableShifts.
   */
  function getAvailableShiftsForWeek(student, weekNumber) {
    if (!student) return [];
    const weekly = student.monthlyAvailableShifts;
    if (weekly && typeof weekly === 'object') {
      return Array.isArray(weekly[weekNumber]) ? weekly[weekNumber] : [];
    }
    return Array.isArray(student.availableShifts) ? student.availableShifts : [];
  }

  /**
   * Chuẩn hóa danh sách sinh viên đầu vào, bảo đảm tính toàn vẹn dữ liệu.
   * Ghi nhận các trường hợp dữ liệu bất thường vào `normalizeWarnings`
   * để người dùng biết thay vì âm thầm sửa dữ liệu.
   * @param {Array<object>} students
   * @param {string[]} normalizeWarnings - Mảng thu thập cảnh báo (nếu có)
   */
  function normalizeStudents(students, normalizeWarnings) {
    if (!Array.isArray(students)) return [];
    const seenIds = new Set();
    const warn = (msg) => { if (Array.isArray(normalizeWarnings)) normalizeWarnings.push(msg); };

    const normalized = students.filter(Boolean).map((s, idx) => {
      // id falsy (0, '', null) phải coi như THIẾU, không âm thầm rơi về stu_N
      // vì stu_N có thể trùng với id thật của sinh viên khác.
      const rawId = (s.id !== undefined && s.id !== null && s.id !== '')
        ? String(s.id)
        : (s.studentId !== undefined && s.studentId !== null && s.studentId !== ''
          ? String(s.studentId)
          : `stu_${idx + 1}`);

      let id = rawId;
      if (seenIds.has(id)) {
        // Vòng lặp: id mới có thể TRÙNG với một id đã tồn tại khác
        // (vd đã có cả "x_3"). Nếu chỉ thử 1 lần sẽ tạo 2 sinh viên cùng id,
        // khiến 2 người bị gộp làm 1 và ca bị gán ngoài ca đã đăng ký.
        let suffix = idx + 1;
        const base = rawId;
        while (seenIds.has(`${base}_${suffix}`)) suffix++;
        warn(`Mã định danh bị trùng "${rawId}" — đã tự động đổi thành "${base}_${suffix}".`);
        id = `${base}_${suffix}`;
      }
      seenIds.add(id);

      let avail;
      if (Array.isArray(s.availableShifts)) {
        avail = [...s.availableShifts];
      } else if (s.monthlyAvailableShifts && typeof s.monthlyAvailableShifts === 'object') {
        const set = new Set();
        Object.values(s.monthlyAvailableShifts).forEach(arr => {
          if (Array.isArray(arr)) {
            arr.forEach(shift => {
              if (shift && typeof shift === 'string') set.add(shift.trim());
            });
          }
        });
        avail = Array.from(set);
      } else {
        avail = [];
      }

      // Giữ trường role để tương thích dữ liệu cũ; từ nay không dùng để xếp ca.
      let role = 'new';
      if (typeof s.role === 'string') {
        const r = s.role.trim().toLowerCase();
        if (r === 'old' || r === 'new') {
          role = r;
        } else if (r === 'chính thức' || r === 'chinh thuc' || r === 'ct' || r === 'veteran' || r === 'cu') {
          role = 'old';
        } else if (r === 'tập sự' || r === 'tập sư' || r === 'tap su' || r === 'ts' || r === 'newcomer') {
          role = 'new';
        }
      } else if (s.role === true || s.role === false) {
        role = s.role ? 'old' : 'new';
      }

      return { ...s, id, role, availableShifts: avail };
    });

    return normalized;
  }

  /**
   * Xếp lịch 1 tuần tiêu chuẩn (solveWeeklySchedule / runAutoSchedule)
   * Tuân thủ quy chuẩn: mỗi ca đúng 1 Người Cũ (7h30-11h30 / 13h00-16h30) + 1 Người Mới
   */
  function solveWeeklyScheduleLegacy(allStudents, priorityStudentIds = [], historicalCounts = {}, weekPlan, options = {}) {
    const normalizeWarnings = [];
    const safeStudents = normalizeStudents(allStudents, normalizeWarnings);
    const oldMembers = safeStudents.filter(s => s.role === 'old');
    const newMembers = safeStudents.filter(s => s.role === 'new');

    const warnings = [...normalizeWarnings];

    // Kiểm tra trường hợp biên
    if (safeStudents.length === 0) {
      warnings.push('Danh sách sinh viên rỗng. Không có ca trực nào được phân bổ.');
    } else if (safeStudents.length < 2) {
      warnings.push('Số lượng sinh viên quá ít (< 2 người). Mỗi ca trực cần tối thiểu 1 Người Cũ và 1 Người Mới.');
    }

    if (safeStudents.length > 0 && oldMembers.length === 0) {
      warnings.push('Thiếu nhóm Người Cũ (Kinh nghiệm). Các ca trực chỉ có Người Mới (chưa đạt chuẩn 1 Cũ + 1 Mới).');
    }
    if (safeStudents.length > 0 && newMembers.length === 0) {
      warnings.push('Thiếu nhóm Người Mới (Tập sự). Các ca trực chỉ có Người Cũ (chưa đạt chuẩn 1 Cũ + 1 Mới).');
    }

    // Ô CỐ ĐỊNH (đã gán tay hoặc ngày nghỉ lễ) phải ra khỏi danh sách ca cần
    // xếp: trước đây đường này bỏ qua hẳn options.fixedShiftIds nên (a) auto
    // vẫn điền vào ô giao diện sắp ghi đè, và (b) ca ngày nghỉ lễ bị báo là
    // "chưa tìm được Người Cũ/Mới phù hợp" dù nó không tồn tại.
    const fixedSet = new Set(Array.isArray(options.fixedShiftIds) ? options.fixedShiftIds : []);
    const openShiftIds = SHIFTS.map(s => s.id).filter(id => !fixedSet.has(id));
    const emptyGroup = { assignments: {}, counts: {}, unassigned: [], warnings: [] };

    const oldResult = openShiftIds.length
      ? scheduleGroupShifts(
        oldMembers, 'old', priorityStudentIds, historicalCounts, openShiftIds,
        weekPlan ? { assignments: weekPlan.old, sameDay: weekPlan.sameDay } : null
      )
      : emptyGroup;
    const newResult = openShiftIds.length
      ? scheduleGroupShifts(
        newMembers, 'new', priorityStudentIds, historicalCounts, openShiftIds,
        weekPlan ? { assignments: weekPlan.new, sameDay: weekPlan.sameDay } : null
      )
      : emptyGroup;

    const scheduleTable = {};
    let fullCount = 0;
    let partialCount = 0;
    let emptyCount = 0;

    SHIFTS.forEach(shift => {
      const oldStudent = oldResult.assignments[shift.id] || null;
      const newStudent = newResult.assignments[shift.id] || null;

      let status = 'full';
      if (!oldStudent && !newStudent) {
        status = 'empty';
        emptyCount++;
      } else if (!oldStudent || !newStudent) {
        status = 'partial';
        partialCount++;
      } else {
        fullCount++;
      }

      scheduleTable[shift.id] = {
        shiftInfo: shift,
        oldMember: oldStudent,
        newMember: newStudent,
        status: status
      };
    });

    const studentStats = {};
    safeStudents.forEach(s => {
      const count = (s.role === 'old' ? oldResult.counts[s.id] : newResult.counts[s.id]) || 0;
      studentStats[s.id] = {
        // Chỉ lưu mã định danh, không nhân bản lại toàn bộ hồ sơ sinh viên
        // (hồ sơ đầy đủ đã nằm sẵn trong mảng students đầu vào).
        studentId: s.id,
        fullName: s.fullName,
        role: s.role,
        assignedCount: count,
        registeredCount: (s.availableShifts || []).length
      };
    });

    const unassignedMembers = safeStudents.filter(s => (studentStats[s.id]?.assignedCount || 0) === 0);

    return {
      success: true,
      timestamp: Date.now(),
      scheduleTable,
      summary: {
        totalShifts: SHIFTS.length,
        fullShifts: fullCount,
        partialShifts: partialCount,
        emptyShifts: emptyCount,
        totalStudents: safeStudents.length,
        oldStudentsCount: oldMembers.length,
        newStudentsCount: newMembers.length,
        unassignedStudentsCount: unassignedMembers.length
      },
      studentStats,
      unassignedMembers,
      warnings: [...warnings, ...oldResult.warnings, ...newResult.warnings]
    };
  }

  /**
   * Xếp ca 1 người: mỗi ca chọn 1 CTV bất kỳ (Cũ/Mới), cân bằng tổng ca và
   * vai trò. Người đã có ca đặc biệt trong tuần vẫn có thể nhận ca khác ngày,
   * nhưng bị chặn đúng ngày đó (một người không trực 2 ca cùng ngày).
   */
  function scheduleSingleShifts(allStudents, shiftIds, priorityStudentIds, historicalCounts, blockedDays, initialCounts, initialRoleCounts, options = {}) {
    const safeMembers = Array.isArray(allStudents) ? allStudents.filter(Boolean) : [];
    const ids = Array.isArray(shiftIds) ? shiftIds.slice() : [];
    const safeHist = historicalCounts || {};
    const baseCounts = initialCounts || {};
    const blocked = blockedDays || {};
    const roleCounts = {
      old: (initialRoleCounts && initialRoleCounts.old) || 0,
      new: (initialRoleCounts && initialRoleCounts.new) || 0
    };
    const scoreOf = makeFairnessScorer(
      options.groupPriority,
      Number.isFinite(options.priorityLimit)
        ? options.priorityLimit
        : computePriorityLimit(ids.length, safeMembers)
    );
    const result = { assignments: {}, counts: {}, unassigned: [], warnings: [] };
    if (safeMembers.length === 0) {
      ids.forEach(id => result.unassigned.push(id));
      result.warnings.push('Không có thành viên nào để xếp ca 1 người.');
      return result;
    }

    const availMap = new Map();
    safeMembers.forEach(m => availMap.set(m.id, new Set(m.availableShifts || [])));
    safeMembers.forEach(m => { result.counts[m.id] = 0; });

    const assignedDays = {};
    safeMembers.forEach(m => {
      assignedDays[m.id] = new Set(Array.isArray(blocked[m.id]) ? blocked[m.id] : []);
    });

    const shifts = SHIFTS.filter(s => ids.includes(s.id));

    // Bộ giải luồng cả tháng đã cho phương án tối ưu -> chỉ đọc lại.
    if (options.plan && options.plan.assignments) {
      const planned = options.plan.assignments;
      const sameDaySet = options.plan.sameDay || new Set();
      const byId = new Map(safeMembers.map(m => [m.id, m]));
      shifts.forEach(shift => {
        const chosen = byId.get((planned[shift.id] || [])[0]) || null;
        if (!chosen) {
          result.unassigned.push(shift.id);
          return;
        }
        result.assignments[shift.id] = chosen;
        result.counts[chosen.id] = (result.counts[chosen.id] || 0) + 1;
        if (sameDaySet.has(`${shift.id}|${chosen.id}`)) {
          result.warnings.push(
            `Ca ${shift.id}: không còn CTV rảnh khác ngày — buộc xếp `
            + `${chosen.fullName || chosen.id} dù đã có ca cùng ngày (trùng ngày).`
          );
        }
      });
      if (result.unassigned.length > 0) {
        result.warnings.push(`Có ${result.unassigned.length} ca 1 người chưa tìm được CTV phù hợp (${result.unassigned.join(', ')}).`);
      }
      return result;
    }

    const candidatesFor = (shift) => safeMembers.filter(m => {
      const set = availMap.get(m.id);
      return set && set.has(shift.id);
    });
    const sortedShifts = [...shifts].sort(
      (a, b) => candidatesFor(a).length - candidatesFor(b).length
    );

    for (const shift of sortedShifts) {
      const dayKey = String(shift.id).split('_')[0];
      const candidates = candidatesFor(shift);
      if (candidates.length === 0) {
        result.unassigned.push(shift.id);
        continue;
      }

      let best = null;
      let bestScore = Infinity;
      let fallback = null;
      let fallbackScore = Infinity;

      for (const cand of candidates) {
        const current = result.counts[cand.id] || 0;
        const base = baseCounts[cand.id] || 0;
        const hist = safeHist[cand.id] || 0;
        const role = cand.role === 'old' ? 'old' : 'new';
        // Chống đói ca > nhóm ưu tiên (có trần) > tổng ca cả tháng > ca trong
        // tuần > vai trò Cũ/Mới > số ca rảnh. Xem makeFairnessScorer.
        const score = scoreOf(cand, hist + base + current, current, roleCounts[role]);
        const sameDay = assignedDays[cand.id] && assignedDays[cand.id].has(dayKey);
        if (!sameDay) {
          if (score < bestScore) { bestScore = score; best = cand; }
        } else if (score < fallbackScore) {
          fallbackScore = score;
          fallback = cand;
        }
      }

      const chosen = best || fallback;
      if (!chosen) {
        result.unassigned.push(shift.id);
        continue;
      }
      if (!best) {
        result.warnings.push(
          `Ca ${shift.id}: không còn CTV rảnh khác ngày — buộc xếp ${chosen.fullName || chosen.id} dù đã có ca cùng ngày.`
        );
      }
      result.assignments[shift.id] = chosen;
      result.counts[chosen.id] = (result.counts[chosen.id] || 0) + 1;
      roleCounts[chosen.role === 'old' ? 'old' : 'new'] += 1;
      assignedDays[chosen.id].add(dayKey);
    }

    if (result.unassigned.length > 0) {
      result.warnings.push(`Có ${result.unassigned.length} ca 1 người chưa tìm được CTV phù hợp (${result.unassigned.join(', ')}).`);
    }
    return result;
  }

  /**
   * Xếp ca KHÔNG phân biệt vai trò: mỗi ca nhận đủ `capacity` người bất kỳ
   * (1 hoặc 2), chỉ dựa trên ca rảnh, công bằng lũy kế và ràng buộc
   * một người không trực 2 ca cùng ngày.
   */
  function scheduleAnyRoleShifts(allStudents, shiftIds, capacity, priorityStudentIds, historicalCounts, blockedDays, initialCounts, options = {}) {
    const cap = capacity === 1 ? 1 : 2;
    const safeMembers = Array.isArray(allStudents) ? allStudents.filter(Boolean) : [];
    const ids = Array.isArray(shiftIds) ? shiftIds.slice() : [];
    const random = options.schedulingMode === 'random';
    // Khi đã có bản kế hoạch của bộ giải luồng thì không cần bước ghép cặp
    // dành ca cho người Mới nữa (mạng luồng đã lo, tối ưu cho cả tháng).
    const newFirst = cap === 1 && options.schedulingMode === 'new-first'
      && !(options.plan && options.plan.assignments);
    // Ưu tiên nhóm không áp dụng cho random (phải thật sự ngẫu nhiên).
    const scoreOf = makeFairnessScorer(
      random ? 'balance' : options.groupPriority,
      Number.isFinite(options.priorityLimit)
        ? options.priorityLimit
        : computePriorityLimit(ids.length * cap, safeMembers)
    );
    // Lịch tháng đã dành trước đúng một ca cho mỗi người Mới bằng matching.
    // Khi gọi riêng một tuần, dành ca ngay trong tuần đó.
    const reserved = newFirst ? (options.reservedNewAssignments
      || maxBipartiteMatch(safeMembers.filter(m => m.role === 'new'), ids)) : {};
    const reservedByStudent = new Map(Object.entries(reserved).map(([shift, id]) => [id, shift]));
    const safeHist = historicalCounts || {};
    const baseCounts = initialCounts || {};
    const blocked = blockedDays || {};
    const result = { assignments: {}, counts: {}, unassigned: [], shortShifts: {}, warnings: [] };
    if (safeMembers.length === 0) {
      ids.forEach(id => result.unassigned.push(id));
      result.warnings.push('Danh sách sinh viên rỗng. Không có ca trực nào được phân bổ.');
      return result;
    }

    const availMap = new Map();
    safeMembers.forEach(m => {
      availMap.set(m.id, new Set(m.availableShifts || []));
      result.counts[m.id] = 0;
    });
    const assignedDays = {};
    safeMembers.forEach(m => {
      assignedDays[m.id] = new Set(Array.isArray(blocked[m.id]) ? blocked[m.id] : []);
    });

    const shifts = SHIFTS.filter(s => ids.includes(s.id));

    // Bộ giải luồng cả tháng đã cho phương án tối ưu -> chỉ đọc lại.
    if (options.plan && options.plan.assignments) {
      const planned = options.plan.assignments;
      const sameDaySet = options.plan.sameDay || new Set();
      const byId = new Map(safeMembers.map(m => [m.id, m]));
      shifts.forEach(shift => {
        const chosen = (planned[shift.id] || []).map(id => byId.get(id)).filter(Boolean);
        if (chosen.length > 0) result.assignments[shift.id] = chosen;
        chosen.forEach(member => {
          result.counts[member.id] = (result.counts[member.id] || 0) + 1;
          if (sameDaySet.has(`${shift.id}|${member.id}`)) {
            result.warnings.push(
              `Ca ${shift.id}: không còn CTV rảnh khác ngày — buộc xếp `
              + `${member.fullName || member.id} dù đã có ca cùng ngày (trùng ngày).`
            );
          }
        });
        if (chosen.length < cap) {
          result.unassigned.push(shift.id);
          result.shortShifts[shift.id] = chosen.length;
        }
      });
      if (result.unassigned.length > 0) {
        result.warnings.push(
          `Có ${result.unassigned.length} ca chưa đủ ${cap} người (${result.unassigned.join(', ')}).`
        );
      }
      return result;
    }

    const candidatesFor = (shift) => safeMembers.filter(m => {
      const set = availMap.get(m.id);
      const reservedShift = reservedByStudent.get(m.id);
      return set && set.has(shift.id) && (!reservedShift || reservedShift === shift.id
        || reservedShift.split('_')[0] !== shift.dayKey);
    });
    const sortedShifts = [...shifts].sort(
      (a, b) => candidatesFor(a).length - candidatesFor(b).length
    );

    for (const shift of sortedShifts) {
      const dayKey = String(shift.id).split('_')[0];
      let candidates = candidatesFor(shift);
      if (newFirst) {
        const reservedMember = candidates.find(m => m.id === reserved[shift.id]);
        if (reservedMember) {
          candidates = [reservedMember];
        } else {
          const oldMembers = candidates.filter(m => m.role === 'old');
          const freeOld = oldMembers.filter(m => !assignedDays[m.id].has(dayKey));
          if (freeOld.length) candidates = freeOld;
          else if (oldMembers.length && !candidates.some(m => !assignedDays[m.id].has(dayKey))) {
            candidates = oldMembers;
          }
        }
      }
      const chosen = [];
      const chosenIds = new Set();

      for (let slot = 0; slot < cap; slot++) {
        let best = null;
        let bestScore = Infinity;
        let fallback = null;
        let fallbackScore = Infinity;

        for (const cand of candidates) {
          if (chosenIds.has(cand.id)) continue;
          const current = result.counts[cand.id] || 0;
          const base = baseCounts[cand.id] || 0;
          const hist = safeHist[cand.id] || 0;
          // Random chọn đều trong nhóm ứng viên hợp lệ, không ưu tiên vai trò
          // hay số ca. Vẫn tránh trùng ngày khi còn người rảnh khác.
          const score = random
            ? Math.random()
            : scoreOf(cand, hist + base + current, current);
          const sameDay = assignedDays[cand.id] && assignedDays[cand.id].has(dayKey);
          if (!sameDay) {
            if (score < bestScore) { bestScore = score; best = cand; }
          } else if (score < fallbackScore) {
            fallbackScore = score;
            fallback = cand;
          }
        }

        const picked = best || fallback;
        if (!picked) break;
        if (!best) {
          result.warnings.push(
            `Ca ${shift.id}: không còn CTV rảnh khác ngày — buộc xếp ${picked.fullName || picked.id} dù đã có ca cùng ngày.`
          );
        }
        chosen.push(picked);
        chosenIds.add(picked.id);
        result.counts[picked.id] = (result.counts[picked.id] || 0) + 1;
        assignedDays[picked.id].add(dayKey);
      }

      if (chosen.length > 0) result.assignments[shift.id] = chosen;
      if (chosen.length < cap) {
        result.unassigned.push(shift.id);
        result.shortShifts[shift.id] = chosen.length;
      }
    }

    if (result.unassigned.length > 0) {
      result.warnings.push(
        `Có ${result.unassigned.length} ca chưa đủ ${cap} người (${result.unassigned.join(', ')}).`
      );
    }
    return result;
  }

  /** Xếp toàn bộ ca của một tuần theo mô hình không phân biệt vai trò. */
  function solveWeeklyScheduleAnyRole(allStudents, priorityStudentIds, historicalCounts, capacity, options = {}) {
    const cap = capacity === 1 ? 1 : 2;
    const normalizeWarnings = [];
    const safeStudents = normalizeStudents(allStudents, normalizeWarnings);
    const warnings = [...normalizeWarnings];
    if (safeStudents.length === 0) {
      warnings.push('Danh sách sinh viên rỗng. Không có ca trực nào được phân bổ.');
    }

    // Ô đã gán tay (do bộ xếp tháng truyền xuống) PHẢI được loại khỏi danh
    // sách ca cần xếp: giao diện sẽ ghi lại người đã gán tay lên đúng ô đó,
    // nên nếu auto vẫn điền thì (a) suất trực đó bị bỏ đi một cách im lặng,
    // (b) người được gán tay có thể bị auto xếp thêm một ca khác CÙNG NGÀY.
    const fixedShiftIds = new Set(Array.isArray(options.fixedShiftIds) ? options.fixedShiftIds : []);
    const openShiftIds = SHIFTS.map(s => s.id).filter(id => !fixedShiftIds.has(id));
    const flexible = scheduleAnyRoleShifts(
      safeStudents,
      openShiftIds,
      cap,
      priorityStudentIds,
      historicalCounts,
      options.blockedDays || {},
      options.preassignedCounts || {},
      Object.assign({}, options, {
        priorityLimit: Number.isFinite(options.priorityLimit)
          ? options.priorityLimit
          : computePriorityLimit(openShiftIds.length * cap, safeStudents),
        plan: options.weekPlan
          ? { assignments: options.weekPlan.generic, sameDay: options.weekPlan.sameDay }
          : null
      })
    );

    const scheduleTable = {};
    let full = 0;
    let partial = 0;
    let empty = 0;

    SHIFTS.forEach(shift => {
      const members = flexible.assignments[shift.id] || [];
      const oldMember = members[0] || null;
      const newMember = cap === 2 ? (members[1] || null) : null;
      const memberCount = members.length;
      let status = 'empty';
      if (memberCount >= cap) status = 'full';
      else if (memberCount > 0) status = 'partial';
      scheduleTable[shift.id] = {
        shiftId: shift.id,
        shiftInfo: shift,
        capacity: cap,
        oldMember,
        newMember,
        thirdMember: null,
        status
      };
      if (status === 'full') full++;
      else if (status === 'partial') partial++;
      else empty++;
    });

    const studentStats = {};
    safeStudents.forEach(s => {
      studentStats[s.id] = {
        studentId: s.id,
        fullName: s.fullName,
        role: s.role,
        assignedCount: 0,
        registeredCount: (s.availableShifts || []).length
      };
    });
    Object.values(scheduleTable).forEach(slot => {
      [slot.oldMember, slot.newMember].forEach(member => {
        if (member && studentStats[member.id]) studentStats[member.id].assignedCount += 1;
      });
    });
    const unassignedMembers = safeStudents.filter(
      s => (studentStats[s.id]?.assignedCount || 0) === 0
    );

    warnings.push(...flexible.warnings);
    if (unassignedMembers.length > 0) {
      warnings.push(`Có ${unassignedMembers.length} ${UNASSIGNED_WEEK_WARNING_MARK}`);
    }

    return {
      success: true,
      timestamp: Date.now(),
      scheduleTable,
      summary: {
        totalShifts: SHIFTS.length,
        fullShifts: full,
        partialShifts: partial,
        emptyShifts: empty,
        totalStudents: safeStudents.length,
        oldStudentsCount: safeStudents.filter(s => s.role === 'old').length,
        newStudentsCount: safeStudents.filter(s => s.role === 'new').length,
        unassignedStudentsCount: unassignedMembers.length,
        peoplePerShift: cap
      },
      studentStats,
      unassignedMembers,
      warnings
    };
  }

  /** Toàn bộ ca trong tháng là 1 người, trừ các ca đặc biệt 3 người. */
  function solveWeeklyScheduleSingle(allStudents, priorityStudentIds, historicalCounts, thirdShifts, options = {}) {
    const normalizeWarnings = [];
    const safeStudents = normalizeStudents(allStudents, normalizeWarnings);
    const oldMembers = safeStudents.filter(s => s.role === 'old');
    const newMembers = safeStudents.filter(s => s.role === 'new');
    const thirdSet = new Set(Array.isArray(thirdShifts) ? thirdShifts : []);
    const warnings = [...normalizeWarnings];

    if (safeStudents.length === 0) {
      warnings.push('Danh sách sinh viên rỗng. Không có ca trực nào được phân bổ.');
    }
    if (thirdSet.size > 0) {
      if (oldMembers.length === 0) warnings.push('Thiếu nhóm Người Cũ cho các ca đặc biệt 3 người.');
      if (newMembers.length === 0) warnings.push('Thiếu nhóm Người Mới cho các ca đặc biệt 3 người.');
    }

    // Ô đã gán tay bị loại khỏi danh sách ca cần xếp (xem solveMultiWeekSchedule).
    const fixedSet = new Set(Array.isArray(options.fixedShiftIds) ? options.fixedShiftIds : []);
    const specialIds = SHIFTS.filter(s => thirdSet.has(s.id) && !fixedSet.has(s.id)).map(s => s.id);
    const singleIds = SHIFTS.filter(s => !thirdSet.has(s.id) && !fixedSet.has(s.id)).map(s => s.id);
    const emptyGroup = { assignments: {}, counts: {}, unassigned: [], warnings: [] };

    const weekPlan = options.weekPlan || null;
    const oldResult = specialIds.length
      ? scheduleGroupShifts(oldMembers, 'old', priorityStudentIds, historicalCounts, specialIds,
        weekPlan ? { assignments: weekPlan.old, sameDay: weekPlan.sameDay } : null)
      : emptyGroup;
    const newResult = specialIds.length
      ? scheduleGroupShifts(newMembers, 'new', priorityStudentIds, historicalCounts, specialIds,
        weekPlan ? { assignments: weekPlan.new, sameDay: weekPlan.sameDay } : null)
      : emptyGroup;

    const initialCounts = Object.assign({}, options.preassignedCounts || {});
    const blockedDays = {};
    Object.entries(options.blockedDays || {}).forEach(([id, days]) => {
      blockedDays[id] = Array.isArray(days) ? days.slice() : [];
    });
    const roleCounts = { old: 0, new: 0 };
    specialIds.forEach(id => {
      const shift = SHIFT_MAP[id] || { id, dayKey: String(id).split('_')[0] };
      [oldResult.assignments[id], newResult.assignments[id]].forEach(member => {
        if (!member) return;
        initialCounts[member.id] = (initialCounts[member.id] || 0) + 1;
        if (!blockedDays[member.id]) blockedDays[member.id] = [];
        blockedDays[member.id].push(shift.dayKey);
        roleCounts[member.role === 'old' ? 'old' : 'new'] += 1;
      });
    });

    const singleResult = singleIds.length
      ? scheduleSingleShifts(
        safeStudents, singleIds, priorityStudentIds, historicalCounts,
        blockedDays, initialCounts, roleCounts,
        Object.assign({}, options, {
          plan: weekPlan
            ? { assignments: weekPlan.generic, sameDay: weekPlan.sameDay }
            : null
        })
      )
      : emptyGroup;

    const scheduleTable = {};
    let full = 0;
    let partial = 0;
    let empty = 0;
    SHIFTS.forEach(shift => {
      if (thirdSet.has(shift.id)) {
        const oldMember = oldResult.assignments[shift.id] || null;
        const newMember = newResult.assignments[shift.id] || null;
        const status = (oldMember || newMember) ? 'partial' : 'empty';
        scheduleTable[shift.id] = {
          shiftId: shift.id,
          shiftInfo: shift,
          capacity: 3,
          oldMember,
          newMember,
          thirdMember: null,
          status
        };
        if (status === 'partial') partial++; else empty++;
      } else {
        const member = singleResult.assignments[shift.id] || null;
        const status = member ? 'full' : 'empty';
        scheduleTable[shift.id] = {
          shiftId: shift.id,
          shiftInfo: shift,
          capacity: 1,
          oldMember: member,
          newMember: null,
          thirdMember: null,
          status
        };
        if (status === 'full') full++; else empty++;
      }
    });

    const studentStats = {};
    safeStudents.forEach(s => {
      studentStats[s.id] = {
        studentId: s.id,
        fullName: s.fullName,
        role: s.role,
        assignedCount: 0,
        registeredCount: (s.availableShifts || []).length
      };
    });
    Object.values(scheduleTable).forEach(slot => {
      [slot.oldMember, slot.newMember, slot.thirdMember].forEach(member => {
        if (member && studentStats[member.id]) studentStats[member.id].assignedCount += 1;
      });
    });
    const unassignedMembers = safeStudents.filter(
      s => (studentStats[s.id]?.assignedCount || 0) === 0
    );

    if (specialIds.length > 0) {
      warnings.push(...oldResult.warnings, ...newResult.warnings);
    }
    warnings.push(...singleResult.warnings);

    return {
      success: true,
      timestamp: Date.now(),
      scheduleTable,
      summary: {
        totalShifts: SHIFTS.length,
        fullShifts: full,
        partialShifts: partial,
        emptyShifts: empty,
        totalStudents: safeStudents.length,
        oldStudentsCount: oldMembers.length,
        newStudentsCount: newMembers.length,
        unassignedStudentsCount: unassignedMembers.length,
        peoplePerShift: 1
      },
      studentStats,
      unassignedMembers,
      warnings
    };
  }

  /** Chế độ 2 người/ca nhưng một số ca đặc biệt được nâng lên 3 (người 3 thủ công). */
  function solveWeeklyScheduleWithThird(
    allStudents, priorityStudentIds, historicalCounts, thirdShifts, weekPlan, options = {}
  ) {
    // ⚠️ BUG ĐÃ SỬA: đường "có ca 3 người" trước đây KHÔNG truyền options
    // xuống bản xếp 2 người/ca, nên nó là chế độ duy nhất còn xếp auto vào ô
    // đã gán tay (giao diện ghi đè ngay sau đó -> mất trắng suất trực) và vào
    // ô ngày nghỉ lễ. Nay options (fixedShiftIds, blockedDays, ...) đi xuyên
    // qua như mọi chế độ khác.
    const base = solveWeeklyScheduleLegacy(
      allStudents, priorityStudentIds, historicalCounts, weekPlan, options
    );
    const thirdSet = new Set(Array.isArray(thirdShifts) ? thirdShifts : []);
    let full = 0;
    let partial = 0;
    let empty = 0;
    Object.keys(base.scheduleTable || {}).forEach(shiftId => {
      const slot = base.scheduleTable[shiftId];
      slot.thirdMember = null;
      if (thirdSet.has(shiftId)) {
        slot.capacity = 3;
        slot.status = (slot.oldMember || slot.newMember) ? 'partial' : 'empty';
      } else {
        slot.capacity = 2;
      }
      if (slot.status === 'full') full++;
      else if (slot.status === 'partial') partial++;
      else empty++;
    });
    base.summary = Object.assign({}, base.summary, {
      fullShifts: full,
      partialShifts: partial,
      emptyShifts: empty
    });
    if (thirdSet.size > 0) {
      base.warnings.push('Các ca đặc biệt 3 người cần thêm người thứ 3 xếp thủ công (auto chỉ xếp 2 người).');
    }
    return base;
  }

  /**
   * Bọc tương thích:
   * - options.anyRole = true -> mỗi ca nhận 1/2 người bất kỳ, không chia Cũ/Mới.
   * - schedulingMode = 'random' -> chọn ngẫu nhiên, không xét vai trò/số ca.
   * - schedulingMode = 'new-first' (1 người/ca) -> dành 1 ca/tháng/người Mới,
   *   rồi ưu tiên người Cũ; reservedNewAssignments do bộ xếp tháng truyền vào.
   * - Không truyền options -> giữ thuật toán 2 người cũ (tương thích dữ liệu cũ).
   * options = { peoplePerShift: 1|2, anyRole: true, thirdShifts: ['T2_S', ...] }
   */
  function solveWeeklySchedule(allStudents, priorityStudentIds = [], historicalCounts = {}, options) {
    let opts = options;
    // Gọi trực tiếp API 1 tuần (không có bản kế hoạch của bộ xếp tháng) thì
    // giải luôn một mạng luồng cho đúng tuần đó — vẫn là nghiệm tối ưu, chỉ
    // khác là phạm vi tối ưu là 1 tuần.
    if (flowApplies(opts) && !(opts && opts.weekPlan)) {
      const normalized = normalizeStudents(allStudents, []);
      if (normalized.length > 0) {
        const fixedIds = (opts && Array.isArray(opts.fixedShiftIds)) ? opts.fixedShiftIds : [];
        const cyclePlan = buildCycleFlowPlan(normalized, 1, opts || {}, {
          availForWeek: (student) => student.availableShifts || [],
          fixedSlots: new Set(fixedIds.map(id => `1:${id}`)),
          blockedDays: { 1: (opts && opts.blockedDays) || {} },
          baseCounts: Object.assign(
            {}, historicalCounts || {}, (opts && opts.preassignedCounts) || {}
          )
        });
        opts = Object.assign({}, opts, { weekPlan: narrowFlowPlanToWeek(cyclePlan, 1) });
      }
    }
    const weekPlan = (opts && opts.weekPlan) || null;

    if (opts && (opts.anyRole || opts.schedulingMode === 'random'
      || opts.schedulingMode === 'new-first')) {
      return solveWeeklyScheduleAnyRole(
        allStudents,
        priorityStudentIds,
        historicalCounts,
        opts.peoplePerShift === 1 ? 1 : 2,
        opts
      );
    }
    if (opts && opts.peoplePerShift === 1) {
      return solveWeeklyScheduleSingle(
        allStudents, priorityStudentIds, historicalCounts, opts.thirdShifts, opts
      );
    }
    const thirdShifts = opts && Array.isArray(opts.thirdShifts) ? opts.thirdShifts : [];
    if (thirdShifts.length > 0) {
      return solveWeeklyScheduleWithThird(
        allStudents, priorityStudentIds, historicalCounts, thirdShifts, weekPlan, opts || {}
      );
    }
    return solveWeeklyScheduleLegacy(
      allStudents, priorityStudentIds, historicalCounts, weekPlan, opts || {}
    );
  }

  // Bí danh tương thích ngược
  const runAutoSchedule = solveWeeklySchedule;

  /**
   * ĐÓNG các ô ca của ngày nghỉ lễ trong kết quả 1 tuần: capacity 0, trạng
   * thái 'closed', không còn ai, và KHÔNG tính vào ca thiếu người (emptyShifts).
   *
   * Mọi đường xếp 1 tuần đều nhận ô ngày lễ qua options.fixedShiftIds nên
   * KHÔNG xếp ai vào đó. Hàm này vẫn dọn cả người đã được xếp để làm lưới an
   * toàn: nếu một đường nào đó (hoặc dữ liệu cũ) lọt người vào ngày đóng cửa
   * thì phải TRẢ LẠI số ca cho người đó, nếu không bảng công và cân bằng tuần
   * sau sẽ tính thừa một ca không tồn tại.
   *
   * Gọi lại lần hai KHÔNG đổi gì (ô đã 'closed' bị bỏ qua).
   *
   * @param {object} weekResult - kết quả solveWeeklySchedule của 1 tuần
   * @param {string[]} closedShiftIds - mã ca bị đóng của đúng tuần đó
   * @param {Array<object>} students - danh sách CTV để tính lại người chưa có ca
   * @returns {object} chính weekResult (đã sửa tại chỗ)
   */
  function markClosedShifts(weekResult, closedShiftIds, students) {
    const ids = Array.isArray(closedShiftIds) ? closedShiftIds : [];
    if (!weekResult) return weekResult;
    const table = weekResult.scheduleTable || {};
    const stats = weekResult.studentStats || {};
    const summary = weekResult.summary || {};
    // summary.closedShifts phải LUÔN là số ở mọi tuần của mọi tháng: tuần
    // không có ngày lễ là 0, chứ không phải undefined (bảng thống kê đọc
    // trường này và undefined sẽ hiện ra "NaN ca").
    if (typeof summary.closedShifts !== 'number') summary.closedShifts = 0;
    weekResult.summary = summary;
    if (ids.length === 0) return weekResult;
    let closed = 0;

    ids.forEach(shiftId => {
      const slot = table[shiftId];
      if (!slot || slot.status === 'closed') return;
      closed++;
      [slot.oldMember, slot.newMember, slot.thirdMember].forEach(member => {
        if (member && member.id && stats[member.id]) {
          stats[member.id].assignedCount = Math.max(0, (stats[member.id].assignedCount || 0) - 1);
        }
      });
      const prevStatus = slot.status;
      slot.oldMember = null;
      slot.newMember = null;
      slot.thirdMember = null;
      slot.capacity = 0;
      slot.closed = true;
      slot.closedReason = MonthCalendarHelper.HOLIDAY_LABEL || 'Nghỉ lễ';
      slot.status = 'closed';
      if (prevStatus === 'full') {
        summary.fullShifts = Math.max(0, (summary.fullShifts || 0) - 1);
      } else if (prevStatus === 'partial') {
        summary.partialShifts = Math.max(0, (summary.partialShifts || 0) - 1);
      } else {
        summary.emptyShifts = Math.max(0, (summary.emptyShifts || 0) - 1);
      }
    });

    if (closed === 0) return weekResult;
    summary.closedShifts = (summary.closedShifts || 0) + closed;
    summary.totalShifts = Math.max(0, (summary.totalShifts || SHIFTS.length) - closed);
    weekResult.summary = summary;

    const roster = Array.isArray(students) ? students : [];
    if (roster.length > 0) {
      weekResult.unassignedMembers = roster.filter(
        s => s && ((stats[s.id] && stats[s.id].assignedCount) || 0) === 0
      );
      summary.unassignedStudentsCount = weekResult.unassignedMembers.length;
      // Cảnh báo "chưa được xếp ca nào" đã được sinh TRƯỚC khi đóng ô, nên
      // con số trong câu chữ có thể lệch với summary sau khi trả lại ca.
      // Viết lại (hoặc bỏ) đúng một cảnh báo đó để giao diện không hiển thị
      // hai con số khác nhau cho cùng một việc.
      const warnings = Array.isArray(weekResult.warnings) ? weekResult.warnings : null;
      if (warnings) {
        const at = warnings.findIndex(
          w => typeof w === 'string' && w.includes(UNASSIGNED_WEEK_WARNING_MARK)
        );
        if (at >= 0) {
          if (weekResult.unassignedMembers.length > 0) {
            warnings[at] = `Có ${weekResult.unassignedMembers.length} ${UNASSIGNED_WEEK_WARNING_MARK}`;
          } else {
            warnings.splice(at, 1);
          }
        }
      }
    }
    return weekResult;
  }

  function attachWeekAliases(target, weeks) {
    // Bộ bí danh LUÔN có đủ week1..week5 (MAX_WEEKS), tuần không tồn tại thì
    // là null. Mã cũ đọc thẳng result.week4; mã mới đọc result.week5 — cả hai
    // phải nhận một giá trị XÁC ĐỊNH ở mọi tháng, chứ không phải chỗ thì null
    // chỗ thì undefined (đúng loại nhầm lẫn đã gây ra lỗi tuần 5).
    const list = Array.isArray(weeks) ? weeks : [];
    const total = Math.max(MonthCalendarHelper.MAX_WEEKS || 5, list.length);
    for (let w = 1; w <= total; w++) {
      Object.defineProperty(target, `week${w}`, {
        value: list[w - 1] || null,
        enumerable: false,
        writable: true,
        configurable: true
      });
    }
    return target;
  }

  /**
   * XẾP LỊCH ĐA TUẦN / TRỌN VẸN 1 THÁNG (solveMultiWeekSchedule / runMonthSchedule)
   * Tối ưu hóa phân bổ công bằng tuyệt đối (Fairness & Anti-Starvation):
   * - Mỗi ca đúng 1 Người Cũ + 1 Người Mới
   * - Xoay vòng qua các tuần (N = 4 hoặc 5 tuần = 1 tháng = 40 hoặc 50 ca, lấy
   *   từ MonthCalendarHelper.getWeekCount; ngày nghỉ lễ bị trừ ra)
   * - Hỗ trợ đăng ký ca rảnh trọn tháng có ngày cụ thể (monthlyAvailableShifts)
   * - Người có ít ca ở các tuần trước được đẩy lên ưu tiên cao nhất ở tuần sau
   * - Đảm bảo mọi sinh viên đăng ký đều được phân công trực công bằng
   *
   * CÔNG BẰNG LIÊN THÁNG (`options.historicalCounts`)
   * ------------------------------------------------
   * `options.historicalCounts` = { [studentId]: số ca TRUNG BÌNH MỖI THÁNG của
   * các tháng trước }. Bỏ trống (hoặc {}) thì kết quả GIỐNG HỆT bản không có
   * tính năng này — đây là điều kiện để công tắc ở giao diện tắt được hoàn toàn.
   * Giao diện dựng bản đồ này từ lịch CHỐT của các tháng đã lưu
   * (xem buildHistoricalShiftCounts trong js/admin.js).
   *
   * Nó chỉ tác động vào BẬC 4 (công bằng lồi) của bộ giải luồng và vào thứ tự
   * ưu tiên giữa các tuần, nên:
   *   - vẫn lấp đủ số chỗ trực như cũ (bậc 0 = max-flow không đổi),
   *   - vẫn chống đói ca trong tháng này trước (bậc 2),
   *   - vẫn tôn trọng ưu tiên nhóm (bậc 3).
   * Chế độ 'random' KHÔNG đi qua bộ giải luồng nên không xét lịch sử (bản chất
   * của nó là ngẫu nhiên).
   *
   * Và nó được GIẢM CHẤN: xem dampenHistoryBias — độ lệch lịch sử của mỗi người
   * bị chặn ở ±0.3 × (tổng chỗ trực / số CTV), nên một tháng bất thường không
   * thể bị bù hết trong đúng một tháng (điều đó chỉ đổi chiều bất công).
   *
   * LƯU Ý về công bằng liên tháng khi trộn tháng 4 và 5 tuần: bản đồ
   * options.historicalCounts phải đã được quy về đơn vị "ca / 4 tuần" bằng
   * normalizeMonthCountsPerFourWeeks TRƯỚC khi truyền vào (một tháng 5 tuần
   * có nhiều chỗ trực hơn 25%). Bộ xếp không tự quy đổi được vì nó chỉ nhận
   * con số trung bình, không biết mỗi tháng nguồn dài bao nhiêu tuần.
   *
   * @param {Array<object>} allStudents - danh sách CTV
   * @param {number|null} totalWeeks - CHỈ để đè cho chu kỳ NGẮN HƠN (đường gọi
   *   cũ / kiểm thử). Bỏ trống (null/undefined) là cách dùng đúng: số tuần lấy
   *   từ lịch tháng. Giá trị lớn hơn số tuần thật bị kẹp lại kèm cảnh báo.
   * @param {number} year
   * @param {number} month
   * @param {object} [options]
   */
  function solveMultiWeekSchedule(allStudents, totalWeeks, year = 2026, month = 10, options) {
    const normalizeWarnings = [];
    const safeStudents = normalizeStudents(allStudents, normalizeWarnings);
    const calendarWeeks = MonthCalendarHelper.getMonthWeeks(year, month);

    // SỐ TUẦN lấy từ LỊCH của tháng (4 hoặc 5) — không hardcode 4 nữa.
    // `totalWeeks` chỉ còn là tham số ĐÈ cho các đường gọi cũ/kiểm thử muốn
    // một chu kỳ NGẮN HƠN (vd 2 tuần); nó KHÔNG bao giờ được vượt số tuần
    // thật, vì tuần vượt ra sẽ không có calendarInfo và mọi ca trong đó rơi
    // vào ngày không tồn tại. Lệch với lịch thật thì phải CẢNH BÁO chứ không
    // im lặng xếp thiếu/thừa tuần (đây là chỗ tháng 12/2026 từng mất tuần 5).
    const safeMonth = parseInt(month, 10) || 10;
    const safeYear = parseInt(year, 10) || 2026;
    const requestedWeeks = parseInt(totalWeeks, 10);
    const hasRequest = Number.isFinite(requestedWeeks) && requestedWeeks > 0;
    const numWeeks = hasRequest
      ? Math.min(requestedWeeks, calendarWeeks.length)
      : calendarWeeks.length;
    if (hasRequest && requestedWeeks !== calendarWeeks.length) {
      normalizeWarnings.push(
        `Yêu cầu xếp ${requestedWeeks} tuần nhưng tháng ${safeMonth}/${safeYear} có `
        + `${calendarWeeks.length} tuần — đã xếp ${numWeeks} tuần. Lịch tháng phải để `
        + 'bộ xếp tự lấy số tuần từ lịch (MonthCalendarHelper), đừng truyền số tuần.'
      );
    }

    // NGÀY NGHỈ LỄ: ô ca của ngày đóng cửa có capacity 0, không ai được xếp
    // vào, và KHÔNG bị đếm là ca thiếu người.
    const closedByWeek = {};
    let closedSlotCount = 0;
    for (let w = 1; w <= numWeeks; w++) {
      const info = calendarWeeks[w - 1] || null;
      const ids = (typeof MonthCalendarHelper.getHolidayShiftIds === 'function'
        ? MonthCalendarHelper.getHolidayShiftIds(info)
        : []).filter(id => SHIFT_MAP[id]);
      closedByWeek[w] = ids;
      closedSlotCount += ids.length;
    }
    const totalShiftsInMonth = Math.max(0, numWeeks * SHIFTS.length - closedSlotCount);

    // Trường hợp biên: Danh sách sinh viên rỗng
    if (safeStudents.length === 0) {
      const emptyWeeks = [];
      for (let w = 1; w <= numWeeks; w++) {
        const emptyWeek = solveWeeklySchedule([], [], {}, options);
        emptyWeek.weekNumber = w;
        emptyWeek.calendarInfo = calendarWeeks[w - 1] || null;
        emptyWeek.closedShiftIds = (closedByWeek[w] || []).slice();
        markClosedShifts(emptyWeek, closedByWeek[w], []);
        emptyWeeks.push(emptyWeek);
      }
      const emptyResult = {
        success: true,
        timestamp: Date.now(),
        totalWeeks: numWeeks,
        year: parseInt(year, 10) || 2026,
        month: parseInt(month, 10) || 10,
        calendarWeeks,
        weeks: emptyWeeks,
        combinedStats: {},
        totalStudents: 0,
        uniqueAssignedCount: 0,
        totalShiftsInMonth,
        closedShiftsInMonth: closedSlotCount,
        unassignedMonthMembers: [],
        warnings: ['Danh sách sinh viên rỗng. Không có ca trực nào được phân bổ trong chu kỳ.'].concat(normalizeWarnings)
      };
      attachWeekAliases(emptyResult, emptyWeeks);
      return emptyResult;
    }

    const historicalCounts = {};
    safeStudents.forEach(s => {
      historicalCounts[s.id] = 0;
    });

    const weeks = [];

    // Dành trước một ca trong CẢ THÁNG cho mỗi người Mới. Ghép cặp cực đại
    // có thể dời người rảnh nhiều ca để nhường ca duy nhất của người khác.
    // Không lặp lại quota này mỗi tuần; các ca còn lại ưu tiên người Cũ.
    // ----------------------------------------------------------------------
    // Ô ĐÃ GÁN TAY ("gán tay") — thu thập MỘT LẦN cho MỌI chế độ.
    //
    // ⚠️ BUG ĐÃ SỬA: trước đây chỉ chế độ 'new-first' biết tới options.manualSlots.
    // Mọi chế độ khác (kể cả toàn bộ đường 1 người/ca) xếp auto vào CẢ những ô
    // mà ngay sau đó giao diện ghi đè lại bằng người đã gán tay
    // (reapplyManualSlots). Hậu quả thật:
    //   (a) suất trực auto ở ô đó bị bỏ đi trong im lặng -> có người lẽ ra
    //       được 1 ca lại thành 0 ca dù vẫn còn chỗ,
    //   (b) người được gán tay bị auto xếp thêm một ca khác CÙNG NGÀY (bộ xếp
    //       không biết họ đã trực ngày đó) -> trực cả sáng + chiều,
    //   (c) cân bằng số ca tính trên các chỗ không thật sự được dùng.
    // Nay mọi chế độ đều coi ô gán tay là ĐÃ XẾP: không xếp lại, khoá ngày đó
    // cho người được gán, và tính số ca ấy vào cân bằng cả tuần và cả tháng.
    //
    // Chỉ công nhận ô mà MỌI id còn trong danh sách CTV — đúng quy tắc của
    // reapplyManualSlots (ô tham chiếu người đã bị xoá sẽ bị bỏ qua, nên auto
    // vẫn phải điền ô ấy). Ô gán tay rỗng (admin cố ý để trống) vẫn là ô cố
    // định, vì reapply cũng sẽ xoá sạch ô đó.
    // ----------------------------------------------------------------------
    const knownIds = new Set(safeStudents.map(s => s.id));
    const fixedSlots = new Set();
    const alreadyAssigned = new Set();
    const manualByWeek = {};
    // Ô gán tay thuộc một tuần KHÔNG CÒN TỒN TẠI (đổi luật lịch, đổi tháng,
    // phục hồi bản sao lưu cũ) trước đây bị bỏ trong im lặng. Phải báo cho
    // người dùng: đó là ca đã được quyết định bằng tay mà họ sẽ không thấy nữa.
    const droppedManualWeeks = [];
    const droppedManualHolidays = [];
    Object.entries((options && options.manualSlots) || {}).forEach(([week, slots]) => {
      if (!/^\d+$/.test(week)) return;
      const outOfRange = Number(week) < 1 || Number(week) > numWeeks;
      if (outOfRange) {
        const n = Object.keys(slots || {}).length;
        if (n > 0) droppedManualWeeks.push(`tuần ${Number(week)} (${n} ca)`);
        return;
      }
      const w = Number(week);
      const closedHere = new Set(closedByWeek[w] || []);
      Object.entries(slots || {}).forEach(([shiftId, record]) => {
        if (!SHIFT_MAP[shiftId] || !record) return;
        // Ca gán tay rơi vào NGÀY NGHỈ LỄ: ca đó không tồn tại, nên không
        // được tính vào số ca của ai (bảng công, cân bằng tuần sau) — nếu
        // tính thì người đó bị trừ oan một ca họ không hề trực.
        if (closedHere.has(shiftId)) {
          droppedManualHolidays.push(`tuần ${w} - ${getShiftName(shiftId, false)}`);
          return;
        }
        const ids = [record.oldId, record.newId, record.thirdId].filter(Boolean);
        if (ids.some(id => !knownIds.has(id))) return;
        fixedSlots.add(`${w}:${shiftId}`);
        if (!manualByWeek[w]) manualByWeek[w] = { shiftIds: [], blockedDays: {}, counts: {} };
        manualByWeek[w].shiftIds.push(shiftId);
        const dayKey = SHIFT_MAP[shiftId].dayKey;
        ids.forEach(id => {
          alreadyAssigned.add(id);
          if (!manualByWeek[w].blockedDays[id]) manualByWeek[w].blockedDays[id] = [];
          if (!manualByWeek[w].blockedDays[id].includes(dayKey)) {
            manualByWeek[w].blockedDays[id].push(dayKey);
          }
          manualByWeek[w].counts[id] = (manualByWeek[w].counts[id] || 0) + 1;
        });
      });
    });

    if (droppedManualWeeks.length > 0) {
      normalizeWarnings.push(
        `Tháng ${safeMonth}/${safeYear} chỉ có ${numWeeks} tuần nên các ca gán tay sau đã bị `
        + `bỏ qua: ${droppedManualWeeks.join(', ')}. Hãy gán lại theo đúng tuần của lịch mới.`
      );
    }
    if (droppedManualHolidays.length > 0) {
      normalizeWarnings.push(
        `${MonthCalendarHelper.HOLIDAY_LABEL}: các ca gán tay sau rơi vào ngày nghỉ nên không `
        + `được tính: ${droppedManualHolidays.join(', ')}.`
      );
    }

    // Ô ngày nghỉ lễ cũng là ô CỐ ĐỊNH (capacity 0): bộ giải luồng và mọi
    // đường xếp đều phải bỏ qua, và nó không chiếm chỗ trực nào.
    for (let w = 1; w <= numWeeks; w++) {
      (closedByWeek[w] || []).forEach(shiftId => fixedSlots.add(`${w}:${shiftId}`));
    }

    // Trần ưu tiên nhóm tính trên số chỗ trực auto THẬT CÒN LẠI của cả tháng.
    const capPerShift = (options && options.peoplePerShift === 1) ? 1 : 2;
    const autoPlaces = Math.max(
      0, (numWeeks * SHIFTS.length - fixedSlots.size) * capPerShift
    );
    const monthPriorityLimit = Number.isFinite(options && options.priorityLimit)
      ? options.priorityLimit
      : computePriorityLimit(autoPlaces, safeStudents);

    // Công bằng LIÊN THÁNG — tách hẳn khỏi `historicalCounts` (số ca lũy kế
    // TRONG tháng này). Hai đại lượng không được trộn: `historicalCounts` còn
    // là đầu vào của cờ chống đói ca (total === 0) và trần ưu tiên nhóm bên
    // makeFairnessScorer, nên cộng lịch sử vào đó sẽ khiến mọi người bị coi là
    // "đã có ca" ngay từ đầu tháng.
    //
    // GIẢM CHẤN: độ lệch lịch sử bị chặn ở ±0.3 suất chia đều (suất chia đều =
    // autoPlaces / số CTV), nên một tháng chỉ bù được một phần, phần dư chảy
    // sang tháng sau. Xem dampenHistoryBias để biết vì sao phải chặn.
    const monthHistoryBias = dampenHistoryBias(
      (options && options.historicalCounts) || {},
      safeStudents.map(s => s.id),
      autoPlaces
    );

    // Bản kế hoạch TỐI ƯU cho CẢ CHU KỲ: giải một mạng luồng duy nhất cho mọi
    // tuần cùng lúc, nên việc xếp tuần 1 đã tính tới hệ quả ở tuần 4 (greedy
    // theo tuần trước đây không làm được điều này).
    const manualMonthCounts = {};
    Object.values(manualByWeek).forEach(weekInfo => {
      Object.entries(weekInfo.counts).forEach(([id, n]) => {
        manualMonthCounts[id] = (manualMonthCounts[id] || 0) + n;
      });
    });
    const cycleFlowPlan = flowApplies(options)
      ? buildCycleFlowPlan(
        safeStudents,
        numWeeks,
        Object.assign({}, options, { priorityLimit: monthPriorityLimit }),
        {
          availForWeek: (student, week) => getAvailableShiftsForWeek(student, week),
          fixedSlots,
          blockedDays: Object.fromEntries(
            Object.entries(manualByWeek).map(([w, info]) => [w, info.blockedDays])
          ),
          baseCounts: manualMonthCounts,
          historyCounts: monthHistoryBias
        }
      )
      : null;

    let newMemberMatches = null;
    if (!cycleFlowPlan && options && options.peoplePerShift === 1 && options.schedulingMode === 'new-first') {
      const monthSlotIds = Array.from({ length: numWeeks }, (_, i) =>
        SHIFTS.map(s => `${i + 1}:${s.id}`)).flat().filter(id => !fixedSlots.has(id));
      const newMembers = safeStudents.filter(s => s.role === 'new' && !alreadyAssigned.has(s.id)).map(s => ({
        ...s,
        availableShifts: Array.from({ length: numWeeks }, (_, i) => {
          return getAvailableShiftsForWeek(s, i + 1).map(id => `${i + 1}:${id}`);
        }).flat()
      }));
      newMemberMatches = maxBipartiteMatch(newMembers, monthSlotIds);
    }

    // Lặp qua từng tuần trong chu kỳ
    for (let w = 1; w <= numWeeks; w++) {
      const weekStudents = safeStudents.map(s => ({
        ...s,
        availableShifts: getAvailableShiftsForWeek(s, w)
      }));

      // Ưu tiên những bạn có ít ca lũy kế nhất trong các tuần trước (chống đói ca)
      // Cộng cả lịch sử liên tháng: người tháng trước trực nhiều thì tháng này
      // xuống sau trong hàng đợi (bản đồ rỗng -> y hệt thứ tự cũ).
      const priorityIds = [...weekStudents]
        .sort((a, b) => {
          const diff = ((historicalCounts[a.id] || 0) + (monthHistoryBias[a.id] || 0))
            - ((historicalCounts[b.id] || 0) + (monthHistoryBias[b.id] || 0));
          if (diff !== 0) return diff;
          // Tie-breaker: ưu tiên người có ít lựa chọn ca hơn trước trong tuần này
          return (a.availableShifts?.length || 0) - (b.availableShifts?.length || 0);
        })
        .map(s => s.id);

      const weekManual = manualByWeek[w] || { shiftIds: [], blockedDays: {}, counts: {} };
      const weekClosed = closedByWeek[w] || [];
      const weekOptions = {
        ...options,
        priorityLimit: monthPriorityLimit,
        fixedShiftIds: weekManual.shiftIds.concat(weekClosed),
        blockedDays: weekManual.blockedDays,
        preassignedCounts: weekManual.counts,
        weekPlan: cycleFlowPlan ? narrowFlowPlanToWeek(cycleFlowPlan, w) : null
      };
      if (newMemberMatches) {
        weekOptions.reservedNewAssignments = Object.fromEntries(Object.entries(newMemberMatches)
          .filter(([key]) => key.startsWith(`${w}:`))
          .map(([key, id]) => [key.split(':')[1], id]));
      }
      const weekSchedule = solveWeeklySchedule(weekStudents, priorityIds, historicalCounts, weekOptions);
      weekSchedule.weekNumber = w;
      weekSchedule.calendarInfo = calendarWeeks[w - 1] || null;
      // Mã ca ĐÓNG CỬA của tuần này được LƯU LẠI cùng lịch: tháng đã chốt
      // phải hiển thị đúng "Nghỉ lễ" mà không cần tính lại lịch (xem D3 —
      // lịch đã lưu là nguồn sự thật của chính nó).
      weekSchedule.closedShiftIds = weekClosed.slice();
      // Đóng ô ngày lễ TRƯỚC khi cộng số ca lũy kế bên dưới.
      markClosedShifts(weekSchedule, weekClosed, safeStudents);
      weeks.push(weekSchedule);

      // Cập nhật số ca lũy kế sau tuần này. Ca gán tay của tuần này cũng được
      // cộng vào: nó không nằm trong studentStats (auto đã bỏ qua ô đó) nhưng
      // vẫn là ca người đó phải trực, nên phải tính khi cân bằng tuần sau.
      safeStudents.forEach(s => {
        const assignedInWeek = weekSchedule.studentStats[s.id]?.assignedCount || 0;
        historicalCounts[s.id] = (historicalCounts[s.id] || 0)
          + assignedInWeek + (weekManual.counts[s.id] || 0);
      });
    }

    // Thống kê tổng hợp số ca qua các tuần
    const combinedStats = {};
    safeStudents.forEach(s => {
      const countsPerWeek = weeks.map(w => w.studentStats[s.id]?.assignedCount || 0);
      const total = countsPerWeek.reduce((sum, val) => sum + val, 0);

      combinedStats[s.id] = {
        // Không nhân bản hồ sơ sinh viên (đã có trong students đầu vào),
        // giữ payload đồng bộ gọn nhẹ hơn ~50%.
        studentId: s.id,
        fullName: s.fullName,
        role: s.role,
        // GIỮ week1Count..week4Count: mọi tháng đã đồng bộ lên Cloud và bảng
        // thống kê của trang quản trị đang đọc đúng 4 trường này. Tháng 5
        // tuần được thêm week5Count. `countsPerWeek` là trường CHÍNH THỨC cho
        // mọi mã mới (dài đúng N).
        week1Count: countsPerWeek[0] || 0,
        week2Count: countsPerWeek[1] || 0,
        week3Count: countsPerWeek[2] || 0,
        week4Count: countsPerWeek[3] || 0,
        countsPerWeek,
        totalTwoWeeks: (countsPerWeek[0] || 0) + (countsPerWeek[1] || 0),
        totalMonthCount: total,
        totalCount: total
      };
      for (let i = 4; i < countsPerWeek.length; i++) {
        combinedStats[s.id][`week${i + 1}Count`] = countsPerWeek[i] || 0;
      }
    });

    const uniqueAssignedCount = Object.values(combinedStats).filter(st => st.totalCount > 0).length;
    const unassignedMonthMembers = safeStudents.filter(s => (combinedStats[s.id]?.totalCount || 0) === 0);

    const monthWarnings = [...normalizeWarnings];

    // ⚠️ THIẾU: gom cảnh báo của TỪNG TUẦN lên cấp tháng.
    // Trước đây monthWarnings chỉ nhận cảnh báo cấp tháng + normalize, còn
    // result.warnings của từng tuần (ví dụ "không còn ứng viên nào rảnh, buộc
    // phải xếp trùng ngày") bị bỏ rơi hoàn toàn. Giao diện chỉ đọc
    // result.warnings -> người dùng KHÔNG BAO GIỜ thấy những cảnh báo này,
    // dù dữ liệu lịch thực tế là bất khả thi.
    weeks.forEach(week => {
      (week.warnings || []).forEach(w => {
        // Gộp trùng lặp: nhiều tuần có thể sinh cùng một cảnh báo.
        const msg = `Tuần ${week.weekNumber}: ${w}`;
        if (!monthWarnings.includes(msg)) monthWarnings.push(msg);
      });
    });

    const anyRoleMode = !!(options && (options.anyRole || options.schedulingMode === 'random'
      || options.schedulingMode === 'new-first'));
    if (safeStudents.length < 2) {
      monthWarnings.push(anyRoleMode
        ? 'Tổng số sinh viên < 2 người, không thể xếp đủ 2 người cho mỗi ca.'
        : 'Tổng số sinh viên < 2 người, không thể hoàn thiện đủ các ca trực chuẩn (1 Cũ + 1 Mới).');
    }
    if (!anyRoleMode) {
      const totalOld = safeStudents.filter(s => s.role === 'old').length;
      const totalNew = safeStudents.filter(s => s.role === 'new').length;
      if (totalOld === 0) {
        monthWarnings.push('Toàn bộ chu kỳ thiếu nhóm Người Cũ. Tất cả các ca trực chỉ có Người Mới.');
      }
      if (totalNew === 0) {
        monthWarnings.push('Toàn bộ chu kỳ thiếu nhóm Người Mới. Tất cả các ca trực chỉ có Người Cũ.');
      }
    }
    if (unassignedMonthMembers.length > 0) {
      monthWarnings.push(`Có ${unassignedMonthMembers.length} sinh viên chưa được phân bổ ca nào trong cả chu kỳ ${numWeeks} tuần do đăng ký quá ít ca hoặc trùng ca cao điểm.`);
    }

    const result = {
      success: true,
      timestamp: Date.now(),
      totalWeeks: numWeeks,
      year: parseInt(year, 10) || 2026,
      month: parseInt(month, 10) || 10,
      calendarWeeks,
      weeks,
      combinedStats,
      totalStudents: safeStudents.length,
      uniqueAssignedCount,
      totalShiftsInMonth,
      closedShiftsInMonth: closedSlotCount,
      unassignedMonthMembers,
      warnings: monthWarnings
    };

    // Bí danh week1..week5 giữ tương thích với mã cũ (result.week1...).
    // Đánh dấu non-enumerable để JSON.stringify KHÔNG serialize trùng lặp
    // cùng dữ liệu với weeks[] — giảm ~50% dung lượng lưu trữ & payload Cloud.
    attachWeekAliases(result, weeks);

    return result;
  }

  // Bí danh tương thích ngược
  /**
   * MonthCalendarHelper: Tiện ích tính lịch dương hành chính N tuần (4 hoặc 5).
   *
   * Bản canonical nằm trong js/month_calendar.js. Trước đây file này định nghĩa
   * MỘT BẢN SAO riêng và chúng đã phân kỳ: bản trong đây thiếu kiểm tra khoảng
   * `arg2` nên gọi 1 tham số biến ra năm 2194 — mà bản này lại là bản thật sự
   * chạy trên trình duyệt (month_calendar.js được nạp trước, scheduler.js ghi đè).
   * Vì vậy chỉ giữ MỘT định nghĩa, ở đây.
   *
   * Nguồn lấy theo thứ tự: window (trình duyệt và sandbox eval),
   * rồi require('./month_calendar.js') (Node). Không có thì ném lỗi rõ ràng
   * ngay lúc nạp, thay vì âm thầm tính sai ngày tháng.
   */
  // Bí danh tương thích ngược
  function runMonthSchedule(allStudents, year = 2026, month = 10, options) {
    // KHÔNG truyền số tuần: solveMultiWeekSchedule lấy đúng N từ lịch tháng
    // (4 hoặc 5). Trước đây truyền cứng 4 nên tháng 5 tuần mất hẳn tuần cuối.
    return solveMultiWeekSchedule(allStudents, null, year, month, options);
  }

  // Tên cũ từ thời sản phẩm chạy 2 tuần; js/admin.js còn dùng làm đường lùi
  // khi runMonthSchedule chưa có. Phải lấy số tuần từ lịch y như runMonthSchedule,
  // nếu không đường lùi lại là đường làm mất tuần 5.
  function runTwoWeekSchedule(allStudents, year = 2026, month = 10, options) {
    return solveMultiWeekSchedule(allStudents, null, year, month, options);
  }
  function resolveMonthCalendarHelper() {
    if (typeof window !== 'undefined' && window.MonthCalendarHelper) {
      return window.MonthCalendarHelper;
    }
    try {
      // eslint-disable-next-line global-require
      return require('./month_calendar.js');
    } catch (e) {
      return null;
    }
  }

  const MonthCalendarHelper = resolveMonthCalendarHelper();

  if (!MonthCalendarHelper) {
    throw new Error(
      '[scheduler.js] MonthCalendarHelper chưa được nạp. Phải nạp js/month_calendar.js '
      + 'TRƯỚC js/scheduler.js (đúng như index.html và admin.html làm).'
    );
  }

  // Đóng gói đối tượng động cơ xếp ca chuẩn
  const SchedulerEngine = {
    SHIFTS,
    SHIFT_MAP,
    getShiftName,
    getAvailableShiftsForWeek,
    MonthCalendarHelper,
    solveWeeklySchedule,
    solveWeeklyScheduleAnyRole,
    solveMultiWeekSchedule,
    // Bí danh tương thích
    runAutoSchedule,
    runWeeklySchedule: solveWeeklySchedule,
    runTwoWeekSchedule,
    runMonthSchedule,
    scheduleGroupShifts,
    maxBipartiteMatch,
    // Trục "ưu tiên nhóm" — dùng chung với js/admin.js và bộ kiểm thử.
    GROUP_PRIORITY_VALUES,
    normalizeGroupPriority,
    computePriorityLimit,
    // Công bằng liên tháng — js/admin.js và bộ kiểm thử dùng chung trần/chuẩn hoá.
    MAX_FLOW_HISTORY_BIAS,
    normalizeHistoryBias,
    // Quy đổi số ca của tháng 4/5 tuần về đơn vị "ca / 4 tuần" trước khi
    // cân công bằng liên tháng. Nơi phải gọi: buildHistoricalShiftCounts
    // trong js/admin.js, ngay sau countAssignedShiftsByStudent(schedule):
    //   normalizeMonthCountsPerFourWeeks(counts, schedule.weeks.length)
    FAIRNESS_BASE_WEEKS,
    normalizeMonthCountsPerFourWeeks,
    countOpenShiftsInMonth,
    // Đóng ô ca ngày nghỉ lễ (capacity 0, không tính là ca thiếu người).
    markClosedShifts,
    // Giảm chấn: một tháng chỉ bù được tối đa ±30% suất chia đều.
    HISTORY_BIAS_SHARE_RATIO,
    dampenHistoryBias
  };

  // Xuất ra phạm vi toàn cục Browser và môi trường Node.js
  if (typeof window !== 'undefined') {
    window.SchedulerEngine = SchedulerEngine;
    window.MonthCalendarHelper = MonthCalendarHelper;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SchedulerEngine;
  }
})();
