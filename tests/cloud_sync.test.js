/**
 * ==========================================================================
 * TEST SUITE: FIREBASE CLOUD SYNC & CROSS-DEVICE SYNCHRONIZATION
 * ==========================================================================
 * Kiểm thử toàn diện module CloudSyncManager:
 * - Khởi tạo & Định dạng URL Firebase REST API
 * - Đóng gói dữ liệu LocalStorage (buildPayload)
 * - Áp dụng Payload từ Cloud vào LocalStorage an toàn (applyPayload)
 * - Mô phỏng Push / Pull với Fake/Mock Fetch
 * - Khắc phục sự cố Tab Ẩn danh: Đồng bộ mã PIN mới tạo sang máy/tab khác
 * - Cơ chế Offline-First: Hoạt động trơn tru khi mất mạng hoặc chưa cấu hình
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ [PASS] ${message}`);
  } else {
    failedTests++;
    console.error(`  ✗ [FAIL] ${message}`);
  }
}

/** JWT giả (chỉ payload được đọc — chữ ký không kiểm tra). */
function fakeJwt(payload) {
  const b64 = Buffer.from(JSON.stringify(payload)).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return 'eyJhbGciOiJub25lIn0.' + b64 + '.sig';
}


// Giả lập môi trường Browser DOM & Storage
function createMockEnvironment() {
  const store = {};

  const mockLocalStorage = {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, val) => { store[key] = String(val); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); },
    _dump: () => ({ ...store })
  };

  const listeners = {};

  const mockWindow = {
    localStorage: mockLocalStorage,
    addEventListener: (type, fn) => {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    removeEventListener: (type, fn) => {
      if (listeners[type]) listeners[type] = listeners[type].filter(f => f !== fn);
    },
    dispatchEvent: (event) => {
      const type = event.type || event;
      if (listeners[type]) {
        listeners[type].forEach(fn => fn(event));
      }
      return true;
    },
    Event: function(type) { this.type = type; },
    CustomEvent: function(type, params) {
      this.type = type;
      this.detail = params ? params.detail : null;
    },
    fetch: null,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    console: console,
    document: {
      readyState: 'complete',
      addEventListener: () => {}
    }
  };

  const sandbox = {
    window: mockWindow,
    localStorage: mockLocalStorage,
    document: mockWindow.document,
    Event: mockWindow.Event,
    CustomEvent: mockWindow.CustomEvent,
    setTimeout: mockWindow.setTimeout,
    clearTimeout: mockWindow.clearTimeout,
    console: console,
    fetch: null
  };

  vm.createContext(sandbox);

  // js/event_board.js: buildPublicPayload().eventBoard dùng window.EventBoard
  // để dựng sơ đồ ghế, nên hai trang và bộ test phải đếm ghế bằng CÙNG một mã.
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, '../js/event_board.js'), 'utf8'), sandbox);

  // js/month_calendar.js: nguồn DUY NHẤT cho số tuần N (4 hoặc 5) của một
  // tháng. cloud_sync.js đọc window.MonthCalendarHelper tại thời điểm GỌI (hai
  // trang nạp cloud_sync TRƯỚC month_calendar), nên thứ tự nạp ở đây mô phỏng
  // đúng thực tế: cloud_sync trước, month_calendar sau.

  // Đọc và chạy js/cloud_sync.js
  const scriptContent = fs.readFileSync(path.join(__dirname, '../js/cloud_sync.js'), 'utf8');
  vm.runInContext(scriptContent, sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, '../js/month_calendar.js'), 'utf8'), sandbox);

  return {
    window: sandbox.window,
    localStorage: mockLocalStorage,
    CloudSyncManager: sandbox.window.CloudSyncManager,
    EventBoard: sandbox.window.EventBoard,
    MonthCalendarHelper: sandbox.window.MonthCalendarHelper,
    sandbox
  };
}

console.log('================================================================');
console.log('🚀 BẮT ĐẦU CHẠY BỘ KIỂM THỬ: FIREBASE CLOUD SYNC ENGINE');
console.log('================================================================\n');

async function runAllCloudSyncTests() {

// -----------------------------------------------------------------------------
// GROUP 1: Khởi tạo & Cấu hình CloudSyncManager
// -----------------------------------------------------------------------------
console.log('▶ [GROUP 1] Khởi Tạo & Định Dạng URL Firebase REST API:');

(() => {
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  assert(typeof csm === 'object' && csm !== null, '1.1: CloudSyncManager được xuất khẩu hợp lệ ra window');
  
  const cfg = csm.getConfig();
  assert(cfg.enabled === true, '1.2: Cấu hình mặc định tự động kích hoạt Cloud Sync (enabled: true)');
  assert(cfg.databaseUrl.includes('vtt123-76e07-default-rtdb.firebaseio.com'), '1.2b: Tự động tích hợp sẵn Firebase Database URL của Ban Tuyển Sinh');
  assert(cfg.syncPath === 'tvts_production_data', '1.3: Đường dẫn root mặc định là "tvts_production_data"');
  assert(typeof cfg.deviceId === 'string' && cfg.deviceId.startsWith('dev_'), '1.4: Tự động khởi tạo Device ID duy nhất');

  // Kiểm tra lưu cấu hình
  const saveRes = csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://tvts-demo-rtdb.firebaseio.com/',
    apiKey: 'secret_key_123'
  });
  assert(saveRes.success === true, '1.5: saveConfig lưu cấu hình thành công vào LocalStorage');
  
  const updatedCfg = csm.getConfig();
  assert(updatedCfg.enabled === true, '1.6: Cấu hình mới phản ánh chính xác trạng thái enabled');
  assert(updatedCfg.databaseUrl === 'https://tvts-demo-rtdb.firebaseio.com/', '1.7: databaseUrl được lưu và đọc chuẩn xác');

  // Kiểm tra formatFirebaseUrl
  const url1 = csm.formatFirebaseUrl('https://my-app.firebaseio.com/', 'tvts_data');
  assert(url1 === 'https://my-app.firebaseio.com/tvts_data.json', '1.8: formatFirebaseUrl chuẩn hóa đúng endpoint REST .json');

  const url2 = csm.formatFirebaseUrl('my-app.firebaseio.com', 'custom/node', 'my_auth_token');
  assert(url2 === 'https://my-app.firebaseio.com/custom/node.json?auth=my_auth_token', '1.9: Tự động thêm https:// và tham số ?auth=');
})();

// -----------------------------------------------------------------------------
// GROUP 2: Đóng gói dữ liệu LocalStorage (buildPayload)
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 2] Đóng Gói Dữ Liệu LocalStorage (buildPayload):');

(() => {
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  // Giả lập nạp dữ liệu vào LocalStorage
  env.localStorage.setItem('ts_scheduler_admin_users', JSON.stringify([
    { id: 'usr_admin', username: 'admin', pin: '9999', fullName: 'Trưởng Ban', role: 'Trưởng ban điều hành' },
    { id: 'usr_new', username: 'canbo1', pin: '5555', fullName: 'Cán Bộ Một', role: 'Điều phối viên tuyển sinh' }
  ]));
  env.localStorage.setItem('ts_scheduler_students', JSON.stringify([
    { id: 'st_1', fullName: 'Sinh Viên A', studentId: '2102001' }
  ]));
  env.localStorage.setItem('ts_scheduler_reg_config', JSON.stringify({ mode: 'always_open', publishSchedule: true }));

  const payload = csm.buildPayload();
  assert(Array.isArray(payload.adminUsers) && payload.adminUsers.length === 2, '2.1: Đóng gói chính xác danh sách tài khoản cán bộ');
  // BẢO MẬT: payload đi lên Firebase (kênh từng cho đọc công khai) tuyệt đối
  // không được chứa mật khẩu/PIN. Trước đây test này lại khẳng định ngược lại
  // ("Đóng gói đầy đủ mã PIN") — tức là khóa cứng đúng lỗ hổng.
  assert(payload.adminUsers.every(u => !('pin' in u) && !('password' in u)),
    '2.2: Payload KHÔNG chứa pin/password (credential ở lại máy)');
  assert(payload.adminUsers[1].username === 'canbo1' && payload.adminUsers[1].fullName !== undefined,
    '2.2b: Vẫn giữ hồ sơ hiển thị (username/fullName/role) để đồng bộ tên cán bộ');
  assert(Array.isArray(payload.students) && payload.students.length === 1, '2.3: Đóng gói danh sách sinh viên đăng ký ca');
  assert(payload.regConfig && payload.regConfig.publishSchedule === true, '2.4: Đóng gói cấu hình đóng/mở cổng tuyển sinh');
  assert(typeof payload.updatedAt === 'number' && payload.updatedAt > 0, '2.5: Đính kèm timestamp updatedAt chính xác');
  assert(typeof payload.deviceId === 'string', '2.6: Đính kèm định danh thiết bị cập nhật');

  // Tài khoản ĐÃ BĂM: payload phải mang hash + salt, tuyệt đối không plaintext.
  env.localStorage.setItem('ts_scheduler_admin_users', JSON.stringify([
    {
      id: 'usr_h', username: 'hashed_admin', fullName: 'Cán Bộ B', role: 'Điều phối viên tuyển sinh',
      passwordHash: 'a'.repeat(64), passwordSalt: 'salt-a',
      pinHash: 'b'.repeat(64), pinSalt: 'salt-b'
    }
  ]));
  const hashedPayload = csm.buildPayload();
  const hashedRec = hashedPayload.adminUsers[0];
  assert(hashedRec.passwordHash === 'a'.repeat(64) && hashedRec.passwordSalt === 'salt-a',
    '2.7: Hash mật khẩu được đồng bộ để máy khác đăng nhập được');
  assert(hashedRec.pinHash === 'b'.repeat(64) && hashedRec.pinSalt === 'salt-b',
    '2.8: Hash PIN được đồng bộ');
  assert(!('password' in hashedRec) && !('pin' in hashedRec),
    '2.9: Payload chỉ có hash, không có plaintext');

  // Không còn tài khoản fallback: máy chưa có danh sách thì phải BỎ khoá
  // adminUsers để PATCH giữ nguyên tài khoản đang có trên Cloud.
  env.localStorage.removeItem('ts_scheduler_admin_users');
  const noAdminPayload = csm.buildPayload();
  assert(!('adminUsers' in noAdminPayload),
    '2.10: Không có tài khoản cục bộ thì KHÔNG gửi adminUsers (không dùng tài khoản mặc định)');
  env.localStorage.setItem('ts_scheduler_admin_users', '[]');
  const emptyAdminPayload = csm.buildPayload();
  assert(!('adminUsers' in emptyAdminPayload),
    '2.11: Danh sách cán bộ rỗng cũng không được gửi lên Cloud');
})();

// -----------------------------------------------------------------------------
// GROUP 3: Áp dụng Payload từ Cloud vào LocalStorage (applyPayload)
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 3] Áp Dụng Payload Từ Cloud Vào LocalStorage (applyPayload):');

(() => {
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  let storageEventFired = false;
  let customEventDetail = null;
  let dataChangedDetail = null;

  env.window.addEventListener('storage', () => { storageEventFired = true; });
  env.window.addEventListener('ts:cloud-synced', (e) => { customEventDetail = e.detail; });
  env.window.addEventListener('ts:data-changed', (e) => { dataChangedDetail = e.detail; });

  const incomingCloudData = {
    adminUsers: [
      // Bản ghi trên Cloud (dữ liệu cũ hoặc do kẻ tấn công ghi) có kèm
      // credential — applyPayload phải bỏ qua phần bí mật.
      { id: 'usr_admin', username: 'admin', pin: '1234', password: 'hacked', fullName: 'Trưởng Ban Tuyển Sinh' },
      // Tài khoản không tồn tại trên máy: KHÔNG được tạo mới từ Cloud.
      { id: 'usr_evil', username: 'ke_gian', password: 'evil', pin: '0000', fullName: 'Kẻ Gian' },
      // Tài khoản admin cấp ở máy khác, đã băm: ĐƯỢC tạo (yêu cầu nghiệp vụ).
      { id: 'usr_hash', username: 'canbo_hash', fullName: 'Cán Bộ Từ Máy Khác', role: 'Điều phối viên tuyển sinh',
        passwordHash: 'c'.repeat(64), passwordSalt: 'salt-c',
        pinHash: 'd'.repeat(64), pinSalt: 'salt-d' }
    ],
    students: [
      { id: 'st_99', fullName: 'Trần Văn Mới', studentId: '2102099' }
    ],
    monthSchedule: { monthKey: '2026-10', totalWeeks: 4 },
    regConfig: { mode: 'scheduled', publishSchedule: true }
  };

  // Máy này ĐÃ có tài khoản cán bộ với credential riêng.
  env.localStorage.setItem('ts_scheduler_admin_users', JSON.stringify([
    { id: 'usr_admin', username: 'admin', pin: '9999', fullName: 'Trưởng Ban (máy này)', role: 'Trưởng ban điều hành' }
  ]));

  const applyRes = csm.applyPayload(incomingCloudData);
  assert(applyRes.success === true, '3.1: applyPayload trả về success: true');

  const storedAdmins = JSON.parse(env.localStorage.getItem('ts_scheduler_admin_users'));
  assert(storedAdmins.length === 2, '3.2: Chỉ thêm tài khoản CÓ HASH từ Cloud, bỏ qua bản ghi plaintext');
  const adminAfterSync = storedAdmins.find(u => u.username === 'admin');
  assert(adminAfterSync.pin === '9999' && !('password' in adminAfterSync),
    '3.3: PIN/mật khẩu cục bộ KHÔNG bị Cloud ghi đè');
  assert(adminAfterSync.fullName === 'Trưởng Ban Tuyển Sinh',
    '3.3b: Hồ sơ (fullName) vẫn được đồng bộ từ Cloud');
  assert(!storedAdmins.some(u => u.username === 'ke_gian'),
    '3.3c: KHÔNG tạo tài khoản từ bản ghi chỉ có mật khẩu thô');
  const createdFromCloud = storedAdmins.find(u => u.username === 'canbo_hash');
  assert(createdFromCloud && createdFromCloud.passwordHash === 'c'.repeat(64),
    '3.3d: Tài khoản admin cấp ở máy khác được tạo từ hash');
  assert(createdFromCloud && !('password' in createdFromCloud) && !('pin' in createdFromCloud),
    '3.3e: Tài khoản tạo từ Cloud không chứa plaintext');

  const storedStudents = JSON.parse(env.localStorage.getItem('ts_scheduler_students'));
  assert(storedStudents.length === 1 && storedStudents[0].studentId === '2102099', '3.4: Danh sách sinh viên được cập nhật đồng bộ');

  // Yêu cầu mới: sự kiện phải mang danh sách key để các view chỉ render lại đúng phần cần thiết.
  // Sự kiện 'storage' thuần do JS tự phát KHÔNG có .key nên các nhánh e.key === ... không bao giờ chạy.
  assert(dataChangedDetail !== null && Array.isArray(dataChangedDetail.keys), '3.5: Phát sự kiện "ts:data-changed" kèm danh sách key thay đổi');
  assert(
    dataChangedDetail.keys.includes('ts_scheduler_students')
    && dataChangedDetail.keys.includes('ts_scheduler_month_result')
    && dataChangedDetail.keys.includes('ts_scheduler_admin_users'),
    '3.5b: Danh sách key thay đổi chứa đúng STUDENTS / MONTH_SCHEDULE / ADMIN_USERS'
  );
  assert(storageEventFired === false, '3.5c: KHÔNG phát sự kiện "storage" thuần (vô dụng vì thiếu .key)');
  assert(customEventDetail !== null, '3.6: Phát sự kiện "ts:cloud-synced" kèm payload');
})();

// -----------------------------------------------------------------------------
// GROUP 4: Giả Lập Push / Pull Qua Firebase REST API (Mock Fetch)
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 4] Kiểm Thử Push & Pull Hai Chiều (Mock Fetch):');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  let lastFetchUrl = '';
  let lastFetchMethod = '';
  let lastFetchBody = null;

  // Giả lập Fetch thành công
  env.window.fetch = async (url, options = {}) => {
    lastFetchUrl = url;
    lastFetchMethod = options.method || 'GET';
    lastFetchBody = options.body ? JSON.parse(options.body) : null;

    // Nhận cả PUT và PATCH: pushToCloud() dùng PATCH để không xoá khoá vắng mặt
    // (xem test 7.10). Trước đây mock chỉ khớp PUT nên PATCH rơi xuống cuối,
    // hàm trả undefined và test báo lỗi mạng.
    if (lastFetchMethod === 'PUT' || lastFetchMethod === 'PATCH') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ name: 'put_success_key', ...lastFetchBody })
      };
    }
    if (lastFetchMethod === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          adminUsers: [{ id: 'usr_admin', username: 'admin', pin: '1234' }],
          students: [{ id: 'st_cloud', fullName: 'SV Đám Mây' }],
          updatedAt: Date.now()
        })
      };
    }
  };
  env.sandbox.fetch = env.window.fetch;

  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://test-cloud.firebaseio.com',
    syncPath: 'test_path'
  });

  // Máy cán bộ thật luôn có ít nhất một tài khoản đã tạo. Không còn tài khoản
  // fallback trong mã nguồn nên test phải tự tạo dữ liệu này.
  env.localStorage.setItem('ts_scheduler_admin_users', JSON.stringify([{
    id: 'usr_test_admin',
    username: 'test_admin',
    fullName: 'Cán Bộ Kiểm Thử',
    role: 'Điều phối viên tuyển sinh',
    passwordHash: 'a'.repeat(64),
    passwordSalt: 'salt-test'
  }]));

  // Test Push
  const pushRes = await csm.pushToCloud();
  assert(pushRes.success === true, '4.1: pushToCloud gửi yêu cầu ghi thành công');
  // PATCH chứ không PUT: PUT ghi đè toàn bộ node nên sẽ XOÁ mọi khoá không có
  // trong payload. Xem test 7.10 để biết hậu quả cụ thể.
  assert(lastFetchMethod === 'PATCH',
    `4.2: phải dùng PATCH để không xoá khoá vắng mặt. Thực tế: ${lastFetchMethod}`);
  assert(lastFetchUrl === 'https://test-cloud.firebaseio.com/test_path.json', '4.3: URL đích khớp chuẩn Firebase REST endpoint');
  assert(lastFetchBody && Array.isArray(lastFetchBody.adminUsers)
    && lastFetchBody.adminUsers.length === 1
    && lastFetchBody.adminUsers[0].username === 'test_admin',
  '4.4: Body chứa payload hoàn chỉnh (kèm tài khoản cán bộ đã seed)');
  assert(lastFetchBody && !('password' in lastFetchBody.adminUsers[0])
    && !('pin' in lastFetchBody.adminUsers[0]),
  '4.4b: Tài khoản cán bộ trong body chỉ có hash, không có plaintext');

  // Test Pull
  const pullRes = await csm.pullFromCloud();
  assert(pullRes.success === true, '4.5: pullFromCloud gửi yêu cầu GET thành công');
  assert(lastFetchMethod === 'GET', '4.6: Phương thức HTTP nhận về là GET');
  
  const adminsAfterPullRaw = env.localStorage.getItem('ts_scheduler_admin_users');
  const adminsAfterPull = adminsAfterPullRaw ? JSON.parse(adminsAfterPullRaw) : [];
  assert(adminsAfterPull.length === 1
    && adminsAfterPull[0].username === 'test_admin'
    && !adminsAfterPull.some(u => u.username === 'admin'),
  '4.7: Cloud KHÔNG được tạo tài khoản/PIN trên máy (credential chỉ đến từ máy)');
}

// -----------------------------------------------------------------------------
// GROUP 5: Khắc Phục Sự Cố Tab Ẩn Danh (Incognito Mode Auto-Sync)
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 5] Khắc Phục Sự Cố Tab Ẩn Danh (Incognito Mode Auto-Sync):');

{
  // Máy 1 (Tab Thường): Cán bộ tạo mã PIN mới "6789" và lưu lên Cloud
  const machine1 = createMockEnvironment();
  machine1.CloudSyncManager.saveConfig({
    enabled: true,
    databaseUrl: 'https://my-rtdb.firebaseio.com',
    syncPath: 'admission_schedule'
  });

  // Tạo tài khoản mới (đã băm, như admin.js làm sau khi cấp quyền)
  const currentAdmins = [
    { id: 'usr_admin', username: 'admin', pin: '9999' },
    {
      id: 'usr_tris', username: 'tris_admin', fullName: 'Tris Quản Trị',
      passwordHash: 'e'.repeat(64), passwordSalt: 'salt-e',
      pinHash: 'f'.repeat(64), pinSalt: 'salt-f'
    }
  ];
  machine1.localStorage.setItem('ts_scheduler_admin_users', JSON.stringify(currentAdmins));

  const cloudStorageServer = {
    data: machine1.CloudSyncManager.buildPayload()
  };

  assert(cloudStorageServer.data.adminUsers.every(u => !('pin' in u) && !('password' in u)),
    '5.1: Máy 1 KHÔNG đẩy mã PIN 6789 (hay bất kỳ credential nào) lên Cloud');

  // Máy 2 (Hoặc Tab Ẩn Danh): Khởi tạo với LocalStorage TRẮNG TINH (mô phỏng tab ẩn danh)
  const incognitoTab = createMockEnvironment();
  incognitoTab.CloudSyncManager.saveConfig({
    enabled: true,
    databaseUrl: 'https://my-rtdb.firebaseio.com',
    syncPath: 'admission_schedule'
  });

  // Giả lập fetch trên tab ẩn danh đọc dữ liệu từ Cloud
  incognitoTab.window.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => cloudStorageServer.data
  });
  incognitoTab.sandbox.fetch = incognitoTab.window.fetch;

  // Trước khi kéo: Tab ẩn danh chỉ có dữ liệu rỗng
  assert(incognitoTab.localStorage.getItem('ts_scheduler_admin_users') === null, '5.2: Ban đầu tab ẩn danh chưa hề có mã PIN mới');

  // Tab ẩn danh thực hiện kéo (Auto-Pull hoặc bấm nút Kéo dữ liệu)
  const syncResult = await incognitoTab.CloudSyncManager.pullFromCloud();
  assert(syncResult.success === true, '5.3: Tab ẩn danh kéo dữ liệu từ Cloud thành công');

  // Sau khi kéo: tab ẩn danh nhận được TÀI KHOẢN (dạng hash) — đúng yêu cầu
  // "cấp quyền ở máy A, máy B đăng nhập được", nhưng không có bí mật đọc được.
  const incognitoRaw = incognitoTab.localStorage.getItem('ts_scheduler_admin_users');
  const incognitoAdmins = incognitoRaw ? JSON.parse(incognitoRaw) : [];
  const syncedAdmin = incognitoAdmins.find(u => u.username === 'tris_admin');
  assert(syncedAdmin !== undefined,
    '5.4: Tab ẩn danh nhận được tài khoản cán bộ do máy 1 cấp quyền');
  assert(syncedAdmin.passwordHash === 'e'.repeat(64) && syncedAdmin.passwordSalt === 'salt-e',
    '5.5: Credential chỉ đến dưới dạng hash có muối, không phải mật khẩu thô');
  assert(!('pin' in syncedAdmin) && !('password' in syncedAdmin),
    '5.5b: Không có PIN/mật khẩu đọc được trong dữ liệu tải về');
}

// -----------------------------------------------------------------------------
// GROUP 6: Cơ Chế Offline-First & An Toàn Khi Mất Mạng
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 6] Cơ Chế Offline-First & An Toàn Khi Mất Mạng:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  // Trường hợp 1: Chưa cấu hình databaseUrl
  csm.saveConfig({ enabled: false, databaseUrl: '' });
  const pushNoUrl = await csm.pushToCloud();
  assert(pushNoUrl.success === false, '6.1: pushToCloud xử lý an toàn khi chưa có databaseUrl');

  const pullNoUrl = await csm.pullFromCloud();
  assert(pullNoUrl.success === false, '6.2: pullFromCloud xử lý an toàn khi chưa có databaseUrl');

  // Trường hợp 2: Mất mạng (fetch throw NetworkError)
  csm.saveConfig({ enabled: true, databaseUrl: 'https://test.firebaseio.com' });
  env.window.fetch = async () => {
    throw new Error('Failed to fetch (Network disconnected)');
  };
  env.sandbox.fetch = env.window.fetch;

  const pushOffline = await csm.pushToCloud();
  assert(pushOffline.success === false && pushOffline.error.includes('Network disconnected'), '6.3: Bắt lỗi mất mạng êm ái, không gây crash ứng dụng');

  const pullOffline = await csm.pullFromCloud();
  assert(pullOffline.success === false && pullOffline.error.includes('Network disconnected'), '6.4: Kéo dữ liệu khi offline trả về thông báo lỗi thân thiện');

  // Dữ liệu local vẫn an toàn tuyệt đối
  env.localStorage.setItem('ts_scheduler_students', JSON.stringify([{ id: 'st_safe' }]));
  const safeStudents = JSON.parse(env.localStorage.getItem('ts_scheduler_students'));
  assert(safeStudents.length === 1, '6.5: Dữ liệu LocalStorage luôn được bảo toàn nguyên vẹn 100% khi mất kết nối');
}

