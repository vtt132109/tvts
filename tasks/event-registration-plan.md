# Kế hoạch: Đăng ký sự kiện trực tuyến (admin tạo, sinh viên đăng ký, tự đóng khi đủ, hạn mức Cũ/Mới)

> Lập 2026-11-26 (Opus 5.5, người lập kế hoạch). Người thực thi: Sonnet, làm tuần tự theo §7, mỗi bước một commit nhỏ, kiểm được riêng.
> Yêu cầu gốc: *"Thêm sự kiện: bên quản trị sẽ thêm sự kiện và bên sinh viên sẽ thấy và đăng ký sự kiện đó, sẽ đóng khi đủ sinh viên, đóng tự động, thêm các lựa chọn về số người được đăng ký, số người cũ và số người mới, và có thể tắt được và để ai cũng đăng ký được."*
> Mọi số dòng dưới đây đã kiểm ngày 26/11 trên working tree (HEAD `0e8fab6` + thay đổi chưa commit của các phiên khác). **Số dòng sẽ trôi** khi các phiên khác merge: luôn grep lại theo tên hàm/id trước khi sửa.

## 0. Quy tắc cho người thực thi

1. Áp dụng nguyên **§0 của `tasks/ui-redesign-plan.md`** (không commit/push khi chưa được đồng ý, không đọc `data/`, `*.csv`, `.antigravity/`, giữ CRLF, sửa bằng Edit, không `git stash`/`git add -A`, kiểm chứng đúng cây sẽ commit, không làm yếu assertion).
2. **H24 mở rộng cho tính năng này:** phía sinh viên (`index.html`, `js/student.js`, module mới `js/event_board.js`) và nhánh `tvts_public/eventBoard` **không** chứa: vai trò, `old`/`new` như giá trị nhóm, `Cũ`/`Mới`, `tập sự`, `poolOf`, số ghế Cũ/Mới có gắn nhãn. Nhóm ghế chỉ dùng mã mờ `a` (chung), `p`, `q`; ánh xạ `p/q ↔ Cũ/Mới` **ngẫu nhiên theo từng sự kiện** và chỉ nằm ở dữ liệu riêng tư của cán bộ.
3. **Ratchet giao diện** (`tests/ui_contract.test.js`, `tests/fixtures/ui_budget.json`): không thêm `style="` mới vào `index.html`, `admin.html`, `js/admin.js`, `js/student.js` (ngân sách 81/406/272/36 chỉ được giảm); không thêm `!important`, hex trần, bản vá `[data-theme="dark"] .x`. Dùng class mới tiền tố `ev-` trong `css/style.css`, màu qua biến token. ID chỉ được **thêm** (ảnh chụp `tests/fixtures/ui_ids.json`).
4. Modal do JS dựng phải đạt H4 (`modal-overlay modal-backdrop` + `role="dialog"` + `aria-modal="true"` + `tabindex="-1"` + `aria-labelledby` trên cùng thẻ mở). Không tăng số modal thiếu H4 trong ratchet.
5. Chữ cấm H14 (`Người Cũ`, `Phân Loại`, …) vẫn cấm cả trong bản xuất danh sách đăng ký.

### Bộ kiểm chứng (KC) dùng ở mọi bước

| # | Lệnh | Đạt khi |
|---|---|---|
| KC1 | `node tests/run_all_tests.js` | Tất cả PASS; ghi mức tăng số test |
| KC2 | `node scripts/clean_code.js` | exit 0 |
| KC3 | `npm run test:e2e` (trước đó `netstat -ano \| findstr :8137`, tắt server lạ) | Tất cả PASS |
| KC4 | `git diff --stat` + `file <path>` | Chỉ đổi đúng dòng; file CRLF vẫn CRLF |

---

## 1. Khớp với mô hình EventManager / bảng công hiện có

**Hiện trạng đã kiểm:**

| Thành phần | Vị trí | Ghi chú |
|---|---|---|
| `EventManager` (localStorage `ts_scheduler_events_v1`) | `js/payroll_events.js:26-131` | `getEvents` 27, `saveEvents` 56, `addEvent` 66-99 (bản ghi: `id, title, date, monthKey, location, timeOfDay, workUnits, assignedStudentIds, note, createdAt`), `assignStudent` 101, `deleteEvent` 121. **Không có** `updateEvent`. |
| Công sự kiện | `js/payroll_events.js:177-215` | Đếm công khi `assignedStudentIds` chứa `student.id` **hoặc MSSV** (`:196-197`). |
| Khoá lưu | `js/admin.js:43`, `js/cloud_sync.js:25` | `EVENTS: 'ts_scheduler_events_v1'` (khai báo hai nơi). |
| Form sự kiện (modal JS) | `js/admin.js:7818-7950` (`handleOpenAddEventModal`), lưu `:7952-7994` (`handleSaveEvent`, **sửa = xoá + thêm** ở `:7983-7989`), xoá `:7996`, bảng `window.renderEventsTable` `:8107` | Form dùng rất nhiều `style=` inline; chọn CTV bằng checkbox `.event-student-cb`. |
| Tab admin | `admin.html:340` (nút `btn-tab-events`), `admin.html:1047-1080` (`#tab-event-mgmt`, `#table-events`, `#events-table-body`), `js/admin.js:3918` | 7 cột. |
| Sự kiện lên Cloud | Riêng tư: `js/cloud_sync.js:1298` (`buildPayload`). **Công khai: `js/cloud_sync.js:1692`** (`events: sanitizePublicData(...)`) | Nhánh công khai đang chứa nguyên mảng sự kiện **kèm `assignedStudentIds` (MSSV người đi sự kiện)**; trang sinh viên không dùng (grep `js/student.js`: 0 lần `events`). `applyPublicPayload` ghi lại vào `EVENTS` ở `:1841`. |

