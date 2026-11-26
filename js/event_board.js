/**
 * ==========================================================================
 * BẢNG SỰ KIỆN & SƠ ĐỒ GHẾ (dùng chung cho cả hai trang)
 * ==========================================================================
 * Module THUẦN: không đọc DOM, không đọc localStorage, không biết phân loại
 * cộng tác viên. Mọi thứ ở đây chỉ làm việc với "ghế" — một khoá cố định ghi
 * được MỘT lần trên Firebase. Hết ghế trống thì Rules từ chối ghi, nên sự
 * kiện TỰ ĐÓNG ở phía máy chủ chứ không phụ thuộc giao diện.
 *
 * Mã nhóm ghế là mã MỜ, do cán bộ sinh ngẫu nhiên theo từng sự kiện:
 *   - 'a' : một nhóm duy nhất, ai trong danh bạ cũng ngồi được.
 *   - 'p' / 'q' : hai nhóm hạn mức riêng. Mã nào ứng với nhóm nào CHỈ nằm ở
 *     dữ liệu riêng của cán bộ. Biết mình ngồi ghế 'p' ở sự kiện này không
 *     cho biết điều gì ở sự kiện khác.
 *
 * Nạp ở CẢ HAI trang, sau js/common.js, trước js/student.js / js/admin.js.
 */