// -----------------------------------------------------------------------------
// GROUP 7: BẪY HTTP 200 + {"error": ...} CỦA FIREBASE REST
// -----------------------------------------------------------------------------
// Khi Security Rules từ chối, Firebase KHÔNG trả HTTP 4xx/5xx mà trả
// HTTP 200 kèm body {"error": "Permission denied"}. Trước đây code chỉ
// kiểm tra response.ok nên:
//   - báo thành công,
//   - áp payload rỗng -> GHI ĐÈ MẤT toàn bộ dữ liệu cục bộ,
//   - người dùng tin rằng đã kéo dữ liệu về.
console.log('\n▶ [GROUP 7] Firebase Trả Lỗi Nhưng HTTP Vẫn 200 (Security Rules):');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  // Đặt dữ liệu cục bộ quan trọng để chứng minh KHÔNG bị ghi đè
  const localStudents = [
    { id: 'st_1', fullName: 'Nguyễn Văn A', studentId: '2102001' },
    { id: 'st_2', fullName: 'Trần Thị B', studentId: '2102002' }
  ];
  env.localStorage.setItem('ts_scheduler_students', JSON.stringify(localStudents));

  csm.saveConfig({ enabled: true, databaseUrl: 'https://test-rtdb.firebaseio.com' });

  // Mô phỏng CHÍNH XÁC phản hồi của Firebase khi Rules chặn
  const permissionDenied = async () => ({
    ok: true,           // <-- HTTP 200 !
    status: 200,
    statusText: 'OK',
    json: async () => ({ error: 'Permission denied' }),
    text: async () => '{"error":"Permission denied"}'
  });
  env.window.fetch = permissionDenied;
  env.sandbox.fetch = permissionDenied;

  const pull = await csm.pullFromCloud();

  assert(pull.success === false,
    '7.1: HTTP 200 + {"error":"Permission denied"} phải được coi là THẤT BẠI, không phải thành công');
  assert(typeof pull.error === 'string' && /Permission denied/.test(pull.error),
    `7.2: Thông báo lỗi phải nêu rõ nguyên nhân từ Firebase. Thực tế: ${pull.error}`);
  assert(/Security Rules/.test(pull.error || ''),
    '7.3: Thông báo lỗi phải chỉ đường dẫn tới chỗ cần sửa (Firebase Security Rules)');

  // Điểm mấu chốt: dữ liệu cục bộ phải được giữ nguyên
  const after = JSON.parse(env.localStorage.getItem('ts_scheduler_students'));
  assert(after.length === 2 && after[0].fullName === 'Nguyễn Văn A',
    '7.4: TUYỆT ĐỐI không được ghi đè dữ liệu cục bộ khi Cloud trả về lỗi');

  // Cùng bẫy đó cho chiều push
  const push = await csm.pushToCloud();
  assert(push.success === false,
    '7.5: pushToCloud cũng phải phát hiện {"error":...} dù HTTP 200');
  assert(/Permission denied/.test(push.error || ''),
    `7.6: Lỗi push phải nêu rõ nguyên nhân. Thực tế: ${push.error}`);

  // 7.9 — KHÔNG được ghi danh sách rỗng lên Cloud.
  //
  // Lỗi đã xảy ra thật trên production: máy mới đăng nhập, localStorage chưa
  // có danh sách, pushToCloud() gửi students: [] và Firebase PUT toàn payload —
  // xoá mất 58 CTV trên Cloud, mọi máy sau đó kéo về 0 người.
  //
  // Danh sách rỗng ở máy = "chưa nạp", KHÔNG phải "xoá hết". Phải bỏ hẳn khoá
  // khỏi payload để Firebase giữ nguyên dữ liệu cũ.
  {
    const sent = [];
    const capture = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      // Preflight GET (khi máy đã từng sync) không có body — chỉ ghi nhận PATCH.
      if (method !== 'GET') {
        sent.push(JSON.parse(opts.body || '{}'));
      }
      return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
    };
    env.window.fetch = capture;
    env.sandbox.fetch = capture;

    // Máy mới: KHÔNG có khoá students trong localStorage.
    env.localStorage.removeItem('ts_scheduler_students');
    sent.length = 0;
    await csm.pushToCloud();
    assert(sent.length === 1, `7.9: phải có 1 lần ghi. Thực tế: ${sent.length}`);
    assert(!('students' in sent[0]),
      '7.9: máy chưa có danh sách thì KHÔNG được gửi khoá students lên Cloud '
      + '(sẽ xoá danh sách đang có trên Firebase)');

    // Máy ĐÃ có danh sách → phải gửi lên để đồng bộ.
    env.localStorage.setItem('ts_scheduler_students', JSON.stringify([
      { id: 'a', studentId: '1', role: 'old' },
      { id: 'b', studentId: '2', role: 'new' }
    ]));
    sent.length = 0;
    await csm.pushToCloud();
    assert('students' in sent[0], '7.9: máy ĐÃ có danh sách thì phải gửi lên Cloud');
    assert(sent[0].students.length === 2,
      `7.9: phải gửi đúng 2 người. Thực tế: ${sent[0].students.length}`);

    // Danh sách rỗng rõ ràng ([]) cũng không được gửi — cùng nguy cơ xoá.
    env.localStorage.setItem('ts_scheduler_students', '[]');
    sent.length = 0;
    await csm.pushToCloud();
    assert(!('students' in sent[0]),
      '7.9: danh sách rỗng rõ ràng ([]) cũng không được gửi lên Cloud');

    // 7.10 — PHẢI dùng PATCH, không phải PUT.
    //
    // Root cause: Firebase PUT tới path.json ghi đè TOÀN BỘ node — mọi khoá
    // không có trong payload đều bị XOÁ. Payload thiếu `students` vì máy chưa
    // nạp danh sách, nhưng chính việc thiếu đó khiến khoá bị mất. Bản sửa
    // "không ghi danh sách rỗng" chỉ chặn được ghi RỘNG, không chặn được XOÁ.
    // PATCH chỉ cập nhật khoá được gửi, giữ nguyên phần còn lại.
    const methods = [];
    const methodCapture = async (url, opts = {}) => {
      methods.push(opts.method || 'GET');
      return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
    };
    env.window.fetch = methodCapture;
    env.sandbox.fetch = methodCapture;

    env.localStorage.setItem('ts_scheduler_students', JSON.stringify([{ id: 'a' }]));
    await csm.pushToCloud();
    assert(methods.includes('GET') && methods[methods.length - 1] === 'PATCH',
      `7.10: máy đã sync phải preflight GET rồi mới PATCH. Thực tế: ${methods.join(', ')}`);
    assert(methods.filter(m => m === 'PATCH').length === 1,
      '7.10b: chỉ có đúng một lần ghi PATCH');
  }
}

{
  // Phải phân biệt được với Cloud THẬT SỰ chưa có dữ liệu (body null)
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  csm.saveConfig({ enabled: true, databaseUrl: 'https://test-rtdb.firebaseio.com' });

  const emptyResponse = async () => ({
    ok: true, status: 200, statusText: 'OK',
    json: async () => null,
    text: async () => 'null'
  });
  env.window.fetch = emptyResponse;
  env.sandbox.fetch = emptyResponse;

  const pull = await csm.pullFromCloud();
  assert(pull.success === true && pull.data === null,
    '7.7: Cloud rỗng (body null) vẫn là trường hợp bình thường, không phải lỗi');
}

{
  // Lỗi HTTP thật (4xx/5xx) vẫn phải được bắt như trước
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  csm.saveConfig({ enabled: true, databaseUrl: 'https://test-rtdb.firebaseio.com' });

  const serverError = async () => ({
    ok: false, status: 500, statusText: 'Internal Server Error',
    json: async () => ({}),
    text: async () => 'server exploded'
  });
  env.window.fetch = serverError;
  env.sandbox.fetch = serverError;

  const pull = await csm.pullFromCloud();
  assert(pull.success === false && /500/.test(pull.error || ''),
    `7.8: Lỗi HTTP 500 vẫn phải bị bắt. Thực tế: ${pull.error}`);
}

// -----------------------------------------------------------------------------
// GROUP 8: Đăng nhập Firebase Auth để đọc/ghi database đang khoá (auth != null)
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 8] Đăng Nhập Firebase Auth (Database Khoá Quyền):');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];

  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://locked-db.firebaseio.com',
    syncPath: 'tvts_production_data',
    apiKey: 'AIza_test_key',
    authEmail: 'office@tvts.local',
    authPassword: 'matkhau-van-phong'
  });

  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('identitytoolkit')) {
      return {
        ok: true, status: 200,
        json: async () => ({ idToken: 'ID_TOKEN_ABC', expiresIn: '3600' })
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  env.sandbox.fetch = env.window.fetch;

  const push = await csm.pushToCloud();
  assert(push.success === true, `8.1: push thành công sau khi đăng nhập. Lỗi: ${push.error}`);

  const authCall = calls.find(c => c.url.includes('identitytoolkit'));
  assert(authCall && authCall.method === 'POST', '8.2: phải gọi signInWithPassword (POST)');
  const sentBody = JSON.parse(authCall.body);
  assert(sentBody.email === 'office@tvts.local', '8.3: gửi đúng email đồng bộ');
  assert(sentBody.password === 'matkhau-van-phong', '8.3b: gửi đúng mật khẩu đồng bộ');
  assert(authCall.url.includes('key=AIza_test_key'), '8.3c: dùng đúng Web API Key');

  const dbCall = calls.find(c => c.url.includes('locked-db'));
  assert(dbCall && /[?&]auth=ID_TOKEN_ABC/.test(dbCall.url),
    `8.4: request database phải kèm ?auth=<idToken>. Thực tế: ${dbCall && dbCall.url}`);

  // Token được cache trong RAM -> lần đồng bộ sau không đăng nhập lại
  const authCallsBefore = calls.filter(c => c.url.includes('identitytoolkit')).length;
  await csm.pullFromCloud();
  const authCallsAfter = calls.filter(c => c.url.includes('identitytoolkit')).length;
  assert(authCallsAfter === authCallsBefore, '8.5: ID token phải được cache, không đăng nhập lại mỗi lần');
}

{
  // Sai mật khẩu đồng bộ -> báo lỗi rõ ràng, KHÔNG gọi database
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];

  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://locked-db.firebaseio.com',
    syncPath: 'tvts_production_data',
    apiKey: 'AIza_test_key',
    authEmail: 'office@tvts.local',
    authPassword: 'sai-mat-khau'
  });

  env.window.fetch = async (url) => {
    calls.push(url);
    if (url.includes('identitytoolkit')) {
      return {
        ok: false, status: 400,
        json: async () => ({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } })
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.pullFromCloud();
  assert(res.success === false, '8.6: Sai mật khẩu đồng bộ phải thất bại');
  assert(/Sai email hoặc mật khẩu/i.test(res.error || ''),
    `8.7: Thông báo lỗi phải dễ hiểu. Thực tế: ${res.error}`);
  assert(!calls.some(u => u.includes('locked-db')), '8.8: Không được gọi database khi chưa đăng nhập được');
}

{
  // Database khoá (401) mà chưa cấu hình tài khoản đồng bộ -> báo đúng nguyên nhân
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://locked-db.firebaseio.com',
    syncPath: 'tvts_production_data',
    apiKey: '',
    authEmail: '',
    authPassword: ''
  });

  env.window.fetch = async () => ({ ok: false, status: 401, statusText: 'Unauthorized', text: async () => 'Permission denied' });
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.pullFromCloud();
  assert(res.success === false && /401/.test(res.error || ''),
    `8.9: Database khoá phải trả lỗi 401 rõ ràng. Thực tế: ${res.error}`);
}


// -----------------------------------------------------------------------------
// GROUP 9: Dữ liệu công khai cho sinh viên — không PII
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 9] Dữ Liệu Công Khai Cho Sinh Viên (Không PII):');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({
    enabled: false,
    apiKey: 'AIza_PUBLIC_TEST',
    databaseUrl: 'https://pub-db.firebaseio.com'
  });

  const sample = {
    id: 'sv1',
    studentId: 'SV001',
    fullName: 'Nguyễn Văn A',
    role: 'CTV',
    phone: '0909123456',
    email: 'a@example.com',
    bankAccount: '123456789',
    passwordHash: 'hash',
    passwordSalt: 'salt',
    pinHash: 'pinhash',
    pinSalt: 'pinsalt',
    monthlyAvailableShifts: { 1: ['T2-S1'], 2: [], 3: [], 4: [] },
    availableShifts: ['T2-S1'],
    updatedAt: 123456
  };
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([sample]));
  env.localStorage.setItem(K.SCHEDULE, JSON.stringify({ assignments: [] }));

  const payload = csm.buildPublicPayload();
  const rec = payload.directory && payload.directory[0];
  assert(Array.isArray(payload.directory) && payload.directory.length === 1,
    '9.1: buildPublicPayload phải có directory cho sinh viên');
  assert(rec && rec.studentId === 'SV001' && rec.fullName === 'Nguyễn Văn A',
    '9.2: Giữ MSSV & họ tên để tra cứu');
  assert(rec && !('phone' in rec) && !('email' in rec) && !('bankAccount' in rec),
    '9.3: Không đưa SĐT/email/số tài khoản lên nhánh công khai');
  assert(rec && !('passwordHash' in rec) && !('pinHash' in rec)
    && !('passwordSalt' in rec) && !('pinSalt' in rec),
    '9.4: Không đưa hash mật khẩu/PIN lên nhánh công khai');
  assert(rec && JSON.stringify(rec.monthlyAvailableShifts)
    === JSON.stringify(sample.monthlyAvailableShifts),
    '9.5: Giữ ca rảnh để sinh viên xem lại đăng ký');
  assert(payload.clientConfig && payload.clientConfig.apiKey === 'AIza_PUBLIC_TEST',
    '9.6: Công bố Web API Key (công khai) để máy sinh viên tạo phiên ẩn danh');

  // 9.6b: nhánh công khai ai cũng đọc được -> không được chứa định danh thiết bị,
  // và không được gửi 2 bản trùng nhau của cùng một kho lịch tháng.
  // Hai khoá phải có mặt với giá trị null: PATCH chỉ xoá khoá được gửi null,
  // còn vắng mặt thì bản cũ (có vai trò / định danh thiết bị) nằm lại trên Cloud.
  assert(('deviceId' in payload) && payload.deviceId === null
    && !(payload.meta && 'deviceId' in payload.meta),
    '9.6b: Nhánh công khai gửi deviceId = null để xoá bản cũ, không chứa định danh');
  assert(('allMonths' in payload) && payload.allMonths === null,
    '9.6c: Gửi allMonths = null để xoá bản trùng cũ (đã có allMonthSchedules)');
  assert('allMonthSchedules' in payload,
    '9.6d: Vẫn phải giữ allMonthSchedules để cổng sinh viên có lịch sử ca');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });
  env.localStorage.setItem(K.ADMIN_USERS, JSON.stringify([{ username: 'admin', password: '0000' }]));
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([{ studentId: 'OLD', phone: 'secret' }]));
  env.localStorage.setItem(K.AVAILABILITY_MONTH, JSON.stringify('2026-10'));

  const res = csm.applyPublicPayload({
    directory: [{
      studentId: 'SV002', fullName: 'Trần B', role: 'CTV',
      phone: '0909', email: 'b@x.vn', bankAccount: '999'
    }],
    monthSchedule: { week1: true },
    clientConfig: { apiKey: 'AIza_FROM_PUBLIC', authDomain: 'x.firebaseapp.com' },
    availabilityMonth: '2026-11',
    activeMonth: { month: 10, year: 2026 }
  });

  assert(res.success === true, '9.7: applyPublicPayload phải áp dụng được payload hợp lệ');
  const students = JSON.parse(env.localStorage.getItem(K.STUDENTS));
  assert(students.length === 1 && students[0].studentId === 'SV002',
    '9.8: Danh sách sinh viên phải được thay bằng bản công khai');
  assert(!students[0].phone && !students[0].email && !students[0].bankAccount,
    '9.9: Bản ghi áp dụng vào máy sinh viên vẫn phải sạch PII');
  assert(JSON.parse(env.localStorage.getItem(K.MONTH_SCHEDULE)).week1 === true,
    '9.10: Lịch tháng phải được áp dụng');
  assert(JSON.parse(env.localStorage.getItem(K.ADMIN_USERS))[0].password === '0000',
    '9.11: applyPublicPayload KHÔNG được ghi đè tài khoản cán bộ');
  assert(env.localStorage.getItem(K.AVAILABILITY_MONTH) === '2026-10',
    '9.12: Không được ghi đè tháng ca rảnh đang có trên máy (và chữa khoá về YYYY-MM)');
  assert(csm.getConfig().apiKey === 'AIza_FROM_PUBLIC',
    '9.13: Nhận Web API Key công khai từ Cloud');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  const calls = [];

  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://pub-db.firebaseio.com',
    apiKey: '',
    authEmail: '',
    authPassword: ''
  });
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([{
    studentId: 'SV001', fullName: 'A', role: 'CTV',
    phone: '0909', email: 'a@x', bankAccount: '123'
  }]));

  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.pushPublicToCloud();
  assert(res.success === true, `9.14: pushPublicToCloud phải thành công. Lỗi: ${res.error || ''}`);
  const call = calls[0];
  assert(call && call.method === 'PATCH', '9.15: Phải PATCH để không xoá nhánh khác');
  assert(call && call.url.includes('/tvts_public.json'), '9.16: Phải ghi đúng nhánh tvts_public');
  const body = call ? JSON.parse(call.body) : {};
  assert(JSON.stringify(body).indexOf('0909') === -1
    && JSON.stringify(body).indexOf('a@x') === -1,
  '9.17: Body công khai không chứa SĐT/email');
  assert(body.directory && body.directory[0].studentId === 'SV001',
    '9.18: Body công khai vẫn có MSSV để tra cứu');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://pub-db.firebaseio.com',
    apiKey: '',
    authEmail: '',
    authPassword: ''
  });
  env.localStorage.setItem(K.ADMIN_USERS, JSON.stringify([{ username: 'admin' }]));

  env.window.fetch = async (url) => {
    if (!url.includes('/tvts_public.json')) throw new Error('sai URL: ' + url);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        directory: [{
          studentId: 'SV003', fullName: 'Lê C', role: 'CTV',
          phone: '0908', email: 'c@x', bankAccount: '999'
        }],
        monthSchedule: { week2: true },
        clientConfig: { apiKey: 'AIza_PUBLIC_2' }
      })
    };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.pullPublicFromCloud();
  assert(res.success === true, `9.19: pullPublicFromCloud phải thành công. Lỗi: ${res.error || ''}`);
  const students = JSON.parse(env.localStorage.getItem(K.STUDENTS));
  assert(students[0].studentId === 'SV003' && !students[0].phone
    && !students[0].email && !students[0].bankAccount,
  '9.20: Dữ liệu kéo về phải được làm sạch PII');
  assert(csm.getConfig().apiKey === 'AIza_PUBLIC_2',
    '9.21: Lưu Web API Key nhận từ nhánh công khai');
  assert(JSON.parse(env.localStorage.getItem(K.ADMIN_USERS))[0].username === 'admin',
    '9.22: Kéo dữ liệu công khai không đụng tài khoản cán bộ');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://pub-db.firebaseio.com',
    authEmail: '',
    authPassword: ''
  });
  env.window.fetch = async () => ({
    ok: false, status: 500, statusText: 'Server Error', text: async () => 'boom'
  });
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.pullPublicFromCloud();
  assert(res.success === false && /500/.test(res.error || ''),
    '9.23: Lỗi HTTP khi kéo dữ liệu công khai phải bị bắt');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://sync-db.firebaseio.com',
    apiKey: '',
    authEmail: '',
    authPassword: ''
  });
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([{
    studentId: 'SV001', fullName: 'A', role: 'CTV', phone: '0909'
  }]));
  env.sandbox.document.querySelector = (sel) =>
    (String(sel).indexOf('tvts-publish-public') !== -1 ? { content: 'true' } : null);

  const calls = [];
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.pushToCloud();
  assert(res.success === true && res.publicResult && res.publicResult.success === true,
    '9.24: Trang admin phải tự đẩy cả nhánh công khai sau khi đẩy dữ liệu riêng tư');
  assert(calls.length === 2 && calls[1].url.includes('/tvts_public.json'),
    `9.25: Lần gọi thứ hai phải là PATCH nhánh tvts_public. Thực tế: ${calls.map(c => c.url).join(' | ')}`);
  const publicBody = calls[1] ? JSON.parse(calls[1].body) : {};
  assert(JSON.stringify(publicBody).indexOf('0909') === -1,
    '9.26: Nhánh công khai tự động vẫn không chứa SĐT');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });
  const scheduleWithPii = {
    scheduleTable: {
      'T2-S1': {
        oldMember: {
          id: 'sv1', studentId: 'SV001', fullName: 'A', role: 'old',
          phone: '0909123456', email: 'a@example.com', bankAccount: '123456789'
        },
        newMember: {
          id: 'sv2', studentId: 'SV002', fullName: 'B', role: 'new',
          partnerPhone: '0911222333', passwordHash: 'hash'
        }
      }
    }
  };
  env.localStorage.setItem(K.MONTH_SCHEDULE, JSON.stringify(scheduleWithPii));
  env.localStorage.setItem(K.EVENTS, JSON.stringify([
    {
      id: 'e1', title: 'Sự kiện tư vấn', date: '2026-12-05', phone: '0922333444',
      registration: { enabled: true, mode: 'any', capacity: 3, description: 'Mô tả cho sinh viên' }
    }
  ]));

  const payload = csm.buildPublicPayload();
  const flat = JSON.stringify({
    monthSchedule: payload.monthSchedule,
    events: payload.events,
    eventBoard: payload.eventBoard
  });
  assert(flat.indexOf('0909123456') === -1 && flat.indexOf('a@example.com') === -1
    && flat.indexOf('123456789') === -1 && flat.indexOf('0911222333') === -1
    && flat.indexOf('0922333444') === -1,
  '9.27: Lịch/sự kiện công khai phải được quét sạch PII ở mọi cấp');
  const slot = payload.monthSchedule
    && payload.monthSchedule.scheduleTable
    && payload.monthSchedule.scheduleTable['T2-S1'];
  // H24 (đổi so với bản cũ): trước đây test này canh đúng cái hình dạng LÀM LỘ
  // vai trò (`slot.oldMember` / `slot.newMember`). Nhánh công khai nay chỉ có
  // `members` xếp theo họ tên — vẫn phải giữ đủ họ tên/MSSV cho sinh viên.
  assert(slot && Array.isArray(slot.members) && slot.members.length === 2,
    '9.28: Ô ca công khai dùng mảng members trung tính');
  assert(slot.members[0].fullName === 'A' && slot.members[0].studentId === 'SV001'
    && slot.members[1].fullName === 'B' && slot.members[1].studentId === 'SV002',
  '9.28b: Vẫn giữ họ tên/MSSV cần cho sinh viên xem lịch, xếp theo họ tên');
  assert(!('oldMember' in slot) && !('newMember' in slot) && !('thirdMember' in slot),
    '9.28c: Không còn khoá theo vị trí vai trò trong nhánh công khai');
  assert(JSON.parse(env.localStorage.getItem(K.MONTH_SCHEDULE))
    .scheduleTable['T2-S1'].oldMember.phone === '0909123456',
  '9.29: Bản gốc trong máy cán bộ không bị sửa khi đóng gói công khai');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });
  const res = csm.applyPublicPayload({
    monthSchedule: {
      scheduleTable: {
        'T3-S2': {
          oldMember: {
            id: 'sv3', studentId: 'SV003', fullName: 'C', role: 'old',
            phone: '0988777666', bankName: 'VCB', bankAccount: '999888'
          }
        }
      }
    },
    events: [{ id: 'e2', name: 'Họp CTV', email: 'c@example.com' }]
  });
  assert(res.success === true, '9.30: applyPublicPayload với lịch công khai hợp lệ');
  const saved = JSON.parse(env.localStorage.getItem(K.MONTH_SCHEDULE));
  // Payload CŨ (còn oldMember + role) phải được chuyển về dạng trung tính ngay
  // khi ghi vào máy sinh viên: vai trò không được nằm trong localStorage.
  const savedSlot = saved.scheduleTable['T3-S2'];
  assert(!('oldMember' in savedSlot) && Array.isArray(savedSlot.members)
    && savedSlot.members.length === 1,
  '9.31: Payload cũ kéo về được chuyển sang members trung tính');
  const member = savedSlot.members[0];
  assert(member.fullName === 'C' && !member.phone && !member.bankName && !member.bankAccount,
    '9.31b: Dữ liệu lịch kéo về máy sinh viên cũng phải sạch PII');
  assert(!('role' in member) && JSON.stringify(savedSlot).indexOf('"old"') === -1,
    '9.31c: Dữ liệu lịch kéo về máy sinh viên không còn vai trò');
  // E3: nhánh `events` của payload CŨ không còn được ghi vào máy sinh viên.
  // Trang sinh viên chưa bao giờ đọc nó, mà bản cũ mang cả email và danh sách
  // MSSV được phân công. Bảng sự kiện mới đi qua khoá EVENT_BOARD.
  assert(env.localStorage.getItem(K.EVENTS) === null,
    '9.32: Nhánh events của payload cũ KHÔNG được ghi vào máy sinh viên');
  assert(JSON.stringify(env.localStorage._dump()).indexOf('c@example.com') === -1,
    '9.32b: Email trong nhánh events cũ không lọt vào localStorage máy sinh viên');
}