**Quyết định thiết kế:**

| Câu hỏi | Chọn | Lý do |
|---|---|---|
| Thực thể mới hay dùng lại? | **Dùng lại** bản ghi sự kiện của `EventManager` (cùng `id`), thêm khối con `registration` | Một sự kiện vừa để đăng ký vừa để tính công; không nhân đôi dữ liệu. |
| Khối `registration` | `{ enabled, open, mode: 'any'\|'split', capacity, oldSeats, newSeats, deadline (ms), poolOf: {old:'p'\|'q', new:'q'\|'p'}, description, startTime, endTime }` + mảng `registeredMssvs` (đồng bộ từ Cloud) | `poolOf` sinh ngẫu nhiên khi bật `split`, **chỉ** ở localStorage + `tvts_production_data` (riêng tư). |
| Đăng ký có tự vào công không? | **Có, tự động** (chủ dự án chốt). Khi admin tải yêu cầu (`applyRequestsPayload`), `EventManager.syncRegistrants(regsMap)` ghi `evt.registeredMssvs`; `calculateEventWorkUnits` (`js/payroll_events.js:189-199`) đếm khi MSSV/id nằm trong `assignedStudentIds ∪ registeredMssvs` (không cộng trùng) | Người vắng: cán bộ "Gỡ" khỏi danh sách đăng ký (được cả sau hạn) ⇒ mất công ở lần đồng bộ kế tiếp. Bảng công hiện dòng "Danh sách đăng ký cập nhật lúc …" và tự tải yêu cầu (im lặng) trước khi tính nếu lần tải cuối > 10 phút. |
| Sửa sự kiện | Thêm `EventManager.updateEvent(id, patch)` giữ `createdAt`, dùng thay cặp xoá+thêm ở `js/admin.js:7983-7989` | Xoá+thêm giữ `id` nhưng mất `createdAt`; với đăng ký thì `id` là khoá trên Firebase, phải ổn định. |

---

## 2. Mô hình dữ liệu và thực thi phía máy chủ

### 2.1 Vì sao dùng "ghế"

Rules của Realtime Database không đếm được số con. Vì vậy sức chứa được thực thi bằng **danh sách ghế đặt trước**: mỗi ghế là một khoá cố định, ghi **một lần**. Không còn ghế trống thì không ai ghi được: **tự đóng khi đủ**, ở phía máy chủ. Người huỷ thì ghế trống lại, sự kiện tự mở lại.

### 2.2 Các nhánh

| Nhánh | Giá trị | Ai đọc | Ai ghi | Vai trò? |
|---|---|---|---|---|
| `tvts_public/eventBoard/{E}` | `{ title, description, date, timeOfDay, startTime, endTime, location, workUnits, open, deadline, seats: { a0:true, … } hoặc { p0:true,…, q0:true,… }, updatedAt }` | mọi người | cán bộ (PATCH công khai) | **Không.** `p/q` là mã mờ, ánh xạ ngẫu nhiên theo sự kiện |
| `tvts_production_data/eventPools/{E}/{MSSV}` | `'p'` hoặc `'q'` | cán bộ (Rules có sẵn) | cán bộ (`pushToCloud`) | Gián tiếp (cần `poolOf` để giải mã). Chỉ sinh cho sự kiện `mode:'split'` đang bật |
| `tvts_requests/event_seats/{E}/{seat}` | `uid` | `auth != null` (để đếm chỗ, thấy ghế của mình) | sinh viên ghi một lần / huỷ; cán bộ | Không (chỉ uid ẩn danh) |
| `tvts_requests/event_seat_mssv/{E}/{seat}` | `MSSV` | cán bộ | sinh viên (một lần, kiểm nhóm) / huỷ; cán bộ | Không |
| `tvts_requests/event_regs/{E}/{MSSV}` | `{ seat, uid, at, fullName? }` | chủ MSSV (`mssv_owner`), cán bộ | sinh viên (một lần) / huỷ; cán bộ | Không |

Ba nhánh `tvts_requests/*` được ghi **trong một PATCH nhiều đường dẫn** vào `tvts_requests.json`:
```json
{ "event_seats/E/p3": "<uid>", "event_seat_mssv/E/p3": "2299001", "event_regs/E/2299001": { "seat": "p3", "uid": "<uid>", "at": { ".sv": "timestamp" }, "fullName": "Nguyễn Văn A" } }
```
Trong ghi nhiều đường dẫn, `newData` là cây **sau** cập nhật, nên mỗi nhánh kiểm chéo hai nhánh kia (§5): ghế ↔ MSSV ↔ đăng ký phải trỏ về nhau, nếu không thì cả PATCH bị từ chối (nguyên tử). Huỷ là cùng ba khoá với `null`.

`tvts_production_data` được PATCH **trước** `tvts_public` (`js/cloud_sync.js:3035` rồi `:3074`), nên `eventPools` luôn có trước khi bảng công khai mở sự kiện.

### 2.3 Rò rỉ vai trò: phân tích và quyết định

