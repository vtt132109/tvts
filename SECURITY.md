# 🔐 Bảo Mật — Trạng Thái, Sự Cố Đã Phát Hiện & Cách Khắc Phục

> Tài liệu này ghi lại **kết quả kiểm tra ngày 2026-10-22** trên chính hệ thống đang chạy
> (`https://vtt132109.github.io/tvts/`), không phải đánh giá lý thuyết. Cập nhật
> **2026-10-23**: quy trình ca rảnh không chờ duyệt + đăng nhập Google ở màn hình admin
> + cấp quyền trước bằng email qua `/staff_emails`. Cập nhật **2026-10-23 (đợt 2)**: chặn sinh viên tự duyệt đổi ca, chặn ghi đè đăng ký của MSSV khác (`mssv_owner`), lọc mã ca & mốc thời gian do client gửi.
> Cập nhật **2026-10-24**: xoá toàn bộ tài khoản/mật khẩu/PIN mặc định, thêm thiết lập
> lần đầu; chặn PATCH mù bằng preflight `updatedAt` + guard thu nhỏ danh sách; chỉ PATCH
> key thay đổi; khoá đọc công khai của `tvts_requests/swaps`; deploy phải qua test.
>
> **Trạng thái 2026-10-24:** sự cố đọc công khai đã được xử lý. `database.rules.json`
> đã Publish lên project `vtt123-76e07`; các probe bên dưới trả 401 cho dữ liệu riêng tư
> và `swaps`, 200 cho `tvts_public`. Mục 1 giữ lại làm hồ sơ sự cố.
>
> **Cập nhật 2026-10-28 (đợt 3):** (a) gỡ điều khoản "bootstrap" của `/staff_emails`
> — xem mục 8, **phải Publish lại Rules**; (b) thêm **Firebase App Check** tuỳ chọn
> (mục 9); (c) rà nhánh công khai `tvts_public` (mục 10) — không lộ SĐT/email/ngân hàng,
> đã bỏ `deviceId` và bản trùng `allMonths`.

---

## ✅ CẬP NHẬT KIẾN TRÚC (2026-10-22)

Repo đã chuyển sang mô hình **3 nhánh dữ liệu Firebase + 2 node cấp quyền** và đăng nhập mới:

| Nhánh | Đọc | Ghi | Dữ liệu |
|---|---|---|---|
| `tvts_production_data` | Cán bộ có UID trong `/staff` hoặc email trong `/staff_emails` | Cán bộ có UID trong `/staff` hoặc email trong `/staff_emails` | Đầy đủ: SĐT, email, ngân hàng, hash mật khẩu/PIN, sao lưu |
| `tvts_public` | Mọi người | Cán bộ có UID trong `/staff` hoặc email trong `/staff_emails` | Chỉ MSSV, họ tên, vai trò, ca rảnh, lịch — **không PII** |
| `tvts_requests` | Cán bộ; sinh viên đọc `swaps` | Sinh viên ghi yêu cầu gắn `uid`; ca rảnh cán bộ nhận tự động, đổi ca cán bộ duyệt | Đăng ký ca & đề xuất đổi ca |

- **Cán bộ:** Google Login ngay trên màn hình xác thực admin + UID trong `/staff` hoặc email trong `/staff_emails`. Không còn mật khẩu Firebase dùng chung.
- **Cấp quyền trước bằng email:** ngay trong app — `Admin → ☁️ Trung tâm đồng bộ → 👥 Cấp Quyền Cán Bộ Theo Email`. App ghi `staff_emails/<email đã mã hóa>: true`; người đó đăng nhập Google bằng đúng email là vào được, không cần UID trước. Có nút thu hồi (🗑️) trong danh sách.
- **Tài khoản khởi động (bootstrap):** `database.rules.json` đã điền sẵn email Google của Trưởng ban. Nếu đổi người giữ quyền, chạy `node scripts/set_owner_email.js <email-mới>` để đổi cả 13 chỗ cùng lúc rồi Publish (test `12.22` canh mọi chỗ phải giống nhau). Chủ sở hữu là người duy nhất ghi được `/staff_emails`; mọi thao tác cấp quyền tiếp theo làm trong app.
- **Sinh viên:** không có trang đăng nhập; tự tạo phiên **Anonymous** khi gửi yêu cầu.
- **Web API Key** là mã công khai, được công bố trong `tvts_public/clientConfig`.

**Việc còn phải làm thủ công trong Firebase Console:** bật Google + Anonymous, thêm domain vào Authorized domains, Publish `database.rules.json` (đã điền sẵn email Trưởng ban), nhập Web API Key trong admin. Sau đó cấp quyền cho các cán bộ khác ngay trong app. Xem mục 2.

> Các mục 1 và 3 ghi lại **sự cố lịch sử** (database từng mở công khai, file mật khẩu từng bị commit). Mục 4 đã được thay bằng kiến trúc Google/Anonymous ở trên.

---

## 1. ✅ SỰ CỐ ĐÃ XỬ LÝ (2026-10-24): Firebase Realtime Database từng cho phép đọc công khai

### Bằng chứng

```text
GET https://vtt123-76e07-default-rtdb.firebaseio.com/tvts_production_data.json?shallow=true
→ HTTP 200

{"updatedAt":true,"students":true,"adminUsers":true,"webBackups":true,
 "swapRequests":true,"regConfig":true,"scheduleResult":true,"events":true, ...}
```

Và node `adminUsers` trả về **4 tài khoản cán bộ**, mỗi bản ghi có đủ trường
`username`, `password`, `pin` (mật khẩu/PIN dạng đọc được, không phải hash):

| id | username | role |
|---|---|---|
| `usr_admin` | `admin` | Trưởng ban điều hành |
| `usr_diephoi` | `diephoi` | Điều phối viên tuyển sinh |
| `usr_1792146825856` | *(tài khoản thật)* | Trưởng ban điều hành |
| `usr_1792148046229` | *(tài khoản thật)* | Trưởng ban điều hành |

URL database nằm công khai trong `js/cloud_sync.js` (`DEFAULT_CONFIG.databaseUrl`), nên
bất kỳ ai mở DevTools trên trang web cũng lấy được URL này.

### Vì sao lại như vậy

`buildPayload()` trong `js/cloud_sync.js:207` đóng gói nguyên mảng `adminUsers`
(bao gồm `password` và `pin` dạng plaintext) rồi `PATCH` lên Firebase. Firebase
không có lớp xác thực nào chặn lại ⇒ dữ liệu nằm đó cho tới khi Rules được siết.

Ngoài ra `data/admin_accounts.json` từng được **commit** vào repo công khai (các commit
`4416a92`, `b1f9f86`, `2254d19`; đã xoá ở `d071f43`) và chứa một tài khoản thật kèm
mật khẩu + PIN. **Lịch sử git vẫn còn file này** — xem mục 3.

### Hậu quả

- Lộ mật khẩu/PIN của **toàn bộ cán bộ**, kể cả tài khoản Trưởng ban.
- Lộ danh sách sinh viên/CTV (`students`) và bản sao lưu (`webBackups`) — dữ liệu cá nhân.
- Bất kỳ ai cũng có thể **ghi đè** dữ liệu (xoá lịch trực, sửa điểm danh) nếu Rules đang mở cả `write`.

---

## 2. ✅ Quy trình đã thực hiện (2026-10-24)

> Rules đã được Publish bằng Firebase CLI (`firebase deploy --only database`).
> Kết quả kiểm chứng: `tvts_production_data.json` và `tvts_requests/swaps.json`
> trả **401 Permission denied** khi chưa đăng nhập; `tvts_public.json` trả **200**.
> Ba tài khoản profile-only `thien`, `phuong`, `diephoi` đã được xoá khỏi
> `tvts_production_data/adminUsers`; chỉ còn `admin` dạng hash, không plaintext.