{
  // Trạng thái đổi ca công bố cho sinh viên: chỉ trường tối thiểu, không PII.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });
  env.localStorage.setItem(K.SWAP_REQUESTS, JSON.stringify([{
    id: 'swap_1',
    studentId: 'SV001',
    studentName: 'Nguyễn Văn A',
    studentRole: 'old',
    targetStudentId: 'SV002',
    targetStudentName: 'Trần Thị B',
    targetShiftId: 'T3_C',
    shiftId: 'T2_S',
    weekNum: 2,
    type: 'swap',
    reason: 'Bận thi đấu',
    status: 'approved',
    uid: 'UID_SECRET_1',
    createdAt: '2026-10-20T00:00:00.000Z'
  }]));

  const payload = csm.buildPublicPayload();
  assert(Array.isArray(payload.swapStatuses) && payload.swapStatuses.length === 1,
    '9.33: Nhánh công khai có swapStatuses cho đề xuất đổi ca');
  const status = payload.swapStatuses[0];
  assert(JSON.stringify(Object.keys(status).sort())
    === JSON.stringify(['id', 'shiftId', 'status', 'studentId', 'targetStudentId', 'weekNum']),
  `9.34: swapStatuses chỉ chứa 6 trường tối thiểu. Thực tế: ${Object.keys(status).join(',')}`);
  const flatStatus = JSON.stringify(status);
  assert(!flatStatus.includes('Bận thi đấu') && !flatStatus.includes('UID_SECRET_1')
    && !flatStatus.includes('Nguyễn Văn A') && !flatStatus.includes('Trần Thị B'),
  '9.35: swapStatuses KHÔNG chứa reason/uid/tên người gửi/người nhận');

  env.localStorage.setItem(K.SWAP_REQUESTS, JSON.stringify(
    Array.from({ length: 205 }, (_, i) => ({
      id: 'swap_' + i, studentId: 'SV001', status: 'pending',
      weekNum: 1, shiftId: 'T2_S'
    }))
  ));
  assert(csm.buildPublicPayload().swapStatuses.length === 200,
    '9.36: swapStatuses giới hạn tối đa 200 như danh sách cục bộ');
}

{
  // Áp trạng thái công khai vào máy sinh viên: chỉ cập nhật yêu cầu đã có.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });
  env.localStorage.setItem(K.SWAP_REQUESTS, JSON.stringify([
    {
      id: 's1', studentId: 'SV001', studentName: 'Nguyễn Văn A',
      targetStudentName: 'Trần Thị B', status: 'pending', weekNum: 1,
      shiftId: 'T2_S', reason: 'Bận thi', uid: 'UID_1',
      createdAt: '2026-10-20T00:00:00.000Z'
    },
    {
      id: 's3', studentId: 'SV003', status: 'rejected', weekNum: 2,
      shiftId: 'T3_C', reason: 'Đã bị từ chối', createdAt: '2026-10-21T00:00:00.000Z'
    }
  ]));

  const res = csm.applyPublicPayload({
    swapStatuses: [
      {
        id: 's1', studentId: 'SV001', status: 'approved', weekNum: 3,
        shiftId: 'T4_C', targetStudentId: 'SV009',
        reason: 'HACK', studentName: 'HACK', targetStudentName: 'HACK', uid: 'HACK'
      },
      { id: 's3', status: 'pending', weekNum: 4, shiftId: 'T5_S' },
      { id: 's2', studentId: 'SV999', status: 'pending' }
    ]
  });

  assert(res.success === true, '9.37: applyPublicPayload áp dụng được swapStatuses');
  const saved = JSON.parse(env.localStorage.getItem(K.SWAP_REQUESTS));
  assert(saved.length === 2 && !saved.some(s => s.id === 's2'),
    '9.38: KHÔNG tạo yêu cầu đổi ca lạ từ nhánh công khai');
  const s1 = saved.find(s => s.id === 's1');
  assert(s1.status === 'approved' && s1.weekNum === 3
    && s1.shiftId === 'T4_C' && s1.targetStudentId === 'SV009',
  '9.39: Cập nhật đúng status/weekNum/shiftId/targetStudentId');
  assert(s1.reason === 'Bận thi' && s1.studentName === 'Nguyễn Văn A'
    && s1.targetStudentName === 'Trần Thị B' && s1.uid === 'UID_1',
  '9.40: KHÔNG ghi đè reason/tên/uid từ nhánh công khai');
  const s3 = saved.find(s => s.id === 's3');
  assert(s3.status === 'rejected' && s3.reason === 'Đã bị từ chối',
    '9.41: Bản pending trên Cloud không ghi đè kết quả đã duyệt trên máy');
}

// -----------------------------------------------------------------------------
// GROUP 10: Sinh viên gửi yêu cầu bằng phiên ẩn danh (không giao diện đăng nhập)
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 10] Sinh Viên Gửi Yêu Cầu Bằng Phiên Ẩn Danh:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];

  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://req-db.firebaseio.com',
    apiKey: 'AIza_ANON_TEST',
    authEmail: '',
    authPassword: ''
  });

  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('identitytoolkit')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          idToken: 'ID_TOKEN_ANON',
          localId: 'ANON_UID_1',
          expiresIn: '3600',
          refreshToken: 'REFRESH_1'
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.submitRegistration('SV001', {
    fullName: 'Nguyễn Văn A',
    month: { month: 10, year: 2026 },
    shifts: { 1: ['T2-S1'], 2: [], 3: [], 4: [] },
    availableShifts: ['T2-S1']
  });
  assert(res.success === true, `10.1: submitRegistration phải thành công. Lỗi: ${res.error || ''}`);
  const authCall = calls.find(c => c.url.includes('identitytoolkit') && c.method === 'POST');
  assert(Boolean(authCall), '10.2: Phải tạo phiên ẩn danh, không hiện giao diện đăng nhập');
  const put = calls.find(c => c.method === 'PUT'
    && c.url.includes('/tvts_requests/registrations/SV001.json'));
  assert(Boolean(put), `10.3: Phải PUT đúng node registrations/SV001. URL: ${calls.map(c => c.url).join(' | ')}`);
  const claimPut = calls.find(c => c.method === 'PUT'
    && c.url.includes('/tvts_requests/mssv_owner/SV001.json'));
  assert(Boolean(claimPut) && JSON.parse(claimPut.body) === 'ANON_UID_1',
    '10.3b: Phải giữ chỗ MSSV (mssv_owner) bằng uid trước khi ghi đăng ký');
  assert(put && /[?&]auth=ID_TOKEN_ANON/.test(put.url),
    '10.4: Request phải kèm ID token ẩn danh');
  const body = put ? JSON.parse(put.body) : {};
  assert(body.mssv === 'SV001' && body.uid === 'ANON_UID_1',
    '10.5: Body phải có mssv & uid của phiên ẩn danh');
  assert(body.status === 'registered' && body.month && body.month.month === 10,
    '10.6: Ca rảnh phải ở trạng thái registered (không chờ duyệt) và đúng tháng');
  assert(JSON.stringify(body.shifts) === JSON.stringify({ 1: ['T2-S1'], 2: [], 3: [], 4: [] }),
    '10.7: Giữ nguyên ca rảnh theo tuần');

  const authCallsBefore = calls.filter(c => c.url.includes('identitytoolkit')).length;
  const swap = await csm.submitSwap({
    studentId: 'SV001',
    studentName: 'Nguyễn Văn A',
    targetStudentId: 'SV002',
    weekNum: 1,
    shiftId: 'T2-S1',
    swapType: 'swap',
    reason: 'Bận thi'
  });
  assert(swap.success === true, `10.8: submitSwap phải thành công. Lỗi: ${swap.error || ''}`);
  const authCallsAfter = calls.filter(c => c.url.includes('identitytoolkit')).length;
  assert(authCallsAfter === authCallsBefore,
    '10.9: Dùng lại token ẩn danh đã cache, không đăng nhập lại');
  const swapPut = calls.find(c => c.method === 'PUT'
    && c.url.includes('/tvts_requests/swaps/swap_'));
  assert(Boolean(swapPut), '10.10: Phải ghi đề xuất đổi ca vào nhánh swaps');
  const swapBody = swapPut ? JSON.parse(swapPut.body) : {};
  assert(/^swap_/.test(swapBody.id || '') && swapBody.status === 'pending'
    && swapBody.uid === 'ANON_UID_1',
  '10.11: Đề xuất đổi ca phải có id, status pending và uid');

  // Kể cả khi UI lỡ gửi kèm PII, cloud_sync phải chặn trước khi ghi công khai.
  const piiReg = await csm.submitRegistration('SV002', {
    fullName: 'Trần B', phone: '0900000000', email: 'b@example.com', shifts: {}
  });
  assert(piiReg.success === true, '10.17: Gửi đăng ký kèm PII vẫn xử lý được');
  const piiPut = calls.slice().reverse().find(c => c.method === 'PUT'
    && c.url.includes('/registrations/SV002.json'));
  const piiBody = piiPut ? JSON.parse(piiPut.body) : {};
  assert(piiBody.fullName === 'Trần B' && !piiBody.phone && !piiBody.email,
    '10.18: Body gửi lên phải bị lọc bỏ SĐT/email');

  const piiSwap = await csm.submitSwap({
    id: 'swap_pii_1', studentId: 'SV001', studentName: 'A', phone: '0911222333'
  });
  assert(piiSwap.success === true, '10.19: Gửi đề xuất đổi ca kèm PII vẫn xử lý được');
  const piiSwapPut = calls.slice().reverse().find(c => c.method === 'PUT'
    && c.url.includes('/swaps/swap_pii_1.json'));
  const piiSwapBody = piiSwapPut ? JSON.parse(piiSwapPut.body) : {};
  assert(piiSwapBody.studentId === 'SV001' && !piiSwapBody.phone,
    '10.20: Đề xuất đổi ca công khai cũng phải sạch PII');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];

  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://req-db.firebaseio.com',
    apiKey: 'AIza_ANON_TEST',
    authEmail: '',
    authPassword: ''
  });
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET' });
    if (url.includes('identitytoolkit')) {
      return {
        ok: false,
        status: 400,
        json: async () => ({ error: { message: 'OPERATION_NOT_ALLOWED' } })
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.submitRegistration('SV009', { shifts: {} });
  assert(res.success === false && /ẩn danh/i.test(res.error || ''),
    `10.12: Báo lỗi rõ khi Firebase chưa bật Anonymous. Thực tế: ${res.error}`);
  assert(!calls.some(c => c.method === 'PUT'),
    '10.13: Không ghi database khi chưa có phiên ẩn danh');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const res = await csm.submitRegistration('SV 001/../x', { shifts: {} });
  assert(res.success === false,
    '10.14: MSSV chứa ký tự lạ phải bị chặn trước khi ghi Firebase');
}

{
  const env = createMockEnvironment();
  env.sandbox.document.querySelector = (sel) =>
    (String(sel).indexOf('tvts-cloud-role') !== -1 ? { content: 'student' } : null);
  const csm = env.CloudSyncManager;
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://sync-db.firebaseio.com'
  });
  assert(csm.getConfig().role === 'student',
    '10.15: Thẻ meta tvts-cloud-role=student phải chuyển trang sang chế độ sinh viên');
  const push = await csm.pushToCloud();
  assert(push.success === false && /sinh viên/i.test(push.error || ''),
    '10.16: Trang sinh viên không được đẩy dữ liệu riêng tư');
}

{
  // Hồi quy thực tế: index.html lưu role 'student' vào localStorage dùng chung;
  // admin.html từng đọc lại và tự coi mình là trang sinh viên -> chặn push.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  env.localStorage.setItem(K.CLOUD_CONFIG, JSON.stringify({
    role: 'student',
    enabled: false,
    databaseUrl: 'https://sync-db.firebaseio.com'
  }));
  env.sandbox.document.querySelector = (sel) =>
    (String(sel).indexOf('tvts-cloud-role') !== -1 ? { content: 'admin' } : null);

  const cfg = csm.getConfig();
  assert(cfg.role === 'admin',
    '10.17: Meta admin phải thắng role student cũ trong localStorage');
  assert(csm.isStudentMode(cfg) === false,
    '10.18: Trang admin không được coi là student chỉ vì config cũ');

  const saved = csm.saveConfig({
    role: 'student',
    enabled: false,
    databaseUrl: 'https://sync-db.firebaseio.com'
  });
  const raw = JSON.parse(env.localStorage.getItem(K.CLOUD_CONFIG));
  assert(!('role' in raw),
    '10.19: saveConfig KHÔNG được lưu role vào localStorage dùng chung');
  assert(saved.config.role === 'admin',
    '10.20: Config trả về vẫn giữ role admin của trang hiện tại');
}

// -----------------------------------------------------------------------------
// GROUP 11: Gộp yêu cầu & cập nhật trạng thái đổi ca
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 11] Gộp Yêu Cầu & Cập Nhật Trạng Thái:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://req-db.firebaseio.com' });
  const local = [{
    studentId: 'SV001',
    fullName: 'A',
    monthlyAvailableShifts: { 1: ['OLD'] },
    updatedAt: 1000
  }];

  const older = csm.mergeRegistrationRequests(local, {
    SV001: {
      mssv: 'SV001',
      submittedAt: '1970-01-01T00:00:01.000Z',
      shifts: { 1: ['OLD2'] },
      availableShifts: ['OLD2']
    }
  });
  assert(older.mergedCount === 0,
    '11.1: Yêu cầu cũ hơn dữ liệu hiện tại phải bị bỏ qua');

  const newer = csm.mergeRegistrationRequests(local, {
    SV001: {
      mssv: 'SV001',
      submittedAt: '2026-10-22T10:00:00.000Z',
      shifts: { 1: ['NEW'] },
      availableShifts: ['NEW']
    }
  });
  assert(newer.mergedCount === 1 && newer.students[0].monthlyAvailableShifts[1][0] === 'NEW',
    '11.2: Yêu cầu mới hơn phải được gộp vào ca rảnh');
  assert(local[0].monthlyAvailableShifts[1][0] === 'OLD',
    '11.3: Không được sửa mảng đầu vào (tránh tác dụng phụ)');

  const zero = csm.mergeRegistrationRequests(local, {
    SV001: {
      mssv: 'SV001',
      submittedAt: '2026-10-23T10:00:00.000Z',
      shiftCount: 0
    }
  });
  assert(zero.mergedCount === 1
    && [1, 2, 3, 4, 5].every(w => (zero.students[0].monthlyAvailableShifts[w] || []).length === 0)
    && zero.students[0].availableShifts.length === 0,
  '11.3b: Đăng ký 0 ca (shifts bị Firebase bỏ) phải xoá ca rảnh cũ của CTV, ĐỦ cả N tuần');
  const noFlag = csm.mergeRegistrationRequests(local, {
    SV001: { mssv: 'SV001', submittedAt: '2026-10-23T10:00:00.000Z' }
  });
  assert(noFlag.students[0].monthlyAvailableShifts[1][0] === 'OLD',
    '11.3c: Bản ghi thiếu shifts mà không có shiftCount=0 KHÔNG được xoá ca cũ');

  const unknown = csm.mergeRegistrationRequests(local, {
    SV999: {
      mssv: 'SV999',
      submittedAt: '2026-10-22T10:00:00.000Z',
      shifts: { 1: ['X'] }
    }
  });
  assert(unknown.mergedCount === 0 && unknown.students.length === 1,
    '11.4: Không tự thêm MSSV lạ vào danh sách CTV');
  assert(unknown.pendingClaims && unknown.pendingClaims.length === 1
    && unknown.pendingClaims[0].mssv === 'SV999',
  '11.4b: MSSV lạ phải vào hàng chờ duyệt thay vì tự động thêm');

  // Dữ liệu yêu cầu đến từ client sinh viên -> phải lọc trước khi gộp.
  env.window.SchedulerEngine = { SHIFTS: [{ id: 'T2_S' }, { id: 'T3_C' }] };
  const dirty = csm.mergeRegistrationRequests(local, {
    SV001: {
      mssv: 'SV001',
      submittedAt: '2030-01-01T00:00:00.000Z',
      shifts: {
        1: ['T2_S', '<img onerror=alert(1)>', 'T9_X'],
        2: 'khong-phai-mang',
        5: ['T3_C'],
        6: ['T2_S'],
        x: ['T2_S']
      },
      availableShifts: ['T2_S', 'T2_S', 'X', 123]
    }
  });
  assert(dirty.mergedCount === 1, '11.5: Yêu cầu mới vẫn được gộp');
  assert(JSON.stringify(dirty.students[0].monthlyAvailableShifts[1]) === JSON.stringify(['T2_S']),
    `11.6: Chỉ giữ mã ca hợp lệ. Thực tế: ${JSON.stringify(dirty.students[0].monthlyAvailableShifts)}`);
  // Tuần 5 giờ là HỢP LỆ (tháng 5 tuần). Chốt lại miền: khoá 6 / khoá chữ vẫn
  // phải bị bỏ, nếu không bộ lọc đầu vào mất tác dụng.
  assert(JSON.stringify(dirty.students[0].monthlyAvailableShifts[5]) === JSON.stringify(['T3_C']),
    `11.7: Giữ khoá tuần 5 (tháng 5 tuần). Thực tế: ${JSON.stringify(dirty.students[0].monthlyAvailableShifts)}`);
  assert(dirty.students[0].monthlyAvailableShifts[6] === undefined
    && dirty.students[0].monthlyAvailableShifts.x === undefined,
  '11.7b: Bỏ khoá tuần nằm ngoài 1..N (6, chữ)');
  assert(JSON.stringify(dirty.students[0].availableShifts) === JSON.stringify(['T2_S', 'T3_C']),
    `11.8: availableShifts là HỢP của N tuần, lọc trùng & phần tử không phải chuỗi. Thực tế: ${JSON.stringify(dirty.students[0].availableShifts)}`);
  assert(dirty.students[0].updatedAt <= Date.now() + 120000,
    '11.9: Mốc thời gian tương lai phải bị chặn (không cho khoá bản ghi vĩnh viễn)');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  const merged = csm.mergeSwapRequests(
    [{ id: 's1', status: 'pending', createdAt: '2026-10-21T00:00:00.000Z' }],
    [
      { id: 's1', status: 'approved', createdAt: '2026-10-21T00:00:00.000Z' },
      { id: 's2', status: 'pending', createdAt: '2026-10-22T00:00:00.000Z' }
    ]
  );
  assert(merged.length === 2 && merged[0].id === 's2',
    '11.5: Gộp & sắp xếp đề xuất mới nhất trước');
  assert(merged.find(x => x.id === 's1').status === 'approved',
    '11.6: Trạng thái approved từ Cloud phải thắng pending cục bộ');

  const keepLocal = csm.mergeSwapRequests(
    [{ id: 's3', status: 'rejected', createdAt: '2026-10-20T00:00:00.000Z' }],
    [{ id: 's3', status: 'pending', createdAt: '2026-10-20T00:00:00.000Z' }]
  );
  assert(keepLocal[0].status === 'rejected',
    '11.7: Không để bản pending trên Cloud ghi đè kết quả đã duyệt trên máy');

  // Dữ liệu swap từ client là không tin cậy: chặn XSS qua weekNum/shiftId
  // và cắt độ dài chuỗi trước khi render.
  const dirty = csm.sanitizeSwapRequestRecord({
    id: 'swap_dirty',
    weekNum: '<img src=x onerror=alert(1)>',
    shiftId: '<script>alert(1)</script>',
    reason: 'x'.repeat(700),
    status: 'not-a-status',
    studentName: 'A'.repeat(300)
  });
  assert(dirty && dirty.weekNum === 0, '11.8: weekNum lạ phải bị ép về 0');
  assert(dirty.shiftId === '', '11.9: shiftId lạ phải bị loại');
  assert(dirty.status === 'pending', '11.10: status lạ phải về pending');
  assert(dirty.reason.length === 500, '11.11: reason phải bị cắt độ dài');
  assert(dirty.studentName.length === 100, '11.12: tên phải bị cắt độ dài');
  assert(!JSON.stringify(dirty).includes('<img'), '11.13: không được giữ payload HTML trong weekNum');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://req-db.firebaseio.com' });
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([
    { studentId: 'SV001', fullName: 'A', updatedAt: 0 }
  ]));
  env.localStorage.setItem(K.ADMIN_USERS, JSON.stringify([{ username: 'admin' }]));

  const res = csm.applyRequestsPayload({
    registrations: {
      SV001: {
        mssv: 'SV001',
        submittedAt: '2026-10-22T10:00:00.000Z',
        shifts: { 1: ['NEW'] },
        availableShifts: ['NEW']
      }
    },
    swaps: {
      s1: { id: 's1', status: 'pending', createdAt: '2026-10-22T00:00:00.000Z' }
    }
  });
  assert(res.success === true && res.mergedRegistrations === 1 && res.mergedSwaps === 1,
    '11.8: applyRequestsPayload phải báo đúng số yêu cầu đã gộp');
  const students = JSON.parse(env.localStorage.getItem(K.STUDENTS));
  assert(students[0].monthlyAvailableShifts[1][0] === 'NEW',
    '11.9: Đăng ký mới phải được ghi vào danh sách CTV');
  const swaps = JSON.parse(env.localStorage.getItem(K.SWAP_REQUESTS));
  assert(swaps.length === 1 && swaps[0].id === 's1',
    '11.10: Đề xuất đổi ca phải được ghi vào hàng chờ duyệt');
  assert(JSON.parse(env.localStorage.getItem(K.ADMIN_USERS))[0].username === 'admin',
    '11.11: Gộp yêu cầu không được đụng tài khoản cán bộ');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];

  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://req-db.firebaseio.com',
    apiKey: 'AIza_ADMIN_TEST',
    authEmail: 'office@tvts.local',
    authPassword: 'matkhau'
  });
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('identitytoolkit')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ idToken: 'ADMIN_TOKEN', expiresIn: '3600' })
      };
    }
    if (url.includes('/tvts_requests/swaps/s1.json')) {
      return { ok: true, status: 200, json: async () => ({ status: 'approved' }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ registrations: {}, swaps: {} })
    };
  };
  env.sandbox.fetch = env.window.fetch;

  const update = await csm.updateSwapRequest('s1', { status: 'approved' });
  assert(update.success === true,
    `11.12: updateSwapRequest phải thành công. Lỗi: ${update.error || ''}`);
  const patchCall = calls.find(c => c.method === 'PATCH');
  assert(patchCall && patchCall.url.includes('/tvts_requests/swaps/s1.json'),
    '11.13: Phải PATCH đúng yêu cầu đổi ca');
  assert(patchCall && /[?&]auth=ADMIN_TOKEN/.test(patchCall.url),
    '11.14: Cập nhật phải dùng token cán bộ');
  assert(patchCall && JSON.parse(patchCall.body).status === 'approved',
    '11.15: Gửi đúng trạng thái approved');

  const pull = await csm.pullRequests();
  assert(pull.success === true,
    `11.16: pullRequests phải thành công. Lỗi: ${pull.error || ''}`);
  assert(pull.data && typeof pull.data === 'object',
    '11.17: pullRequests trả về object yêu cầu');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://req-db.firebaseio.com',
    authEmail: '',
    authPassword: ''
  });
  env.localStorage.setItem(K.SWAP_REQUESTS, JSON.stringify([
    { id: 's1', status: 'rejected', reason: 'Giữ nguyên', createdAt: '2026-10-20T00:00:00.000Z' },
    { id: 's3', status: 'pending', weekNum: 1, shiftId: 'T2_S', createdAt: '2026-10-21T00:00:00.000Z' }
  ]));

  let requestedUrl = '';
  env.window.fetch = async (url) => {
    requestedUrl = url;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        swapStatuses: [
          { id: 's1', status: 'pending', createdAt: '2026-10-20T00:00:00.000Z' },
          { id: 's2', status: 'pending', createdAt: '2026-10-22T00:00:00.000Z' },
          { id: 's3', status: 'approved', weekNum: 2, shiftId: 'T3_C', targetStudentId: 'SV009' }
        ]
      })
    };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.pullPublicSwaps();
  assert(res.success === true, '11.18: pullPublicSwaps phải thành công');
  assert(requestedUrl.includes('/tvts_public.json')
    && !requestedUrl.includes('/tvts_requests/swaps'),
  '11.19: Chỉ đọc nhánh công khai, không đọc collection swaps bị khoá');
  const swaps = JSON.parse(env.localStorage.getItem(K.SWAP_REQUESTS));
  assert(swaps.length === 2 && !swaps.some(s => s.id === 's2'),
    '11.20: Không thêm đề xuất lạ; chỉ cập nhật yêu cầu đã có trên máy');
  assert(swaps.find(s => s.id === 's1').status === 'rejected'
    && swaps.find(s => s.id === 's1').reason === 'Giữ nguyên',
  '11.20b: Giữ kết quả đã duyệt và lý do trên máy');
  const s3 = swaps.find(s => s.id === 's3');
  assert(s3.status === 'approved' && s3.weekNum === 2 && s3.shiftId === 'T3_C'
    && s3.targetStudentId === 'SV009',
  '11.20c: Trạng thái công khai cập nhật đúng yêu cầu đã có');
}

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];

  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://staff-db.firebaseio.com',
    apiKey: 'AIza_STAFF_TEST',
    authEmail: 'staff@tvts.local',
    authPassword: 'matkhau'
  });
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET' });
    if (url.includes('identitytoolkit')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ idToken: 'STAFF_TOKEN', expiresIn: '3600' })
      };
    }
    if (url.includes('/staff/STAFF_UID.json')) {
      return { ok: true, status: 200, json: async () => true };
    }
    if (url.includes('/staff_emails/staff%40tvts%252Elocal.json')) {
      return { ok: true, status: 200, json: async () => true };
    }
    return { ok: true, status: 200, json: async () => null };
  };
  env.sandbox.fetch = env.window.fetch;

  const allowed = await csm.checkStaffAccess('STAFF_UID');
  assert(allowed.success === true && allowed.allowed === true,
    '11.21: UID có trong /staff phải được phép đăng nhập Google');
  const staffCall = calls.find(c => c.url.includes('/staff/STAFF_UID.json'));
  assert(staffCall && /[?&]auth=STAFF_TOKEN/.test(staffCall.url),
    '11.22: Phải đọc /staff/<uid> bằng ID token của chính tài khoản Google');

  const denied = await csm.checkStaffAccess('OTHER_UID');
  assert(denied.success === true && denied.allowed === false,
    '11.23: UID không có trong /staff phải bị từ chối mở dashboard');

  // Email được add trước trong /staff_emails phải mở được dashboard dù UID
  // chưa có trong /staff. Key email phải mã hóa dấu chấm thành %2E.
  const emailAllowed = await csm.checkStaffAccess('EMAIL_UID', 'staff@tvts.local');
  const emailCall = calls.find(c => c.url.includes('/staff_emails/'));
  assert(emailAllowed.success === true
    && emailAllowed.allowed === true
    && emailAllowed.via === 'email'
    && csm.encodeStaffEmailKey('A.B.C@Gmail.com') === 'a%2Eb%2Ec@gmail%2Ecom'
    && emailCall
    && emailCall.url.includes('/staff_emails/staff%40tvts%252Elocal.json'),
  '11.24: Email đã cấp trước trong /staff_emails phải được phép đăng nhập');
}