| Kênh | Rủi ro | Xử lý |
|---|---|---|
| Nhãn/số Cũ–Mới trên bảng công khai | Cao | Không có. Chỉ `seats` mã `p*/q*`; ánh xạ ngẫu nhiên theo sự kiện, không công bố. |
| Sinh viên biết ghế mình là `p` hay `q` | Thấp | Ánh xạ đổi theo từng sự kiện ⇒ biết `p` ở sự kiện E không cho biết vai trò, trừ khi đối chiếu người đã biết vai trò. **Chấp nhận.** |
| Thử ghế nhóm kia bị từ chối | Thấp | Như trên. Client thử theo thứ tự xáo trộn, thông báo chung "Không còn chỗ phù hợp cho bạn", không nói "nhóm". |
| Đọc `eventPools` | Không | Chỉ cán bộ. Rules đọc được mọi đường dẫn khi đánh giá nên không cần công khai. |
| **Có sẵn trước tính năng này** | **Cao** | `publicStudentRecord` công bố `role` cho mọi CTV (`js/cloud_sync.js:1566-1582`, dòng `1572`), và lịch công khai giữ `oldMember/newMember` kèm object sinh viên. Tức **`tvts_public` hiện đã lộ vai trò**, trái H24. Ngoài phạm vi kế hoạch này; đề xuất việc riêng "H24-public" (Q9). Thiết kế sự kiện không phụ thuộc vào lỗ này và không làm nó tệ hơn. |
| `events` công khai kèm `assignedStudentIds` | Trung bình (lộ ai đi sự kiện nào) | Bước E3 thay bằng `eventBoard` (whitelist) và gửi `events: null` một lần để xoá trên Cloud. |

### 2.4 Các tình huống

| Tình huống | Cách xử lý | Phía máy chủ? |
|---|---|---|
| Đủ người | Hết ghế trống ⇒ ghi bị từ chối; UI "Đã đủ người" | Có |
| Hai người tranh ghế cuối | Ghế ghi một lần (`!data.exists()`); người thua nhận 401/permission_denied ⇒ client đọc lại, thử ghế trống khác (tối đa 3 vòng), hết thì "Đã đủ" | Có |
| Đăng ký trùng (cùng MSSV) | `event_regs/{E}/{MSSV}` ghi một lần | Có |
| Đăng ký MSSV người khác | Cần `mssv_owner/{MSSV} === auth.uid` (giữ chỗ hiện có, chỉ MSSV trong `mssvIndex`) | Có |
| Hạn đăng ký | `now < eventBoard/E/deadline` | Có (giờ máy chủ) |
| Tắt "Mở đăng ký" | `eventBoard/E/open === true` bắt buộc khi ghi | Có (sau khi admin đẩy) |
| Hạn mức Cũ/Mới | Ghế `p*`/`q*` chỉ nhận MSSV có `eventPools/E/MSSV` cùng chữ cái; `a*` nhận mọi CTV | Có |
| Sinh viên huỷ / đổi ý | Được bất cứ lúc nào **trước khi đăng ký đóng**: `open === true && now < deadline`. **Đủ người không chặn huỷ**: người đang có ghế huỷ được, ghế trống lại và sự kiện tự mở lại. Xoá cả ba khoá trong một PATCH. "Đổi" = huỷ rồi đăng ký lại (mỗi sự kiện một ghế) | Có |
| Cán bộ gỡ người | Ba khoá `null` bằng quyền cán bộ, bất kể hạn | Có |
| Cán bộ thêm hộ | Chọn ghế trống đúng nhóm, ghi ba khoá bằng quyền cán bộ (`uid` = uid cán bộ) | Có (nhánh cán bộ) |
| Tăng sức chứa | Thêm khoá ghế mới (`a{n}`…) | — |
| Giảm sức chứa | Chỉ bỏ ghế **trống** có số lớn nhất; không đủ ghế trống ⇒ UI chặn, yêu cầu gỡ người trước | UI (ghế đã ngồi vẫn hợp lệ dù bị bỏ khỏi `seats`, vì Rules chỉ kiểm lúc ghi) |
| Đổi `any` ↔ `split` khi đã có người | **Chặn ở UI** (v1). Phải gỡ hết người đăng ký hoặc tạo sự kiện mới | UI |
| CTV mới thêm sau khi đẩy | Chưa có `eventPools` ⇒ bị từ chối ở chế độ `split` cho tới lần đẩy kế tiếp (tự động khi lưu) | Có |
| Đổi máy/trình duyệt | `mssv_owner` gắn uid cũ ⇒ dùng "Giải phóng MSSV" sẵn có; huỷ/xem đăng ký theo `mssv_owner`, không theo uid cũ | Có |
| Rules chưa publish | Nhánh mới không có quyền ghi ⇒ mọi ghi bị từ chối; UI báo "Chưa mở đăng ký trực tuyến" | Có (thất bại an toàn) |
| Giờ máy sinh viên lệch | UI tính trạng thái theo giờ máy, Rules theo giờ máy chủ; từ chối thì đọc lại và hiện lý do chung | — |

---

## 3. Giao diện sinh viên (`index.html`, `js/student.js`, `js/event_board.js`)

**Vị trí:** section mới `<section class="card ev-board" id="section-student-events" aria-labelledby="ev-board-title">` đặt **giữa** `#section-student-registration` (mở ở `index.html:175`) và `#section-student-lookup` (`index.html:560`). Ẩn hẳn (`style.display = 'none'` theo H5, đặt bằng JS) khi `eventBoard` không có sự kiện nào hiển thị. Không động vào khối đổi ca (`index.html:145`).