### Bước 1 — Publish Rules đầy đủ (bắt buộc)

Firebase Console → **Realtime Database → Rules** → dán toàn bộ file `database.rules.json` trong repo → **Publish**. Rules này:

- `tvts_production_data`: chỉ tài khoản có UID trong `/staff` hoặc email trong `/staff_emails` được đọc/ghi.
- `tvts_public`: mọi người được đọc; chỉ cán bộ trong `/staff` hoặc `/staff_emails` được ghi.
- `tvts_requests`: sinh viên ẩn danh chỉ ghi yêu cầu gắn với `uid` của mình; cán bộ đọc toàn bộ. Ca rảnh được **gộp tự động** (không duyệt từng yêu cầu); đề xuất đổi ca vẫn chờ cán bộ duyệt. Yêu cầu đổi ca phải có `weekNum` số nguyên 1–5 (tháng 5 tuần, xem §14) và `shiftId` đúng dạng `T2_S`…`T6_C`; client vẫn lọc/escape toàn bộ trường trước khi render.
- `staff`: mỗi tài khoản đã đăng nhập chỉ được đọc đúng `staff/<uid>` của mình, đủ để app xác minh quyền cán bộ mà không mở cả danh sách `/staff`. Ghi vào `/staff` chỉ làm được trong Firebase Console (Rules đặt `.write: false`).
- `staff_emails`: mỗi tài khoản Google chỉ được đọc đúng key email của mình; UID staff được đọc cả danh sách để quản trị. **Chỉ email chủ sở hữu `vutientai10@gmail.com` được ghi** `/staff_emails`; staff khác không thể tự cấp quyền. Giá trị phải là boolean `true`; key email viết thường và thay tất cả dấu chấm bằng `%2E`, ví dụ `ten@gmail%2Ecom`. Rules chỉ chấp nhận token Google đã xác thực email (`email_verified === true` và `sign_in_provider === 'google.com'`), không nhận email/password hay token chưa xác thực.

Kiểm tra lại bằng lệnh ở mục 1: `tvts_production_data` phải nhận **401/403 thay vì 200**.

> Nếu chưa kịp cấu hình Google, có thể dán tạm rules **deny-all** dưới đây để chặn rò rỉ ngay, rồi làm Bước 2-4 và quay lại Rules đầy đủ:
>
> ```json
> { "rules": { ".read": false, ".write": false } }
> ```

### Bước 2 — Đổi toàn bộ mật khẩu & PIN đã bị lộ

Bốn tài khoản trong bảng trên phải coi như **đã bị chiếm**. Đổi ngay trong
**Admin → 🔑 Cấp Quyền & Đổi MK**, rồi đăng xuất mọi thiết bị.

Quy tắc chọn mật khẩu mới:

- Không dùng lại `admin / 0000 / 9999 / 8888` hay bất kỳ PIN 4 số nào cho tài khoản thật.
- PIN ≥ 6 số nếu buộc phải dùng PIN; mật khẩu ≥ 12 ký tự.
- Không ghi mật khẩu vào file trong repo, kể cả file `.md` hay `.json` "tạm".

### Bước 3 — Xoá dữ liệu tài khoản trên Cloud

Sau khi đã đổi mật khẩu, xoá node cũ để không còn bản plaintext nằm lại:

```text
Firebase Console → Realtime Database → Data
Xoá node: tvts_production_data/adminUsers
```

Ứng dụng **không còn tài khoản mặc định** để tự dựng lại. **Cập nhật 2026-11-01:**
`renderAuthMode()` trong `js/admin.js` hiện ẩn toàn bộ form tài khoản cục bộ, form PIN, nút
tạo tài khoản và form "Thiết lập lần đầu"; màn đăng nhập admin **chỉ còn Google**. Mã
của các form đó vẫn nằm trong file nhưng không hiển thị. Payload Cloud chỉ chứa
**hash có muối**, không còn plaintext.

### Bước 4 — Bật Google + Anonymous (code đã hỗ trợ)

1. **Authentication → Sign-in method:** bật **Google** và **Anonymous**.
2. **Authentication → Settings → Authorized domains:** thêm tên miền GitHub Pages (ví dụ `vtt132109.github.io`).
3. **Realtime Database → Data:** thêm `staff/<UID Google của quản trị chính>: true`. Để cấp quyền trước cho người khác, thêm `staff_emails/<email đã mã hóa>: true` (email viết thường, thay tất cả dấu chấm bằng `%2E`, ví dụ `ten@gmail%2Ecom`). Chỉ dùng boolean `true`.
4. **Admin → ☁️ Cloud:** nhập Web API Key → Lưu Cấu Hình. Sau đó bấm **Đăng nhập bằng Google** ngay ở màn hình xác thực admin (hoặc trong modal Cloud) → chọn đúng tài khoản cán bộ → **Đẩy Lên Cloud** một lần để tạo `tvts_public`.

Sinh viên **không cần tài khoản**: trang sinh viên tự tạo phiên ẩn danh khi gửi yêu cầu.

---

## 3. 🧹 Lịch sử git vẫn còn file mật khẩu

`data/admin_accounts.json` đã bị xoá khỏi HEAD nhưng vẫn nằm trong lịch sử của repo
công khai. Vì mật khẩu đã đổi ở Bước 2 nên giá trị lộ ra không còn dùng được — đó là
cách xử lý chính. Nếu muốn xoá hẳn khỏi lịch sử:

```bash
# Cần cài git-filter-repo (khuyến nghị) — thao tác này VIẾT LẠI lịch sử, phải force-push
git filter-repo --path data/admin_accounts.json --invert-paths
git push --force --all
git push --force --tags
```

Cảnh báo: mọi bản clone khác phải clone lại; các PR đang mở sẽ hỏng. Chỉ làm khi
không còn ai đang làm việc trên repo.

---

## 4. 🏗️ Vì sao "đăng nhập phía client" không phải là xác thực

Toàn bộ kiểm tra mật khẩu diễn ra trong trình duyệt:

```js
// js/admin.js:551
let matched = state.adminUsers.find(u => u.username.toLowerCase() === username && u.password === password);
```

Bất kỳ ai cũng có thể:

1. Mở DevTools, sửa `sessionStorage.setItem('ts_admin_authenticated', 'true')` → vào thẳng dashboard;
2. Hoặc đọc `localStorage` để lấy mật khẩu/PIN của người khác.

Đây là giới hạn cố hữu của web tĩnh, **không phải bug có thể vá bằng vài dòng code**.
**Trạng thái mới (2026-10-23):** dữ liệu Cloud đã được bảo vệ bằng Firebase Auth — Google cho cán bộ, Anonymous cho sinh viên, Rules 3 nhánh dữ liệu + `/staff`/`/staff_emails`. Tài khoản PIN nội bộ (nay đã ẩn khỏi màn đăng nhập, xem mục 12) chỉ là lớp mở dashboard phía client và **không bảo vệ dữ liệu Cloud**.

| Hướng | Cách làm | Đánh đổi |
|---|---|---|
| **A. Firebase Auth (đã triển khai)** | Google Login ngay trên màn hình xác thực admin + UID trong `/staff` hoặc email trong `/staff_emails`; Rules 3 nhánh dữ liệu; sinh viên dùng Anonymous + `tvts_requests` | Cần cấu hình Firebase Console một lần; dashboard nội bộ vẫn dùng PIN cục bộ |
| **B. Không dùng cloud, chỉ file** | Tắt `DEFAULT_CONFIG.enabled`, đồng bộ bằng xuất/nhập JSON thủ công | Mất đồng bộ đa thiết bị, nhưng không còn bề mặt tấn công nào |

Rules đã có trong `database.rules.json`; deploy bằng:

```bash
firebase deploy --only database --project <project-id>
```

---