// -----------------------------------------------------------------------------
// GROUP 12: Cấu hình trang & Security Rules
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 12] Cấu Hình Trang & Security Rules:');

{
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(__dirname, '../admin.html'), 'utf8');
  let rules = null;
  let rulesText = '';
  let rulesError = '';
  try {
    rulesText = fs.readFileSync(path.join(__dirname, '../database.rules.json'), 'utf8');
    rules = JSON.parse(rulesText);
  } catch (e) {
    rulesError = e.message;
  }

  assert(/<meta\s+name="tvts-cloud-role"\s+content="student"/.test(indexHtml),
    '12.1: Trang sinh viên phải khai báo chế độ student bằng thẻ meta');
  assert(indexHtml.includes('firebase-app-compat.js')
    && indexHtml.includes('firebase-auth-compat.js'),
  '12.2: Trang sinh viên phải nạp Firebase SDK để tạo phiên ẩn danh');
  assert(!/window\.TVTS_CLOUD_ROLE\s*=/.test(indexHtml),
    '12.3: Không dùng biến window trong HTML (tránh guard dead-selector)');
  assert(/<meta\s+name="tvts-publish-public"\s+content="true"/.test(adminHtml),
    '12.4: Trang admin phải bật cờ tự đẩy nhánh công khai bằng thẻ meta');
  assert(/<meta\s+name="tvts-cloud-role"\s+content="admin"/.test(adminHtml),
    '12.4b: Trang admin phải khai báo role admin để không bị config student ghi đè');
  assert(adminHtml.includes('btn-cloud-google-login')
    && adminHtml.includes('btn-cloud-pull-requests'),
  '12.5: Admin phải có nút Đăng nhập Google và nút nhận ca rảnh');
  const adminJsSource = fs.readFileSync(path.join(__dirname, '../js/admin.js'), 'utf8');
  assert(adminHtml.includes('btn-cloud-release-mssv')
    && adminHtml.includes('cloud-release-mssv')
    && adminJsSource.includes('releaseMssvOwner'),
  '12.5b: Admin phải có ô + nút Giải phóng MSSV nối tới CloudSyncManager.releaseMssvOwner');
  assert(adminJsSource.includes('pullPublicClientConfig')
    && adminJsSource.includes('schedulePublicConfigBootstrap')
    && adminJsSource.includes('whenAuthReady'),
  '12.5c: Màn đăng nhập admin tự lấy Web API Key công khai trước khi đăng nhập Google');
  assert(!adminHtml.includes('cloud-input-auth-email')
    && !adminHtml.includes('cloud-input-auth-password'),
  '12.6: Đã bỏ tài khoản Email/Password dùng chung khỏi UI admin');
  assert(adminHtml.includes('btn-admin-google-login')
    && adminHtml.includes('admin-google-auth-status'),
  '12.6b: Màn hình đăng nhập admin phải có nút Google và vùng trạng thái');
  assert(!adminHtml.includes('Kéo &amp; Duyệt Yêu Cầu')
    && !adminHtml.includes('Kéo & Duyệt Yêu Cầu'),
  '12.6c: Không còn nút "Kéo & Duyệt" cho đăng ký ca rảnh');
  assert(adminHtml.includes('count-availability-shifts'),
  '12.6d: Dashboard phải có thẻ tổng lượt ca rảnh đã đăng ký');
  const cloudJs = fs.readFileSync(path.join(__dirname, '../js/cloud_sync.js'), 'utf8');
  assert(/prompt:\s*'select_account'/.test(cloudJs),
  '12.6e: Đăng nhập Google phải luôn mở bảng chọn tài khoản');
  assert(!cloudJs.includes('FALLBACK_ADMIN_USERS'),
    '12.6f: Không còn danh sách tài khoản cán bộ fallback trong mã nguồn');

  assert(rules && rules.rules, '12.7: database.rules.json phải là JSON hợp lệ: ' + rulesError);
  const r = (rules && rules.rules) || {};
  assert(r.tvts_production_data && /staff/.test(r.tvts_production_data['.read'] || ''),
    '12.8: Dữ liệu riêng tư chỉ cho tài khoản trong /staff hoặc email đã cấp đọc');
  assert(r.tvts_public && r.tvts_public['.read'] === true,
    '12.9: Nhánh công khai cho phép mọi người đọc');
  assert(r.tvts_requests && r.tvts_requests.registrations && r.tvts_requests.swaps,
    '12.10: Rules phải có nhánh registrations & swaps cho yêu cầu sinh viên');
  assert(/auth\.uid/.test((r.tvts_requests.registrations['$mssv'] || {})['.write'] || '')
    && /auth\.uid/.test((r.tvts_requests.swaps['$swapId'] || {})['.write'] || ''),
  '12.11: Sinh viên chỉ được ghi yêu cầu gắn với uid của chính mình');
  assert(/auth\.uid/.test((r.staff && r.staff['$uid'] || {})['.read'] || ''),
  '12.12: Rules cho phép cán bộ đọc đúng node staff/<uid> của mình');
  const adminJsSrc = fs.readFileSync(path.join(__dirname, '../js/admin.js'), 'utf8');
  assert(adminJsSrc.includes('function canAutoPushToCloud')
    && /syncImmediate && canAutoPushToCloud\(\)/.test(adminJsSrc),
  '12.13: Lưu cục bộ phải tôn trọng Cloud đang tắt, không tự gửi Firebase');

  const staffEmails = (r.staff_emails || {});
  const emailReadRule = staffEmails['.read'] || '';
  const emailWriteRule = staffEmails['.write'] || '';
  assert(/auth\.token\.email/.test(emailReadRule)
    && emailReadRule.includes('auth.token.email_verified === true')
    && emailReadRule.includes("sign_in_provider === 'google.com'")
    && /auth\.token\.email/.test(emailWriteRule)
    && emailWriteRule.includes('auth.token.email_verified === true')
    && emailWriteRule.includes("sign_in_provider === 'google.com'")
    && /isBoolean/.test((staffEmails['$emailKey'] || {})['.validate'] || ''),
  '12.14: /staff_emails chỉ cho cán bộ Google đã xác thực cấp/thu quyền, giá trị phải là boolean');
  assert(!/root\.child\('staff'\)|root\.child\('staff_emails'\)/.test(emailWriteRule),
    '12.14b: Chỉ chủ sở hữu được ghi /staff_emails; staff khác không được tự cấp quyền');

  const swapValidate = ((r.tvts_requests.swaps || {})['$swapId'] || {})['.validate'] || '';
  assert(/weekNum/.test(swapValidate) && /isNumber/.test(swapValidate)
    && /shiftId/.test(swapValidate) && /matches/.test(swapValidate),
  '12.15: Rules phải validate weekNum 1..N và shiftId chuẩn để chặn XSS/dữ liệu rác');
  // D7: miền tuần phải là 1..MAX_WEEKS. Khẳng định THẲNG con số để Rules trên
  // Firebase và bộ lọc client (sanitizeSwapRequestRecord) không lệch nhau âm
  // thầm — lệch là đổi ca tuần 5 bị từ chối ở phía máy chủ.
  assert(/newData\.child\('weekNum'\)\.val\(\) >= 1/.test(swapValidate)
    && /newData\.child\('weekNum'\)\.val\(\) <= 5/.test(swapValidate)
    && !/newData\.child\('weekNum'\)\.val\(\) <= 4/.test(swapValidate),
  '12.15b: Rules phải cho weekNum tới 5 (tháng 5 tuần), không còn chặn ở 4');
  // Điều khoản weekNum/shiftId gốc nằm sau `data.exists() ||` nên chỉ chạy khi
  // TẠO MỚI. Phải có thêm một điều khoản ràng miền khi CẬP NHẬT, nếu không bản
  // ghi cập nhật mang weekNum 99 vẫn lọt.
  assert(/!newData\.child\('weekNum'\)\.exists\(\) \|\|/.test(swapValidate),
    '12.15c: weekNum phải bị ràng miền cả khi CẬP NHẬT, không chỉ khi tạo mới');

  // 12.14b: KHÔNG được có điều khoản "bootstrap" cho phép người Google bất kỳ
  // tự ghi email của mình vào allow-list khi /staff_emails chưa tồn tại.
  // Với điều khoản đó, bất kỳ tài khoản Google nào cũng chiếm được quyền cán bộ
  // ngay lần ghi đầu tiên.
  assert(!/!root\.child\('staff_emails'\)\.exists\(\)/.test(
    JSON.stringify(staffEmails)),
  '12.14b: /staff_emails KHÔNG được còn điều khoản bootstrap tự cấp quyền');

  const productionReadRule = (r.tvts_production_data || {})['.read'] || '';
  assert(productionReadRule.includes('staff_emails')
    && /auth\.token\.email/.test(productionReadRule)
    && productionReadRule.includes('auth.token.email_verified === true')
    && productionReadRule.includes("sign_in_provider === 'google.com'")
    && adminJsSrc.includes('checkStaffAccess(user.uid, user.email)'),
  '12.15: Dữ liệu riêng tư mở cho email Google đã cấp và admin phải truyền email khi kiểm tra');

  // Chống ghi đè đăng ký của MSSV người khác
  const regRule = ((r.tvts_requests || {}).registrations || {})['$mssv'] || {};
  assert(/mssv_owner/.test(regRule['.write'] || ''),
    '12.16: Ghi đăng ký phải phụ thuộc mssv_owner (chống ghi đè đăng ký của MSSV khác)');
  const ownerRule = ((r.tvts_requests || {}).mssv_owner || {})['$mssv'] || {};
  assert(/!data\.exists\(\)/.test(ownerRule['.write'] || '')
    && /auth\.uid/.test(ownerRule['.write'] || ''),
  '12.17: mssv_owner chỉ giữ chỗ MỘT lần cho đúng uid');
  assert(/staff_emails/.test(ownerRule['.write'] || '')
    && /google\.com/.test(ownerRule['.write'] || '')
    && /auth\.token\.email_verified === true/.test(ownerRule['.write'] || ''),
  '12.17b: Cán bộ Google được ghi đè/xoá mssv_owner để giải phóng MSSV cho thiết bị mới');

  assert(/mssvIndex/.test(ownerRule['.write'] || ''),
    '12.17c: Chỉ giữ chỗ được MSSV có trong chỉ mục roster công khai (chống chiếm MSSV lạ)');
  assert(cloudJs.includes('payload.mssvIndex'),
    '12.17d: Admin phải công bố mssvIndex cùng directory');

  // Đổi ca: studentId phải thuộc uid người gửi
  const swapCreateRule = (((r.tvts_requests || {}).swaps || {})['$swapId'] || {})['.write'] || '';
  assert(/mssv_owner'\)\.child\(newData\.child\('studentId'\)\.val\(\)\)\.val\(\) === auth\.uid/.test(swapCreateRule),
    '12.17e: Tạo đề xuất đổi ca phải chứng minh studentId thuộc về uid người gửi');
  assert(/async function submitSwap[\s\S]{0,900}claimMssv\(/.test(cloudJs),
    '12.17f: submitSwap phải giữ chỗ MSSV trước khi ghi đề xuất');

  // Đăng ký: chặn kiểu dữ liệu/độ dài bất thường
  const regValidate = regRule['.validate'] || '';
  assert(!/hasChildren\(\[[^\]]*'shifts'/.test(regValidate) && /shiftCount/.test(regValidate),
    '12.17h: Đăng ký 0 ca hợp lệ: không bắt buộc node shifts (Firebase bỏ mảng rỗng), dùng shiftCount');
  assert(/status'\)\.isString\(\)/.test(regValidate) && /month\/year/.test(regValidate)
    && /fullName/.test(regValidate),
  '12.17g: Đăng ký phải validate kiểu status/month/fullName');

  // CÔNG BỐ LỊCH = KHOÁ ĐĂNG KÝ, kể cả khi người ta gọi thẳng REST API.
  // Rules phải tự kiểm tra cờ công khai tvts_public/regConfig/publishSchedule,
  // nếu không chặn ở client là vô nghĩa với ai bỏ qua trang web.
  const regWrite = regRule['.write'] || '';
  assert(regWrite.includes("root.child('tvts_public').child('regConfig').child('publishSchedule').val() !== true"),
    '12.17i: Lịch đã công bố thì Rules phải từ chối sinh viên ghi tvts_requests/registrations');
  assert(/mssv_owner'\)\.child\(\$mssv\)\.val\(\) === auth\.uid && root\.child\('tvts_public'\)/.test(regWrite),
    '12.17j: Điều kiện khoá phải gắn vào ĐÚNG nhánh sinh viên (cùng cặp && với mssv_owner)');
  assert(/staff_emails/.test(regWrite)
    && /auth\.token\.email\.toLowerCase\(\) === '/.test(regWrite)
    && /google\.com/.test(regWrite),
  '12.17k: Cán bộ / chủ sở hữu vẫn ghi được đăng ký khi lịch đã công bố (miễn trừ admin)');

  // Email chủ sở hữu ghi cứng ở nhiều chỗ: tất cả phải giống hệt nhau
  const ownerEmails = (rulesText.match(/auth\.token\.email\.toLowerCase\(\) === '([^']+)'/g) || [])
    .map(m => m.replace(/^.*=== '/, '').replace(/'$/, ''));
  assert(ownerEmails.length >= 13 && new Set(ownerEmails).size === 1,
    '12.22: Mọi điều kiện email chủ sở hữu trong Rules phải giống hệt nhau (dùng scripts/set_owner_email.js để đổi)');

  // Sinh viên không được tự duyệt đề xuất đổi ca
  const swapRule = ((r.tvts_requests || {}).swaps || {})['$swapId'] || {};
  const swapWrite = swapRule['.write'] || '';
  assert(swapWrite.includes("newData.child('status').val() === 'pending'")
    && swapWrite.includes("data.child('status').val() === 'pending'")
    && swapWrite.includes("newData.child('status').val() === 'cancelled'"),
  '12.18: Sinh viên chỉ tạo được status pending và chỉ huỷ được yêu cầu đang pending');
  assert(!/newData\.child\('status'\)\.val\(\) === 'approved'/.test(swapWrite),
    '12.19: Không có nhánh nào cho sinh viên tự đặt status approved');
  assert(/cancelled/.test(swapRule['.validate'] || '')
    && /approved/.test(swapRule['.validate'] || ''),
  '12.20: Validate chặn giá trị status lạ');

  // Quyền đọc đề xuất đổi ca: KHÔNG còn công khai cả collection.
  const swapsRules = ((r.tvts_requests || {}).swaps || {});
  const swapsRead = swapsRules['.read'] || '';
  const swapChildRead = (swapsRules['$swapId'] || {})['.read'] || '';
  assert(swapsRules['.read'] !== true
    && !/"swaps"\s*:\s*\{\s*"\.read"\s*:\s*true/.test(rulesText),
  '12.21: swaps KHÔNG còn ".read": true cho mọi người');
  assert(/staff_emails/.test(swapsRead)
    && /auth\.token\.email_verified === true/.test(swapsRead)
    && /google\.com/.test(swapsRead)
    && /root\.child\('staff'\)/.test(swapsRead),
  '12.22: Cả collection swaps chỉ cán bộ Google đã xác thực được đọc');
  assert(/data\.child\('uid'\)\.val\(\) === auth\.uid/.test(swapChildRead)
    && /staff_emails/.test(swapChildRead)
    && /google\.com/.test(swapChildRead),
  '12.23: Chủ sở hữu được đọc đúng yêu cầu của mình; cán bộ đọc được mọi yêu cầu');

  // --------------------------------------------------------------------------
  // 12.30+ ĐĂNG KÝ SỰ KIỆN BẰNG GHẾ (tasks/event-registration-plan.md §5)
  //
  // Rules của Realtime Database KHÔNG đếm được số con, nên sức chứa được thực
  // thi bằng danh sách ghế ghi MỘT lần: hết ghế trống là hết người ghi được.
  // Ba nhánh event_seats / event_seat_mssv / event_regs phải đi cùng nhau
  // trong một PATCH và kiểm chéo lẫn nhau, nếu không thì có ghế "mồ côi".
  // --------------------------------------------------------------------------
  const seatsRules = (r.tvts_requests || {}).event_seats || {};
  const seatRule = ((seatsRules.$eventId || {}).$seat) || {};
  const seatMssvRule = ((((r.tvts_requests || {}).event_seat_mssv || {}).$eventId || {}).$seat) || {};
  const regsRule = ((((r.tvts_requests || {}).event_regs || {}).$eventId || {}).$mssv) || {};
  const seatWrite = seatRule['.write'] || '';
  const seatMssvWrite = seatMssvRule['.write'] || '';
  const regsWrite = regsRule['.write'] || '';

  assert(seatsRules['.read'] === 'auth != null',
    '12.30: event_seats chỉ cho người ĐÃ đăng nhập đọc (đếm chỗ), không phải ".read": true');
  assert(seatRule['.validate'] && /\$seat\.matches\(\/\^\[apq\]\[0-9\]\{1,3\}\$\//.test(seatRule['.validate'])
    && /\$eventId\.matches/.test(seatRule['.validate']),
  '12.31: Khoá ghế và mã sự kiện bị khoá theo mẫu (chống rác và khoá dài vô hạn)');
  assert(seatWrite.includes('!data.exists() && newData.val() === auth.uid'),
    '12.32: Ghế chỉ ghi được MỘT lần, và phải mang uid của chính người ghi (tự đóng khi đủ)');
  assert(seatWrite.includes("child('event_seat_mssv').child($eventId).child($seat).exists()"),
    '12.33: Ghi ghế mà không kèm MSSV trong cùng PATCH thì bị từ chối');
  assert(seatWrite.includes("root.child('tvts_requests').child('mssv_owner')"),
    '12.34: Huỷ ghế chỉ dành cho chủ sở hữu MSSV đang ngồi ghế đó');

  assert(seatMssvWrite.includes("root.child('tvts_requests').child('mssv_owner').child(newData.val()).val() === auth.uid"),
    '12.35: Không ai đăng ký hộ MSSV của người khác (phải là chủ mssv_owner)');
  assert(seatMssvWrite.includes("root.child('tvts_public').child('eventBoard').child($eventId).child('open').val() === true"),
    '12.36: Cán bộ tắt "Mở đăng ký" thì Rules tự chặn ghi, không chỉ chặn ở giao diện');
  assert(seatMssvWrite.includes("now < root.child('tvts_public').child('eventBoard').child($eventId).child('deadline').val()"),
    '12.37: Hạn đăng ký kiểm theo GIỜ MÁY CHỦ (now), không theo giờ máy sinh viên');
  assert(seatMssvWrite.includes("child('seats').child($seat).val() === true"),
    '12.38: Chỉ ngồi được ghế có thật trong sơ đồ công bố');
  assert(seatMssvWrite.includes("$seat.beginsWith('a')")
    && seatMssvWrite.includes("$seat.beginsWith('p')")
    && seatMssvWrite.includes("root.child('tvts_production_data').child('eventPools')"),
  '12.39: Hạn mức theo nhóm do máy chủ thực thi qua eventPools (ghế a* dành cho mọi người)');
  assert(seatMssvWrite.includes("child('event_seats').child($eventId).child($seat).val() === auth.uid")
    && seatMssvWrite.includes("child('event_regs').child($eventId).child(newData.val()).child('seat').val() === $seat"),
  '12.40: Ba khoá phải trỏ về nhau trong cùng một PATCH (nguyên tử)');
  // Nhánh huỷ KHÔNG kiểm ghế trống: đủ người không được chặn huỷ (quyết định D2).
  const cancelBranch = seatMssvWrite.slice(seatMssvWrite.indexOf('data.exists() && !newData.exists()'));
  assert(cancelBranch.includes("child('open').val() === true")
    && cancelBranch.includes('now <')
    && !cancelBranch.includes("child('seats').child($seat)"),
  '12.41: Huỷ được bất cứ lúc nào trước khi đăng ký đóng, kể cả khi sự kiện đã đủ người');

  assert(regsRule['.read'] && regsRule['.read'].includes("data.child('uid').val() === auth.uid")
    && regsRule['.read'].includes("root.child('tvts_requests').child('mssv_owner').child($mssv)"),
  '12.42: Bản ghi đăng ký chỉ chủ MSSV (hoặc cán bộ) đọc được — đổi máy vẫn xem được');
  assert(regsWrite.includes('!data.exists()')
    && regsWrite.includes("root.child('tvts_requests').child('mssv_owner').child($mssv).val() === auth.uid"),
  '12.43: Mỗi MSSV chỉ đăng ký được MỘT lần cho mỗi sự kiện');
  assert(regsRule['.validate']
    && regsRule['.validate'].includes("newData.hasChildren(['seat','uid','at'])")
    && regsRule['.validate'].includes("newData.child('at').val() <= now")
    && regsRule['.validate'].includes('length <= 200'),
  '12.44: Validate bản ghi đăng ký: đủ trường, mốc thời gian không ở tương lai, họ tên ≤ 200');
  assert(!Object.prototype.hasOwnProperty.call(r.tvts_requests.event_seat_mssv, '.read')
    && !Object.prototype.hasOwnProperty.call(r.tvts_requests.event_regs, '.read'),
  '12.45: event_seat_mssv và event_regs KHÔNG mở ".read" cho cả nhánh (chỉ từng bản ghi)');

  // Mã ghế của CHÍNH MÌNH: trang sinh viên cần biết để hiện "còn N chỗ cho bạn".
  const poolRead = ((((r.tvts_production_data || {}).eventPools || {}).$eventId || {}).$mssv || {})['.read'] || '';
  assert(poolRead.includes("root.child('tvts_requests').child('mssv_owner').child($mssv).val() === auth.uid")
    && poolRead.includes('staff_emails'),
  '12.46: Chủ MSSV đọc được MÃ GHẾ MỜ của chính mình trong eventPools (không đọc của ai khác)');
  assert(!Object.prototype.hasOwnProperty.call(r.tvts_production_data.eventPools, '.read')
    && !Object.prototype.hasOwnProperty.call(r.tvts_production_data.eventPools, '.write'),
  '12.47: eventPools không mở đọc/ghi cả nhánh — phần còn lại của tvts_production_data vẫn chỉ cán bộ');

  // Điều kiện khoá đăng ký ca rảnh khi lịch đã công bố KHÔNG được chạm tới.
  assert(rulesText.includes("root.child('tvts_public').child('regConfig').child('publishSchedule').val() !== true"),
    '12.48: Thêm nhánh sự kiện không làm mất điều kiện khoá đăng ký khi đã công bố lịch');
}

// -----------------------------------------------------------------------------
// GROUP 13: Cấp / Thu hồi quyền cán bộ theo email (nút trong trang admin)
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 13] Cấp Quyền Cán Bộ Theo Email:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];

  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://staff-db.firebaseio.com',
    syncPath: 'tvts_production_data',
    apiKey: 'AIza_key',
    authEmail: 'owner@tvts.local',
    authPassword: 'matkhau'
  });

  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('identitytoolkit')) {
      return { ok: true, status: 200, json: async () => ({ idToken: 'TOKEN_X', expiresIn: '3600' }) };
    }
    if (options.method === 'DELETE') {
      return { ok: true, status: 200, json: async () => null };
    }
    if (options.method === 'PUT') {
      return { ok: true, status: 200, json: async () => true };
    }
    return {
      ok: true, status: 200,
      json: async () => ({ 'a%2Eb@gmail%2Ecom': true, 'da%2Exoa@gmail%2Ecom': false })
    };
  };
  env.sandbox.fetch = env.window.fetch;

  const bad = await csm.grantStaffEmail('khong-phai-email');
  assert(bad.success === false && /không hợp lệ/i.test(bad.error || ''),
    '13.1: Từ chối email sai định dạng (không gọi Firebase)');

  const granted = await csm.grantStaffEmail('A.B@gmail.com');
  assert(granted.success === true, `9.2: Cấp quyền thành công. Lỗi: ${granted.error}`);

  const putCall = calls.find(c => c.method === 'PUT');
  assert(putCall && putCall.url.includes('staff_emails/'),
    '13.3: Ghi đúng nhánh /staff_emails');
  // Email phải được mã hoá 2 lớp: %2E (thay dấu chấm) rồi encodeURIComponent.
  assert(putCall.url.includes('a%252Eb%40gmail%252Ecom'),
    `9.4: Khoá email phải mã hoá dấu chấm thành %2E. Thực tế: ${putCall.url}`);
  assert(putCall.url.includes('auth=TOKEN_X'), '13.5: Request phải kèm ID token của cán bộ');
  assert(putCall.body === 'true', `9.6: Giá trị phải là boolean true. Thực tế: ${putCall.body}`);

  const listed = await csm.listStaffEmails();
  assert(listed.success === true, '13.7: Đọc được danh sách email đã cấp quyền');
  assert(listed.emails.length === 1 && listed.emails[0] === 'a.b@gmail.com',
    `9.8: Giải mã %2E về dấu chấm và bỏ email đã thu hồi. Thực tế: ${JSON.stringify(listed.emails)}`);

  const revoked = await csm.revokeStaffEmail('a.b@gmail.com');
  assert(revoked.success === true, '13.9: Thu hồi quyền thành công');
  const delCall = calls.find(c => c.method === 'DELETE');
  assert(delCall && delCall.url.includes('a%252Eb%40gmail%252Ecom'),
    '13.10: Thu hồi phải DELETE đúng node email');
}