**Tương thích Material 3 (GĐ3 chưa bắt đầu):** markup dùng `.card` hiện có + class mới `ev-*` thêm vào **cuối** `css/style.css` trong phạm vi `.student-page`, màu qua biến (`--primary`, `--bg-card`… là alias sẽ trỏ sang vai trò M3 theo §3.3 của kế hoạch UI). Khi làm S1–S7, thẻ sự kiện theo công thức thẻ M3 (bo `xl`, chip trạng thái), không cần đổi JS.

**Mỗi sự kiện là một `<article class="ev-card">`** trong `<ul class="ev-list" role="list">`: h3 tên, ngày + buổi/giờ, địa điểm, mô tả, chip trạng thái (chữ + icon, không chỉ màu), dòng "Còn N/Y chỗ" (chỉ **tổng** còn lại; không bao giờ theo Cũ/Mới), nút hành động.

| Trạng thái (`EventBoard.statusOf`) | Điều kiện (theo thứ tự ưu tiên) | Chip | Nút |
|---|---|---|---|
| `registered` | Có ghế mang uid của mình, hoặc `event_regs/E/MSSV` tồn tại | "Bạn đã đăng ký" | "Huỷ đăng ký" khi `open && now < deadline` (kể cả khi đủ người); ngược lại chữ "Đăng ký đã đóng, liên hệ Ban Tuyển Sinh để huỷ" |
| `closed` | `open !== true` | "Đã đóng đăng ký" | ẩn |
| `expired` | `now ≥ deadline` | "Hết hạn đăng ký" | ẩn |
| `full` | Mọi ghế trong `seats` đã có người | "Đã đủ người" | `aria-disabled="true"` + lý do |
| `open` | còn lại | "Đang mở · còn N chỗ" | "Đăng ký" |
| (ẩn) | `date` < hôm nay − 1 ngày | — | — |

**Luồng đăng ký:**
1. MSSV: lấy từ `#input-studentid` nếu đã nhận diện được (CTV trong danh bạ), nếu không thì ô `#ev-mssv-input` (`inputmode="numeric"`, `pattern`) trong section; hiện họ tên để xác nhận (không vai trò).
2. Bấm "Đăng ký" ⇒ nút đổi thành "Xác nhận đăng ký" (hai bước, không modal) ⇒ `CloudSyncManager.claimMssv` (sẵn có, `js/cloud_sync.js:2191`; lỗi `forbidden` hiện nguyên thông điệp "Giải phóng MSSV").
3. `CloudSyncManager.registerEvent(E, mssv, fullName)`: đọc `event_seats/E`, xếp ghế trống theo thứ tự xáo trộn (gồm cả `p`/`q`), thử lần lượt; tối đa `min(số ghế trống, 12)` PATCH; thành công thì dừng.
4. Kết quả qua vùng `aria-live="polite"` `#ev-live` + `showToast`; focus chuyển về chip trạng thái của thẻ vừa thao tác.
5. Làm mới: khi tải trang, sau mỗi thao tác, nút "Làm mới", và mỗi 60 s khi tab đang hiển thị (`visibilitychange`). Một GET `tvts_requests/event_seats.json` cho mọi sự kiện.

**Truy cập:** điểm chạm ≥ 44px; nút có `aria-describedby` trỏ chip trạng thái; thời gian viết rõ "Hạn đăng ký: 17:00 thứ Sáu 05/12"; không dùng màu làm tín hiệu duy nhất; `prefers-reduced-motion` tôn trọng; không tràn ngang ở 320–390px (H18).

**Thông điệp lỗi (không nhắc nhóm/vai trò):** "Sự kiện vừa đủ người.", "Không còn chỗ phù hợp cho bạn. Liên hệ Ban Tuyển Sinh nếu cần.", "Đăng ký đã đóng hoặc hết hạn.", "Bạn đã đăng ký sự kiện này rồi.", "Chưa mở đăng ký trực tuyến."

---

## 4. Giao diện quản trị (`admin.html`, `js/admin.js`, `js/payroll_events.js`)

### 4.1 Form tạo/sửa (mở rộng `handleOpenAddEventModal`, `js/admin.js:7818`)

Giữ trường cũ (`event-input-title/date/timeofday/workunits/location/note`, danh sách `.event-student-cb`). Thêm fieldset "Đăng ký trực tuyến" (class `ev-admin-*`, **không** inline style):

| Trường | id | Kiểu | Mặc định | Kiểm tra |
|---|---|---|---|---|
| Mô tả cho sinh viên | `event-input-description` | textarea | "" | ≤ 500 ký tự |
| Giờ bắt đầu / kết thúc | `event-input-start-time`, `event-input-end-time` | `time` | theo buổi (07:30/11:30, 13:00/16:30) | end > start |
| Cho sinh viên đăng ký | `event-input-reg-enabled` | checkbox | tắt | — |
| Mở đăng ký | `event-input-reg-open` | checkbox (switch, `aria-checked`) | bật | — |
| Không phân biệt Cũ/Mới | `event-input-reg-any` | checkbox | bật | Đổi khi đã có người ⇒ chặn |
| Tổng số người | `event-input-reg-capacity` | number 1–200 | 10 | ≥ số đã đăng ký |
| Số Cũ / Số Mới | `event-input-reg-old`, `event-input-reg-new` | number ≥ 0 | 0 | Chỉ bật khi tắt "Không phân biệt"; tổng = Cũ + Mới (ô tổng thành chỉ đọc) |
| Hạn đăng ký | `event-input-reg-deadline` | `datetime-local` | giờ bắt đầu sự kiện | ≤ thời điểm bắt đầu |
| Tự đóng khi đủ | (chữ cố định) | — | luôn bật, không danh sách chờ | Sức chứa là giới hạn cứng |

