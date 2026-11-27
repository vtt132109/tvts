/**
 * ==========================================================================
 * CLOUD SYNC MANAGER (Đồng Bộ Đám Mây Đa Thiết Bị - Firebase REST API)
 * ==========================================================================
 * Hỗ trợ đồng bộ hai chiều (Cloud ↔ LocalStorage) tự động giữa mọi máy tính,
 * điện thoại và các Tab Ẩn Danh (Incognito).
 * Hoạt động theo nguyên tắc Offline-First: Luôn dùng được bình thường khi mất mạng.
 */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    CLOUD_CONFIG: 'ts_scheduler_cloud_config',
    STUDENTS: 'ts_scheduler_students',
    SCHEDULE: 'ts_scheduler_schedule_result',
    TWO_WEEK_SCHEDULE: 'ts_scheduler_two_week_result',
    MONTH_SCHEDULE: 'ts_scheduler_month_result',
    REG_CONFIG: 'ts_scheduler_reg_config',
    ADMIN_USERS: 'ts_scheduler_admin_users',
    SWAP_REQUESTS: 'ts_scheduler_swap_requests',
    CLAIM_REQUESTS: 'ts_scheduler_claim_requests_v1',
    CLAIM_REJECTED: 'ts_scheduler_claim_rejected_v1',
    WEB_BACKUPS: 'ts_scheduler_web_backups_v1',
    EVENTS: 'ts_scheduler_events_v1',
    ALL_MONTHS: 'ts_scheduler_all_months_v1',
    AVAILABILITY_MONTH: 'ts_scheduler_availability_month_v1',
    SHIFT_CAPACITY: 'ts_scheduler_shift_capacity_v1',
    ACTIVE_MONTH: 'ts_scheduler_active_month_v1',
    // Đăng ký sự kiện trực tuyến (tasks/event-registration-plan.md).
    //
    // EVENT_REGS: bản sao danh sách đăng ký đọc từ `tvts_requests` để cán bộ
    //   xem/gỡ người. NGUỒN SỰ THẬT vẫn là `tvts_requests`, nên khoá này KHÔNG
    //   bao giờ được đẩy lên Cloud (không có trong buildPayload /
    //   buildPublicPayload) — đẩy lên là tự ghi đè dữ liệu người khác vừa gửi.
    // EVENT_BOARD: bảng sự kiện công khai (`tvts_public/eventBoard`) mà máy
    //   sinh viên kéo về. Chỉ chứa khoá đã lọt whitelist công khai.
    EVENT_REGS: 'ts_event_registrations_v1',
    EVENT_BOARD: 'ts_event_board_v1'
  };

  /**
   * Chuẩn hoá khoá tháng ca rảnh về 'YYYY-MM'.
   * Bản cũ ghi key này bằng JSON.stringify nên có thể là `"2026-11"`; nếu đem
   * so nguyên chuỗi, admin sẽ hiểu nhầm là tháng khác và xoá sạch ca rảnh.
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

  /** Đọc + tự chữa khoá tháng bị bọc ngoặc kép. */
  function readAvailabilityMonthRaw() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.AVAILABILITY_MONTH);
      const normalized = normalizeAvailabilityMonthKey(raw);
      if (normalized && normalized !== raw) {
        try {
          localStorage.setItem(STORAGE_KEYS.AVAILABILITY_MONTH, normalized);
        } catch (e) {}
      }
      return normalized;
    } catch (e) {
      return '';
    }
  }

  /** Ghi khoá tháng dạng chuỗi thô, không JSON.stringify. */
  function writeAvailabilityMonthRaw(value) {
    const normalized = normalizeAvailabilityMonthKey(value);
    if (!normalized) return false;
    try {
      localStorage.setItem(STORAGE_KEYS.AVAILABILITY_MONTH, normalized);
      return true;
    } catch (e) {
      return false;
    }
  }

  // Cấu hình đồng bộ mặc định (Tích hợp sẵn Cơ sở dữ liệu Firebase của Ban Tuyển Sinh)
  const DEFAULT_CONFIG = {
    enabled: true,
    provider: 'firebase',
    databaseUrl: 'https://vtt123-76e07-default-rtdb.firebaseio.com',
    // Web API Key của Firebase (Project settings > General > Web API Key).
    apiKey: '',
    // Tài khoản "đồng bộ văn phòng" (Firebase Authentication - Email/Password).
    // Nhập 1 lần trên mỗi máy; dùng để lấy ID token cho Rules `auth != null`.
    authEmail: '',
    authPassword: '',
    syncPath: 'tvts_production_data',
    // Nhánh CÔNG KHAI: trang sinh viên chỉ được ĐỌC (không PII).
    publicPath: 'tvts_public',
    // Nhánh YÊU CẦU: sinh viên ghi đăng ký ca & đề xuất đổi ca.
    // Ca rảnh được cán bộ nhận tự động; đề xuất đổi ca vẫn chờ duyệt.
    requestsPath: 'tvts_requests',
    // 'admin' | 'student' — trang sinh viên tự khai báo window.TVTS_CLOUD_ROLE.
    role: 'admin',
    autoSync: true,
    // App Check (reCAPTCHA v3): dán site key lấy từ Firebase Console >
    // App Check > Apps > (web app) > reCAPTCHA v3. Để trống = tắt App Check.
    // Khi bật, mọi request REST gửi kèm header X-Firebase-AppCheck.
    appCheckSiteKey: '',
    lastSyncTime: null,
    deviceId: ''
  };

  /**
   * Cache token App Check (sống ~1 giờ). Không ghi ra localStorage.
   * Tách khỏi authTokenCache để không ảnh hưởng luồng đăng nhập.
   */
  let appCheckTokenCache = { token: '', expiresAt: 0 };
  let appCheckInitPromise = null;

  /**
   * Cache ID token trong RAM (không ghi ra localStorage).
   * Token Firebase sống 1 giờ; hết hạn thì đăng nhập lại bằng email/mật khẩu
   * đã lưu trên máy — không cần refresh token.
   */
  let authTokenCache = { token: '', expiresAt: 0, email: '' };

  /** Thông báo lỗi dễ hiểu cho các mã lỗi Firebase Auth hay gặp. */
  function mapAuthError(code) {
    const c = String(code || '');
    if (c.includes('OPERATION_NOT_ALLOWED')) {
      return 'Firebase chưa bật đăng nhập Email/Password (Authentication > Sign-in method).';
    }
    if (c.includes('EMAIL_NOT_FOUND') || c.includes('INVALID_PASSWORD')
      || c.includes('INVALID_LOGIN_CREDENTIALS') || c.includes('INVALID_EMAIL')) {
      return 'Sai email hoặc mật khẩu tài khoản đồng bộ.';
    }
    if (c.includes('API_KEY_INVALID') || c.includes('API key not valid')) {
      return 'Web API Key không hợp lệ (Project settings > General > Web API Key).';
    }
    if (c.includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
      return 'Firebase tạm khoá do đăng nhập sai nhiều lần. Thử lại sau ít phút.';
    }
    if (c.includes('CONFIGURATION_NOT_FOUND')) {
      return 'Firebase Authentication chưa được khởi tạo cho dự án này.';
    }
    return 'Không đăng nhập được tài khoản đồng bộ: ' + c;
  }

  /** Bổ sung hướng dẫn khi Firebase trả 401/403 vì Rules. */
  function withAuthGuidance(message) {
    const msg = String(message || 'Lỗi kết nối Firebase Cloud');
    if (/401|403|Permission denied/i.test(msg)) {
      return msg
        + ' — Hãy đăng nhập Google bằng email đã được cấp quyền (staff_emails) hoặc UID trong /staff.';
    }
    return msg;
  }

  /**
   * Lấy đối tượng Auth của Firebase SDK (compat) nếu trang đã nạp SDK.
   * Trả về null khi trang không nạp SDK (ví dụ môi trường Node test).
   */
  function getFirebaseAuthSdk() {
    try {
      if (typeof window !== 'undefined'
        && window.firebase
        && typeof window.firebase.auth === 'function') {
        return window.firebase.auth();
      }
    } catch (e) {}
    return null;
  }

  /**
   * Khởi tạo Firebase SDK bằng cấu hình đang lưu (nếu trang đã nạp SDK).
   * Web API Key là thông tin CÔNG KHAI phía client, không phải bí mật.
   */
  function ensureFirebaseApp(cfg) {
    try {
      if (typeof window === 'undefined'
        || !window.firebase
        || typeof window.firebase.initializeApp !== 'function') {
        return null;
      }
      if (window.firebase.apps && window.firebase.apps.length > 0) {
        return window.firebase.app();
      }
      const apiKey = ((cfg && cfg.apiKey) || '').trim();
      if (!apiKey) return null;
      window.firebase.initializeApp({
        apiKey: apiKey,
        authDomain: (cfg && cfg.authDomain) || 'vtt123-76e07.firebaseapp.com',
        databaseURL: (cfg && cfg.databaseUrl) || DEFAULT_CONFIG.databaseUrl,
        projectId: (cfg && cfg.projectId) || 'vtt123-76e07'
      });
      return window.firebase.app();
    } catch (e) {
      console.warn('[CloudSync] Không khởi tạo được Firebase SDK:', e.message);
      return null;
    }
  }

  /** Thông tin người đang đăng nhập Firebase SDK (nếu có). */
  function getCurrentAuthUser() {
    // Khởi tạo app (nếu đã có Web API Key) để Firebase khôi phục phiên Google
    // sau khi tải lại trang.
    ensureFirebaseApp(getConfig());
    const auth = getFirebaseAuthSdk();
    const user = auth && auth.currentUser;
    if (!user) return null;
    return {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || '',
      photoURL: user.photoURL || '',
      isAnonymous: Boolean(user.isAnonymous)
    };
  }

  /**
   * Chờ Firebase khôi phục phiên (Google/ẩn danh) rồi trả về user hiện tại.
   * Dùng trước khi auto-pull để F5 trang không bị "chưa đăng nhập" tạm thời.
   */
  async function whenAuthReady(timeoutMs) {
    ensureFirebaseApp(getConfig());
    const auth = getFirebaseAuthSdk();
    if (!auth) return getCurrentAuthUser();
    await waitForAuthState(auth, timeoutMs || 1500);
    return getCurrentAuthUser();
  }

  /** Lỗi đăng nhập Google dễ hiểu. */
  function mapGoogleAuthError(err) {
    const code = String((err && err.code) || (err && err.message) || '');
    if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
      return 'Đã huỷ đăng nhập Google.';
    }
    if (code.includes('popup-blocked')) {
      return 'Trình duyệt chặn cửa sổ đăng nhập Google. Hãy cho phép popup cho trang này rồi thử lại.';
    }
    if (code.includes('unauthorized-domain')) {
      return 'Tên miền này chưa được phép đăng nhập Google (Firebase Console > Authentication > Settings > Authorized domains).';
    }
    if (code.includes('operation-not-allowed')) {
      return 'Firebase chưa bật nhà cung cấp đăng nhập Google (Authentication > Sign-in method).';
    }
    if (code.includes('api-key-not-valid') || code.includes('API_KEY_INVALID')) {
      return 'Web API Key không hợp lệ hoặc chưa được nhập trong cấu hình Cloud.';
    }
    if (code.includes('network-request-failed')) {
      return 'Không kết nối được tới Google/Firebase. Kiểm tra mạng rồi thử lại.';
    }
    return 'Không đăng nhập được Google: ' + ((err && err.message) || code || 'lỗi không xác định');
  }

  /** Lỗi đăng nhập ẩn danh dễ hiểu. */
  function mapAnonError(err) {
    const raw = String((err && err.code) || (err && err.message) || '');
    const code = raw.toLowerCase();
    if (code.includes('operation-not-allowed')) {
      return 'Firebase chưa bật đăng nhập Ẩn danh (Authentication > Sign-in method > Anonymous).';
    }
    if (code.includes('api-key-not-valid') || code.includes('api_key_invalid')) {
      return 'Web API Key không hợp lệ — không tạo được phiên ẩn danh cho sinh viên.';
    }
    if (code.includes('network-request-failed')) {
      return 'Không kết nối được tới Firebase Authentication. Kiểm tra mạng.';
    }
    return 'Không tạo được phiên gửi yêu cầu ẩn danh: ' + (raw || 'lỗi không xác định');
  }

  /**
   * Đăng nhập Google cho CÁN BỘ. Không dùng mật khẩu dùng chung.
   * Sau khi đăng nhập, UID phải có trong node /staff trên Firebase thì Rules
   * mới cho đọc/ghi dữ liệu riêng tư.
   */
  async function signInWithGoogle(customCfg) {
    const cfg = customCfg || getConfig();
    if (!((cfg.apiKey || '').trim())) {
      return { success: false, error: 'Vui lòng nhập Web API Key của Firebase trước khi đăng nhập Google.' };
    }
    ensureFirebaseApp(cfg);
    const auth = getFirebaseAuthSdk();
    if (!auth || typeof window.firebase.auth.GoogleAuthProvider !== 'function') {
      return { success: false, error: 'Chưa nạp Firebase SDK trên trang này (firebase-app-compat + firebase-auth-compat).' };
    }
    try {
      const provider = new window.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await auth.signInWithPopup(provider);
      const user = result && result.user;
      authTokenCache = { token: '', expiresAt: 0, email: '' };
      return {
        success: true,
        user: user ? {
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || '',
          photoURL: user.photoURL || ''
        } : getCurrentAuthUser()
      };
    } catch (err) {
      return { success: false, error: mapGoogleAuthError(err), code: err && err.code };
    }
  }

  /** Đăng xuất phiên Firebase SDK (Google hoặc ẩn danh). */
  async function signOutFirebase() {
    const auth = getFirebaseAuthSdk();
    if (auth && typeof auth.signOut === 'function') {
      try { await auth.signOut(); } catch (e) {}
    }
    authTokenCache = { token: '', expiresAt: 0, email: '' };
    anonymousAuthCache = { token: '', uid: '', expiresAt: 0, refreshToken: '', apiKey: '' };
    // Giữ ANON_SESSION_KEY: đó là danh tính thiết bị của cổng sinh viên, không
    // phải phiên cán bộ. Đăng xuất Google không được làm mất quyền ghi đăng ký.
    return { success: true };
  }

  /** Cache token cho phiên ẩn danh tạo bằng REST (khi trang không nạp SDK). */
  let anonymousAuthCache = { token: '', uid: '', expiresAt: 0, refreshToken: '', apiKey: '' };
  let lastAnonymousAuthError = '';

  /**
   * Phiên ẩn danh của sinh viên được lưu bền theo tên miền bằng refresh token.
   *
   * `mssv_owner/<MSSV>` gắn MSSV với uid của lần đăng ký đầu tiên, nên uid phải
   * ổn định qua các lần tải trang. Cache RAM là không đủ: mỗi origin chỉ có một
   * Firebase currentUser, nên khi cán bộ đăng nhập Google trên cùng trình duyệt
   * (hoặc IndexedDB bị chặn) phiên ẩn danh cũ biến mất và uid đổi → mọi lần lưu
   * sau bị từ chối như "phiên khác đăng ký trước".
   */
  const ANON_SESSION_KEY = 'ts_anon_session_v1';
  const AUTH_READY_TIMEOUT_MS = 1200;

  function readAnonSession() {
    try {
      const raw = localStorage.getItem(ANON_SESSION_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object' || !obj.refreshToken || !obj.uid) return null;
      return obj;
    } catch (e) {
      return null;
    }
  }

  function writeAnonSession(refreshToken, uid, apiKey) {
    if (!refreshToken || !uid) return;
    try {
      localStorage.setItem(ANON_SESSION_KEY, JSON.stringify({
        refreshToken: String(refreshToken),
        uid: String(uid),
        apiKey: String(apiKey || '')
      }));
    } catch (e) {}
  }

  function clearAnonSession() {
    try { localStorage.removeItem(ANON_SESSION_KEY); } catch (e) {}
  }

  /**
   * Chờ Firebase SDK khôi phục phiên đã lưu trước khi tạo phiên ẩn danh mới.
   * Không chờ thì lần lưu đầu tiên sau khi tải trang có thể tạo uid mới dù
   * trình duyệt vẫn còn phiên cũ trong IndexedDB.
   */
  function waitForAuthState(auth, timeoutMs) {
    return new Promise(resolve => {
      let done = false;
      let unsubscribe = null;
      let timer = null;
      const finish = () => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        try { if (typeof unsubscribe === 'function') unsubscribe(); } catch (e) {}
        resolve();
      };
      try {
        if (!auth || auth.currentUser) { finish(); return; }
        timer = setTimeout(finish, timeoutMs || 1000);
        unsubscribe = auth.onAuthStateChanged(finish, finish);
      } catch (e) {
        finish();
      }
    });
  }

  /**
   * Làm mới phiên ẩn danh đã lưu. Trả về `{ token }`, `{ error }` (giữ phiên,
   * không được tạo uid mới) hoặc null (không có phiên / phiên đã hỏng hẳn).
   */
  async function restoreAnonSession(cfg) {
    const stored = readAnonSession();
    if (!stored) return null;
    const apiKey = ((cfg && cfg.apiKey) || '').trim();
    if (!apiKey) return null;
    if (stored.apiKey && stored.apiKey !== apiKey) {
      clearAnonSession();
      return null;
    }
    if (anonymousAuthCache.token
      && anonymousAuthCache.uid === stored.uid
      && anonymousAuthCache.apiKey === apiKey
      && Date.now() < anonymousAuthCache.expiresAt - 60 * 1000) {
      return { token: anonymousAuthCache.token };
    }
    try {
      const res = await fbFetch(
        'https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(apiKey),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(stored.refreshToken)
        }
      );
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (res.ok && data && data.id_token) {
        const expiresIn = parseInt(data.expires_in, 10) || 3600;
        anonymousAuthCache = {
          token: data.id_token,
          uid: data.user_id || stored.uid,
          expiresAt: Date.now() + expiresIn * 1000,
          refreshToken: data.refresh_token || stored.refreshToken,
          apiKey: apiKey
        };
        writeAnonSession(anonymousAuthCache.refreshToken, anonymousAuthCache.uid, apiKey);
        return { token: data.id_token };
      }
      if (res.status === 400) {
        // Refresh token không còn hợp lệ (bị thu hồi / tài khoản bị xoá).
        clearAnonSession();
        return null;
      }
      return { error: `Không làm mới được phiên ẩn danh đã lưu (HTTP ${res.status}).` };
    } catch (e) {
      return { error: 'Không kết nối được Firebase Authentication: ' + e.message };
    }
  }

  /** Giải mã payload JWT (không kiểm chữ ký — chỉ để lấy uid). */
  function decodeJwtPayload(token) {
    try {
      const part = String(token || '').split('.')[1];
      if (!part) return null;
      const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      let json = '';
      if (typeof atob === 'function') {
        json = atob(padded);
      } else if (typeof Buffer !== 'undefined') {
        json = Buffer.from(padded, 'base64').toString('binary');
      } else {
        return null;
      }
      return JSON.parse(json);
    } catch (e) {
      return null;
    }
  }

  /**
   * Tạo phiên ẨN DANH cho sinh viên — hoàn toàn không hiện giao diện đăng nhập.
   * Sinh viên vẫn chỉ cần nhập MSSV; Firebase Auth chỉ dùng để Rules biết
   * "cùng một trình duyệt" và chặn sửa yêu cầu của người khác.
   */
  async function signInAnonymous(customCfg) {
    const cfg = customCfg || getConfig();
    ensureFirebaseApp(cfg);
    const auth = getFirebaseAuthSdk();
    if (auth) {
      if (auth.currentUser) {
        return { success: true, user: getCurrentAuthUser() };
      }
      try {
        const cred = await auth.signInAnonymously();
        const anonUser = cred && cred.user ? cred.user : null;
        if (anonUser && anonUser.refreshToken) {
          writeAnonSession(anonUser.refreshToken, anonUser.uid, ((cfg.apiKey) || '').trim());
        }
        return {
          success: true,
          user: anonUser
            ? { uid: anonUser.uid, isAnonymous: true }
            : getCurrentAuthUser()
        };
      } catch (err) {
        return { success: false, error: mapAnonError(err), code: err && err.code };
      }
    }

    // Fallback REST: hữu ích khi trang không nạp Firebase SDK.
    const apiKey = ((cfg.apiKey) || '').trim();
    if (!apiKey) {
      return { success: false, error: 'Thiếu Web API Key của Firebase — không gửi được yêu cầu ẩn danh.' };
    }
    if (anonymousAuthCache.token
      && anonymousAuthCache.apiKey === apiKey
      && Date.now() < anonymousAuthCache.expiresAt - 60 * 1000) {
      return { success: true, uid: anonymousAuthCache.uid, token: anonymousAuthCache.token };
    }
    try {
      const res = await fbFetch(
        'https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + encodeURIComponent(apiKey),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ returnSecureToken: true })
        }
      );
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok || !data || !data.idToken) {
        const code = (data && data.error && data.error.message) || ('HTTP ' + res.status);
        return { success: false, error: mapAnonError(code) };
      }
      const expiresIn = parseInt(data.expiresIn, 10) || 3600;
      anonymousAuthCache = {
        token: data.idToken,
        uid: data.localId || '',
        expiresAt: Date.now() + expiresIn * 1000,
        refreshToken: data.refreshToken || '',
        apiKey: apiKey
      };
      writeAnonSession(anonymousAuthCache.refreshToken, anonymousAuthCache.uid, apiKey);
      return { success: true, uid: anonymousAuthCache.uid, token: data.idToken };
    } catch (e) {
      return { success: false, error: 'Không kết nối được Firebase Authentication: ' + e.message };
    }
  }

  /** Lấy ID token ẩn danh, tự khôi phục/tạo mới khi cần. */
  async function getAnonymousIdToken(customCfg) {
    const cfg = customCfg || getConfig();
    lastAnonymousAuthError = '';
    ensureFirebaseApp(cfg);
    const auth = getFirebaseAuthSdk();
    const apiKey = ((cfg.apiKey) || '').trim();

    // 1. Phiên ẩn danh đã lưu trên máy này — giữ nguyên uid đã giữ chỗ MSSV.
    const restored = await restoreAnonSession(cfg);
    if (restored && restored.token) return restored.token;
    const restoreError = restored && restored.error;

    // 2. Phiên Firebase SDK hiện tại (ẩn danh, hoặc Google của cán bộ).
    if (auth) {
      await waitForAuthState(auth, AUTH_READY_TIMEOUT_MS);
      if (auth.currentUser && typeof auth.currentUser.getIdToken === 'function') {
        try {
          const token = await auth.currentUser.getIdToken();
          if (token) {
            if (auth.currentUser.isAnonymous && auth.currentUser.refreshToken) {
              writeAnonSession(auth.currentUser.refreshToken, auth.currentUser.uid, apiKey);
            }
            return token;
          }
        } catch (e) {}
      }
    }

    if (restoreError) {
      // Có phiên cũ nhưng không làm mới được: KHÔNG tạo uid mới, vì như vậy
      // sẽ vĩnh viễn mất quyền ghi đăng ký đã giữ chỗ cho MSSV.
      lastAnonymousAuthError = restoreError;
      return '';
    }

    if (anonymousAuthCache.token
      && anonymousAuthCache.apiKey === apiKey
      && Date.now() < anonymousAuthCache.expiresAt - 60 * 1000) {
      return anonymousAuthCache.token;
    }
    if (anonymousAuthCache.refreshToken && apiKey) {
      try {
        const res = await fbFetch(
          'https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(apiKey),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(anonymousAuthCache.refreshToken)
          }
        );
        let data = null;
        try { data = await res.json(); } catch (e) { data = null; }
        if (res.ok && data && data.id_token) {
          anonymousAuthCache.token = data.id_token;
          anonymousAuthCache.refreshToken = data.refresh_token || anonymousAuthCache.refreshToken;
          anonymousAuthCache.expiresAt = Date.now() + (parseInt(data.expires_in, 10) || 3600) * 1000;
          return data.id_token;
        }
      } catch (e) {}
    }
    const result = await signInAnonymous(cfg);
    if (result && result.token) return result.token;
    lastAnonymousAuthError = (result && result.error) || '';
    return '';
  }

  /**
   * Lấy ID token để gọi Realtime Database (Rules `auth != null`).
   * Ưu tiên phiên Firebase SDK (Google cho cán bộ, ẩn danh cho sinh viên),
   * sau đó mới fallback tài khoản Email/Password cũ.
   * Trả về '' nếu chưa cấu hình tài khoản đồng bộ (khi đó database phải mở,
   * hoặc request sẽ nhận 401 kèm hướng dẫn).
   */
  async function getAuthToken(cfg) {
    ensureFirebaseApp(cfg);
    const auth = getFirebaseAuthSdk();
    if (auth && auth.currentUser && typeof auth.currentUser.getIdToken === 'function') {
      try {
        const sdkToken = await auth.currentUser.getIdToken();
        if (sdkToken) return sdkToken;
      } catch (e) {}
    }

    const email = (cfg && cfg.authEmail || '').trim();

    const password = cfg && cfg.authPassword || '';
    const apiKey = (cfg && cfg.apiKey || '').trim();
    if (!email || !password) return '';
    if (!apiKey) {
      throw new Error('Thiếu Web API Key của Firebase — không đăng nhập được tài khoản đồng bộ.');
    }

    if (authTokenCache.token
      && authTokenCache.email === email
      && Date.now() < authTokenCache.expiresAt - 60 * 1000) {
      return authTokenCache.token;
    }

    let res;
    try {
      res = await fbFetch(
        'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='
        + encodeURIComponent(apiKey),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true })
        }
      );
    } catch (e) {
      throw new Error('Không kết nối được tới Firebase Authentication: ' + e.message);
    }

    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }

    if (!res.ok || !data || !data.idToken) {
      const code = (data && data.error && data.error.message) || ('HTTP ' + res.status);
      throw new Error(mapAuthError(code));
    }

    const expiresIn = parseInt(data.expiresIn, 10) || 3600;
    authTokenCache = {
      token: data.idToken,
      expiresAt: Date.now() + expiresIn * 1000,
      email
    };
    return data.idToken;
  }

  /**
   * Chuyển email thành key Realtime Database an toàn.
   * RTDB không cho phép dấu chấm trong key, nên thay TẤT CẢ dấu chấm bằng
   * "%2E" (đúng quy ước Firebase Rules dùng trong database.rules.json).
   */
  function encodeStaffEmailKey(email) {
    return String(email || '').trim().toLowerCase().replace(/\./g, '%2E');
  }

  /**
   * Đọc một cờ quyền cán bộ trên Firebase.
   * Chỉ chấp nhận đúng giá trị boolean true; false/null đều là không có quyền.
   */
  async function readStaffFlag(url, label) {
    try {
      const response = await fbFetch(url, { method: 'GET', headers: { 'Accept': 'application/json' } });
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }

      if (!response.ok) {
        const detail = data && data.error
          ? (typeof data.error === 'string' ? data.error : JSON.stringify(data.error))
          : ('HTTP ' + response.status);
        return { ok: false, error: label + ': ' + detail };
      }
      // Firebase REST trả HTTP 200 kèm { error: 'Permission denied' } khi Rules chặn.
      if (data && typeof data === 'object' && data.error) {
        const detail = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
        return { ok: false, error: label + ': ' + detail };
      }
      return { ok: true, allowed: data === true, data };
    } catch (err) {
      return { ok: false, error: label + ': ' + (err.message || 'lỗi kết nối Firebase Cloud') };
    }
  }

  /**
   * Kiểm tra quyền cán bộ theo UID hoặc email đã được cấp trước.
   *
   * - `/staff/<uid>: true` dành cho tài khoản quản trị chính.
   * - `/staff_emails/<email đã mã hóa>: true` dành cho người được add trước.
   *   Email mã hóa bằng cách thay dấu chấm thành %2E, ví dụ:
   *   ten@gmail.com -> ten@gmail%2Ecom
   *
   * Rules chỉ cho mỗi tài khoản đọc đúng node của mình, nên client xác minh
   * được quyền mà không mở toàn bộ danh sách.
   */
  async function checkStaffAccess(uid, email, customCfg) {
    // Giữ tương thích với cách gọi cũ: checkStaffAccess(uid, config)
    if (email && typeof email === 'object') {
      customCfg = email;
      email = '';
    }

    const cfg = customCfg || getConfig();
    const id = String(uid || '').trim();
    const rawEmail = String(email || '').trim().toLowerCase();
    const emailKey = encodeStaffEmailKey(rawEmail);

    if (!id) {
      return { success: false, allowed: false, error: 'Thiếu UID tài khoản Google.' };
    }
    if (!cfg.databaseUrl) {
      return { success: false, allowed: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }

    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      return { success: false, allowed: false, error: authErr.message };
    }
    if (!token) {
      return { success: false, allowed: false, error: 'Chưa có phiên đăng nhập Google hợp lệ.' };
    }

    const uidUrl = formatFirebaseUrl(
      cfg.databaseUrl,
      'staff/' + encodeURIComponent(id),
      token
    );
    if (!uidUrl) {
      return { success: false, allowed: false, error: 'URL Firebase không hợp lệ!' };
    }

    const uidResult = await readStaffFlag(uidUrl, 'UID');
    if (uidResult.ok && uidResult.allowed) {
      return {
        success: true,
        allowed: true,
        via: 'uid',
        uid: id,
        email: rawEmail,
        emailKey,
        data: uidResult.data
      };
    }

    let emailResult = null;
    if (emailKey) {
      const emailUrl = formatFirebaseUrl(
        cfg.databaseUrl,
        'staff_emails/' + encodeURIComponent(emailKey),
        token
      );
      if (emailUrl) {
        emailResult = await readStaffFlag(emailUrl, 'email');
        if (emailResult.ok && emailResult.allowed) {
          return {
            success: true,
            allowed: true,
            via: 'email',
            uid: id,
            email: rawEmail,
            emailKey,
            data: emailResult.data
          };
        }
      }
    }

    const emailGuidance = emailKey
      ? ` hoặc email ${rawEmail} vào /staff_emails (khóa ${emailKey})`
      : '';
    const guidance = `Thêm UID ${id} vào /staff${emailGuidance} với giá trị boolean true.`;
    const errors = [uidResult.error, emailResult && emailResult.error].filter(Boolean);

    if (errors.length) {
      return {
        success: false,
        allowed: false,
        uid: id,
        email: rawEmail,
        emailKey,
        error: 'Không đọc được quyền cán bộ trên Firebase: ' + errors.join(' | ')
          + '. Hãy Publish database.rules.json. ' + guidance
      };
    }

    return {
      success: true,
      allowed: false,
      uid: id,
      email: rawEmail,
      emailKey,
      error: 'Tài khoản ' + (rawEmail || id) + ' chưa được cấp quyền cán bộ. ' + guidance
    };
  }

  // ---------------------------------------------------------------------------
  // QUẢN LÝ QUYỀN CÁN BỘ THEO EMAIL (dùng cho nút trong trang admin)
  // ---------------------------------------------------------------------------
  // Ghi /staff_emails/<email đã mã hoá> = true. Nhờ vậy không phải mở Firebase
  // Console tạo node bằng tay: cán bộ đã có quyền cấp quyền cho người khác,
  // sau đó người đó chỉ cần đăng nhập Google bằng đúng email ấy.
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function normalizeStaffEmail(email) {
    const raw = String(email || '').trim().toLowerCase();
    if (!EMAIL_PATTERN.test(raw)) {
      return { ok: false, error: 'Email không hợp lệ: ' + (raw || '(trống)') };
    }
    return { ok: true, email: raw, key: encodeStaffEmailKey(raw) };
  }

  /** Chuẩn bị URL + token cho các thao tác trên /staff_emails. */
  async function prepareStaffEmailsRequest(customCfg) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { ok: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }
    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      return { ok: false, error: authErr.message };
    }
    if (!token) {
      return { ok: false, error: 'Chưa có phiên đăng nhập Google hợp lệ. Hãy đăng nhập bằng Google trước.' };
    }
    return { ok: true, cfg, token };
  }

  /** Ghi một node bất kỳ và kiểm tra cả bẫy HTTP 200 + {"error": ...}. */
  async function writeNode(relPath, value, customCfg) {
    const prep = await prepareStaffEmailsRequest(customCfg);
    if (!prep.ok) return { success: false, error: prep.error };

    const url = formatFirebaseUrl(prep.cfg.databaseUrl, relPath, prep.token);
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value)
      });
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }

      if (!response.ok) {
        return {
          success: false,
          error: `Firebase HTTP ${response.status}: `
            + (data && data.error ? (data.error.message || JSON.stringify(data.error)) : response.statusText)
        };
      }
      if (data && typeof data === 'object' && data.error) {
        return { success: false, error: 'Firebase từ chối ghi: ' + (data.error.message || JSON.stringify(data.error)) };
      }
      return { success: true, data };
    } catch (err) {
      return { success: false, error: 'Lỗi kết nối Firebase: ' + (err.message || err) };
    }
  }

  /** Cấp quyền cán bộ cho một email. */
  async function grantStaffEmail(email, customCfg) {
    const norm = normalizeStaffEmail(email);
    if (!norm.ok) return { success: false, error: norm.error };

    const res = await writeNode('staff_emails/' + encodeURIComponent(norm.key), true, customCfg);
    if (!res.success) {
      if (/HTTP 401|HTTP 403|Permission denied/i.test(res.error || '')) {
        return {
          success: false,
          error: 'Tài khoản đang đăng nhập chưa có quyền cấp quyền. '
            + 'Cần thêm email của bạn vào Rules (OWNER_EMAIL) hoặc /staff trước.'
        };
      }
      return res;
    }
    return { success: true, email: norm.email, key: norm.key };
  }

  /** Thu hồi quyền của một email. */
  async function revokeStaffEmail(email, customCfg) {
    const norm = normalizeStaffEmail(email);
    if (!norm.ok) return { success: false, error: norm.error };

    const prep = await prepareStaffEmailsRequest(customCfg);
    if (!prep.ok) return { success: false, error: prep.error };

    const url = formatFirebaseUrl(
      prep.cfg.databaseUrl,
      'staff_emails/' + encodeURIComponent(norm.key),
      prep.token
    );
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, { method: 'DELETE' });
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }
      if (!response.ok) {
        return { success: false, error: `Firebase HTTP ${response.status}: ${response.statusText}` };
      }
      if (data && typeof data === 'object' && data.error) {
        return { success: false, error: 'Firebase từ chối xoá: ' + (data.error.message || JSON.stringify(data.error)) };
      }
      return { success: true, email: norm.email };
    } catch (err) {
      return { success: false, error: 'Lỗi kết nối Firebase: ' + (err.message || err) };
    }
  }

  /** Đọc danh sách email đã được cấp quyền. */
  async function listStaffEmails(customCfg) {
    const prep = await prepareStaffEmailsRequest(customCfg);
    if (!prep.ok) return { success: false, error: prep.error };

    const url = formatFirebaseUrl(prep.cfg.databaseUrl, 'staff_emails', prep.token);
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, { method: 'GET', headers: { Accept: 'application/json' } });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return {
            success: false,
            error: 'Chưa đăng nhập Google hoặc tài khoản chưa được cấp quyền cán bộ. '
              + 'Hãy đăng nhập Google bằng email đã được cấp (hoặc email OWNER trong Rules).'
          };
        }
        return { success: false, error: `Firebase HTTP ${response.status}: ${response.statusText}` };
      }
      if (data && typeof data === 'object' && data.error) {
        return { success: false, error: 'Firebase từ chối đọc: ' + (data.error.message || JSON.stringify(data.error)) };
      }
      const emails = Object.keys(data || {})
        .filter(k => data[k] === true)
        .map(k => k.replace(/%2E/gi, '.'))
        .sort();
      return { success: true, emails };
    } catch (err) {
      return { success: false, error: 'Lỗi kết nối Firebase: ' + (err.message || err) };
    }
  }

  // Hồ sơ cán bộ được phép đồng bộ qua Cloud.
  //
  // CHỈ đẩy hash đã có muối (passwordHash/passwordSalt/pinHash/pinSalt) —
  // KHÔNG BAO GIỜ đẩy password/pin thô. Máy khác vẫn đăng nhập được bằng đúng
  // mật khẩu/PIN đã cấp vì nó băm lại đầu vào rồi so với hash tải về.
  function publicAdminProfile(user) {
    if (!user || typeof user !== 'object' || !user.username) return null;
    const profile = {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role
    };
    ['password', 'pin'].forEach(field => {
      if (user[field + 'Hash'] && user[field + 'Salt']) {
        profile[field + 'Hash'] = user[field + 'Hash'];
        profile[field + 'Salt'] = user[field + 'Salt'];
      }
    });
    return profile;
  }

  // Khởi tạo Device ID duy nhất cho mỗi máy/tab
  function getOrCreateDeviceId() {
    let devId = '';
    try {
      devId = localStorage.getItem('ts_cloud_device_id');
      if (!devId) {
        devId = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        localStorage.setItem('ts_cloud_device_id', devId);
      }
    } catch (e) {
      devId = 'dev_temp_' + Date.now();
    }
    return devId;
  }

  // Lấy cấu hình đồng bộ hiện hành
  function getConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CLOUD_CONFIG);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!parsed.databaseUrl) {
          parsed.databaseUrl = DEFAULT_CONFIG.databaseUrl;
          parsed.enabled = true;
        }
        // `role` là thuộc tính của TỪNG TRANG, không phải của tài khoản/máy.
        // localStorage dùng chung giữa index.html và admin.html, nên nếu tin
        // `parsed.role` thì trang sinh viên lưu 'student' sẽ làm admin.html
        // tưởng nhầm mình là trang sinh viên và chặn mọi lần đẩy Cloud.
        return Object.assign({}, DEFAULT_CONFIG, parsed, {
          role: getDeclaredRole() || DEFAULT_CONFIG.role,
          deviceId: getOrCreateDeviceId()
        });
      }
    } catch (e) {}

    // Fallback: Kiểm tra xem có cấu hình nhúng trước trong window hay không
    if (window.TVTS_CLOUD_CONFIG && typeof window.TVTS_CLOUD_CONFIG === 'object') {
      const embedded = window.TVTS_CLOUD_CONFIG;
      return Object.assign({}, DEFAULT_CONFIG, embedded, {
        role: getDeclaredRole() || DEFAULT_CONFIG.role,
        deviceId: getOrCreateDeviceId()
      });
    }

    return Object.assign({}, DEFAULT_CONFIG, {
      role: getDeclaredRole() || DEFAULT_CONFIG.role,
      deviceId: getOrCreateDeviceId()
    });
  }

  // ==========================================================================
  // APP CHECK (tuỳ chọn) — chặn gọi REST trái phép bằng Web API Key công khai
  // ==========================================================================
  // Bật bằng cách dán reCAPTCHA v3 site key vào Cài đặt Cloud. Khi chưa cấu
  // hình, mọi thứ hoạt động y như cũ (không thêm header, không nạp SDK).

  /** Đã cấu hình App Check chưa (cần site key). */
  function isAppCheckEnabled() {
    try {
      const cfg = getConfig();
      return !!(cfg && cfg.appCheckSiteKey && String(cfg.appCheckSiteKey).trim());
    } catch (e) {
      return false;
    }
  }

  /** Nạp SDK App Check compat từ CDN (chỉ 1 lần). */
  function loadAppCheckSdk() {
    if (window.firebase && typeof window.firebase.appCheck === 'function') {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      try {
        const s = document.createElement('script');
        s.src = 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app-check-compat.js';
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('Không nạp được App Check SDK'));
        document.head.appendChild(s);
      } catch (e) {
        reject(e);
      }
    });
  }

  /** Khởi tạo App Check (một lần). Trả về appCheck instance hoặc null. */
  function initAppCheck() {
    if (appCheckInitPromise) return appCheckInitPromise;
    appCheckInitPromise = (async () => {
      const cfg = getConfig();
      const siteKey = String((cfg && cfg.appCheckSiteKey) || '').trim();
      if (!siteKey) return null;

      await loadAppCheckSdk();
      const fb = window.firebase;
      if (!fb || typeof fb.appCheck !== 'function') return null;

      let app;
      try {
        app = fb.app();
      } catch (e) {
        app = fb.initializeApp({ apiKey: cfg.apiKey || undefined });
      }
      fb.appCheck(app).activate(siteKey, true);
      return fb.appCheck(app);
    })().catch((e) => {
      console.warn('[AppCheck] Không khởi tạo được:', e.message);
      return null;
    });
    return appCheckInitPromise;
  }

  /** App Check token, hoặc null nếu chưa bật/lỗi. KHÔNG bao giờ ném lỗi. */
  async function getAppCheckToken() {
    if (!isAppCheckEnabled()) return null;

    const now = Date.now();
    if (appCheckTokenCache.token && appCheckTokenCache.expiresAt > now + 60000) {
      return appCheckTokenCache.token;
    }

    try {
      const ac = await initAppCheck();
      if (!ac) return null;
      const res = await ac.getToken(false);
      if (res && res.token) {
        appCheckTokenCache = {
          token: res.token,
          expiresAt: res.expireTimeMillis || (now + 30 * 60000)
        };
        return res.token;
      }
    } catch (e) {
      // App Check lỗi (mạng, reCAPTCHA bị chặn) không được chặn nghiệp vụ.
    }
    return null;
  }

  /**
   * fetch cho mọi request Firebase: tự gắn header X-Firebase-AppCheck khi bật.
   * Chưa cấu hình App Check -> hành vi y hệt fetch thường.
   */
  async function fbFetch(url, options) {
    const opts = Object.assign({}, options);
    const token = await getAppCheckToken();
    if (token) {
      opts.headers = Object.assign({}, opts.headers, { 'X-Firebase-AppCheck': token });
    }
    return fetch(url, opts);
  }

  /**
   * Trang nào đang chạy: 'admin' (mặc định, có toàn quyền) hay 'student'   * (chỉ đọc dữ liệu công khai và gửi yêu cầu).
   *
   * Trang sinh viên khai báo window.TVTS_CLOUD_ROLE = 'student' TRƯỚC khi nạp
   * js/cloud_sync.js. Trong môi trường test (không khai báo) mặc định là admin
   * để giữ nguyên toàn bộ hành vi cũ.
   */
  /** Đọc nội dung thẻ <meta name="..."> (dùng thay cho biến window trong HTML). */
  function getMetaContent(name) {
    try {
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') {
        return '';
      }
      const el = document.querySelector('meta[name="' + name + '"]');
      return el && el.content !== undefined ? String(el.content).trim() : '';
    } catch (e) {
      return '';
    }
  }

  function getDeclaredRole() {
    const metaRole = getMetaContent('tvts-cloud-role');
    if (metaRole === 'student' || metaRole === 'admin') return metaRole;
    try {
      if (typeof window !== 'undefined'
        && (window.TVTS_CLOUD_ROLE === 'student' || window.TVTS_CLOUD_ROLE === 'admin')) {
        return window.TVTS_CLOUD_ROLE;
      }
    } catch (e) {}
    return null;
  }

  /** Trang sinh viên có bị cấm ghi dữ liệu riêng tư / dữ liệu công khai không. */
  function isStudentMode(cfg) {
    return Boolean(cfg && cfg.role === 'student');
  }

  /**
   * Chỉ trang admin.html bật cờ này trước khi nạp cloud_sync.js.
   * Nhờ vậy mỗi lần đẩy dữ liệu riêng tư thành công, app cũng tự cập nhật
   * nhánh công khai cho trang sinh viên — mà test/Node không phát sinh request.
   */
  function shouldPublishPublic(cfg) {
    return !isStudentMode(cfg)
      && (getMetaContent('tvts-publish-public') === 'true'
        || (typeof window !== 'undefined' && window.TVTS_PUBLISH_PUBLIC === true));
  }

  // Lưu cấu hình đồng bộ
  function saveConfig(cfg) {
    try {
      const clean = Object.assign({}, getConfig(), cfg);
      // Không lưu role vào localStorage: role do meta/window của từng trang
      // quyết định. Nhờ vậy trang sinh viên không thể làm hỏng chế độ admin.
      delete clean.role;
      localStorage.setItem(STORAGE_KEYS.CLOUD_CONFIG, JSON.stringify(clean));
      notifyStatusChange();
      return { success: true, config: Object.assign({}, clean, { role: getDeclaredRole() || DEFAULT_CONFIG.role }) };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  // Chuẩn hóa Firebase Realtime Database URL
  function formatFirebaseUrl(databaseUrl, syncPath, apiKey) {
    if (!databaseUrl || typeof databaseUrl !== 'string') return null;
    let base = databaseUrl.trim().replace(/\/+$/, '');
    if (!base.startsWith('http://') && !base.startsWith('https://')) {
      base = 'https://' + base;
    }
    const path = (syncPath || 'tvts_production_data').trim().replace(/^\/+|\/+$/g, '');
    let finalUrl = `${base}/${path}.json`;
    if (apiKey && apiKey.trim()) {
      finalUrl += `?auth=${encodeURIComponent(apiKey.trim())}`;
    }
    return finalUrl;
  }

  /**
 * Ghi an toàn vào localStorage, có bắt QuotaExceededError.
 * @returns {boolean} true nếu ghi thành công
 */
  function safeSetItem(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      const isQuota = e && (e.name === 'QuotaExceededError'
        || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
        || e.code === 22 || e.code === 1014);
      if (isQuota) {
        console.warn(`[CloudSync] Đã đầy dung lượng lưu trữ khi ghi "${key}".`);
        try {
          window.dispatchEvent(new CustomEvent('ts:storage-full', {
            detail: { key, message: 'Bộ nhớ trình duyệt đã đầy. Hãy xoá bản sao lưu cũ hoặc xuất file .json để lưu an toàn.' }
          }));
        } catch (e2) {}
      } else {
        console.warn(`[CloudSync] Lỗi ghi "${key}":`, e);
      }
      return false;
    }
  }

  /** Đo dung lượng localStorage đã dùng (byte, xấp xỉ). */
  function estimateStorageUsage() {
    let total = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k) || '';
        total += (k ? k.length : 0) + v.length;
      }
    } catch (e) {}
    return total * 2; // UTF-16
  }

  // Đóng gói toàn bộ LocalStorage thành Payload đồng bộ
  function buildPayload() {
    function readKey(k, defaultValue) {
      try {
        const raw = localStorage.getItem(k);
        if (raw === null || raw === undefined) return defaultValue;
        try {
          return JSON.parse(raw);
        } catch (jsonErr) {
          return raw;
        }
      } catch (e) {
        return defaultValue;
      }
    }

    // KHÔNG có tài khoản mặc định/fallback trong mã nguồn.
    //
    // Máy chưa có danh sách (hoặc danh sách rỗng) nghĩa là "chưa nạp", KHÔNG
    // phải "xoá hết" hay "dùng tài khoản mẫu". Bỏ hẳn khoá adminUsers khỏi
    // payload để PATCH giữ nguyên dữ liệu đang có trên Cloud.
    const localAdmins = readKey(STORAGE_KEYS.ADMIN_USERS, null);
    const adminsToPush = Array.isArray(localAdmins) && localAdmins.length > 0
      ? localAdmins.map(publicAdminProfile).filter(Boolean)
      : undefined;

    // KHÔNG được đẩy danh sách rỗng lên Cloud.
    //
    // Lỗi này đã xảy ra thật: máy mới đăng nhập, localStorage chưa có danh sách,
    // pushToCloud() gửi students: [] và Firebase PUT toàn bộ payload — XOÁ mất
    // 58 CTV trên Cloud. Mọi máy sau đó kéo về 0 người.
    //
    // Danh sách rỗng ở máy có nghĩa là "chưa nạp", KHÔNG phải "xoá hết". Nên bỏ
    // hẳn khoá khỏi payload: Firebase giữ nguyên giá trị cũ thay vì ghi đè.
    const localStudents = readKey(STORAGE_KEYS.STUDENTS, null);
    const studentsToPush = Array.isArray(localStudents) && localStudents.length > 0
      ? localStudents
      : undefined;

    const localEvents = readKey(STORAGE_KEYS.EVENTS, []);

    const payload = {
      scheduleResult: readKey(STORAGE_KEYS.SCHEDULE, null),
      twoWeekSchedule: readKey(STORAGE_KEYS.TWO_WEEK_SCHEDULE, null),
      monthSchedule: readKey(STORAGE_KEYS.MONTH_SCHEDULE, null),
      regConfig: readKey(STORAGE_KEYS.REG_CONFIG, null),
      swapRequests: readKey(STORAGE_KEYS.SWAP_REQUESTS, []),
      events: localEvents,
      // Firebase XOÁ khoá khi nhận `[]`, nên "đã xoá sự kiện cuối cùng" và
      // "chưa từng có sự kiện" trông giống hệt nhau ở máy kéo về. Dấu đếm này
      // (số 0 vẫn được lưu) cho applyPayload biết danh sách rỗng là THẬT.
      eventsMeta: Array.isArray(localEvents) ? { count: localEvents.length } : undefined,
      webBackups: readKey(STORAGE_KEYS.WEB_BACKUPS, []),
      allMonthSchedules: readKey(STORAGE_KEYS.ALL_MONTHS, {}),
      allMonths: readKey(STORAGE_KEYS.ALL_MONTHS, {}),
      // Luôn xuất activeMonth dưới dạng object {month, year} cho nhất quán
      // với applyPayload (chấp nhận được cả chuỗi cũ).
      activeMonth: normalizeActiveMonth(readKey(STORAGE_KEYS.ACTIVE_MONTH, null)),
      // Khoá tháng ca rảnh: gửi lên Cloud để máy mới biết ca rảnh hiện tại thuộc
      // tháng nào, thay vì tự đoán "chưa đăng ký" rồi xoá nhầm ca rảnh thật.
      availabilityMonth: normalizeAvailabilityMonthKey(
        readKey(STORAGE_KEYS.AVAILABILITY_MONTH, null)
      ) || null,
      // Cấu hình 1/2 người mỗi ca + các ca đặc biệt 3 người (theo tháng).
      shiftCapacity: readKey(STORAGE_KEYS.SHIFT_CAPACITY, {}),
      // Ánh xạ MSSV → mã ghế mờ cho các sự kiện CÓ chia hạn mức. Nhánh RIÊNG
      // của cán bộ: Rules đọc nó để chặn ghế sai nhóm, nhưng sinh viên không
      // đọc được (trừ đúng dòng MSSV của chính mình). Xem §2.2 của kế hoạch.
      eventPools: buildEventPools(),
      updatedAt: Date.now(),
      deviceId: getOrCreateDeviceId(),
    };
    // Chỉ đẩy HỒ SƠ cán bộ (id/username/fullName/role + hash nếu có). Mật khẩu
    // & PIN thô ở lại máy. Không có danh sách thì bỏ khoá để Cloud giữ nguyên.
    //
    // Trước đây mảng adminUsers nguyên bản (kèm password + pin plaintext) được
    // PATCH lên Firebase — nơi ai có URL cũng đọc được. Đó là lý do phát hiện
    // CRITICAL ngày 2026-10-22: 4 tài khoản cán bộ bị lộ mật khẩu/PIN.
    if (adminsToPush && adminsToPush.length > 0) {
      payload.adminUsers = adminsToPush;
    }
    // Chỉ gán khi máy này THẬT SỰ có danh sách. Bỏ khoá khỏi JSON.stringify()
    // khiến Firebase giữ nguyên dữ liệu cũ (không ghi đè bằng rỗng).
    if (studentsToPush !== undefined) {
      payload.students = studentsToPush;
    }
    payload.version = '1.1';

    return payload;
  }

  /**
   * Serialize ổn định (không phụ thuộc thứ tự key) để so sánh payload cục bộ
   * với bản đọc từ Firebase. Nhờ vậy chỉ PATCH đúng các khoá thực sự đổi.
   */
  function stableStringify(value) {
    if (value === undefined) return 'undefined';
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) {
      return '[' + value.map(item => stableStringify(item)).join(',') + ']';
    }
    const keys = Object.keys(value).sort();
    return '{' + keys.map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
  }

  /** Khoá meta luôn gửi kèm mỗi lần PATCH (kể cả khi dữ liệu không đổi). */
  const PUSH_META_KEYS = ['updatedAt', 'deviceId', 'version'];

  /**
   * Chuẩn hoá activeMonth về {month, year}.
   * Nhận được: {month, year} | "2026-12" | "12/2026" | 12
   */
  function normalizeActiveMonth(input) {
    if (input === undefined || input === null || input === '') return null;
    if (typeof input === 'object') {
      const m = parseInt(input.month, 10);
      const y = parseInt(input.year, 10);
      if (!m) return null;
      return { month: m, year: y || 2026 };
    }
    if (typeof input === 'number') {
      return { month: input, year: new Date().getFullYear() };
    }
    const s = String(input).trim();
    const byDash = s.match(/^(\d{4})-(\d{1,2})$/);
    if (byDash) return { month: parseInt(byDash[2], 10), year: parseInt(byDash[1], 10) };
    const bySlash = s.match(/^(\d{1,2})\/(\d{4})$/);
    if (bySlash) return { month: parseInt(bySlash[1], 10), year: parseInt(bySlash[2], 10) };
    const n = parseInt(s, 10);
    if (n) return { month: n, year: new Date().getFullYear() };
    return null;
  }

  // Áp dụng Payload từ Cloud vào LocalStorage an toàn
  function applyPayload(payload) {
    if (!payload || typeof payload !== 'object') {
      return { success: false, error: 'Payload không hợp lệ' };
    }

    const touchedKeys = [];

    /** Ghi an toàn, ghi nhận key đã thay đổi để phát sự kiện cho UI. */
    function writeKey(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
        touchedKeys.push(key);
        return true;
      } catch (e) {
        console.warn(`[CloudSync] Không ghi được "${key}":`, e);
        return false;
      }
    }

    try {
      // 1. Đồng bộ danh sách cán bộ.
      //
      // Quy tắc bảo mật (đã có test canh):
      //  - KHÔNG bao giờ ghi password/pin thô từ Cloud xuống máy.
      //  - Chỉ nhận tài khoản MỚI khi bản ghi có hash + salt hợp lệ.
      //  - Hash được đồng bộ để đổi mật khẩu/PIN ở máy này có hiệu lực ở máy kia.
      //
      // ⚠️ Vì có thể tạo tài khoản từ Cloud, Security Rules của Firebase PHẢI
      // chặn ghi từ người lạ (xem SECURITY.md). Nếu database còn mở, kẻ tấn
      // công có thể chèn tài khoản của họ vào node adminUsers.
      if (Array.isArray(payload.adminUsers) && payload.adminUsers.length > 0) {
        let currentLocal = [];
        try {
          const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_USERS);
          if (raw) currentLocal = JSON.parse(raw) || [];
        } catch (e) {}

        const byUsername = new Map();
        currentLocal.forEach(u => {
          if (u && u.username) byUsername.set(String(u.username).toLowerCase(), u);
        });

        let adminsChanged = false;

        payload.adminUsers.forEach(remote => {
          if (!remote || !remote.username) return;
          const key = String(remote.username).toLowerCase();
          const local = byUsername.get(key);

          if (!local) {
            if (!remote.passwordHash || !remote.passwordSalt) return;
            const created = {
              id: remote.id,
              username: remote.username,
              fullName: remote.fullName,
              role: remote.role,
              passwordHash: remote.passwordHash,
              passwordSalt: remote.passwordSalt
            };
            if (remote.pinHash && remote.pinSalt) {
              created.pinHash = remote.pinHash;
              created.pinSalt = remote.pinSalt;
            }
            currentLocal.push(created);
            byUsername.set(key, created);
            adminsChanged = true;
            return;
          }

          ['fullName', 'role'].forEach(field => {
            if (remote[field] && remote[field] !== local[field]) {
              local[field] = remote[field];
              adminsChanged = true;
            }
          });

          ['password', 'pin'].forEach(field => {
            if (!remote[field + 'Hash'] || !remote[field + 'Salt']) return;
            if (local[field + 'Hash'] !== remote[field + 'Hash']
              || local[field + 'Salt'] !== remote[field + 'Salt']) {
              local[field + 'Hash'] = remote[field + 'Hash'];
              local[field + 'Salt'] = remote[field + 'Salt'];
              delete local[field]; // không giữ lại bản plaintext cũ
              adminsChanged = true;
            }
          });
        });

        if (adminsChanged) {
          writeKey(STORAGE_KEYS.ADMIN_USERS, currentLocal);
        }
      }

      // 2. Đồng bộ danh sách sinh viên đăng ký
      if (Array.isArray(payload.students)) {
        writeKey(STORAGE_KEYS.STUDENTS, payload.students);
      }

      // 3. Đồng bộ lịch phân ca tháng & tuần
      if (payload.monthSchedule) {
        writeKey(STORAGE_KEYS.MONTH_SCHEDULE, payload.monthSchedule);
      }
      if (payload.scheduleResult) {
        writeKey(STORAGE_KEYS.SCHEDULE, payload.scheduleResult);
      }
      if (payload.twoWeekSchedule) {
        writeKey(STORAGE_KEYS.TWO_WEEK_SCHEDULE, payload.twoWeekSchedule);
      }

      // 4. Đồng bộ cấu hình cổng tuyển sinh
      if (payload.regConfig && typeof payload.regConfig === 'object') {
        writeKey(STORAGE_KEYS.REG_CONFIG, payload.regConfig);
      }

      // 4b. Khoá tháng ca rảnh — máy mới CẦN CÓ để không xoá nhầm ca rảnh thật.
      // Ghi dạng chuỗi thô 'YYYY-MM'; trước đây writeKey JSON.stringify khiến
      // key thành `"2026-11"` và lần F5 sau admin xoá sạch ca rảnh.
      if (typeof payload.availabilityMonth === 'string' && payload.availabilityMonth) {
        const currentLocal = readAvailabilityMonthRaw();
        if (!currentLocal) {
          writeAvailabilityMonthRaw(payload.availabilityMonth);
        }
      }

      // 4c. Cấu hình số người/ca theo tháng (1/2 + ca đặc biệt 3 người).
      if (payload.shiftCapacity && typeof payload.shiftCapacity === 'object'
        && !Array.isArray(payload.shiftCapacity)) {
        writeKey(STORAGE_KEYS.SHIFT_CAPACITY, payload.shiftCapacity);
      }

      // 5. Đồng bộ sự kiện & sao lưu
      // eventsReconciled: danh sách sự kiện trên máy giờ đã khớp Cloud (ghi
      // vào cfg.eventsSyncedAt ở dưới). keptUnsyncedEvents: giữ danh sách cũ
      // chưa từng lên Cloud và đánh dấu dirty để lần đẩy sau tải nó lên.
      let eventsReconciled = false;
      let keptUnsyncedEvents = false;
      if (Array.isArray(payload.events)) {
        if (writeKey(STORAGE_KEYS.EVENTS, payload.events)) eventsReconciled = true;
      } else if (payload.events === undefined
        && payload.eventsMeta && typeof payload.eventsMeta === 'object'
        && Number(payload.eventsMeta.count) === 0) {
        // Máy khác đã xoá sự kiện CUỐI CÙNG: Firebase bỏ khoá `events`, chỉ còn
        // dấu đếm = 0. Không có dấu này thì "thiếu khoá" vẫn nghĩa là "Cloud
        // chưa có", giữ nguyên danh sách trên máy như trước.
        //
        // Nhưng dấu đếm = 0 chỉ là "Cloud không có sự kiện", không nói được
        // sự kiện trên máy NÀY đã từng lên Cloud chưa. Bản trước e9560cc lưu
        // sự kiện mà không đẩy, không đánh dấu dirty: xoá theo dấu đếm là mất
        // hẳn sự kiện chỉ có trên máy này. Nên chỉ xoá khi danh sách trên máy
        // đã từng khớp Cloud (eventsSyncedAt); còn lại giữ và đánh dấu dirty.
        let storedEvents = null;
        try { storedEvents = localStorage.getItem(STORAGE_KEYS.EVENTS); } catch (e) { storedEvents = null; }
        const hasLocalEvents = storedEvents !== null && storedEvents !== '[]';
        const syncedBefore = Number(getConfig().eventsSyncedAt) > 0;
        if (!hasLocalEvents) {
          eventsReconciled = true;
        } else if (syncedBefore) {
          if (writeKey(STORAGE_KEYS.EVENTS, [])) eventsReconciled = true;
        } else {
          keptUnsyncedEvents = true;
        }
      }
      if (Array.isArray(payload.webBackups)) {
        writeKey(STORAGE_KEYS.WEB_BACKUPS, payload.webBackups);
      }
      if (Array.isArray(payload.swapRequests)) {
        writeKey(STORAGE_KEYS.SWAP_REQUESTS, payload.swapRequests);
      }
      const allMonthsData = payload.allMonthSchedules || payload.allMonths;
      if (allMonthsData && typeof allMonthsData === 'object') {
        writeKey(STORAGE_KEYS.ALL_MONTHS, allMonthsData);
      }
      if (payload.activeMonth !== undefined && payload.activeMonth !== null) {
        // Chuẩn hoá về object {month, year} — chấp nhận cả dạng chuỗi "2026-12"
        // của phiên bản cũ, tránh mất vị trí tháng khi kéo từ Cloud cũ.
        const normalized = normalizeActiveMonth(payload.activeMonth);
        if (normalized && safeSetItem(STORAGE_KEYS.ACTIVE_MONTH, JSON.stringify(normalized))) {
          touchedKeys.push(STORAGE_KEYS.ACTIVE_MONTH);
        }
      }

      // Cập nhật timestamp lần đồng bộ
      const cfg = getConfig();
      cfg.lastSyncTime = Date.now();
      // Ghi nhận mốc thời gian của bản trên Cloud để phát hiện xung đột ở lần sau
      if (payload.updatedAt) cfg.lastCloudUpdatedAt = payload.updatedAt;
      if (eventsReconciled) cfg.eventsSyncedAt = cfg.lastSyncTime;
      if (keptUnsyncedEvents) cfg.localUpdatedAt = Date.now();
      safeSetItem(STORAGE_KEYS.CLOUD_CONFIG, JSON.stringify(cfg));

      // Phát sự kiện để các view lắng nghe và re-render tự động.
      // Lưu ý: Event('storage') thuần KHÔNG có .key nên các nhánh e.key===... không
      // bao giờ chạy. Dùng CustomEvent 'ts:data-changed' kèm danh sách key.
      try {
        window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: touchedKeys } }));
        window.dispatchEvent(new CustomEvent('ts:cloud-synced', { detail: { payload } }));
      } catch (evErr) {}

      // Nếu hàm adminReloadAdminUsers có sẵn (ở màn hình đăng nhập), kích hoạt nạp lại
      if (typeof window.adminReloadAdminUsers === 'function') {
        window.adminReloadAdminUsers();
      }

      notifyStatusChange();
      return { success: true, timestamp: cfg.lastSyncTime, keys: touchedKeys, keptUnsyncedEvents };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  /**
   * ==========================================================================
   * DỮ LIỆU CÔNG KHAI CHO TRANG SINH VIÊN (KHÔNG PII)
   * ==========================================================================
   * Chỉ các trường cần cho việc tra cứu MSSV, xem lịch và đăng ký ca:
   *   - id, studentId, fullName
   *   - registrationMonth, monthlyAvailableShifts, availableShifts
   * Tuyệt đối KHÔNG đưa phone/email/bank/passwordHash/pinHash lên nhánh này.
   *
   * H24: KHÔNG công bố `role`. Nhánh `tvts_public` ai đã đăng nhập (kể cả phiên
   * ẩn danh của sinh viên) cũng đọc được, nên một trường `role` ở đây là lộ
   * phân loại Cũ/Mới của toàn bộ CTV. Vai trò chỉ nằm ở `tvts_production_data`
   * và localStorage của máy cán bộ.
   */
  function publicStudentRecord(student) {
    if (!student || typeof student !== 'object') return null;
    const record = {
      id: student.id,
      studentId: student.studentId,
      fullName: student.fullName
    };
    ['registrationMonth', 'monthlyAvailableShifts', 'availableShifts', 'faculty', 'className']
      .forEach(field => {
        if (student[field] !== undefined && student[field] !== null) {
          record[field] = student[field];
        }
      });
    if (student.updatedAt) record.updatedAt = student.updatedAt;
    return record;
  }

  /**
   * Trạng thái đổi ca được công bố cho trang sinh viên.
   *
   * CHỈ các trường cần để hiển thị kết quả duyệt. Tuyệt đối không có
   * reason / studentName / targetStudentName / uid (dữ liệu riêng tư).
   */
  function publicSwapStatus(swap) {
    if (!swap || typeof swap !== 'object' || !swap.id) return null;
    const record = {
      id: String(swap.id),
      studentId: typeof swap.studentId === 'string' ? swap.studentId : '',
      status: typeof swap.status === 'string' ? swap.status : 'pending',
      weekNum: Number(swap.weekNum) || 0,
      shiftId: typeof swap.shiftId === 'string' ? swap.shiftId : ''
    };
    if (typeof swap.targetStudentId === 'string' && swap.targetStudentId) {
      record.targetStudentId = swap.targetStudentId;
    }
    return record;
  }

  /** Đọc JSON từ localStorage, trả về mặc định nếu thiếu/hỏng. */
  function readStorageJson(key, defaultValue) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null || raw === undefined) return defaultValue;
      try {
        return JSON.parse(raw);
      } catch (jsonErr) {
        return raw;
      }
    } catch (e) {
      return defaultValue;
    }
  }

  /**
   * Các khoá PII TUYỆT ĐỐI không được xuất hiện trong nhánh công khai.
   * Lịch trực chứa nguyên object sinh viên (oldMember/newMember), nên chỉ
   * whitelist `directory` là KHÔNG đủ — phải quét sâu toàn bộ lịch/sự kiện.
   */
  const PUBLIC_SENSITIVE_KEYS = new Set([
    'phone', 'mobile', 'email', 'bankname', 'bankaccount',
    'password', 'passwordsalt', 'passwordhash',
    'pin', 'pinsalt', 'pinhash',
    'address', 'cccd', 'cmnd', 'dob', 'birthday', 'ngaysinh', 'quequan'
  ]);

  function isSensitivePublicKey(key) {
    const k = String(key || '').toLowerCase();
    if (!k) return false;
    if (PUBLIC_SENSITIVE_KEYS.has(k)) return true;
    return k.endsWith('phone') || k.endsWith('email')
      || k.endsWith('bankaccount') || k.endsWith('bankname')
      || k.endsWith('password') || k.endsWith('pinhash') || k.endsWith('pinsalt');
  }

  /**
   * Bản sao sạch PII của dữ liệu công khai (lịch, sự kiện, cấu hình).
   * Không sửa object gốc trong localStorage.
   */
  function sanitizePublicData(value, depth) {
    const level = depth || 0;
    if (level > 20) return null;
    if (Array.isArray(value)) {
      return value.map(item => sanitizePublicData(item, level + 1));
    }
    if (!value || typeof value !== 'object') return value;
    const clean = {};
    Object.keys(value).forEach(key => {
      if (isSensitivePublicKey(key)) return;
      clean[key] = sanitizePublicData(value[key], level + 1);
    });
    return clean;
  }

  /**
   * ==========================================================================
   * H24 — NHÁNH CÔNG KHAI KHÔNG ĐƯỢC CHỨA VAI TRÒ (Cũ/Mới, Chính thức/Tập sự)
   * ==========================================================================
   * Ba nguồn lộ vai trò trong `tvts_public` trước đợt này:
   *   1. `directory[].role` (đã bỏ ở publicStudentRecord).
   *   2. Lịch trực giữ nguyên ba khoá theo vị trí vai trò
   *      `oldMember` / `newMember` / `thirdMember` — ở chế độ ghép cặp, VỊ TRÍ
   *      chính là vai trò, nên chỉ xoá trường `role` bên trong là chưa đủ.
   *   3. `studentStats[].role`, `summary.oldStudentsCount/newStudentsCount`,
   *      `warnings` ("Thiếu nhóm Người Cũ…", "Tập sự…") trong kết quả xếp ca.
   *
   * `publicBranchData()` xử lý cả ba: xoá khoá vai trò ở MỌI cấp, gộp ba khoá
   * vị trí thành một mảng `members` xếp theo họ tên rồi id (thứ tự KHÔNG phụ
   * thuộc vai trò), và tính lại `status` theo SỐ người so với mức nền.
   */
  const PUBLIC_ROLE_POSITION_KEYS = ['oldMember', 'newMember', 'thirdMember'];

  /** Khoá mang nghĩa vai trò / thống kê theo vai trò — cấm ở nhánh công khai. */
  const PUBLIC_ROLE_KEYS = new Set([
    'role', 'roles', 'rolelabel', 'roletag', 'rolekey', 'roletype', 'rolename',
    'isnew', 'isold', 'isnewmember', 'isoldmember',
    'oldmember', 'newmember', 'thirdmember',
    'oldstudentscount', 'newstudentscount', 'oldcount', 'newcount',
    'oldmembers', 'newmembers', 'oldmembercount', 'newmembercount',
    // Chẩn đoán xếp ca của cán bộ: văn bản có chữ "Người Cũ" / "Tập sự".
    'warnings'
  ]);

  /**
   * Dấu nội bộ của trang cán bộ, không phải dữ liệu cá nhân nhưng cũng không
   * có việc gì ở nhánh công khai. `availabilityCalendar` (js/admin.js: ca rảnh
   * đã được dời theo lịch 5 tuần) nằm trên bản ghi CTV, nên đi theo mọi object
   * CTV mà kết quả xếp ca nhúng vào lịch (unassignedMembers, monthSnapshot…).
   */
  const PUBLIC_INTERNAL_KEYS = new Set(['availabilitycalendar']);

  function isPublicRoleKey(key) {
    const k = String(key || '').toLowerCase();
    if (!k) return false;
    if (PUBLIC_ROLE_KEYS.has(k)) return true;
    return k.endsWith('role') || k.endsWith('rolelabel') || k.endsWith('rolekey');
  }

  /** Bản ghi người trực TRUNG TÍNH: chỉ đủ để sinh viên tra cứu ca. */
  function neutralMemberRecord(member) {
    if (!member || typeof member !== 'object') return null;
    const text = (v) => (v === undefined || v === null ? '' : String(v));
    const record = {
      id: text(member.id),
      studentId: text(member.studentId),
      fullName: text(member.fullName)
    };
    if (!record.id && !record.studentId && !record.fullName) return null;
    return record;
  }

  /**
   * Thứ tự công bố: họ tên rồi id, so sánh chuỗi thuần (không phụ thuộc locale
   * để máy cán bộ và máy sinh viên luôn xếp giống nhau).
   */
  function compareNeutralMembers(a, b) {
    if (a.fullName !== b.fullName) return a.fullName < b.fullName ? -1 : 1;
    if (a.id !== b.id) return a.id < b.id ? -1 : 1;
    if (a.studentId !== b.studentId) return a.studentId < b.studentId ? -1 : 1;
    return 0;
  }

  function isScheduleSlotObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    return PUBLIC_ROLE_POSITION_KEYS.some(
      key => Object.prototype.hasOwnProperty.call(value, key)
    ) || Array.isArray(value.members);
  }

  const PUBLIC_SLOT_STATUSES = new Set(['full', 'partial', 'empty']);

  /**
   * sync-rules-privacy-02 — dữ liệu SỰ KIỆN không được đi theo lịch ra nhánh
   * công khai. `saveSchedule()` chụp `monthSnapshot.events` = NGUYÊN bản ghi
   * sự kiện (MSSV đăng ký, người được phân công, ghi chú nội bộ, hạn mức từng
   * nhóm, ánh xạ ghế mờ `poolOf`) vào lịch tháng, và lịch tháng được công bố.
   *
   * Hai lớp chặn:
   *  1. `monthSnapshot` đi qua WHITELIST `publicMonthSnapshot` (chỉ còn phần
   *     hồ sơ CTV, mà hồ sơ đó lại qua whitelist `publicStudentRecord`).
   *  2. Phòng thủ chiều sâu: các khoá dưới đây bị bỏ ở MỌI cấp của lịch. Cổng
   *     sinh viên chỉ đọc sự kiện từ `eventBoard` (whitelist riêng), không bao
   *     giờ đọc một mảng `events` lồng trong lịch.
   */
  const PUBLIC_NESTED_EVENT_KEYS = new Set([
    'events', 'eventpools',
    'assignedstudentids', 'assignedstudents',
    'registeredmssvs', 'registeredmssv', 'registrants',
    'participants', 'participantids', 'attendees', 'attendeeids',
    'poolof', 'oldseats', 'newseats'
  ]);

  const PUBLIC_MONTH_SNAPSHOT_KEYS = ['version', 'capturedAt', 'month', 'year'];

  function publicMonthSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
    const clean = {};
    PUBLIC_MONTH_SNAPSHOT_KEYS.forEach(key => {
      const v = snapshot[key];
      if (typeof v === 'number' || typeof v === 'string') clean[key] = v;
    });
    clean.students = Array.isArray(snapshot.students)
      ? snapshot.students.map(publicStudentRecord).filter(Boolean)
      : [];
    return clean;
  }

  function publicBranchData(value, depth) {
    const level = depth || 0;
    if (level > 20) return null;
    if (Array.isArray(value)) {
      return value.map(item => publicBranchData(item, level + 1));
    }
    if (!value || typeof value !== 'object') return value;

    const slot = isScheduleSlotObject(value);
    const clean = {};
    Object.keys(value).forEach(key => {
      if (isSensitivePublicKey(key)) return;
      if (isPublicRoleKey(key)) return;
      if (PUBLIC_NESTED_EVENT_KEYS.has(String(key).toLowerCase())) return;
      if (PUBLIC_INTERNAL_KEYS.has(String(key).toLowerCase())) return;
      if (slot && key === 'members') return;
      if (key === 'monthSnapshot') {
        clean[key] = publicMonthSnapshot(value[key]);
        return;
      }
      clean[key] = publicBranchData(value[key], level + 1);
    });

    if (!slot) return clean;

    const members = [];
    const seen = new Set();
    const collect = (raw) => {
      const rec = neutralMemberRecord(raw);
      if (!rec) return;
      const fingerprint = `${rec.id}|${rec.studentId}|${rec.fullName}`;
      if (seen.has(fingerprint)) return;
      seen.add(fingerprint);
      members.push(rec);
    };
    (Array.isArray(value.members) ? value.members : []).forEach(collect);
    PUBLIC_ROLE_POSITION_KEYS.forEach(key => collect(value[key]));
    members.sort(compareNeutralMembers);
    clean.members = members;

    // `status` cũ suy ra từ VỊ TRÍ: ca nền 1 người chỉ 'full' khi người đó nằm
    // ở ô oldMember, nên một ca "full" có 1 người là lộ vai trò. Tính lại theo
    // số người để trạng thái không còn mang thông tin vai trò.
    if (typeof value.status === 'string' && PUBLIC_SLOT_STATUSES.has(value.status)) {
      const baseCapacity = Number(value.capacity) === 1 ? 1 : 2;
      clean.status = members.length >= baseCapacity
        ? 'full'
        : (members.length > 0 ? 'partial' : 'empty');
    }
    return clean;
  }

  /**
   * Sự kiện công bố: CHỈ phần mô tả, không kèm danh sách người tham gia.
   *
   * Trang sinh viên hiện KHÔNG đọc khoá `events` (sẽ dùng `eventBoard` riêng
   * theo tasks/event-registration-plan.md bước E3), nên `assignedStudentIds`
   * — tức danh sách MSSV của những người được phân công — là dữ liệu cá nhân
   * bị công bố mà không ai dùng. Bỏ hẳn khỏi nhánh công khai.
   */
  const PUBLIC_EVENT_PARTICIPANT_KEYS = new Set([
    'assignedstudentids', 'assignedstudents', 'participants', 'participantids',
    'attendees', 'attendeeids', 'registrations', 'registeredmssv', 'members'
  ]);

  /**
   * ==========================================================================
   * BẢNG SỰ KIỆN CÔNG KHAI (`tvts_public/eventBoard`) & HẠN MỨC RIÊNG
   * ==========================================================================
   * Chỉ các khoá trong whitelist dưới đây được công bố. Whitelist (chứ không
   * phải blacklist) là điều kiện để một trường mới thêm vào bản ghi sự kiện —
   * ví dụ `registration.poolOf` hay `registeredMssvs` — KHÔNG tự động rò ra
   * nhánh mà ai đăng nhập cũng đọc được.
   */
  const PUBLIC_EVENT_BOARD_KEYS = [
    'title', 'description', 'date', 'timeOfDay', 'startTime', 'endTime',
    'location', 'workUnits', 'open', 'deadline', 'seats', 'updatedAt'
  ];

  const EVENT_MSSV_PATTERN = /^[A-Za-z0-9_-]{2,32}$/;

  function eventSeatGroupMap(registration) {
    const map = registration && typeof registration === 'object' ? registration.poolOf : null;
    if (!map || typeof map !== 'object') return null;
    const a = map.old;
    const b = map.new;
    if ((a !== 'p' && a !== 'q') || (b !== 'p' && b !== 'q') || a === b) return null;
    return { old: a, new: b };
  }

  function isEventRegistrationLive(evt) {
    if (!evt || typeof evt !== 'object' || !evt.id) return false;
    const reg = evt.registration;
    return Boolean(reg && typeof reg === 'object' && reg.enabled === true);
  }

  /**
   * `tvts_production_data/eventPools/{eventId}/{MSSV}` = 'p' | 'q'.
   * Chỉ sinh cho sự kiện ĐANG bật đăng ký và CÓ chia hạn mức — sự kiện
   * "ai cũng đăng ký được" không cần ánh xạ nào.
   */
  function buildEventPools() {
    const events = readStorageJson(STORAGE_KEYS.EVENTS, []);
    const students = readStorageJson(STORAGE_KEYS.STUDENTS, []);
    if (!Array.isArray(events) || !Array.isArray(students) || students.length === 0) return {};

    const pools = {};
    events.forEach(evt => {
      if (!isEventRegistrationLive(evt)) return;
      const reg = evt.registration;
      if (reg.mode !== 'split') return;
      const map = eventSeatGroupMap(reg);
      if (!map) return;

      const node = {};
      students.forEach(st => {
        if (!st || typeof st !== 'object') return;
        const mssv = String(st.studentId || st.id || '').trim();
        if (!EVENT_MSSV_PATTERN.test(mssv)) return;
        node[mssv] = st.role === 'old' ? map.old : map.new;
      });
      if (Object.keys(node).length > 0) pools[String(evt.id)] = node;
    });
    return pools;
  }

  /**
   * Bảng sự kiện công khai. Trả về `null` khi không có sự kiện nào đang bật
   * đăng ký (PATCH null xoá nhánh, đúng ý: bảng rỗng thì trang sinh viên ẩn
   * hẳn mục sự kiện), hoặc `undefined` khi chưa nạp được js/event_board.js —
   * khi đó khoá bị bỏ khỏi payload để PATCH không xoá bảng đang chạy.
   */
  function buildEventBoard() {
    const seatPlanner = (typeof window !== 'undefined' && window.EventBoard)
      ? window.EventBoard
      : null;
    if (!seatPlanner || typeof seatPlanner.buildSeatPlan !== 'function') return undefined;

    const events = readStorageJson(STORAGE_KEYS.EVENTS, []);
    if (!Array.isArray(events)) return null;

    const text = (value, max) => String(value === null || value === undefined ? '' : value)
      .trim().slice(0, max || 200);
    const board = {};
    const now = Date.now();

    events.forEach(evt => {
      if (!isEventRegistrationLive(evt)) return;
      const id = String(evt.id);
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return;
      const reg = evt.registration;

      let seats;
      if (reg.mode === 'split') {
        const map = eventSeatGroupMap(reg);
        if (!map) return;
        const groupSizes = {};
        groupSizes[map.old] = Number(reg.oldSeats) || 0;
        groupSizes[map.new] = Number(reg.newSeats) || 0;
        seats = seatPlanner.buildSeatPlan({ mode: 'split', groupSizes: groupSizes });
      } else {
        seats = seatPlanner.buildSeatPlan({ mode: 'any', capacity: Number(reg.capacity) || 0 });
      }
      if (!seats || Object.keys(seats).length === 0) return;

      const entry = {
        title: text(evt.title),
        description: text(reg.description, 500),
        date: text(evt.date, 20),
        timeOfDay: text(evt.timeOfDay, 20) || 'morning',
        startTime: text(reg.startTime, 5),
        endTime: text(reg.endTime, 5),
        location: text(evt.location),
        workUnits: Number(evt.workUnits) || 0,
        open: reg.open === true,
        deadline: Number(reg.deadline) || 0,
        seats: seats,
        updatedAt: now
      };
      // Khoá nào không nằm trong whitelist thì không tồn tại ở đây — vòng lặp
      // này là chốt cuối, đỏ ngay nếu ai thêm trường mới mà quên khai báo.
      Object.keys(entry).forEach(key => {
        if (PUBLIC_EVENT_BOARD_KEYS.indexOf(key) === -1) delete entry[key];
      });
      board[id] = entry;
    });

    return Object.keys(board).length > 0 ? board : null;
  }

  /** Lọc bảng sự kiện nhận từ Cloud về đúng whitelist trước khi ghi vào máy. */
  function sanitizeEventBoard(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
    const clean = {};
    Object.keys(input).forEach(id => {
      const entry = input[id];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      const row = {};
      PUBLIC_EVENT_BOARD_KEYS.forEach(key => {
        if (entry[key] === undefined || entry[key] === null) return;
        if (key === 'seats') {
          if (typeof entry.seats !== 'object' || Array.isArray(entry.seats)) return;
          const seats = {};
          Object.keys(entry.seats).forEach(seatKey => {
            if (/^[apq][0-9]{1,3}$/.test(seatKey) && entry.seats[seatKey] === true) {
              seats[seatKey] = true;
            }
          });
          row.seats = seats;
          return;
        }
        row[key] = entry[key];
      });
      clean[String(id)] = row;
    });
    return clean;
  }

  function publicEventList(input) {
    const list = Array.isArray(input) ? input : [];
    return list.map(item => {
      const clean = publicBranchData(item);
      if (!clean || typeof clean !== 'object') return clean;
      Object.keys(clean).forEach(key => {
        if (PUBLIC_EVENT_PARTICIPANT_KEYS.has(String(key).toLowerCase())) delete clean[key];
      });
      return clean;
    });
  }

  /**
   * Đóng gói bản CÔNG KHAI từ LocalStorage của cán bộ.
   * Dùng PATCH để không xoá nhánh khác nếu máy này chưa có dữ liệu.
   */
  function buildPublicPayload() {
    const localStudents = readStorageJson(STORAGE_KEYS.STUDENTS, null);
    const directory = Array.isArray(localStudents)
      ? localStudents.map(publicStudentRecord).filter(Boolean)
      : [];

    const cfg = getConfig();
    const localSwaps = readStorageJson(STORAGE_KEYS.SWAP_REQUESTS, []);
    // Cùng giới hạn 200 với danh sách cục bộ; chỉ công bố trạng thái, không PII.
    const swapStatuses = Array.isArray(localSwaps)
      ? localSwaps.slice(0, 200).map(publicSwapStatus).filter(Boolean)
      : [];
    const payload = {
      meta: {
        updatedAt: Date.now(),
        version: 'public-1.1'
      },
      // Cấu hình client công khai (Web API Key KHÔNG phải bí mật). Nhờ đó máy
      // sinh viên biết API Key để tạo phiên ẩn danh mà không cần nhập tay.
      clientConfig: {
        apiKey: (cfg.apiKey || '').trim(),
        authDomain: cfg.authDomain || 'vtt123-76e07.firebaseapp.com',
        projectId: cfg.projectId || 'vtt123-76e07'
      },
      scheduleResult: publicBranchData(readStorageJson(STORAGE_KEYS.SCHEDULE, null)),
      twoWeekSchedule: publicBranchData(readStorageJson(STORAGE_KEYS.TWO_WEEK_SCHEDULE, null)),
      monthSchedule: publicBranchData(readStorageJson(STORAGE_KEYS.MONTH_SCHEDULE, null)),
      regConfig: publicBranchData(readStorageJson(STORAGE_KEYS.REG_CONFIG, null)),
      // `events` công khai bị NGỪNG công bố: nó mang `assignedStudentIds`
      // (MSSV của người được phân công) mà trang sinh viên chưa bao giờ đọc.
      // Gửi null để lần đẩy đầu tiên xoá luôn bản cũ đang nằm trên Cloud
      // (PATCH chỉ chạm khoá được gửi, nên không gửi là giữ nguyên bản cũ).
      // Thay thế là `eventBoard` dưới đây: whitelist, không có người tham gia.
      events: null,
      // Nhánh công khai ai cũng đọc được -> KHÔNG được chứa định danh thiết bị.
      // `allMonths` là bản trùng y hệt của `allMonthSchedules` (cùng đọc một
      // khoá), nên chỉ công bố một bản để giảm một nửa dung lượng.
      allMonthSchedules: publicBranchData(readStorageJson(STORAGE_KEYS.ALL_MONTHS, {})),
      // Bản cũ (trước H24) còn để lại hai khoá này trên Cloud: `allMonths` mang
      // vai trò Cũ/Mới, `deviceId` là định danh thiết bị. PATCH chỉ chạm khoá được
      // gửi, nên phải gửi null để lần đẩy đầu tiên xoá chúng khỏi nhánh công khai.
      allMonths: null,
      deviceId: null,
      activeMonth: normalizeActiveMonth(readStorageJson(STORAGE_KEYS.ACTIVE_MONTH, null)),
      availabilityMonth: normalizeAvailabilityMonthKey(
        readStorageJson(STORAGE_KEYS.AVAILABILITY_MONTH, null)
      ) || null,
      swapStatuses,
      updatedAt: Date.now(),
      version: 'public-1.1'
    };

    // Bảng sự kiện cho sinh viên đăng ký. `undefined` (chưa nạp được module sơ
    // đồ ghế) thì bỏ hẳn khoá để PATCH không xoá bảng đang chạy.
    const eventBoard = buildEventBoard();
    if (eventBoard !== undefined) {
      payload.eventBoard = eventBoard;
    }

    // Cùng nguyên tắc chống xoá nhầm như buildPayload: máy chưa có danh sách
    // thì không gửi khoá directory (PATCH sẽ giữ nguyên bản cũ trên Cloud).
    if (directory.length > 0) {
      payload.directory = directory;
      // Chỉ mục MSSV hợp lệ để Rules chặn người lạ chiếm MSSV ngoài danh sách CTV.
      // PATCH thay thế nguyên node con cấp 1, nên MSSV đã xoá khỏi danh sách
      // cũng biến mất khỏi chỉ mục ở lần đẩy kế tiếp (giống `directory`).
      payload.mssvIndex = {};
      directory.forEach(rec => {
        const id = String(rec.studentId || rec.id || '').trim();
        if (/^[A-Za-z0-9_-]{2,32}$/.test(id)) payload.mssvIndex[id] = true;
      });
    }
    return payload;
  }

  /**
   * Gộp trạng thái đổi ca CÔNG KHAI vào danh sách cục bộ.
   *
   * - Chỉ cập nhật các yêu cầu ĐÃ CÓ trên máy (không tạo yêu cầu lạ).
   * - Chỉ chạm status/weekNum/shiftId/targetStudentId; giữ nguyên reason,
   *   studentName, targetStudentName, uid...
   * - Không để bản pending cũ trên Cloud ghi đè kết quả đã duyệt trên máy.
   */
  const PUBLIC_SWAP_STATUS_VALUES = new Set(['pending', 'approved', 'rejected', 'cancelled']);

  function normalizePublicSwapStatusList(input) {
    if (Array.isArray(input)) return input;
    if (input && typeof input === 'object') {
      return Object.keys(input).map(key => {
        const item = input[key];
        if (!item || typeof item !== 'object') return null;
        return Object.assign({ id: key }, item);
      }).filter(Boolean);
    }
    return [];
  }

  function mergePublicSwapStatuses(localList, remoteList) {
    const swaps = Array.isArray(localList)
      ? localList.map(item => Object.assign({}, item))
      : [];
    const indexById = new Map();
    swaps.forEach((item, index) => {
      if (item && item.id) indexById.set(String(item.id), index);
    });

    let updated = 0;
    normalizePublicSwapStatusList(remoteList).forEach(remote => {
      if (!remote || !remote.id) return;
      const index = indexById.get(String(remote.id));
      if (index === undefined) return; // KHÔNG tạo yêu cầu lạ từ nhánh công khai
      const current = swaps[index];
      let changed = false;

      if (typeof remote.status === 'string' && PUBLIC_SWAP_STATUS_VALUES.has(remote.status)) {
        const localHandled = current.status === 'approved' || current.status === 'rejected';
        const remotePending = remote.status === 'pending';
        if (!(localHandled && remotePending) && current.status !== remote.status) {
          current.status = remote.status;
          changed = true;
        }
      }

      const weekNum = Number(remote.weekNum);
      if (Number.isInteger(weekNum) && weekNum >= 1 && weekNum <= maxWeekCount()
        && current.weekNum !== weekNum) {
        current.weekNum = weekNum;
        changed = true;
      }

      if (typeof remote.shiftId === 'string' && remote.shiftId
        && current.shiftId !== remote.shiftId) {
        current.shiftId = remote.shiftId;
        changed = true;
      }

      if (typeof remote.targetStudentId === 'string'
        && current.targetStudentId !== remote.targetStudentId) {
        current.targetStudentId = remote.targetStudentId;
        changed = true;
      }

      if (changed) updated++;
    });

    return { swaps, updated };
  }

  /**
   * Áp dụng dữ liệu CÔNG KHAI vào LocalStorage của trang sinh viên.
   * Không bao giờ ghi adminUsers / webBackups / swapRequests nguyên bản từ
   * nhánh này; chỉ gộp trạng thái đổi ca (swapStatuses) vào yêu cầu đã có.
   */
  function applyPublicPayload(payload, options) {
    // fullSnapshot: payload là TOÀN BỘ nhánh tvts_public vừa GET thành công
    // (không phải một phần). Chỉ khi đó "thiếu khoá" mới có nghĩa "đã bị xoá".
    const fullSnapshot = Boolean(options && options.fullSnapshot === true);
    if (!payload || typeof payload !== 'object') {
      return { success: false, error: 'Payload công khai không hợp lệ' };
    }

    const touchedKeys = [];

    function writeKey(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
        touchedKeys.push(key);
        return true;
      } catch (e) {
        console.warn(`[CloudSync] Không ghi được "${key}":`, e);
        return false;
      }
    }

    try {
      const remoteDirectory = Array.isArray(payload.directory)
        ? payload.directory
        : (Array.isArray(payload.students) ? payload.students : null);
      if (remoteDirectory) {
        const sanitized = remoteDirectory.map(publicStudentRecord).filter(Boolean);
        writeKey(STORAGE_KEYS.STUDENTS, sanitized);
      }

      // Dùng publicBranchData (không phải sanitizePublicData) để payload CŨ còn
      // trên Cloud — bản còn giữ oldMember/newMember/role — cũng được chuyển về
      // dạng trung tính NGAY khi ghi vào máy sinh viên: vai trò không bao giờ
      // nằm trong localStorage của cổng sinh viên.
      if (payload.monthSchedule) writeKey(STORAGE_KEYS.MONTH_SCHEDULE, publicBranchData(payload.monthSchedule));
      if (payload.scheduleResult) writeKey(STORAGE_KEYS.SCHEDULE, publicBranchData(payload.scheduleResult));
      if (payload.twoWeekSchedule) writeKey(STORAGE_KEYS.TWO_WEEK_SCHEDULE, publicBranchData(payload.twoWeekSchedule));

      if (payload.regConfig && typeof payload.regConfig === 'object') {
        writeKey(STORAGE_KEYS.REG_CONFIG, publicBranchData(payload.regConfig));
      }

      // Khoá tháng ca rảnh chỉ ghi khi máy chưa có — tránh xoá ca rảnh thật.
      if (typeof payload.availabilityMonth === 'string' && payload.availabilityMonth) {
        const currentLocal = readAvailabilityMonthRaw();
        if (!currentLocal) writeAvailabilityMonthRaw(payload.availabilityMonth);
      }

      // Bảng sự kiện đăng ký trực tuyến. Nhánh `events` cũ KHÔNG còn được ghi
      // vào máy sinh viên: trang sinh viên chưa bao giờ đọc nó, và một payload
      // cũ trên Cloud vẫn mang `assignedStudentIds`.
      //
      // Sự kiện đăng ký cuối cùng bị xoá/tắt → cán bộ đẩy `eventBoard: null`,
      // Firebase xoá hẳn khoá, và GET trả về KHÔNG có `eventBoard`. Nếu chỉ ghi
      // khi có khoá thì bảng cũ nằm mãi trong máy sinh viên (vẫn hiện nút
      // "Đăng ký"). Vì vậy với bản chụp đầy đủ, thiếu khoá = bảng rỗng.
      if (payload.eventBoard !== undefined) {
        writeKey(STORAGE_KEYS.EVENT_BOARD, sanitizeEventBoard(payload.eventBoard));
      } else if (fullSnapshot) {
        const storedBoard = (() => {
          try { return localStorage.getItem(STORAGE_KEYS.EVENT_BOARD); } catch (e) { return null; }
        })();
        if (storedBoard !== null && storedBoard !== '{}') {
          writeKey(STORAGE_KEYS.EVENT_BOARD, {});
        }
      }

      // Trạng thái đổi ca: chỉ cập nhật yêu cầu đã có, không tạo mới và không
      // bao giờ ghi đè lý do/tên người gửi.
      if (payload.swapStatuses !== undefined && payload.swapStatuses !== null) {
        const localSwaps = readStorageJson(STORAGE_KEYS.SWAP_REQUESTS, []);
        const mergedSwaps = mergePublicSwapStatuses(localSwaps, payload.swapStatuses);
        if (mergedSwaps.updated > 0) {
          writeKey(STORAGE_KEYS.SWAP_REQUESTS, mergedSwaps.swaps);
        }
      }

      const allMonthsData = payload.allMonthSchedules || payload.allMonths;
      if (allMonthsData && typeof allMonthsData === 'object') {
        writeKey(STORAGE_KEYS.ALL_MONTHS, publicBranchData(allMonthsData));
      }

      if (payload.activeMonth !== undefined && payload.activeMonth !== null) {
        const normalized = normalizeActiveMonth(payload.activeMonth);
        if (normalized && safeSetItem(STORAGE_KEYS.ACTIVE_MONTH, JSON.stringify(normalized))) {
          touchedKeys.push(STORAGE_KEYS.ACTIVE_MONTH);
        }
      }

      const cfg = getConfig();
      // Nhận Web API Key công khai do cán bộ công bố để máy sinh viên tạo được
      // phiên ẩn danh (Firebase Auth yêu cầu apiKey).
      if (payload.clientConfig && payload.clientConfig.apiKey) {
        cfg.apiKey = payload.clientConfig.apiKey;
        if (payload.clientConfig.authDomain) cfg.authDomain = payload.clientConfig.authDomain;
        if (payload.clientConfig.projectId) cfg.projectId = payload.clientConfig.projectId;
      }
      cfg.lastSyncTime = Date.now();
      cfg.lastPublicSyncTime = Date.now();
      if (payload.updatedAt) cfg.lastCloudUpdatedAt = payload.updatedAt;
      safeSetItem(STORAGE_KEYS.CLOUD_CONFIG, JSON.stringify(cfg));

      try {
        window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: touchedKeys } }));
        window.dispatchEvent(new CustomEvent('ts:cloud-synced', { detail: { payload, public: true } }));
      } catch (evErr) {}

      notifyStatusChange();
      return { success: true, timestamp: cfg.lastSyncTime, keys: touchedKeys };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  /** Đẩy riêng nhánh dữ liệu công khai (chỉ cán bộ đã đăng nhập mới ghi được). */
  async function pushPublicToCloud(customCfg) {
    const cfg = customCfg || getConfig();
    if (isStudentMode(cfg)) {
      return { success: false, error: 'Trang sinh viên không có quyền ghi nhánh dữ liệu công khai.' };
    }
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }

    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      return { success: false, error: authErr.message };
    }

    const url = formatFirebaseUrl(cfg.databaseUrl, cfg.publicPath || 'tvts_public', token);
    if (!url) {
      return { success: false, error: 'URL Firebase không hợp lệ!' };
    }
    const payload = buildPublicPayload();

    try {
      const response = await fbFetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Firebase HTTP ${response.status}: ${errorText || response.statusText}`);
      }
      let result = null;
      try { result = await response.json(); } catch (e) { result = null; }
      if (result && typeof result === 'object' && result.error) {
        const detail = typeof result.error === 'string' ? result.error : JSON.stringify(result.error);
        return {
          success: false,
          error: `Firebase từ chối ghi nhánh công khai: ${detail} — kiểm tra Rules của tvts_public.`
        };
      }
      cfg.lastPublicSyncTime = Date.now();
      cfg.publicPendingAt = 0;
      saveConfig(cfg);
      return {
        success: true,
        timestamp: cfg.lastPublicSyncTime,
        message: 'Đã cập nhật dữ liệu công khai cho trang sinh viên!',
        data: result
      };
    } catch (err) {
      return { success: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /** Kéo dữ liệu công khai về máy sinh viên (hoặc cán bộ). */
  async function pullPublicFromCloud(customCfg) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }

    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      token = '';
    }
    const url = formatFirebaseUrl(cfg.databaseUrl, cfg.publicPath || 'tvts_public', token);
    if (!url) {
      return { success: false, error: 'URL Firebase không hợp lệ!' };
    }

    try {
      const response = await fbFetch(url, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Firebase HTTP ${response.status}: ${errorText || response.statusText}`);
      }
      const data = await response.json();
      if (data && typeof data === 'object' && data.error) {
        const detail = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
        throw new Error(`Firebase từ chối truy cập nhánh công khai: ${detail}`);
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return {
          success: true,
          message: 'Đám mây hiện chưa có dữ liệu công khai nào để kéo.',
          data: null
        };
      }

      // `{}` không phải ảnh chụp thật của nhánh (Firebase trả null khi rỗng):
      // không coi là "đủ" để xoá bảng sự kiện đang lưu trên máy.
      const applyRes = applyPublicPayload(data, { fullSnapshot: Object.keys(data).length > 0 });
      if (!applyRes.success) throw new Error(applyRes.error);
      return {
        success: true,
        timestamp: Date.now(),
        keys: applyRes.keys,
        message: 'Đã kéo dữ liệu công khai mới nhất từ Đám mây!',
        data
      };
    } catch (err) {
      return { success: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /**
   * Kéo RIÊNG bảng sự kiện công khai cho tab sinh viên đang mở lâu / vừa khôi
   * phục từ bfcache (sync-rules-privacy-07, student-ui-08).
   *
   * Không dùng pullPublicFromCloud: bản đó ghi lại danh bạ + lịch và phát
   * `ts:data-changed` cho các khoá ấy, khiến trang nạp lại ca rảnh đã lưu của
   * MSSV đang gõ — xoá mất các ô sinh viên vừa tick mà chưa gửi. Ở đây chỉ chạm
   * đúng khoá bảng sự kiện.
   *
   * `eventBoard` vắng mặt (null) chỉ được hiểu là "không còn sự kiện" khi
   * `meta` của nhánh công khai CÓ thật (chứng tỏ GET tới đúng nhánh mà cán bộ
   * đã đẩy). Lỗi HTTP / Rules / mạng / meta rỗng: giữ nguyên bảng trên máy.
   */
  async function pullPublicEventBoard(customCfg) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, changed: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }
    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      token = '';
    }
    const base = String(cfg.publicPath || 'tvts_public').trim().replace(/^\/+|\/+$/g, '');
    const boardUrl = formatFirebaseUrl(cfg.databaseUrl, base + '/eventBoard', token);
    const metaUrl = formatFirebaseUrl(cfg.databaseUrl, base + '/meta', token);
    if (!boardUrl || !metaUrl) {
      return { success: false, changed: false, error: 'URL Firebase không hợp lệ!' };
    }

    async function readNode(url) {
      const response = await fbFetch(url, { method: 'GET', headers: { 'Accept': 'application/json' } });
      if (!response.ok) throw new Error(`Firebase HTTP ${response.status}`);
      const data = await response.json();
      if (data && typeof data === 'object' && data.error) {
        throw new Error('Firebase từ chối đọc bảng sự kiện công khai');
      }
      return data;
    }

    try {
      const nodes = await Promise.all([readNode(boardUrl), readNode(metaUrl)]);
      const board = nodes[0];
      const meta = nodes[1];
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
        return { success: true, changed: false, skipped: true, message: 'Nhánh công khai chưa có dữ liệu.' };
      }
      const next = (board && typeof board === 'object' && !Array.isArray(board))
        ? sanitizeEventBoard(board)
        : {};
      const nextRaw = JSON.stringify(next);
      let prevRaw = null;
      try { prevRaw = localStorage.getItem(STORAGE_KEYS.EVENT_BOARD); } catch (e) { prevRaw = null; }
      if (prevRaw === nextRaw || (prevRaw === null && nextRaw === '{}')) {
        return { success: true, changed: false };
      }
      if (!safeSetItem(STORAGE_KEYS.EVENT_BOARD, nextRaw)) {
        return { success: false, changed: false, error: 'Không ghi được bảng sự kiện vào máy.' };
      }
      try {
        window.dispatchEvent(new CustomEvent('ts:data-changed', {
          detail: { keys: [STORAGE_KEYS.EVENT_BOARD] }
        }));
      } catch (evErr) {}
      return { success: true, changed: true };
    } catch (err) {
      return { success: false, changed: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /**
   * Lấy riêng `clientConfig` công khai (Web API Key) — KHÔNG cần đăng nhập.
   * Dùng để máy mới/mất localStorage tự dựng lại cấu hình Firebase trước khi
   * đăng nhập Google. Không ghi đè danh sách CTV hay dữ liệu riêng tư.
   */
  async function pullPublicClientConfig(customCfg) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }
    const url = formatFirebaseUrl(
      cfg.databaseUrl,
      (cfg.publicPath || 'tvts_public') + '/clientConfig',
      ''
    );
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const response = await fbFetch(url, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: controller ? controller.signal : undefined
      });
      if (timeoutId) clearTimeout(timeoutId);
      if (!response.ok) {
        return { success: false, error: `Firebase HTTP ${response.status}: ${response.statusText}` };
      }
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }
      if (!data || typeof data !== 'object' || !data.apiKey) {
        return {
          success: false,
          error: 'Cloud chưa công bố Web API Key trong tvts_public/clientConfig.'
        };
      }
      const fresh = getConfig();
      fresh.apiKey = String(data.apiKey);
      if (data.authDomain) fresh.authDomain = String(data.authDomain);
      if (data.projectId) fresh.projectId = String(data.projectId);
      safeSetItem(STORAGE_KEYS.CLOUD_CONFIG, JSON.stringify(fresh));
      notifyStatusChange();
      return { success: true, apiKey: fresh.apiKey };
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      const timeout = err && err.name === 'AbortError';
      return {
        success: false,
        error: timeout
          ? 'Hết thời gian kết nối Firebase (>8 giây). Kiểm tra mạng rồi thử lại.'
          : (err.message || 'Lỗi kết nối Firebase Cloud')
      };
    }
  }

  /**
   * ==========================================================================
   * YÊU CẦU TỪ SINH VIÊN (đăng ký ca & đổi ca)
   * ==========================================================================
   * Ghi vào tvts_requests/<loại>/<id>. Rules bắt buộc:
   *   - auth != null (phiên ẩn danh hoặc Google của cán bộ)
   *   - newData.uid === auth.uid (chống sửa yêu cầu của người khác)
   *
   * Ca rảnh: cán bộ nhận và gộp TỰ ĐỘNG, không có bước duyệt từng yêu cầu.
   * Đổi ca: vẫn giữ quy trình cán bộ duyệt vì ảnh hưởng lịch trực đã công bố.
   */

  function generateRequestId(prefix) {
    return (prefix || 'req') + '_'
      + Date.now().toString(36) + '_'
      + Math.random().toString(36).slice(2, 8);
  }

  /** Thông tin định danh đọc từ ID token. */
  function readTokenIdentity(token) {
    const claims = decodeJwtPayload(token) || {};
    const firebaseClaim = (claims && claims.firebase) || {};
    return {
      token: token,
      uid: claims.user_id || claims.sub || '',
      email: claims.email || '',
      provider: firebaseClaim.sign_in_provider || '',
      isStaff: firebaseClaim.sign_in_provider === 'google.com' && Boolean(claims.email)
    };
  }

  /**
   * Phiên dùng để ghi yêu cầu sinh viên: ưu tiên phiên ẩn danh đã lưu trên
   * máy, sau đó phiên SDK hiện tại, cuối cùng là tài khoản đồng bộ cũ.
   */
  async function resolveStudentIdentity(cfg) {
    let token = await getAnonymousIdToken(cfg);
    if (!token) {
      try { token = await getAuthToken(cfg); } catch (e) { token = ''; }
    }
    if (!token) {
      return {
        success: false,
        error: lastAnonymousAuthError
          || 'Không tạo được phiên gửi yêu cầu. Hãy kiểm tra Firebase Authentication > Anonymous và Web API Key.'
      };
    }
    const identity = readTokenIdentity(token);
    if (!identity.uid) {
      const sdkUser = getCurrentAuthUser();
      identity.uid = (sdkUser && sdkUser.uid) || anonymousAuthCache.uid || '';
    }
    if (!identity.uid) {
      return { success: false, error: 'Không xác định được phiên người dùng.' };
    }
    identity.success = true;
    return identity;
  }

  /** Phiên Google cán bộ đang đăng nhập trên trình duyệt này (nếu có). */
  async function getStaffGoogleIdentity(cfg) {
    ensureFirebaseApp(cfg);
    const auth = getFirebaseAuthSdk();
    const user = auth && auth.currentUser;
    if (!user || user.isAnonymous || !user.email || user.emailVerified === false) {
      return null;
    }
    try {
      const token = await user.getIdToken();
      if (!token) return null;
      const identity = readTokenIdentity(token);
      identity.uid = identity.uid || user.uid;
      return identity.isStaff ? identity : null;
    } catch (e) {
      return null;
    }
  }

  /** Ghi một node yêu cầu bằng ID token (ẩn danh cho sinh viên). */
  async function putRequestNode(relPath, body, customCfg, identityOverride) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }

    // Sinh viên dùng phiên ẩn danh; cán bộ đã đăng nhập Google thì dùng phiên đó.
    let identity = identityOverride;
    if (!identity || !identity.token) {
      identity = await resolveStudentIdentity(cfg);
      if (!identity.success) return { success: false, error: identity.error };
    }
    const token = identity.token;
    const uid = identity.uid || '';

    const payload = Object.assign({}, body || {});
    if (uid) payload.uid = uid;

    const normalizedPath = String(relPath || '').replace(/^\/+/, '');
    if (!normalizedPath) return { success: false, error: 'Thiếu đường dẫn yêu cầu.' };

    const url = formatFirebaseUrl(
      cfg.databaseUrl,
      (cfg.requestsPath || 'tvts_requests') + '/' + normalizedPath,
      token
    );
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Firebase HTTP ${response.status}: ${errorText || response.statusText}`);
      }
      let result = null;
      try { result = await response.json(); } catch (e) { result = null; }
      if (result && typeof result === 'object' && result.error) {
        const detail = typeof result.error === 'string' ? result.error : JSON.stringify(result.error);
        return { success: false, error: `Firebase từ chối ghi yêu cầu: ${detail}` };
      }
      return { success: true, uid, data: result };
    } catch (err) {
      return { success: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /**
   * Giữ chỗ một MSSV cho uid đang đăng nhập (ghi được MỘT lần).
   *
   * Rules yêu cầu node `mssv_owner/<mssv> = <uid>` tồn tại trước khi ghi đăng ký.
   * Nhờ vậy sinh viên A không thể PUT đè đăng ký của MSSV thuộc về B: lần ghi
   * đầu tiên giữ chỗ, các lần sau chỉ đúng uid đó mới ghi tiếp được.
   */
  async function claimMssv(mssv, customCfg, identityOverride) {
    const id = String(mssv || '').trim();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(id)) {
      return { success: false, error: 'MSSV không hợp lệ để gửi lên Đám mây.' };
    }
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }

    let identity = identityOverride;
    if (!identity || !identity.token) {
      identity = await resolveStudentIdentity(cfg);
      if (!identity.success) return { success: false, error: identity.error };
    }
    const token = identity.token;
    const uid = identity.uid;
    if (!uid) return { success: false, error: 'Không xác định được phiên người dùng.' };

    const url = formatFirebaseUrl(
      cfg.databaseUrl,
      (cfg.requestsPath || 'tvts_requests') + '/mssv_owner/' + encodeURIComponent(id),
      token
    );
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(uid)
      });
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return {
            success: false,
            forbidden: true,
            error: 'MSSV này đang gắn với một phiên/thiết bị đăng ký trước. '
              + 'Nhờ Ban Tuyển Sinh mở ☁️ Trung tâm Đồng bộ → "Giải phóng MSSV" rồi lưu lại.'
          };
        }
        return { success: false, error: `Firebase HTTP ${response.status}: ${response.statusText}` };
      }
      if (data && typeof data === 'object' && data.error) {
        return { success: false, error: 'Firebase từ chối giữ chỗ MSSV.' };
      }
      return { success: true, uid };
    } catch (err) {
      return { success: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /**
   * ==========================================================================
   * ĐĂNG KÝ SỰ KIỆN: ĐỌC CHỖ, GHI BA KHOÁ TRONG MỘT PATCH, THỬ LẠI KHI TRANH GHẾ
   * ==========================================================================
   */

  /** Mã lỗi → thông điệp cho người dùng. KHÔNG được nhắc tới nhóm/phân loại. */
  const EVENT_REASON_TEXT = {
    full: 'Sự kiện vừa đủ người.',
    nofit: 'Không còn chỗ phù hợp cho bạn. Liên hệ Ban Tuyển Sinh nếu cần.',
    closed: 'Đăng ký đã đóng hoặc hết hạn.',
    duplicate: 'Bạn đã đăng ký sự kiện này rồi.',
    denied: 'Chưa mở đăng ký trực tuyến.',
    network: 'Không kết nối được Đám mây. Hãy thử lại.'
  };

  function eventReasonText(reason) {
    return EVENT_REASON_TEXT[reason] || EVENT_REASON_TEXT.denied;
  }

  const EVENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

  /** GET một nhánh bất kỳ bằng phiên sinh viên (ẩn danh) hoặc phiên cán bộ. */
  async function getNodeAsStudent(fullPath, customCfg, identityOverride) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }
    let identity = identityOverride;
    if (!identity || !identity.token) {
      identity = await resolveStudentIdentity(cfg);
      if (!identity.success) return { success: false, error: identity.error };
    }
    const url = formatFirebaseUrl(cfg.databaseUrl, fullPath, identity.token);
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };
    try {
      const response = await fbFetch(url, { method: 'GET', headers: { 'Accept': 'application/json' } });
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }
      if (!response.ok) {
        const denied = response.status === 401 || response.status === 403;
        return {
          success: false,
          denied: denied,
          status: response.status,
          error: denied ? eventReasonText('denied') : `Firebase HTTP ${response.status}: ${response.statusText}`
        };
      }
      if (data && typeof data === 'object' && !Array.isArray(data) && data.error) {
        return { success: false, denied: true, error: eventReasonText('denied') };
      }
      return { success: true, data: data, uid: identity.uid || '' };
    } catch (err) {
      return { success: false, error: err.message || EVENT_REASON_TEXT.network };
    }
  }

  /**
   * PATCH NHIỀU ĐƯỜNG DẪN vào `tvts_requests.json` trong MỘT lần ghi.
   *
   * Firebase coi cả PATCH là một giao dịch: trong `newData` của mỗi nhánh,
   * cây đã là cây SAU cập nhật, nên Rules kiểm chéo được ba khoá ghế ↔ MSSV ↔
   * đăng ký. Thiếu một khoá thì cả lần ghi bị từ chối, không bao giờ còn ghế
   * "mồ côi" chiếm chỗ của người khác.
   */
  async function patchRequestNodes(patch, customCfg, identityOverride) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }
    if (!patch || typeof patch !== 'object' || Object.keys(patch).length === 0) {
      return { success: false, error: 'Thiếu nội dung cần ghi.' };
    }
    let identity = identityOverride;
    if (!identity || !identity.token) {
      identity = await resolveStudentIdentity(cfg);
      if (!identity.success) return { success: false, error: identity.error };
    }
    const url = formatFirebaseUrl(
      cfg.databaseUrl, cfg.requestsPath || 'tvts_requests', identity.token);
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }
      if (!response.ok) {
        const denied = response.status === 401 || response.status === 403;
        return {
          success: false,
          denied: denied,
          status: response.status,
          error: denied ? eventReasonText('denied') : `Firebase HTTP ${response.status}: ${response.statusText}`
        };
      }
      // Rules từ chối cũng có thể trả 200 kèm {"error": …}.
      if (data && typeof data === 'object' && !Array.isArray(data) && data.error) {
        return { success: false, denied: true, error: eventReasonText('denied') };
      }
      return { success: true, uid: identity.uid || '' };
    } catch (err) {
      return { success: false, error: err.message || EVENT_REASON_TEXT.network };
    }
  }

  /** Ghế đã có người của MỌI sự kiện: một GET cho cả bảng. */
  async function readEventSeats(customCfg, identityOverride) {
    const cfg = customCfg || getConfig();
    const res = await getNodeAsStudent(
      (cfg.requestsPath || 'tvts_requests') + '/event_seats', cfg, identityOverride);
    if (!res.success) return res;
    const data = (res.data && typeof res.data === 'object' && !Array.isArray(res.data))
      ? res.data : {};
    return { success: true, seats: data, uid: res.uid };
  }

  /** Bản ghi đăng ký của CHÍNH MÌNH (đọc được nhờ `mssv_owner`, kể cả đổi máy). */
  async function readMyEventReg(eventId, mssv, customCfg, identityOverride) {
    const id = String(eventId || '').trim();
    const studentId = String(mssv || '').trim();
    if (!EVENT_ID_PATTERN.test(id) || !/^[A-Za-z0-9_-]{2,32}$/.test(studentId)) {
      return { success: false, error: 'Mã sự kiện hoặc MSSV không hợp lệ.' };
    }
    const cfg = customCfg || getConfig();
    const res = await getNodeAsStudent(
      (cfg.requestsPath || 'tvts_requests') + '/event_regs/'
      + encodeURIComponent(id) + '/' + encodeURIComponent(studentId),
      cfg, identityOverride);
    if (!res.success) return res;
    return { success: true, reg: (res.data && typeof res.data === 'object') ? res.data : null };
  }

  /**
   * Mã nhóm ghế của CHÍNH MÌNH trong một sự kiện ('p' | 'q' | '').
   *
   * Đọc đúng MỘT dòng `eventPools/{E}/{MSSV}` — Rules chỉ cho chủ `mssv_owner`
   * đọc dòng của mình. Mã là mã MỜ, xáo trộn theo từng sự kiện, nên nó chỉ
   * dùng để hiện "còn N chỗ cho bạn" chứ không nói lên phân loại của ai.
   * Sự kiện "ai cũng đăng ký được" không có dòng nào ⇒ trả về ''.
   */
  async function readMyEventSeatGroup(eventId, mssv, customCfg, identityOverride) {
    const id = String(eventId || '').trim();
    const studentId = String(mssv || '').trim();
    if (!EVENT_ID_PATTERN.test(id) || !/^[A-Za-z0-9_-]{2,32}$/.test(studentId)) {
      return { success: false, error: 'Mã sự kiện hoặc MSSV không hợp lệ.' };
    }
    const cfg = customCfg || getConfig();
    const res = await getNodeAsStudent(
      (cfg.syncPath || 'tvts_production_data') + '/eventPools/'
      + encodeURIComponent(id) + '/' + encodeURIComponent(studentId),
      cfg, identityOverride);
    if (!res.success) return res;
    const code = (res.data === 'p' || res.data === 'q') ? res.data : '';
    return { success: true, group: code };
  }

  function boardOf(eventId, options) {
    const opts = options && typeof options === 'object' ? options : {};
    if (opts.board && typeof opts.board === 'object') return opts.board;
    const stored = readStorageJson(STORAGE_KEYS.EVENT_BOARD, {});
    const map = (stored && typeof stored === 'object' && !Array.isArray(stored)) ? stored : {};
    return (map[eventId] && typeof map[eventId] === 'object') ? map[eventId] : null;
  }

  /**
   * Sinh viên đăng ký một sự kiện.
   *
   * 1. Giữ chỗ MSSV (`claimMssv`) — Rules bắt buộc có `mssv_owner`.
   * 2. Đọc ghế đã có người, xếp ghế TRỐNG theo thứ tự xáo trộn.
   * 3. PATCH ba khoá; bị từ chối (ai đó vừa lấy ghế) thì thử ghế khác, hết
   *    lượt thì đọc lại bảng ghế và thử vòng mới. Tối đa 3 vòng.
   *
   * Không bao giờ gửi mã nhóm do client tự suy ra từ phân loại — client không
   * biết phân loại; mã nhóm (nếu có) đọc từ `eventPools` dòng của chính mình.
   */
  async function registerEvent(eventId, mssv, fullName, options) {
    const id = String(eventId || '').trim();
    const studentId = String(mssv || '').trim();
    if (!EVENT_ID_PATTERN.test(id)) return { success: false, reason: 'denied', error: 'Mã sự kiện không hợp lệ.' };
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(studentId)) {
      return { success: false, reason: 'denied', error: 'MSSV không hợp lệ để gửi lên Đám mây.' };
    }

    const opts = options && typeof options === 'object' ? options : {};
    const cfg = opts.cfg || getConfig();
    const planner = (typeof window !== 'undefined' && window.EventBoard) ? window.EventBoard : null;
    if (!planner) {
      return { success: false, reason: 'denied', error: eventReasonText('denied') };
    }

    const board = boardOf(id, opts);
    if (!board) return { success: false, reason: 'denied', error: eventReasonText('denied') };
    if (board.open !== true) return { success: false, reason: 'closed', error: eventReasonText('closed') };
    const deadline = Number(board.deadline) || 0;
    if (deadline > 0 && Date.now() >= deadline) {
      return { success: false, reason: 'closed', error: eventReasonText('closed') };
    }

    const identity = await resolveStudentIdentity(cfg);
    if (!identity.success) return { success: false, reason: 'denied', error: identity.error };

    const claim = await claimMssv(studentId, cfg, identity);
    if (!claim.success) {
      return { success: false, reason: 'denied', forbidden: claim.forbidden === true, error: claim.error };
    }

    // Mã nhóm của chính mình (rỗng với sự kiện không chia hạn mức).
    let group = typeof opts.group === 'string' ? opts.group : '';
    if (!group) {
      const needsGroup = Object.keys(board.seats || {}).some(key => key[0] === 'p' || key[0] === 'q');
      if (needsGroup) {
        const probe = await readMyEventSeatGroup(id, studentId, cfg, identity);
        group = probe.success ? probe.group : '';
      }
    }

    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    const maxRounds = Number(opts.maxRounds) > 0 ? Number(opts.maxRounds) : 3;
    let attempts = 0;
    let sawSeat = false;

    for (let round = 0; round < maxRounds; round++) {
      const seatsRes = await readEventSeats(cfg, identity);
      if (!seatsRes.success) {
        return { success: false, reason: 'denied', error: seatsRes.error };
      }
      const seatMap = (seatsRes.seats && seatsRes.seats[id] && typeof seatsRes.seats[id] === 'object')
        ? seatsRes.seats[id] : {};

      // Đã có ghế mang uid này ⇒ không đăng ký lại (một sự kiện một ghế).
      const existing = planner.mySeat(seatMap, identity.uid, null);
      if (existing) {
        return { success: false, reason: 'duplicate', seat: existing, error: eventReasonText('duplicate') };
      }

      const order = planner.seatAttemptOrder(board.seats, seatMap, rng, group);
      if (order.length === 0) {
        const anyFree = planner.countFree(board.seats, seatMap);
        return {
          success: false,
          reason: anyFree > 0 ? 'nofit' : 'full',
          error: eventReasonText(anyFree > 0 ? 'nofit' : 'full')
        };
      }
      sawSeat = true;

      for (let i = 0; i < order.length && attempts < planner.MAX_SEAT_ATTEMPTS; i++) {
        attempts += 1;
        const seat = order[i];
        const patch = planner.buildRegisterPatch(id, seat, studentId, identity.uid, fullName);
        const res = await patchRequestNodes(patch, cfg, identity);
        if (res.success) {
          return { success: true, seat: seat, attempts: attempts, uid: identity.uid };
        }
        // Bị từ chối: ai đó vừa lấy ghế, hoặc ghế không đúng nhóm của mình.
        // Thử ghế trống khác; hết lượt thì vòng ngoài đọc lại bảng ghế.
        if (!res.denied) {
          return { success: false, reason: 'network', error: res.error };
        }
      }
      if (attempts >= planner.MAX_SEAT_ATTEMPTS) break;
    }

    return {
      success: false,
      reason: sawSeat ? 'nofit' : 'full',
      attempts: attempts,
      error: eventReasonText(sawSeat ? 'nofit' : 'full')
    };
  }

  /**
   * Sinh viên huỷ / đổi ý. Được bất cứ lúc nào TRƯỚC khi đăng ký đóng; sự kiện
   * đã đủ người KHÔNG chặn huỷ — ghế trống lại và sự kiện tự mở lại.
   */
  async function cancelEventReg(eventId, mssv, options) {
    const id = String(eventId || '').trim();
    const studentId = String(mssv || '').trim();
    if (!EVENT_ID_PATTERN.test(id) || !/^[A-Za-z0-9_-]{2,32}$/.test(studentId)) {
      return { success: false, reason: 'denied', error: 'Mã sự kiện hoặc MSSV không hợp lệ.' };
    }
    const opts = options && typeof options === 'object' ? options : {};
    const cfg = opts.cfg || getConfig();
    const planner = (typeof window !== 'undefined' && window.EventBoard) ? window.EventBoard : null;
    if (!planner) return { success: false, reason: 'denied', error: eventReasonText('denied') };

    const identity = await resolveStudentIdentity(cfg);
    if (!identity.success) return { success: false, reason: 'denied', error: identity.error };

    let seat = String(opts.seat || '').trim();
    if (!planner.isSeatKey(seat)) {
      const mine = await readMyEventReg(id, studentId, cfg, identity);
      if (mine.success && mine.reg && planner.isSeatKey(mine.reg.seat)) {
        seat = String(mine.reg.seat);
      }
    }
    if (!planner.isSeatKey(seat)) {
      const seatsRes = await readEventSeats(cfg, identity);
      if (seatsRes.success) {
        const seatMap = (seatsRes.seats && seatsRes.seats[id]) || {};
        seat = planner.mySeat(seatMap, identity.uid, null);
      }
    }
    if (!planner.isSeatKey(seat)) {
      return { success: false, reason: 'denied', error: 'Không tìm thấy đăng ký của bạn cho sự kiện này.' };
    }

    const res = await patchRequestNodes(
      planner.buildCancelPatch(id, seat, studentId), cfg, identity);
    if (res.success) return { success: true, seat: seat };
    return {
      success: false,
      reason: res.denied ? 'closed' : 'network',
      error: res.denied ? eventReasonText('closed') : res.error
    };
  }

  /** Cán bộ thêm hộ một người vào ghế trống (uid ghi nhận là uid cán bộ). */
  async function staffAddEventReg(eventId, mssv, seat, fullName, customCfg) {
    const cfg = customCfg || getConfig();
    const planner = (typeof window !== 'undefined' && window.EventBoard) ? window.EventBoard : null;
    if (!planner) return { success: false, error: 'Chưa nạp được module sơ đồ ghế.' };
    const id = String(eventId || '').trim();
    const studentId = String(mssv || '').trim();
    const seatKey = String(seat || '').trim();
    if (!EVENT_ID_PATTERN.test(id) || !/^[A-Za-z0-9_-]{2,32}$/.test(studentId)
      || !planner.isSeatKey(seatKey)) {
      return { success: false, error: 'Thiếu mã sự kiện, MSSV hoặc mã chỗ hợp lệ.' };
    }
    const staff = await getStaffGoogleIdentity(cfg);
    if (!staff || !staff.token) {
      return { success: false, error: 'Cần đăng nhập Google (cán bộ) để sửa danh sách đăng ký.' };
    }
    const res = await patchRequestNodes(
      planner.buildRegisterPatch(id, seatKey, studentId, staff.uid, fullName), cfg, staff);
    if (res.success) return { success: true, seat: seatKey };
    return { success: false, error: res.error };
  }

  /**
   * Cán bộ gỡ một người khỏi danh sách đăng ký — bất kể còn hạn hay không.
   * Đây cũng là cách đánh dấu vắng mặt: MSSV rời `registeredMssvs` ở lần đồng
   * bộ kế tiếp nên mất công sự kiện.
   */
  async function staffRemoveEventReg(eventId, mssv, seat, customCfg) {
    const cfg = customCfg || getConfig();
    const planner = (typeof window !== 'undefined' && window.EventBoard) ? window.EventBoard : null;
    if (!planner) return { success: false, error: 'Chưa nạp được module sơ đồ ghế.' };
    const id = String(eventId || '').trim();
    const studentId = String(mssv || '').trim();
    const seatKey = String(seat || '').trim();
    if (!EVENT_ID_PATTERN.test(id) || !/^[A-Za-z0-9_-]{2,32}$/.test(studentId)
      || !planner.isSeatKey(seatKey)) {
      return { success: false, error: 'Thiếu mã sự kiện, MSSV hoặc mã chỗ hợp lệ.' };
    }
    const staff = await getStaffGoogleIdentity(cfg);
    if (!staff || !staff.token) {
      return { success: false, error: 'Cần đăng nhập Google (cán bộ) để sửa danh sách đăng ký.' };
    }
    const res = await patchRequestNodes(
      planner.buildCancelPatch(id, seatKey, studentId), cfg, staff);
    if (res.success) return { success: true, seat: seatKey };
    return { success: false, error: res.error };
  }

  /**
   * Cán bộ xoá ràng buộc `mssv_owner/<MSSV>` để sinh viên đổi máy/trình duyệt
   * có thể giữ chỗ lại. Cần đăng nhập Google cán bộ và Rules cho phép staff
   * ghi nhánh mssv_owner.
   */
  async function releaseMssvOwner(mssv, customCfg) {
    const id = String(mssv || '').trim();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(id)) {
      return { success: false, error: 'MSSV không hợp lệ.' };
    }
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }
    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (e) {
      return { success: false, error: e.message || 'Không lấy được phiên cán bộ.' };
    }
    if (!token) {
      return { success: false, error: 'Cần đăng nhập Google (cán bộ) để giải phóng MSSV.' };
    }

    const url = formatFirebaseUrl(
      cfg.databaseUrl,
      (cfg.requestsPath || 'tvts_requests') + '/mssv_owner/' + encodeURIComponent(id),
      token
    );
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, { method: 'DELETE' });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return {
            success: false,
            error: 'Firebase từ chối giải phóng. Cần đăng nhập Google cán bộ và Publish '
              + 'database.rules.json mới (cho phép cán bộ ghi nhánh mssv_owner).'
          };
        }
        return { success: false, error: `Firebase HTTP ${response.status}: ${response.statusText}` };
      }
      return { success: true, mssv: id };
    } catch (err) {
      return { success: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /**
   * Sinh viên gửi đăng ký ca rảnh cả tháng.
   * Trạng thái 'registered' nghĩa là đã ghi nhận — cán bộ KHÔNG phải duyệt
   * từng đăng ký; ca rảnh được gộp tự động khi cán bộ nhận dữ liệu.
   * @param {string} mssv
   * @param {object} payload { fullName, month:{month,year}, shifts:{1..N}, availableShifts }
   *   `shifts` mang 4 HOẶC 5 khoá tuần tuỳ tháng (MonthCalendarHelper.getWeekCount).
   */
  async function submitRegistration(mssv, payload, customCfg) {
    const id = String(mssv || '').trim();
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(id)) {
      return { success: false, error: 'MSSV không hợp lệ để gửi lên Đám mây.' };
    }
    const cfg = customCfg || getConfig();

    const identity = await resolveStudentIdentity(cfg);
    if (!identity.success) return { success: false, error: identity.error };

    // Bước 1: giữ chỗ MSSV cho phiên này (chống ghi đè của MSSV khác).
    const claim = await claimMssv(id, cfg, identity);
    let writer = identity;
    if (!claim.success) {
      // Cán bộ Google được Rules cho ghi đăng ký trực tiếp, không phụ thuộc
      // mssv_owner của phiên ẩn danh cũ (thường là phiên thử nghiệm trước đó).
      const staff = claim.forbidden
        ? (identity.isStaff ? identity : await getStaffGoogleIdentity(cfg))
        : null;
      if (!staff) return claim;
      writer = staff;
    }

    const body = Object.assign({}, sanitizePublicData(payload) || {});
    body.mssv = id;
    body.status = body.status || 'registered';
    body.submittedAt = body.submittedAt || new Date().toISOString();
    // Biểu mẫu này có bao nhiêu tuần. Firebase bỏ mảng rỗng nên phía nhận
    // KHÔNG đếm được khoá tuần của `shifts`; chỉ bản gửi biết sự thật này, và
    // nhờ nó admin phân biệt được "tuần đó tôi rảnh 0 ca" với "biểu mẫu của
    // tôi không có tuần đó" (xem registeredWeekCountOf).
    if (body.weekCount === undefined) {
      const sentKeys = weekKeysForMonth(monthKeyOf(body.month));
      if (sentKeys.length > 0) body.weekCount = sentKeys.length;
    }

    const res = await putRequestNode('registrations/' + encodeURIComponent(id), body, cfg, writer);
    if (res.success) {
      try {
        window.dispatchEvent(new CustomEvent('ts:request-submitted', {
          detail: { type: 'registration', mssv: id }
        }));
      } catch (e) {}
    }
    return res;
  }

  /** Sinh viên gửi đề xuất đổi ca / nhờ trực hộ. */
  async function submitSwap(request, customCfg) {
    const body = Object.assign({}, sanitizePublicData(request) || {});
    body.id = body.id || generateRequestId('swap');
    // Luôn 'pending' khi sinh viên gửi — trạng thái duyệt chỉ do cán bộ đặt.
    // (Rules cũng chỉ cho owner ghi status 'pending' khi tạo mới.)
    body.status = 'pending';
    body.createdAt = body.createdAt || new Date().toISOString();

    // Rules yêu cầu studentId thuộc về uid người gửi: giữ chỗ MSSV trước khi ghi.
    const swapId = String(body.studentId || '').trim();
    if (swapId) {
      const claim = await claimMssv(swapId, customCfg);
      if (!claim.success) return claim;
    }

    const res = await putRequestNode('swaps/' + encodeURIComponent(body.id), body, customCfg);
    if (res.success) {
      try {
        window.dispatchEvent(new CustomEvent('ts:request-submitted', {
          detail: { type: 'swap', id: body.id }
        }));
      } catch (e) {}
    }
    return res;
  }

  /**
   * Cán bộ tải TOÀN BỘ yêu cầu (cần đăng nhập Google + UID trong /staff).
   * GET ở node cha tvts_requests — Rules cho staff đọc cả nhánh.
   */
  async function pullRequests(customCfg) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }
    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      return { success: false, error: authErr.message };
    }
    if (!token) {
      return { success: false, error: 'Cần đăng nhập Google (cán bộ) để tải yêu cầu sinh viên.' };
    }

    const url = formatFirebaseUrl(cfg.databaseUrl, cfg.requestsPath || 'tvts_requests', token);
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, { method: 'GET', headers: { 'Accept': 'application/json' } });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Firebase HTTP ${response.status}: ${errorText || response.statusText}`);
      }
      const data = await response.json();
      if (data && typeof data === 'object' && data.error) {
        const detail = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
        throw new Error(`Firebase từ chối đọc yêu cầu: ${detail}`);
      }
      return {
        success: true,
        data: (data && typeof data === 'object' && !Array.isArray(data)) ? data : {},
        message: 'Đã tải yêu cầu từ sinh viên.'
      };
    } catch (err) {
      return { success: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /**
   * Trang sinh viên tải TRẠNG THÁI đề xuất đổi ca từ nhánh CÔNG KHAI.
   *
   * Rules mới không còn cho đọc cả collection tvts_requests/swaps (chỉ staff
   * hoặc chủ sở hữu từng yêu cầu). Vì vậy chỉ GET tvts_public và gộp
   * swapStatuses (status-only) vào các yêu cầu đã có trên máy.
   */
  async function pullPublicSwaps(customCfg) {
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) return { success: false, error: 'Chưa cấu hình URL Firebase!' };
    const url = formatFirebaseUrl(
      cfg.databaseUrl,
      cfg.publicPath || 'tvts_public',
      ''
    );
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, { method: 'GET', headers: { 'Accept': 'application/json' } });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Firebase HTTP ${response.status}: ${errorText || response.statusText}`);
      }
      const data = await response.json();
      if (data && typeof data === 'object' && data.error) {
        return { success: false, error: 'Firebase từ chối đọc trạng thái đổi ca.' };
      }

      const localSwaps = readStorageJson(STORAGE_KEYS.SWAP_REQUESTS, []);
      const remoteStatuses = data && typeof data === 'object' ? data.swapStatuses : null;
      const merged = mergePublicSwapStatuses(localSwaps, remoteStatuses);
      if (merged.updated > 0) {
        localStorage.setItem(STORAGE_KEYS.SWAP_REQUESTS, JSON.stringify(merged.swaps));
        try {
          window.dispatchEvent(new CustomEvent('ts:data-changed', {
            detail: { keys: [STORAGE_KEYS.SWAP_REQUESTS] }
          }));
        } catch (e) {}
      }
      return { success: true, swaps: merged.swaps, updated: merged.updated };
    } catch (err) {
      return { success: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /**
   * Gộp yêu cầu đổi ca từ Cloud vào danh sách cục bộ.
   * Giữ trạng thái đã xử lý trên máy này; bản approved/rejected từ Cloud sẽ
   * thắng bản pending để sinh viên thấy kết quả duyệt.
   */
  function sanitizeSwapText(value, maxLength) {
    if (typeof value !== 'string') return '';
    return value
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .slice(0, maxLength);
  }

  /**
   * Yêu cầu đổi ca đến từ client sinh viên nên phải coi là dữ liệu không tin cậy.
   * Chuẩn hoá kiểu/độ dài và ép weekNum/shiftId về miền hợp lệ trước khi render.
   */
  function sanitizeSwapRequestRecord(item) {
    if (!item || typeof item !== 'object') return null;
    const rawId = item.id === undefined || item.id === null ? '' : String(item.id);
    const id = sanitizeSwapText(rawId, 128);
    if (!id) return null;

    const weekNum = Number(item.weekNum);
    const rawShiftId = sanitizeSwapText(item.shiftId, 12);
    const shiftId = /^[A-Za-z0-9_-]{1,12}$/.test(rawShiftId) ? rawShiftId : '';
    const status = PUBLIC_SWAP_STATUS_VALUES.has(item.status) ? item.status : 'pending';

    return {
      id,
      uid: sanitizeSwapText(item.uid, 128),
      studentId: sanitizeSwapText(item.studentId, 32),
      studentName: sanitizeSwapText(item.studentName, 100),
      studentRole: sanitizeSwapText(item.studentRole, 20),
      swapType: item.swapType === 'cover' ? 'cover' : 'swap',
      // Miền hợp lệ 1..MAX_WEEKS (tháng 5 tuần có tuần 5). 0 vẫn là giá trị
      // "không hợp lệ" để giao diện biết yêu cầu không trỏ vào ca nào.
      weekNum: Number.isInteger(weekNum) && weekNum >= 1 && weekNum <= maxWeekCount()
        ? weekNum : 0,
      shiftId,
      shiftName: sanitizeSwapText(item.shiftName, 100),
      targetStudentId: sanitizeSwapText(item.targetStudentId, 32),
      targetStudentName: sanitizeSwapText(item.targetStudentName, 100),
      targetStudentRole: sanitizeSwapText(item.targetStudentRole, 20),
      reason: sanitizeSwapText(item.reason, 500),
      status,
      createdAt: sanitizeSwapText(item.createdAt, 64),
      adminNote: sanitizeSwapText(item.adminNote, 500),
      approvedAt: sanitizeSwapText(item.approvedAt, 64),
      rejectedAt: sanitizeSwapText(item.rejectedAt, 64),
      cancelledAt: sanitizeSwapText(item.cancelledAt, 64)
    };
  }

  function mergeSwapRequests(localList, remoteList) {
    const byId = new Map();
    (Array.isArray(localList) ? localList : []).forEach(item => {
      const safe = sanitizeSwapRequestRecord(item);
      if (safe) byId.set(safe.id, safe);
    });
    (Array.isArray(remoteList) ? remoteList : []).forEach(item => {
      const safe = sanitizeSwapRequestRecord(item);
      if (!safe) return;
      const existing = byId.get(safe.id);
      if (!existing) {
        byId.set(safe.id, safe);
        return;
      }
      const localHandled = existing.status === 'approved' || existing.status === 'rejected';
      const remoteHandled = safe.status === 'approved' || safe.status === 'rejected';
      if (localHandled && !remoteHandled) return;
      byId.set(safe.id, Object.assign({}, existing, safe, { id: existing.id || safe.id }));
    });
    return Array.from(byId.values())
      .map(sanitizeSwapRequestRecord)
      .filter(Boolean)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 200);
  }

  /**
   * Gộp yêu cầu đăng ký ca vào danh sách sinh viên cục bộ của cán bộ.
   * Chỉ cập nhật người ĐÃ CÓ trong danh sách; không tự thêm MSSV lạ.
   */
  // ---- Kiểm tra dữ liệu yêu cầu trước khi gộp vào danh sách CTV -------------
  // Yêu cầu đến từ client sinh viên nên KHÔNG đáng tin: Rules chỉ kiểm tra có
  // trường, không kiểm tra nội dung. Mọi ca phải khớp mã ca chuẩn của app.
  // Số tuần N (4 hoặc 5) KHÔNG được hardcode ở đây: lấy từ tháng mà payload
  // khai báo, qua MonthCalendarHelper (xem weekKeysForMonth).
  const MAX_SHIFTS_PER_WEEK = 10;

  /**
   * Trình trợ giúp lịch tháng (js/month_calendar.js) — nguồn DUY NHẤT cho số
   * tuần N của một tháng.
   *
   * ⚠️ Phải đọc `window.MonthCalendarHelper` tại THỜI ĐIỂM GỌI: index.html và
   * admin.html nạp js/cloud_sync.js TRƯỚC js/month_calendar.js, nên một hằng số
   * lấy ở lúc khởi tạo module sẽ luôn là undefined.
   */
  function monthCalendar() {
    return (typeof window !== 'undefined' && window.MonthCalendarHelper) || null;
  }

  /**
   * Số tuần TỐI ĐA một payload đăng ký được phép mang. Dùng khi không biết
   * payload thuộc tháng nào — nhận rộng còn hơn làm mất tuần 5 của sinh viên.
   */
  function maxWeekCount() {
    const helper = monthCalendar();
    const n = helper ? parseInt(helper.MAX_WEEKS, 10) : 0;
    return n >= 1 && n <= 10 ? n : 5;
  }

  function buildWeekKeys(totalWeeks) {
    const count = Math.max(1, parseInt(totalWeeks, 10) || maxWeekCount());
    const out = [];
    for (let w = 1; w <= count; w++) out.push(String(w));
    return out;
  }

  /**
   * Khoá tuần hợp lệ ('1'..'N') của tháng mà payload thuộc về.
   * Khoá tháng rỗng/rác hoặc chưa nạp được helper -> lấy MAX_WEEKS để KHÔNG
   * âm thầm xoá tuần 5 (khác với việc tin dữ liệu: mọi mã ca vẫn bị lọc).
   * @param {string} monthKey 'YYYY-MM'
   * @returns {string[]}
   */
  function weekKeysForMonth(monthKey) {
    const helper = monthCalendar();
    const key = String(monthKey || '');
    if (!helper || !/^\d{4}-\d{1,2}$/.test(key)) return buildWeekKeys(maxWeekCount());
    const count = parseInt(helper.getWeekCount(key), 10);
    if (!(count >= 1)) return buildWeekKeys(maxWeekCount());
    return buildWeekKeys(Math.min(count, maxWeekCount()));
  }

  /**
   * Số tuần mà BIỂU MẪU của người gửi thực sự có.
   *
   * Vì sao phải có dấu riêng: sanitizeWeeklyAvailability bồi mọi tuần thiếu
   * thành [] (D3 "thiếu khoá tuần nghĩa là 0 ca"), nên sau khi gộp, bản ghi
   * LUÔN đủ {1..N} và sự VẮNG khoá không còn nói được gì. Cảnh báo "đăng ký
   * thiếu tuần" của admin (findMissingWeekRegistrations) dựa vào sự vắng khoá
   * nên im lặng với mọi đăng ký đi qua Cloud — tức là với đúng con đường bình
   * thường của sinh viên. Và cũng KHÔNG thể đếm khoá trong payload: Firebase
   * bỏ mảng rỗng, nên một đăng ký đủ 5 tuần mà tuần 2,3 rỗng quay về chỉ còn
   * {1,4,5}; đếm khoá sẽ báo thiếu oan.
   *
   * Thứ tự tin cậy:
   *   1. `weekCount` do bản gửi tự khai (bản hiện hành luôn khai);
   *   2. khoá tuần CAO NHẤT có trong payload — chặn dưới cho bản gửi kiểu cũ
   *      (biểu mẫu 4 tuần gửi vào tháng 5 tuần: cao nhất là 4 -> báo thiếu T5);
   *   3. không có `shifts` nào (đăng ký 0 ca): coi như đủ N, không báo thiếu.
   * @returns {number}
   */
  function registeredWeekCountOf(req, weekKeys) {
    const keys = Array.isArray(weekKeys) && weekKeys.length
      ? weekKeys : buildWeekKeys(maxWeekCount());
    const declared = parseInt(req && req.weekCount, 10);
    if (Number.isFinite(declared) && declared > 0) {
      return Math.min(declared, maxWeekCount());
    }
    const shifts = (req && req.shifts && typeof req.shifts === 'object') ? req.shifts : null;
    if (!shifts) return keys.length;
    let highest = 0;
    keys.forEach(week => {
      const hasKey = Object.prototype.hasOwnProperty.call(shifts, week)
        || Object.prototype.hasOwnProperty.call(shifts, Number(week));
      if (hasKey) highest = Math.max(highest, Number(week));
    });
    return highest > 0 ? highest : keys.length;
  }

  /** { '1': [], ... 'N': [] } cho đúng danh sách khoá tuần đã cho. */
  function emptyWeekShape(weekKeys) {
    const keys = Array.isArray(weekKeys) && weekKeys.length
      ? weekKeys : buildWeekKeys(maxWeekCount());
    const out = {};
    keys.forEach(week => { out[week] = []; });
    return out;
  }

  /**
   * Có tuần nào còn ca không — ĐỌC MỌI KHOÁ của object.
   * Trước đây phía payload dùng hằng số WEEK_KEYS còn phía bản ghi đã lưu dùng
   * Object.keys, nên hai nhánh của phép so sánh "gộp dở" đếm trên hai tập khoá
   * khác nhau (critic R11). Giờ cả hai đi qua đúng hàm này.
   */
  function hasAnyWeeklyShifts(map) {
    if (!map || typeof map !== 'object') return false;
    return Object.keys(map).some(
      week => Array.isArray(map[week]) && map[week].length > 0
    );
  }

  /** Hợp của mọi tuần trong object ca rảnh (giữ thứ tự tuần tăng dần). */
  function unionWeeklyShifts(map) {
    const union = [];
    if (!map || typeof map !== 'object') return union;
    Object.keys(map).forEach(week => {
      const list = Array.isArray(map[week]) ? map[week] : [];
      list.forEach(shiftId => {
        if (!union.includes(shiftId)) union.push(shiftId);
      });
    });
    return union;
  }

  function getCanonicalShiftIds() {
    const engine = (typeof window !== 'undefined' && window.SchedulerEngine) || {};
    const list = Array.isArray(engine.SHIFTS) ? engine.SHIFTS : [];
    return new Set(list.map(s => s && s.id).filter(Boolean));
  }

  /** Lọc một mảng mã ca: chuỗi, đúng định dạng, thuộc danh mục, tối đa 10. */
  function sanitizeShiftIdList(value, validIds) {
    if (!Array.isArray(value)) return null;
    const out = [];
    for (const raw of value) {
      if (typeof raw !== 'string') continue;
      const id = raw.trim();
      if (!id || id.length > 12 || !/^[A-Za-z0-9_-]+$/.test(id)) continue;
      if (validIds && validIds.size && !validIds.has(id)) continue;
      if (!out.includes(id)) out.push(id);
      if (out.length >= MAX_SHIFTS_PER_WEEK) break;
    }
    return out;
  }

  /**
   * Lọc ca rảnh theo tuần: chỉ nhận khoá 1..N của ĐÚNG tháng payload thuộc về
   * (N = 4 hoặc 5, do MonthCalendarHelper.getWeekCount quyết định), mỗi tuần là
   * mảng mã ca hợp lệ.
   *
   * Firebase RTDB lưu object có khoá số 1..N thành MẢNG ([null, [...], ...]),
   * nên phải chấp nhận cả hai dạng — trước đây chặn Array làm admin không
   * nhận được ca rảnh sinh viên gửi lên.
   *
   * Kết quả LUÔN có đủ N khoá: Firebase bỏ mảng rỗng nên một payload 5 tuần
   * quay về có thể chỉ còn {1:[...],5:[...]}. Theo D3 "thiếu khoá tuần nghĩa là
   * 0 ca", nên phải điền [] chứ không để undefined — nếu không, bản ghi đã lưu
   * bị đọc thành undefined ở tuần giữa (critic R11).
   * @param {object} value
   * @param {string[]} [weekKeys] - ['1'..'N']; thiếu thì lấy MAX_WEEKS
   */
  function sanitizeWeeklyAvailability(value, weekKeys) {
    if (!value || typeof value !== 'object') return null;
    const keys = Array.isArray(weekKeys) && weekKeys.length
      ? weekKeys : buildWeekKeys(maxWeekCount());
    const validIds = getCanonicalShiftIds();
    const out = {};
    let hasStructure = false;
    keys.forEach(week => {
      const hasKey = Object.prototype.hasOwnProperty.call(value, week)
        || Object.prototype.hasOwnProperty.call(value, Number(week));
      if (!hasKey) {
        out[week] = [];
        return;
      }
      hasStructure = true;
      const source = value[week] !== undefined ? value[week] : value[Number(week)];
      const cleaned = sanitizeShiftIdList(source, validIds);
      out[week] = cleaned || [];
    });
    return hasStructure ? out : null;
  }

  /** Khoá tháng 'YYYY-MM' từ object { month, year } client gửi lên. */
  function monthKeyOf(value) {
    if (!value || typeof value !== 'object') return '';
    const month = parseInt(value.month, 10);
    const year = parseInt(value.year, 10);
    if (!month || !year) return '';
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  function mergeRegistrationRequests(localList, remoteMap, options) {
    const students = Array.isArray(localList)
      ? localList.map(s => Object.assign({}, s))
      : [];
    const targetMonthKey = options && options.monthKey ? String(options.monthKey) : '';
    const indexByMssv = new Map();
    students.forEach((s, idx) => {
      if (s && s.studentId) indexByMssv.set(String(s.studentId).toLowerCase(), idx);
    });

    let mergedCount = 0;
    const pendingClaims = [];
    Object.keys(remoteMap || {}).forEach(key => {
      const req = remoteMap[key];
      if (!req || typeof req !== 'object') return;
      const mssv = String(req.mssv || key || '');
      if (!mssv) return;

      // Ca rảnh được đăng ký LẠI TỪ ĐẦU mỗi tháng. Đăng ký của tháng khác
      // không được ghi đè ca rảnh của tháng đang quản lý.
      const reqMonthKey = monthKeyOf(req.month);
      if (targetMonthKey && reqMonthKey && reqMonthKey !== targetMonthKey) return;

      // Số tuần của tháng payload thuộc về (ưu tiên tháng ghi trong payload,
      // sau đó tháng đang quản lý). Đây là cửa duy nhất để biết N.
      const weekKeys = weekKeysForMonth(reqMonthKey || targetMonthKey);

      const idx = indexByMssv.get(mssv.toLowerCase());
      if (idx === undefined) {
        // MSSV chưa có trong danh sách: KHÔNG tự thêm. Đưa vào hàng chờ để
        // cán bộ xác minh, tránh người lạ chiếm MSSV và tự đưa ca rảnh vào lịch.
        const safeShifts = sanitizeWeeklyAvailability(req.shifts, weekKeys);
        const safeAvailable = sanitizeShiftIdList(req.availableShifts, getCanonicalShiftIds());
        const hasWeeklyShifts = hasAnyWeeklyShifts(safeShifts);
        const union = unionWeeklyShifts(safeShifts);
        const availableShifts = safeAvailable && safeAvailable.length ? safeAvailable : union;
        if (!hasWeeklyShifts && availableShifts.length === 0) return;
        const submittedAt = typeof req.submittedAt === 'string'
          ? req.submittedAt.slice(0, 40) : '';
        pendingClaims.push({
          mssv,
          fullName: typeof req.fullName === 'string' ? req.fullName.trim().slice(0, 100) : '',
          monthKey: reqMonthKey,
          registeredWeekCount: registeredWeekCountOf(req, weekKeys),
          shifts: safeShifts || emptyWeekShape(weekKeys),
          availableShifts,
          submittedAt,
          uid: typeof req.uid === 'string' ? req.uid.slice(0, 128) : ''
        });
        return;
      }

      const current = students[idx];
      // Mốc thời gian do client gửi -> chặn tương lai để không "khoá" bản ghi
      // vĩnh viễn (gửi năm 2030 thì mọi cập nhật sau đều bị coi là cũ).
      const reqStampRaw = Date.parse(req.submittedAt || '') || 0;
      const reqStamp = reqStampRaw ? Math.min(reqStampRaw, Date.now() + 60 * 1000) : 0;
      const currentStamp = Number(current.updatedAt) || 0;

      // Đăng ký 0 ca: Firebase bỏ mảng rỗng nên `shifts` biến mất. Cờ
      // shiftCount === 0 nghĩa là sinh viên chủ động chọn không ca -> phải xoá
      // ca cũ chứ không được coi là "không có thay đổi".
      const isZeroRegistration = req.shiftCount !== undefined && Number(req.shiftCount) === 0;
      // Đăng ký 0 ca phải xoá ca rảnh của ĐỦ N tuần. Hình dạng 4 khoá cứng để
      // lại tuần 5 của lần đăng ký trước -> sinh viên bị xếp vào tuần họ đã bỏ.
      const safeShifts = sanitizeWeeklyAvailability(req.shifts, weekKeys)
        || (isZeroRegistration ? emptyWeekShape(weekKeys) : null);
      const safeAvailable = isZeroRegistration
        ? []
        : sanitizeShiftIdList(req.availableShifts, getCanonicalShiftIds());

      // Payload CÓ node `shifts` nhưng không khoá tuần nào thuộc 1..N của tháng
      // này (vd gửi {"5":[...]} cho tháng 4 tuần, hay {"x":[...]}): BỎ QUA hẳn.
      // Trước đây nhánh này vẫn ghi đè availableShifts bằng danh sách phẳng của
      // client rồi đẩy updatedAt lên, nên bản ghi vừa sai vừa làm lần đăng ký
      // ĐÚNG sau đó bị coi là cũ (critic R11).
      const sentWeeklyNode = Boolean(req.shifts) && typeof req.shifts === 'object';
      if (sentWeeklyNode && !safeShifts) return;

      const hasWeeklyShifts = hasAnyWeeklyShifts(safeShifts);
      const currentHasWeekly = hasAnyWeeklyShifts(current.monthlyAvailableShifts);
      // Bản ghi có thể đã bị "gộp dở" bởi bản cũ: updatedAt đã tiến nhưng ca
      // rảnh vẫn rỗng vì shifts dạng mảng bị bỏ. Lần kéo này phải vá lại.
      const repairStaleMerge = reqStamp && reqStamp <= currentStamp
        && hasWeeklyShifts && !currentHasWeekly;
      if (reqStamp && reqStamp <= currentStamp && !repairStaleMerge) return;

      // availableShifts là hợp của N tuần (4 hoặc 5 tuỳ tháng). Lấy từ chính
      // shifts đã lọc để không tin danh sách phẳng do client gửi kèm.
      let nextAvailable = safeAvailable || current.availableShifts;
      if (safeShifts) {
        nextAvailable = unionWeeklyShifts(safeShifts);
      }

      students[idx] = Object.assign({}, current, {
        monthlyAvailableShifts: safeShifts || current.monthlyAvailableShifts,
        availableShifts: nextAvailable,
        // Số tuần THẬT của biểu mẫu đã gửi — xem registeredWeekCountOf. Phải
        // đi kèm bản ghi, vì sau khi bồi đủ {1..N} thì chính bản ghi không còn
        // mang được sự thật này nữa.
        registeredWeekCount: registeredWeekCountOf(req, weekKeys),
        // Giữ mốc thời gian đơn điệu: bản vá không được kéo lùi updatedAt.
        updatedAt: Math.max(currentStamp, reqStamp || 0) || Date.now()
      });
      mergedCount++;
    });

    return { students, mergedCount, pendingClaims };
  }

  /**
   * Áp dụng yêu cầu đã tải từ Cloud vào LocalStorage của cán bộ.
   * Ca rảnh được gộp NGAY, không cần duyệt từng yêu cầu; lịch trực vẫn chỉ
   * được xếp khi cán bộ chủ động bấm nút xếp ca.
   */
  function applyRequestsPayload(data, options) {
    const touchedKeys = [];
    let mergedRegistrations = 0;
    let mergedSwaps = 0;

    try {
      if (data && data.registrations && typeof data.registrations === 'object') {
        const localStudents = readStorageJson(STORAGE_KEYS.STUDENTS, []);
        const merged = mergeRegistrationRequests(localStudents, data.registrations, options);
        if (merged.mergedCount > 0) {
          localStorage.setItem(STORAGE_KEYS.STUDENTS, JSON.stringify(merged.students));
          touchedKeys.push(STORAGE_KEYS.STUDENTS);
          mergedRegistrations = merged.mergedCount;
        }
        if (Array.isArray(merged.pendingClaims) && merged.pendingClaims.length > 0) {
          const existing = readStorageJson(STORAGE_KEYS.CLAIM_REQUESTS, []);
          const rejected = readStorageJson(STORAGE_KEYS.CLAIM_REJECTED, []);
          const rejectedSet = new Set(
            (Array.isArray(rejected) ? rejected : []).map(item => String(item))
          );
          const map = new Map();
          (Array.isArray(existing) ? existing : []).forEach(claim => {
            if (claim && claim.mssv) map.set(String(claim.mssv), claim);
          });
          let changed = false;
          merged.pendingClaims.forEach(claim => {
            const key = String(claim.mssv || '');
            if (!key || rejectedSet.has(key)) return;
            const prev = map.get(key);
            if (!prev || String(claim.submittedAt || '') >= String(prev.submittedAt || '')) {
              map.set(key, claim);
              changed = true;
            }
          });
          if (changed) {
            const list = Array.from(map.values())
              .sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')))
              .slice(0, 200);
            localStorage.setItem(STORAGE_KEYS.CLAIM_REQUESTS, JSON.stringify(list));
            touchedKeys.push(STORAGE_KEYS.CLAIM_REQUESTS);
          }
        }
      }

      // Đăng ký sự kiện: lưu BẢN SAO để cán bộ xem/gỡ người. Nguồn sự thật là
      // `tvts_requests`, nên khoá này không bao giờ đi lên Cloud.
      if (data && (data.event_regs !== undefined || data.event_seats !== undefined)) {
        const regsNode = (data.event_regs && typeof data.event_regs === 'object'
          && !Array.isArray(data.event_regs)) ? data.event_regs : {};
        const seatsNode = (data.event_seats && typeof data.event_seats === 'object'
          && !Array.isArray(data.event_seats)) ? data.event_seats : {};
        const snapshot = {
          regs: regsNode,
          seats: seatsNode,
          fetchedAt: Date.now()
        };
        const previous = readStorageJson(STORAGE_KEYS.EVENT_REGS, null);
        const prevRegs = (previous && typeof previous === 'object') ? (previous.regs || {}) : {};
        const prevSeats = (previous && typeof previous === 'object') ? (previous.seats || {}) : {};
        const changed = !previous
          || stableStringify(prevRegs) !== stableStringify(regsNode)
          || stableStringify(prevSeats) !== stableStringify(seatsNode);
        localStorage.setItem(STORAGE_KEYS.EVENT_REGS, JSON.stringify(snapshot));
        if (changed) touchedKeys.push(STORAGE_KEYS.EVENT_REGS);
      }

      if (data && data.swaps && typeof data.swaps === 'object') {
        const remoteSwaps = Object.keys(data.swaps).map(key =>
          Object.assign({ id: key }, data.swaps[key] || {})
        );
        const localSwaps = readStorageJson(STORAGE_KEYS.SWAP_REQUESTS, []);
        const merged = mergeSwapRequests(localSwaps, remoteSwaps);
        const changed = JSON.stringify(merged) !== JSON.stringify(localSwaps);
        if (changed) {
          localStorage.setItem(STORAGE_KEYS.SWAP_REQUESTS, JSON.stringify(merged));
          touchedKeys.push(STORAGE_KEYS.SWAP_REQUESTS);
        }
        mergedSwaps = remoteSwaps.length;
      }

      if (touchedKeys.length > 0) {
        try {
          window.dispatchEvent(new CustomEvent('ts:data-changed', { detail: { keys: touchedKeys } }));
        } catch (e) {}
      }
      return { success: true, mergedRegistrations, mergedSwaps, keys: touchedKeys };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  /** Cán bộ cập nhật trạng thái một đề xuất đổi ca trên Cloud. */
  async function updateSwapRequest(swapId, patch, customCfg) {
    const cfg = customCfg || getConfig();
    const id = String(swapId || '').trim();
    if (!id) return { success: false, error: 'Thiếu mã yêu cầu đổi ca.' };

    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      return { success: false, error: authErr.message };
    }
    if (!token) {
      return { success: false, error: 'Cần đăng nhập Google (cán bộ) để cập nhật yêu cầu.' };
    }

    const url = formatFirebaseUrl(
      cfg.databaseUrl,
      (cfg.requestsPath || 'tvts_requests') + '/swaps/' + encodeURIComponent(id),
      token
    );
    if (!url) return { success: false, error: 'URL Firebase không hợp lệ!' };

    try {
      const response = await fbFetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch || {})
      });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Firebase HTTP ${response.status}: ${errorText || response.statusText}`);
      }
      let result = null;
      try { result = await response.json(); } catch (e) { result = null; }
      if (result && typeof result === 'object' && result.error) {
        return { success: false, error: 'Firebase từ chối cập nhật yêu cầu.' };
      }
      return { success: true, data: result };
    } catch (err) {
      return { success: false, error: err.message || 'Lỗi kết nối Firebase Cloud' };
    }
  }

  /** Đánh dấu local có thay đổi chưa đẩy, để pull không ghi đè âm thầm. */
  function markLocalDirty(cfg) {
    try {
      cfg.localUpdatedAt = Date.now();
      saveConfig(cfg);
    } catch (e) {}
  }

  // Đẩy dữ liệu từ LocalStorage lên Firebase Cloud (Push)
  //
  // options.force === true: bỏ qua cảnh báo xung đột / guard thu nhỏ danh sách.
  // Chỉ dùng sau khi người dùng đã xác nhận rõ ràng.
  async function pushToCloud(customCfg, options = {}) {
    const cfg = customCfg || getConfig();
    if (isStudentMode(cfg)) {
      return { success: false, error: 'Trang sinh viên không có quyền đẩy dữ liệu riêng tư lên Cloud.' };
    }
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }

    const force = Boolean(options && options.force === true);

    const url = formatFirebaseUrl(cfg.databaseUrl, cfg.syncPath, cfg.apiKey);
    if (!url) {
      return { success: false, error: 'URL Firebase không hợp lệ!' };
    }

    // Mọi lượt đẩy đều mang thay đổi cục bộ — kể cả lượt đẩy TRỰC TIẾP của
    // saveStudents/saveSchedule (không qua triggerAutoPush). Đánh dấu dirty
    // TRƯỚC mọi bước có thể dừng giữa chừng (lỗi đăng nhập, preflight, guard,
    // xung đột) để lượt kéo tự động lần sau không ghi đè âm thầm. Chỉ PATCH
    // thành công mới xoá cờ (localUpdatedAt = 0 ở dưới).
    const wasDirtyBeforePush = (Number(cfg.localUpdatedAt) || 0) > 0;
    markLocalDirty(cfg);

    // Đăng nhập tài khoản đồng bộ (nếu đã cấu hình) để lấy ID token.
    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      return { success: false, error: authErr.message };
    }
    const authedUrl = formatFirebaseUrl(cfg.databaseUrl, cfg.syncPath, token);
    if (!authedUrl) {
      return { success: false, error: 'URL Firebase không hợp lệ!' };
    }

    const payload = buildPayload();
    const lastCloudUpdatedAt = Number(cfg.lastCloudUpdatedAt) || 0;
    const localStudents = Array.isArray(payload.students) ? payload.students : null;

    // -----------------------------------------------------------------------
    // PREFLIGHT: máy đã từng đồng bộ thì đọc bản trên Cloud trước khi ghi.
    //
    // Bỏ qua khi lastCloudUpdatedAt = 0 (lần đẩy đầu tiên) để luồng đơn giản
    // và không phát sinh thêm request. Nếu đọc lỗi, DỪNG hẳn — thà không đẩy
    // còn hơn ghi đè mù dữ liệu của thiết bị khác (trừ khi force).
    // -----------------------------------------------------------------------
    let remote = null;
    const needsPreflight = lastCloudUpdatedAt > 0
      || (Array.isArray(payload.adminUsers) && payload.adminUsers.length > 0);
    if (needsPreflight) {
      let preflightError = '';
      try {
        const preflightResponse = await fbFetch(authedUrl, {
          method: 'GET',
          headers: { 'Accept': 'application/json' }
        });
        let preflightData = null;
        let parseFailed = false;
        try { preflightData = await preflightResponse.json(); } catch (e) {
          preflightData = null;
          parseFailed = true;
        }

        if (!preflightResponse.ok) {
          const detail = preflightData && preflightData.error
            ? (typeof preflightData.error === 'string'
              ? preflightData.error
              : JSON.stringify(preflightData.error))
            : (preflightResponse.statusText || ('HTTP ' + preflightResponse.status));
          preflightError = `Firebase HTTP ${preflightResponse.status}: ${detail}`;
        } else if (parseFailed) {
          preflightError = 'Phản hồi Cloud không phải JSON hợp lệ';
        } else if (preflightData && typeof preflightData === 'object'
          && !Array.isArray(preflightData) && preflightData.error) {
          const detail = typeof preflightData.error === 'string'
            ? preflightData.error
            : JSON.stringify(preflightData.error);
          preflightError = 'Firebase từ chối đọc: ' + detail;
        } else {
          remote = (preflightData && typeof preflightData === 'object'
            && !Array.isArray(preflightData)) ? preflightData : {};
        }
      } catch (preflightErr) {
        preflightError = preflightErr.message || 'Lỗi kết nối Firebase Cloud';
      }

      if (preflightError && !force) {
        markLocalDirty(cfg);
        return {
          success: false,
          error: 'Không kiểm tra được dữ liệu trên Cloud trước khi đẩy nên đã dừng lại '
            + 'để bảo vệ dữ liệu: ' + preflightError
        };
      }
    }

    const remoteStudentsCount = (() => {
      if (!remote || !remote.students) return 0;
      if (Array.isArray(remote.students)) return remote.students.length;
      return typeof remote.students === 'object' ? Object.keys(remote.students).length : 0;
    })();

    // Tài khoản cán bộ là dữ liệu nhạy cảm nhất: máy mới thiết lập lần đầu
    // tuyệt đối không được PATCH đè danh sách tài khoản đang có trên Cloud.
    const remoteAdminCount = (() => {
      if (!remote || !remote.adminUsers) return 0;
      if (Array.isArray(remote.adminUsers)) return remote.adminUsers.length;
      return typeof remote.adminUsers === 'object' ? Object.keys(remote.adminUsers).length : 0;
    })();
    const localAdminCount = Array.isArray(payload.adminUsers) ? payload.adminUsers.length : 0;

    if (!force && remote) {
      if (remoteAdminCount > 0 && localAdminCount > 0 && localAdminCount < remoteAdminCount) {
        return {
          success: false,
          guard: true,
          remoteAdminCount,
          localAdminCount,
          error: `Cloud đang có ${remoteAdminCount} tài khoản cán bộ, máy này chỉ có ${localAdminCount}. `
            + 'Đã chặn đẩy để tránh xoá quyền của người khác. '
            + 'Hãy kéo dữ liệu Cloud trước, hoặc xác nhận ghi đè (force) nếu chắc chắn.'
        };
      }
      // XUNG ĐỘT: Cloud có bản mới hơn mốc máy này biết, và bản trên Cloud do
      // thiết bị khác tạo. Trước đây còn đòi `localUpdatedAt > 0`, mà lượt đẩy
      // TRỰC TIẾP (saveStudents/saveSchedule) đi với cờ = 0, nên một tab cán bộ
      // mở từ trước ghi đè âm thầm mọi khoá khác nhau — kể cả hồi sinh sự kiện
      // máy kia vừa xoá (sync-rules-privacy-03). Giờ: máy ĐÃ từng đồng bộ
      // (lastCloudUpdatedAt > 0) thì mọi lượt đẩy đều qua kiểm tra này; máy
      // chưa từng đồng bộ giữ quy tắc cũ (chỉ khi đã có thay đổi treo).
      const remoteUpdatedAt = Number(remote.updatedAt) || 0;
      const localUpdatedAt = Number(cfg.localUpdatedAt) || 0;
      const remoteDeviceId = typeof remote.deviceId === 'string'
        ? remote.deviceId
        : (typeof remote.updatedByDeviceId === 'string' ? remote.updatedByDeviceId : '');
      if (remoteUpdatedAt > lastCloudUpdatedAt
        && (lastCloudUpdatedAt > 0 || wasDirtyBeforePush)
        && (!remoteDeviceId || remoteDeviceId !== payload.deviceId)) {
        return {
          success: false,
          conflict: true,
          remoteUpdatedAt,
          localUpdatedAt,
          error: 'Cloud có bản cập nhật mới hơn từ thiết bị khác. '
            + 'Hãy kéo dữ liệu mới nhất trước, hoặc xác nhận ghi đè (force) nếu chắc chắn.'
        };
      }

      // Đã qua kiểm tra xung đột: từ đây local có thay đổi chưa chắc lên Cloud.
      // Đánh dấu dirty NGAY để guard/pull sau đó không ghi đè âm thầm.
      markLocalDirty(cfg);

      // GUARD 1: danh sách cục bộ teo bất thường so với bản trên Cloud.
      if (localStudents && remoteStudentsCount > 0) {
        const localCount = localStudents.length;
        const lost = remoteStudentsCount - localCount;
        if (localCount < Math.ceil(remoteStudentsCount * 0.5) && lost >= 3) {
          return {
            success: false,
            guard: true,
            remoteCount: remoteStudentsCount,
            localCount,
            error: `Danh sách trên máy chỉ còn ${localCount}/${remoteStudentsCount} CTV `
              + '(mất ' + lost + ' người). Đã chặn đẩy để tránh xoá nhầm dữ liệu Cloud. '
              + 'Hãy kiểm tra lại hoặc xác nhận ghi đè (force).'
          };
        }
      }
    }

    // GUARD 2: so với số CTV của lần đẩy thành công gần nhất trên máy này.
    if (!force && localStudents) {
      const lastPushedCount = Number(cfg.lastPushedStudentCount) || 0;
      if (lastPushedCount >= 10
        && localStudents.length < Math.ceil(lastPushedCount * 0.5)) {
        return {
          success: false,
          guard: true,
          remoteCount: remoteStudentsCount,
          localCount: localStudents.length,
          error: `Danh sách trên máy (${localStudents.length}) ít hơn một nửa số CTV `
            + `đã đẩy lần trước (${lastPushedCount}). Đã chặn đẩy để tránh mất dữ liệu. `
            + 'Hãy kiểm tra lại hoặc xác nhận ghi đè (force).'
        };
      }
    }

    // -----------------------------------------------------------------------
    // CHỈ PATCH các khoá thực sự thay đổi (so với bản preflight).
    //
    // Firebase PUT tới `path.json` GHI ĐÈ TOÀN BỘ node: mọi khoá không có trong
    // payload đều bị XOÁ. PATCH chỉ cập nhật khoá được gửi lên, giữ nguyên phần
    // còn lại. Khoá meta (updatedAt/deviceId/version) luôn được gửi để Cloud
    // biết lần đồng bộ này; nếu dữ liệu không đổi thì body chỉ còn meta.
    // -----------------------------------------------------------------------
    let bodyToSend = payload;
    if (remote) {
      bodyToSend = {};
      Object.keys(payload).forEach(key => {
        if (PUSH_META_KEYS.includes(key)) {
          bodyToSend[key] = payload[key];
          return;
        }
        if (stableStringify(payload[key]) === stableStringify(remote[key])) return;
        bodyToSend[key] = payload[key];
      });
    }

    try {
      markLocalDirty(cfg);
      const response = await fbFetch(authedUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyToSend)
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Firebase HTTP ${response.status}: ${errorText || response.statusText}`);
      }

      const result = await response.json();

      // Cùng bẫy với pull: Rules từ chối thì Firebase trả 200 + {"error": ...}.
      // Không kiểm tra thì báo "đẩy thành công" trong khi dữ liệu chưa lên Cloud,
      // và mất cả cờ "không còn thay đổi chưa đẩy" (localUpdatedAt = 0).
      if (result && typeof result === 'object' && result.error) {
        const detail = typeof result.error === 'string' ? result.error : JSON.stringify(result.error);
        return {
          success: false,
          error: `Firebase từ chối ghi: ${detail}` +
            ' — hãy kiểm tra Security Rules trong Firebase Console' +
            ' (Database > Rules), hoặc tắt xác thực ẩn danh nếu đang bật.'
        };
      }

      cfg.lastSyncTime = Date.now();
      // Ghi nhận mốc đã đẩy lên Cloud, dùng để phát hiện xung đột ở lần kéo sau
      cfg.lastCloudUpdatedAt = payload.updatedAt || cfg.lastSyncTime;
      // Không còn thay đổi cục bộ chưa được đẩy
      cfg.localUpdatedAt = 0;
      // Danh sách sự kiện trên máy đã lên Cloud: từ giờ dấu đếm = 0 trên Cloud
      // là "máy khác đã xoá hết", được phép xoá theo (xem applyPayload).
      if (Array.isArray(payload.events)) cfg.eventsSyncedAt = cfg.lastSyncTime;
      // Nhớ số CTV vừa đẩy để chặn lần sau nếu danh sách teo bất thường.
      if (localStudents) {
        cfg.lastPushedStudentCount = localStudents.length;
      }
      // Nhánh công khai còn TREO cho tới khi PATCH thứ hai thành công. Ghi cùng
      // lần lưu với localUpdatedAt = 0: đóng tab giữa hai request hay PATCH
      // công khai lỗi thì lần mở trang sau (autoInit) / lần đẩy sau thử lại,
      // thay vì để trang sinh viên giữ sự kiện đã xoá (sync-rules-privacy-04).
      const publishPublic = shouldPublishPublic(cfg);
      if (publishPublic) cfg.publicPendingAt = Date.now();
      saveConfig(cfg);

      // Cập nhật luôn nhánh công khai cho trang sinh viên (nếu là trang admin).
      let publicResult = null;
      if (publishPublic) {
        publicResult = await pushPublicToCloud(cfg);
      }

      return {
        success: true,
        timestamp: cfg.lastSyncTime,
        keys: Object.keys(bodyToSend),
        message: 'Đã đẩy dữ liệu lên Đám mây thành công!',
        data: result,
        publicResult
      };
    } catch (err) {
      return {
        success: false,
        error: withAuthGuidance(err.message || 'Lỗi kết nối Firebase Cloud')
      };
    }
  }

  // Kéo dữ liệu từ Firebase Cloud về LocalStorage (Pull)
  async function pullFromCloud(customCfg, options) {
    const auto = Boolean(options && options.auto);
    const cfg = customCfg || getConfig();
    if (!cfg.databaseUrl) {
      return { success: false, error: 'Chưa cấu hình URL Cơ sở dữ liệu Firebase!' };
    }

    const url = formatFirebaseUrl(cfg.databaseUrl, cfg.syncPath, cfg.apiKey);
    if (!url) {
      return { success: false, error: 'URL Firebase không hợp lệ!' };
    }

    // Đăng nhập tài khoản đồng bộ (nếu đã cấu hình) để lấy ID token.
    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      return { success: false, error: authErr.message };
    }
    const authedUrl = formatFirebaseUrl(cfg.databaseUrl, cfg.syncPath, token);

    try {
      const response = await fbFetch(authedUrl, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Firebase HTTP ${response.status}: ${errorText || response.statusText}`);
      }

      const data = await response.json();

      // ⚠️ BẪY NGHIÊM TRỌNG CỦA FIREBASE REST:
      // Khi Security Rules từ chối truy cập, Firebase KHÔNG trả HTTP 4xx/5xx mà
      // trả HTTP 200 kèm body {"error": "Permission denied"}.
      // Trước đây chỉ kiểm tra response.ok nên:
      //   1) coi đây là thành công,
      //   2) áp payload rỗng (vì data.error không phải payload) — GHI ĐÈ MẤT
      //      toàn bộ dữ liệu cục bộ,
      //   3) trả về { success: true } khiến người dùng tin là đã kéo xong.
      // Nay kiểm tra body để bắt đúng trường hợp này.
      if (data && typeof data === 'object' && data.error) {
        const detail = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
        throw new Error(`Firebase từ chối truy cập: ${detail}` +
          ' — hãy kiểm tra Security Rules trong Firebase Console' +
          ' (Database > Rules), hoặc tắt xác thựnh ẩn danh nếu đang bật.');
      }

      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return {
          success: true,
          message: 'Đám mây hiện chưa có dữ liệu nào để kéo.',
          data: null
        };
      }

      // Chống mất dữ liệu local: nếu máy có thay đổi chưa đẩy, KHÔNG được
      // âm thầm overwrite bằng Cloud (kể cả khi Cloud rỗng/không có updatedAt).
      // Trước đây chỉ hỏi khi cloudUpdatedAt > lastCloudUpdatedAt; trường hợp
      // máy mới tạo lịch local rồi push 401, lần sau mở app kéo Cloud rỗng và
      // mất sạch ca vừa gán tay.
      const lastCloudUpdatedAt = Number(cfg.lastCloudUpdatedAt) || 0;
      const cloudUpdatedAt = Number(data.updatedAt) || 0;
      const localTouchedAt = Number(cfg.localUpdatedAt) || 0;
      if (localTouchedAt > 0) {
        const cloudChangedSinceLastSync = lastCloudUpdatedAt > 0
          && cloudUpdatedAt > lastCloudUpdatedAt;
        const localMayBeNewer = !lastCloudUpdatedAt || localTouchedAt > cloudUpdatedAt;
        if (cloudChangedSinceLastSync || localMayBeNewer) {
          // Kéo tự động (mở trang / đăng nhập) không được hỏi: giữ nguyên bản
          // trên máy, để ca gán tay và thay đổi chưa đẩy không bị ghi đè.
          // Người dùng vẫn có thể kéo tay trong Trung tâm Đồng bộ (có xác nhận).
          if (auto) {
            return {
              success: true,
              skipped: true,
              conflict: true,
              message: 'Giữ thay đổi cục bộ chưa đẩy — không tự ghi đè bằng bản Cloud.'
            };
          }
          const ok = typeof window.confirm === 'function'
            ? window.confirm(
              '⚠️ Máy này có thay đổi CHƯA đẩy lên Đám mây.\n\n'
              + 'Kéo dữ liệu bây giờ sẽ GHI ĐÈ các thay đổi đó bằng bản trên Cloud.\n'
              + 'Chọn "OK" để ghi đè, "Cancel" để giữ dữ liệu trên máy và bỏ qua lần kéo này.'
            )
            : false;

          if (!ok) {
            return {
              success: false,
              conflict: true,
              error: 'Đã bỏ qua kéo dữ liệu để giữ thay đổi cục bộ chưa đẩy.',
              message: 'Phát hiện thay đổi local chưa đẩy — đã giữ bản trên máy này.'
            };
          }
        }
      }

      const applyRes = applyPayload(data);
      if (!applyRes.success) {
        throw new Error(applyRes.error);
      }

      // Đã chấp nhận bản Cloud (hoặc local không có thay đổi) -> xoá cờ dirty
      // để lần mở trang sau không hỏi lại.
      // Ngoại lệ: applyPayload giữ sự kiện chưa từng lên Cloud thì để nguyên
      // cờ dirty nó vừa đặt, lần đẩy sau mới tải các sự kiện đó lên.
      try {
        const freshCfg = getConfig();
        if (!applyRes.keptUnsyncedEvents) freshCfg.localUpdatedAt = 0;
        saveConfig(freshCfg);
      } catch (e) {}

      return {
        success: true,
        timestamp: Date.now(),
        keys: applyRes.keys,
        message: 'Đã kéo và đồng bộ dữ liệu mới nhất từ Đám mây về máy này thành công!',
        data
      };
    } catch (err) {
      return {
        success: false,
        error: withAuthGuidance(err.message || 'Lỗi kết nối Firebase Cloud')
      };
    }
  }

  // Kiểm tra kết nối thử tới Firebase
  async function testConnection(cfg) {
    if (!cfg || !cfg.databaseUrl) {
      return { success: false, message: 'Vui lòng nhập URL Firebase Database!' };
    }

    const url = formatFirebaseUrl(cfg.databaseUrl, cfg.syncPath, cfg.apiKey);
    if (!url) {
      return { success: false, message: 'URL Firebase không đúng định dạng!' };
    }

    let token = '';
    try {
      token = await getAuthToken(cfg);
    } catch (authErr) {
      return { success: false, message: authErr.message };
    }
    const authedUrl = formatFirebaseUrl(cfg.databaseUrl, cfg.syncPath, token);

    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;

      const res = await fbFetch(authedUrl, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: controller ? controller.signal : undefined
      });

      if (timeoutId) clearTimeout(timeoutId);

      if (res.ok) {
        // Firebase REST có thể trả HTTP 200 kèm {"error":"Permission denied"}
        // khi Rules chặn đọc. Trước đây testConnection báo thành công giả.
        let data = null;
        try { data = await res.json(); } catch (e) { data = null; }
        if (data && typeof data === 'object' && data.error) {
          const detail = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
          return {
            success: false,
            message: withAuthGuidance('Firebase từ chối đọc: ' + detail)
          };
        }
        return {
          success: true,
          message: 'Kết nối Firebase thành công! Cơ sở dữ liệu hoạt động bình thường.'
        };
      } else {
        const txt = await res.text();
        return {
          success: false,
          message: withAuthGuidance(`Firebase trả về mã lỗi HTTP ${res.status} (${res.statusText}). Vui lòng kiểm tra quyền đọc (Rules) hoặc API Key.`)
        };
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        return { success: false, message: 'Kết nối tới Firebase bị quá thời gian (Timeout). Vui lòng kiểm tra mạng.' };
      }
      return { success: false, message: 'Không thể kết nối tới Firebase: ' + err.message };
    }
  }

  // Thông báo trạng thái thay đổi tới UI
  function notifyStatusChange() {
    try {
      const cfg = getConfig();
      const usedBytes = estimateStorageUsage();
      const event = new CustomEvent('ts:cloud-status', {
        detail: {
          enabled: Boolean(cfg.enabled && cfg.databaseUrl),
          lastSyncTime: cfg.lastSyncTime,
          databaseUrl: cfg.databaseUrl,
          lastCloudUpdatedAt: cfg.lastCloudUpdatedAt || null,
          storageUsedBytes: usedBytes,
          storageUsedMB: Math.round((usedBytes / (1024 * 1024)) * 100) / 100
        }
      });
      window.dispatchEvent(event);
    } catch (e) {}
  }

  // Tự động khởi tạo và kéo dữ liệu khi tải trang (Auto-Pull on Boot)
  async function autoInit() {
    const cfg = getConfig();
    if (cfg.enabled && cfg.databaseUrl) {
      try {
        if (isStudentMode(cfg)) {
          // Trang sinh viên: chỉ kéo nhánh công khai (đã bao gồm swapStatuses).
          await pullPublicFromCloud(cfg);
        } else {
          // Chưa đăng nhập Google và chưa cấu hình tài khoản đồng bộ thì
          // không gọi GET nhánh riêng tư (Rules trả 401, chỉ làm nhiễu console).
          // Chờ Firebase khôi phục phiên trước khi kết luận "chưa đăng nhập".
          const authUser = await whenAuthReady(1500);
          const hasSyncCreds = Boolean(authUser || (cfg.authEmail && cfg.authPassword));
          if (!hasSyncCreds) {
            console.info('[CloudSync] Chưa đăng nhập Google — bỏ qua tự động kéo dữ liệu riêng tư.');
            return;
          }
          // Kéo tự động: không hỏi; nếu máy có thay đổi chưa đẩy thì giữ bản
          // trên máy (xem pullFromCloud options.auto).
          const result = await pullFromCloud(cfg, { auto: true });

          // Nhánh công khai còn treo từ lần trước (PATCH thứ hai lỗi / đóng tab
          // giữa hai request): dữ liệu riêng tư đã lên Cloud, chỉ cần dựng lại
          // bảng cho trang sinh viên. Chỉ làm khi vừa kéo xong (máy đang khớp
          // Cloud) — máy còn dirty thì admin.js sẽ đẩy lại toàn bộ.
          let publicRetry = null;
          const fresh = getConfig();
          if (result && result.success && !result.skipped
            && Number(fresh.publicPendingAt) > 0 && shouldPublishPublic(fresh)) {
            publicRetry = await pushPublicToCloud(fresh);
          }

          // Trước đây kết quả bị bỏ đi: lượt kéo bị bỏ qua vì máy còn thay đổi
          // chưa đẩy thì không ai biết (sync-rules-privacy-05). Phát sự kiện để
          // admin.js cảnh báo và thử đẩy lại.
          try {
            window.dispatchEvent(new CustomEvent('ts:cloud-auto-pull', {
              detail: { result: result || null, publicRetry, pending: getPendingSyncState() }
            }));
          } catch (evErr) {}
        }
      } catch (e) {
        console.warn('[CloudSync] Tự động kéo dữ liệu ban đầu không thành công:', e.message);
      }
    }
  }

  /**
   * Máy này còn gì chưa lên Cloud: thay đổi riêng tư (localUpdatedAt) và/hoặc
   * bảng công khai cho trang sinh viên (publicPendingAt).
   */
  function getPendingSyncState() {
    const cfg = getConfig();
    const localUpdatedAt = Number(cfg.localUpdatedAt) || 0;
    const publicPendingAt = Number(cfg.publicPendingAt) || 0;
    return {
      localDirty: localUpdatedAt > 0,
      localUpdatedAt,
      publicPending: publicPendingAt > 0,
      publicPendingAt,
      lastCloudUpdatedAt: Number(cfg.lastCloudUpdatedAt) || 0
    };
  }

  /**
   * API cho trang cán bộ: đánh dấu "máy có thay đổi chưa đẩy" NGAY khi cán bộ
   * sửa dữ liệu, để lượt kéo tự động lúc tải lại trang (pullFromCloud auto)
   * giữ bản trên máy cho tới khi đẩy thành công (pushToCloud đặt lại 0).
   * Trang sinh viên không bao giờ đánh dấu (không có quyền đẩy).
   * @returns {boolean} true nếu đã đánh dấu.
   */
  function markLocalDirtyNow() {
    const cfg = getConfig();
    if (isStudentMode(cfg)) return false;
    markLocalDirty(cfg);
    return true;
  }

  // Kích hoạt đồng bộ tự động khi có thay đổi trên local (Debounced Auto-Push)
  let autoPushTimer = null;
  function triggerAutoPush() {
    const cfg = getConfig();
    // Trang sinh viên TUYỆT ĐỐI không tự đẩy dữ liệu riêng tư lên Cloud.
    if (isStudentMode(cfg)) return;
    if (!cfg.enabled || !cfg.databaseUrl || !cfg.autoSync) return;

    // Đánh dấu có thay đổi cục bộ chưa đẩy lên Cloud (phục vụ phát hiện xung đột)
    try {
      cfg.localUpdatedAt = Date.now();
      localStorage.setItem(STORAGE_KEYS.CLOUD_CONFIG, JSON.stringify(cfg));
    } catch (e) {}

    if (autoPushTimer) clearTimeout(autoPushTimer);
    autoPushTimer = setTimeout(() => {
      pushToCloud().catch(err => {
        console.warn('[CloudSync] Tự động đẩy dữ liệu thất bại:', err.message);
      });
    }, 1500);
  }

  // Lắng nghe các thay đổi dữ liệu LocalStorage để tự động đẩy lên Cloud
  window.addEventListener('storage', (e) => {
    if (e.key && Object.values(STORAGE_KEYS).includes(e.key) && e.key !== STORAGE_KEYS.CLOUD_CONFIG) {
      triggerAutoPush();
    }
  });

  // Tự động chạy khi file JS được nạp
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', autoInit);
    } else {
      setTimeout(autoInit, 100);
    }
  }

  // Xuất API công khai ra window
  window.CloudSyncManager = {
    STORAGE_KEYS,
    DEFAULT_CONFIG,
    getConfig,
    saveConfig,
    // App Check (tuỳ chọn)
    isAppCheckEnabled,
    getAppCheckToken,
    // Nội bộ, dùng cho kiểm thử: request có gắn App Check header.
    __request: fbFetch,
    // Nội bộ, dùng cho kiểm thử: xoá cache token/khởi tạo App Check.
    __resetAppCheck: () => {
      appCheckTokenCache = { token: '', expiresAt: 0 };
      appCheckInitPromise = null;
    },
    formatFirebaseUrl,
    buildPayload,
    applyPayload,
    pushToCloud,
    pullFromCloud,
    testConnection,
    getAuthToken,
    triggerAutoPush,
    markLocalDirty: markLocalDirtyNow,
    getPendingSyncState,
    autoInit,
    safeSetItem,
    estimateStorageUsage,

    // ---- Dữ liệu công khai cho trang sinh viên ----
    publicStudentRecord,
    publicSwapStatus,
    publicBranchData,
    publicEventList,
    // ---- Đăng ký sự kiện trực tuyến ----
    buildEventPools,
    buildEventBoard,
    sanitizeEventBoard,
    buildPublicPayload,
    applyPublicPayload,
    pushPublicToCloud,
    pullPublicFromCloud,
    pullPublicEventBoard,
    pullPublicClientConfig,
    mergePublicSwapStatuses,

    // ---- Yêu cầu từ sinh viên ----
    submitRegistration,
    submitSwap,
    putRequestNode,
    pullRequests,
    applyRequestsPayload,
    pullPublicSwaps,
    updateSwapRequest,
    // ---- Đăng ký sự kiện trực tuyến (ghế) ----
    patchRequestNodes,
    readEventSeats,
    readMyEventReg,
    readMyEventSeatGroup,
    registerEvent,
    cancelEventReg,
    staffAddEventReg,
    staffRemoveEventReg,
    eventReasonText,
    mergeRegistrationRequests,
    sanitizeWeeklyAvailability,
    registeredWeekCountOf,
    weekKeysForMonth,
    mergeSwapRequests,
    sanitizeSwapRequestRecord,
    normalizeAvailabilityMonthKey,
    // Cán bộ: xoá ràng buộc phiên cũ của MSSV để sinh viên đổi máy đăng ký lại
    releaseMssvOwner,

    // ---- Xác thực: Google cho cán bộ, ẩn danh cho sinh viên ----
    signInWithGoogle,
    signOutFirebase,
    getCurrentAuthUser,
    whenAuthReady,
    encodeStaffEmailKey,
    checkStaffAccess,
    grantStaffEmail,
    revokeStaffEmail,
    listStaffEmails,
    signInAnonymous,
    getAnonymousIdToken,
    isStudentMode,
    shouldPublishPublic
  };

})();