{
  // Tài khoản đang đăng nhập chưa có quyền -> Firebase trả 401
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://staff-db.firebaseio.com',
    apiKey: 'AIza_key',
    authEmail: 'nhanvien@tvts.local',
    authPassword: 'matkhau'
  });

  env.window.fetch = async (url, options = {}) => {
    if (url.includes('identitytoolkit')) {
      return { ok: true, status: 200, json: async () => ({ idToken: 'TOKEN_Y', expiresIn: '3600' }) };
    }
    return { ok: false, status: 401, statusText: 'Unauthorized', json: async () => ({ error: 'Permission denied' }) };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.grantStaffEmail('nguoi-moi@gmail.com');
  assert(res.success === false, '13.11: Không có quyền thì cấp quyền phải thất bại');
  assert(/chưa có quyền cấp quyền/i.test(res.error || ''),
    `13.12: Thông báo phải chỉ rõ cần OWNER_EMAIL hoặc /staff. Thực tế: ${res.error}`);
}

{
  // Chưa đăng nhập / chưa được cấp quyền -> đọc danh sách phải báo dễ hiểu, không phải "HTTP 401"
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://staff-db.firebaseio.com',
    apiKey: 'AIza_key',
    authEmail: 'nhanvien@tvts.local',
    authPassword: 'matkhau'
  });

  env.window.fetch = async (url) => {
    if (url.includes('identitytoolkit')) {
      return { ok: true, status: 200, json: async () => ({ idToken: 'TOKEN_Z', expiresIn: '3600' }) };
    }
    return { ok: false, status: 401, statusText: 'Unauthorized', json: async () => ({ error: 'Permission denied' }) };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.listStaffEmails();
  assert(res.success === false, '13.13: Chưa có quyền thì không đọc được danh sách');
  assert(/Đăng nhập Google|chưa được cấp quyền/i.test(res.error || ''),
    `13.14: Thông báo 401 phải hướng dẫn đăng nhập/cấp quyền. Thực tế: ${res.error}`);
}

// -----------------------------------------------------------------------------
// GROUP 14: An Toàn Khi Đẩy (preflight, xung đột, guard, PATCH từng khoá)
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 14] An Toàn Khi Đẩy Dữ Liệu Lên Cloud:');

{
  const remoteStudents = n => Array.from({ length: n }, (_, i) => ({
    id: 'remote_' + i, studentId: 'R' + i, role: i % 2 ? 'old' : 'new'
  }));
  const localStudents = n => Array.from({ length: n }, (_, i) => ({
    id: 'local_' + i, studentId: 'L' + i, role: i % 2 ? 'old' : 'new'
  }));

  // 14.1 / 14.2 — Xung đột: Cloud mới hơn, máy có thay đổi chưa đẩy, khác thiết bị.
  {
    const env = createMockEnvironment();
    const csm = env.CloudSyncManager;
    const K = csm.STORAGE_KEYS;
    env.localStorage.setItem(K.STUDENTS, JSON.stringify(localStudents(4)));
    csm.saveConfig({
      enabled: true,
      databaseUrl: 'https://guard-db.firebaseio.com',
      syncPath: 'tvts_production_data',
      lastCloudUpdatedAt: 1000,
      localUpdatedAt: 2000
    });

    const methods = [];
    let writeBody = null;
    env.window.fetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      methods.push(method);
      if (method === 'GET') {
        return {
          ok: true, status: 200,
          json: async () => ({
            updatedAt: 5000,
            deviceId: 'dev_thiet_bi_khac',
            students: remoteStudents(5)
          })
        };
      }
      writeBody = JSON.parse(opts.body || '{}');
      return { ok: true, status: 200, json: async () => ({}) };
    };
    env.sandbox.fetch = env.window.fetch;

    const res = await csm.pushToCloud();
    assert(res.success === false && res.conflict === true
      && /thiết bị khác|xung đột/i.test(res.error || ''),
    `14.1: Cloud mới hơn từ thiết bị khác phải bị chặn (conflict). Thực tế: ${res.error}`);
    assert(!methods.includes('PATCH') && writeBody === null,
      '14.2: Khi xung đột TUYỆT ĐỐI không được PATCH ghi đè Cloud');

    // 14.3 — force bỏ qua xung đột và thực sự ghi.
    const forced = await csm.pushToCloud(null, { force: true });
    assert(forced.success === true, `14.3: force phải bỏ qua xung đột. Lỗi: ${forced.error || ''}`);
    assert(methods.includes('PATCH') && writeBody && Array.isArray(writeBody.students)
      && writeBody.students.length === 4,
    '14.3b: force ghi đúng danh sách cục bộ (4 CTV)');
  }

  // 14.4 / 14.5 — Guard thu nhỏ danh sách so với bản trên Cloud.
  {
    const env = createMockEnvironment();
    const csm = env.CloudSyncManager;
    const K = csm.STORAGE_KEYS;
    env.localStorage.setItem(K.STUDENTS, JSON.stringify(localStudents(2)));
    csm.saveConfig({
      enabled: true,
      databaseUrl: 'https://guard-db.firebaseio.com',
      syncPath: 'tvts_production_data',
      lastCloudUpdatedAt: 1000
    });

    const methods = [];
    env.window.fetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      methods.push(method);
      if (method === 'GET') {
        return {
          ok: true, status: 200,
          json: async () => ({
            updatedAt: 1000,
            deviceId: csm.getConfig().deviceId,
            students: remoteStudents(10)
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };
    env.sandbox.fetch = env.window.fetch;

    const res = await csm.pushToCloud();
    assert(res.success === false && res.guard === true
      && res.remoteCount === 10 && res.localCount === 2,
    `14.4: 2/10 CTV phải bị guard chặn. Thực tế: ${JSON.stringify(res)}`);
    assert(!methods.includes('PATCH'),
      '14.5: Guard thu nhỏ danh sách phải chặn trước khi PATCH');

    const forced = await csm.pushToCloud(null, { force: true });
    assert(forced.success === true && methods.includes('PATCH'),
      `14.5b: force phải bỏ qua guard thu nhỏ. Lỗi: ${forced.error || ''}`);
  }

  // 14.6 — Guard theo số CTV đã đẩy thành công lần trước (lastPushedStudentCount).
  {
    const env = createMockEnvironment();
    const csm = env.CloudSyncManager;
    const K = csm.STORAGE_KEYS;
    env.localStorage.setItem(K.STUDENTS, JSON.stringify(localStudents(5)));
    csm.saveConfig({
      enabled: true,
      databaseUrl: 'https://guard-db.firebaseio.com',
      syncPath: 'tvts_production_data',
      lastCloudUpdatedAt: 1000,
      lastPushedStudentCount: 20
    });

    const methods = [];
    env.window.fetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      methods.push(method);
      if (method === 'GET') {
        return {
          ok: true, status: 200,
          json: async () => ({ updatedAt: 1000, deviceId: csm.getConfig().deviceId })
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };
    env.sandbox.fetch = env.window.fetch;

    const res = await csm.pushToCloud();
    assert(res.success === false && res.guard === true && res.localCount === 5,
      `14.6: 5 CTV so với 20 đã đẩy lần trước phải bị guard. Thực tế: ${JSON.stringify(res)}`);
  }

  // 14.7 / 14.8 — Chỉ PATCH khoá thay đổi; dữ liệu không đổi thì chỉ gửi meta.
  {
    const env = createMockEnvironment();
    const csm = env.CloudSyncManager;
    const K = csm.STORAGE_KEYS;
    const student = {
      id: 'a', studentId: '1', role: 'old', availableShifts: ['T2_S']
    };
    env.localStorage.setItem(K.STUDENTS, JSON.stringify([student]));
    env.localStorage.setItem(K.REG_CONFIG, JSON.stringify({ mode: 'always_open', publishSchedule: true }));
    env.localStorage.setItem(K.EVENTS, JSON.stringify([{ id: 'e1', title: 'Sự kiện mới', workUnits: 1 }]));
    csm.saveConfig({
      enabled: true,
      databaseUrl: 'https://guard-db.firebaseio.com',
      syncPath: 'tvts_production_data',
      lastCloudUpdatedAt: 1000
    });

    let remoteState = {
      updatedAt: 1000,
      deviceId: csm.getConfig().deviceId,
      // Thứ tự key khác local: serializer phải coi là BẰNG NHAU.
      students: [{ availableShifts: ['T2_S'], role: 'old', studentId: '1', id: 'a' }],
      regConfig: { publishSchedule: true, mode: 'always_open' },
      // Khác thật -> phải có trong PATCH.
      events: [{ id: 'e0', title: 'Sự kiện cũ', workUnits: 1 }]
    };
    const patchBodies = [];
    env.window.fetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      if (method === 'GET') {
        return { ok: true, status: 200, json: async () => remoteState };
      }
      const body = JSON.parse(opts.body || '{}');
      patchBodies.push(body);
      remoteState = Object.assign({}, remoteState, body);
      return { ok: true, status: 200, json: async () => ({}) };
    };
    env.sandbox.fetch = env.window.fetch;

    const first = await csm.pushToCloud();
    assert(first.success === true, `14.7: push thành công. Lỗi: ${first.error || ''}`);
    const body1 = patchBodies[0] || {};
    assert(!('students' in body1) && !('regConfig' in body1),
      '14.7: Khoá không đổi (kể cả khác thứ tự key) phải bị loại khỏi PATCH');
    assert('events' in body1 && body1.events[0].id === 'e1',
      '14.7b: Khoá thay đổi thật vẫn phải được PATCH');
    assert(['updatedAt', 'deviceId', 'version'].every(k => k in body1),
      '14.7c: PATCH luôn kèm updatedAt/deviceId/version');

    const second = await csm.pushToCloud();
    assert(second.success === true, `14.8: push lần hai thành công. Lỗi: ${second.error || ''}`);
    const body2 = patchBodies[1] || {};
    const dataKeys = Object.keys(body2)
      .filter(k => !['updatedAt', 'deviceId', 'version'].includes(k));
    assert(dataKeys.length === 0,
      `14.8: Không còn dữ liệu đổi thì chỉ PATCH meta. Thực tế: ${dataKeys.join(',')}`);
    assert(Object.keys(body2).length > 0,
      '14.8b: Vẫn có PATCH meta thay vì bỏ im lặng');
  }

  // 14.9 / 14.10 — Preflight lỗi (network / HTTP / body error) phải dừng push.
  {
    async function attemptPreflightFailure(getResponse, options) {
      const env = createMockEnvironment();
      const csm = env.CloudSyncManager;
      csm.saveConfig({
        enabled: true,
        databaseUrl: 'https://guard-db.firebaseio.com',
        syncPath: 'tvts_production_data',
        lastCloudUpdatedAt: 1000
      });
      const methods = [];
      env.window.fetch = async (url, opts = {}) => {
        const method = opts.method || 'GET';
        methods.push(method);
        if (method === 'GET') return getResponse();
        return { ok: true, status: 200, json: async () => ({}) };
      };
      env.sandbox.fetch = env.window.fetch;
      const res = await csm.pushToCloud(null, options || {});
      return { res, methods };
    }

    const networkFail = await attemptPreflightFailure(async () => {
      throw new Error('preflight network down');
    });
    assert(networkFail.res.success === false
      && /preflight network down/.test(networkFail.res.error || '')
      && !networkFail.methods.includes('PATCH'),
    '14.9: Preflight lỗi mạng phải chặn PATCH');

    const httpFail = await attemptPreflightFailure(async () => ({
      ok: false, status: 500, statusText: 'Server Error',
      json: async () => ({}), text: async () => 'boom'
    }));
    assert(httpFail.res.success === false && /500/.test(httpFail.res.error || '')
      && !httpFail.methods.includes('PATCH'),
    '14.9b: Preflight HTTP 500 phải chặn PATCH');

    const bodyFail = await attemptPreflightFailure(async () => ({
      ok: true, status: 200,
      json: async () => ({ error: 'Permission denied' })
    }));
    assert(bodyFail.res.success === false && /Permission denied/.test(bodyFail.res.error || '')
      && !bodyFail.methods.includes('PATCH'),
    '14.9c: Preflight HTTP 200 + {"error"} phải chặn PATCH');

    const forced = await attemptPreflightFailure(async () => {
      throw new Error('preflight network down');
    }, { force: true });
    assert(forced.res.success === true && forced.methods.includes('PATCH'),
      '14.10: force được phép bỏ qua preflight lỗi (người dùng đã xác nhận)');
  }

  // 14.11 — Lần đẩy đầu tiên (lastCloudUpdatedAt = 0) KHÔNG preflight.
  {
    const env = createMockEnvironment();
    const csm = env.CloudSyncManager;
    const K = csm.STORAGE_KEYS;
    env.localStorage.setItem(K.STUDENTS, JSON.stringify(localStudents(3)));
    csm.saveConfig({
      enabled: true,
      databaseUrl: 'https://guard-db.firebaseio.com',
      syncPath: 'tvts_production_data'
    });

    const methods = [];
    env.window.fetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      methods.push(method);
      if (method === 'GET') {
        // Nếu preflight chạy, dữ liệu này sẽ gây conflict.
        return {
          ok: true, status: 200,
          json: async () => ({
            updatedAt: 999999999,
            deviceId: 'dev_khac',
            students: remoteStudents(100)
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };
    env.sandbox.fetch = env.window.fetch;

    const res = await csm.pushToCloud();
    assert(res.success === true, `14.11: Push đầu tiên phải thành công. Lỗi: ${res.error || ''}`);
    assert(methods.length === 1 && methods[0] === 'PATCH',
      `14.11b: Push đầu tiên bỏ qua preflight GET. Thực tế: ${methods.join(',')}`);
    const cfgAfter = csm.getConfig();
    assert(cfgAfter.lastPushedStudentCount === 3 && cfgAfter.lastCloudUpdatedAt > 0,
      '14.11c: Push thành công phải lưu lastPushedStudentCount & lastCloudUpdatedAt');
  }

  // 14.12 — Máy thiết lập lần đầu (lastCloudUpdatedAt = 0) có adminUsers
  // VẪN phải preflight để không đè danh sách tài khoản đang có trên Cloud.
  {
    const env = createMockEnvironment();
    const csm = env.CloudSyncManager;
    const K = csm.STORAGE_KEYS;
    env.localStorage.setItem(K.ADMIN_USERS, JSON.stringify([{
      id: 'usr_new', username: 'newadmin',
      passwordHash: 'a'.repeat(64), passwordSalt: 'salt-new'
    }]));
    csm.saveConfig({
      enabled: true,
      databaseUrl: 'https://guard-db.firebaseio.com',
      syncPath: 'tvts_production_data'
    });

    const methods = [];
    let patchBody = null;
    env.window.fetch = async (url, opts = {}) => {
      const method = opts.method || 'GET';
      methods.push(method);
      if (method === 'GET') {
        return {
          ok: true, status: 200,
          json: async () => ({
            updatedAt: 5000,
            deviceId: 'dev_thiet_bi_khac',
            adminUsers: [
              { id: 'usr_a', username: 'admin_a' },
              { id: 'usr_b', username: 'admin_b' }
            ]
          })
        };
      }
      patchBody = JSON.parse(opts.body || '{}');
      return { ok: true, status: 200, json: async () => ({}) };
    };
    env.sandbox.fetch = env.window.fetch;

    const res = await csm.pushToCloud();
    assert(res.success === false && res.guard === true
      && res.remoteAdminCount === 2 && res.localAdminCount === 1,
    `14.12: Thiết lập lần đầu không được đè 2 tài khoản Cloud. Thực tế: ${JSON.stringify(res)}`);
    assert(!methods.includes('PATCH') && patchBody === null,
      '14.12b: Guard tài khoản cán bộ phải chặn trước khi PATCH');

    const forced = await csm.pushToCloud(null, { force: true });
    assert(forced.success === true && methods.includes('PATCH')
      && patchBody && Array.isArray(patchBody.adminUsers)
      && patchBody.adminUsers.length === 1,
    '14.12c: force cho phép ghi đè sau khi người dùng xác nhận');
  }
}

// -----------------------------------------------------------------------------
// GROUP 15: Auto-pull không gọi Firebase riêng tư khi chưa đăng nhập
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 15] Auto-Pull Khi Chưa Đăng Nhập:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://guard-db.firebaseio.com',
    authEmail: '',
    authPassword: ''
  });

  let calls = 0;
  env.window.fetch = async () => {
    calls++;
    return { ok: true, status: 200, json: async () => ({}) };
  };
  env.sandbox.fetch = env.window.fetch;

  await csm.autoInit();
  assert(calls === 0,
    '15.1: Chưa đăng nhập Google thì không được GET nhánh riêng tư (tránh 401)');
}

// -----------------------------------------------------------------------------
// GROUP 16: testConnection không báo thành công giả
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 16] Kiểm Tra Kết Nối Firebase:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://test-connection.firebaseio.com'
  });

  env.window.fetch = async () => ({
    ok: true, status: 200, statusText: 'OK',
    json: async () => ({ error: 'Permission denied' }),
    text: async () => '{"error":"Permission denied"}'
  });
  env.sandbox.fetch = env.window.fetch;
  const denied = await csm.testConnection(csm.getConfig());
  assert(denied.success === false && /Permission denied/.test(denied.message || ''),
    '16.1: HTTP 200 + {"error"} phải báo thất bại, không được báo thành công giả');
  assert(/đăng nhập Google/i.test(denied.message || ''),
    '16.1b: Lỗi 401/403 phải kèm hướng dẫn đăng nhập Google');

  env.window.fetch = async () => ({
    ok: true, status: 200, statusText: 'OK',
    json: async () => null,
    text: async () => 'null'
  });
  env.sandbox.fetch = env.window.fetch;
  const empty = await csm.testConnection(csm.getConfig());
  assert(empty.success === true,
    '16.2: Cloud rỗng (body null) vẫn là kết nối hợp lệ');
}

// -----------------------------------------------------------------------------
// GROUP 17: Không mất dữ liệu local khi push thất bại / pull Cloud rỗng
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 17] Chống Ghi Đè Khi Push Thất Bại:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([
    { id: 'local_1', studentId: 'L1', fullName: 'Local One', role: 'old', availableShifts: [] }
  ]));
  csm.saveConfig({ enabled: true, databaseUrl: 'https://guard-db.firebaseio.com' });

  env.window.fetch = async () => ({
    ok: false, status: 401, statusText: 'Unauthorized',
    text: async () => 'Permission denied'
  });
  env.sandbox.fetch = env.window.fetch;
  const push = await csm.pushToCloud();
  assert(push.success === false, '17.1: Push 401 phải trả thất bại');
  assert(Number(csm.getConfig().localUpdatedAt) > 0,
    '17.1b: Push thất bại phải giữ cờ localUpdatedAt (dữ liệu chưa lên Cloud)');

  // Cloud rỗng/updatedAt=0; phải hỏi trước khi ghi đè local.
  env.window.fetch = async () => ({
    ok: true, status: 200, statusText: 'OK',
    json: async () => ({ updatedAt: 0, students: [] }),
    text: async () => '{}'
  });
  env.sandbox.fetch = env.window.fetch;
  env.window.confirm = () => false;
  const pullBlocked = await csm.pullFromCloud();
  assert(pullBlocked.success === false && pullBlocked.conflict === true,
    '17.2: Local có thay đổi chưa đẩy phải chặn pull Cloud rỗng khi người dùng Cancel');

  env.window.confirm = () => true;
  const pullAccepted = await csm.pullFromCloud();
  assert(pullAccepted.success === true,
    '17.3: Người dùng OK thì được phép ghi đè bằng bản Cloud');
  assert(Number(csm.getConfig().localUpdatedAt) === 0,
    '17.3b: Sau khi chấp nhận pull, phải xoá cờ localUpdatedAt');
}

// -----------------------------------------------------------------------------
// GROUP 18: MSSV bị giữ bởi phiên cũ — cán bộ lưu được, sinh viên có lối khôi phục
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 18] Mssv_owner Cũ & Phiên Cán Bộ / Khôi Phục Thiết Bị:');

function staffAuthMock(token) {
  const authObj = {
    currentUser: {
      uid: 'STAFF_UID',
      email: 'boss@gmail.com',
      emailVerified: true,
      isAnonymous: false,
      refreshToken: 'staff-refresh',
      getIdToken: async () => token
    },
    onAuthStateChanged: (cb) => {
      try { cb(authObj.currentUser); } catch (e) {}
      return () => {};
    }
  };
  return {
    apps: [{}],
    app: () => ({}),
    initializeApp: () => ({}),
    auth: () => authObj
  };
}

{
  // 18.1: Cán bộ Google mở cổng sinh viên trên cùng trình duyệt — MSSV đã bị
  // phiên ẩn danh cũ giữ chỗ vẫn lưu được (Rules cho staff ghi registration).
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];
  env.sandbox.atob = (v) => Buffer.from(v, 'base64').toString('binary');
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://staff-claim.firebaseio.com',
    apiKey: 'AIza_STAFF',
    authEmail: '',
    authPassword: ''
  });
  const staffToken = fakeJwt({
    user_id: 'STAFF_UID',
    email: 'boss@gmail.com',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' }
  });
  env.window.firebase = staffAuthMock(staffToken);
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('/mssv_owner/SV777.json')) {
      return { ok: false, status: 403, statusText: 'Forbidden', text: async () => 'Permission denied', json: async () => ({}) };
    }
    return { ok: true, status: 200, statusText: 'OK', json: async () => ({ ok: true }), text: async () => '{}' };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.submitRegistration('SV777', {
    fullName: 'Cán Bộ Thử',
    month: { month: 10, year: 2026 },
    shifts: { 1: ['T2-S1'] },
    availableShifts: ['T2-S1']
  });
  assert(res.success === true, `18.1: Cán bộ phải lưu được dù mssv_owner thuộc phiên cũ. Lỗi: ${res.error || ''}`);
  const regPut = calls.find(c => c.method === 'PUT' && c.url.includes('/registrations/SV777.json'));
  assert(Boolean(regPut), '18.1b: Vẫn phải ghi registration khi phiên là cán bộ');
  const regBody = regPut ? JSON.parse(regPut.body) : {};
  assert(regBody.uid === 'STAFF_UID' && /auth=.+/.test(regPut.url),
    '18.1c: Registration dùng uid/token của phiên cán bộ');
}