Không có trường "Cho phép huỷ"/"Hạn huỷ": sinh viên luôn huỷ được tới khi đăng ký đóng (chủ dự án chốt).

Thông báo trong form (admin được thấy vai trò): "Sinh viên chỉ thấy tổng số chỗ, không thấy số Cũ/Mới."

### 4.2 Bảng và danh sách người đăng ký

- Bảng `#table-events`: thêm cột "Đăng ký" (`X/Y`, chip Đang mở / Đã đủ / Đã đóng / Hết hạn). Đổi `colspan="7"` của dòng rỗng thành 8. Nút "👥" mở danh sách.
- Modal `#modal-event-registrants` (dựng bằng JS, đạt H4): bảng STT, MSSV, Họ tên, Nhóm (badge Cũ/Mới — admin được phép; dùng class `badge-old`/`badge-new` sẵn có), Thời điểm đăng ký, nút "Gỡ". Đầu modal: đếm theo nhóm `Cũ a/A · Mới b/B` khi `split`.
- Nút: "Thêm người" (chọn CTV chưa đăng ký, tự chọn ghế đúng nhóm), "Gỡ" cũng là cách đánh dấu vắng (mất công tự động), "Xuất CSV" (qua `escapeCsvCell`; cột: STT, MSSV, Họ tên, Nhóm, Thời điểm; **không** dùng chữ `Người Cũ`/`Phân Loại`).
- Dữ liệu: `applyRequestsPayload` (`js/cloud_sync.js:2711`) lưu `event_regs` + `event_seats` vào khoá mới `EVENT_REGS: 'ts_event_registrations_v1'` (khai báo ở cả `js/admin.js:43` và `js/cloud_sync.js:25`). Khoá này **không** vào `buildPublicPayload` và **không** vào `buildPayload` (nguồn sự thật là `tvts_requests`). Nút "Nhận ca rảnh" hiện có (`js/admin.js:992`) đã tải toàn bộ `tvts_requests`; thêm nút "Làm mới" trong modal gọi cùng hàm.

---

## 5. Rules (`database.rules.json`)

`<STAFF>` dưới đây là **nguyên văn** điều kiện cán bộ đang dùng (giữ y hệt để `scripts/set_owner_email.js` và test 12.22 còn đúng):
```
auth.token.email != null && auth.token.email_verified === true && auth.token.firebase.sign_in_provider === 'google.com' && (auth.token.email.toLowerCase() === 'vutientai10@gmail.com' || root.child('staff').child(auth.uid).val() === true || root.child('staff_emails').child(auth.token.email.toLowerCase().replace('.', '%2E')).val() === true)
```
Viết tắt dùng trong snippet (người thực thi **thay bằng chuỗi đầy đủ**, Rules không có macro):
- `<REQ>` = `newData.parent().parent().parent()` (cây `tvts_requests` sau cập nhật)
- `<BOARD>` = `root.child('tvts_public').child('eventBoard').child($eventId)`
- `<OWNER(x)>` = `root.child('tvts_requests').child('mssv_owner').child(x).val() === auth.uid`
- `<POOL(m)>` = `root.child('tvts_production_data').child('eventPools').child($eventId).child(m).val()`

Thêm vào trong `"tvts_requests": { … }`, cạnh `swaps`:
```json
"event_seats": {
  ".read": "auth != null",
  "$eventId": {
    "$seat": {
      ".write": "auth != null && ((<STAFF>) || (!data.exists() && newData.val() === auth.uid && <REQ>.child('event_seat_mssv').child($eventId).child($seat).exists()) || (data.exists() && !newData.exists() && !<REQ>.child('event_seat_mssv').child($eventId).child($seat).exists() && root.child('tvts_requests').child('event_seat_mssv').child($eventId).child($seat).isString() && <OWNER(root.child('tvts_requests').child('event_seat_mssv').child($eventId).child($seat).val())>))",
      ".validate": "newData.isString() && newData.val().length <= 128 && $seat.matches(/^[apq][0-9]{1,3}$/) && $eventId.matches(/^[A-Za-z0-9_-]{1,64}$/)"
    }
  }
},
"event_seat_mssv": {
  "$eventId": {
    "$seat": {
      ".write": "auth != null && ((<STAFF>) || (!data.exists() && newData.isString() && <OWNER(newData.val())> && <BOARD>.child('open').val() === true && now < <BOARD>.child('deadline').val() && <BOARD>.child('seats').child($seat).val() === true && ($seat.beginsWith('a') || ($seat.beginsWith('p') && <POOL(newData.val())> === 'p') || ($seat.beginsWith('q') && <POOL(newData.val())> === 'q')) && <REQ>.child('event_seats').child($eventId).child($seat).val() === auth.uid && <REQ>.child('event_regs').child($eventId).child(newData.val()).child('seat').val() === $seat) || (data.exists() && !newData.exists() && <OWNER(data.val())> && <BOARD>.child('open').val() === true && now < <BOARD>.child('deadline').val() && !<REQ>.child('event_regs').child($eventId).child(data.val()).exists()))",
      ".validate": "newData.isString() && newData.val().matches(/^[A-Za-z0-9_-]{2,32}$/) && $seat.matches(/^[apq][0-9]{1,3}$/)"
    }
  }
},
"event_regs": {
  "$eventId": {
    "$mssv": {
      ".read": "auth != null && (data.child('uid').val() === auth.uid || <OWNER($mssv)> || (<STAFF>))",
      ".write": "auth != null && ((<STAFF>) || (!data.exists() && <OWNER($mssv)> && newData.child('uid').val() === auth.uid && newData.child('seat').isString() && <REQ>.child('event_seat_mssv').child($eventId).child(newData.child('seat').val()).val() === $mssv) || (data.exists() && !newData.exists() && <OWNER($mssv)> && data.child('seat').isString() && !<REQ>.child('event_seats').child($eventId).child(data.child('seat').val()).exists()))",
      ".validate": "newData.hasChildren(['seat','uid','at']) && newData.child('seat').isString() && newData.child('seat').val().matches(/^[apq][0-9]{1,3}$/) && newData.child('uid').isString() && newData.child('uid').val().length <= 128 && newData.child('at').isNumber() && newData.child('at').val() <= now && $mssv.matches(/^[A-Za-z0-9_-]{2,32}$/) && (!newData.child('fullName').exists() || (newData.child('fullName').isString() && newData.child('fullName').val().length <= 200))"
    }
  }
}
```
Ghi chú kỹ thuật:
- Hạn/huỷ chỉ kiểm ở `event_seat_mssv` (đủ, vì ba khoá buộc đi cùng nhau). `now` là giờ máy chủ; `deadline` lưu **ms epoch** (số). Nhánh huỷ **không** kiểm ghế trống, nên đủ người vẫn huỷ được. Thiếu trường ⇒ so sánh lỗi ⇒ từ chối (an toàn).
- Mỗi `child(x)` với `x` động đều đứng sau một kiểm tra `isString()`/`exists()` bằng `&&` để tránh lỗi đánh giá.
- `tvts_public` và `tvts_production_data` **không đổi rules** (`eventBoard`, `eventPools` nằm dưới quyền cán bộ sẵn có).
- Số lần xuất hiện email chủ sở hữu tăng (6 nhánh `<STAFF>` mới); test 12.22 vẫn yêu cầu ≥ 13 và giống hệt nhau.