(() => {
  'use strict';

  /** Nhóm ghế dùng khi không chia hạn mức. */
  const SEAT_GROUP_SINGLE = 'a';
  /** Hai nhóm ghế mờ khi có chia hạn mức. */
  const SEAT_GROUPS_SPLIT = ['p', 'q'];
  /** Trần kỹ thuật: khoá ghế chỉ có 1–3 chữ số (xem .validate của Rules). */
  const MAX_SEATS_PER_GROUP = 200;
  /** Số lần thử ghế tối đa trong một lượt đăng ký (chống vòng lặp dài). */
  const MAX_SEAT_ATTEMPTS = 12;

  const SEAT_KEY_PATTERN = /^([apq])([0-9]{1,3})$/;

  function toWholeNumber(value, fallback) {
    const n = Number(value);
    if (!isFinite(n)) return fallback;
    const rounded = Math.floor(n);
    if (rounded < 0) return fallback;
    return rounded;
  }

  function seatGroupOf(seatKey) {
    const m = SEAT_KEY_PATTERN.exec(String(seatKey || ''));
    return m ? m[1] : '';
  }

  function seatIndexOf(seatKey) {
    const m = SEAT_KEY_PATTERN.exec(String(seatKey || ''));
    return m ? parseInt(m[2], 10) : -1;
  }

  function isSeatKey(seatKey) {
    return SEAT_KEY_PATTERN.test(String(seatKey || ''));
  }

  /** Danh sách khoá ghế của một sơ đồ, xếp theo nhóm rồi theo số. */
  function seatKeys(seats) {
    if (!seats || typeof seats !== 'object') return [];
    return Object.keys(seats)
      .filter(key => seats[key] === true && isSeatKey(key))
      .sort((a, b) => {
        const ga = seatGroupOf(a);
        const gb = seatGroupOf(b);
        if (ga !== gb) return ga < gb ? -1 : 1;
        return seatIndexOf(a) - seatIndexOf(b);
      });
  }

  /**
   * Số ghế của từng nhóm theo yêu cầu.
   * @param {object} plan { mode:'any'|'split', capacity, groupSizes:{p,q} }
   * @returns {object} { a:n } hoặc { p:n, q:m }
   */
  function seatGroupSizes(plan) {
    const spec = plan && typeof plan === 'object' ? plan : {};
    if (spec.mode === 'split') {
      const sizes = spec.groupSizes && typeof spec.groupSizes === 'object' ? spec.groupSizes : {};
      const out = {};
      SEAT_GROUPS_SPLIT.forEach(group => {
        out[group] = Math.min(toWholeNumber(sizes[group], 0), MAX_SEATS_PER_GROUP);
      });
      return out;
    }
    const out = {};
    out[SEAT_GROUP_SINGLE] = Math.min(toWholeNumber(spec.capacity, 0), MAX_SEATS_PER_GROUP);
    return out;
  }

  /**
   * Sơ đồ ghế của một sự kiện: { a0:true, a1:true, … } hoặc
   * { p0:true, …, q0:true, … }. Đây chính là nhánh `seats` công bố cho mọi
   * người: nó chỉ nói CÓ bao nhiêu ghế, không nói ai ngồi ghế nào.
   */
  function buildSeatPlan(plan) {
    const sizes = seatGroupSizes(plan);
    const seats = {};
    Object.keys(sizes).sort().forEach(group => {
      for (let i = 0; i < sizes[group]; i++) {
        seats[group + i] = true;
      }
    });
    return seats;
  }

  /** Tổng số ghế của một sơ đồ. */
  function seatCount(seats) {
    return seatKeys(seats).length;
  }

  /**
   * Đổi sức chứa của một sự kiện ĐANG CÓ người.
   *
   * Tăng thì thêm khoá mới. Giảm thì CHỈ được bỏ ghế TRỐNG có số lớn nhất:
   * ghế đã có người mà bị bỏ khỏi `seats` vẫn hợp lệ trên Cloud (Rules chỉ
   * kiểm lúc ghi), nên bỏ bừa sẽ làm sức chứa hiển thị khác sức chứa thật.
   * Không đủ ghế trống để bỏ thì trả về lỗi, giao diện yêu cầu gỡ người trước.
   *
   * @param {object} currentSeats Sơ đồ hiện tại.
   * @param {object} plan Sức chứa mong muốn (như buildSeatPlan).
   * @param {object} seatMap Ghế đã có người: { a0:'<uid>', … }.
   * @returns {{seats:object, removed:string[], added:string[], error:string}}
   */
  function resizeSeatPlan(currentSeats, plan, seatMap) {
    const taken = seatMap && typeof seatMap === 'object' ? seatMap : {};
    const sizes = seatGroupSizes(plan);
    const existing = seatKeys(currentSeats);
    const seats = {};
    const removed = [];
    const added = [];
    const blocked = [];

    const byGroup = {};
    existing.forEach(key => {
      const group = seatGroupOf(key);
      if (!byGroup[group]) byGroup[group] = [];
      byGroup[group].push(key);
    });

    // Nhóm không còn trong sơ đồ mới (ví dụ đổi từ hai nhóm về một nhóm) cũng
    // phải đi qua đúng luật trên: chỉ bỏ được khi không còn ai ngồi.
    const groups = new Set(Object.keys(sizes).concat(Object.keys(byGroup)));
    Array.from(groups).sort().forEach(group => {
      const want = toWholeNumber(sizes[group], 0);
      const have = (byGroup[group] || []).length;
      for (let i = 0; i < Math.max(want, have); i++) {
        const key = group + i;
        const isTaken = Object.prototype.hasOwnProperty.call(taken, key)
          && taken[key] !== null && taken[key] !== undefined && taken[key] !== '';
        if (i < want) {
          seats[key] = true;
          if (i >= have) added.push(key);
          continue;
        }
        if (isTaken) {
          blocked.push(key);
          seats[key] = true;
        } else if (i < have) {
          removed.push(key);
        }
      }
    });

    let error = '';
    if (blocked.length > 0) {
      error = 'Không giảm được sức chứa: còn ' + blocked.length
        + ' chỗ đã có người đăng ký. Hãy gỡ người khỏi danh sách đăng ký trước.';
    }
    return { seats, removed, added, blocked, error };
  }

  /** Số ghế của sơ đồ đã có người (chỉ đếm ghế nằm trong sơ đồ). */
  function countTaken(seats, seatMap, group) {
    const taken = seatMap && typeof seatMap === 'object' ? seatMap : {};
    return seatKeys(seats).filter(key => {
      if (group && seatGroupOf(key) !== group && seatGroupOf(key) !== SEAT_GROUP_SINGLE) return false;
      const value = taken[key];
      return value !== null && value !== undefined && value !== '';
    }).length;
  }

  /** Số ghế còn trống. `group` có thì chỉ đếm nhóm đó (+ nhóm chung). */
  function countFree(seats, seatMap, group) {
    return freeSeats(seats, seatMap, group).length;
  }

  /** Khoá của mọi ghế còn trống, theo thứ tự ổn định. */
  function freeSeats(seats, seatMap, group) {
    const taken = seatMap && typeof seatMap === 'object' ? seatMap : {};
    return seatKeys(seats).filter(key => {
      if (group && seatGroupOf(key) !== group && seatGroupOf(key) !== SEAT_GROUP_SINGLE) return false;
      const value = taken[key];
      return value === null || value === undefined || value === '';
    });
  }

  /** Tổng số ghế thuộc nhóm `group` (+ nhóm chung) trong sơ đồ. */
  function countSeatsInGroup(seats, group) {
    return seatKeys(seats).filter(key => {
      if (!group) return true;
      return seatGroupOf(key) === group || seatGroupOf(key) === SEAT_GROUP_SINGLE;
    }).length;
  }

  /**
   * Ghế của chính mình trong một sự kiện.
   * Ưu tiên bản ghi đăng ký (đọc được nhờ `mssv_owner`), sau đó mới dò theo uid
   * trong nhánh ghế — vì đổi máy/trình duyệt thì uid cũ không còn là của mình.
   */
  function mySeat(seatMap, myUid, myReg) {
    if (myReg && typeof myReg === 'object' && isSeatKey(myReg.seat)) return String(myReg.seat);
    const taken = seatMap && typeof seatMap === 'object' ? seatMap : {};
    if (!myUid) return '';
    const keys = Object.keys(taken).filter(isSeatKey).sort();
    for (let i = 0; i < keys.length; i++) {
      if (taken[keys[i]] === myUid) return keys[i];
    }
    return '';
  }

  /**
   * Trạng thái một sự kiện với MỘT người xem.
   * Thứ tự ưu tiên: đã đăng ký → đã đóng → hết hạn → đủ người → đang mở.
   *
   * @param {object} board Bản ghi `tvts_public/eventBoard/{id}`.
   * @param {object} seatMap Ghế đã có người.
   * @param {number} now Mốc thời gian (ms).
   * @param {string} myUid uid phiên hiện tại.
   * @param {object} myReg Bản ghi đăng ký của mình (nếu đọc được).
   * @param {string} group Mã nhóm ghế của chính mình (nếu biết).
   * @returns {'registered'|'closed'|'expired'|'full'|'open'}
   */
  function statusOf(board, seatMap, now, myUid, myReg, group) {
    const entry = board && typeof board === 'object' ? board : {};
    if (mySeat(seatMap, myUid, myReg)) return 'registered';
    if (entry.open !== true) return 'closed';
    const deadline = Number(entry.deadline);
    const stamp = Number(now) || 0;
    if (isFinite(deadline) && deadline > 0 && stamp >= deadline) return 'expired';
    if (countFree(entry.seats, seatMap, group) <= 0) return 'full';
    return 'open';
  }

  /** Sinh viên còn huỷ/đổi được không: chỉ trước khi đăng ký đóng. */
  function canCancel(board, now) {
    const entry = board && typeof board === 'object' ? board : {};
    if (entry.open !== true) return false;
    const deadline = Number(entry.deadline);
    const stamp = Number(now) || 0;
    if (isFinite(deadline) && deadline > 0 && stamp >= deadline) return false;
    return true;
  }

  /**
   * Thứ tự thử ghế: chỉ ghế TRỐNG, XÁO TRỘN.
   *
   * Xáo trộn để hai người bấm cùng lúc không luôn tranh đúng một ghế, và để
   * thứ tự thử không hé ra quy luật nhóm nào trước nhóm nào.
   *
   * @param {object} seats Sơ đồ ghế.
   * @param {object} seatMap Ghế đã có người.
   * @param {function} rng Hàm sinh số [0,1) (truyền vào để test được).
   * @param {string} group Mã nhóm của người đăng ký (nếu biết).
   */
  function seatAttemptOrder(seats, seatMap, rng, group) {
    const pool = freeSeats(seats, seatMap, group);
    const random = typeof rng === 'function' ? rng : Math.random;
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    return pool.slice(0, MAX_SEAT_ATTEMPTS);
  }

  /**
   * Ba khoá của một lượt đăng ký, gửi trong MỘT lần PATCH `tvts_requests.json`.
   * Rules kiểm chéo ba khoá trỏ về nhau, nên thiếu một khoá là cả PATCH bị từ
   * chối — không bao giờ có ghế "mồ côi".
   */
  function buildRegisterPatch(eventId, seat, mssv, uid, fullName) {
    const id = String(eventId || '');
    const seatKey = String(seat || '');
    const studentId = String(mssv || '');
    const reg = {
      seat: seatKey,
      uid: String(uid || ''),
      at: { '.sv': 'timestamp' }
    };
    const name = String(fullName || '').trim();
    if (name) reg.fullName = name.slice(0, 200);
    const patch = {};
    patch['event_seats/' + id + '/' + seatKey] = String(uid || '');
    patch['event_seat_mssv/' + id + '/' + seatKey] = studentId;
    patch['event_regs/' + id + '/' + studentId] = reg;
    return patch;
  }

  /** Huỷ đăng ký: đúng ba khoá đó về null trong một lần PATCH. */
  function buildCancelPatch(eventId, seat, mssv) {
    const id = String(eventId || '');
    const seatKey = String(seat || '');
    const studentId = String(mssv || '');
    const patch = {};
    patch['event_seats/' + id + '/' + seatKey] = null;
    patch['event_seat_mssv/' + id + '/' + seatKey] = null;
    patch['event_regs/' + id + '/' + studentId] = null;
    return patch;
  }

  const VI_WEEKDAYS = ['Chủ Nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /** "17:00 thứ Sáu 05/12/2026" — viết rõ, không dùng "còn 2 ngày". */
  function formatDeadlineVi(ms) {
    const stamp = Number(ms);
    if (!isFinite(stamp) || stamp <= 0) return '';
    const d = new Date(stamp);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes())
      + ' ' + VI_WEEKDAYS[d.getDay()]
      + ' ' + pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  /** "Sáng (07:30 - 11:30)" từ buổi + giờ tự nhập. */
  function formatTimeRangeVi(board) {
    const entry = board && typeof board === 'object' ? board : {};
    const start = String(entry.startTime || '').trim();
    const end = String(entry.endTime || '').trim();
    const label = entry.timeOfDay === 'afternoon'
      ? 'Chiều'
      : (entry.timeOfDay === 'fullday' ? 'Cả ngày' : 'Sáng');
    if (start && end) return label + ' (' + start + ' - ' + end + ')';
    if (start) return label + ' (từ ' + start + ')';
    return label;
  }

  /**
   * Danh sách sự kiện để hiển thị: bỏ sự kiện đã qua hơn một ngày, xếp theo
   * ngày tăng dần rồi theo tên.
   */
  function listBoardEvents(boardMap, now) {
    const map = boardMap && typeof boardMap === 'object' ? boardMap : {};
    const stamp = Number(now) || Date.now();
    const cutoff = new Date(stamp);
    cutoff.setHours(0, 0, 0, 0);
    const cutoffMs = cutoff.getTime() - 24 * 60 * 60 * 1000;

    return Object.keys(map)
      .filter(id => map[id] && typeof map[id] === 'object')
      .map(id => Object.assign({ id: id }, map[id]))
      .filter(entry => {
        const dateText = String(entry.date || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return true;
        const parts = dateText.split('-');
        const day = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        return day.getTime() >= cutoffMs;
      })
      .sort((a, b) => {
        const da = String(a.date || '');
        const db = String(b.date || '');
        if (da !== db) return da < db ? -1 : 1;
        const ta = String(a.title || '');
        const tb = String(b.title || '');
        if (ta !== tb) return ta < tb ? -1 : 1;
        return String(a.id) < String(b.id) ? -1 : 1;
      });
  }

  window.EventBoard = {
    SEAT_GROUP_SINGLE,
    SEAT_GROUPS_SPLIT,
    MAX_SEATS_PER_GROUP,
    MAX_SEAT_ATTEMPTS,
    isSeatKey,
    seatGroupOf,
    seatIndexOf,
    seatKeys,
    seatGroupSizes,
    buildSeatPlan,
    seatCount,
    resizeSeatPlan,
    countTaken,
    countFree,
    freeSeats,
    countSeatsInGroup,
    mySeat,
    statusOf,
    canCancel,
    seatAttemptOrder,
    buildRegisterPatch,
    buildCancelPatch,
    formatDeadlineVi,
    formatTimeRangeVi,
    listBoardEvents
  };
})();