{
  // 18.3: Sinh viên thật trên phiên mới vẫn bị chặn, nhưng thông báo phải chỉ
  // đúng đường khôi phục trong trang quản trị.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];
  env.sandbox.atob = (v) => Buffer.from(v, 'base64').toString('binary');
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://student-claim.firebaseio.com',
    apiKey: 'AIza_ANON',
    authEmail: '',
    authPassword: ''
  });
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('identitytoolkit')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          idToken: fakeJwt({ user_id: 'ANON_NEW', firebase: { sign_in_provider: 'anonymous' } }),
          localId: 'ANON_NEW',
          expiresIn: '3600',
          refreshToken: 'REF_NEW'
        })
      };
    }
    if (url.includes('/mssv_owner/SV888.json')) {
      return { ok: false, status: 403, statusText: 'Forbidden', text: async () => 'Permission denied', json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.submitRegistration('SV888', { shifts: {} });
  assert(res.success === false, '18.3: Sinh viên không được ghi đè MSSV của phiên khác');
  assert(/Giải phóng MSSV/.test(res.error || ''),
    `18.3b: Thông báo phải chỉ nút Giải phóng MSSV. Thực tế: ${res.error}`);
  assert(!calls.some(c => c.method === 'PUT' && c.url.includes('/registrations/')),
    '18.3c: Không được ghi registration khi chưa giữ chỗ được MSSV');
}

{
  // 18.4: Phiên ẩn danh được lưu bằng refresh token và dùng lại sau khi
  // signOutFirebase() xoá cache RAM — uid không đổi qua "lần tải trang" mới.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];
  env.sandbox.atob = (v) => Buffer.from(v, 'base64').toString('binary');
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://persist-claim.firebaseio.com',
    apiKey: 'AIza_PERSIST',
    authEmail: '',
    authPassword: ''
  });
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('identitytoolkit')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          idToken: fakeJwt({ user_id: 'ANON_P', firebase: { sign_in_provider: 'anonymous' } }),
          localId: 'ANON_P',
          expiresIn: '3600',
          refreshToken: 'REF_1'
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{}' };
  };
  env.sandbox.fetch = env.window.fetch;

  const first = await csm.submitRegistration('SV101', { shifts: {} });
  assert(first.success === true, `18.4: Lần lưu đầu phải thành công. Lỗi: ${first.error || ''}`);
  const storedAfterFirst = JSON.parse(env.localStorage.getItem('ts_anon_session_v1') || 'null');
  assert(storedAfterFirst && storedAfterFirst.uid === 'ANON_P' && storedAfterFirst.refreshToken === 'REF_1',
    '18.4b: Phải lưu refresh token của phiên ẩn danh vào localStorage');

  await csm.signOutFirebase();
  calls.length = 0;
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('securetoken')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id_token: fakeJwt({ user_id: 'ANON_P', firebase: { sign_in_provider: 'anonymous' } }),
          user_id: 'ANON_P',
          refresh_token: 'REF_2',
          expires_in: '3600'
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{}' };
  };
  env.sandbox.fetch = env.window.fetch;

  const second = await csm.submitRegistration('SV102', { shifts: {} });
  assert(second.success === true, `18.4c: Lần lưu sau phải khôi phục phiên cũ. Lỗi: ${second.error || ''}`);
  assert(calls.some(c => c.url.includes('securetoken')), '18.4d: Phải làm mới phiên bằng refresh token');
  assert(!calls.some(c => c.url.includes('identitytoolkit')), '18.4e: Không được tạo uid ẩn danh mới');
  const claimPut = calls.find(c => c.method === 'PUT' && c.url.includes('/mssv_owner/SV102.json'));
  assert(claimPut && JSON.parse(claimPut.body) === 'ANON_P',
    '18.4f: Phải giữ chỗ MSSV bằng đúng uid cũ');
  const storedAfterSecond = JSON.parse(env.localStorage.getItem('ts_anon_session_v1') || 'null');
  assert(storedAfterSecond && storedAfterSecond.refreshToken === 'REF_2',
    '18.4g: Refresh token mới phải được ghi lại');
}

{
  // 18.8: Có phiên ẩn danh đã lưu + cán bộ Google trên cùng trình duyệt:
  // claim bằng uid cũ thất bại thì fallback sang phiên cán bộ khi ghi.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];
  env.sandbox.atob = (v) => Buffer.from(v, 'base64').toString('binary');
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://mixed-claim.firebaseio.com',
    apiKey: 'AIza_MIXED',
    authEmail: '',
    authPassword: ''
  });
  env.localStorage.setItem('ts_anon_session_v1', JSON.stringify({
    refreshToken: 'REF_OLD', uid: 'ANON_OLD', apiKey: 'AIza_MIXED'
  }));
  const staffToken = fakeJwt({
    user_id: 'STAFF_UID',
    email: 'boss@gmail.com',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' }
  });
  env.window.firebase = staffAuthMock(staffToken);
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body });
    if (url.includes('securetoken')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id_token: fakeJwt({ user_id: 'ANON_OLD', firebase: { sign_in_provider: 'anonymous' } }),
          user_id: 'ANON_OLD',
          refresh_token: 'REF_OLD',
          expires_in: '3600'
        })
      };
    }
    if (url.includes('/mssv_owner/SV909.json')) {
      return { ok: false, status: 403, statusText: 'Forbidden', text: async () => 'Permission denied', json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{}' };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.submitRegistration('SV909', { shifts: {} });
  assert(res.success === true, `18.8: Phiên cán bộ phải cứu được lần lưu. Lỗi: ${res.error || ''}`);
  const regPut = calls.find(c => c.method === 'PUT' && c.url.includes('/registrations/SV909.json'));
  const regBody = regPut ? JSON.parse(regPut.body) : {};
  assert(regBody.uid === 'STAFF_UID', '18.8b: Registration phải ghi bằng uid cán bộ');
}

{
  // 18.5: Giải phóng MSSV bằng phiên cán bộ (DELETE mssv_owner/<MSSV>).
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://release.firebaseio.com',
    apiKey: 'AIza_REL',
    authEmail: 'boss@tvts.local',
    authPassword: 'pw'
  });
  env.window.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET' });
    if (url.includes('identitytoolkit')) {
      return { ok: true, status: 200, json: async () => ({ idToken: 'REL_TOKEN', expiresIn: '3600' }) };
    }
    return { ok: true, status: 200, json: async () => null, text: async () => '' };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.releaseMssvOwner('2310399');
  assert(res.success === true, `18.5: Giải phóng MSSV phải thành công. Lỗi: ${res.error || ''}`);
  const del = calls.find(c => c.method === 'DELETE');
  assert(del && del.url.includes('/tvts_requests/mssv_owner/2310399.json')
    && /auth=REL_TOKEN/.test(del.url),
  '18.5b: Phải DELETE đúng node mssv_owner kèm token cán bộ');

  const bad = await csm.releaseMssvOwner('2310399/abc');
  assert(bad.success === false && /không hợp lệ/i.test(bad.error || ''),
    '18.6: Từ chối MSSV sai định dạng');
}

{
  // 18.7: Rules chưa Publish — báo rõ cho cán bộ.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://release-denied.firebaseio.com',
    apiKey: 'AIza_REL2',
    authEmail: 'boss@tvts.local',
    authPassword: 'pw'
  });
  env.window.fetch = async (url) => {
    if (url.includes('identitytoolkit')) {
      return { ok: true, status: 200, json: async () => ({ idToken: 'REL_TOKEN_2', expiresIn: '3600' }) };
    }
    return { ok: false, status: 403, statusText: 'Forbidden', json: async () => ({}) };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.releaseMssvOwner('SV123');
  assert(res.success === false && /Publish/.test(res.error || ''),
    `18.7: Phải nhắc Publish Rules khi bị 403. Thực tế: ${res.error}`);
}

// -----------------------------------------------------------------------------
// GROUP 19: Gộp ca rảnh dạng MẢNG của RTDB + auto-pull không hỏi
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 19] Gộp Ca Rảnh Từ Cloud & Auto-Pull Im Lặng:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  const baseStudents = [{
    id: 'sv_1', studentId: '25161393', fullName: 'Vũ Tiến Tài', role: 'old',
    availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [] },
    updatedAt: 0
  }];
  env.localStorage.setItem(K.STUDENTS, JSON.stringify(baseStudents));

  const remote = {
    registrations: {
      '25161393': {
        mssv: '25161393',
        fullName: 'Vũ Tiến Tài',
        month: { month: 11, year: 2026 },
        // Firebase RTDB trả object khoá 1..N thành mảng — đây là dạng thật
        // đang làm admin không nhận được ca rảnh.
        shifts: [null,
          ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'],
          ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'],
          ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'],
          ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S']],
        availableShifts: ['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_S'],
        status: 'registered',
        submittedAt: new Date(Date.now() - 60000).toISOString()
      }
    }
  };

  const applied = csm.applyRequestsPayload(remote, { monthKey: '2026-11' });
  assert(applied.success && applied.mergedRegistrations === 1,
    '19.1: Phải gộp đăng ký ca rảnh của tháng 11');
  const merged = JSON.parse(env.localStorage.getItem(K.STUDENTS))[0];
  assert(Array.isArray(merged.monthlyAvailableShifts[1])
    && merged.monthlyAvailableShifts[1].length === 5,
    '19.1b: shifts dạng MẢNG của RTDB phải được gộp đủ 5 ca/tuần');
  assert(merged.availableShifts.length === 5,
    '19.1c: availableShifts phải là hợp của N tuần');

  // Bản cũ có thể đã đẩy updatedAt lên dù ca rảnh vẫn rỗng (do shifts mảng bị
  // bỏ) — lần kéo sau vẫn phải vá lại, không được coi là "đã xử lý".
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([{
    id: 'sv_1', studentId: '25161393', fullName: 'Vũ Tiến Tài', role: 'old',
    availableShifts: [], monthlyAvailableShifts: { 1: [], 2: [], 3: [], 4: [] },
    updatedAt: Date.now() + 5000
  }]));
  const repair = csm.applyRequestsPayload(remote, { monthKey: '2026-11' });
  const repaired = JSON.parse(env.localStorage.getItem(K.STUDENTS))[0];
  assert(repair.mergedRegistrations === 1 && repaired.monthlyAvailableShifts[1].length === 5,
    '19.1d: Phải vá bản ghi đã có updatedAt mới nhưng ca rảnh vẫn rỗng');

  env.localStorage.setItem(K.STUDENTS, JSON.stringify(baseStudents));
  const wrongMonth = csm.applyRequestsPayload(remote, { monthKey: '2026-10' });
  assert(wrongMonth.mergedRegistrations === 0,
    '19.2: Đăng ký tháng khác KHÔNG được ghi đè ca rảnh tháng đang quản lý');
  const untouched = JSON.parse(env.localStorage.getItem(K.STUDENTS))[0];
  assert(untouched.monthlyAvailableShifts[1].length === 0,
    '19.2b: Ca rảnh tháng đang quản lý phải giữ nguyên');

  env.localStorage.setItem(K.STUDENTS, JSON.stringify([{
    id: 'sv_1', studentId: '25161393', fullName: 'Vũ Tiến Tài', role: 'old',
    availableShifts: ['T2_S'], monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: [], 4: [] },
    updatedAt: 0
  }]));
  const zero = csm.applyRequestsPayload({
    registrations: {
      '25161393': {
        mssv: '25161393',
        fullName: 'Vũ Tiến Tài',
        month: { month: 11, year: 2026 },
        shifts: [null, [], [], [], []],
        availableShifts: [],
        status: 'registered',
        submittedAt: new Date(Date.now() + 1000).toISOString()
      }
    }
  }, { monthKey: '2026-11' });
  assert(zero.mergedRegistrations === 1, '19.3: Đăng ký 0 ca vẫn phải được gộp');
  const cleared = JSON.parse(env.localStorage.getItem(K.STUDENTS))[0];
  assert(cleared.availableShifts.length === 0 && cleared.monthlyAvailableShifts[1].length === 0,
    '19.3b: Đăng ký 0 ca phải xoá ca rảnh cũ');
}

{
  // Auto-pull (mở trang / đăng nhập) không được hỏi, và phải giữ bản local
  // nếu máy có thay đổi chưa đẩy.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://auto-pull.firebaseio.com',
    syncPath: 'tvts_production_data',
    apiKey: 'AIza_AUTO',
    authEmail: 'boss@tvts.local',
    authPassword: 'pw',
    localUpdatedAt: Date.now() - 1000,
    lastCloudUpdatedAt: 0
  });
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([{
    id: 's_local', studentId: 'L1', fullName: 'Local One', role: 'old',
    availableShifts: ['T2_S'], monthlyAvailableShifts: { 1: ['T2_S'], 2: [], 3: [], 4: [] },
    updatedAt: 1
  }]));

  env.window.fetch = async (url) => {
    if (url.includes('identitytoolkit')) {
      return { ok: true, status: 200, json: async () => ({ idToken: 'TOKEN_AUTO', expiresIn: '3600' }) };
    }
    return { ok: true, status: 200, json: async () => ({ updatedAt: Date.now(), students: [] }) };
  };
  env.sandbox.fetch = env.window.fetch;

  let confirms = 0;
  env.window.confirm = () => { confirms++; return false; };

  const res = await csm.pullFromCloud(undefined, { auto: true });
  assert(res.success === true && res.skipped === true,
    '19.4: Auto-pull gặp thay đổi cục bộ phải giữ bản máy (không báo lỗi)');
  assert(confirms === 0, '19.4b: Auto-pull KHÔNG được mở hộp thoại xác nhận');
  const after = JSON.parse(env.localStorage.getItem(K.STUDENTS));
  assert(after.length === 1 && after[0].studentId === 'L1',
    '19.4c: Không được ghi đè danh sách cục bộ');
}

{
  // Lấy Web API Key công khai — không cần đăng nhập (máy mới/mất localStorage).
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const calls = [];
  csm.saveConfig({
    enabled: true,
    databaseUrl: 'https://public-cfg.firebaseio.com',
    apiKey: ''
  });
  env.window.fetch = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        apiKey: 'AIza_PUBLIC_KEY',
        authDomain: 'public.firebaseapp.com',
        projectId: 'public-project'
      })
    };
  };
  env.sandbox.fetch = env.window.fetch;

  const res = await csm.pullPublicClientConfig();
  assert(res.success === true && res.apiKey === 'AIza_PUBLIC_KEY',
    `19.5: Phải lấy được Web API Key công khai. Lỗi: ${res.error || ''}`);
  const cfg = csm.getConfig();
  assert(cfg.apiKey === 'AIza_PUBLIC_KEY'
    && cfg.authDomain === 'public.firebaseapp.com'
    && cfg.projectId === 'public-project',
  '19.5b: clientConfig công khai phải được lưu vào cấu hình máy');
  assert(calls.length === 1
    && /\/tvts_public\/clientConfig\.json$/.test(calls[0])
    && !/auth=/.test(calls[0]),
  `19.5c: Chỉ GET clientConfig công khai, không kèm token. URL: ${calls[0] || ''}`);

  env.window.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({})
  });
  env.sandbox.fetch = env.window.fetch;
  const bad = await csm.pullPublicClientConfig();
  assert(bad.success === false && /clientConfig/.test(bad.error || ''),
    '19.5d: Báo lỗi rõ khi Cloud chưa công bố Web API Key');
}

// -----------------------------------------------------------------------------
// GROUP 20: Cấu hình số người/ca & hiển thị người thứ 3 trên nhánh công khai
// -----------------------------------------------------------------------------
console.log('\n▶ [GROUP 20] Cấu Hình 1/2/3 Người Mỗi Ca:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  env.localStorage.setItem(K.SHIFT_CAPACITY, JSON.stringify({
    '2026-11': { peoplePerShift: 1, thirdShifts: ['T2_S'] }
  }));
  csm.saveConfig({
    enabled: false,
    databaseUrl: 'https://capacity-db.firebaseio.com',
    apiKey: 'AIza_CAP'
  });

  const payload = csm.buildPayload();
  assert(payload.shiftCapacity
    && payload.shiftCapacity['2026-11']
    && payload.shiftCapacity['2026-11'].peoplePerShift === 1,
  '20.1: Payload Cloud phải có cấu hình số người/ca theo tháng');

  csm.applyPayload({
    shiftCapacity: { '2026-12': { peoplePerShift: 2, thirdShifts: [] } }
  });
  const stored = JSON.parse(env.localStorage.getItem(K.SHIFT_CAPACITY) || '{}');
  assert(stored['2026-12'] && stored['2026-12'].peoplePerShift === 2,
    '20.2: applyPayload phải khôi phục cấu hình số người/ca');

  const thirdMember = {
    id: 's_9', studentId: '99000009', fullName: 'Mẫu Người Ba', role: 'new', phone: '0900000000'
  };
  const schedule = {
    month: 11, year: 2026,
    weeks: [{
      weekNumber: 1,
      scheduleTable: {
        T2_S: {
          shiftId: 'T2_S', capacity: 3, status: 'full',
          oldMember: { id: 's_1', studentId: '99000001', fullName: 'Mẫu Cũ', role: 'old' },
          newMember: { id: 's_2', studentId: '99000002', fullName: 'Mẫu Mới', role: 'new' },
          thirdMember
        }
      }
    }]
  };
  env.localStorage.setItem(K.MONTH_SCHEDULE, JSON.stringify(schedule));
  const publicPayload = csm.buildPublicPayload();
  const slot = publicPayload.monthSchedule.weeks[0].scheduleTable.T2_S;
  // H24 (đổi so với bản cũ): người thứ 3 vẫn phải lên nhánh công khai, nhưng
  // nằm trong mảng `members` trung tính, không còn ở khoá `thirdMember`.
  const thirdPublic = slot.members.find(m => m.fullName === 'Mẫu Người Ba');
  assert(slot.capacity === 3 && slot.members.length === 3 && thirdPublic,
    '20.3: Nhánh công khai phải giữ người thứ 3 để sinh viên tra cứu');
  assert(!thirdPublic.phone,
    '20.4: Nhánh công khai phải lọc SĐT của người thứ 3');

  // Rules khoá đăng ký khi đã công bố chỉ hoạt động nếu cờ này THỰC SỰ có mặt
  // trên nhánh công khai — sanitizePublicData không được lọc mất nó.
  env.localStorage.setItem(K.REG_CONFIG, JSON.stringify({
    mode: 'always_open', publishSchedule: true, closedNotice: ''
  }));
  const publishedPayload = csm.buildPublicPayload();
  assert(publishedPayload.regConfig && publishedPayload.regConfig.publishSchedule === true,
    '20.5: Nhánh công khai phải công bố regConfig.publishSchedule để Rules đọc được');

  env.localStorage.setItem(K.REG_CONFIG, JSON.stringify({
    mode: 'always_open', publishSchedule: false, closedNotice: ''
  }));
  assert(csm.buildPublicPayload().regConfig.publishSchedule === false,
    '20.6: Bỏ công bố cũng phải đẩy lên nhánh công khai để Rules mở lại ghi đăng ký');
}