## 5. ✅ Những gì đã cố định trong code (đợt 2026-10-22)

| Việc | Trạng thái |
|---|---|
| `data/admin_accounts.json` (chứa tài khoản thật) | Đã xoá khỏi máy + khỏi git index; `.gitignore` đã chặn |
| `js/sample30.js` (dead code, không còn được nạp) | Đã xoá |
| Test `6.10` từng **luôn pass** vì thiếu `require('child_process')` | Đã sửa; có negative test chứng minh test thật sự fail khi file bị track lại |
| CI chạy test trên mỗi push/PR | Thêm `.github/workflows/ci.yml` |
| Stored XSS: `cfg.closedNotice` gán thẳng vào `innerHTML` ở cổng sinh viên | Đã `escapeHtml` cả 2 nhánh + test hồi quy `2.4` |
| PIN hiện nguyên văn trong bảng "Cấp Quyền & Đổi MK" | Che mặc định (`••••`), có nút 👁️ hiện/ẩn + test `6.11` |
| Mật khẩu/PIN bị serialize vào `sessionStorage` | Chỉ lưu `id/username/fullName/role` qua một cửa duy nhất `persistCurrentUser()` + test `6.12` |
| `bankName` + `bankAccount` của 30 CTV nằm trong JSON công khai | Đã bỏ khỏi `data/default_students.json`; file JSON mẫu đã xoá hẳn. Test `6.13` chặn tái diễn. **Bản đầy đủ nằm ngoài repo** |
| Khoá `"pin"`/`"password"` bị đẩy lên Cloud | **Đã sửa:** payload chỉ chứa **hash có muối** (`passwordHash/passwordSalt/pinHash/pinSalt`), không bao giờ có plaintext. Máy khác vẫn đăng nhập được bằng đúng mật khẩu/PIN + test `2.7-2.9`, `3.3d-3.3e`, `5.4-5.5b` |
| Tài khoản cấp ở máy A không dùng được ở máy B | **Đã sửa:** `applyPayload` tạo tài khoản từ Cloud **chỉ khi có hash hợp lệ** (bản ghi plaintext bị bỏ) + test `3.3d` |
| Mật khẩu/PIN lưu plaintext ngay trên máy | **Đã sửa:** băm SHA-256 + salt ngẫu nhiên + 3.000 vòng lặp; tài khoản cũ tự nâng cấp sau lần đăng nhập đầu + test vector FIPS `auth.test.js` |
| Dò mật khẩu/PIN không giới hạn | **Đã sửa:** khoá 60 giây sau 5 lần sai đúng định dạng + test trong `auth.test.js` |
| Phiên đăng nhập tồn tại vô hạn trong tab | **Đã sửa:** tự hết hạn sau 12 giờ + test |
| Mật khẩu/PIN mặc định `0000/9999` trong JS được deploy | **Đã xử lý (2026-10-24):** xoá `DEFAULT_ADMIN_USERS` và `FALLBACK_ADMIN_USERS`; máy trống hiện form thiết lập lần đầu, bắt buộc mật khẩu ≥ 8 ký tự và PIN 6 số. Tài khoản cũ còn dùng credential mặc định (kể cả đã băm) bị **tự vô hiệu hoá khi nạp danh sách**. |
| `tvts_requests/swaps` cho phép đọc công khai MSSV/uid/lý do | **Đã xử lý (2026-10-24):** chỉ staff đọc cả collection, chủ sở hữu đọc đúng yêu cầu của mình; trạng thái công khai nằm ở `tvts_public.swapStatuses` (không lý do/tên/uid). |
| PATCH mù có thể ghi đè dữ liệu Cloud | **Đã xử lý (2026-10-24):** preflight `updatedAt`, chặn xung đột, guard CTA/tài khoản teo bất thường, chỉ PATCH key thay đổi; force chỉ sau khi xác nhận. |
| Deploy có thể lên production dù test đỏ | **Đã xử lý (2026-10-24):** `static.yml` có job `test`, `deploy.needs: test`; quét PIN/mật khẩu cả 3 dạng key trong `_site/js`. |
| Cloud còn 3 tài khoản profile-only (`thien`, `phuong`, `diephoi`) | **Đã xử lý (2026-10-24):** xoá khỏi `tvts_production_data/adminUsers`; admin purge **một lần** 3 username này khỏi localStorage trên mỗi máy khi nạp danh sách. Chỉ còn `admin` dạng hash, không plaintext. |
| Dữ liệu công khai chứa SĐT/email/số tài khoản/hash | **Đã sửa:** `tvts_public` chỉ nhận `id`, `studentId`, `fullName`, `role`, `faculty`, `className`, ca rảnh, lịch; **lịch/sự kiện được quét sạch PII ở mọi cấp**; test `9.1-9.32`, `10.17-10.20` chặn tái diễn |
| Cán bộ dùng chung tài khoản Firebase Email/Password | **Đã sửa:** UI admin dùng **Google Login**; quyền Cloud kiểm tra UID trong `/staff` hoặc email trong `/staff_emails`; Email/Password chỉ còn fallback trong code/test |
| Sinh viên phải có tài khoản mới đăng ký/đổi ca được | **Đã sửa:** không có trang đăng nhập; app tự tạo phiên **Anonymous** và gửi vào `tvts_requests` |
| Yêu cầu đăng ký/đổi ca không đến được cán bộ | **Đã sửa:** cán bộ đăng nhập Google là app tự kéo và gộp ca rảnh ngay (nút **📥 Kéo Ca Rảnh & Yêu Cầu** khi cần kéo tay); **không tự xếp lịch, không tự đẩy** Cloud. Đề xuất đổi ca vẫn chờ duyệt |
| Rules cũ chỉ có một node, không phân quyền sinh viên | **Đã xử lý (2026-10-24):** `database.rules.json` 3 nhánh dữ liệu + `/staff`/`/staff_emails` đã **Publish** lên project `vtt123-76e07`; probe xác nhận 401 với dữ liệu riêng tư/swaps |

> ⚠️ **Hệ quả của việc đồng bộ hash:** máy cán bộ có thể **tạo tài khoản từ Cloud**, nên nếu Firebase Rules còn cho ghi công khai thì kẻ tấn công có thể chèn tài khoản vào `tvts_production_data/adminUsers`. **Bắt buộc** Publish `database.rules.json` (mục 2, Bước 1) trước khi dùng tính năng này trên môi trường thật.

---

## 6. 🔎 Cách tự kiểm tra định kỳ

```powershell
# 1. Database riêng tư còn mở công khai không? (mong đợi 401/403)
curl.exe -s -o NUL -w "%{http_code}`n" "https://vtt123-76e07-default-rtdb.firebaseio.com/tvts_production_data.json?shallow=true"

# 2. Nhánh công khai phải KHÔNG chứa PII (mong đợi rỗng)
curl.exe -s "https://vtt123-76e07-default-rtdb.firebaseio.com/tvts_public.json" | Select-String -Pattern 'phone|email|bankAccount|passwordHash|pinHash'

# 3. Có file PII/tài khoản nào bị track lại không? (mong đợi rỗng)
git ls-files | Select-String -Pattern '\.(csv|xlsx|xls)$|admin_accounts'

