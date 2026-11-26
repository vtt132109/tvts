# Kế Hoạch Thiết Kế Lại Giao Diện (UI Redesign): hướng **Material 3 Expressive**, lập 2026-11-25, viết lại 2026-11-26

> **Trạng thái (26/11):** chủ dự án đã **chọn hướng Material 3 Expressive** (D1). Bản này thay bản "Học Thuật+" ngày 25/11; phần không phụ thuộc hướng thiết kế được giữ nguyên (§0, §1, 0.3, 0.4, 1.1, 1.2, §4.1, bài học QA).
> - **Việc dở trước đây đã commit và đang chạy live:** `b724f82` (deploy suy danh sách JS/CSS từ thẻ của hai trang + tách `js/web_backup.js`) và `0e8fab6` (GitHub Actions lên bản Node 24). Site đã deploy ngày 26/11. Bước 0.1 và 0.2 cũ **đã xong**.
> - **Đang làm song song (một phiên khác):** 0.3, 0.4, 1.1, 1.2 trong `css/`, `tests/`, `scripts/`. Người thực thi các bước khác **không sửa** những file đó cho tới khi phiên kia báo xong; xem §6.
> - Chưa có bước redesign M3 nào (GĐ2 trở đi) được bắt đầu. Working tree lúc viết (26/11): sạch, chỉ có `?? tasks/ui-redesign-plan.md`.
> - Mọi bản dựng thử nằm trong `design-preview/` (đã gitignore, không bao giờ deploy). Bản đã duyệt: [design-preview/m3-expressive/index.html](../design-preview/m3-expressive/index.html).

- Người lập kế hoạch: Opus 5.5. Người thực thi: Sonnet 5.5 (làm tuần tự theo §4, mỗi bước một commit nhỏ, kiểm được riêng).
- Ký hiệu **[BẠN]**: việc hoặc quyết định chỉ chủ dự án làm được (chọn, duyệt ảnh, cho phép commit/push). Ký hiệu **[ẢNH]**: bước phải có ảnh trước/sau được **[BẠN]** duyệt trước khi phát hành.
- Đầu vào: kiểm kê giao diện (51 ảnh "trước"), kiểm tra repo/CI/live, rà ràng buộc test, 7 bản dựng thử (3 hướng gốc + Bento, Command Center, Lịch Trung Tâm, M3 Expressive) kèm QA, và ghi chú chuyển đổi (porting notes) của người dựng bản M3.

## Mục lục