**Triển khai (chủ dự án làm, theo thứ tự):**

| # | Việc | Nếu bỏ qua thứ tự |
|---|---|---|
| 1 | Deploy code (GitHub Pages) sau khi E1–E9 merge; đổi cache token `?v=` | Máy cũ không biết `eventBoard` (vô hại) |
| 2 | Mở admin, tạo sự kiện với "Mở đăng ký" **tắt**, lưu ⇒ tự đẩy `eventPools` (riêng tư) rồi `eventBoard` (công khai, đồng thời xoá `events` công khai cũ) | — |
| 3 | Firebase Console → Realtime Database → Rules: dán `database.rules.json` (đã chạy `node tests/run_all_tests.js`), Publish | Publish trước bước 2: vô hại (chưa có bảng ⇒ không ai đăng ký được) |
| 4 | Bật "Mở đăng ký", lưu | — |
| Hoàn tác | Tắt "Mở đăng ký" (tức thì sau khi đẩy); hoặc publish lại Rules cũ (nhánh mới quay về cấm ghi; dữ liệu còn nguyên) | — |

**Tương thích ngược:** không nhánh cũ nào đổi rules; client cũ bỏ qua khoá mới; `applyPublicPayload` của bản mới bỏ qua `events` vắng mặt (`Array.isArray(null)` = false ở `js/cloud_sync.js:1841`).

---

## 6. Kiểm thử