# 4. Bộ test hồi quy (mong đợi 400/400)
node tests/run_all_tests.js
```

---

## 8. ✅ 2026-10-28 — Gỡ điều khoản "bootstrap" của `/staff_emails`

### Vấn đề

`/staff_emails/$emailKey` từng có thêm điều khoản ghi:

```text
!root.child('staff_emails').exists() && $emailKey === auth.token.email...
```

Nghĩa là: **khi `/staff_emails` chưa tồn tại, BẤT KỲ tài khoản Google nào** cũng ghi
được email của chính mình vào allow-list → tự cấp quyền cán bộ, đọc/ghi toàn bộ
`tvts_production_data`. Chỉ cần một người lạ đăng nhập Google trước Trưởng ban.

### Đã sửa

Xoá hẳn điều khoản đó. Quyền cấp phát nay chỉ còn:

- email Trưởng ban hardcode trong Rules (13 chỗ), hoặc
- UID trong `/staff`, hoặc
- email đã có sẵn trong `/staff_emails`.

Test canh: `tests/cloud_sync.test.js` mục **12.14b**.

> ⚠️ **CẦN LÀM THỦ CÔNG:** copy `database.rules.json` vào Firebase Console →
> Realtime Database → Rules → **Publish**. Chưa Publish thì Rules trên Cloud vẫn
> còn điều khoản cũ.

---

## 9. 🛡️ 2026-10-28 — Firebase App Check (tuỳ chọn, đã có sẵn mã)

Web API Key nằm công khai trong `tvts_public/clientConfig`, nên người ngoài có thể
gọi REST. **App Check** chặn điều đó bằng reCAPTCHA v3.

Cách bật (làm 1 lần):

1. Firebase Console → **App Check** → Apps → chọn web app → **reCAPTCHA v3**
   → lấy **site key** (dạng `6Lc...`).
2. Admin → ☁️ Đồng Bộ Cloud → dán vào ô **App Check site key** → Lưu.
3. Kiểm tra: DevTools → Network → request `…firebaseio.com/…` có header
   `X-Firebase-AppCheck`.
4. Khi chắc chắn mọi máy đã chạy bản mới → App Check → **Enforce**.

Mã: `js/cloud_sync.js` (`getAppCheckToken`, `fbFetch`). Mọi request Firebase đi qua
`fbFetch` nên chỉ một chỗ gắn header. Chưa cấu hình site key → hành vi y như cũ.
Test: `tests/app_check.test.js` (6 test).

---

## 10. 🔍 2026-10-28 — Rà nhánh công khai `tvts_public`

Probe không đăng nhập:

```text
GET https://vtt123-76e07-default-rtdb.firebaseio.com/tvts_public.json
→ HTTP 200, ~514 KB
```

Kết quả quét toàn bộ payload:

| Kiểm tra | Kết quả |
|---|---|
| `phone`, `email`, `bankAccount`, `cccd`, `address` | **0 lần** — bộ lọc PII hoạt động |
| `passwordHash`, `pinHash`, salt | 0 lần |
| Họ tên trong lịch trực | 3.550 lần (dữ liệu nghiệp vụ, cần cho tra cứu ca) |
| MSSV | 3.548 lần |
| `deviceId` (định danh thiết bị) | **Có** → đã bỏ khỏi payload công khai |
| `allMonths` + `allMonthSchedules` | Trùng y hệt nhau (cùng một khoá) → đã bỏ bản trùng, giảm ~50% dung lượng |

Lưu ý còn lại: nhánh này **ai cũng đọc được** (theo thiết kế, để cổng sinh viên
không cần đăng nhập). Dữ liệu gồm họ tên + MSSV + lịch nhiều tháng. Nếu muốn siết:
đặt `.read` yêu cầu `auth != null` (cổng sinh viên đã có phiên ẩn danh) — cần kiểm
thử lại luồng cổng sinh viên trước khi đổi.

---

## 11. 🔓 2026-10-29 — MSSV bị khoá vào phiên ẩn danh cũ

### Vấn đề

`tvts_requests/mssv_owner/<MSSV>` gắn MSSV với uid của lần đăng ký đầu tiên và
**không bao giờ cho đổi**. Nhưng uid ẩn danh có thể mất khi sinh viên xoá dữ liệu
trình duyệt, đổi máy, hoặc khi cán bộ đăng nhập Google trên cùng trình duyệt
(mỗi origin chỉ có một Firebase `currentUser`). Khi đó mọi lần lưu đều bị từ chối
với thông báo "MSSV này đã được một phiên khác đăng ký trước", dù không có UI nào
để cán bộ gỡ ràng buộc.

### Đã sửa

- **Phiên ẩn danh bền hơn:** refresh token được lưu tại `ts_anon_session_v1`
  (localStorage) và làm mới trước khi tạo uid mới. Không còn tạo uid mới khi
  Firebase SDK chưa kịp khôi phục phiên.
- **Cán bộ Google không bị chặn:** nếu `mssv_owner` thuộc phiên ẩn danh cũ,
  `submitRegistration()` bỏ qua bước giữ chỗ và ghi đăng ký bằng token cán bộ —
  Rules vốn đã cho staff ghi `registrations`.
- **Nút "🔓 Giải Phóng MSSV"** trong Admin → ☁️ Trung tâm Đồng bộ: xoá
  `mssv_owner/<MSSV>` để sinh viên đổi máy giữ chỗ lại. Rules mới cho cán bộ
  Google ghi/đè/xoá nhánh `mssv_owner`.

> ⚠️ **CẦN LÀM THỦ CÔNG:** Publish lại `database.rules.json` (Realtime Database →
> Rules → Publish). Chưa Publish thì nút Giải phóng MSSV trả 401/403; lưu đăng ký
> bằng phiên cán bộ vẫn chạy vì nhánh `registrations` đã cho staff từ trước.

Test canh: `tests/cloud_sync.test.js` mục **12.17b**, **18.1–18.8**.


---

## 11. P0 credential rotation — 2026-10-31

Audit xác nhận file `data/admin_accounts.json` từng chứa `password`/`pin` plaintext
trong lịch sử Git (các commit cũ), dù file đã bị xoá ở HEAD. Không in lại giá trị.

Checklist bắt buộc trước khi coi là đã xử lý:

1. Đổi toàn bộ mật khẩu/PIN từng xuất hiện trong các commit đó, kể cả nếu tài khoản
   cục bộ hiện đã bị vô hiệu hoá. Không dùng lại giá trị cũ ở bất kỳ hệ thống nào.
2. Kiểm tra các tài khoản Google staff trong `/staff_emails` và `/staff`; thu hồi
   email/UID không còn thuộc Ban Tuyển Sinh.
3. Nếu cần xoá vĩnh viễn khỏi lịch sử Git (thay đổi destructive, làm invalid clone cũ):
   - Clone sạch, chạy `git filter-repo --path data/admin_accounts.json --invert-paths`.
   - Kiểm tra lại bằng `git log --all -- data/admin_accounts.json`.
   - Chỉ force-push khi chủ sở hữu đã đồng ý; sau đó thông báo cho mọi máy clone cũ.
4. Bật CSP/SRI ở đợt hardening tiếp theo; hiện tại không thêm CSP `unsafe-inline` vì
   trang còn nhiều inline handler và sẽ không tạo ra bảo vệ thực chất.

---

## 12. Siết Rules đợt 4 — 2026-11-01

Đã làm (có test `12.17c`–`12.17g`, `12.22`):

- **Chiếm MSSV:** `tvts_requests/mssv_owner/<MSSV>` chỉ giữ chỗ được khi MSSV có trong
  `tvts_public/mssvIndex` (admin công bố cùng `directory`). Chặn người lạ chiếm MSSV ngoài danh sách CTV.
  Giới hạn còn lại: ai biết MSSV của bạn khác vẫn chiếm trước được; cán bộ gỡ bằng "Giải phóng MSSV".
- **Đổi ca:** tạo `swaps/<id>` phải có `studentId` thuộc `mssv_owner` của uid người gửi; `submitSwap` giữ chỗ MSSV trước khi ghi.
- **Đăng ký:** validate kiểu/độ dài `status`, `month.month`, `month.year`, `fullName`.
- **Thứ tự triển khai:** deploy code -> admin đẩy dữ liệu công khai (tạo `mssvIndex`) -> mới Publish Rules.
  Publish Rules trước sẽ chặn sinh viên chưa có `mssv_owner` cho tới khi có `mssvIndex`.
- **Bộ nhớ agent:** `.antigravity/memory/` đã được gỡ khỏi git và thêm vào `.gitignore` (từng chứa PIN cán bộ).
  **Lịch sử git vẫn còn bản cũ** — PIN đó phải coi là đã lộ và cần đổi; viết lại lịch sử theo mục 11.
- **Đăng nhập admin:** chỉ Google (đối chiếu `renderAuthMode`). Các mô tả "Thiết lập lần đầu"/đăng nhập
  PIN ở các mục cũ là lịch sử; không còn hiển thị.
- **Đăng ký 0 ca:** client gửi `shiftCount`; Rules chấp nhận `shiftCount` thay cho `shifts` (Firebase bỏ mảng rỗng).

### CHANGELOG mục 12 — 2026-11-26: H24-public (bỏ vai trò khỏi `tvts_public`)

> Việc riêng được nêu ở `tasks/event-registration-plan.md` (bảng rủi ro, mục Q9).
> Người thực thi: phiên "H24-public". Phạm vi: `js/cloud_sync.js`, `js/student.js` + test.

**Đã lộ đúng những gì (trước đợt này):** nhánh `tvts_public` ai đã đăng nhập — kể cả
phiên **ẩn danh của sinh viên** — cũng đọc được, và nó chứa:

1. `tvts_public/directory[].role` — phân loại Cũ/Mới của **toàn bộ** CTV
   (`publicStudentRecord`, dòng ~1572 bản cũ).
2. Lịch công khai (`scheduleResult`, `twoWeekSchedule`, `monthSchedule`,
   `allMonthSchedules`) giữ nguyên ba khoá theo **vị trí vai trò**
   `oldMember` / `newMember` / `thirdMember`, kèm `role` bên trong từng người.
   Ở chế độ ghép cặp, **vị trí chính là vai trò** — xoá `role` bên trong vẫn chưa đủ.
3. `slot.status` của ca nền **1 người** chỉ là `full` khi người đó nằm ở ô `oldMember`,
   nên "1 người + full" đã đủ để suy ra vai trò.
4. Kết quả xếp ca còn `studentStats[].role`, `summary.oldStudentsCount` /
   `newStudentsCount`, và `warnings` dạng văn bản ("Thiếu nhóm Người Cũ…", "Tập sự…").
5. `tvts_public/events[].assignedStudentIds` — danh sách MSSV được phân công sự kiện
   (không phải lộ vai trò, nhưng là dữ liệu cá nhân mà **trang sinh viên không hề đọc**).

**Hình dạng công khai MỚI:**

- `directory[]` = `{ id, studentId, fullName, faculty?, className?, registrationMonth?,
  monthlyAvailableShifts?, availableShifts?, updatedAt? }` — **không còn `role`**.
- Mỗi ô ca = `{ shiftId, shiftInfo, capacity, status, members: [ {id, studentId, fullName} … ] }`.
  `members` xếp theo **họ tên rồi id** (so sánh chuỗi thuần, không theo locale) nên thứ tự
  **không phụ thuộc vai trò**; `oldMember`/`newMember`/`thirdMember` bị bỏ hẳn.
- `status` được **tính lại** theo *số người* so với mức nền: `members.length >= capacity`
  → `full`, có người nhưng chưa đủ → `partial`, rỗng → `empty`.
- Mọi khoá mang nghĩa vai trò bị xoá ở **mọi cấp** (`role`, `roleLabel`, `isNew`, `isOld`,
  `oldStudentsCount`, `newStudentsCount`, `warnings`, …) — xem `publicBranchData()`.
- `events[]` giữ phần mô tả, bỏ `assignedStudentIds`/`participants`/… (`publicEventList()`).
- Dữ liệu riêng của cán bộ (`tvts_production_data`, localStorage máy admin) **không đổi**:
  vai trò vẫn là dữ liệu nghiệp vụ để xếp ca. Test `23.15`–`23.17` canh điều này.

**Chiều ngược lại:** `applyPublicPayload()` cũng chạy `publicBranchData()`, nên một payload
**cũ** còn trên Cloud được chuyển về dạng trung tính **ngay khi ghi vào máy sinh viên** —
vai trò không bao giờ nằm trong localStorage của cổng sinh viên. `js/student.js` đọc được cả
hai hình dạng (`slotMemberList()`), và luôn xếp lại theo họ tên nên bản cũ cũng không lộ
thứ tự gốc.

**Test canh:** `tests/cloud_sync.test.js` nhóm **23.1–23.20** (quét **đệ quy** toàn bộ
`buildPublicPayload()`, đỏ ngay khi xuất hiện bất kỳ khoá/giá trị vai trò nào — không có
whitelist), `9.28`–`9.28c`, `9.31`–`9.31c`, `20.3`–`20.4`;
`tests/student_portal_bugs.test.js` (render cả payload mới và payload cũ, không có vai trò
trong DOM); `tests/ui_contract.test.js` `3.3`/`3.4` + `tests/fixtures/ui_budget.json`
(thêm `data-role=`, `selfRole`, `roleKey`, `studentRole`, `targetStudentRole` vào danh sách cấm).

> ⚠️ **CẦN LÀM THỦ CÔNG SAU KHI DEPLOY — chủ sở hữu phải đẩy dữ liệu công khai MỘT LẦN:**
>
> `pushPublicToCloud()` dùng **PATCH**, mà PATCH chỉ **thay thế các node con cấp 1 được gửi**
> và **giữ nguyên** những node không gửi. Code mới không tự xoá dữ liệu đang nằm trên Cloud:
> cho tới khi có một lần đẩy, `tvts_public/directory` và các nhánh lịch **vẫn là bản cũ còn
> chứa `role` và `oldMember`/`newMember`**.
>
> Vì vậy, ngay sau khi deploy:
>
> 1. Mở `admin.html` → **Đăng nhập bằng Google** (tài khoản trong `/staff` hoặc `/staff_emails`).
> 2. **☁️ Trung tâm Đồng bộ → Đẩy Lên Cloud** (hoặc nút đẩy riêng nhánh công khai) **một lần**.
>    Lần PATCH này ghi đè `directory`, `scheduleResult`, `twoWeekSchedule`, `monthSchedule`,
>    `allMonthSchedules`, `regConfig`, `events`, `swapStatuses` bằng bản trung tính.
> 3. Kiểm chứng (không cần đăng nhập):
>
>    ```powershell
>    curl.exe -s "https://vtt123-76e07-default-rtdb.firebaseio.com/tvts_public.json" |
>      Select-String -Pattern '"role"|oldMember|newMember|thirdMember|assignedStudentIds'
>    ```
>
>    Mong đợi: **rỗng**. Còn khớp nghĩa là chưa đẩy, hoặc còn nhánh con cấp 1 chưa được gửi
>    (máy cán bộ chưa có khoá đó) — khi đó xoá tay node con tương ứng trong
>    Firebase Console → Realtime Database → Data.
>
> Không cần Publish lại Rules cho đợt này. Khi phát hành, nhớ đổi token `?v=` của
> `index.html`/`admin.html` để trình duyệt sinh viên không dùng bản `js/student.js` cũ
> (bản cũ chỉ đọc `oldMember`/`newMember` nên sẽ thấy lịch trống với payload mới).

---

## 13. Đăng ký sự kiện trực tuyến — mô hình ghế (2026-11-26)

> Kế hoạch: `tasks/event-registration-plan.md`. Test canh: `tests/event_board.test.js` (suite 24),
> `tests/cloud_sync.test.js` nhóm **12.30–12.48** (chuỗi Rules), **24.x** (nhánh công khai + hạn mức
> riêng), **25.x** (API client), `tests/payroll_events.test.js` nhóm **7–9**,
> `tests/student_portal_bugs.test.js` **E8.1–E8.13**, `tests/e2e/events.spec.js` (10 test).

### 13.1 Vì sao dùng "ghế" chứ không đếm số người

Security Rules của Realtime Database **không đếm được số con của một node**. Vì vậy sức chứa được
thực thi bằng **danh sách ghế đặt trước**: mỗi ghế là một khoá cố định (`a0`, `a1`, … hoặc `p0`,
`q0`, …) và **chỉ ghi được một lần** (`!data.exists()`). Hết ghế trống thì không ai ghi được nữa —
**sự kiện tự đóng ở phía máy chủ**, không phụ thuộc giao diện. Người huỷ thì ghế trống lại và sự
kiện tự mở lại.

### 13.2 Các nhánh dữ liệu

| Nhánh | Giá trị | Ai đọc | Ai ghi |
|---|---|---|---|
| `tvts_public/eventBoard/{E}` | `{title, description, date, timeOfDay, startTime, endTime, location, workUnits, open, deadline, seats, updatedAt}` — **whitelist** | mọi người | cán bộ |
| `tvts_production_data/eventPools/{E}/{MSSV}` | `'p'` hoặc `'q'` | cán bộ, **và chủ MSSV chỉ đọc đúng dòng của mình** | cán bộ |
| `tvts_requests/event_seats/{E}/{seat}` | `uid` | `auth != null` (để đếm chỗ) | sinh viên (một lần) / huỷ; cán bộ |
| `tvts_requests/event_seat_mssv/{E}/{seat}` | `MSSV` | cán bộ | sinh viên (một lần, có kiểm hạn mức) / huỷ; cán bộ |
| `tvts_requests/event_regs/{E}/{MSSV}` | `{seat, uid, at, fullName?}` | chủ MSSV, cán bộ | sinh viên (một lần) / huỷ; cán bộ |

Ba nhánh `tvts_requests/*` được ghi trong **MỘT** PATCH nhiều đường dẫn vào `tvts_requests.json`.
Trong PATCH đó `newData` là cây **sau** cập nhật, nên mỗi nhánh kiểm chéo hai nhánh kia: ghế ↔ MSSV
↔ đăng ký phải trỏ về nhau. Thiếu một khoá thì **cả** lần ghi bị từ chối — không bao giờ có ghế
"mồ côi" chiếm chỗ của người khác. Huỷ là cùng ba khoá đó về `null`.

`tvts_production_data` được PATCH **trước** `tvts_public` (`pushToCloud` rồi `pushPublicToCloud`),
nên `eventPools` luôn có mặt trước khi bảng công khai mở sự kiện.

### 13.3 H24 — nhánh công khai và cổng sinh viên không mang phân loại

- `eventBoard` đi qua **whitelist** (`PUBLIC_EVENT_BOARD_KEYS`, `js/cloud_sync.js`). Một trường mới
  thêm vào bản ghi sự kiện (ví dụ `registration.poolOf`, `registeredMssvs`) **không** tự rò ra.
- Nhóm ghế chỉ dùng **mã mờ**: `a` (chung), `p`, `q`. Ánh xạ mã ghế với nhóm sinh **ngẫu nhiên theo
  từng sự kiện** (`normalizeRegistration`, giữ nguyên sau khi đã sinh) và chỉ nằm ở dữ liệu riêng
  của cán bộ. Biết mình ngồi ghế `p` ở sự kiện E không cho biết gì ở sự kiện khác.
- Cổng sinh viên hiện **tổng** số chỗ còn lại; sau khi nhập MSSV đúng thì hiện số chỗ còn lại
  **dành cho chính người đó** (đọc đúng một dòng `eventPools/{E}/{MSSV}`), và thẻ ghi "Đã đủ người"
  khi hết chỗ của chính mình. Không bao giờ hiện con số của phần còn lại, và không có chữ nào nói
  về phân loại.
- Nhánh `tvts_public/events` (bản cũ mang `assignedStudentIds`) **ngừng công bố**:
  `buildPublicPayload` gửi `events: null` để lần đẩy đầu tiên xoá luôn dữ liệu cũ trên Cloud.
- Rủi ro còn lại (đã chấp nhận): sinh viên biết ghế của mình thuộc mã `p` hay `q`. Client thử ghế
  theo thứ tự **xáo trộn** và mọi thông điệp lỗi đều chung ("Không còn chỗ phù hợp cho bạn."), nên
  mã nhóm không bao giờ được in ra cho người đọc.

### 13.4 Các tình huống đã được máy chủ chặn

| Tình huống | Cơ chế |
|---|---|
| Đủ người | Hết ghế trống nên `!data.exists()` chặn mọi lần ghi |
| Hai người tranh ghế cuối | Ghế ghi một lần; người thua nhận 401 nên client đọc lại và thử ghế trống khác (tối đa 3 vòng / 12 lần ghi) |
| Đăng ký trùng | `event_regs/{E}/{MSSV}` chỉ ghi được một lần |
| Đăng ký hộ MSSV người khác | Cần `mssv_owner/{MSSV} === auth.uid`, và MSSV phải có trong `tvts_public/mssvIndex` |
| Quá hạn | `now < eventBoard/{E}/deadline` — **giờ máy chủ** |
| Cán bộ tắt "Mở đăng ký" | `eventBoard/{E}/open === true` bắt buộc khi ghi |
| Ghế sai nhóm | `eventPools/{E}/{MSSV}` phải khớp chữ cái đầu của mã ghế; ghế `a*` nhận mọi CTV |
| Huỷ khi đã đủ người | Nhánh huỷ **không** kiểm ghế trống nên vẫn huỷ được (quyết định của chủ dự án) |
| Huỷ sau khi đăng ký đã đóng | Bị từ chối; giao diện chỉ dẫn liên hệ Ban Tuyển Sinh (cán bộ gỡ được bất kể hạn) |
| Rules chưa publish | Nhánh mới không có quyền ghi nên mọi lần ghi bị từ chối, giao diện báo "Chưa mở đăng ký trực tuyến" (thất bại AN TOÀN) |
| Giảm sức chứa | Chỉ bỏ được ghế **trống** có số lớn nhất; không đủ ghế trống thì giao diện chặn và yêu cầu gỡ người trước |
| Đổi cách chia hạn mức khi đã có người | Chặn ở `EventManager.updateEvent` (ném lỗi, hiện toast) |
| Đổi máy/trình duyệt | Đọc và huỷ đăng ký theo `mssv_owner`, không theo uid cũ; MSSV bị khoá vào phiên cũ thì dùng "Giải phóng MSSV" |

### 13.5 Công tự động

Đăng ký **tự vào công sự kiện**. `applyRequestsPayload` lưu bản sao `tvts_requests/event_regs` vào
khoá `ts_event_registrations_v1`; `EventManager.syncRegistrants()` ghi `evt.registeredMssvs`; và
`calculateEventWorkUnits` đếm theo **hợp** `assignedStudentIds` với `registeredMssvs`, không cộng
trùng. Cán bộ **"Gỡ"** một người khỏi danh sách đăng ký thì ở lần đồng bộ kế tiếp người đó mất công
— đó cũng là cách đánh dấu vắng mặt. Khoá `ts_event_registrations_v1` **không bao giờ** đi lên Cloud
(không có trong `buildPayload` lẫn `buildPublicPayload`): nguồn sự thật là `tvts_requests`.

### 13.6 THỨ TỰ TRIỂN KHAI (chủ sở hữu làm, theo đúng thứ tự)

| # | Việc | Bỏ qua thứ tự thì sao |
|---|---|---|
| 1 | **Deploy code** (GitHub Pages). Kiểm tra máy sinh viên nhận bản mới bằng token `?v=` **đang có trong `index.html` / `admin.html`** (tại commit cc824a3 là `20261128_sukien`; bản `20261127_5tuan` ở §14 đã cũ) | Máy cũ không biết `eventBoard` (vô hại, chỉ là không thấy mục sự kiện); máy cũ cũng giữ CSS cũ nên bản in vẫn lộ màu vai trò |
| 2 | Mở `admin.html`, đăng nhập Google, tab **Sự Kiện & Tour**: tạo sự kiện, bật "Cho sinh viên đăng ký" nhưng **TẮT "Mở đăng ký"**, lưu — thêm / sửa / xoá sự kiện **tự đẩy Cloud** (xem §13.9) | — |
| 3 | **Trung tâm Đồng bộ → Đẩy Lên Cloud** một lần (ghi `eventPools` riêng tư rồi `eventBoard` công khai, đồng thời xoá `tvts_public/events` cũ **và ghi đè các bản lịch công khai cũ còn mang `monthSnapshot.events`**, xem §13.9) | Bản lịch cũ trên `tvts_public` vẫn lộ danh sách MSSV đăng ký / `poolOf` cho tới lần đẩy đầu tiên sau deploy |
| 4 | Firebase Console → Realtime Database → **Rules**: dán nguyên `database.rules.json`, **Publish** | Publish trước bước 2–3 là vô hại (chưa có bảng nên không ai đăng ký được) |
| 5 | Mở lại sự kiện trong admin, **bật "Mở đăng ký"**, lưu (tự đẩy lại) | — |
| **Hoàn tác** | Tắt "Mở đăng ký" rồi lưu (có hiệu lực ngay sau khi đẩy); hoặc publish lại Rules cũ — nhánh mới quay về cấm ghi, dữ liệu đã có vẫn còn nguyên | — |

Kiểm chứng sau bước 3 (không cần đăng nhập):

```powershell
curl.exe -s "https://vtt123-76e07-default-rtdb.firebaseio.com/tvts_public.json" |
  Select-String -Pattern 'poolOf|oldSeats|newSeats|assignedStudentIds|registeredMssvs|"role"|"events":\['
```

Mong đợi: **rỗng**. Còn khớp nghĩa là chưa đẩy lần nào sau khi deploy.

### 13.7 Số lần xuất hiện email chủ sở hữu trong Rules

Đợt này thêm 5 nhánh có điều kiện cán bộ, nên số lần xuất hiện email chủ sở hữu trong
`database.rules.json` tăng **13 thành 18**. Test `12.22` vẫn yêu cầu **ít nhất 13** và **giống hệt
nhau**; đổi email vẫn phải dùng `node scripts/set_owner_email.js`.

### 13.8 Đề xuất còn mở: bộ test Rules bằng emulator (CHƯA LÀM)

Bước **E10** của kế hoạch là bộ test Rules chạy trên **Firebase Emulator** — tức kiểm Rules *thật*
chứ không chỉ kiểm chuỗi như hiện nay. **Chủ dự án đã chọn bỏ qua trong đợt này.** Ghi lại ở đây để
lần sau khỏi phải nghĩ lại:

- **Cần**: Java (JDK 11 trở lên) trên máy, và hai devDependency: `firebase-tools`,
  `@firebase/rules-unit-testing`. Thêm cổng emulator `database` vào `firebase.json`.
- **Chạy**: `npx firebase emulators:exec --only database "node tests/rules_emulator/events.rules.test.js"`.
  **Không** đưa vào `npm test` lúc đầu (CI chưa có Java) — chạy tay một lần trước khi Publish Rules.
- **Kịch bản nên có**: đủ ghế; hai client tranh ghế cuối; trùng MSSV; đăng ký hộ MSSV người khác;
  ghế sai nhóm; ghế ngoài `seats`; quá hạn; `open: false`; huỷ trong hạn và ngoài hạn; huỷ mà thiếu
  một trong ba khoá (phải bị từ chối); cán bộ gỡ và thêm; PATCH chỉ ghế mà không kèm MSSV (phải bị
  từ chối); đọc `event_seat_mssv` bằng phiên ẩn danh (phải bị từ chối); đọc
  `eventPools/{E}/{MSSV}` của **người khác** bằng phiên ẩn danh (phải bị từ chối).
- **Rủi ro khi không có nó**: bộ test hiện tại chỉ khẳng định *chuỗi điều kiện* có đúng hình dạng;
  nó không chứng minh Firebase **diễn giải** chuỗi đó như ta nghĩ. Vì vậy bước 2–5 ở §13.6 phải làm
  đúng thứ tự, và nên tự thử một lượt đăng ký rồi huỷ thật với một MSSV giả trước khi thông báo cho
  cộng tác viên.

### 13.9 Đồng bộ sự kiện giữa các máy (2026-11-28)

- **Không còn bản ghi sự kiện nào trên `tvts_public` ngoài `eventBoard`.** `saveSchedule()` chụp
  `monthSnapshot.events` (nguyên bản ghi: `registeredMssvs`, `assignedStudentIds`, `note`,
  `registration.poolOf/oldSeats/newSeats`) vào lịch tháng, và lịch tháng được công bố. Nay
  `publicBranchData` cho `monthSnapshot` đi qua **whitelist** `{version, capturedAt, month, year,
  students}` (hồ sơ CTV lại qua whitelist `publicStudentRecord`) và bỏ ở **mọi cấp** của lịch các khoá
  `events`, `eventPools`, `assignedStudentIds`, `registeredMssvs`, `poolOf`, `oldSeats`, `newSeats`…
  Máy sinh viên lọc lại y hệt khi ghi vào localStorage, nên bản rò cũ kéo về cũng không nằm lại máy.
  Bản rò **đang có trên Cloud** chỉ mất ở lần đẩy đầu tiên sau deploy (PATCH ghi đè nguyên
  `monthSchedule` / `twoWeekSchedule` / `allMonthSchedules`, máy không có lịch thì gửi `null`) — vì vậy
  bước 3 ở §13.6 là bắt buộc. Test canh: `tests/event_sync_hardening.test.js` nhóm A.
- **Thêm / sửa / xoá sự kiện tự đẩy Cloud** (`publishEventChange` trong `js/admin.js`): đánh dấu máy
  "có thay đổi chưa đẩy" (`localUpdatedAt`) rồi đẩy. Đẩy lỗi thì cờ còn nguyên, lượt kéo tự động lúc
  mở trang **bỏ qua** (để sự kiện vừa xoá không sống lại) và **báo**: toast cảnh báo, biểu tượng Cloud
  chuyển 🟠, dòng mô tả trong Trung tâm Đồng bộ ghi "có thay đổi CHƯA đẩy". Máy đã từng đồng bộ và
  đang được phép đẩy thì **tự đẩy lại đúng một lần**; còn xung đột thì xử lý trong **Trung tâm Đồng bộ**
  (Kéo về, hoặc Ghi đè nếu chắc chắn).
- **Xoá sự kiện cuối cùng**: Firebase xoá khoá khi nhận `events: []`, nên mỗi lần đẩy gửi kèm
  `eventsMeta: {count}`. Máy kéo về thấy `count = 0` mà không có `events` thì xoá danh sách trên máy —
  máy thứ hai không còn hồi sinh sự kiện ở lần đẩy kế tiếp. Không có dấu này (Cloud cũ) thì "thiếu
  khoá" vẫn nghĩa là "chưa có", giữ nguyên như trước. Chỉ xoá khi danh sách sự kiện trên máy đã
  từng khớp Cloud (`eventsSyncedAt` trong cấu hình đồng bộ, đặt khi đẩy thành công hoặc kéo về ghi
  sự kiện); máy còn sự kiện chưa từng lên Cloud (tạo bởi bản trước e9560cc) thì giữ và đánh dấu
  dirty để lần đẩy sau tải lên.
- **Xung đột áp dụng cho mọi lượt đẩy** của máy đã từng đồng bộ, kể cả `saveStudents` / `saveSchedule`:
  Cloud có bản mới hơn từ thiết bị khác thì lượt đẩy bị từ chối (trước đây tab mở từ trước ghi đè âm
  thầm). Đổi lại, sửa đồng thời trên hai máy giờ hiện cảnh báo xung đột thay vì lặng lẽ mất dữ liệu.
- **Nhánh công khai đẩy lỗi** (dữ liệu riêng tư đã lên): toast "CHƯA cập nhật được trang sinh viên",
  dấu `publicPendingAt` được giữ; lần đẩy sau hoặc lần mở `admin.html` sau (sau lượt kéo tự động
  thành công) đẩy lại `tvts_public`.
- **Tab sinh viên mở lâu / khôi phục từ bfcache** kéo lại **riêng** `tvts_public/eventBoard` (kèm
  `meta` để phân biệt "bảng rỗng" với "đọc lỗi") khi quay lại tab, khi `pageshow` từ bfcache và mỗi 3
  phút; sự kiện đã xoá biến mất, kéo lỗi thì giữ bảng đang hiện. Không kéo cả nhánh để không nạp lại
  ca rảnh đang tick dở.

## 14. Tháng 4 **hoặc** 5 tuần — ra mắt ở bản `20261127_5tuan` (2026-11-28; token hiện hành xem `index.html`)

### 14.1 Quy tắc lịch mới (chỉ từ 12/2026 trở đi)
Một tuần Thứ Hai–Thứ Sáu thuộc về tháng chứa ngày **Thứ Năm** của nó. Quy tắc này
CHỈ áp dụng cho các tháng `(năm*12 + tháng) >= (2026*12 + 12)`; mọi tháng trước đó
giữ nguyên quy tắc cũ (Thứ Hai đầu tiên của tháng, đúng 4 tuần) nên kho lưu trữ
10/2026 và 11/2026 không xê dịch một ngày nào.

| Tháng | Số tuần | Khoảng |
|---|---|---|
| 11/2026 | 4 | 02/11 → 27/11 (KHÔNG đổi) |
| 12/2026 | **5** | 30/11/2026 → 01/01/2027 |
| 01/2027 | 4 | 04/01 → 29/01 |

Số tuần N **chỉ** được lấy qua `MonthCalendarHelper.getWeekCount(month, year)`.
Không nơi nào được suy N từ ngày hôm nay hay viết cứng 4.

### 14.2 Ngày nghỉ lễ
Bảng ngày lễ (`MM-DD`, hiện có `01-01` — Tết Dương lịch) nằm trong
`js/month_calendar.js`. Ca của ngày đóng: sức chứa 0, không bị báo "thiếu người",
ô tick đăng ký bị vô hiệu kèm chữ "Nghỉ lễ", bảng lịch ghi "Nghỉ lễ", chấm công
không tính. Vì vậy 12/2026 có **48** ca mở (50 − 2), không phải 50.

### 14.3 Chuyển kỳ 12/2026 (chạy MỘT lần, tự động)
Khi mở `admin.html`, nếu lịch đã lưu của một tháng ≥ mốc chuyển kỳ không khớp
lịch mới, hệ thống dựng lại khung tháng đó và **ánh xạ ca gán tay theo NGÀY
THẬT** (ca cũ → ngày thật theo lịch cũ → tuần mới chứa ngày đó). Ca xếp tự động
của tháng bị chuyển kỳ bị bỏ — tháng phải được **xếp lại**.
Ca gán tay chỉ còn ở cờ `manuallyEdited` trong lịch đã lưu (máy không có sổ tay
gán tay, bản khôi phục) cũng được thu theo ngày trước khi dựng lại. Nếu tháng bị
chuyển kỳ là tháng đang nhận đăng ký, **ca rảnh theo tuần của CTV cũng được dời
theo ngày thật** (một lần, có dấu `availabilityCalendar` đi kèm bản ghi CTV; dấu
này bị lọc khỏi `tvts_public`). Ở MỌI lần nạp, ca rảnh của tháng đăng ký có
`registeredWeekCount` nhỏ hơn số tuần của tháng (biểu mẫu 4 tuần cũ — gộp sau
chuyển kỳ, kéo từ Cloud hay khôi phục) cũng được dời theo ngày; bản ghi 12/2026
không có `registeredWeekCount` thì **không đoán** — mục 5 "Ca rảnh này theo lịch
cũ hay lịch mới?" của bảng việc cần làm để cán bộ chọn *Dời theo lịch cũ* hoặc
*Đã đúng lịch mới*. Chuyển kỳ lúc nạp trang **không** đánh dấu "chưa đẩy" (nếu
không, lượt kéo tự động ngay sau đó bị chặn và máy cũ hơn Cloud kẹt ở bản cũ):
chỉ khi lượt kéo áp về một bản Cloud còn 4 tuần (máy = bản Cloud + chuyển kỳ)
thì kết quả mới được đẩy lên, đúng một lần. Thao tác này
*idempotent*: chạy lần hai không đổi gì. Người dùng thấy đúng một thông báo
(mỗi tháng một lần trên mỗi máy):

> 🗓️ Tháng 12/2026 đã chuyển sang 5 tuần (30/11 → 01/01). Lịch tự động cần xếp lại;
> X ca gán tay đã được giữ theo ngày.

Bản công bố cho sinh viên: nếu lịch công khai của tháng đang áp dụng có lịch
không khớp quy tắc mới thì coi như **chưa công bố** (thà hiện "Đang Tổng Hợp
Lịch" còn hơn in sai ngày cho cả tháng).

### 14.4 Rules
`database.rules.json` cho `weekNum` khoảng **1–5**. Email chủ sở hữu không đổi
(§13.7 vẫn đúng). **Phải Publish lại Rules** sau khi deploy, nếu không mọi đề
xuất đổi ca ở tuần 5 bị máy chủ từ chối.

### 14.5 THỨ TỰ TRIỂN KHAI của bản này
| # | Việc | Bỏ qua thì sao |
|---|---|---|
| 1 | **Deploy code** (GitHub Pages). Token `?v=` = token **đang có trong `index.html` / `admin.html`** (bản này ra với `20261127_5tuan`; tại cc824a3 đã là `20261128_sukien`) | Máy đang cache chạy `js/student.js` MỚI với `js/month_calendar.js` CŨ: 5 thẻ tuần trên một lịch 4 tuần |
| 2 | Mở `admin.html` → chuyển kỳ 12/2026 chạy tự động, đọc kỹ thông báo | Không có: bước này tự chạy, chỉ cần mở trang |
| 3 | **Kiểm tra ca rảnh 12/2026.** Bước 2 đã tự dời ca rảnh đăng ký theo lịch cũ sang tuần mới theo NGÀY THẬT (một lần, kể cả CTV chỉ đăng ký qua cổng sinh viên: "tuần 1" cũ 07/12 → Tuần 2 mới; ca 01/01 bị bỏ), nhưng **Tuần 1 mới (30/11 → 04/12) chưa ai đăng ký**. Có file Google Form thì **nhập lại** (nhận cả mẫu 4 và 5 cột tuần, ghi đè theo đúng ngày); không thì thu thêm ca rảnh Tuần 1 | Tuần 1 (30/11 → 04/12) không ai được xếp; ca rảnh các tuần khác vẫn đúng ngày |
| 4 | **Tự Động Phân Bổ Lịch** cho 12/2026 | Tháng hiện 0/48 ca, chưa có lịch |
| 5 | **Trung tâm Đồng bộ → Đẩy Lên Cloud** | Máy sinh viên vẫn thấy lịch cũ |
| 6 | Firebase Console → **Rules** → dán `database.rules.json` → **Publish** | Đổi ca tuần 5 bị từ chối |