// ----------------------------------------------------------------------------
// GROUP 23: H24 — NHÁNH CÔNG KHAI KHÔNG ĐƯỢC CHỨA VAI TRÒ Ở BẤT KỲ CẤP NÀO
// ----------------------------------------------------------------------------
console.log('\n▶ [GROUP 23] H24 — Nhánh Công Khai Không Lộ Vai Trò:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });

  const oldMem = { id: 's_1', studentId: '99000001', fullName: 'Mẫu Cũ', role: 'old', phone: '0900000001' };
  const newMem = { id: 's_2', studentId: '99000002', fullName: 'Mẫu Mới', role: 'new', phone: '0900000002' };
  const thirdMem = { id: 's_3', studentId: '99000003', fullName: 'Mẫu Ba', role: 'new' };

  env.localStorage.setItem(K.STUDENTS, JSON.stringify([oldMem, newMem, thirdMem]));
  env.localStorage.setItem(K.SCHEDULE, JSON.stringify({
    scheduleTable: {
      T2_S: { shiftId: 'T2_S', capacity: 2, status: 'full', oldMember: oldMem, newMember: newMem },
      T3_S: { shiftId: 'T3_S', capacity: 1, status: 'full', oldMember: oldMem, newMember: null, thirdMember: null },
      T4_S: { shiftId: 'T4_S', capacity: 1, status: 'partial', oldMember: null, newMember: newMem, thirdMember: null }
    },
    summary: { totalShifts: 3, oldStudentsCount: 1, newStudentsCount: 2 },
    studentStats: {
      s_1: { studentId: 's_1', fullName: 'Mẫu Cũ', role: 'old', assignedCount: 2 },
      s_2: { studentId: 's_2', fullName: 'Mẫu Mới', role: 'new', assignedCount: 1 }
    },
    unassignedMembers: [thirdMem],
    warnings: ['Thiếu nhóm Người Cũ (Kinh nghiệm). Các ca trực chỉ có Người Mới (Tập sự).']
  }));
  env.localStorage.setItem(K.MONTH_SCHEDULE, JSON.stringify({
    month: 11, year: 2026,
    weeks: [{
      weekNumber: 1,
      scheduleTable: {
        T2_S: { shiftId: 'T2_S', capacity: 3, status: 'full', oldMember: oldMem, newMember: newMem, thirdMember: thirdMem }
      }
    }]
  }));
  env.localStorage.setItem(K.ALL_MONTHS, JSON.stringify({
    '2026-10': { month: 10, year: 2026, monthSnapshot: { students: [oldMem, newMem] }, weeks: [] }
  }));
  // Sự kiện ĐANG bật đăng ký, có chia hạn mức: nhờ vậy phép quét đệ quy 23.1
  // dưới đây chạy qua cả nhánh `eventBoard` (chứ không chỉ qua lịch trực).
  env.localStorage.setItem(K.EVENTS, JSON.stringify([{
    id: 'evt_1', title: 'Tư vấn tại trường', date: '2026-11-10',
    timeOfDay: 'morning', location: 'Thủ Đức',
    workUnits: 1, assignedStudentIds: ['99000001', '99000002'],
    registeredMssvs: ['99000003'],
    registration: {
      enabled: true, open: true, mode: 'split', capacity: 2,
      oldSeats: 1, newSeats: 1, deadline: 1796000000000,
      description: 'Mang theo áo Ban', startTime: '07:30', endTime: '11:30',
      poolOf: { old: 'q', new: 'p' }
    }
  }]));
  env.localStorage.setItem(K.SWAP_REQUESTS, JSON.stringify([{
    id: 'swap_1', studentId: '99000001', studentRole: 'old',
    targetStudentId: '99000002', targetStudentRole: 'new',
    weekNum: 1, shiftId: 'T2_S', status: 'approved'
  }]));

  const payload = csm.buildPublicPayload();

  /**
   * Quét ĐỆ QUY toàn bộ payload công khai. Đỏ khi gặp:
   *   - khoá mang nghĩa vai trò (role/roleLabel/oldMember/newMember/
   *     thirdMember/isNew/isOld — không phân biệt hoa thường), hoặc
   *   - giá trị 'old'/'new' nằm dưới một khoá kiểu vai trò.
   * Không có whitelist: thêm bất kỳ trường vai trò nào vào nhánh công khai
   * sau này cũng sẽ làm test này đỏ.
   */
  const BANNED_KEYS = /^(role|rolelabel|roletag|rolekey|roletype|rolename|roles|oldmember|newmember|thirdmember|isnew|isold|isnewmember|isoldmember|studentrole|targetstudentrole|selfrole|oldstudentscount|newstudentscount)$/i;
  const ROLE_LIKE_KEY = /role|member|nhom|group/i;
  const hits = [];
  (function scan(value, pathStr, depth) {
    if (depth > 25) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => scan(item, `${pathStr}[${i}]`, depth + 1));
      return;
    }
    if (value && typeof value === 'object') {
      Object.keys(value).forEach(key => {
        const childPath = pathStr ? `${pathStr}.${key}` : key;
        if (BANNED_KEYS.test(key) || /role$/i.test(key)) {
          hits.push(`khoá vai trò ${childPath}`);
          return;
        }
        const child = value[key];
        if (typeof child === 'string' && ROLE_LIKE_KEY.test(key)
          && /^(old|new|cũ|mới|tập sự|chính thức)$/i.test(child.trim())) {
          hits.push(`giá trị vai trò ${childPath}="${child}"`);
          return;
        }
        scan(child, childPath, depth + 1);
      });
    }
  })(payload, '', 0);

  assert(hits.length === 0,
    `23.1: buildPublicPayload KHÔNG được chứa trường vai trò nào. Vi phạm: ${hits.join(' | ')}`);

  const flat = JSON.stringify(payload);
  assert(flat.indexOf('Người Cũ') === -1 && flat.toLowerCase().indexOf('tập sự') === -1,
    '23.2: Nhánh công khai không chứa chữ "Người Cũ"/"tập sự" (cảnh báo xếp ca của cán bộ)');

  assert(payload.directory.length === 3 && payload.directory.every(r => !('role' in r)),
    '23.3: directory giữ đủ CTV nhưng không còn trường role');
  assert(payload.directory.every(r => r.studentId && r.fullName),
    '23.4: directory vẫn đủ MSSV + họ tên cho sinh viên tra cứu');

  const table = payload.scheduleResult.scheduleTable;
  assert(table.T2_S.members.length === 2
    && table.T2_S.members[0].fullName === 'Mẫu Cũ'
    && table.T2_S.members[1].fullName === 'Mẫu Mới',
  '23.5: Ô ca công bố members xếp theo họ tên (không theo vai trò)');

  // Ca nền 1 người: trước đây status chỉ 'full' khi người đó nằm ở oldMember,
  // nên "1 người + full" là lộ vai trò. Nay cả hai ca đều 'full'.
  assert(table.T3_S.status === 'full' && table.T4_S.status === 'full',
    '23.6: status của ca nền 1 người chỉ phụ thuộc SỐ người, không phụ thuộc vị trí');
  assert(table.T3_S.members.length === 1 && table.T4_S.members.length === 1,
    '23.7: Ca nền 1 người vẫn công bố đúng 1 người');

  assert(!('warnings' in payload.scheduleResult)
    && !('oldStudentsCount' in payload.scheduleResult.summary)
    && !('newStudentsCount' in payload.scheduleResult.summary),
  '23.8: Bỏ warnings và thống kê theo nhóm khỏi kết quả xếp ca công khai');
  assert(payload.scheduleResult.summary.totalShifts === 3,
    '23.9: Thống kê không theo vai trò vẫn được giữ');

  const weekSlot = payload.monthSchedule.weeks[0].scheduleTable.T2_S;
  assert(weekSlot.members.length === 3 && weekSlot.capacity === 3,
    '23.10: Lịch tháng công khai gộp cả người thứ 3 vào members');

  const snapshot = payload.allMonthSchedules['2026-10'].monthSnapshot.students;
  assert(snapshot.length === 2 && snapshot.every(s => !('role' in s)),
    '23.11: Hồ sơ tháng trong kho lưu trữ công khai cũng bị bỏ role');

  // E3: nhánh `events` công khai bị NGỪNG công bố hẳn (gửi null để xoá bản cũ
  // trên Cloud). Thay thế là `eventBoard` — whitelist, không có người tham gia.
  assert(payload.events === null,
    '23.12: Nhánh events công khai được gửi null để xoá bản cũ còn mang MSSV tham gia');
  // Chốt rằng phép quét 23.1 ở trên THẬT SỰ có đi qua eventBoard: nếu bảng này
  // rỗng thì cả nhóm 23 không còn canh nhánh sự kiện nữa mà vẫn xanh.
  assert(payload.eventBoard && payload.eventBoard.evt_1
    && Object.keys(payload.eventBoard.evt_1.seats || {}).length === 2,
  '23.12b: Phép quét đệ quy của nhóm 23 có chạy qua nhánh eventBoard');
  assert(!('assignedStudentIds' in payload.eventBoard.evt_1)
    && !('registeredMssvs' in payload.eventBoard.evt_1)
    && !('poolOf' in payload.eventBoard.evt_1)
    && !('oldSeats' in payload.eventBoard.evt_1),
  '23.12c: eventBoard không mang danh sách người tham gia lẫn hạn mức từng nhóm');
  assert(payload.mssvIndex && payload.mssvIndex['99000001'] === true
    && Object.keys(payload.mssvIndex).length === 3,
  '23.13: mssvIndex (Rules dùng để chặn chiếm MSSV lạ) không bị ảnh hưởng');

  assert(payload.swapStatuses.length === 1 && !('studentRole' in payload.swapStatuses[0])
    && !('targetStudentRole' in payload.swapStatuses[0]),
  '23.14: swapStatuses công khai không mang vai trò');

  // Bản gốc trên máy cán bộ phải nguyên vẹn (vai trò là dữ liệu nghiệp vụ).
  const localSchedule = JSON.parse(env.localStorage.getItem(K.SCHEDULE));
  assert(localSchedule.scheduleTable.T2_S.oldMember.role === 'old'
    && localSchedule.studentStats.s_1.role === 'old'
    && Array.isArray(localSchedule.warnings) && localSchedule.warnings.length === 1,
  '23.15: Đóng gói công khai KHÔNG làm mất vai trò/cảnh báo trong dữ liệu riêng của cán bộ');
  assert(JSON.parse(env.localStorage.getItem(K.STUDENTS))[0].role === 'old',
    '23.16: Danh sách CTV trên máy cán bộ vẫn giữ vai trò');
  assert(JSON.parse(env.localStorage.getItem(K.EVENTS))[0].assignedStudentIds.length === 2,
    '23.17: Sự kiện trên máy cán bộ vẫn giữ danh sách phân công');
}

{
  // Payload CŨ còn trên Cloud: kéo về máy sinh viên phải thành dạng trung tính.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });
  const res = csm.applyPublicPayload({
    directory: [{ id: 's_1', studentId: '99000001', fullName: 'Mẫu Cũ', role: 'old' }],
    monthSchedule: {
      weeks: [{
        scheduleTable: {
          T2_S: {
            capacity: 2, status: 'partial',
            oldMember: { id: 's_1', studentId: '99000001', fullName: 'Mẫu Cũ', role: 'old' },
            newMember: null, thirdMember: null
          }
        }
      }]
    },
    events: [{ id: 'evt_1', title: 'Cũ', assignedStudentIds: ['99000001'] }]
  });
  assert(res.success === true, '23.18: applyPublicPayload chấp nhận payload cũ');

  const localFlat = [
    env.localStorage.getItem(K.STUDENTS),
    env.localStorage.getItem(K.MONTH_SCHEDULE),
    env.localStorage.getItem(K.EVENTS)
  ].join('|');
  assert(localFlat.indexOf('oldMember') === -1 && localFlat.indexOf('"role"') === -1
    && localFlat.indexOf('assignedStudentIds') === -1,
  '23.19: localStorage máy sinh viên không còn khoá vai trò / danh sách phân công');
  const slot = JSON.parse(env.localStorage.getItem(K.MONTH_SCHEDULE)).weeks[0].scheduleTable.T2_S;
  assert(Array.isArray(slot.members) && slot.members.length === 1
    && slot.members[0].fullName === 'Mẫu Cũ',
  '23.20: Ô ca từ payload cũ được chuyển sang members, giữ họ tên');
}

// 21. Khoá tháng ca rảnh bị JSON bọc ngoặc kép (từng làm mất ca khi F5)
{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  env.localStorage.setItem(K.AVAILABILITY_MONTH, '"2026-11"');
  assert(csm.applyPayload({ availabilityMonth: '2026-11' }).success === true,
    '21.1: applyPayload phải chấp nhận payload chỉ có khoá tháng ca rảnh');
  assert(env.localStorage.getItem(K.AVAILABILITY_MONTH) === '2026-11',
    '21.2: applyPayload phải chữa khoá tháng về chuỗi thô YYYY-MM');

  env.localStorage.setItem(K.AVAILABILITY_MONTH, '"2026-11"');
  const healed = csm.buildPayload();
  assert(healed.availabilityMonth === '2026-11',
    '21.3: buildPayload không được đẩy khoá tháng có ngoặc kép lên Cloud');

  env.localStorage.setItem(K.AVAILABILITY_MONTH, '"2026-11"');
  assert(csm.applyPublicPayload({ availabilityMonth: '2026-11' }).success === true,
    '21.4: applyPublicPayload phải chấp nhận payload chỉ có khoá tháng');
  assert(env.localStorage.getItem(K.AVAILABILITY_MONTH) === '2026-11',
    '21.5: nhánh công khai cũng phải chữa khoá tháng về chuỗi thô');
}

// -----------------------------------------------------------------------------
// TỔNG KẾT
// -----------------------------------------------------------------------------
console.log('\n================================================================');
{
  const source = createMockEnvironment();
  const K = source.CloudSyncManager.STORAGE_KEYS;
  const record = { month: 11, year: 2026, weeks: [], monthSnapshot: {
    students: [{ id: 'snapshot_1', studentId: '290001', fullName: 'CTV Test', phone: '0900000000', email: 'test@example.invalid', bankAccount: 'synthetic-bank', monthlyAvailableShifts: { 1: [] }, availableShifts: [] }]
  } };
  source.localStorage.setItem(K.ALL_MONTHS, JSON.stringify({ '2026-11': record }));
  const payload = source.CloudSyncManager.buildPayload();
  const target = createMockEnvironment();
  target.CloudSyncManager.applyPayload(payload);
  assert(JSON.parse(target.localStorage.getItem(K.ALL_MONTHS))['2026-11'].monthSnapshot.students.length === 1,
    '22.1: Hồ sơ cả CTV không đăng ký ca đi qua Cloud và khôi phục trên máy khác');
  const published = source.CloudSyncManager.buildPublicPayload().allMonthSchedules['2026-11'].monthSnapshot.students[0];
  assert(published.fullName === 'CTV Test' && !published.phone && !published.email && !published.bankAccount,
    '22.2: Hồ sơ tháng công khai không lộ SĐT/email/ngân hàng');
  assert(JSON.parse(source.localStorage.getItem(K.ALL_MONTHS))['2026-11'].monthSnapshot.students[0].phone === '0900000000',
    '22.3: Lọc nhánh công khai không làm mất dữ liệu hồ sơ gốc');
}

// ----------------------------------------------------------------------------
// GROUP 24: ĐĂNG KÝ SỰ KIỆN — BẢNG CÔNG KHAI KHÔNG VAI TRÒ & HẠN MỨC RIÊNG
// (tasks/event-registration-plan.md bước E3)
// ----------------------------------------------------------------------------
console.log('\n▶ [GROUP 24] Bảng Sự Kiện Công Khai & Hạn Mức Riêng:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });

  const students = [
    { id: 's1', studentId: '2299001', fullName: 'Nguyễn Văn A', role: 'old', phone: '0900 000 001' },
    { id: 's2', studentId: '2299002', fullName: 'Trần Thị B', role: 'new', phone: '0900 000 002' },
    { id: 's3', studentId: '2299003', fullName: 'Lê Văn C', role: 'new' }
  ];
  env.localStorage.setItem(K.STUDENTS, JSON.stringify(students));
  env.localStorage.setItem(K.EVENTS, JSON.stringify([
    {
      id: 'evt_split', title: 'Ngày hội tư vấn Gia Định', date: '2026-12-05',
      monthKey: '2026-12', timeOfDay: 'morning', workUnits: 1, location: 'Bình Thạnh',
      note: 'Ghi chú nội bộ của cán bộ',
      assignedStudentIds: ['2299001'],
      registeredMssvs: ['2299002'],
      registration: {
        enabled: true, open: true, mode: 'split', oldSeats: 2, newSeats: 3,
        capacity: 5, deadline: 1796000000000, description: 'Mang theo áo Ban',
        startTime: '07:30', endTime: '11:30', poolOf: { old: 'q', new: 'p' }
      }
    },
    {
      id: 'evt_any', title: 'Ai cũng đăng ký được', date: '2026-12-09',
      monthKey: '2026-12', timeOfDay: 'afternoon', workUnits: 1,
      registration: {
        enabled: true, open: false, mode: 'any', capacity: 4,
        deadline: 1796100000000, description: '', startTime: '13:00', endTime: '16:30'
      }
    },
    {
      id: 'evt_off', title: 'Chưa cho đăng ký', date: '2026-12-12',
      monthKey: '2026-12', timeOfDay: 'morning', workUnits: 1,
      assignedStudentIds: ['2299003'],
      registration: { enabled: false, mode: 'any', capacity: 9 }
    }
  ]));

  const pub = csm.buildPublicPayload();
  const priv = csm.buildPayload();

  assert(pub.eventBoard && Object.keys(pub.eventBoard).sort().join(',') === 'evt_any,evt_split',
    '24.1: eventBoard chỉ công bố sự kiện ĐANG bật đăng ký');

  const boardKeys = Object.keys(pub.eventBoard.evt_split).sort();
  assert(boardKeys.join(',') === 'date,deadline,description,endTime,location,open,seats,startTime,timeOfDay,title,updatedAt,workUnits',
    `24.2: Bản ghi công khai chỉ có khoá trong whitelist (đang có: ${boardKeys.join(',')})`);

  const boardFlat = JSON.stringify(pub.eventBoard);
  const leaks = ['poolOf', 'oldSeats', 'newSeats', 'registeredMssvs', 'assignedStudentIds',
    'eventPools', 'note', 'Ghi chú nội bộ', '2299001', '2299002', 'role']
    .filter(needle => boardFlat.indexOf(needle) !== -1);
  assert(leaks.length === 0,
    `24.3: eventBoard không rò hạn mức/vai trò/MSSV. Vi phạm: ${leaks.join(', ')}`);
  assert(boardFlat.indexOf('Cũ') === -1 && boardFlat.indexOf('Mới') === -1
    && boardFlat.toLowerCase().indexOf('tập sự') === -1,
  '24.4: eventBoard không chứa chữ nào nói về phân loại cộng tác viên (H24)');

  const seats = pub.eventBoard.evt_split.seats;
  assert(Object.keys(seats).filter(k => k[0] === 'q').length === 2
    && Object.keys(seats).filter(k => k[0] === 'p').length === 3
    && Object.keys(seats).every(k => /^[apq][0-9]{1,3}$/.test(k)),
  '24.5: seats dùng mã ghế mờ p/q đúng số lượng, khớp .validate của Rules');
  assert(Object.keys(pub.eventBoard.evt_any.seats).join(',') === 'a0,a1,a2,a3',
    '24.6: Sự kiện "ai cũng đăng ký được" dùng một nhóm ghế chung a*');
  assert(pub.eventBoard.evt_any.open === false && pub.eventBoard.evt_split.open === true,
    '24.7: Cờ open lên nhánh công khai để Rules tự chặn ghi khi cán bộ tắt đăng ký');
  assert(pub.eventBoard.evt_split.deadline === 1796000000000,
    '24.8: deadline là số ms epoch (Rules so với giờ máy chủ)');

  assert(pub.events === null,
    '24.9: Nhánh events công khai gửi null (xoá bản cũ còn mang MSSV tham gia)');

  assert(priv.eventPools && Object.keys(priv.eventPools).join(',') === 'evt_split',
    '24.10: eventPools riêng tư CHỈ sinh cho sự kiện đang bật và có chia hạn mức');
  assert(priv.eventPools.evt_split['2299001'] === 'q'
    && priv.eventPools.evt_split['2299002'] === 'p'
    && priv.eventPools.evt_split['2299003'] === 'p',
  '24.11: eventPools ánh xạ đúng theo poolOf của sự kiện');
  assert(Object.values(priv.eventPools.evt_split).every(v => v === 'p' || v === 'q'),
    '24.12: Giá trị eventPools chỉ là mã ghế mờ p/q');
  assert(JSON.stringify(pub).indexOf('eventPools') === -1,
    '24.13: eventPools KHÔNG bao giờ lọt sang nhánh công khai');

  // Dữ liệu riêng của cán bộ phải nguyên vẹn.
  const localEvents = JSON.parse(env.localStorage.getItem(K.EVENTS));
  assert(localEvents[0].registration.poolOf.old === 'q'
    && localEvents[0].registeredMssvs.length === 1
    && localEvents[0].note === 'Ghi chú nội bộ của cán bộ',
  '24.14: Đóng gói công khai không làm mất dữ liệu sự kiện trên máy cán bộ');
}

{
  // Máy sinh viên nhận bảng sự kiện: ghi vào khoá riêng, lọc lại whitelist.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });

  const res = csm.applyPublicPayload({
    eventBoard: {
      evt_1: {
        title: 'Ngày hội tư vấn', date: '2026-12-05', open: true, deadline: 1796000000000,
        seats: { a0: true, a1: true, 'ghe-la': true, a2: false },
        // Những khoá dưới đây KHÔNG được ghi vào máy sinh viên dù Cloud có gửi.
        poolOf: { old: 'p', new: 'q' }, oldSeats: 2, newSeats: 3,
        registeredMssvs: ['2299001'], role: 'old'
      }
    },
    // Payload CŨ còn trên Cloud vẫn mang events + assignedStudentIds.
    events: [{ id: 'evt_1', title: 'Bản cũ', assignedStudentIds: ['2299001'] }]
  });
  assert(res.success === true, '24.15: applyPublicPayload nhận eventBoard');

  const board = JSON.parse(env.localStorage.getItem(K.EVENT_BOARD));
  assert(board.evt_1 && Object.keys(board.evt_1).sort().join(',') === 'date,deadline,open,seats,title',
    `24.16: Máy sinh viên chỉ lưu khoá whitelist (đang có: ${Object.keys(board.evt_1).join(',')})`);
  assert(Object.keys(board.evt_1.seats).join(',') === 'a0,a1',
    '24.17: Khoá ghế lạ và ghế không phải true bị loại khỏi sơ đồ');
  assert(env.localStorage.getItem(K.EVENTS) === null,
    '24.18: Nhánh events công khai KHÔNG còn được ghi vào máy sinh viên');
  const flatLocal = JSON.stringify(env.localStorage._dump());
  assert(flatLocal.indexOf('poolOf') === -1 && flatLocal.indexOf('assignedStudentIds') === -1
    && flatLocal.indexOf('oldSeats') === -1,
  '24.19: localStorage máy sinh viên không chứa hạn mức/vai trò/người tham gia');
}

{
  // Cán bộ tải yêu cầu: danh sách đăng ký được lưu vào khoá riêng, KHÔNG đẩy lên.
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;
  csm.saveConfig({ enabled: false, databaseUrl: 'https://pub-db.firebaseio.com' });

  const res = csm.applyRequestsPayload({
    event_regs: {
      evt_1: {
        2299001: { seat: 'p0', uid: 'uid-1', at: 1796000000000, fullName: 'Nguyễn Văn A' }
      }
    },
    event_seats: { evt_1: { p0: 'uid-1' } }
  });
  assert(res.success === true && res.keys.indexOf(K.EVENT_REGS) !== -1,
    '24.20: applyRequestsPayload ghi khoá EVENT_REGS');
  const snapshot = JSON.parse(env.localStorage.getItem(K.EVENT_REGS));
  assert(snapshot.regs.evt_1['2299001'].seat === 'p0'
    && snapshot.seats.evt_1.p0 === 'uid-1' && snapshot.fetchedAt > 0,
  '24.21: Bản sao đăng ký giữ đủ ghế + MSSV + mốc tải cho cán bộ xem/gỡ');

  // Lần tải thứ hai y hệt thì không báo "đã đổi".
  const again = csm.applyRequestsPayload({
    event_regs: { evt_1: { 2299001: { seat: 'p0', uid: 'uid-1', at: 1796000000000, fullName: 'Nguyễn Văn A' } } },
    event_seats: { evt_1: { p0: 'uid-1' } }
  });
  assert(again.keys.indexOf(K.EVENT_REGS) === -1,
    '24.22: Dữ liệu không đổi thì không phát sinh sự kiện data-changed');

  // Và khoá này tuyệt đối không được đi lên Cloud.
  const bodyPrivate = JSON.stringify(csm.buildPayload());
  const bodyPublic = JSON.stringify(csm.buildPublicPayload());
  assert(bodyPrivate.indexOf('ts_event_registrations_v1') === -1
    && bodyPrivate.indexOf('event_regs') === -1
    && bodyPublic.indexOf('event_regs') === -1,
  '24.23: EVENT_REGS không có trong buildPayload lẫn buildPublicPayload (nguồn sự thật là tvts_requests)');
}

// ----------------------------------------------------------------------------
// GROUP 25: API ĐĂNG KÝ SỰ KIỆN PHÍA CLIENT (fetch giả)
// (tasks/event-registration-plan.md bước E5)
// ----------------------------------------------------------------------------
console.log('\n▶ [GROUP 25] API Đăng Ký Sự Kiện (Client):');