| Lớp | File | Nội dung |
|---|---|---|
| Logic thuần | `tests/event_board.test.js` (mới, thêm vào `tests/run_all_tests.js`) | `buildSeatPlan(any,10)` = `a0..a9`; `split(3,5)` = `p0..p2`+`q0..q4` khi `poolOf.old='p'` và đảo khi `'q'`; `resizeSeatPlan` chỉ bỏ ghế trống số lớn nhất, báo lỗi khi thiếu; `statusOf` đủ 5 trạng thái + biên `now === deadline`; `seatAttemptOrder` chỉ chứa ghế trống, có xáo trộn (seed); `buildRegisterPatch`/`buildCancelPatch` đúng 3 khoá, `.sv` timestamp |
| Admin model | `tests/payroll_events.test.js` | `updateEvent` giữ `id`, `createdAt`; chuẩn hoá `registration` (giá trị sai ⇒ mặc định); `poolOf` sinh một lần, không đổi khi sửa; chặn đổi `mode` khi có người; `syncRegistrants` ghi/xoá `registeredMssvs`; `calculateEventWorkUnits` đếm hợp `assignedStudentIds ∪ registeredMssvs` không trùng, người bị gỡ mất công |
| Cloud payload | `tests/cloud_sync.test.js` (nhóm mới) | `buildPublicPayload().eventBoard`: chỉ khoá whitelist; chuỗi JSON không chứa `poolOf`, `role`, `"old"`, `"new"`, `Cũ`, `Mới`, `tập sự`, `assignedStudentIds`, `eventPools`; `events === null`; sửa 9.27 (`:1013-1027`) để quét `eventBoard`. `buildPayload().eventPools` chỉ có sự kiện `split` đang bật, giá trị ∈ {p,q}. `applyRequestsPayload` ghi `EVENT_REGS` |
| Cloud client | `tests/cloud_sync.test.js` (fetch giả) | `registerEvent`: gọi `claimMssv` trước; PATCH đúng URL `tvts_requests.json` + 3 khoá; 401 ở ghế đầu ⇒ đọc lại, thử ghế khác; hết ghế ⇒ `{ success:false, reason:'full' }`; không bao giờ gửi chữ cái nhóm do client tự suy từ vai trò (client không có vai trò) |
| Rules (chuỗi) | `tests/cloud_sync.test.js` nhóm 12 (12.30+) | `event_seats['.read'] === 'auth != null'` (không `true`); ghi ghế có `!data.exists()` và `newData.val() === auth.uid`; `event_seat_mssv` có `mssv_owner`, `eventPools`, `eventBoard`, `now <`, `beginsWith('p')`; `event_regs` có `!data.exists()` + `mssv_owner`; `event_seat_mssv`/`event_regs` không có `.read` cho người thường; 12.22 vẫn xanh |
| H24 | `tests/ui_contract.test.js:264` | Thêm `js/event_board.js` vào danh sách quét. `tests/fixtures/ui_budget.json:43` `internalScriptTags` 19 → 21 |
| E2E | `tests/e2e/events.spec.js` (mới) | Trang sinh viên với `page.route('**/*.firebaseio.com/**')` giả: thấy thẻ, 5 trạng thái, đăng ký thành công/đủ/tranh ghế (lần 1 trả 401), huỷ; DOM sinh viên không chứa chữ cấm H24; 390px không tràn. Trang admin: tạo sự kiện split 3/5, tổng chỉ đọc, chặn giảm dưới số đã đăng ký, mở danh sách đăng ký (H4) |
| Rules thật (đề xuất, tùy chọn) | `tests/rules_emulator/events.rules.test.js` | Cần **[BẠN]** đồng ý thêm devDependency `firebase-tools` + `@firebase/rules-unit-testing` và Java. Chạy `npx firebase emulators:exec --only database "node tests/rules_emulator/events.rules.test.js"`; **không** nằm trong `npm test`. Kịch bản: đủ ghế; tranh ghế cuối (2 client); trùng MSSV; MSSV người khác; ghế sai nhóm; ghế ngoài `seats`; quá hạn; `open:false`; huỷ trong/ngoài hạn; huỷ thiếu một khoá (bị từ chối); cán bộ gỡ/thêm; PATCH chỉ ghế không kèm MSSV (bị từ chối); đọc `event_seat_mssv` bằng phiên ẩn danh (bị từ chối) |

---

## 7. Các bước thực thi

**Điều kiện bắt đầu (E0):** các việc đang chạy song song đã merge vào `main`:
- Phiên tối ưu xếp lịch: `js/scheduler.js`, `js/admin.js`, `admin.html`.
- Phiên "khoá đăng ký khi công bố lịch": `js/student.js`, `js/admin.js` ~`8555-8765`, `database.rules.json`.
- Phiên UI redesign 0.3/0.4/1.1/1.2: `css/style.css`, `tests/`, `scripts/` (`tests/ui_contract.test.js`, `tests/fixtures/ui_budget.json`, `tests/e2e/ui.spec.js`, `tests/run_all_tests.js` đang chưa commit).
Sau đó: `git status` sạch, chạy KC1–KC3 lấy mốc, grep lại mọi neo ở §1 và §4.