0. [Quy tắc bắt buộc cho người thực thi](#0-quy-tắc-bắt-buộc-cho-người-thực-thi)
1. [Tóm tắt tình trạng hiện tại](#1-tóm-tắt-tình-trạng-hiện-tại)
2. [Hướng thiết kế đã chọn: Material 3 Expressive](#2-hướng-thiết-kế-đã-chọn-material-3-expressive)
3. [Kiến trúc CSS theo M3](#3-kiến-trúc-css-theo-m3)
4. [Lộ trình thực hiện](#4-lộ-trình-thực-hiện)
5. [Rủi ro, hoàn tác và quyết định cần bạn chốt](#5-rủi-ro-hoàn-tác-và-quyết-định-cần-bạn-chốt)
6. [Theo dõi tiến độ](#6-theo-dõi-tiến-độ)
7. [Phụ lục](#7-phụ-lục)
8. [Nhật ký sửa đổi](#8-nhật-ký-sửa-đổi)

---

## 0. Quy tắc bắt buộc cho người thực thi

1. **Không commit và không push** khi người dùng chưa đồng ý trong chat. Không chạy lệnh git làm đổi lịch sử hay nhánh. Không ghi Firebase/Cloud.
2. **Không đọc** `data/`, `*.csv`, `.antigravity/` (dữ liệu thật). Mọi mock, ảnh chụp và test mới chỉ dùng dữ liệu giả: "Nguyễn Văn A", MSSV `2299xxxx`, SĐT `0900 000 00x`.
3. **Giữ CRLF.** Sửa tại chỗ bằng Edit, không ghi đè cả file. Sau mỗi bước kiểm hai việc: `git diff --stat` chỉ đếm đúng số dòng thật sự đổi, và `file <path>` vẫn báo "CRLF" với file vốn là CRLF.
4. **Chỉ một file CSS** (lý do ở §3.1). Không tạo file CSS/JS mới, trừ khi bước đó nói rõ.
   - Deploy **không** còn là rào cản: `static.yml` tự suy danh sách từ thẻ `<script src="js/…">` và `<link href="css/…">` của hai trang, và `tests/deploy_manifest.test.js` chạy thật bước publish (đã commit ở `b724f82`).
   - Rào cản thật: ba test CSS (`regression_guard` 5.4, 6.5, 6.6 ở dòng 691, 791, 859) và các ratchet của bước 0.3 chỉ đọc `css/style.css`.
   - Tên file JS/CSS mới phải khớp `^js/[a-z0-9_]+\.js$` / `^css/[a-z0-9_-]+\.css$`. **Không nới mẫu này.**
5. **Không chạy `npm test` song song** với phiên khác đang ghi file (hai suite audit/store đọc thẳng `js/admin.js`). Một lần chạy đỏ thì chạy lại trước khi kết luận.
6. **Kiểm chứng đúng cây sẽ commit.** Test đọc mã nguồn thô từ đĩa. Trước mỗi commit:
   - `git diff --name-only -- index.html admin.html css js tests scripts .github package.json playwright.config.js` (phần **chưa stage**) phải rỗng, và `git status --porcelain --untracked-files=all -- js tests scripts css .github` không còn dòng `??`. Khi đó KC trên working tree chính là KC trên cây sẽ commit.
   - Nếu buộc phải để lại phần chưa stage: xuất cây đã stage ra scratchpad (`git ls-files -z -- index.html admin.html css js tests scripts package.json | xargs -0 git checkout-index -f --prefix=<scratchpad>/staged/`) rồi chạy KC1–KC2 trong đó.
   - **Không dùng `git stash`** (ghi vào working tree, bỏ qua file untracked). Stage bằng danh sách đường dẫn tường minh; không `git add -A`, `git add .`, `-f`. **Không bao giờ** stage `design-preview/`.
7. **Đọc test liên quan trước khi sửa.** §4.1 liệt kê hợp đồng mà test khóa; §3.10 liệt kê assertion bị chạm theo từng bước. Không làm yếu assertion để test xanh. Đổi assertion phải có quyết định **[BẠN]** ghi ở §5.2. Làm **chặt hơn** thì được, ghi lý do trong commit.
8. **Không đổi tên class hay id cũ.** Class M3 mới chỉ được **thêm vào cuối** danh sách class. Biến CSS cũ (`--primary`, `--bg-card`…) được giữ làm **alias** tới vai trò M3 cho tới GĐ5 (§3.3).
9. Mỗi bước kết thúc bằng **Bộ kiểm chứng chuẩn (KC)**. Ghi kết quả và **mức tăng** số test vào §6.

### Bộ kiểm chứng chuẩn (KC)

| # | Lệnh / việc | Đạt khi |
|---|---|---|
| KC1 | `npm test` | Tất cả PASS. Đọc dòng `TỔNG CỘNG`, ghi vào §6. Mốc 26/11 (HEAD `0e8fab6`, trước khi 0.3 thêm suite): **725/725, 22 suite**. Máy không có bash thì `deploy_manifest` bỏ qua test D và E (bắt buộc trên CI). §6 ghi **mức tăng** của từng bước |
| KC2 | `node scripts/clean_code.js` | exit 0 (cú pháp mọi `js/*.js` và file trang nạp, `console.log`, cân bằng `<div>` (kể cả trong `<style>`), tham chiếu an toàn) |
| KC3 | `npm run test:e2e` | Tất cả PASS (mốc 16/16, cộng số test `ui.spec.js` khi 0.3 xong). **Trước khi chạy:** `netstat -ano \| findstr :8137`. `playwright.config.js` có `reuseExistingServer: true`, nên Playwright **dùng lại** bất cứ server nào đang nghe ở 8137. Có tiến trình lạ thì tắt, hoặc mở `http://127.0.0.1:8137/admin.html` và xác nhận đúng `?v=` của repo này |
| KC4 | `node scripts/ui_capture.js --label <mã bước>` (bước 0.4) | Ảnh 390×844 và 1440×900, sáng và tối, trong `design-preview/_after/<mã>/`, cùng tên với `_current/`. Đã mở và so từng cặp |
| KC5 | `node scripts/ui_audit.js --label <mã bước>` (bước 0.4) | Không phát sinh lỗi mới so với mốc: tương phản AA, cuộn ngang ở 320/360/390/768/820/1023/1024/1440 (admin: cả 3 chế độ xem), chữ < 12px, điểm chạm < 44px khi pointer coarse, lỗi console |
| KC6 | Chỉ khi bước có đụng khối in: E2E in (`ui.spec.js`) và `page.pdf()` ở **cả hai theme** | Bản in không có nav, nút, toast, nhãn vai trò; thẻ Người trực 1/2 **cùng** màu nền, viền, chữ; không chữ sáng trên giấy trắng; nền trang trắng; bảng đủ cột |

---

## 1. Tóm tắt tình trạng hiện tại

### 1.1 Mã nguồn

- **HEAD `0e8fab6` (26/11), cây sạch** trừ file kế hoạch này. `npm test` **725/725 (22 suite)** theo lần chạy 26/11; `clean_code` exit 0; E2E 16/16 (mốc lập kế hoạch). Đo lại ở bước đầu tiên của phiên thực thi.
- Việc dở ngày 25/11 (tách `web_backup` + sửa đường deploy, 20 đường dẫn) đã vào **`b724f82`**; `0e8fab6` chỉ nâng phiên bản Actions. Không còn bẫy "commit thiếu file".
- E2E chỉ chạy được khi đã cài Chrome Headless Shell vào `%LOCALAPPDATA%\ms-playwright`.

### 1.2 CI và bản live

- Deploy **xanh** và site đã cập nhật ngày 26/11 (theo báo cáo chủ dự án). Ba module `csv_import.js`, `payroll_events.js`, `web_backup.js` đã được publish.
- `static.yml` suy danh sách JS **và** CSS từ thẻ của hai trang; `tests/deploy_manifest.test.js` (A–E) khóa việc đó. `scripts/clean_code.js` kiểm **thẻ script trên hai trang ∪ mọi `js/*.js` trên đĩa** (không thu hẹp).
- **Cache-bust token** hiện là `?v=20261125_modules` ở `index.html:18` / `admin.html:21` (link CSS) và mọi thẻ script nội bộ. Mỗi lần phát hành đổi **21 thẻ** (index 7 script, admin 12 script, 2 link CSS). **Không** đụng 4 thẻ Firebase trên `www.gstatic.com`.
- **Lỗ hổng token CSS đã được lấp**: `tests/common.test.js:193-217` giờ gom cả `href="css/…?v="` (bước 0.3 cũ mục 6 không còn cần).

### 1.3 Giao diện: kết quả kiểm kê (51 ảnh "trước" trong `design-preview/_current/`)

| Mức | Vấn đề | Bằng chứng |
|---|---|---|
| **CHẶN** | **Bảng phân công admin biến mất trên điện thoại.** `css/style.css:6694` ẩn `.timetable-wrapper` khi ≤768px cho agenda sinh viên, nhưng `admin.html:833` gắn class này cho `#admin-single-week-wrapper` mà admin không có agenda | Ở 390px lưới 0×0. **Đang sửa ở 1.1** |
| **Cao (riêng tư)** | **Lịch admin in ra vẫn mã hoá vai trò bằng màu.** Ca 2 người: `oldMember` luôn Chính Thức, `newMember` Tập Sự (`js/scheduler.js:834-835`); template gắn `role-old`/`role-new` (`js/admin.js:4686,4691`); CSS tô khác màu (`css/style.css:1261-1269`, chữ `:1296-1297`, bản vá tối `:2637-2696`). Không khối in nào trung hoà | **Đang sửa ở 1.2** |
| Cao | "Toàn cảnh 1 tháng" trên điện thoại rộng 4.792px trong khung 308px | `detail-admin-master-month-mobile.png`. **Đang sửa ở 1.1** |
| Cao | Chế độ tối vá bằng **170** selector `[data-theme="dark"] .x` (hex cứng) và vẫn sót: tab không active đen trên đen, 4 nút preset trắng trơn, "Hiển thị lịch" nền trắng, thống kê công bằng nền trắng, pill "Cần xử lý" thành thanh tím | `admin-14-schedule-dark-desktop.png` |
| Cao | Tương phản thấp: `--text-muted #64748b` 4,29–4,34:1 trên nền tint ở cỡ 11–12px; pill trạng thái 2,41:1 và 2,07:1 (chữ `--success`/`--warning` trên nền nhạt, `style.css:1229-1243`); nút đăng xuất 3,95:1 | Quét WCAG |
| Cao | Ma trận sinh viên: ô đã chọn chữ xanh đậm trên chàm; trên điện thoại mất cột "Ca/Giờ" | `detail-student-matrix-grid-mobile.png` |
| Cao | Header điện thoại chiếm nửa màn hình (admin `.header-actions` 397px); header sinh viên dính đè thanh tuần | `detail-admin-header-mobile.png` |
| TB | 3 tab thật và 5 nút mở hộp thoại giống hệt nhau; thanh tab tràn không dấu hiệu; chuỗi `build …` trong header | `detail-admin-header-*.png` |
| TB | Emoji là toàn bộ hệ icon (246 nút ở admin, 94 ở sinh viên) | Kiểm kê |
| TB | **Style inline** (đếm `style="` ngày 26/11): `admin.html` 405, `index.html` 81, `js/admin.js` 265, `js/student.js` 36 | grep |
| TB | 20 điểm chạm < 44px ở admin khi 390px; sinh viên: nút tuần 33px, chip chọn nhanh 38px | Kiểm kê |
| TB | Không thứ bậc nút: cụm "XÓA" cạnh nút chính; tab CTV có 6 nút 6 màu | Kiểm kê |
| TB | Bảng CTV trên điện thoại cắt MSSV, cột thao tác ngoài màn hình | `detail-admin-student-table-mobile.png` |
| TB | Trang sinh viên có 3 bộ chọn tuần; nút "Bỏ chọn" bị cắt chữ | `detail-student-matrix-mobile.png` |
| Thấp | 4 kiểu tab. Modal là **một** hệ vỏ (`.modal-overlay`/`.modal-backdrop`, `js/a11y_modal.js` bẫy focus) nhưng **hai tên panel** (`.modal-box`, `.modal-content`). 3 hộp thoại do JS dựng (`#danger-confirm-overlay` `js/admin.js:3341-3345`, `#modal-monthly-payroll` `:7557-7562`, `#modal-event-form` `:7754-7759`) thiếu bộ H4 trên vỏ ngoài | Đọc `a11y_modal.js:26,144` |
| Thấp | 12 breakpoint khác nhau; **305 `!important`** (đếm 26/11); khoảng 14 cỡ chữ trong dải 10,5–16,8px | Kiểm kê |

### 1.4 Những thứ đang tốt, phải giữ

- Thang `z-index` đã token hoá (`--z-*`, `style.css:77-83`); test 6.6 cấm số trần.
- Nhãn vai trò **không lọt sang trang sinh viên** (`index.html`, `js/student.js` không có class/thuộc tính vai trò; trừ `#swap-sender-role-badge` luôn `display:none`). Khi in, `.student-role-badge` bị ẩn nhờ quy tắc đầu tiên của `style.css` (dòng 5-7).
- Skip link, `aria-live` cho toast, roving tabindex cho tab tuần, bẫy focus cho **mọi** `.modal-overlay`/`.modal-backdrop` (MutationObserver theo `class` và `style`).
- Script anti-FOUC inline trong `<head>` (`index.html:70-84`, `admin.html:129-143`), đọc `prefers-color-scheme` khi chưa có lựa chọn lưu.
- **Ma trận sinh viên đã có sẵn cả hai cơ chế trạng thái chọn**: `.slot-toggle:has(input:checked)` (`style.css:785-796`) **và** class dự phòng `.slot-toggle.selected` (`style.css:784`) do `updateCheckboxVisual` đặt (`js/student.js:1475-1483`). Ô bị xếp kín có `td.sv-slot-taken`/`sv-slot-free` do JS đặt (`js/student.js:252-264`). M3 dùng lại đúng các hook này.

### 1.5 Đính chính và số liệu nền (kiểm lại 26/11)

- **Không thêm khối `@media (prefers-color-scheme)` trong CSS**: lựa chọn "sáng" được lưu bằng cách *xoá* attribute, nên khối đó sẽ đè lựa chọn người dùng. Bản M3 preview cũng chỉ dùng `[data-theme="dark"]` (`design-preview/m3-expressive/index.html:95`).
- **Thẻ `<meta name="theme-color">` đã có**, mỗi trang một thẻ không có `media`: `index.html:6` (`#f8fafc`), `admin.html:6` (`#0f172a`). Bước 2.3 **thay** thẻ này bằng hai thẻ có `media` (không thêm thẻ thứ ba).
- **Font**: cả hai trang nạp `family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap` (`index.html:15`, `admin.html:17`). Weight 800 dùng ở 36 khai báo trong `style.css` (cộng inline ở `admin.html` và `js/admin.js`). M3 preview dùng **đúng URL này** và dùng 800 cho số liệu/tiêu đề, nên **không đổi font**.
- **Token chưa định nghĩa đang được tham chiếu (có fallback)**: `--bg-surface-2` (`admin.html:1984`, fallback `#f8fafc`) và **`--bg-body`** (`admin.html:757`, fallback `rgba(99,102,241,.05)`; mới phát hiện 26/11). Định nghĩa chúng là thay đổi nhìn thấy được, nên chỉ làm ở 2.3 (`--bg-surface-2`) và A4 (`--bg-body`: bỏ inline, không định nghĩa).
- **Token khai báo nhưng không dùng** (grep CSS/HTML/JS = 0): `--secondary-hover`, `--secondary-light`, `--role-old-bg`, `--role-new-bg`, `--shadow-glow`, `--text-inverse`, `--transition-slow`. Vẫn giữ làm alias để không vỡ gì.
- **Không có khai báo biến CSS nào ngoài hai khối token** (`style.css:9-87` và `:92-141`; grep 26/11), và không JS nào gọi `style.setProperty('--…')`. Đây là điều kiện để lớp alias ở §3.3 hoạt động an toàn.
- **Nền tô bằng biến tương tác** (sẽ đổi cặp chữ ở 2.2): `background: var(--primary)` ở `style.css:185, 919, 1461, 3069, 3141, 5498, 6136, 6415`; gradient dùng `--primary` ở `:289, 833, 4853`; `background: var(--danger)` ở `:1421, 5500`; `var(--secondary)` ở `:5499`. Có **33** chỗ `color: #fff|#ffffff|white` trong CSS.
- **`:has()` đang dùng** ở `style.css:601-617` (thẻ chọn vai trò), `:785-796` (ma trận), `:5716` (cột vai trò admin). Comment `:5432` đã ghi chính sách "trình duyệt không hỗ trợ sẽ bỏ qua".
- **Khối in**: 6 khối `@media print` (`style.css:5, 1611, 3837, 4404, 5950, 5997`). `#tab-schedule` ở dòng 1638 là selector chết (tab thật là `#tab-schedule-mgmt`).
- **`<style>` trong trang** (chứa CSS nút chọn theme, `.view-mode-toggle`, `.modal-close-btn` cùng bản vá tối viết hex): `index.html:22-67`, `admin.html:25-126`. Regex đếm bản vá tối **không** thấy các bản vá này.
- **Ảnh `_current`**: coi cả `design-preview/` là nhạy cảm, **không bao giờ commit** (`.gitignore` đã có dòng `design-preview/`, commit ở `b724f82`).

---

## 2. Hướng thiết kế đã chọn: Material 3 Expressive

### 2.1 Các bản dựng thử

Mỗi bản là một HTML tự chứa, có nút chuyển Sinh viên/Quản trị và Sáng/Tối, dữ liệu giả. Mở bằng `file://`, hoặc chạy `$env:PORT=<cổng trống>; node tests/e2e/server.js` (PowerShell) rồi vào `/design-preview/<thư mục>/index.html`. Không dùng 8137.

| Hướng | File | Trạng thái |
|---|---|---|
| **Material 3 Expressive** | [design-preview/m3-expressive/index.html](../design-preview/m3-expressive/index.html), ảnh trong `shots/` (student desktop/mobile sáng, admin desktop sáng/tối, admin mobile sáng) | **ĐÃ CHỌN (D1)** |
| Học Thuật, Điều Hành, Thân Thiện | `design-preview/hoc-thuat/`, `dieu-hanh/`, `than-thien/` | Tham khảo chi tiết mượn (§2.3) |
| Bento, Command Center, Lịch Trung Tâm | `design-preview/bento/`, `command-center/`, `lich-trung-tam/` | Tham khảo |
| Hiện trạng | `design-preview/_current/` (51 ảnh) | Mốc "trước" |

### 2.2 Bản M3 Expressive gồm những gì (đọc từ bản dựng)

| Khía cạnh | Trong bản dựng | Dòng trong `design-preview/m3-expressive/index.html` |
|---|---|---|
| Màu | Seed `#6633E6`, bảng tonal M3 đủ vai trò (`primary`, `secondary`, `tertiary`, `error`, `success`, `warning`, `surface-c-lowest…highest`, `outline(-variant)`, `inverse-*`, `scrim`) cho sáng và tối | 24-60, 95-128 |
| Độ nổi | Tonal elevation: phân lớp bằng màu bề mặt; bóng (`--m3-elev-1..4`) chỉ cho lớp nổi (FAB, modal, toast, thanh dính) | 54-59 |
| Hình khối | Thang `xs 4 · sm 8 · md 12 · lg 16 · lg-i 20 · xl 28 · xl-i 32 · xxl 48 · full`; bo bất đối xứng cho thẻ trang trí; nút "morph" bo góc khi nhấn | 61-64, 235, 318 |
| Chữ | Be Vietnam Pro; thang M3 (display/headline/title/body/label), tăng cỡ ở ≥769px; **label-s = 11px** | 66-74, 89-92 |
| Chuyển động | Spring `cubic-bezier(.3,1.3,.5,1)` (300ms) và `(.22,1.18,.36,1)` (460ms); `prefers-reduced-motion` tắt hết | 81-85, 932-935 |
| Thành phần | Nút pill (filled/tonal/elevated/outlined/text/danger/warn), **button group** thay segmented, **pill tabs** thay tab gạch chân, chip, badge/pill trạng thái, banner tonal, thẻ ô lịch có **class trạng thái**, ma trận `:has(:checked)`, bảng chuyển thẻ khi hẹp, modal bo 48, toast nền inverse | 179-205, 224-314, 343-374, 421-449, 503-592, 744-815, 836-929 |
| Trạng thái ca | đủ = success-container, thiếu = warning-container, trống = error-container; màu thương hiệu tím **tách hẳn** ba màu này | 769-773, 307-310 |
| Forced colors | Viền `CanvasText` cho bề mặt không viền | 936-939 |

**Ghi chú chuyển đổi của người dựng** (đã kiểm lại và đưa vào kế hoạch): thay hệ biến (§3.3), bỏ nhiều viền để dùng bề mặt tonal (§3.4), lớp biến thể nút (2.7a), segmented → button group (2.7b), tab gạch chân → pill tab (2.7c), ô lịch admin cần class trạng thái do JS đặt (A5), ma trận dùng `:has(:checked)` (S3), bảng CTV `display:block` khi hẹp (A7), `:has()` dùng ở 4 chỗ (D19), nhãn nhỏ nhất 11px (D18).

**Những thứ của bản dựng KHÔNG được chép nguyên** (trái quy tắc dự án):

| Trong bản dựng | Vì sao không | Thay bằng |
|---|---|---|
| `body { overflow-x: hidden }` (dòng 138) | Che tràn thay vì sửa (bài học QA 6) | Sửa tận gốc; KC5 đo tràn |
| `!important` trong `.period-th` (dòng 537, 539, 544) và `.bulk-bar .btn` (897) | §3.1 cấm `!important` mới ngoài in/prefs | Sửa độ ưu tiên |
| Tên class preview (`.btn--filled`, `.slot-card`, `.nav-tab`, `.week-tab`…) | Quy tắc 8: không đổi markup cho đẹp tên | Gom class **cũ** vào công thức; chỉ thêm class M3 khi không có hook (§3.4) |
| Khối `--z-bar`, `--z-chrome` | Trùng thang `--z-*` đang có | `--z-subnav: 40`, `--z-action-bar: 60` |
| Không có bản in | Bản in là chức năng thật | §3.6 |
| `.badge` cỡ 11px, chữ HOA 11px | Sàn 12px của dự án (KC5) | D18 |

### 2.3 Quyết định: **Material 3 Expressive** (D1, đã chốt 26/11)

Lý do giữ nguyên cách triển khai "token trước, thành phần sau" của bản kế hoạch cũ: M3 là một **hệ vai trò màu**, nên phần lớn thay đổi nhìn thấy được đến từ việc trỏ biến cũ sang vai trò M3 (§3.3), rủi ro test gần bằng 0. Thay đổi cấu trúc (button group, pill tab, class trạng thái ô lịch) đi sau và theo từng bề mặt.

**Chi tiết mượn từ các bản dựng khác** (chỉ những gì hợp M3):

| # | Mượn từ | Chi tiết | Hợp M3 vì | Bước |
|---|---|---|---|---|
| B1 | Thân Thiện (QA) | **In luôn dùng bảng sáng**: trong `@media print` đặt lại `--m3-*` về giá trị sáng cho cả `[data-theme="dark"]`, bề mặt trắng, chữ đen | M3 không định nghĩa bản in; cần cho người dùng chế độ tối | 1.2 (lưới an toàn), 2.3 |
| B2 | Thân Thiện | **Thanh bước có trạng thái** `data-sv-step` trên `.student-reg-card` (`1/2/3/done`) + `aria-current="step"` | Bản M3 có `.step--done/--now` nhưng tĩnh; JS đặt trạng thái thì mới đúng | S2 |
| B3 | Thân Thiện + Điều Hành | **Nhãn vai trò khác hình dạng**: Chính Thức chấm vuông đặc, Tập Sự vòng rỗng (`::before`) | Bản M3 phân biệt `.badge--old/--new` chỉ bằng màu container; thêm hình dạng để an toàn cho người mù màu | A6 |
| B4 | Thân Thiện (QA) | **Lưới admin ≤1023,98px là danh sách** | Bản M3 cũng chuyển ở `max-width:1023px` (dòng 808); trùng bước 1.1 | 1.1 |
| B5 | Command Center + Điều Hành | **Mọi con số tabular** (MSSV, ngày, giờ, đếm, KPI) | Bản M3 có `.tnum`; áp rộng hơn | 2.5a |
| B6 | Học Thuật (QA) | **`scroll-padding-top/bottom`** cho mọi thanh dính, và nhãn nút icon dùng `.sr-only` | Bản M3 đã có (dòng 132-134, 148) | 2.7, S4, A3 |
| B7 | Thân Thiện | **Ma trận điện thoại xếp theo ngày** (Sáng \| Chiều) | Chỉ là **phương án thay thế** cho D6; mặc định theo bản M3 (5 cột tràn mép, ô ≥44px) | S3 nếu D6 chọn |

**Không mượn**: serif tiêu đề (Học Thuật; không thuộc M3 và thêm 25–40 KB), navy/đồng thau, Inter, mật độ < 44px (Điều Hành), dark-first (Command Center), ngăn kéo bên phải khi bấm ca (Lịch Trung Tâm: đổi luồng tương tác, để v2), lưới bento 12 cột (bản M3 đã có hàng KPI), bottom tab bar cho admin, gói cấu hình Firebase trong `<details>`.

**Lưu ý về độ phủ:** bản M3 **chưa** vẽ màn đăng nhập, toàn cảnh tháng, phần lớn modal (chỉ có một modal mẫu), hộp thoại đổi ca của sinh viên, ngăn sao lưu/chấm công/cloud và bản in. Các màn này làm theo công thức ở §3.4; mỗi màn bắt buộc **[ẢNH]**.

### 2.4 Bài học từ QA, áp dụng cho bản thật

1. Nhãn của nút chỉ có icon dùng `.sr-only` (clip), **không** `display:none`.
2. Thanh dính đi kèm `scroll-padding-top/bottom` trên `html` (WCAG 2.4.11).
3. Nút chỉ hiện khi hover đặt trong `@media (hover: hover)`, luôn hiện khi `(pointer: coarse)`.
4. Khung `overflow:auto` phải `position: relative`, nếu không `.sr-only` thoát ra làm trang cuộn ngang.
5. Track grid/flex dùng `minmax(0,1fr)` hoặc `min-width: 0`.
6. Không dùng `body { overflow-x: hidden }` để che tràn (bản M3 có dòng này, **không chép**).
7. Script tương phản **không gộp trùng** các nút văn bản giống nhau.
8. Vòng focus luôn có `outline-offset: 2px`. Bản M3 dùng outline 3px `--m3-primary` (dòng 156-158): giữ.
9. Chữ mà test khóa giữ nguyên ký tự: `➕ Thêm người`, `⚠️ Đã gán`, `✓ Đủ N bạn`, `✓ Đủ 2 bạn · +1 thêm`.
10. **(M3)** Badge nằm trên nền `primary` phải đổi sang nền `on-primary` đặc (bản M3 dòng 435, 521, 761), nếu không tương phản tụt dưới 4,5:1.
11. **(M3)** Bề mặt không viền vẫn phải hiện khi `forced-colors: active`: khi bỏ viền, dùng `border-color: transparent` (giữ nguyên hộp, hệ thống tự tô viền), **không** `border: 0`.
12. **(M3)** Spring có overshoot chỉ dùng cho `transform`, `border-radius`, `flex-grow`; màu và opacity dùng easing chuẩn (overshoot trên màu không có ý nghĩa, trên opacity gây nháy).

---

## 3. Kiến trúc CSS theo M3

### 3.1 Nguyên tắc

- **Một file `css/style.css`.** Lý do: (1) guard 5.4/6.5/6.6 và ratchet 0.3 chỉ đọc file này; (2) "nối lớp mới vào cuối file" cho đúng thứ tự cascade như file thứ hai nạp sau; (3) mỗi trang chỉ một link CSS mang `?v=`. Giá phải trả là diff lớn trên một file; bù bằng lô nhỏ. Muốn tách sau này thì mở rộng 5.4/6.5/6.6 và ratchet **trước**.
- **Không dùng `@layer`** (bọc 7.300 dòng cũ đổi cascade khó lường; `!important` đảo thứ tự layer). Dùng **thứ tự nguồn**: lớp mới đặt sau lớp cũ.
- **Không thêm `!important` mới**, trừ khối in và `prefers-reduced-motion`. Gặp quy tắc cũ ưu tiên cao hơn thì sửa/xoá quy tắc cũ.
- **Không viết số `z-index` trần** (test 6.6). Giữ `--z-modal-nested > --z-modal` và `--z-toast > --z-sticky-hero`.
- **Mỗi `animation:` có `@keyframes`** trong cùng file (test 6.5; bộ lọc được 0.3 sửa để tên bắt đầu bằng `s` cũng bị kiểm).
- **Thành phần mới chỉ đọc vai trò `--m3-*` hoặc alias**, không viết hex trần. Đây là điều kiện để xoá bản vá tối.
- **Tính năng CSS mới (`:has()`, `color-mix()`) chỉ để tăng cường** (D19): luôn có một khai báo trước làm fallback, và trạng thái mang thông tin luôn có thêm class do JS đặt hoặc chữ/icon.
- Phân phạm vi theo trang: `admin.html` đã có `<body class="admin-page">` (dòng 143); thêm `class="student-page"` cho `index.html:84` ở 2.1.

### 3.2 Bố cục file (đích đến)

Phần mới **nối vào cuối file**; phần cũ (03) teo dần. Chỉ sắp xếp vật lý ở F4.

```
00  @media print { .student-role-badge, #schedule-coverage-summary { display:none !important } }   <- PHẢI LÀ QUY TẮC ĐẦU TIÊN
01  TOKENS      :root = vai trò M3 sáng + thang (shape/type/motion/state/space) + LỚP ALIAS biến cũ
                [data-theme="dark"] = CHỈ vai trò M3 tối + color-scheme (không khai báo lại alias)
02  BASE        reset, body, focus-visible, .skip-link, .sr-only, .icon, .icon-sprite
03  LEGACY      7.300 dòng hiện có, xoá dần theo bề mặt
04  COMPONENTS  công thức M3: btn, btn-group, tabs, surface/card, chip, badge/pill, banner, form, table, modal, toast, dropzone, danger-zone
05  STUDENT     .student-page …
06  ADMIN       .admin-page … / #admin-dashboard-container …
07  RESPONSIVE  giữ NGUYÊN khối khóa `@media screen and (max-width: 768px)` (style.css:6694); khối mới (1.1 và sau) đặt SAU nó
08  PRINT       khối in mới (trung hoà vai trò 1.2, đặt lại --m3-* về sáng, ẩn chrome mới, @page)
09  PREFS       prefers-reduced-motion, forced-colors
```

Khối in và prefs ở cuối vì quy tắc in **mới** không dùng `!important` (trừ phần trung hoà vai trò) và phải thắng thành phần mới cùng độ ưu tiên.

### 3.3 Lớp token: vai trò M3 và alias biến cũ

**Cơ chế alias.** Biến cũ được khai báo lại **một lần, trong `:root`**, dưới dạng `--primary: var(--m3-primary)`. `data-theme` gắn trên `<html>` (anti-FOUC dùng `document.documentElement`, `index.html:76`), tức **cùng phần tử** với `:root`. Biến tham chiếu biến được tính tại phần tử đó, nên khi `[data-theme="dark"]` đổi `--m3-primary` thì `--primary` tự ra giá trị tối. Hệ quả bắt buộc:

1. Ở bước 2.3, **xoá mọi khai báo màu biến cũ** trong khối `[data-theme="dark"]` (`style.css:92-141`), chỉ giữ `color-scheme: dark` và giá trị `--m3-*` tối. Nếu còn sót `--primary: #6366f1` ở khối tối thì nó thắng alias (cùng độ ưu tiên, đứng sau).
2. **Không** khai báo biến cũ ở phần tử con (grep 26/11: không có chỗ nào; giữ như vậy, ratchet ở 2.1).
3. Ở bản in (§3.6), chỉ cần đặt lại `--m3-*`; alias tự theo.

**Bảng ánh xạ** (giá trị hiện tại đọc từ `style.css:9-87` và `:92-141`; số chỗ dùng = `var(--x)` hoặc `var(--x,` trong CSS / hai HTML / `js/*.js`, đếm 26/11):

| Biến cũ | Hiện tại sáng / tối | Dùng (css/html/js) | Alias M3 (bước 2.3) | Ghi chú |
|---|---|---|---|---|
| `--primary` | `#4f46e5` / `#6366f1` | 76/24/10 | `var(--m3-primary)` | M3: `primary` là **cả** màu chữ lẫn màu tô ở cả hai theme; đi kèm `--on-primary` (tối: tím nhạt trên chữ tím đậm) |
| `--primary-hover` | `#4338ca` / `#4f46e5` | 4/0/0 | `var(--m3-primary-hover)` | Token tĩnh mới (§7.1): primary trộn 8% on-primary. Không dùng `color-mix` trong token (không có fallback) |
| `--primary-light` | `#e0e7ff` / `#1e1b4b` | 17/2/1 | `var(--m3-primary-container)` | Chữ trên nó phải là `--m3-on-primary-container`, không phải `--primary` (sửa trong công thức 2.7) |
| `--primary-glow` | `rgba(79,70,229,.25)` / `.35` | 6/2/0 | `var(--m3-focus-glow)` | Token mới hai theme |
| `--secondary` | `#06b6d4` / `#38bdf8` | 3/0/0 | `var(--m3-tertiary)` | Cyan cũ là màu nhấn, gần `tertiary` (teal) hơn `secondary` (tím xám) |
| `--secondary-hover` / `-light` | cyan | 0/0/0 | `var(--m3-tertiary)` / `var(--m3-tertiary-container)` | Không dùng; giữ alias |
| `--role-old-bg/-subtle/-border/-text` | gradient chàm / `#ede9fe` / `#818cf8` / `#3730a3` | 0 / 3 / 2 / 4 (chỉ CSS) | `--m3-tertiary` / `--m3-tertiary-container` / `--m3-tertiary` / `--m3-on-tertiary-container` | Chỉ admin. Bản M3: `.badge--old` = tertiary-container |
| `--role-new-bg/-subtle/-border/-text` | gradient lục / `#d1fae5` / `#34d399` / `#065f46` | 0 / 3 / 2 / 4 | `--m3-primary` / `--m3-primary-container` / `--m3-primary` / `--m3-on-primary-container` | **Bỏ màu xanh lá cho vai trò**: xanh lá giờ chỉ để báo "đủ" |
| `--success` | `#10b981` | 4/1/2 | `var(--m3-success)` | `#006D36` đạt chữ trên nền sáng |
| `--success-bg` | `#ecfdf5` / `#064e3b` | 3/1/1 | `var(--m3-success-container)` | |
| `--warning` | `#f59e0b` | 5/1/1 | `var(--m3-warning)` | Hổ phách tối `#7D5800`, đọc được |
| `--warning-bg` | `#fffbeb` / `#451a03` | 4/1/2 | `var(--m3-warning-container)` | |
| `--danger` | `#ef4444` | 12/1/1 | `var(--m3-error)` | Tô nền ở `:1421`, `:5500` phải kèm `--m3-on-error` |
| `--danger-bg` | `#fef2f2` / `#450a0a` | 4/0/0 | `var(--m3-error-container)` | |
| `--info` | `#3b82f6` (không có bản tối) | 1/0/0 | `var(--m3-tertiary)` | |
| `--bg-page` | `#f8fafc` / `#0b0f19` | 6/2/0 | `var(--m3-surface)` | |
| `--bg-card` | `#ffffff` / `#131b2e` | 55/11/7 | `var(--m3-surface-c-low)` | Thẻ tonal như bản M3 (dòng 317). Ô nhập/hàng bên trong thẻ dùng `--m3-surface-c-lowest` trong công thức 2.7 |
| `--bg-card-hover` | `#f1f5f9` / `#1b253d` | 31/6/2 | `var(--m3-surface-c-high)` | |
| `--bg-subtle` | `#fafbfc` / `#1b253d` | 3/4/1 | `var(--m3-surface-c)` | |
| `--bg-glass` | `rgba(255,255,255,.85)` / `rgba(19,27,46,.92)` | 2/0/0 | `var(--m3-surface-c-low)` | M3 không dùng kính mờ |
| `--border-color` | `#e2e8f0` / `#243049` | **106/35/9** | `var(--m3-outline-variant)` | Chỉ trang trí. Viền của control dùng `--m3-outline` (≥3:1) trong công thức |
| `--border-focus` | `#6366f1` / `#818cf8` | 3/0/0 | `var(--m3-primary)` | |
| `--text-main` | `#0f172a` / `#f1f5f9` | 68/31/16 | `var(--m3-on-surface)` | |
| `--text-muted` | `#64748b` / `#cbd5e1` | 73/52/38 | `var(--m3-on-surface-variant)` | `#4A4452`: hết lỗi 4,29:1 trên nền tint |
| `--text-inverse` | `#fff` / `#0b0f19` | 0/0/0 | `var(--m3-inverse-on-surface)` | |
| `--shadow-sm/md/lg/xl` | bóng xám | 19/7/0 · 7/1/0 · 2/1/0 · 4/0/0 | `--m3-elev-1/2/3/4` | Thẻ thường **bỏ bóng** trong công thức (tonal elevation) |
| `--shadow-glow` | quầng chàm | 0/0/0 | `0 0 0 3px var(--m3-focus-glow)` | |
| `--radius-sm/md/lg/full` | 8 / 12 / 18 / 9999 | 49/9/3 · 47/26/5 · 10/2/0 · 41/4/4 | `--m3-shape-sm` 8 / `--m3-shape-md` 12 / `--m3-shape-lg-i` 20 / `--m3-shape-full` | 2.4; gần như không đổi hình, phần "expressive" nằm ở công thức |
| `--transition-fast/normal/slow` | `.15s ease` / `.25s` / `.4s` | **108**/0/0 · 24/0/0 · 0 | `--m3-ease-fast` 150ms / `--m3-ease-standard` 240ms / `--m3-ease-emph` 420ms | **Không** trỏ alias sang spring (108 chỗ chuyển cả màu; bài học 12) |
| `--z-*` | 10/50/1000/2000/3000/3100/9999 | | **Giữ nguyên**; thêm `--z-subnav: 40`, `--z-action-bar: 60` | Test 6.6 |

**Token ngữ nghĩa mới** (thêm ở 2.2 với giá trị tạm bằng màu cũ; trỏ sang M3 ở 2.3): `--on-primary` → `--m3-on-primary`; `--on-danger` → `--m3-on-error`; `--success-text` → `--m3-on-success-container`; `--warning-text` → `--m3-on-warning-container`; `--danger-text` → `--m3-on-error-container`; `--info-bg` → `--m3-tertiary-container`; `--info-text` → `--m3-on-tertiary-container`; `--bg-surface-2` → `--m3-surface-c` (chỉ ở 2.3).

**Thang không phải màu** (thêm ở 2.1, chưa ai dùng nên không đổi hình):

| Nhóm | Token | Giá trị |
|---|---|---|
| Hình khối | `--m3-shape-xs/sm/md/lg/lg-i/xl/xl-i/xxl/full` | 4 / 8 / 12 / 16 / 20 / 28 / 32 / 48 / 999px |
| Chữ | `--m3-font`; `--m3-display-s`, `--m3-headline-l/m/s`, `--m3-title-l/m/s`, `--m3-body-l/m/s`, `--m3-label-l/m/s` | Theo bản M3 (dòng 66-74, tăng ở ≥769 dòng 89-92), **trừ `--m3-label-s` = .75rem (12px) nếu D18 = 12px** |
| Khoảng cách | `--sp-1 … --sp-16` | 4/8/12/16/20/24/32/40/48/64 |
| Kích thước control | `--touch-sm` 44, `--touch` 48 | `.btn` giữ `min-height: 44px` (`style.css:4962-4971`); ô nhập 48; nút gửi lớn 56–60 |
| Chuyển động | `--m3-spring-fast` 300ms `cubic-bezier(.3,1.3,.5,1)`, `--m3-spring-slow` 460ms `(.22,1.18,.36,1)`, `--m3-ease-fast` 150ms `(.2,0,0,1)`, `--m3-ease-standard` 240ms `(.2,0,0,1)`, `--m3-ease-emph` 420ms `(.05,.7,.1,1)` | Spring chỉ cho `transform`/`border-radius`/`flex-grow` |
| Lớp trạng thái | `--m3-state-hover: 8%`, `--m3-state-focus: 10%`, `--m3-state-pressed: 10%`, `--m3-state-drag: 16%` | Dùng trong `color-mix()` ở công thức (§3.4) |
| Lớp xếp chồng | `--z-subnav: 40`, `--z-action-bar: 60` | content 10 < subnav 40 < sticky 50 < action-bar 60 < sticky-hero 1000 < toast 2000 < modal 3000 < nested 3100 < skip 9999 |
| Icon | `--icon-check`, `--icon-alert`, `--icon-x`, `--icon-info`, `--icon-lock`, `--icon-clock` (SVG data-URI cho `mask`) | 2.8 |

Giá trị màu đầy đủ của hai theme và khối in: §7.1.

### 3.4 Lớp thành phần (công thức M3)

Mỗi họ thành phần có một công thức. **Selector gom class cũ**, không đổi tên; class M3 (`btn--tonal`, `btn--text`…) chỉ thêm khi markup cũ không có hook phân biệt. Ví dụ: `.btn-primary, .btn-hero-primary, .btn--filled { … }`.

**Lớp trạng thái (state layer).** M3 phủ lớp màu "on-" lên nền khi hover/focus/nhấn. Viết bằng hai khai báo, khai báo đầu là fallback:

```css
.btn-primary:hover { background: var(--m3-primary-hover);
  background: color-mix(in srgb, var(--m3-on-primary) var(--m3-state-hover), var(--m3-primary)); }
```

Không dùng `::before` cho lớp trạng thái trên `.btn` (đụng pseudo-element sẵn có và icon mask ở 2.8).

**Cảnh báo về `.duty-member-card`:** class này dùng chung cho lưới admin **và** lịch chung sinh viên (`js/student.js:1897, 1903`). Công thức thẻ thành viên **không bao giờ** đọc class vai trò. Bước 0.3 thêm test chặn (H24).

| Công thức M3 | Class cũ được gom vào | Điểm chính | Trạng thái |
|---|---|---|---|
| Nút filled | `.btn-primary` (39 chỗ trong markup), `.btn-hero-primary` | Pill, nền `--m3-primary`, chữ `--m3-on-primary`, chữ 14/700. **Mỗi vùng một nút filled** | hover: state layer; `:active` bo về `--m3-shape-md` (spring); disabled: nền `surface-c-high`, chữ `on-surface-variant`, **không** dùng opacity cho chữ |
| Nút tonal (mới) | Thêm `btn--tonal` cho nhóm "Nhập dữ liệu", nút phụ quan trọng | Nền `secondary-container` | |
| Nút outlined (mặc định) | `.btn-secondary` (76), `.btn-success` (3), `.btn-warning` (1) | Viền 1px `--m3-outline`, nền trong suốt | `btn-success`/`btn-warning` giữ màu ở icon, không ở nền |
| Nút text | Thêm `btn--text` cho nút mở công cụ trên header, đăng xuất, `➕ Thêm người` | Chữ `--m3-primary`, không viền | |
| Nút nguy hiểm | `.btn-danger-outline` (11), `.btn-warning-outline` (3), `.btn-chip-clear` (2); `.btn-danger` đặc **chỉ** trong hộp xác nhận | Viền `--m3-error`, chữ `on-error-container` | |
| Nút icon | `.btn-icon` (mới), `.modal-close-btn` (13) | 44×44 (48 khi `pointer: coarse`), tròn | **Bắt buộc** `aria-label` hoặc `.sr-only` |
| FAB mở rộng | `#btn-submit-reg` | Nền `primary-container`, bo `--m3-shape-lg`, cao 56–60, `--m3-elev-2` | `:active` bo `xl` |
| **Button group** (thay segmented) | `#month-capacity-control`, `.view-mode-toggle`, `#admin-week-selector`, `#student-week-selector`, `#student-month-selector`, `.filter-group`, `#master-layout-toggle`, `.theme-switch-pill` | Vỏ pill `surface-c-high` đệm 3px; nút trong bo `sm`, nút đầu/cuối bo `full` ở mép ngoài; nút chọn thành pill đầy `primary` | Chọn **đồng thời** theo `.active` **và** `[aria-pressed="true"]` (E2E kiểm cả hai). Đọc DOM từng nhóm trước: chỉ áp `> button:first-child` khi con trực tiếp thật là nút |
| **Pill tab** (thay tab gạch chân) | `.nav-tabs .tab-btn`, `.auth-tabs .auth-tab-btn`, `.backup-tabs-nav .backup-tab-btn` | Mỗi tab là pill `surface-c-high`, tab chọn nền `primary`; hàng tab cuộn ngang có snap, mép mờ | `.active`, `[aria-selected="true"]`. `.excel-sheet-tab` giữ dáng tab bảng tính |
| Thẻ tuần (expressive) | `.month-week-tab` (`#reg-week-tabs`, `role="tab"`) | Như bản M3 dòng 503-521: nhóm pill, tab chọn giãn `flex-grow: 1.35`, bo `xxl` | `[aria-selected="true"]`, `.active`; badge trên tab chọn đổi nền `on-primary` |
| Bề mặt / card | `.card`, `.summary-card`, `.timetable-card`, `.duty-board-card`, `.student-list-container`, `.admin-config-panel`, `.backup-stat-card`, `.payroll-stat-card`, `.personal-duty-card`, `.personal-shift-card` | Nền `surface-c-low`, bo `xl` 28, **`border-color: transparent`**, không bóng | Thẻ trang trí (banner, KPI đầu, hero) bo bất đối xứng `xl sm xl sm` (D21) |
| Thẻ lựa chọn | `.mode-radio-card`, `.role-card-label`, `.swap-type-card` | Nền `surface-c`; `:has(input:checked)` → `primary-container` + viền 2px `primary`, bo bất đối xứng | Fallback: `.active` do JS đặt (`js/student.js:2869-2870` cho `#type-opt-*`) |
| Banner / callout | banner, notice, `#pending-claim-box`, `#auth-error-box`, `#import-validation-box`, `#schedule-coverage-summary` | Nền `*-container`, icon tròn nền màu đặc, chữ `on-*-container`. **Không đổi `role`/`aria-live`** | success / warn / error / tertiary (thông tin) / primary |
| Chip | `.btn-chip`, `.btn-quick-fill`, `.shift-week-chip` | Bo `sm`, viền `outline`, cao 44; chọn → `secondary-container`, bo `full` | `[aria-pressed="true"]`, `.active` |
| Badge / pill trạng thái | `.badge`, `.tab-badge`, `.swap-badge-count`, `.shift-status-pill`, `.sticky-stat-pill`, `.admin-config-status-badge`, `.badge-office-shifts`, `.badge-event-shifts`, `.swap-status-*` | Pill, 12px/700 (D18), **luôn có chữ**; `.full` → success-container, `.warning` → warning-container, `.empty` → error-container | Badge trên nền `primary` đổi nền `on-primary` |
| Nhãn vai trò (**chỉ admin**) | `.badge-old/.badge-new.student-role-badge[data-student-role]` | old = tertiary-container + chấm vuông; new = primary-container + vòng rỗng (B3). **Không gộp** với `.member-role-tag` | |
| Ô lịch admin | `.grid-cell.shift-duty-slot` (+ class trạng thái mới `is-full`/`is-warning`/`is-empty` do JS đặt ở A5) | Bo `lg-i` 20, nền `surface-c`; `is-warning` → warning-container, `is-empty` → error-container, `is-full` giữ trung tính. Thẻ thành viên `surface-c-lowest`, bo `md` | Fallback khi chưa có class: `:has(.shift-status-pill.warning|.empty)` |
| Ô ma trận sinh viên | `.slot-toggle` trong `#shift-matrix-container` | Nền `surface-c-lowest`, bo `md`; chọn → nền `primary`, chữ `on-primary`, bo `xl`; đã kín (`td.sv-slot-taken`) → `surface-c-high`; khoá → `surface-c-highest`, viền nét đứt | `:has(input:checked)` **và** `.selected` (đã có, §1.4); focus `:has(:focus-visible)` outline 3px |
| Form | `.form-group/.form-label/.form-input/.form-select/textarea/.form-hint` | Cao 48, nền `surface-c-lowest`, viền 1,5px `outline`, bo `lg` 16; 16px khi ≤768 (giữ `style.css:6655`) | Lỗi: `[aria-invalid=true]` viền `error` + dòng thông báo `aria-describedby` |
| Bảng | `.data-table`, `.user-mgmt-table`, `.import-preview-table`, `.payroll-table` | Hộp `surface-c-lowest` bo `xl`; `thead` `surface-c-high`; hàng phân cách `outline-variant`; số tabular | ≤1023,98: bảng CTV, sự kiện, đổi ca, chấm công thành thẻ (`display:block`, `td[data-label]`) |
| Modal | Vỏ `.modal-overlay`/`.modal-backdrop` (nền `--m3-scrim`); panel `.modal-box` **và** `.modal-content`; nút đóng `.modal-close-btn` | Panel `surface-c-high`, bo `xxl` 48, `--m3-elev-4`. Rộng sm 480 / md 640 / lg 880 / xl 1080. ≤600 thành bottom sheet (bo `xl` ở hai góc trên, rộng `100%`) | Vỏ luôn mang đủ bộ H4 |
| Toast | `.toast.success/.error/.info` | Nền `inverse-surface`, chữ `inverse-on-surface`, bo `lg`, `elev-3`, icon trạng thái; nút đóng chữ `inverse-primary` | Giữ `role="alert"` cho lỗi (H23) |
| Dropzone | `.import-dropzone`, `.backup-dropzone` | Viền 2px nét đứt `outline`, bo `xl`, có nút "Chọn tệp" thật | |
| Vùng nguy hiểm (mới) | `<details class="danger-zone">` | Nền `--m3-danger-zone` (dịu hơn `error-container` để "trống" vẫn là tín hiệu đỏ mạnh nhất), `<summary>` 44px | Mặc định đóng (D7) |

### 3.5 Chế độ tối

- **Chỉ đổi vai trò.** `[data-theme="dark"]` chỉ khai báo `color-scheme: dark` và `--m3-*` tối (§7.1). Thành phần đã đọc hoàn toàn từ token thì **xoá** bản vá `[data-theme="dark"] .thành-phần`. Thành phần mới không bao giờ thêm bản vá tối. Ngoại lệ có trong bản M3 (dòng 696, 712: `rgba` riêng cho tối) được viết lại bằng token `--m3-state-*`, không chép.
- **Cách bật giữ nguyên** (anti-FOUC inline, đứng trước link stylesheet). Không thêm khối `@media (prefers-color-scheme)`.
- Hai thẻ `<meta name="theme-color">` có `media` **thay** thẻ hiện có ở `index.html:6`/`admin.html:6`: sáng `#FBF8FF`, tối `#151218` (như bản M3 dòng 6-7).
- `aria-pressed` cho `#btn-theme-light`/`#btn-theme-dark` (logic theme chép ở hai nơi: `js/admin.js:5454-5495`, `js/student.js:3063-3094`; **không gộp**, chỉ thêm `aria-pressed` ở S1/A2). CSS nút theme trong `<style>` của hai trang chuyển vào `style.css` cùng bước đó (`clean_code` đếm `<div>` cả trong `<style>`).
- **Theo dõi bằng số**: ratchet bản vá tối đếm bằng `/\[data-theme="dark"\]\s+[^{\s]/g` trên `css/style.css`. Mốc **170** (26/11; 167 dạng `.class` + 3 phần tử `body`, `textarea`, `::placeholder`).
- **Bản vá tối không biết bản in** (hex cứng). Lưới an toàn ở khối in (bước 1.2) ép chữ đen, nền trong suốt cho `[data-theme="dark"]` cho tới F3.
- **Trạng thái lẫn** sau 2.3: 170 bản vá chàm/xám đè lên bề mặt tím M3. Phát hành 2.3 **cùng** 2.6 (hoặc chỉ phát hành sau khi **[BẠN]** duyệt ảnh tối).

### 3.6 Bản in (luôn sáng)

- Giữ đủ 6 khối `@media print` cũ. Quy tắc ẩn nhãn vai trò **vẫn là quy tắc đầu tiên của file**. Giữ chữ `screen and` trong khối 768 bị khóa.
- Khối in **mới** ở cuối file:
  - **Trung hoà màu vai trò (1.2, bắt buộc, đang làm):** `.duty-member-card.role-old/.role-new/.role-third` nền `#fff`, viền `#000`; `.member-role-tag, .member-name, .member-mssv` chữ `#000`; đều `!important` (phải thắng 0,2,0 gốc và 0,3,0+ của bản vá tối).
  - **Lưới an toàn tối (1.2):** `[data-theme="dark"] body, [data-theme="dark"] body * { color: #000 !important; background-color: transparent !important; }`. Gỡ ở F3.
  - **Đặt lại vai trò M3 về sáng (B1, bước 2.3):** trong `@media print { :root, [data-theme="dark"] { … } }` chép **toàn bộ** giá trị `--m3-*` sáng, rồi ép `--m3-surface*` = `#fff`, `--m3-on-surface` = `#000`, `--m3-on-surface-variant` = `#333`, `--m3-outline(-variant)` = `#000`, `--m3-elev-*` = `none`, `color-scheme: light`. Alias cũ tự theo.
  - Bề mặt không viền (M3) phải có lại viền khi in: thẻ, ô lịch, bảng `border: 1px solid #000`.
  - Ẩn chrome mới: `.header-subnav`, `.header-tools`, `.danger-zone`, `#admin-sticky-hero-bar`, thanh hành động sinh viên, `.icon-sprite`, nút FAB.
  - `@page schedule { size: A4 landscape; margin: 12mm }`; `.master-week-section` `break-inside: avoid`, từ tuần 2 `break-before: page`.
  - Pill trạng thái in thành chữ thường; ô trống in chữ "Chưa xếp".
- Không có chuyển động trong bản in (`transition: none`).

### 3.7 Breakpoint

- Code mới dùng **480 / 768 / 1024 / 1280** kiểu mobile-first (`min-width`), cộng `(pointer: coarse)` và `(hover: hover)`. Bản M3 có thêm 360, 420, 600, 900: gộp 420→480, 600→`max-width: 599.98px` chỉ cho bottom sheet modal và ma trận tràn mép, 900→1023,98 cho bảng thẻ.
- **Khối khóa `@media screen and (max-width: 768px)` (`style.css:6694`) không được sửa một ký tự.** Khối mới đặt **sau** nó (test 5.4 chỉ cần khối 768 *đầu tiên* chứa hai quy tắc).
- Gộp mốc cũ ở F1: 760/720/700 → 768; 520/360 → 480 (giữ 360 cho tinh chỉnh máy nhỏ); 900 → `max-width: 1023.98px`.

### 3.8 Xoá style inline an toàn

Bước 0.4 chạy `scripts/ui_audit.js --inline` liệt kê mọi `style="…"` và phân nhóm:

| Nhóm | Ví dụ | Xử lý |
|---|---|---|
| **A: Hành vi** (JS đọc/ghi `display`) | `style="display: none"` trên section, modal, `#admin-dashboard-container`, `#admin-first-run` | **KHÔNG BAO GIỜ đổi.** `portal.test.js:181-261`, `auth.test.js:505-513` so chuỗi `'block'/'none'/'flex'`; test 6.1b bắt `display: none` inline trên `#admin-first-run`; `a11y_modal.js` theo dõi attribute `style` |
| **B: Trình bày trong HTML** | padding, hex, `var(--bg-surface-2, #f8fafc)`, `var(--bg-body, …)`, `z-index:1070` của `#modal-cloud-sync` | Chuyển thành class theo bề mặt. **Giữ id và class cũ, thêm class mới vào cuối** |
| **C: Trình bày trong template JS** | `fairness-item`, ô lịch, hàng bảng, `➕ Thêm người` (`js/admin.js:4713`), thẻ thành viên sinh viên (`js/student.js:1903`), `#admin-build-tag` (`cssText`) | Như B, **đọc test trước mỗi lần sửa**. Giữ hình dạng markup test phân tích (H11, H12, H25) |

Mỗi bề mặt một commit; hạ ngân sách trong `tests/fixtures/ui_budget.json` cùng commit. Không thay show/hide bằng class tiện ích.

### 3.9 Hệ icon

- **Sprite SVG inline** ngay sau skip link ở **cả hai** trang, giống hệt nhau, id tiền tố `i-`, nét 24px stroke 1,9 `currentColor` (như bản M3 dòng 153-154, 945+). Bị ẩn bằng class `.icon-sprite`. Không chứa `<div>`. Nếu chép path Lucide, giữ một dòng comment giấy phép ISC.
- Dùng: `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-calendar"/></svg>` cạnh chữ nhìn thấy. Trong template JS: `CommonUtils.icon(name)` thêm vào `window.CommonUtils` (`js/common.js:60`).
- Trạng thái do JS ghi (`#student-reg-status-icon`, `#badge-cloud-header-icon`): tạm `font-size: 0` + `::before { mask: var(--icon-…) }`.
- **Giữ nguyên ký tự test khóa** (D9), thêm `font-variant-emoji: text`. Forced-colors: icon mask dùng `forced-color-adjust: none; background: CanvasText`. Bản đồ emoji: §7.3.

### 3.10 Ảnh hưởng test theo bước (đã grep `tests/*.test.js` và `tests/e2e/*.js` ngày 26/11)

**Kết quả quét chung:** không test đơn vị nào so khớp các class trình bày `btn-primary`, `btn-secondary`, `tab-btn`, `auth-tab-btn`, `backup-tab-btn`, `view-mode-toggle`, `filter-btn`, `month-week-tab`, `modal-box`, `modal-close-btn`, `shift-status-pill`, `duty-member-card`, `member-role-tag`, `role-old`, `role-new`, `grid-cell`, `shift-duty-slot`, `slot-toggle`, `slot-checkbox`, `data-table`, `card`-class, cũng không test nào đọc URL font, `theme-color` hay thẻ `<body>`. Ràng buộc thật nằm ở bảng dưới, và ở id (H1).

| Assertion bị chạm | Ở đâu | Bước | Việc phải giữ |
|---|---|---|---|
| Khối khóa 768: `.sv-agenda-mobile{display:none` mặc định; trong `@media screen and (max-width: 768px)` có `.sv-agenda-mobile{display:flex` và `.timetable-wrapper{display:none` | `regression_guard.test.js:691-713` (5.4) | 1.1, 2.7, S3, S5, F1 | Không sửa khối `style.css:6694` |
| Không `z-index` số; `--z-modal-nested > --z-modal`, `--z-toast > --z-sticky-hero` | `regression_guard.test.js:859-874` (6.6) | 2.1, 2.7h, A10, A11 | Token mới đều là `--z-*` |
| Mọi `animation:` có `@keyframes` | `regression_guard.test.js:791-808` (6.5; bộ lọc ở dòng ~799) | 2.4, mọi bước thêm chuyển động | Thêm keyframes cùng commit |
| `#btn-month-capacity-1` có class `active` | `smoke.spec.js:67` | 2.7b, A5 | Button group chọn theo **cả** `.active` và `aria-pressed` |
| `#btn-month-capacity-1` `aria-pressed="true"`; nút lọc "Chưa đăng ký ca" `aria-pressed="true"` | `smoke.spec.js:249`, `:306` | 2.7b, A5, A7 | Như trên |
| `#modal-month-snapshot .modal-content` nằm trong x 0..390 | `smoke.spec.js:415` | 2.7h, A9 | Bottom sheet rộng `100%`, không `100vw` |
| 40 `.admin-slot-cb`; bảng trong thẻ không tràn; tiêu đề `Ca,T2,T3,T4,T5,T6` | `smoke.spec.js:160-172` | 2.7g, A9 | Không đổi thead; bảng `min-width: 0` |
| `#admin-timetable-grid .student-role-badge` = 0; badge vai trò ở fairness và bảng CTV; ẩn khi in | `smoke.spec.js:441-454` | 1.2, A5–A7, A12 | Công thức badge không đổi `display` khi in |
| `#toast-container` chứa chữ cảnh báo | `smoke.spec.js:473` | S6, A12 | Nút đóng không thay thế `textContent` của thông điệp |
| `showToast(...)` có `role="alert"` cho lỗi **trước** `toastContainer.appendChild`, tôn trọng `duration` | `regression_guard.test.js:1143-1168` (8.1c, 8.1d) | S6, A12 | Chèn icon và nút đóng **trước** dòng `appendChild`, không đổi chữ ký hàm |
| Bộ H4 trên thẻ mở modal trong HTML | `regression_guard.test.js:1091` (8.1a) | A4, A8–A11 | Không tách thuộc tính sang thẻ con |
| Tab tuần sinh viên: `role="tab"`, `aria-controls`, `tabindex` | `regression_guard.test.js:1170` (8.1e) | 2.7c, S3 | Không đổi thuộc tính `#reg-tab-week-*` |
| `inputmode="numeric"` trên đúng thẻ | `regression_guard.test.js:1193` (8.1f) | S2, A1, A9, A10 | |
| `window.*` gọi từ HTML/template có định nghĩa | `regression_guard.test.js:1041, 1063` (7.4, 7.5) | A2, A5 | Giữ `onclick` khi dời nút |
| `✓ Đủ 1 bạn · +2 thêm`, `✓ Đủ 2 bạn · +1 thêm` | `student_portal_bugs.test.js:362, 383` | A5 | Không đổi `statusLabel` |
| Đúng 160 `adminOpenReassignModal(`; ≥40 `➕ Thêm người` | `manual_assignment.test.js:591-593` | A5, A6 | Thêm class `is-*` không đổi số lời gọi |
| Hình dạng `fairness-item` | `manual_assignment.test.js:1097-1144` | A6 | `fairness-item` là class đầu tiên |
| Một token chung cho script **và** link CSS | `common.test.js:193-217` | Mọi lần phát hành | Đổi 21 thẻ cùng lúc |
| Mọi `getElementById` có id | `regression_guard.test.js:651` (5.1) + snapshot id (0.3) | Mọi bước markup | |

---

## 4. Lộ trình thực hiện

### 4.1 Hợp đồng không được phá (API đóng băng). Đọc kỹ trước mọi bước

| # | Hợp đồng | Test khóa | Bước bị ảnh hưởng |
|---|---|---|---|
| H1 | Không xoá hoặc đổi tên id nào. Mọi `getElementById('X')` trong `admin.js`/`student.js` phải có `id="X"` trong HTML hoặc template | `regression_guard` 5.1 (dòng 651); snapshot id (0.3) | Mọi bước |
| H2 | `<script src="js/NAME.js?v=TOKEN">`: `src` là thuộc tính **đầu tiên**, đúng một dấu cách sau `<script`. Một token chung cho hai trang, **gồm 2 link `css/style.css?v=`**. Không gắn `?v=` cho 4 thẻ Firebase. Thứ tự nạp: `common` trước `admin`/`student`; `store`, `audit` trước `admin`. Tên file khớp mẫu §0.4 | `common.test` 175-217, `store.test` 319-327, `audit.test` 315-325, `deploy_manifest` A–E | Mọi lần phát hành |
| H3 | Số `<div` bằng số `</div>` sau khi bỏ comment và `<script>` (**không** bỏ `<style>`) | `scripts/clean_code.js` | A2, A4, mọi bước đổi markup |
| H4 | Mỗi modal có class `modal-overlay`/`modal-backdrop` **cùng** `role="dialog"`, `aria-modal="true"`, `tabindex="-1"`, `aria-labelledby` trỏ id có thật, **trên cùng thẻ mở**. ≥10 modal (hiện 14 trong HTML). `a11y_modal.js` nạp ở cả hai trang. 3 modal do JS dựng chưa đạt (ratchet 0.3, sửa ở A4/A8/A11) | `regression_guard` 8.1a/8.1b, `student_portal_bugs` 276-321, `ui_contract` (0.3) | S6, A4, A8–A11 |
| H5 | Show/hide bằng `element.style.display = 'block'/'none'/'flex'`. Khối đổi ca luôn `'flex'`; `#pending-claim-box` là `'block'` | `portal.test` 181-261, `auth.test` 505-513, `manual_assignment` 1163-1167 | S1, S5, A1, A7 |
| H6 | `#admin-first-run` giữ `display: none` **inline**; giữ id `first-run-*`, `import-validation-box`; cấm `admin hoặc diephoi`, `PIN 9999` | `regression_guard` 6.1b | A1 |
| H7 | `inputmode="numeric"` (cùng `pattern`) trên `input-swap-sender-mssv`, `admin-input-studentid`, `admin-input-phone`, `add-user-pin`, `pin-new`, `auth-input-pin` (giữ `maxlength="6"`) | `regression_guard` 8.1f | S2, S6, A1, A9, A10 |
| H8 | Tablist tuần sinh viên: `role="tab"` có id, `aria-controls` trỏ id thật, `tabindex` 0/-1; ≥1 `role="tabpanel"`; mỗi trang ≥1 `role="alert"` | `regression_guard` 8.1e | 2.7c, S3 |
| H9 | Khối khóa 768 (xem §3.10). Giữ `renderAgendaMobile()` cùng `escapeHtml(member.fullName)` | `regression_guard` 5.4 (691-713) | 1.1, S5 |
| H10 | Không số `z-index` trần; mọi animation có keyframes | `regression_guard` 6.6, 6.5 | Mọi bước CSS |
| H11 | `fairness-item` là class đầu tiên; span `fairness-assigned …">N ca<`, `fairness-item--alert`, `Chưa xếp ca nào`, `Đăng ký <strong>N ca</strong>` | `manual_assignment` 1097-1144 | A6 |
| H12 | `pin-cell` cùng `data-hidden="1"` và `••••`; `data-swap-action` approve/reject; **cấm** `onclick="window.adminApproveSwap('${` | `regression_guard` 6.11, 3.15b (1671) | A7, A10 |
| H13 | Chữ so khớp nguyên văn: `không dính sang tháng sau`, `➕ Thêm người`, `Sinh viên đã đăng ký ca tháng`, `Chọn người trực 1`/`2`, `Chưa có CTV nào`, `Chưa xếp ca nào`, `Không tìm thấy CTV`, `Người Mới Chờ Duyệt`, `Chưa có thao tác nào`, `Thêm cộng tác viên`, `Mới: 28/28`, `40 chỗ trực cơ bản cho 42 người đăng ký`, `Đã đăng ký ca: 1`, `Chưa đăng ký ca: 5`, `(5)/(1)/(0)`, h1 `Văn Phòng Tư Vấn Tuyển Sinh`, `BẢNG CHẤM CÔNG CỘNG TÁC VIÊN`, `Trực VP`, `✓ Đủ 2 bạn · +1 thêm`, `✓ Đủ 1 bạn · +2 thêm` | nhiều test | Mọi bước sửa chữ |
| H14 | Chữ **bị cấm**: `XẾP THỦ CÔNG`, `Kéo & Duyệt Yêu Cầu`, `Đăng Ký Ca Rảnh Trọn Tháng (Tháng 10/2026)`, `Người Cũ`, `Phân Loại` (bản xuất), id `btn-admin-manual-schedule`, `adminCreateBlankMonth`, `btn-shift-capacity`, `shift-capacity-third-list`, `cloud-input-auth-email/password` | nhiều test | Mọi bước |
| H15 | Nhãn tháng (`#reg-month-title`, `#reg-matrix-month-label`, `#student-reg-month-label`) để rỗng, JS điền | `regression_guard` nhóm 1 (149-174) | S2 |
| H16 | Tên truy cập E2E dùng làm selector: `<label for="admin-scheduling-mode">Chế độ xếp lịch của tháng</label>`, `aria-label="Lọc theo đăng ký ca"`, `aria-label="Số người mỗi ca của tháng đang mở"`, `aria-label="Giao diện hiển thị"`, nút lọc "Đã đăng ký ca (5)", "Chưa đăng ký ca (1)", "Tất cả (0)" | `smoke.spec` 214, 267, 298-300, 317 | 2.7b, A4, A5, A7 |
| H17 | `#btn-month-capacity-1` có **cả** class `active` **và** `aria-pressed="true"` | `smoke.spec` 67, 249 | 2.7b, A5 |
| H18 | Không tràn ngang ở 390px; `#student-form-modal .modal-body` không cuộn ngang; 40 `.admin-slot-cb`; thead `Ca,T2,T3,T4,T5,T6`; select chế độ, nhóm lọc, `#modal-month-snapshot .modal-content` trong x 0..390 | `smoke.spec` 160-206, 250-254, 329-334, 414-418 | S*, 2.7, A4, A7, A9 |
| H19 | `#admin-timetable-grid .student-role-badge` = 0; `#fairness-list-old [data-student-role]` và `#admin-student-table-body [data-student-role]` có 28/30. Khi in, `.student-role-badge` ẩn **và** thẻ `.role-old`/`.role-new` cùng `.member-role-tag` có màu nền, viền, chữ giống hệt (từ 1.2) | `smoke.spec` 441-454, `ui.spec` (1.2) | 1.2, A5, A6, A7, A12 |
| H20 | Bản xuất chấm công HTML có `<table`, MSSV, tên, `Trực VP`; không `Người Cũ`/`Phân Loại`. CSV qua `escapeCsvCell` | `payroll_events` 1070-1093, `regression_guard` 6.8 | A11 |
| H21 | `index.html` có `<meta name="tvts-cloud-role" content="student">`; `admin.html` có `tvts-publish-public`, `tvts-cloud-role=admin` và id cloud (`btn-cloud-google-login`, `btn-cloud-pull-requests`, `btn-cloud-release-mssv`, `cloud-release-mssv`, `btn-admin-google-login`, `admin-google-auth-status`, `count-availability-shifts`) | `cloud_sync.test` 1697-1735 | 2.3 (meta), A1, A11 |
| H22 | `admin.html` có `btn-open-form-import`, `btn-sticky-import-form`, `btn-hero-import-form`, `import-mode-hint`, `btn-sticky-save-cloud`, `btn-clear-week`, `month-capacity-control`, `student-registration-summary`, id `student-reg-*` | `csv_import.test` 372-394, `manual_assignment` 996-1022, 1274 | A3, A4, A7 |
| H23 | `showToast(message, type, duration)` tôn trọng `duration` (`lifetime = Number(duration)`). Toast lỗi có `role="alert"` và gọi `ModalA11y.announceAlert` | `regression_guard` 8.1c/8.1d (1143-1168) | S6, A12 |
| H24 | **Sinh viên không bao giờ thấy vai trò.** `index.html` và `js/student.js` không chứa `role-old`, `role-new`, `member-old`, `member-new`, `member-role-tag`, `data-student-role`, `student-role-badge`, `badge-old`, `badge-new`; không chứa `tập sự` (không phân biệt hoa thường). Ngoại lệ: id `#swap-sender-role-badge`. "chính thức" **không** bị cấm (văn xuôi ở `index.html:553,586`, `js/student.js:1723`) | `ui_contract`, `ui.spec` (0.3) | S*, mọi bước sửa `.duty-member-card` |
| H25 | Lưới toàn cảnh tháng có **đúng 160** lời gọi `adminOpenReassignModal(` (4 tuần × 10 ca × 4 điểm bấm). Không chuyển điểm bấm nào sang delegation | `manual_assignment` 591-592 | A5, A6 |

### 4.2 Tổng quan các giai đoạn

| Giai đoạn | Nội dung | Phát hành | Phụ thuộc | Khối lượng (ước, commit) |
|---|---|---|---|---|
| **GĐ0** | Chuẩn bị: ~~0.1 chốt việc dở~~, ~~0.2 xác minh deploy~~ (**xong**, `b724f82`, `0e8fab6`); 0.3 lưới test, 0.4 công cụ ảnh/audit (**đang làm**); 0.5 chốt quyết định | Không (0.3/0.4 không đổi giao diện) | — | 2 commit còn lại |
| **GĐ1** | Lỗi chặn: lưới admin ≤1023 (1.1), trung hoà vai trò khi in (1.2) (**đang làm**) | **Phát hành riêng**, trước M3 | 0.3, 0.4 | 2 commit |
| **GĐ2** | Nền tảng M3: token + alias, màu, hình khối/độ nổi/chuyển động, chữ, gom bản vá tối, công thức thành phần, icon | 2–3 lần; ảnh hưởng cả hai trang | GĐ1; D2–D4, D18–D21 | Lớn: 20–26 commit (2.6 là 8–10 lô, 2.7 là 8 lô) |
| **GĐ3** | Cổng sinh viên S1–S7 | **Phát hành riêng** | GĐ2; D5, D6, D13 | Lớn: 8–12 |
| **GĐ4** | Trang quản trị A1–A12 | **Phát hành riêng** | GĐ2; D7–D10, D12, D17 | Rất lớn: 15–25 |
| **GĐ5** | Dọn dẹp: breakpoint, `!important`, CSS chết, inline và bản vá tối còn lại, gỡ alias, tài liệu | Có | GĐ3 + GĐ4 | Lớn: 10–20 |

Bước nào vượt gấp đôi ước lượng thì dừng, ghi §6 và hỏi **[BẠN]**. Mặc định GĐ3 trước GĐ4 (D14). **Không làm GĐ3 và GĐ4 song song** (chung một file CSS).

Mẫu của mỗi bước: **Phạm vi file**, **Việc làm**, **Test sửa/thêm**, **Kiểm chứng** (luôn gồm KC1–KC5), **Xong khi**. Bước có **[ẢNH]** thì "Xong khi" gồm việc **[BẠN]** duyệt bộ ảnh `_after/<mã>` so với `_current` (hoặc với bước trước).

---

### GĐ0: Chuẩn bị (không đổi giao diện)

#### Bước 0.1: ~~Chốt việc dở thành một commit~~ **XONG** (`b724f82`, 26/11)

Tách `web_backup` và sửa đường deploy nằm trong `b724f82`; `.gitignore` có `design-preview/`. Không còn việc gì.

#### Bước 0.2: ~~Xác minh đường deploy rồi push~~ **XONG** (`b724f82` + `0e8fab6`, live 26/11)

Actions xanh, site đã deploy 26/11. Nếu cần kiểm lại: `https://vtt132109.github.io/tvts/js/web_backup.js` trả 200 và trang live chứa `?v=20261125_modules`.

#### Bước 0.3: Lưới an toàn test cho giao diện — **ĐANG LÀM (phiên khác)**

- **Phạm vi file**: `tests/ui_contract.test.js` (mới, đăng ký trong `tests/run_all_tests.js:17-40`, suite 22 → 23), `tests/fixtures/ui_ids.json`, `tests/fixtures/ui_budget.json` (mới), `tests/e2e/ui.spec.js` (mới), `tests/regression_guard.test.js` (**chỉ** bộ lọc 6.5).
- **Việc làm**: `ui_contract.test.js` kiểm:
  1. **Snapshot id** của hai file HTML (thêm được, bỏ phải sửa snapshot cùng commit kèm lý do).
  2. **Ratchet** (đọc `ui_budget.json`, ghi kèm regex đếm): `style="` ở `admin.html` ≤ 405, `index.html` ≤ 81, `js/admin.js` ≤ 265, `js/student.js` ≤ 36 (mốc 26/11; đo lại khi viết); `!important` trong `css/style.css` ≤ 305; bản vá tối ≤ 170; số hex trần ngoài khối token (đo mốc); modal JS thiếu H4 ≤ 3 (mỗi `className = '…modal-overlay|modal-backdrop…'` trong `js/*.js` mà 20 dòng kế không đủ 4 `setAttribute`). Giảm thì hạ ngân sách cùng commit.
  3. Quy tắc CSS đầu tiên là `@media print { .student-role-badge …`.
  4. Danh sách cấm vai trò H24 trên `index.html` **và** `js/student.js`.
  5. URL Google Fonts chính xác như ghi trong `ui_budget.json` ở cả hai trang.
  6. ~~Token cache của CSS~~: **đã có** ở `common.test.js:193-217`, không làm lại.
  7. Sửa bộ lọc 6.5: `!/^[\d.s]/` → `!/^[\d.]/` (làm chặt hơn), thử `animation: spinX 1s` thấy đỏ rồi hoàn tác.

  `ui.spec.js`: (a) E2E in admin: chrome bị ẩn, `#admin-timetable-grid` hiển thị, `.student-role-badge` ẩn; (b) 390px không trang nào `scrollWidth > innerWidth + 1`; (c) trang sinh viên với lịch đã công bố (dữ liệu giả có cả `role: 'old'` và `'new'`) có 0 `[class*="role-"]` và 0 `[data-student-role]` trong `#section-student-timetable, #student-agenda-mobile`, ở 1440 và 390.
- **Kiểm chứng**: KC1–KC3; thử cố ý phá từng guard (xoá id, thêm `style=""`, thêm `class="role-old"` vào `js/student.js:1903`, xoá `800` khỏi URL font) để thấy đỏ, rồi hoàn tác.
- **Xong khi**: suite mới xanh trên giao diện hiện tại và đã chứng minh bắt được lỗi thật.
- **Bổ sung cho M3 (làm sau khi phiên kia xong, commit riêng, chỉ chặt hơn):** ratchet "không khai báo biến CSS ngoài hai khối token" (điều kiện của alias, §3.3), và ratchet "số tham chiếu biến cũ" (đếm `var(--primary|--bg-card|…)` trong CSS/HTML/JS) để F6 có số đo.

#### Bước 0.4: Công cụ chụp ảnh và audit — **ĐANG LÀM (phiên khác)**

- **Phạm vi file**: `scripts/ui_capture.js`, `scripts/ui_audit.js` (mới; `scripts/` không deploy). Đầu ra vào `design-preview/_after/` (gitignore).
- **`ui_capture.js`**: tự chạy `tests/e2e/server.js` trên cổng trống do script chọn (`net.createServer().listen(0,'127.0.0.1')`, đọc cổng, đóng, truyền qua `PORT`; **không** truyền `PORT=0` vì `server.js:6` rơi về 8137); dừng khi `EADDRINUSE` hoặc khi `/admin.html` được phục vụ lệch token `?v=` với file trên đĩa; cờ `--port` (không bao giờ 8137), `--label`, `--only`, `--theme light|dark|both`; seed như `seed()` của `smoke.spec.js`; chụp đúng bộ tên `_current/` (19 màn × 2 cỡ, 13 ảnh chi tiết) cả hai theme; tắt sticky khi chụp toàn trang.
- **`ui_audit.js`**: quét **mọi** nút văn bản hiển thị (không gộp trùng), ghép nền thực qua tổ tiên bán trong suốt, tính tỷ lệ WCAG 2.x; tràn ngang ở 8 độ rộng (admin: cả ba chế độ xem); chữ < 12px; control < 44px khi `hasTouch`; control thiếu tên truy cập; số nút có emoji; lỗi console. Ghi `audit.json`. Cờ `--inline` in bảng style inline phân nhóm A/B/C.
- **Bổ sung cho M3 (sau khi phiên kia xong, nếu chưa có):** cờ `--forced-colors` (giả lập `forced-colors: active` bằng `page.emulateMedia`) để kiểm bề mặt không viền vẫn có ranh giới; cờ `--reduced-motion` để kiểm không còn transition/animation.
- **Kiểm chứng**: `--label baseline` khớp mắt với `_current`; lỗi tương phản đo được bao gồm các lỗi đã biết ở §1.3.
- **Xong khi**: có `design-preview/_after/baseline/` và `audit.json`; số liệu chép vào §6.

#### Bước 0.5: Chốt quyết định **[BẠN]**

- D1 đã chốt. Trước GĐ2: D2, D3, D4, D18, D19, D20, D21. Trước GĐ3/GĐ4: D5–D10, D12–D14, D17. Ghi vào cột "Đã chốt" của §5.2.

---

### GĐ1: Sửa lỗi chặn (phát hành riêng, trước M3) — **ĐANG LÀM (phiên khác)**

Hai bước này **độc lập với hướng thiết kế** và giữ nguyên nội dung. Selector và giá trị chúng dùng (`--bg-subtle`, `#fff`, `#000`) sẽ tự theo M3 ở 2.3 nhờ alias.

#### Bước 1.1: Hiện lưới phân công của admin trên điện thoại và tablet

- **Phạm vi file**: `css/style.css` (khối mới **ngay sau** khối khóa `:6694`), `tests/e2e/ui.spec.js`.
- **Vì sao cả dải 769–1023**: `js/admin.js:5839` dựng `<div class="timetable-wrapper">` trong **mỗi** `.master-week-section`; "Cuộn Ngang" đặt mỗi tuần `flex: 0 0 1180px; min-width: 1180px` (`style.css:3194-3198`); `.timetable-grid` có `min-width` 1060/1000px (`:1118-1142`).
- **Việc làm**: một khối `@media screen and (max-width: 1023.98px)`:
  - `#admin-dashboard-container .timetable-wrapper { display: block; }` (giữ `overflow-x: auto` gốc làm lưới an toàn); `#admin-single-week-wrapper { overflow: visible; }`.
  - Xếp `#admin-timetable-grid` **và** `#admin-master-month-container .timetable-grid` thành danh sách 1 cột, `min-width: 0`, gap 8px; ẩn ô góc và `.grid-header`; `.period-cell` thành dải "Sáng · 07:30–11:30" cao 44px nền `--bg-subtle`; mỗi `.shift-duty-slot` một thẻ có nhãn ngày lấy từ `.shift-slot-header`; thứ tự = thứ tự DOM.
  - Ép toàn cảnh tháng xếp dọc như khối in `style.css:6023-6046` (độ ưu tiên ≥ 0,3,0, không `!important`); ẩn `#master-layout-toggle`, `#btn-master-scroll-left/right`, `.master-scroll-hint`; `#master-nav-chips` thành hàng chip nhảy tuần.
  - Đọc `buildShiftSlotCardHtml` (`js/admin.js:4620`) và hàm dựng tuần (khoảng 5820-5845) trước khi viết selector.
- **Test**: ở 390/820/1023px: từng tuần (10 `.shift-duty-slot` hiển thị, rộng ≥ 300px hoặc ≥ 90% viewport; bấm `.duty-change-btn` đầu mở `#reassign-modal`); toàn cảnh (bấm `#btn-view-master-month` **trước**; cả hai kiểu bố cục; 4 tuần hiển thị, không rộng hơn viewport); không tràn; 1024px vẫn 6 cột. 5.4 xanh.
- **Kiểm chứng**: KC1–KC5; ảnh sinh viên **không đổi**. **[ẢNH]** `admin-01`, `admin-02` mobile + 820px.
- **Xong khi**: ở 320/390/820/1023 đọc và gán được cả 10 ca và 4 tuần, không tràn; desktop không đổi.

#### Bước 1.2: Trung hoà màu vai trò khi in lịch admin

- **Phạm vi file**: `css/style.css` (khối in mới ở **cuối file**), `tests/e2e/ui.spec.js`.
- **Việc làm (TDD)**: (1) test đỏ trước: seed `peoplePerShift: 2`, bấm `#btn-admin-auto-schedule` và chờ (như `smoke.spec.js:433-434`), `emulateMedia({ media: 'print' })`, so `getComputedStyle` (`backgroundColor`, `borderTopColor`, `borderLeftColor`, `color` của `.member-role-tag`/`.member-name`/`.member-mssv`) giữa thẻ `.role-old` và `.role-new` đầu tiên; lặp ở theme tối (thêm: `.member-name` độ sáng ≤ 0,2) và ở toàn cảnh tháng. (2) Thêm khối in theo §3.6 (trung hoà + lưới an toàn tối). (3) Test xanh.
- **Không** đổi chữ "Người trực 1/2" trên bản in (D17).
- **Kiểm chứng**: KC1–KC3, KC6 (PDF hai theme). Ảnh màn hình **không đổi**.
- **Xong khi**: bản in không còn kênh nào phân biệt Chính Thức/Tập Sự (trừ chữ vị trí chờ D17).
- **Phát hành GĐ1**: đổi token (ví dụ `20261127_ui_fix_grid`) ở 21 thẻ. **[BẠN]** cho phép push.

---

### GĐ2: Nền tảng Material 3 (ảnh hưởng cả hai trang)

Nguyên tắc GĐ2: **2.1–2.2 không đổi gì nhìn thấy** (ảnh phải giống hệt baseline). Từ 2.3 mới đổi hình, và mỗi bước đổi hình có **[ẢNH]**.

#### Bước 2.1: Thêm vai trò M3, thang M3 và class trang (không đổi gì nhìn thấy)

- **Phạm vi file**: `css/style.css` (cuối khối `:root` dòng ~85 và cuối khối `[data-theme="dark"]` dòng ~140), `index.html:84` (`<body>` → `<body class="student-page">`).
- **Việc làm**:
  - Thêm **toàn bộ** `--m3-*` sáng vào `:root` và tối vào `[data-theme="dark"]` theo §7.1 (gồm `--m3-primary-hover`, `--m3-focus-glow`, `--m3-danger-zone`), thêm thang shape/type/space/motion/state (§3.3), thêm `--z-subnav: 40`, `--z-action-bar: 60`, comment khai báo breakpoint 480/768/1024/1280.
  - **Chưa** đổi giá trị biến cũ nào. Chưa ai đọc `--m3-*` nên không đổi hình.
  - Theo D18, đặt `--m3-label-s` = `.75rem` (12px) hay `.6875rem`.
- **Test sửa/thêm**: `ui_contract`: các vai trò M3 tồn tại ở cả hai khối (danh sách tên cố định); mỗi `--m3-on-X` có `--m3-X` tương ứng; thứ tự `--z-*`; `index.html` có `<body class="student-page">`.
- **Ảnh hưởng test có sẵn**: 6.6 (thêm hai `--z-*` dạng `var`-free số, vẫn không có `z-index:` số). Grep 26/11: không test nào so `<body>` trần.
- **Kiểm chứng**: KC1–KC5. Ảnh `_after/2.1` **giống hệt** baseline.
- **Xong khi**: diff chỉ là phần thêm vào.

#### Bước 2.2: Cặp "nền tô / chữ trên nền" (không đổi gì nhìn thấy)

- **Phạm vi file**: `css/style.css`.
- **Việc làm**:
  - Thêm token ngữ nghĩa (§3.3) với **giá trị tạm bằng màu cũ**: `--on-primary: #fff`, `--on-danger: #fff`, `--success-text: var(--success)`, `--warning-text: var(--warning)`, `--danger-text: var(--danger)`, `--info-text: var(--info)`.
  - Với 33 chỗ `color: #fff|#ffffff|white`: nằm trên nền `var(--primary)` (8 chỗ ở §1.5) hoặc gradient `--primary` → `color: var(--on-primary)`; trên `var(--danger)` (`:1421`, `:5500`) → `var(--on-danger)`; trên hex trạng thái đặc → giữ, ghi danh sách vào commit cho 2.6.
  - Pill trạng thái `style.css:1229-1243`: `color` → `--success-text`/`--warning-text`/`--danger-text`.
- **Kiểm chứng**: KC1–KC5. Ảnh giống baseline.
- **Xong khi**: mọi chữ nằm trên nền tô bằng token đều đọc từ một token `--on-*`.

#### Bước 2.3: Chuyển alias sang vai trò M3: màu sáng, tối, in **[ẢNH] [BẠN] duyệt trước khi phát hành**

- **Phạm vi file**: `css/style.css` (`:root` dòng 9-87, `[data-theme="dark"]` 92-141, nền gradient `body` dòng ~237-242, khối in cuối file), `index.html:6` và `admin.html:6` (thay `theme-color`).
- **Việc làm**:
  1. Trong `:root`, đổi **giá trị** mọi biến cũ thành alias theo bảng §3.3 (giữ tên); `--on-primary`, `--on-danger`, `--*-text`, `--info-bg`, `--bg-surface-2` trỏ sang vai trò M3.
  2. Trong `[data-theme="dark"]`, **xoá** mọi khai báo biến cũ (giữ `color-scheme: dark` và `--m3-*` tối). Đọc lại §3.3 "hệ quả bắt buộc 1".
  3. `body`: bỏ `background-image` radial gradient; nền `var(--bg-page)`.
  4. Khối in cuối file: thêm phần "đặt lại vai trò M3 về sáng" (§3.6, B1).
  5. Thay `<meta name="theme-color">` ở hai trang bằng hai thẻ có `media` (sáng `#FBF8FF`, tối `#151218`). Không đụng các `<meta name="tvts-…">` (H21).
- **Test sửa/thêm**: `ui_contract`: khối `[data-theme="dark"]` đầu tiên không chứa khai báo nào của biến cũ (danh sách tên ở §3.3); mỗi biến cũ trong `:root` có dạng `var(--m3-…)` hoặc `var(--…)`. E2E in (1.2) chạy lại ở cả hai theme.
- **Kiểm chứng**:
  - KC1–KC6 (đụng khối in).
  - `ui_audit`: mọi lỗi tương phản đi qua token phải hết (pill 2,41/2,07, `.member-mssv`, `.period-time`, `#scheduling-mode-hint`, nhãn vùng nguy hiểm, `.mode-info-sub`, "+ Chọn người trực 2", nút đăng xuất, `#badge-week-count-1`, `.sv-header-step`). Lỗi còn lại phải đến từ hex inline hoặc bản vá tối, liệt kê vào §6.
  - Kiểm riêng **ba màu trạng thái vẫn phân biệt được** với tím thương hiệu và với nhau (ảnh lưới tuần có đủ, thiếu, trống), ở cả hai theme.
- **Xong khi**: **[BẠN]** đồng ý ảnh cả hai theme. Lưu ý trạng thái lẫn (§3.5): phát hành cùng 2.6.

#### Bước 2.4: Hình khối, độ nổi tông màu, chuyển động **[ẢNH]**

- **Phạm vi file**: `css/style.css`.
- **Việc làm**:
  - Alias `--radius-*` và `--shadow-*`, `--transition-*` theo §3.3.
  - Bỏ mọi `box-shadow` phát sáng màu (`rgba(79,70,229,…)`, `rgba(99,102,241,…)`) và mọi `translateY(-1px)` khi hover.
  - **Tonal elevation**: thẻ thường dùng nền, không bóng (công thức ở 2.7d làm triệt để; ở bước này chỉ bỏ bóng khỏi `.card` cơ sở).
  - Thêm keyframes `dialogIn`, `sheetUp`, `toastIn`, `spin`; giữ `fadeIn`. Chỉ animate `transform`/`opacity`. (`style.css:3609` có comment về `pulse` từng thiếu keyframes: đọc trước khi đặt tên.)
  - Mở rộng hai khối `prefers-reduced-motion` (`style.css:5179`, `:5410`) cho animation mới **và** cho mọi `transition` dùng `--m3-spring-*` (đặt `transition-duration: .01ms !important`, như bản M3 dòng 932-935).
- **Test**: 6.5 xanh với bộ lọc đã sửa ở 0.3 (`spin`, `sheetUp` được kiểm thật).
- **Kiểm chứng**: KC1–KC5; `ui_audit --reduced-motion` không còn chuyển động.
- **Xong khi**: không còn glow hay hover-lift; **[BẠN]** duyệt ảnh.

#### Bước 2.5: Chữ

- **2.5a: Font và vai trò chữ** (giữ URL font, D2)
  - Giữ nguyên link Google Fonts ở hai trang (bản M3 dùng đúng URL hiện tại, kể cả 800). Không sửa `ui_budget.json`.
  - `body { font-family: var(--m3-font) }`; tiêu đề 700–800, `letter-spacing` âm nhẹ như bản M3 (−.015 đến −.035em) **chỉ** cho cỡ ≥ 22px; line-height ≥ 1,25 cho tiêu đề tiếng Việt.
  - `font-variant-numeric: tabular-nums lining-nums` cho MSSV, số đếm, ngày, giờ, KPI (B5).
  - Bỏ `text-transform: uppercase` trừ eyebrow và tiêu đề cột bảng (bản M3 giữ hai chỗ này), cỡ ≥ 12px.
- **2.5b: Thang cỡ chữ M3**
  - Đổi literal `font-size` trong **CSS** sang `--m3-*` theo §7.2, theo lô 500–800 dòng, đọc lại diff từng lô. Bỏ mọi cỡ < 12px (trừ khối in). Không đụng inline.
- **Kiểm chứng**: KC1–KC5; `ui_audit`: chữ < 12px từ CSS = 0; ảnh kiểm dấu tiếng Việt (Ấ, Ể, Ộ, Ữ) ở 12–14px. **[ẢNH]** ở cuối 2.5b.
- **Xong khi**: CSS chỉ dùng token của thang (≤ 9 cỡ).

#### Bước 2.6: Gom bản vá chế độ tối của thành phần dùng chung (theo lô)

- **Phạm vi file**: `css/style.css`. Bản vá rải khắp file (khoảng 99 ở dòng 2497–2999; còn lại ở 3000–7300).
- **Khối lượng thật**: 170 bản vá, phần lớn hex cứng; mỗi cái phải đối chiếu với quy tắc gốc (thường cách hàng nghìn dòng). 8–10 lô × 15–25 bản vá.
- **Lô**: 1 nút và form · 2 card và summary · 3 tab và segmented · 4 bảng · 5 pill, badge, callout · 6 modal, toast, dropzone · 7 thẻ thành viên và ô lịch dùng chung (xoá luôn bản vá chết `.member-old`, `.member-new`, `.member-role-badge`) · 8+ phần còn sót. Mỗi lô: quy tắc gốc chỉ đọc token → xoá bản vá → hạ ngân sách → ảnh tối 390/1440 → E2E in theme tối.
- **Tiêu chí bắt buộc** (từ `admin-14-schedule-dark-desktop.png`): tab không active đọc được; `#admin-user-name` đọc được; 4 nút preset có chữ; "Hiển thị lịch" nền tối; `#fairness-list-*` nền tối, tên đọc được; pill trong `#admin-needs-action-panel` là container kèm chữ.
- **Kiểm chứng**: KC1–KC5 lượt tối; **ảnh là bằng chứng chính**. **[ẢNH]** ảnh tối sau lô cuối.
- **Xong khi**: 6 lỗi trên hết; bản vá tối ≤ 68 (giảm ≥ 60%).
- **Phát hành 2.3–2.6**: đổi token, **[BẠN]** duyệt bộ ảnh tổng hai theme.

#### Bước 2.7: Công thức thành phần M3 (chỉ CSS, trừ ghi chú)

- **Phạm vi file**: `css/style.css` (phần 04 nối cuối file). Mỗi lô một commit, theo §3.4.

| Lô | Nội dung | Hook cần thêm vào markup? | Test chạm (§3.10) | Ảnh |
|---|---|---|---|---|
| **2.7a** | Nút: filled / outlined / danger / icon / FAB, lớp trạng thái `color-mix` có fallback, `:active` morph bo góc (spring), disabled, `.is-loading`/`aria-busy` (`spin`), `:focus-visible` toàn cục 3px offset 2, `.sr-only` | Không ở bước này. Class `btn--tonal`/`btn--text` được định nghĩa nhưng chỉ gắn vào markup ở S*/A* | 7.4/7.5 không chạm | **[ẢNH]** |
| **2.7b** | **Button group** cho 8 nhóm segmented (§3.4). Trước khi viết, đọc DOM từng nhóm: `admin.html:802` (`#month-capacity-control`), `:809` (`#admin-view-mode-toggle`), `:821` (`#admin-week-selector`), `:865` (`#master-layout-toggle`), `:969`, `:978` (`.filter-group`), `index.html:590` (`#student-week-selector`), `:602` (`#student-month-selector`, có style inline: để S5 dọn), `.theme-switch-pill` (CSS trong `<style>` của trang: để S1/A2 chuyển). Selector chọn: `.active, [aria-pressed="true"]` | Không | `smoke.spec.js:67, 249, 306` (H17, H16) | **[ẢNH]** |
| **2.7c** | **Pill tab**: `.nav-tabs .tab-btn` (`admin.html:332-340`, trạng thái chỉ bằng `.active`), `.auth-tab-btn`, `.backup-tab-btn`; hàng cuộn ngang có snap, mép mờ bằng `mask-image` (có fallback không mask). **Thẻ tuần** `.month-week-tab` dạng nhóm pill expressive (`index.html:316-336`) | Không | 8.1e (H8) | **[ẢNH]** |
| **2.7d** | **Bề mặt**: card các loại → `surface-c-low`, bo 28, `border-color: transparent`, không bóng; thẻ lựa chọn `:has(input:checked)` + `.active`; banner/callout tonal (giữ `role`/`aria-live`) | Không | — | **[ẢNH]** |
| **2.7e** | Chip, badge, pill trạng thái (luôn có chữ), nhãn vai trò admin (chưa thêm hình dạng B3: để A6) | Không | `smoke.spec.js:441-454` (badge vẫn ẩn khi in) | |
| **2.7f** | Form: ô 48px, nền `surface-c-lowest`, viền `outline`, bo 16; `aria-invalid` | Không | H7 không chạm (chỉ CSS) | |
| **2.7g** | Bảng desktop: hộp `surface-c-lowest` bo 28, `thead` `surface-c-high`, số tabular (chưa làm dạng thẻ: A7) | Không | `smoke.spec.js:160-172` (bảng không tràn thẻ) | |
| **2.7h** | Modal (một vỏ `--m3-scrim`; `.modal-box` và `.modal-content` cùng một vẻ, bo 48, `elev-4`; bottom sheet ≤599,98px rộng `100%`), toast (nền inverse; **chưa** đổi template: S6/A12), dropzone, `.danger-zone` | Không | `smoke.spec.js:415` (H18), 6.6 | **[ẢNH]** |

- **Kiểm chứng**: KC1–KC5 sau mỗi lô; E2E 390px (H18) xanh, đặc biệt bounds `.modal-content`; `ui_audit --forced-colors` sau 2.7d (bề mặt không viền vẫn có ranh giới).
- **Xong khi**: `ui_audit` không còn control < 44px ở thành phần dùng chung; hai trang nhất quán; **[BẠN]** duyệt các lô có **[ẢNH]**.

#### Bước 2.8: Hạ tầng icon

- **Phạm vi file**: `index.html`, `admin.html` (sprite ngay sau skip link `index.html:86`, `admin.html:145`, **giống hệt**), `css/style.css` (`.icon`, `.icon-sprite`, token mask), `js/common.js` (`CommonUtils.icon`).
- **Việc làm**: §3.9. Chỉ thay icon cho tile thương hiệu (🏛️ → `book-open`, 🛡️ → `shield`); tile thương hiệu bo bất đối xứng `22px 8px 22px 8px` như bản M3 dòng 407-408.
- **Test**: `ui_contract` kiểm sprite hai trang giống hệt; `common.test` kiểm `CommonUtils.icon('x')` trả `<svg … aria-hidden="true"…><use href="#i-x"/>`. 5.1, 7.4 xanh; `clean_code` cân bằng `<div>`.
- **Kiểm chứng**: KC1–KC5.
- **Xong khi**: icon thương hiệu đạt ≥ 3:1.
- **Phát hành GĐ2 (2.7–2.8)**: đổi token, **[BẠN]** duyệt ảnh tổng.

---

### GĐ3: Cổng sinh viên (`index.html`, `js/student.js`, CSS trong `.student-page`); phát hành riêng

Quy tắc chung: không thêm gì liên quan vai trò (H24); thẻ thành viên lịch chung (`js/student.js:1897, 1903`) **không** nhận class trong danh sách cấm; `ui_contract` mục 4 và `ui.spec` (c) xanh sau mỗi bước; giữ `style.display` (H5); giữ h1 `Văn Phòng Tư Vấn Tuyển Sinh`. Mọi bước S* có **[ẢNH]**.

#### S1: App bar, banner trạng thái, khối đổi ca, thông báo thành công **[ẢNH]**
- **Phạm vi file**: `index.html` (header dòng ~88-125, `#student-reg-status-banner`, `#section-student-swap-callout`, `#reg-success-alert`; `<style>` dòng 22-67), `js/student.js` (`aria-pressed` cho nút theme, quanh `:3063-3094`), `css/style.css`.
- **Việc làm**:
  - App bar M3: nền `surface-c-low`, tile thương hiệu, h1 `headline-s`/800. Desktop dính (`--z-sticky`), ≤768 **không dính**: hàng 1 tile + h1 + button group theme (chỉ icon, nhãn `.sr-only` ở ≤480); hàng 2 hai nút "Đổi Ca / Trực Hộ" (`btn--tonal`) và "Đăng Nhập Cán Bộ" (`btn--text`) — thêm class vào **cuối** danh sách, bỏ style inline (`index.html:111, 115, 120`).
  - Chuyển CSS nút theme từ `<style>` sang `style.css` (giữ cân bằng `<div>`; `<style>` hiện không chứa `<div>`).
  - Banner trạng thái: `banner--success/--warn/--error` (mở / theo giờ / đóng) + icon tròn; `#student-reg-countdown` thành ô hạn chót (`deadline-tile`, bản M3 dòng 370-374).
  - Khối đổi ca: **giữ `display:flex` inline**, phần trình bày sang class; nút là tonal (đăng ký mới là việc chính).
- **Test**: `portal.test` 181-261; E2E h1 và 390px; 8.1e `role="alert"`.
- **Kiểm chứng**: KC1–KC5. So `student-01-initial-*`, `detail-student-header-mobile`.
- **Xong khi**: header điện thoại ≤ 120px, cuộn đi được; nút theme có tên truy cập và `aria-pressed`; hạ ngân sách inline.

#### S2: Thẻ đăng ký: MSSV, thanh bước, thẻ danh tính **[ẢNH]**
- **Phạm vi file**: `index.html` (`#section-student-registration`), `js/student.js` (`data-sv-step` = `1/2/3/done` + `aria-current="step"`, B2), `css/style.css`.
- **Việc làm**: `#input-studentid` cao 72px, 28px/800 tabular, bo `xl` (bản M3 dòng 481-484); `#mssv-live-tag` thành chip trạng thái; `#student-invalid-mssv-notice` thành banner error (**giữ** `role="alert"`), ô nhập `aria-invalid`; thẻ danh tính `primary-container` bo bất đối xứng, avatar icon; notice khoá dùng nền `surface-c-highest` + icon khoá (**không** opacity); thanh bước `.step--done/--now` theo `data-sv-step`. Tùy chọn D13.
- **Test**: H7, H15; `student_strict_validation`, `monthly_registration`; unit test cho chuyển `data-sv-step` nếu harness DOM của `portal.test` cho phép.
- **Kiểm chứng**: KC1–KC5. So `student-02-mssv-matrix-*`.
- **Xong khi**: thanh bước phản ánh đúng 4 trạng thái, đọc được bằng trình đọc màn hình.

#### S3: Thẻ tuần, chọn nhanh, ma trận ca **[ẢNH]**
- **Phạm vi file**: `index.html` (`#reg-week-tabs`, `#matrix-quick-toolbar`, `#shift-matrix-container` dòng ~400-470, `#month-overview-container`), `css/style.css` (khối `@media screen and (max-width: 768px)` **mới**, sau khối khóa), `js/student.js` (tùy chọn `scrollIntoView` cho tab active).
- **Việc làm**:
  - Ẩn `.sv-week-nav` bằng CSS (D5); giữ id và handler.
  - `#reg-week-tabs` là bộ chọn tuần duy nhất, kiểu thẻ tuần expressive (2.7c), cao 68px; trên điện thoại dính đầu ma trận (`--z-sticky`), cuộn ngang có snap. Roving tabindex giữ nguyên.
  - Chọn nhanh: hai nhóm chip "Chọn nhanh" / "Bỏ chọn" (chip `--danger`), nhãn **không bị cắt**; xoá quy tắc đang ẩn động từ trên điện thoại.
  - Ô ma trận theo §3.4: trống `surface-c-lowest`; hover state layer; focus `:has(.slot-checkbox:focus-visible)`; **đã chọn** nền `primary`, chữ `on-primary`, bo `xl`, hộp check tròn — selector `.slot-toggle.selected, .slot-toggle:has(input:checked)` (fallback JS đã có); đã kín (`td.sv-slot-taken`) `surface-c-high`; khoá (`.matrix-container-locked`, `.matrix-locked-state`, đặt ở `js/student.js:916-1079`) nền `surface-c-highest`, viền nét đứt.
  - Điện thoại theo **D6**: mặc định (bản M3) bảng 5 cột tràn mép thẻ ở ≤599,98px, đầu cột viết tắt `T2…T6`, cột ca 40px có icon, dòng "Đã xếp: …" ẩn < 600 (vẫn có trong `aria-label`), ô ≥ 44px. Phương án B7 (xếp theo ngày) chỉ khi D6 chọn. Đổi `<td class="period-header">` thành `<th scope="row">` (grep 26/11: không test nào so `td.period-header`).
  - Tổng quan tháng: 4 thẻ tuần, lưới chấm 5×2 (chọn = chấm đặc `primary`, trống = vòng rỗng).
- **Test**: H8; trong `ui.spec.js` ở 320 và 390: cả 10 checkbox vào viewport khi cuộn tới; bấm ô thì bộ đếm đổi; không tràn; Tab tới ô thấy outline; **ô đã chọn vẫn có nền khác khi tắt `:has`** (giả lập bằng cách kiểm `.selected` có mặt sau khi bấm). `student_portal_bugs` (tuần 4) xanh.
- **Kiểm chứng**: KC1–KC5. So `detail-student-matrix-mobile`, `detail-student-matrix-grid-mobile`.
- **Xong khi**: luôn biết hàng Sáng/Chiều; ô đã chọn ≥ 4,5:1 cả hai theme; nhãn nút xoá đọc đủ.

#### S4: Tóm tắt và thanh gửi đăng ký **[ẢNH]**
- **Phạm vi file**: `index.html` (`.sv-summary`, `.sv-action-bar`), `css/style.css`.
- **Việc làm**: dải tóm tắt `surface-c-high` bo 20, số lớn `display-s` màu `primary` tabular (**giữ `aria-live`**); ≤768 `.sv-action-bar` dính đáy (`--z-action-bar`, `env(safe-area-inset-bottom)`, bo `xl` hai góc trên, `elev-3`), `html { scroll-padding-bottom: 96px }` trong `.student-page`; `#btn-clear-all-shifts` danger-outline bên trái cách nút gửi ≥ 24px (< 480 chỉ icon + `.sr-only`); `#btn-submit-reg` là FAB mở rộng cao 60, inline sang class.
- **Test**: E2E: focus checkbox cuối thì tâm không nằm dưới thanh dính.
- **Kiểm chứng**: KC1–KC5.
- **Xong khi**: luôn thấy số ca đã chọn và nút gửi; không control nào bị che.

#### S5: Tra cứu, chờ lịch, lịch chung, agenda **[ẢNH]**
- **Phạm vi file**: `index.html` (`#section-student-lookup`, `#student-schedule-pending-notice`, `#section-student-timetable`, `#student-agenda-mobile`, `#student-month-selector` dòng 602), `js/student.js` (template tra cứu và agenda; bỏ inline), `css/style.css`.
- **Việc làm**: kết quả tra cứu thành danh sách hàng có ô ngày `tertiary-container` (bản M3 dòng 595-607); bộ chọn tháng/tuần là button group 44px; ô lịch chung: chip thành viên `surface-c-lowest` **trung tính** (không màu vai trò), cột ca `tertiary-container`; agenda: thẻ theo ngày bo `xl`; giữ `renderAgendaMobile` + `escapeHtml`, giữ khối khóa (H9). Template `js/student.js:1903`: chuyển `border-left: 3px solid var(--primary)` và inline sang class riêng `.sv-member-card` (thêm **cuối** danh sách, giữ `duty-member-card`).
- **Test**: H9, H24; `shift_history`, `portal`.
- **Kiểm chứng**: KC1–KC5. So `student-04-lookup-*`, `detail-student-timetable-mobile`, `detail-student-agenda-mobile`.
- **Xong khi**: không còn điểm chạm < 44px trên trang sinh viên khi giả lập cảm ứng.

#### S6: Hộp thoại đổi ca, toast, footer **[ẢNH]**
- **Phạm vi file**: `index.html` (`#modal-student-swap`, footer), `js/student.js` (`showToast`: icon + nút đóng; lịch sử đổi ca), `css/style.css`.
- **Việc làm**: modal md 640, ≤599,98 bottom sheet có header/footer dính; `#type-opt-swap`/`#type-opt-cover` là thẻ lựa chọn (`:has(input:checked)` + `.active` đã có ở `js/student.js:2869-2870`); lịch sử: pill trạng thái kèm icon + chữ; `#swap-sender-role-badge` vẫn `display:none`; toast nền inverse, icon, nút đóng `aria-label="Đóng thông báo"` chèn **trước** `toastContainer.appendChild`; **không đụng** `lifetime`/`duration`/`role="alert"`. Footer `surface-c` bo bất đối xứng.
- **Test**: H4, H7, H23 (8.1c/8.1d regex: `function showToast\([^)]*\) \{[\s\S]*?toastContainer\.appendChild`); `student_portal_bugs` 276-321.
- **Kiểm chứng**: KC1–KC5. So `student-03-swap-modal-*`.
- **Xong khi**: focus bị giữ trong sheet; Esc đóng; focus quay lại nút mở.

#### S7: In (sinh viên), audit cuối, phát hành **[ẢNH] [BẠN]**
- **Phạm vi file**: `css/style.css` (khối in cuối file), `tests/e2e/ui.spec.js`.
- **Việc làm**: bản in cá nhân khổ dọc, bảng ca riêng; bản in lịch chung bảng rộng đen trắng; viền đen cho bề mặt không viền (§3.6); ẩn FAB và thanh hành động. Không gỡ lưới an toàn tối.
- **Kiểm chứng**: KC1–KC6 (hai theme); `ui_audit` trang sinh viên: 0 lỗi AA hai theme (trừ disabled), 0 control < 44px khi cảm ứng, 0 tràn 320–1440, emoji chỉ còn ký tự bị khóa, `--forced-colors` có ranh giới. **[BẠN]** duyệt bộ `student-*`.
- **Xong khi**: đã duyệt; đổi token; **[BẠN]** cho phép push.

---

### GĐ4: Trang quản trị (`admin.html`, `js/admin.js`, CSS trong `.admin-page`); phát hành riêng

Mọi bước A* có **[ẢNH]**.

#### A1: Màn đăng nhập
- **Phạm vi file**: `admin.html` (`#admin-auth-screen`), `css/style.css`.
- **Việc làm**: thẻ 440px `surface-c-low` bo `xl-i` bất đối xứng; `#btn-admin-google-login` filled 48px, icon đăng nhập chung (không tự vẽ logo Google); `#auth-recovery-box` là nút text mở form; tab cũ dùng pill tab; `#auth-error-box` banner error (giữ `role="alert"`); `#admin-first-run` **giữ `display: none` inline** và mọi id (H6).
- **Test**: H6, H7, H21; `auth.test` 505-513; E2E 37-56.
- **Kiểm chứng**: KC1–KC5. So `admin-00-login-*`.
- **Xong khi**: đạt AA hai theme.

#### A2: App bar hai tầng **(đổi markup)**
- **Phạm vi file**: `admin.html` (header; `<style>` dòng 25-126), `js/admin.js` (`#admin-build-tag`: `cssText` → class, hiện ở footer hộp Nhật ký "Phiên bản giao diện: …", D12), `css/style.css`.
- **Việc làm**: đưa `nav.nav-tabs` (`admin.html:332`) ra khỏi `.header-actions`; bọc 5 nút mở hộp thoại trong `<div class="header-tools" role="group" aria-label="Công cụ quản trị">`; đặt cả hai trong `<div class="header-subnav">` ngay sau `.header-container`, vẫn trong `<header>`; `aria-haspopup="dialog"` cho 5 nút; chữ "Đăng Xuất" vào span (`.sr-only` trên điện thoại). Desktop: tầng 1 thương hiệu + theme + hồ sơ (avatar `tertiary-container`); tầng 2 pill tab + công cụ dạng `btn--text` (1024–1279 chỉ icon, như bản M3 dòng 444-449). Điện thoại: 3 hàng **không dính**, tổng ≤ 170px. Chuyển CSS `.theme-switch-pill`, `.view-mode-toggle`, `.modal-close-btn` từ `<style>` sang `style.css`. Khối in ẩn `.header-subnav`, `.header-tools`.
- **Test**: H1, H3 (`<div>`), 7.4/7.5; E2E bấm `#btn-tab-*`. Thêm `ui.spec.js`: 390px `header.app-header` ≤ 180px; 8 nút header ≥ 44px khi cảm ứng; thanh tab không tràn trang.
- **Kiểm chứng**: KC1–KC6. So `detail-admin-header-*`.
- **Xong khi**: tab và nút công cụ khác nhau rõ; header điện thoại giảm từ 397px.

#### A3: Thanh hero dính (thanh số liệu)
- **Phạm vi file**: `admin.html` (`#admin-sticky-hero-bar`), `js/admin.js` (class `has-sticky-hero` trên `<html>` để áp `scroll-padding-top`), `css/style.css`.
- **Việc làm**: nền `surface-c`, bo dưới `xl-i`; 3 pill số liệu (`stat-pill`, bản M3 dòng 669-676; cảnh báo dùng warning-container); `#btn-sticky-auto-schedule` filled sm; còn lại outlined/icon; điện thoại chỉ 3 nút (tự xếp, lưu Cloud, nhập Form), 4 nút còn lại ẩn bằng CSS, vẫn trong DOM.
- **Test**: H22.
- **Kiểm chứng**: KC1–KC5.
- **Xong khi**: thanh không che phần tử đang focus.

#### A4: KPI, cụm điều phối, "Cần xử lý", cấu hình cổng **(đổi markup)**
- **Phạm vi file**: `admin.html` (`.summary-bar`, `.schedule-hero-enterprise`, `#admin-needs-action-panel`, `#panel-reg-config`, dòng 757 `var(--bg-body…)`), `js/admin.js` (`ensureDangerConfirmModal`, dòng 3335-3375), `css/style.css`.
- **Việc làm**:
  - `#danger-confirm-overlay`: thêm bộ H4 lên vỏ ngoài sau `overlay.className = 'modal-overlay'` (`role`, `aria-modal`, `tabindex="-1"`, `aria-labelledby="danger-confirm-title"`), bỏ ba thuộc tính khỏi `.modal-box` bên trong; giữ cách mở/đóng và id `danger-confirm-*`. Hạ ratchet 3 → 2.
  - KPI: hàng 2/4 cột, ô đầu `primary-container` bo bất đối xứng, giá trị `display-s` tabular, ô độ phủ có thanh tiến độ (bản M3 dòng 678-697, viết lại dòng 696 bằng token).
  - Cụm chính: **giữ `<label for="admin-scheduling-mode">` nhìn thấy**; `#btn-admin-auto-schedule` là filled **duy nhất** của tab; `#scheduling-mode-hint` body-m `on-surface-variant`.
  - Cụm xuất: lưới 2 cột; `#btn-toggle-publish-schedule` thành hàng công tắc `success-container` có chấm + chữ.
  - Bọc `section.hero-cluster--danger` trong `<details class="danger-zone">`, `<summary>` "Xóa dữ liệu…" (D7, D12); nền `--m3-danger-zone`.
  - "Cần xử lý": 3 thẻ có số thứ tự (ô số bo bất đối xứng), pill container kèm chữ.
  - Cấu hình cổng: 3 thẻ chế độ (thẻ lựa chọn), preset là chip 44px, dòng công bố là công tắc 44px, `#btn-save-reg-config` filled.
  - Ô có `var(--bg-body, …)` (`admin.html:757`): inline → class nền `surface-c` (không định nghĩa `--bg-body`).
- **Test**: H4 (ratchet), H16 (`getByLabel`), H18, H22. `<details>` không phải `div`. Grep JS không focus/cuộn tới nút xoá. Thêm `ui.spec.js`: hộp xác nhận xoá có `role="dialog"`, `aria-labelledby`, Tab không thoát, Esc đóng.
- **Kiểm chứng**: KC1–KC6. So `admin-01-schedule-tab-*`.
- **Xong khi**: nút xoá không cạnh nút chính; 4 preset có chữ hai theme.

#### A5: Điều hướng tháng, thanh công cụ lưới, ô lịch **(đổi template)**
- **Phạm vi file**: `admin.html` (thanh tháng, `.timetable-card`), `js/admin.js` (`buildShiftSlotCardHtml` dòng 4620-4720), `css/style.css`.
- **Việc làm**:
  - Tháng: trước/sau là nút icon outlined; tiêu đề `headline-m`/800 tabular; `#admin-select-quick-month` 48px; ≤768 lưới 3 cột (bản M3 dòng 736-742).
  - Thanh công cụ: 3 button group có nhãn ("Số người/ca", "Chế độ xem", "Tuần"), chọn theo **cả** `.active` và `aria-pressed` (H17).
  - **Class trạng thái do JS đặt** (ghi chú chuyển đổi): ở `js/admin.js:4717`, thẻ mở `<div class="grid-cell shift-duty-slot" …>` thêm `is-${statusClass}` vào **cuối** danh sách class (`statusClass` ∈ `full`/`warning`/`empty`, đã tính ở `:4649-4705`). Kết quả: `class="grid-cell shift-duty-slot is-warning"`. CSS: `is-warning` → `warning-container`, `is-empty` → `error-container`, `is-full` trung tính `surface-c`; fallback `:has(.shift-status-pill.warning|.empty)` cho thẻ cũ.
  - Lưới desktop: cột ca 120px `tertiary-container` + 5 × `minmax(192px,1fr)`; đầu ngày hôm nay nền `primary`; pill giữ chữ `✓ Đủ N bạn`.
  - Thẻ thành viên theo D17: **cùng một kiểu trung tính** (`surface-c-lowest`, bo `md`) cho Người trực 1/2/3 trên màn hình; nhãn vị trí 12px chữ HOA `on-surface-variant`. Nếu D17 giữ màu: chỉ trên màn hình, bản in vẫn trung tính (1.2).
  - `.duty-change-btn`: nút icon tròn 44px `aria-label="Đổi người trực"`.
  - `.empty-member` → `<button type="button" class="duty-member-card empty-member …">` viền nét đứt; **giữ `onclick="window.adminOpenReassignModal(...)"` inline**; giữ `Chọn người trực 1`/`2`.
  - Ẩn thẻ trống thứ 3 (D8; vẫn trong `innerHTML`, tổng vẫn 160).
  - `➕ Thêm người` (`:4713`) thành `add-link` dạng text 44px; bỏ inline; **giữ chuỗi** và `onclick`.
- **Test**: H13, H17, H19, **H25**; `manual_assignment` 591-593, 1005; `student_portal_bugs` 362, 383; `regression_guard` 3.16 (1681), 7.5. Thêm `ui.spec.js`: sau tự xếp, mỗi `.shift-duty-slot` có đúng một trong `is-full/is-warning/is-empty` khớp pill bên trong.
- **Kiểm chứng**: KC1–KC6. So `detail-admin-grid-desktop`, `detail-admin-timetable-card-mobile`.
- **Xong khi**: mỗi ô ≤ 2 lối tác vụ khi không tương tác; pill ≥ 6:1; ô thiếu/trống nhận ra trong 1 giây ở cả hai theme.

#### A6: Toàn cảnh tháng và thống kê công bằng
- **Phạm vi file**: `admin.html`, `js/admin.js` (template tuần: `#10b981` inline → token; `fairness-item`: chỉ đổi style, **giữ hình dạng**), `css/style.css`.
- **Việc làm**: mỗi tuần là thẻ `surface-c-low` có pill trạng thái và nút "Xem riêng tuần N →"; chữ gợi ý "Cuộn ngang hoặc dùng nút mũi tên để xem 4 tuần" (D12); dòng công bằng nền `surface-c` bo bất đối xứng xen kẽ, thanh tiến độ `primary`, `--alert` nền `warning-container`; nhãn vai trò có hình dạng (B3).
- **Test**: H11, H19 (28/30), H25.
- **Kiểm chứng**: KC1–KC5. So `admin-02-master-month-*`.
- **Xong khi**: tên CTV đọc được hai theme; vai trò phân biệt được không cần màu.

#### A7: Tab Quản lý CTV
- **Phạm vi file**: `admin.html` (`#tab-student-mgmt`), `js/admin.js` (template hàng: `data-label`, nút xoá chỉ icon `aria-label="Xóa CTV …"`, bỏ inline STT, khoảng dòng 4448), `css/style.css`.
- **Việc làm**: một filled `#btn-open-add-student`; nhóm "Nhập dữ liệu" `btn--tonal`; `#btn-reset-data` danger-outline ở mép phải hoặc trong `.danger-zone` (D7); `#pending-claim-box` banner warn (`style.display = 'block'` giữ nguyên); ô tìm kiếm pill 48px có icon; nhóm lọc là button group (**giữ chữ và số đếm**); bảng desktop theo 2.7g; **≤1023,98px bảng thành thẻ**: `.data-table, tbody { display: block }`, `tr` là lưới thẻ `surface-c` bo 20, `thead` `.sr-only`, nhãn cột qua `td[data-label]::before` (bản M3 dòng 871-898, bỏ `!important` dòng 897); `pin-cell` vẫn che. Chỉ dùng `tr:has(:checked)` nếu bảng thật đã có checkbox hàng; **không** thêm tính năng chọn hàng loạt.
- **Test**: H5, H12, H16, H18, H19; E2E 37-56; `manual_assignment` 546, 1163-1167.
- **Kiểm chứng**: KC1–KC5 (820/1023 quan trọng). So `admin-03-students-tab-*`, `detail-admin-student-table-*`, `detail-admin-table-toolbar-mobile`.
- **Xong khi**: ở 390px thấy đủ MSSV và nút thao tác.

#### A8: Tab Sự kiện và Tour
- **Phạm vi file**: `admin.html` (`#tab-event-mgmt`), `js/admin.js` (template sự kiện; `handleOpenAddEventModal` khoảng 7753-7790), `css/style.css`.
- **Việc làm**: bảng theo 2.7g, thẻ khi hẹp, trạng thái rỗng; `#modal-event-form`: bộ H4 lên vỏ ngoài sau `modal.className = 'modal-overlay modal-backdrop'`, `aria-labelledby` trỏ id mới `modal-event-form-title` trên `<h3 class="modal-title">`; inline `.modal-box` → class. Ratchet → 1.
- **Test**: H4; `regression_guard` 7.1, 7.3; `payroll_events`.
- **Kiểm chứng**: KC1–KC5. So `admin-06-events-tab-*`.
- **Xong khi**: không cuộn ngang ở 390px.

#### A9: Modal, lô 1
- **Phạm vi file**: `admin.html` (`#reassign-modal`, `#student-form-modal`, `#modal-shift-capacity`, `#modal-month-snapshot`), `css/style.css`.
- **Việc làm**: header `headline-s`/800, nút đóng icon `aria-label="Đóng"`, footer có nút text + filled; `#student-form-modal`: lưới 2×2 thẻ tuần (1 cột trên điện thoại), `.admin-slot-cb` vùng chạm 44px, **thead `Ca,T2,T3,T4,T5,T6`**, giữ id `admin-cb-w*`; `#modal-shift-capacity` giữ `không dính sang tháng sau`; `#modal-month-snapshot` (`admin.html:2218`) **đã đạt H4**, chỉ đổi giao diện: inline panel (`width: 95vw; max-width: 1000px; …`) → class cỡ `xl`, giữ `onclick="window.adminCloseMonthSnapshot()"`.
- **Test**: H4, H18 (E2E 160-194, 414-418); `manual_assignment` 996-1010.
- **Kiểm chứng**: KC1–KC5. So `admin-04-student-form-modal-*`.
- **Xong khi**: bẫy focus; không cuộn ngang trong modal.

#### A10: Modal, lô 2
- **Phạm vi file**: `admin.html` (`#import-excel-modal`, `#excel-export-modal`, `#modal-manage-swaps`, `#user-mgmt-modal`), `js/admin.js` (template đổi ca, người dùng), `css/style.css`.
- **Việc làm**: nhập: dropzone chung, banner kiểm tra, thẻ chọn gộp/thay thế (chọn "thay thế" thì nút xác nhận thành `btn-danger`); xuất: bảng dùng token, bỏ `z-index: 1050` inline (`admin.html:1312`) → token; đổi ca: bảng → thẻ khi hẹp, giữ `data-swap-action`; người dùng: pill tab, `pin-cell` có nút mắt `aria-pressed`.
- **Test**: H7, H12; `csv_import`; E2E nhập (`#input-import-file`, `#btn-confirm-import`).
- **Kiểm chứng**: KC1–KC5. So `admin-05`, `admin-11`, `admin-12`, `admin-13`.
- **Xong khi**: luồng nhập E2E xanh, nhìn nhất quán.

#### A11: Modal, lô 3
- **Phạm vi file**: `admin.html` (`#modal-backup-center`, `#modal-month-payroll`, `#modal-payroll-student-detail`, `#modal-cloud-sync`, `#modal-audit-log`), `js/admin.js` (`renderMonthlyPayrollModal` khoảng 7556-7580, template chấm công/nhật ký), `css/style.css`.
- **Việc làm**: sao lưu: pill tab, "Tháng mới" là thẻ vùng nguy hiểm; chấm công: 4 tile KPI, bản xuất **không vai trò** (H20), modal lồng `--z-modal-nested`; `#modal-monthly-payroll` (JS): bộ H4 lên vỏ ngoài, ratchet về **0** rồi đổi thành assertion cứng "= 0"; bỏ mọi `z-index` inline (`admin.html:1783` 1060, `:1921` 1080, `:1968` 1070) → token (ghi lại thứ tự chồng cũ 1050 < 1060 < 1070 < 1080, kiểm modal lồng vẫn trên modal cha); cloud: chia section, giữ id H21, `#cloud-sync-status-card` (`:1984`) inline → class; nhật ký: giữ `audit-entry`/`audit-empty`, `Chưa có thao tác nào`, dòng phiên bản ở footer.
- **Test**: H4 (= 0), H20, H21; `backup.test`, `payroll_events` 1070-1093, `audit.test` 245/252.
- **Kiểm chứng**: KC1–KC5. So `admin-07` đến `admin-10`.
- **Xong khi**: không còn `z-index` inline; 3 hộp thoại JS đạt H4.

#### A12: In (admin), toast, audit cuối, phát hành **[BẠN]**
- **Phạm vi file**: `css/style.css` (khối in), `js/admin.js` (`showToast` admin: icon + nút đóng, H23), `tests/e2e/ui.spec.js`.
- **Việc làm**: in tuần `@page schedule` A4 ngang, ô viền đen (bề mặt M3 không viền), **không vạch/màu/nhãn vai trò** (test 1.2 vẫn xanh với công thức A5); `is-warning`/`is-empty` in bằng chữ trạng thái, không bằng nền; in toàn cảnh ngắt trang theo tuần; ẩn mọi chrome mới.
- **Kiểm chứng**: KC1–KC6 (hai theme); `ui_audit` admin: 0 lỗi AA (trừ disabled), 0 control < 44px khi cảm ứng, 0 tràn, `--forced-colors` có ranh giới. **[BẠN]** duyệt bộ `admin-*`.
- **Xong khi**: đã duyệt; đổi token; **[BẠN]** cho phép push.

---

### GĐ5: Dọn dẹp và hoàn tất

| Bước | Phạm vi | Việc làm | Xong khi |
|---|---|---|---|
| F1 | `css/style.css` | Gộp breakpoint (§3.7), gỡ `!important` không còn cần (305 rải khắp file; mỗi cái phải tìm quy tắc nó đang thắng). 3–5 lô theo vùng breakpoint, mỗi lô chụp 8 độ rộng KC5 | `!important` giảm ≥ 50%; ngân sách đã hạ |
| F2 | `css/style.css` | Xoá CSS chết (cẩn thận class sinh bằng chuỗi ghép trong template JS; không tin công cụ "unused CSS" tự động); xoá `#tab-schedule` (`:1638`), bản vá chết `.member-old/.member-new/.member-role-badge` nếu 2.6 chưa xoá; sửa comment `style.css:5596` trỏ sai (4765-4770 → 4962-4971). ≥ 3 lô | Ảnh không đổi |
| F3 | HTML, JS, CSS | Bản vá tối về 0; inline chỉ còn nhóm A (`allowInline`). Khi bản vá về 0: gỡ lưới an toàn tối trong khối in, chạy lại E2E in theme tối. **Lớn nhất của GĐ5** | Ngân sách đạt mục tiêu |
| F4 | `css/style.css` | (Tùy chọn) sắp xếp vật lý theo §3.2, **một commit chỉ di chuyển** | Ảnh giống hệt; KC xanh |
| F5 | `README.md`, `tasks/improvement-plan.md` | Cập nhật số test, mô tả hệ M3 (vai trò, thang, công thức), ghi quyết định "một file CSS" kèm lý do thật (§3.1) | Tài liệu khớp code |
| F6 | CSS, HTML, JS | (Tùy chọn, D22) **Gỡ lớp alias**: thay `var(--primary)` … bằng `var(--m3-…)` theo bảng §3.3, theo từng biến, hạ ratchet "tham chiếu biến cũ" (0.3 bổ sung) về 0, rồi xoá alias khỏi `:root`. Biến có nhiều chỗ dùng (`--border-color` 150, `--text-muted` 163, `--transition-fast` 108) đi lô riêng | Ảnh giống hệt; ratchet = 0 |

---

## 5. Rủi ro, hoàn tác và quyết định cần bạn chốt

### 5.1 Rủi ro và cách hoàn tác

| Rủi ro | Dấu hiệu | Phòng tránh | Hoàn tác |
|---|---|---|---|
| **Alias bị khối tối đè** | Chế độ tối vẫn chàm cũ ở chỗ dùng biến cũ | 2.3 xoá khai báo biến cũ khỏi `[data-theme="dark"]`; test `ui_contract` (2.3) | Revert 2.3 |
| **Biến cũ khai báo lại ở phần tử con** | Một vùng không đổi theme | Ratchet "không khai báo biến ngoài khối token" (0.3 bổ sung) | Xoá khai báo đó |
| Chữ trắng trên nền `primary` tối (tím nhạt) | Nút chính tối không đọc được | 2.2 đưa mọi chữ trên nền tô sang `--on-*` trước khi 2.3 đổi màu | Revert 2.3 |
| Bề mặt tonal không viền mất ranh giới (màn rẻ, `forced-colors`) | Thẻ chìm vào nền | `border-color: transparent` (không `border: 0`); `ui_audit --forced-colors`; khoảng cách `--sp-*` đủ | Thêm viền `outline-variant` cho thẻ đó |
| Tím thương hiệu lẫn với màu trạng thái | Admin đọc nhầm "thiếu"/"trống" | Trạng thái dùng container success/warning/error + chữ; 2.3 kiểm riêng; A5 có class trạng thái | Đổi seed (D3) |
| Vai trò lộ khi in qua màu | Thẻ Người trực 1/2 in khác màu | 1.2 (đang làm); E2E so `getComputedStyle` hai theme; khối in **không được gỡ** | Revert commit thẻ |
| Vai trò lộ trên trang sinh viên qua class dùng chung | `.duty-member-card` sinh viên nhận `role-*` | H24 + `ui.spec` (c) | Revert |
| Chuyển điểm bấm ô lịch sang delegation | `manual_assignment` khác 160 | Giữ `onclick` inline (A5, H25) | Revert |
| `:has()` không được hỗ trợ (Chrome < 105, Safari < 15.4, Firefox < 121) | Ô chọn không đổi màu, thẻ lựa chọn không nổi | D19: fallback `.selected`/`.active`/`is-*` do JS đặt; thông tin luôn có ở chữ/icon | Không cần |
| `color-mix()` không được hỗ trợ | Hover không đổi màu | Khai báo fallback đứng trước (§3.4) | Không cần |
| Spring gây khó chịu | Người dùng nhạy chuyển động | Chỉ cho shape/transform; `prefers-reduced-motion` tắt hết (2.4) | Đặt `--m3-spring-*` = ease chuẩn |
| Chữ 11px | KC5 báo chữ < 12px | D18 = 12px | Đổi một token |
| Quy tắc in mới bị thành phần mới đè | In ra có nút/nav | Khối in cuối file; E2E in (0.3, 1.2, A12) | Sửa thứ tự hoặc revert |
| `style.display` bị đổi thành class | `portal`/`auth` đỏ; mất bẫy focus | Nhóm A không bao giờ đổi (§3.8) | Revert bề mặt đó |
| Phá hình dạng markup test phân tích | `manual_assignment`, 8.1a/8.1c/8.1f đỏ | Đọc test trước (§3.10); thêm class vào cuối | Revert |
| Sửa chữ/emoji bị test khóa | Test so chuỗi đỏ | H13/H14; chữ mới qua D12 | Revert |
| Chế độ tối "lẫn" giữa 2.3 và 2.6 | Bề mặt tím lẫn mảng chàm/xám hex | Phát hành 2.3 cùng 2.6 | Khôi phục khối token cũ |
| Cache: HTML mới với CSS/JS cũ | Lỗi khó tái hiện | Đổi **21 thẻ** mỗi lần phát hành; `common.test.js:193-217` | Đặt token **mới** khi hoàn tác |
| E2E xanh giả do server lạ ở 8137 | Test xanh dù code hỏng | KC3 | Chạy lại |
| Chạy song song với phiên đang làm 0.3/0.4/1.1/1.2 | Suite 0/0, xung đột file | Chờ phiên kia xong (§6) rồi mới bắt đầu GĐ2 | Không cần |
| Diff khổng lồ do LF/CRLF | `git diff --stat` báo cả file | Edit tại chỗ; kiểm `file` | Khôi phục và sửa lại |
| PII trong `design-preview/` | `git status` thấy ảnh | `.gitignore`; không `-A`, không `-f` | `git rm --cached` (**[BẠN]**) |

**Hoàn tác chung:** mỗi bước một commit; `git revert <sha>` (cần **[BẠN]**), đặt token mới, push. Màu M3 có thể hoàn tác riêng bằng cách revert 2.3 (alias về giá trị cũ). Giữ `design-preview/_after/<mã>/` làm bằng chứng.

### 5.2 Quyết định cần bạn chốt

| Mã | Câu hỏi | Khuyến nghị | Nếu chọn khác | Cần trước | Đã chốt |
|---|---|---|---|---|---|
| D1 | Hướng thiết kế | **Material 3 Expressive** | — | — | **Đã chốt 26/11** |
| D2 | Font | **Giữ Be Vietnam Pro**, giữ URL hiện tại (400–800), **không thêm serif** | Bỏ weight 800: phải đổi mọi `font-weight: 800` (36 trong CSS + inline) sang 700 cùng commit, sửa `ui_budget.json` | 2.5 | |
| D3 | Màu seed | **`#6633E6`** như bản đã duyệt (tonal palette ở §7.1, đã đo AA) | Màu chính thức của trường: gửi mã màu; dựng lại bảng tonal (cùng cách: tone = L*, giảm chroma tới khi vào sRGB), đo lại mọi cặp; **màu trạng thái giữ nguyên**. Không dùng logo/huy hiệu | 2.1 | |
| D4 | Bề mặt nền | **Bề mặt nhuốm tím nhẹ** của M3 (`#FBF8FF` / `#151218`) | Trung tính (`#F8F9FA`…): sửa 7 token `surface*` | 2.3 | |
| D5 | Ẩn `.sv-week-nav` | **Ẩn** (id giữ, bật lại 1 dòng CSS) | Giữ: hai bộ chọn tuần | S3 | |
| D6 | Ma trận trên điện thoại | **Như bản M3**: bảng 5 cột tràn mép, viết tắt T2–T6, ô ≥ 44px | Xếp theo ngày (B7, Sáng \| Chiều) | S3 | |
| D7 | Nút xoá sau `<details>` "Xóa dữ liệu…" | **Có** | Luôn lộ, cách nút chính ≥ 24px | A4, A7 | |
| D8 | Ẩn thẻ trống "+ Thêm người thứ 3" | **Có** | Giữ 4 lối tác vụ mỗi ô | A5 | |
| D9 | Emoji bị test khóa | **Giữ ký tự**, đơn sắc | Sửa 3 assertion để dùng SVG (commit riêng) | A5, S6 | |
| D10 | App bar admin trên điện thoại | **3 hàng, không dính** (≤ 170px) | Thanh tab đáy (thêm lớp fixed và token) | A2 | |
| D11 | Chiều cao control | **`.btn` giữ 44px** (`style.css:4962-4971`); ô nhập 48; nút gửi 56–60; không có mật độ < 44 | Nâng `.btn` lên 48 như bản M3: admin dài thêm khoảng 10% | 2.7a | |
| D12 | Duyệt chữ mới: "Xóa dữ liệu…", "Cuộn ngang hoặc dùng nút mũi tên để xem 4 tuần", "Phiên bản giao diện: …", aria-label "Đổi người trực", "Xóa CTV …", "Đóng", "Đóng thông báo", "Các bước đăng ký", "Công cụ quản trị" | Duyệt nguyên văn | Gửi bản sửa | S1, A2–A6 | |
| D13 | Tự điền MSSV sang Tra cứu và Đổi ca (WCAG 3.3.7) | **Có** | Bỏ qua | S2 | |
| D14 | Thứ tự phát hành | **Sinh viên (GĐ3) trước**, rồi admin | Admin trước | GĐ3 | |
| D15 | Cho phép commit theo từng bước và push từng lần phát hành | Đồng ý từng lần trong chat | Không push: vẫn làm được, không lên live | Mỗi bước | |
| D16 | Cột phải "Cần xử lý / Thống kê" cho admin ≥ 1280px | **Để v2** | Làm luôn (đổi thứ tự DOM) | (sau) | |
| D17 | Thẻ thành viên admin còn phân **màu** theo vị trí Người trực 1/2 trên **màn hình** không (ca 2 người: vị trí = vai trò)? Bản in có giữ **chữ** "Người trực 1/2"? | Màn hình: **trung tính**; bản in: **giữ chữ** vị trí | Giữ màu trên màn hình (bản in vẫn trung tính); hoặc bỏ cả chữ trên bản in | A5 | |
| D18 | Nhãn nhỏ nhất của M3 (label-s **11px**) | **12px** (đặt `--m3-label-s: .75rem`): sàn của dự án và KC5 | Giữ 11px cho badge/đầu cột: phải ghi ngoại lệ trong KC5 và chấp nhận lỗi audit | 2.1 | |
| D19 | Chính sách `:has()` / `color-mix()` | **Chỉ tăng cường**: luôn có fallback (class do JS đặt hoặc khai báo trước) và thông tin luôn có ở chữ/icon. Không nhắm trình duyệt cũ hơn Chrome 105 / Safari 15.4 / Firefox 121 cho phần tăng cường | Cấm hẳn `:has()`: bỏ thẻ lựa chọn và tint hàng, thêm JS đặt class ở 3 bề mặt | 2.7 | |
| D20 | Chuyển động spring | **Có**, chỉ cho bo góc/transform/flex-grow; tắt khi reduced-motion | Không spring: dùng ease chuẩn | 2.4 | |
| D21 | Bo góc bất đối xứng | **Chỉ cho bề mặt trang trí** (banner, KPI đầu, thẻ danh tính, hero, dòng công bằng xen kẽ); ô dữ liệu, bảng, nút đối xứng | Dùng rộng như bản dựng | 2.7d | |
| D22 | Gỡ lớp alias biến cũ (F6) | **Có, sau F3**, tùy chọn | Giữ alias vĩnh viễn (chấp nhận hai tên cho một màu) | GĐ5 | |

---

## 6. Theo dõi tiến độ

| Bước | Trạng thái | KC1 (unit) | KC2 | KC3 (e2e) | Ảnh đã duyệt | Ghi chú |
|---|---|---|---|---|---|---|
| Mốc HEAD `0e8fab6` (26/11) | đo 26/11 | **725/725 (22 suite)** | exit 0 | 16/16 (mốc lập kế hoạch) | `_current` (51 ảnh) | inline 405/81/265/36; `!important` 305; bản vá tối 170; modal JS thiếu H4: 3 |
| 0.1 | **xong** (`b724f82`) | | | | | Tách `web_backup` + deploy suy từ thẻ |
| 0.2 | **xong** (`b724f82`, `0e8fab6`; live 26/11) | | | | | |
| 0.3 | **đang làm (phiên khác)** | | | | | Ghi mức tăng: "+N test, +1 suite". Bổ sung M3 (2 ratchet) làm sau, commit riêng |
| 0.4 | **đang làm (phiên khác)** | | | | | Bổ sung `--forced-colors`, `--reduced-motion` sau |
| 0.5 | chờ **[BẠN]** | | | | | D1 đã chốt |
| 1.1 | **đang làm (phiên khác)** | | | | | |
| 1.2 | **đang làm (phiên khác)** | | | | | |
| 2.1–2.8 | chưa làm | | | | | **Bắt đầu khi phiên kia báo xong 0.3, 0.4, 1.1, 1.2** |
| S1–S6 | **xong** (gộp `bbe267e`, `a99a95d`) | 964/964 (24 suite) | exit 0 | 47/47 | `_after/final` | Xung đột duy nhất: `ui_budget.json` → đo lại trên cây đã gộp |
| S7 | **xong** (`043c876`) | 964/964 | exit 0 | 47/47 | `_after/final/print` | Bản in thẻ cá nhân: 3 trang A4 dọc, hai theme đều mực đen trên giấy trắng |
| A1–A11 | **xong** (gộp `dc6042b`, `b1acb27`) | 964/964 | exit 0 | 47/47 | `_after/final` | A8 và A11 cùng thêm bộ H4 cho `#modal-event-form` → giữ bản A8 |
| A12 | **xong** (`d74a23d`) | 964/964 | exit 0 | 47/47 | `_after/final/print` | Lịch tuần 1 trang A4 ngang; `is-warning`/`is-empty` in bằng CHỮ |
| Sau gộp | **xong** (`7461851`, `8b091f9`) | 964/964 | exit 0 | 47/47 | `_after/final/viewport` | Token `?v=20261127_m3_full`; sửa app bar quản trị bị cụm hành động phủ |
| F1–F6 | chưa làm | | | | | |
| F1–F6 | chưa làm | | | | | |

---

## 7. Phụ lục

### 7.1 Giá trị token Material 3 Expressive

Vai trò màu lấy nguyên từ bản đã duyệt (`design-preview/m3-expressive/index.html:24-60, 95-128`); bản dựng ghi mọi cặp chữ/nền đạt AA (≥ 4,5:1). Ba token cuối mỗi khối là token mới của kế hoạch này (đo lại ở 2.3).

```css
:root {
  color-scheme: light;
  --m3-primary:#6848BC;            --m3-on-primary:#FFFFFF;
  --m3-primary-container:#EADDFF;  --m3-on-primary-container:#4C30A1;
  --m3-primary-fixed-dim:#D4BBFF;
  --m3-secondary:#65587B;          --m3-on-secondary:#FFFFFF;
  --m3-secondary-container:#EADDFF;--m3-on-secondary-container:#4D4162;
  --m3-tertiary:#006972;           --m3-on-tertiary:#FFFFFF;
  --m3-tertiary-container:#89F2FF; --m3-on-tertiary-container:#004F56;
  --m3-error:#BF0125;              --m3-on-error:#FFFFFF;
  --m3-error-container:#FFDAD5;    --m3-on-error-container:#93001A;
  --m3-success:#006D36;            --m3-on-success:#FFFFFF;
  --m3-success-container:#B2F1C1;  --m3-on-success-container:#005227;
  --m3-warning:#7D5800;            --m3-on-warning:#FFFFFF;
  --m3-warning-container:#FFDDB1;  --m3-on-warning-container:#5E4100;
  --m3-surface:#FBF8FF;            --m3-on-surface:#1D1B20;
  --m3-on-surface-variant:#4A4452;
  --m3-surface-dim:#DCD9E0;        --m3-surface-bright:#FBF8FF;
  --m3-surface-c-lowest:#FFFFFF;   --m3-surface-c-low:#F5F2FA;
  --m3-surface-c:#F0EDF4;          --m3-surface-c-high:#EAE7EE;
  --m3-surface-c-highest:#E4E1E9;
  --m3-outline:#7A7483;            --m3-outline-variant:#CAC4D4;
  --m3-inverse-surface:#322F35;    --m3-inverse-on-surface:#F2EFF7;
  --m3-inverse-primary:#D4BBFF;
  --m3-scrim:rgba(29,27,32,.52);
  --m3-elev-1:0 1px 2px rgba(29,27,32,.12), 0 1px 3px 1px rgba(29,27,32,.07);
  --m3-elev-2:0 1px 2px rgba(29,27,32,.14), 0 2px 6px 2px rgba(29,27,32,.08);
  --m3-elev-3:0 4px 8px 3px rgba(29,27,32,.10), 0 1px 3px rgba(29,27,32,.14);
  --m3-elev-4:0 8px 24px 6px rgba(29,27,32,.12), 0 2px 4px rgba(29,27,32,.14);
  /* token mới của kế hoạch */
  --m3-danger-zone:#FFE9E6;        /* có trong bản dựng: nền vùng nguy hiểm */
  --m3-primary-hover:#7457C1;      /* primary trộn 8% on-primary (tĩnh, không color-mix) */
  --m3-focus-glow:rgba(104,72,188,.24);
  /* thang shape/type/space/motion/state, --z-subnav, --z-action-bar: xem §3.3 */
  /* LỚP ALIAS (bước 2.3): --primary: var(--m3-primary); … theo bảng §3.3 */
}

[data-theme="dark"] {
  color-scheme: dark;
  --m3-primary:#D4BBFF;            --m3-on-primary:#2E1986;
  --m3-primary-container:#4C30A1;  --m3-on-primary-container:#EADDFF;
  --m3-primary-fixed-dim:#D4BBFF;
  --m3-secondary:#CFC0E8;          --m3-on-secondary:#362B4A;
  --m3-secondary-container:#4D4162;--m3-on-secondary-container:#EADDFF;
  --m3-tertiary:#37DAEA;           --m3-on-tertiary:#00363C;
  --m3-tertiary-container:#004F56; --m3-on-tertiary-container:#89F2FF;
  --m3-error:#FFB3AB;              --m3-on-error:#68000F;
  --m3-error-container:#93001A;    --m3-on-error-container:#FFDAD5;
  --m3-success:#6FDC91;            --m3-on-success:#003919;
  --m3-success-container:#13512B;  --m3-on-success-container:#B2F1C1;
  --m3-warning:#FCBB3D;            --m3-on-warning:#412D00;
  --m3-warning-container:#604100;  --m3-on-warning-container:#FFDDB1;
  --m3-surface:#151218;            --m3-on-surface:#E4E1E9;
  --m3-on-surface-variant:#CAC4D4;
  --m3-surface-dim:#151218;        --m3-surface-bright:#3A383E;
  --m3-surface-c-lowest:#100D14;   --m3-surface-c-low:#1D1B20;
  --m3-surface-c:#211F24;          --m3-surface-c-high:#2B292E;
  --m3-surface-c-highest:#363439;
  --m3-outline:#948E9D;            --m3-outline-variant:#4A4452;
  --m3-inverse-surface:#E4E1E9;    --m3-inverse-on-surface:#322F35;
  --m3-inverse-primary:#6848BC;
  --m3-scrim:rgba(0,0,0,.66);
  --m3-elev-1:0 1px 3px rgba(0,0,0,.50);
  --m3-elev-2:0 2px 6px 2px rgba(0,0,0,.52);
  --m3-elev-3:0 4px 10px 3px rgba(0,0,0,.56);
  --m3-elev-4:0 8px 28px 6px rgba(0,0,0,.62);
  --m3-danger-zone:#4A0009;
  --m3-primary-hover:#C7AEF5;      /* primary trộn 8% on-primary */
  --m3-focus-glow:rgba(212,187,255,.28);
  /* KHÔNG khai báo lại biến cũ ở đây (xem §3.3) */
}

@media print {   /* B1: đặt CUỐI file. Chép nguyên mọi --m3-* sáng ở trên vào đây, rồi ép: */
  :root, [data-theme="dark"] {
    color-scheme: light;
    --m3-surface:#fff; --m3-surface-bright:#fff; --m3-surface-dim:#fff;
    --m3-surface-c-lowest:#fff; --m3-surface-c-low:#fff; --m3-surface-c:#fff;
    --m3-surface-c-high:#fff; --m3-surface-c-highest:#fff;
    --m3-on-surface:#000; --m3-on-surface-variant:#333;
    --m3-outline:#000; --m3-outline-variant:#000;
    --m3-elev-1:none; --m3-elev-2:none; --m3-elev-3:none; --m3-elev-4:none;
  }
}
```

Lưu ý:

- Ở cả hai theme, `primary` vừa là chữ vừa là nền tô; chữ trên nền tô **luôn** là `on-primary` (2.2). Ở theme tối, nền nút chính là tím nhạt `#D4BBFF` với chữ tím đậm `#2E1986`.
- Badge nằm trên nền `primary` (tab chọn, đầu ngày hôm nay) đổi sang nền `on-primary` chữ `primary` (bài học QA 10).
- `--m3-danger-zone` dịu hơn `error-container` để ô "trống" vẫn là tín hiệu đỏ mạnh nhất trên trang.

### 7.2 Quy đổi cỡ chữ cũ sang thang M3

| Literal cũ | Token M3 | Px (điện thoại → ≥769px) | Dùng cho |
|---|---|---|---|
| 0.66 / 0.7 / 0.72 / 0.75 / 0.76 / 0.78rem | `--m3-label-m` / `--m3-body-s` | 12 | Badge, pill, chú thích, đầu cột (D18: `--m3-label-s` cũng = 12) |
| 0.8 / 0.82 / 0.85 / 0.88 / 0.9 / 0.92rem | `--m3-label-l` / `--m3-body-m` / `--m3-title-s` | 14 | Nút, tab, chip, chữ thân phụ, tên trong bảng |
| 0.95 / 1 / 1.05rem | `--m3-body-l` / `--m3-title-m` | 16 | Chữ thân, tiêu đề thẻ nhỏ |
| 1.1–1.15rem | `--m3-title-l` | 18 → 22 | Tiêu đề phần |
| 1.2–1.4rem | `--m3-headline-s` / `--m3-headline-m` | 19 → 22 / 22 → 26 | Tiêu đề thẻ, tiêu đề tháng |
| ≥ 1.5rem | `--m3-headline-l` / `--m3-display-s` | 26 → 32 / 32 → 44 | Tiêu đề trang, số KPI, số ca đã chọn |

Mọi `input`, `select`, `textarea` luôn 16px khi ≤ 768px (giữ `style.css:6655`). Chữ trong khối in giữ đơn vị `pt`.

### 7.3 Bản đồ emoji sang icon (sprite `i-*`)

| Emoji | Icon | Emoji | Icon |
|---|---|---|---|
| 📅 🗓️ | `calendar` | 👥 | `users` |
| 👤 | `user` | 🎟️ | `ticket` |
| 🔑 | `key` | 🔄 (đổi ca/đổi người) | `swap` |
| 💾 (sao lưu) | `archive` | 🧾 | `list` |
| ☁️ | `cloud` / `cloud-up` / `cloud-down` | ⚡ (tự xếp) | `spark` |
| 🗑️ | `trash` | 🧹 ⬜ | `eraser` |
| ✏️ | `pencil` | 🖨 | `printer` |
| 📊 | `sheet` | 📋 | `copy` |
| 📥 / 📤 | `download` / `upload` | 🔒 | `lock` |
| ☀️ | `sun` | 🌤️ 🌅 ⛅ | `sunset` |
| 🌙 | `moon` | ⚠️ | `alert-triangle` |
| 🟢 🔴 🟡 | chấm trạng thái (CSS) | 🏛️ | `book-open` |
| 🛡️ | `shield` | 🚪 | `log-out` |
| 💡 | `info` | 🔍 | `search` |
| 🆔 | `id` | 📍 | `map-pin` |
| 🎉 ✅ | `cal-check` / `check-circle` | ✕ | `x` |

Tên symbol trùng bản M3 khi có (`i-spark`, `i-shield`, `i-sun`, `i-moon`, `i-sunset`, `i-swap`, `i-user`, `i-users`, `i-user-plus`, `i-id`, `i-lock`, `i-key`, `i-calendar`, `i-cal-check`…, dòng 945+). **Giữ nguyên ký tự** bị test khóa: `➕ Thêm người`, `⚠️ Đã gán`, `✓ Đủ N bạn`.

### 7.4 Tệp tham chiếu

- Bản đã duyệt: `design-preview/m3-expressive/index.html` (2.146 dòng) và `shots/` (5 ảnh).
- Ảnh hiện trạng: `design-preview/_current/` (51 PNG).
- Bản dựng khác: `design-preview/hoc-thuat/`, `dieu-hanh/`, `than-thien/`, `bento/`, `command-center/`, `lich-trung-tam/`; tổng quan `design-preview/index.html`, `gallery.png`.
- Kế hoạch liên quan: `tasks/improvement-plan.md` (mục 3.6 tách CSS: thay bằng "giữ một file"; 3.7 inline onclick: không làm trong đợt này vì H25; 4.5 tự đổi cache token).

---

## 8. Nhật ký sửa đổi

### 8.1 Viết lại cho Material 3 Expressive (26/11)

| Phần | Thay đổi | Lý do |
|---|---|---|
| Đầu file, §1.1, §1.2, §6 | 0.1, 0.2 đánh dấu **xong** (`b724f82`, `0e8fab6`, live 26/11); mốc KC1 725/725; 0.3, 0.4, 1.1, 1.2 ghi **đang làm (phiên khác)** | Việc dở đã commit và deploy |
| §1.3, §1.5 | Số đếm đo lại 26/11 (inline 405/81/265/36, `!important` 305); thêm `--bg-body` chưa định nghĩa (`admin.html:757`); `theme-color` đã có (thay, không thêm); token không dùng; không có khai báo biến ngoài khối token; hook ma trận `.selected` + `:has` đã có | Kiểm lại trước khi dựng lớp alias |
| §2 | Bỏ so sánh 3 hướng và khuyến nghị "Học Thuật+"; mô tả bản M3, phần không chép (`overflow-x: hidden`, `!important`, 11px), chi tiết mượn B1–B7 | D1 đã chốt |
| §3 | Viết lại: alias biến cũ → vai trò M3 (cơ chế, hệ quả, bảng ánh xạ mọi biến thật trong `:root`), thang shape/type/motion/state, công thức M3, tối, in luôn sáng, ảnh hưởng test (§3.10) | Hướng mới |
| §4 | 0.3 mục 6 đã có sẵn (`common.test.js:193-217`); thêm bổ sung M3 cho 0.3/0.4; GĐ2 viết lại (2.1–2.8, 2.7 thành 8 lô a–h); S*/A* chỉnh theo công thức M3; A5 thêm class `is-*` do JS đặt; F6 gỡ alias | Hướng mới; ghi chú chuyển đổi |
| §5 | Rủi ro mới (alias bị đè, chữ trắng trên primary tối, bề mặt không viền, tím lẫn trạng thái, `:has`/`color-mix`, spring, 11px, chạy song song); D1 đã chốt; D2/D3/D4/D6/D11 viết lại; thêm D18–D22 | Hướng mới |
| §7.1, §7.2 | Giá trị token M3 thay cho Học Thuật+; bảng quy đổi cỡ chữ sang thang M3 | Hướng mới |

### 8.2 Phản biện ngày 25/11 (bản Học Thuật+, giữ làm lịch sử)

17 điểm phản biện đã được xử lý trong bản trước; các kết luận còn hiệu lực đã nằm sẵn trong §0, §1, §3.1, §3.6, §4.1, 0.3, 0.4, 1.1, 1.2:

| # | Nội dung | Kết luận còn hiệu lực |
|---|---|---|
| 1 | Commit 0.1 thiếu file/lệch token | Đã commit gộp ở `b724f82`. Cách kiểm "cây đã stage = working tree" chuyển vào §0 quy tắc 6; **bác** `git stash --keep-index` |
| 2 | "Một file CSS" dựa trên bẫy deploy đã sửa | Giữ một file với lý do thật (§3.1) |
| 3 | 1.1 tràn ở 769–1023 | Khối ≤1023,98, chỉ gỡ khung cuộn ở `#admin-single-week-wrapper`, ép toàn cảnh xếp dọc |
| 4 | Bản in mã hoá vai trò bằng màu | Bước 1.2, D17 |
| 5 | Guard vai trò canh sai chuỗi | H24 theo class/thuộc tính + `tập sự`; không cấm "chính thức" |
| 6 | Delegation phá assertion 160 | H25 |
| 7 | `#modal-month-snapshot` đã đạt H4 | A9 chỉ đổi giao diện |
| 8 | 3 hộp thoại JS thiếu H4 | Ratchet riêng 3 → 0 (A4, A8, A11); không mở rộng regex 8.1a |
| 9 | Định nghĩa `--bg-surface-2` làm đổi hình | Chỉ ở 2.3 |
| 10 | Bỏ weight 800 | Giữ 800 (D2) |
| 11 | Nới regex tên file | Không nới |
| 12 | Làm yếu `clean_code.js` | Giữ "thẻ script ∪ mọi `js/*.js`" |
| 13, 14 | Mốc cũ | Đo lại (nay 725/725) |
| 15 | Số thẻ đổi token; test token CSS | 21 thẻ; test đã có ở `common.test.js:193-217` |
| 16 | Mốc ratchet, trích dẫn 44px | Bản vá tối 170; quy tắc 44px ở `style.css:4962-4971`; F2 sửa comment `:5596` |
| 17 | Cổng 8137, cổng chụp ảnh | KC3 kiểm `netstat` + token; `ui_capture.js` tự chọn cổng |