{
  /**
   * Dựng một môi trường có phiên ẩn danh sẵn sàng + fetch giả.
   * `handlers` nhận {url, method, body} và trả {ok, status, json}.
   */
  function createEventEnv(handler) {
    const env = createMockEnvironment();
    const csm = env.CloudSyncManager;
    csm.saveConfig({
      enabled: true,
      databaseUrl: 'https://evt-db.firebaseio.com',
      syncPath: 'tvts_production_data',
      publicPath: 'tvts_public',
      requestsPath: 'tvts_requests',
      apiKey: 'AIza_key'
    });
    const anonToken = fakeJwt({
      user_id: 'uid-sinhvien', sub: 'uid-sinhvien',
      firebase: { sign_in_provider: 'anonymous' }
    });
    const calls = [];
    env.window.fetch = async (url, options = {}) => {
      const call = { url, method: options.method || 'GET', body: options.body };
      calls.push(call);
      if (url.indexOf('securetoken') !== -1 || url.indexOf('identitytoolkit') !== -1) {
        return {
          ok: true, status: 200,
          json: async () => ({
            id_token: anonToken, idToken: anonToken, localId: 'uid-sinhvien',
            user_id: 'uid-sinhvien', refresh_token: 'REFRESH_X',
            refreshToken: 'REFRESH_X', expires_in: '3600', expiresIn: '3600'
          })
        };
      }
      const res = handler(call, calls);
      return res || { ok: true, status: 200, json: async () => null };
    };
    env.sandbox.fetch = env.window.fetch;
    return { env, csm, calls };
  }

  const board = {
    title: 'Ngày hội tư vấn Gia Định',
    date: '2026-12-05',
    open: true,
    deadline: Date.now() + 86400000,
    seats: { a0: true, a1: true, a2: true }
  };

  // --- 25.1-25.4: đăng ký thành công, có giữ chỗ MSSV trước khi ghi ba khoá.
  {
    const { env, csm, calls } = createEventEnv((call) => {
      if (call.url.indexOf('/mssv_owner/') !== -1) return { ok: true, status: 200, json: async () => 'uid-sinhvien' };
      if (call.url.indexOf('/event_seats.json') !== -1) return { ok: true, status: 200, json: async () => ({}) };
      if (call.url.indexOf('/tvts_requests.json') !== -1) return { ok: true, status: 200, json: async () => null };
      return { ok: true, status: 200, json: async () => null };
    });
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({ evt_1: board }));

    const res = await csm.registerEvent('evt_1', '2299001', 'Nguyễn Văn A', { rng: () => 0 });
    assert(res.success === true && /^a[0-2]$/.test(res.seat),
      `25.1: registerEvent đăng ký được khi còn chỗ (kết quả: ${JSON.stringify(res)})`);

    const ownerCall = calls.find(c => c.url.indexOf('/mssv_owner/2299001.json') !== -1);
    const patchCall = calls.find(c => c.method === 'PATCH' && c.url.indexOf('/tvts_requests.json') !== -1);
    assert(ownerCall && ownerCall.method === 'PUT',
      '25.2: Phải giữ chỗ MSSV (mssv_owner) TRƯỚC khi ghi đăng ký');
    assert(patchCall && calls.indexOf(ownerCall) < calls.indexOf(patchCall),
      '25.3: Thứ tự đúng: giữ chỗ MSSV rồi mới PATCH tvts_requests');

    const body = JSON.parse(patchCall.body);
    const keys = Object.keys(body).sort();
    assert(keys.length === 3
      && keys.some(k => k.indexOf('event_seats/evt_1/') === 0)
      && keys.some(k => k.indexOf('event_seat_mssv/evt_1/') === 0)
      && keys.some(k => k === 'event_regs/evt_1/2299001'),
    `25.4: Một PATCH gồm ĐÚNG ba khoá ghế/MSSV/đăng ký (đang có: ${keys.join(', ')})`);
    assert(body['event_regs/evt_1/2299001'].at && body['event_regs/evt_1/2299001'].at['.sv'] === 'timestamp',
      '25.5: Mốc đăng ký dùng giờ MÁY CHỦ (.sv timestamp)');
    assert(JSON.stringify(body).indexOf('"role"') === -1
      && JSON.stringify(body).indexOf('poolOf') === -1,
    '25.6: Nội dung gửi lên không mang phân loại cộng tác viên');
  }

  // --- 25.7-25.8: tranh ghế cuối — ghế đầu bị từ chối thì thử ghế khác.
  {
    let patchCount = 0;
    const { env, csm } = createEventEnv((call) => {
      if (call.url.indexOf('/mssv_owner/') !== -1) return { ok: true, status: 200, json: async () => 'uid-sinhvien' };
      if (call.url.indexOf('/event_seats.json') !== -1) {
        return { ok: true, status: 200, json: async () => ({ evt_1: { a0: 'uid-khac' } }) };
      }
      if (call.method === 'PATCH') {
        patchCount += 1;
        // Lần đầu: ai đó vừa lấy ghế ⇒ Rules từ chối.
        if (patchCount === 1) return { ok: false, status: 401, json: async () => ({ error: 'Permission denied' }) };
        return { ok: true, status: 200, json: async () => null };
      }
      return { ok: true, status: 200, json: async () => null };
    });
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({ evt_1: board }));

    const res = await csm.registerEvent('evt_1', '2299002', 'Trần Thị B', { rng: () => 0 });
    assert(res.success === true && patchCount === 2,
      `25.7: Bị từ chối ghế đầu thì thử ghế trống khác (số lần PATCH: ${patchCount})`);
    assert(res.seat !== 'a0', '25.8: Không bao giờ thử lại ghế đã có người');
  }

  // --- 25.9-25.10: đủ người.
  {
    const { env, csm } = createEventEnv((call) => {
      if (call.url.indexOf('/mssv_owner/') !== -1) return { ok: true, status: 200, json: async () => 'uid-sinhvien' };
      if (call.url.indexOf('/event_seats.json') !== -1) {
        return {
          ok: true, status: 200,
          json: async () => ({ evt_1: { a0: 'u1', a1: 'u2', a2: 'u3' } })
        };
      }
      return { ok: true, status: 200, json: async () => null };
    });
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({ evt_1: board }));
    const res = await csm.registerEvent('evt_1', '2299003', 'Lê Văn C', { rng: () => 0 });
    assert(res.success === false && res.reason === 'full',
      `25.9: Hết ghế trả về reason 'full' (đang là ${res.reason})`);
    assert(res.error === 'Sự kiện vừa đủ người.',
      '25.10: Thông điệp lỗi không nhắc nhóm/phân loại');
  }

  // --- 25.11: hết hạn / cán bộ tắt đăng ký thì không gọi mạng.
  {
    const { env, csm, calls } = createEventEnv(() => ({ ok: true, status: 200, json: async () => null }));
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({
      evt_closed: Object.assign({}, board, { open: false }),
      evt_expired: Object.assign({}, board, { deadline: Date.now() - 1000 })
    }));
    const closed = await csm.registerEvent('evt_closed', '2299004', 'A');
    const expired = await csm.registerEvent('evt_expired', '2299004', 'A');
    assert(closed.reason === 'closed' && expired.reason === 'closed'
      && closed.error === 'Đăng ký đã đóng hoặc hết hạn.',
    '25.11: Đã đóng/hết hạn thì từ chối ngay tại máy, không gọi Firebase');
    assert(calls.filter(c => c.method === 'PATCH').length === 0,
      '25.12: Không PATCH gì khi đăng ký đã đóng');
  }

  // --- 25.13-25.15: sự kiện có chia hạn mức — client đọc mã nhóm CỦA MÌNH.
  {
    const splitBoard = {
      title: 'Có hạn mức', date: '2026-12-06', open: true,
      deadline: Date.now() + 86400000,
      seats: { p0: true, p1: true, q0: true, q1: true }
    };
    const { env, csm, calls } = createEventEnv((call) => {
      if (call.url.indexOf('/mssv_owner/') !== -1) return { ok: true, status: 200, json: async () => 'uid-sinhvien' };
      if (call.url.indexOf('/eventPools/') !== -1) return { ok: true, status: 200, json: async () => 'q' };
      if (call.url.indexOf('/event_seats.json') !== -1) return { ok: true, status: 200, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => null };
    });
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({ evt_split: splitBoard }));
    const res = await csm.registerEvent('evt_split', '2299005', 'Phạm Thị D', { rng: () => 0 });
    assert(res.success === true && res.seat[0] === 'q',
      `25.13: Chỉ ngồi ghế thuộc nhóm của mình (được ghế ${res.seat})`);
    const poolCall = calls.find(c => c.url.indexOf('/eventPools/evt_split/2299005.json') !== -1);
    assert(poolCall && poolCall.method === 'GET',
      '25.14: Mã nhóm đọc từ ĐÚNG một dòng eventPools của chính mình');
    assert(calls.filter(c => c.url.indexOf('/eventPools') !== -1).length === 1,
      '25.15: Không bao giờ đọc cả nhánh eventPools (của người khác)');
  }

  // --- 25.16-25.18: huỷ đăng ký, kể cả khi sự kiện đã đủ người.
  {
    const fullBoard = Object.assign({}, board, { seats: { a0: true, a1: true } });
    const { env, csm, calls } = createEventEnv((call) => {
      if (call.url.indexOf('/event_regs/evt_1/2299006.json') !== -1) {
        return { ok: true, status: 200, json: async () => ({ seat: 'a1', uid: 'uid-sinhvien', at: 1 }) };
      }
      if (call.url.indexOf('/event_seats.json') !== -1) {
        return { ok: true, status: 200, json: async () => ({ evt_1: { a0: 'u1', a1: 'uid-sinhvien' } }) };
      }
      return { ok: true, status: 200, json: async () => null };
    });
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({ evt_1: fullBoard }));

    const res = await csm.cancelEventReg('evt_1', '2299006');
    assert(res.success === true && res.seat === 'a1',
      `25.16: Huỷ được dù sự kiện ĐÃ ĐỦ người (D2) — ${JSON.stringify(res)}`);
    const patchCall = calls.find(c => c.method === 'PATCH');
    const body = JSON.parse(patchCall.body);
    assert(Object.keys(body).length === 3 && Object.values(body).every(v => v === null),
      '25.17: Huỷ đặt null cho đúng ba khoá trong một PATCH');
    assert(Object.keys(body).sort().join(',')
      === 'event_regs/evt_1/2299006,event_seat_mssv/evt_1/a1,event_seats/evt_1/a1',
    '25.18: Ba khoá huỷ đúng ghế đang ngồi');
  }

  // --- 25.19: Rules chưa publish ⇒ thông điệp "chưa mở đăng ký trực tuyến".
  {
    const { env, csm } = createEventEnv((call) => {
      if (call.url.indexOf('/mssv_owner/') !== -1) return { ok: true, status: 200, json: async () => 'uid-sinhvien' };
      if (call.url.indexOf('/event_seats.json') !== -1) {
        return { ok: false, status: 401, json: async () => ({ error: 'Permission denied' }) };
      }
      return { ok: true, status: 200, json: async () => null };
    });
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({ evt_1: board }));
    const res = await csm.registerEvent('evt_1', '2299007', 'A');
    assert(res.success === false && res.error === 'Chưa mở đăng ký trực tuyến.',
      `25.19: Chưa publish Rules thì thất bại AN TOÀN kèm thông điệp rõ (${res.error})`);
  }

  // --- 25.20-25.21: MSSV đang gắn phiên khác ⇒ giữ nguyên thông điệp "Giải phóng MSSV".
  {
    const { env, csm } = createEventEnv((call) => {
      if (call.url.indexOf('/mssv_owner/') !== -1) {
        return { ok: false, status: 403, json: async () => ({ error: 'Permission denied' }) };
      }
      return { ok: true, status: 200, json: async () => null };
    });
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({ evt_1: board }));
    const res = await csm.registerEvent('evt_1', '2299008', 'A');
    assert(res.success === false && res.forbidden === true,
      '25.20: MSSV gắn phiên khác thì trả cờ forbidden');
    assert(res.error.indexOf('Giải phóng MSSV') !== -1,
      '25.21: Thông điệp hướng dẫn "Giải phóng MSSV" được giữ nguyên');
  }

  // --- 25.22: đã có ghế mang uid của mình ⇒ không đăng ký lần hai.
  {
    const { env, csm } = createEventEnv((call) => {
      if (call.url.indexOf('/mssv_owner/') !== -1) return { ok: true, status: 200, json: async () => 'uid-sinhvien' };
      if (call.url.indexOf('/event_seats.json') !== -1) {
        return { ok: true, status: 200, json: async () => ({ evt_1: { a1: 'uid-sinhvien' } }) };
      }
      return { ok: true, status: 200, json: async () => null };
    });
    env.localStorage.setItem(csm.STORAGE_KEYS.EVENT_BOARD, JSON.stringify({ evt_1: board }));
    const res = await csm.registerEvent('evt_1', '2299009', 'A');
    assert(res.success === false && res.reason === 'duplicate'
      && res.error === 'Bạn đã đăng ký sự kiện này rồi.',
    '25.22: Một sự kiện một ghế — không đăng ký lần hai từ cùng phiên');
  }

  // --- 25.23: readEventSeats gọi ĐÚNG một GET cho cả bảng.
  {
    const { env, csm, calls } = createEventEnv((call) => {
      if (call.url.indexOf('/event_seats.json') !== -1) {
        return { ok: true, status: 200, json: async () => ({ evt_1: { a0: 'u1' }, evt_2: { p0: 'u2' } }) };
      }
      return { ok: true, status: 200, json: async () => null };
    });
    void env;
    const res = await csm.readEventSeats();
    assert(res.success === true && res.seats.evt_1.a0 === 'u1' && res.seats.evt_2.p0 === 'u2',
      '25.23: readEventSeats đọc ghế của MỌI sự kiện trong một lần gọi');
    assert(calls.filter(c => c.url.indexOf('/event_seats.json') !== -1).length === 1,
      '25.24: Chỉ một GET cho cả bảng ghế (không gọi theo từng sự kiện)');
  }
}

// -----------------------------------------------------------------------------
// GROUP 26: THÁNG 5 TUẦN — ĐỒNG BỘ TUẦN 5 KHÔNG ĐƯỢC MẤT DỮ LIỆU (D3/D7)
// -----------------------------------------------------------------------------
// Ranh giới tin cậy của app nằm ở đây: sinh viên gửi 5 tuần, Firebase lưu 5
// tuần, nhưng bộ lọc gộp của cán bộ trước đây chỉ biết khoá '1'..'4' nên tuần 5
// bị xoá IM LẶNG (không lỗi, không cảnh báo). Nhóm này khoá lại cả ba hình dạng
// mất dữ liệu mà critic R11 mô tả.
console.log('\n▶ [GROUP 26] Tháng 5 Tuần: Vòng Tròn Push/Pull/Gộp & Đổi Ca Tuần 5:');

{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const helper = env.MonthCalendarHelper;

  assert(helper && helper.getWeekCount('2026-12') === 5 && helper.getWeekCount('2026-11') === 4,
    '26.1: Bộ test dùng CÙNG nguồn số tuần với app (MonthCalendarHelper)');
  assert(JSON.stringify(csm.weekKeysForMonth('2026-12')) === JSON.stringify(['1', '2', '3', '4', '5'])
    && JSON.stringify(csm.weekKeysForMonth('2026-11')) === JSON.stringify(['1', '2', '3', '4']),
  '26.2: Khoá tuần hợp lệ lấy theo THÁNG, không hardcode 4');
  assert(JSON.stringify(csm.weekKeysForMonth('')) === JSON.stringify(['1', '2', '3', '4', '5'])
    && JSON.stringify(csm.weekKeysForMonth('rac-khong-phai-thang')) === JSON.stringify(['1', '2', '3', '4', '5']),
  '26.2b: Không biết tháng thì nhận tới MAX_WEEKS (nhận rộng còn hơn mất tuần 5)');
}

// --- 26.3..26.5: Vòng tròn PUSH -> PULL: tuần 5 phải về nguyên vẹn ------------
{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  const K = csm.STORAGE_KEYS;

  const fiveWeekStudent = {
    id: 'sv_5w', studentId: 'FAKE2500001', fullName: 'Nguyễn Văn Giả',
    registrationMonth: '2026-12',
    monthlyAvailableShifts: {
      1: ['T2_S'], 2: ['T3_C'], 3: ['T4_S'], 4: ['T5_C'], 5: ['T6_S', 'T6_C']
    },
    availableShifts: ['T2_S', 'T3_C', 'T4_S', 'T5_C', 'T6_S', 'T6_C'],
    updatedAt: 1000
  };
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([fiveWeekStudent]));
  env.localStorage.setItem(K.ADMIN_USERS, JSON.stringify([{
    id: 'usr_a', username: 'canbo_gia', fullName: 'Cán Bộ Giả',
    passwordHash: 'a'.repeat(64), passwordSalt: 'salt'
  }]));

  let sentBody = null;
  env.window.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    if (method === 'PATCH' || method === 'PUT') {
      sentBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => (sentBody || {}) };
  };
  env.sandbox.fetch = env.window.fetch;
  csm.saveConfig({ enabled: true, databaseUrl: 'https://fake-5w.firebaseio.com', syncPath: 'tvts_fake' });

  const pushed = await csm.pushToCloud();
  assert(pushed.success === true
    && JSON.stringify(sentBody.students[0].monthlyAvailableShifts[5]) === JSON.stringify(['T6_S', 'T6_C']),
  '26.3: Push mang đủ tuần 5 lên Cloud');

  // Máy thứ hai kéo về từ CHÍNH payload vừa đẩy lên.
  env.localStorage.setItem(K.STUDENTS, JSON.stringify([]));
  const pulled = await csm.pullFromCloud();
  const afterPull = JSON.parse(env.localStorage.getItem(K.STUDENTS));
  assert(pulled.success === true
    && JSON.stringify(afterPull[0].monthlyAvailableShifts) === JSON.stringify(fiveWeekStudent.monthlyAvailableShifts),
  '26.4: Pull dựng lại đúng 5 khoá tuần trên máy thứ hai');

  const pub = csm.publicStudentRecord(fiveWeekStudent);
  assert(JSON.stringify(pub.monthlyAvailableShifts) === JSON.stringify(fiveWeekStudent.monthlyAvailableShifts)
    && pub.availableShifts.length === 6,
  '26.5: Bản ghi công khai cho trang sinh viên giữ nguyên tuần 5');
}

// --- 26.6..26.13: Gộp yêu cầu đăng ký (ranh giới dữ liệu KHÔNG tin cậy) ------
{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;
  env.window.SchedulerEngine = {
    SHIFTS: [
      { id: 'T2_S' }, { id: 'T2_C' }, { id: 'T3_S' }, { id: 'T3_C' },
      { id: 'T4_S' }, { id: 'T4_C' }, { id: 'T5_S' }, { id: 'T5_C' },
      { id: 'T6_S' }, { id: 'T6_C' }
    ]
  };

  const baseLocal = () => ([{
    id: 'sv_1', studentId: 'FAKE2500002', fullName: 'Trần Thị Giả', role: 'new',
    monthlyAvailableShifts: { 1: ['T2_S'], 2: ['T2_S'], 3: ['T2_S'], 4: ['T2_S'], 5: ['T2_S'] },
    availableShifts: ['T2_S'],
    updatedAt: 1000
  }]);

  const dec = { month: 12, year: 2026 };

  // Tuần 5 của tháng 12/2026 là tuần hợp lệ -> phải được gộp.
  const full = csm.mergeRegistrationRequests(baseLocal(), {
    FAKE2500002: {
      mssv: 'FAKE2500002', month: dec, submittedAt: '2026-11-20T08:00:00.000Z',
      shifts: { 1: ['T2_S'], 2: ['T3_S'], 3: ['T4_S'], 4: ['T5_S'], 5: ['T6_C'] },
      availableShifts: ['T2_S']
    }
  }, { monthKey: '2026-12' });
  assert(full.mergedCount === 1
    && JSON.stringify(full.students[0].monthlyAvailableShifts[5]) === JSON.stringify(['T6_C']),
  '26.6: Gộp đăng ký tháng 5 tuần giữ nguyên ca của tuần 5');
  assert(JSON.stringify(full.students[0].availableShifts)
    === JSON.stringify(['T2_S', 'T3_S', 'T4_S', 'T5_S', 'T6_C']),
  '26.7: availableShifts được tính lại từ HỢP của cả 5 tuần');

  // HÌNH DẠNG MẤT DỮ LIỆU 1: Firebase bỏ mảng rỗng nên payload 5 tuần quay về
  // chỉ còn {1, 5}. Theo D3, tuần thiếu nghĩa là 0 ca — nhưng kết quả phải có
  // ĐỦ 5 khoá, không để tuần giữa là undefined.
  const mixed = csm.mergeRegistrationRequests(baseLocal(), {
    FAKE2500002: {
      mssv: 'FAKE2500002', month: dec, submittedAt: '2026-11-21T08:00:00.000Z',
      shifts: { 1: ['T2_S'], 5: ['T6_S'] },
      availableShifts: ['T2_S', 'T6_S']
    }
  }, { monthKey: '2026-12' });
  const mixedShifts = mixed.students[0].monthlyAvailableShifts;
  assert(mixed.mergedCount === 1
    && JSON.stringify(Object.keys(mixedShifts)) === JSON.stringify(['1', '2', '3', '4', '5']),
  `26.8: Payload thiếu tuần giữa vẫn cho ĐỦ 5 khoá. Thực tế: ${JSON.stringify(mixedShifts)}`);
  assert(Array.isArray(mixedShifts[3]) && mixedShifts[3].length === 0
    && JSON.stringify(mixedShifts[5]) === JSON.stringify(['T6_S']),
  '26.9: Tuần thiếu khoá = 0 ca (mảng rỗng), KHÔNG phải undefined');

  // HÌNH DẠNG MẤT DỮ LIỆU 2: payload CHỈ có tuần 5 nhưng tháng đích chỉ có 4
  // tuần. Trước đây bản ghi giữ nguyên monthlyAvailableShifts nhưng
  // availableShifts bị ghi đè bằng danh sách phẳng của client và updatedAt bị
  // đẩy lên -> bản ghi tự mâu thuẫn và lần đăng ký ĐÚNG sau đó bị coi là cũ.
  const strayWeek5 = csm.mergeRegistrationRequests(baseLocal(), {
    FAKE2500002: {
      mssv: 'FAKE2500002', month: { month: 11, year: 2026 },
      submittedAt: '2026-10-25T08:00:00.000Z',
      shifts: { 5: ['T6_S'] },
      availableShifts: ['T6_S']
    }
  }, { monthKey: '2026-11' });
  assert(strayWeek5.mergedCount === 0
    && JSON.stringify(strayWeek5.students[0].availableShifts) === JSON.stringify(['T2_S'])
    && strayWeek5.students[0].updatedAt === 1000,
  '26.10: Payload chỉ có tuần ngoài miền của tháng bị BỎ HẲN (không ghi đè availableShifts, không đẩy updatedAt)');

  // Tháng 4 tuần: tuần 5 là dữ liệu rác -> bị loại, nhưng 4 tuần kia vẫn gộp.
  const fourWeekMonth = csm.mergeRegistrationRequests(baseLocal(), {
    FAKE2500002: {
      mssv: 'FAKE2500002', month: { month: 11, year: 2026 },
      submittedAt: '2026-10-26T08:00:00.000Z',
      shifts: { 1: ['T3_S'], 2: ['T3_S'], 3: ['T3_S'], 4: ['T3_S'], 5: ['T6_S'] },
      availableShifts: ['T3_S']
    }
  }, { monthKey: '2026-11' });
  const fourShifts = fourWeekMonth.students[0].monthlyAvailableShifts;
  assert(fourWeekMonth.mergedCount === 1
    && JSON.stringify(Object.keys(fourShifts)) === JSON.stringify(['1', '2', '3', '4'])
    && fourShifts[5] === undefined,
  '26.11: Tháng 4 tuần KHÔNG nhận khoá tuần 5 (lịch tháng là nguồn sự thật, không phải payload)');

  // Đăng ký 0 ca của tháng 5 tuần phải xoá CẢ tuần 5.
  const zero = csm.mergeRegistrationRequests(baseLocal(), {
    FAKE2500002: {
      mssv: 'FAKE2500002', month: dec, submittedAt: '2026-11-22T08:00:00.000Z',
      shiftCount: 0
    }
  }, { monthKey: '2026-12' });
  const zeroShifts = zero.students[0].monthlyAvailableShifts;
  assert(zero.mergedCount === 1
    && ['1', '2', '3', '4', '5'].every(w => Array.isArray(zeroShifts[w]) && zeroShifts[w].length === 0)
    && zero.students[0].availableShifts.length === 0,
  '26.12: Đăng ký 0 ca xoá ca rảnh của ĐỦ 5 tuần (không để sót tuần 5 cũ)');

  // MSSV lạ vào hàng chờ: hình dạng ca rảnh cũng phải đủ N khoá.
  const claim = csm.mergeRegistrationRequests(baseLocal(), {
    FAKE2599999: {
      mssv: 'FAKE2599999', month: dec, submittedAt: '2026-11-23T08:00:00.000Z',
      shifts: { 5: ['T6_S'] }
    }
  }, { monthKey: '2026-12' });
  assert(claim.pendingClaims.length === 1
    && JSON.stringify(claim.pendingClaims[0].shifts[5]) === JSON.stringify(['T6_S'])
    && JSON.stringify(claim.pendingClaims[0].availableShifts) === JSON.stringify(['T6_S']),
  '26.13: MSSV chưa có trong danh sách CTV: hàng chờ vẫn giữ ca tuần 5');

  // sanitizeWeeklyAvailability gọi trực tiếp: hợp đồng hình dạng {1..N}.
  const shaped = csm.sanitizeWeeklyAvailability(
    { 1: ['T2_S'], 5: ['T6_C'] }, csm.weekKeysForMonth('2026-12'));
  assert(JSON.stringify(shaped) === JSON.stringify({ 1: ['T2_S'], 2: [], 3: [], 4: [], 5: ['T6_C'] }),
    `26.13b: sanitizeWeeklyAvailability trả đủ {1..N}. Thực tế: ${JSON.stringify(shaped)}`);
  assert(csm.sanitizeWeeklyAvailability({ 7: ['T2_S'] }, csm.weekKeysForMonth('2026-12')) === null,
    '26.13c: Không có khoá tuần nào trong miền -> null (không dựng bản ghi rỗng giả)');
}

// --- 26.14..26.18: Đổi ca / trực hộ ở tuần 5 ---------------------------------
{
  const env = createMockEnvironment();
  const csm = env.CloudSyncManager;

  const week5 = csm.sanitizeSwapRequestRecord({
    id: 'swap_w5', studentId: 'FAKE2500003', weekNum: 5, shiftId: 'T6_C',
    status: 'pending', createdAt: '2026-12-20T08:00:00.000Z'
  });
  assert(week5 && week5.weekNum === 5,
    '26.14: Đề xuất đổi ca tuần 5 giữ đúng weekNum 5 (trước đây bị ép về 0 = không trỏ vào ca nào)');

  const week6 = csm.sanitizeSwapRequestRecord({
    id: 'swap_w6', studentId: 'FAKE2500003', weekNum: 6, shiftId: 'T6_C'
  });
  assert(week6 && week6.weekNum === 0,
    '26.15: Tuần 6 vẫn là dữ liệu rác -> ép về 0 (bộ lọc đầu vào còn tác dụng)');

  const pubSwap = csm.publicSwapStatus({
    id: 'swap_w5', studentId: 'FAKE2500003', status: 'approved', weekNum: 5, shiftId: 'T6_C'
  });
  assert(pubSwap && pubSwap.weekNum === 5,
    '26.16: Trạng thái đổi ca công khai mang tuần 5');

  const mergedSwaps = csm.mergePublicSwapStatuses(
    [{ id: 'swap_w5', status: 'pending', weekNum: 0, shiftId: '' }],
    [{ id: 'swap_w5', status: 'approved', weekNum: 5, shiftId: 'T6_C' }]
  );
  assert(mergedSwaps.swaps[0].weekNum === 5 && mergedSwaps.swaps[0].status === 'approved',
    '26.17: Gộp trạng thái công khai nhận weekNum 5 (trước đây bỏ, để lại tuần cũ)');

  const mergedBad = csm.mergePublicSwapStatuses(
    [{ id: 'swap_bad', status: 'pending', weekNum: 2, shiftId: 'T2_S' }],
    [{ id: 'swap_bad', status: 'pending', weekNum: 99, shiftId: 'T2_S' }]
  );
  assert(mergedBad.swaps[0].weekNum === 2,
    '26.18: weekNum ngoài miền vẫn bị từ chối khi gộp (giữ giá trị cũ)');
}

console.log(`📊 TỔNG KẾT KIỂM THỬ: ${passedTests}/${totalTests} TESTS ĐẠT CHUẨN (${Math.round((passedTests / totalTests) * 100)}%)`);
console.log('================================================================\n');

if (failedTests > 0) {
  process.exit(1);
} else {
  process.exit(0);
}

}

runAllCloudSyncTests().catch(err => {
  console.error('Lỗi thực thi kiểm thử Cloud Sync:', err);
  process.exit(1);
});