| Bước | Việc | File | Kiểm chứng riêng | Commit |
|---|---|---|---|---|
| **E1** | Module thuần `js/event_board.js` (IIFE, `window.EventBoard`, không phụ thuộc DOM/vai trò): `buildSeatPlan`, `resizeSeatPlan`, `statusOf(board, seats, now, myUid, myReg)`, `countTaken`, `seatAttemptOrder(rng)`, `buildRegisterPatch`, `buildCancelPatch`, `formatDeadlineVi`. Nạp ở **cả hai** trang, **sau** `common.js`, **trước** `student.js`/`admin.js`, cùng token `?v=` | `js/event_board.js`, `index.html`, `admin.html`, `tests/event_board.test.js`, `tests/run_all_tests.js`, `tests/fixtures/ui_budget.json` (19→21), `tests/ui_contract.test.js` (thêm file vào quét H24) | KC1–KC4; `deploy_manifest` xanh | `feat(events): add shared seat-plan module` |
| **E2** | `EventManager.updateEvent`, `normalizeRegistration`, sinh `poolOf` ngẫu nhiên, `syncRegistrants(regsMap)` (ghi `registeredMssvs`), `calculateEventWorkUnits` đếm `assignedStudentIds ∪ registeredMssvs`; `handleSaveEvent` dùng `updateEvent` | `js/payroll_events.js`, `js/admin.js` (`:7983-7989`), `tests/payroll_events.test.js` | KC1, KC2 | `feat(events): editable events with registration settings` |
| **E3** | `buildPayload` thêm `eventPools`; `buildPublicPayload` thay `events` bằng `eventBoard` (whitelist) + `events: null`; `applyPublicPayload` lưu `EVENT_BOARD` (khoá mới `ts_event_board_v1`) và bỏ ghi `EVENTS` từ công khai; khoá `EVENT_REGS`, `EVENT_BOARD` ở `js/cloud_sync.js:25` (+ `js/admin.js:43` cho `EVENT_REGS`) | `js/cloud_sync.js`, `js/admin.js`, `tests/cloud_sync.test.js` | KC1, KC2; test không-rò-rỉ | `feat(events): publish role-free event board, private pools` |
| **E4** | Rules §5 + test chuỗi 12.30+ | `database.rules.json`, `tests/cloud_sync.test.js` | KC1; `node -e "JSON.parse(require('fs').readFileSync('database.rules.json','utf8'))"`; 12.22 | `feat(rules): seat-based event registration` |
| **E5** | API `CloudSyncManager`: `readEventSeats()`, `readMyEventReg(E, mssv)`, `registerEvent(E, mssv, fullName)`, `cancelEventReg(E, mssv)`, `staffAddEventReg(E, mssv, seat)`, `staffRemoveEventReg(E, mssv, seat)`; hàm PATCH nhiều đường dẫn dùng chung kiểu `putRequestNode` (`:2134`); `applyRequestsPayload` lưu `EVENT_REGS`; export ở cuối file (~`:3380-3439`) | `js/cloud_sync.js`, `tests/cloud_sync.test.js` | KC1, KC2 | `feat(events): client registration API with retry` |
| **E6** | Form admin §4.1 (fieldset mới bằng class), kiểm tra hợp lệ, khoá đổi chế độ khi có người | `js/admin.js` (`handleOpenAddEventModal`, `handleSaveEvent`), `css/style.css` (khối `ev-admin-*` cuối file), `tests/payroll_events.test.js` hoặc `tests/regression_guard.test.js` (id mới có trong template) | KC1–KC4; ratchet inline không tăng | `feat(admin): event registration settings form` |
| **E7** | Cột "Đăng ký" + modal `#modal-event-registrants` (H4), Gỡ/Thêm/Xuất CSV; tự tải yêu cầu trước khi tính bảng công | `js/admin.js` (`renderEventsTable` `:8107`), `admin.html` (thead `:1062-1072`, chỉ thêm `<th>`), `css/style.css` | KC1–KC4 | `feat(admin): event registrants panel` |
| **E8** | Section sinh viên §3 + luồng đăng ký/huỷ + làm mới 60 s | `index.html` (giữa `:556` và `:560`), `js/student.js` (hàm `renderEventBoard`, `handleEventAction`; gọi trong `initStudentPortal` `:534`), `css/style.css` (`ev-*` trong `.student-page`) | KC1–KC4; H24 (`ui_contract` 3.2/3.3) xanh; `index.html`/`student.js` không thêm `style="` | `feat(student): event board and registration` |
| **E9** | E2E `tests/e2e/events.spec.js` (route giả Firebase, dữ liệu giả `2299xxxx`) | `tests/e2e/events.spec.js` (và `tests/e2e/seed.js` nếu cần cho phép route giả) | KC3 | `test(e2e): event registration flows` |
| **E10** (tùy chọn, **[BẠN]**) | Test Rules bằng emulator | `tests/rules_emulator/*`, `package.json` (devDeps), `firebase.json` (emulator port) | Chạy lệnh emulator ở §6 | `test(rules): emulator suite for events` |
| **E11** | Tài liệu: SECURITY.md §13 (mô hình ghế, thứ tự triển khai, lỗ H24-public còn mở), README (hướng dẫn cán bộ), đổi cache token khi phát hành | `SECURITY.md`, `README.md`, `index.html`, `admin.html` | KC1–KC3 | `docs(events): security model and runbook` |

Ghi chú bước E1: thứ tự nạp đúng là `common.js` → `event_board.js` → (`cloud_sync.js` …) → `student.js`/`admin.js`; kiểm `tests/common.test.js:175-217` và các test thứ tự `store`/`audit` (H2). Tên file khớp `^js/[a-z0-9_]+\.js$`.

---

## 8. Quyết định

### 8.1 Đã chốt (chủ dự án, 26/11)

| # | Quyết định | Áp dụng ở |
|---|---|---|
| D1 | Đăng ký được xác nhận ngay khi có ghế, không cần cán bộ duyệt | §2, §3 |
| D2 | Sinh viên đổi/huỷ bất cứ lúc nào trước khi đăng ký đóng (hết hạn hoặc admin tắt). Đủ người **không** chặn huỷ: huỷ trả ghế, tự mở lại | §2.4, §3, Rules §5 |
| D3 | Đăng ký **tự động** tính công sự kiện | §1, §4.2, E2/E7 |
| D4 | Không danh sách chờ | §2.1, §4.1 |
| D5 | Trang sinh viên hiện số chỗ còn lại, **chỉ tổng** ("Còn N/Y chỗ"), không bao giờ theo Cũ/Mới (H24) | §3 |

### 8.2 Còn mở (đề xuất mặc định)

| # | Câu hỏi | Đề xuất mặc định |
|---|---|---|
| Q6 | "Ai cũng đăng ký được" là mọi CTV hay cả sinh viên ngoài danh sách? | **Mọi CTV trong danh bạ** (giữ chặn `mssvIndex`). Mở cho người ngoài phải bỏ chặn chiếm MSSV, rủi ro cao. |
| Q7 | Hạn đăng ký mặc định | Giờ bắt đầu sự kiện. |
| Q8 | Đổi Cũ/Mới ↔ chung khi đã có người | **Chặn** (v1). |
| Q9 | Lỗ có sẵn: `tvts_public/directory` công bố `role` (`js/cloud_sync.js:1572`) và lịch công khai giữ `oldMember/newMember` | **Mở việc riêng "H24-public"** sau tính năng này: bỏ `role` khỏi `publicStudentRecord` và sửa `js/student.js:1970-1993, 2657-2726` để không cần vai trò. Không chặn tính năng sự kiện. |
| Q10 | Ngừng công bố `events` (lộ ai đi sự kiện nào) | **Đồng ý**, làm trong E3. |
| Q11 | Thêm bộ test emulator (cần Java + 2 devDependency) | **Có, nhưng tùy chọn**, chạy tay trước khi publish Rules; không đưa vào CI lúc đầu. |
