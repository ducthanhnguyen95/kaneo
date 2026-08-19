# AUDIT TRIỂN KHAI TÍNH NĂNG ATTENDANCE

> Ngày đánh giá: 2026-08-18  
> Tài liệu đối chiếu: [`solution-attendance-feature.md`](./solution-attendance-feature.md)  
> Kết luận: **Code hiện tại chưa khớp 100% và chưa đạt toàn bộ tiêu chí nghiệm thu MVP trong tài liệu.**

## Các lỗi cần xử lý trước khi nghiệm thu

### 1. Trạng thái `in_progress` không tự chuyển thành `incomplete`

Summary chỉ được tính lại khi ingest event, mapping hoặc adjustment. Nếu một ngày chỉ có một event và ZIP không thay đổi, lần sync sau bỏ qua archive nên trạng thái sẽ mắc kẹt ở `in_progress`.

- [`engine.ts`](../apps/api/src/attendance/engine.ts)
- [`sync.ts`](../apps/api/src/attendance/sync.ts)

Cần scheduler riêng để recompute các summary `in_progress` đã qua cutoff.

### 2. Policy effective-date và backfill chưa đúng

Khi lưu policy mới, code bỏ cờ default của policy cũ nhưng không:

- Thiết lập `effective_to`.
- Recompute các ngày bị ảnh hưởng.
- Tạo backfill run.
- Audit thay đổi policy.

Việc chỉ query policy có `is_default=true` cũng khiến dữ liệu lịch sử có thể bị tính bằng policy hiện tại hoặc mất policy.

- [`service.ts`](../apps/api/src/attendance/service.ts)
- [`engine.ts`](../apps/api/src/attendance/engine.ts)

### 3. API cập nhật mapping đang không dùng đúng `mappingId`

Route `POST` cố đọc `mappingId` dù URL không có tham số này, trong khi route `PATCH /mappings/:mappingId` lại không truyền `mappingId` xuống service. Vì vậy URL mapping và mapping thực sự được sửa có thể không khớp.

- [`index.ts`](../apps/api/src/attendance/index.ts)

Đây là lỗi contract/API cần sửa sớm.

### 4. `absent` được hiển thị trước cutoff

Overview coi member không có summary là `absent` ngay trong ngày làm việc, không đợi qua giờ kết thúc/cutoff như thiết kế.

- [`service.ts`](../apps/api/src/attendance/service.ts)

### 5. Ca qua đêm chưa hoạt động đúng

Event được query theo ranh giới midnight của ngày địa phương. Event sau 00:00 chưa được đưa về ngày bắt đầu ca theo shift window, dù hàm tính ca có hỗ trợ `end_time` sang ngày kế tiếp.

- [`engine.ts`](../apps/api/src/attendance/engine.ts)

### 6. Cảnh báo dữ liệu cũ chưa hiện cho Admin

Backend có tạo `stale_source_data`, nhưng cảnh báo nằm trong manifest và UI không hiển thị. Do đó tiêu chí nghiệm thu số 11 chưa đạt.

## Những phần mới khớp một phần

- Pipeline hiện tải toàn bộ ZIP và CSV vào memory, insert từng event, chưa dùng staging directory, `mkdtemp`, cleanup `finally` và batch 1.000 rows như thiết kế.
- Raw ingest, recompute và cursor không nằm trong một transaction nguyên tử duy nhất.
- Với CSV tích lũy từ trước tới nay, code vẫn recompute tất cả user-day đã map dù event đều bị `ON CONFLICT` skip. Dữ liệu không bị trùng, nhưng chi phí sẽ tăng dần theo kích thước CSV.
- Ngày cần recompute được xác định bằng timezone của source, trong khi summary dùng timezone của policy. Hai timezone khác nhau có thể làm recompute sai ngày.
- Sync dialog chưa cho chọn riêng Device User, events hoặc backfill.
- Chưa có lịch sử sync run đầy đủ, retry run thất bại hoặc backfill theo date range trên UI.
- Row lỗi chỉ có counter, chưa lưu error code và sample đã sanitize.
- Chưa xử lý `Retry-After`.
- `RelationDept` và phần lớn metadata tùy chọn chưa được ingest/sử dụng.
- Chưa validate `TimeDate` khớp với ngày của `TimeStr`; required-header cũng chưa bao gồm đầy đủ contract đã mô tả.
- Manager Calendar hiện là danh sách, chưa phải matrix user × ngày và thiếu filter `teamId`.
- My Attendance chưa có month calendar đúng prototype.
- Adjustment UI chưa cho nhập `proposedWorkMode` và review note.
- Adjustment chưa kiểm tra retention window.
- Giao diện Attendance phần lớn hard-code tiếng Anh, chưa dùng i18n.
- Chưa có UI cấu hình Attendance Policy.
- Fuzzy mapping mới chủ yếu dùng normalized name/Levenshtein, chưa có token similarity và department context.
- Chưa có metrics, alert hoặc CLI recompute được mô tả trong phần observability.
- Chưa có retention/purge/anonymization.

## Những phần đã triển khai tốt

- Có đủ tám nhóm bảng cốt lõi: source, run, device user, mapping, raw event, policy, summary và adjustment.
- Có phân tách manager endpoint và `/me/*`; self endpoint lấy user từ session.
- Secret Receiver được mã hóa và không trả ngược ra API.
- Basic Auth đã tách username/password.
- Scheduled sync, manual sync, lease theo source và chống run song song đã có.
- Có chống trùng bằng archive hash/ETag và event fingerprint.
- ZIP có giới hạn kích thước, số entry, compression ratio và kiểm tra traversal, symlink, encrypted/nested archive.
- `OriginType` được giữ raw; summary dùng first/last boundary.
- Raw event không bị sửa bởi adjustment.
- Mapping thay đổi có resolve lại event, recompute và audit.
- Adjustment có self-review protection, audit và notification.
- Export giới hạn tối đa 366 ngày.
- Có bốn tab manager và route My Attendance riêng.
- URL Receiver chính xác do người dùng cung cấp được dùng trực tiếp, không tự nối `/download/attendance/latest.zip`.

## Đánh giá 11 tiêu chí nghiệm thu

| Tiêu chí | Trạng thái |
|---|---|
| Sync lại cùng ZIP không tạo trùng | Có khả năng đạt |
| Unmapped không xuất hiện trong self view | Đạt theo implementation |
| Đổi mapping chuyển lịch sử và audit | Khớp phần lớn, nhưng PATCH mapping có lỗi |
| Member không đọc/export member khác | Đạt theo thiết kế API, thiếu integration test |
| `in_progress → incomplete` đúng cutoff | **Chưa đạt trong vận hành thực tế** |
| Hai instance chỉ một instance claim | Có implementation, thiếu concurrency test |
| Adjustment không sửa raw event | Đạt theo implementation |
| Manager UI/My Attendance đúng prototype | Khớp một phần |
| ZIP nguy hiểm bị reject và cleanup | Bảo vệ tốt, nhưng không dùng staging workflow như tài liệu |
| Ingest fixture 6.878 rows | Chưa có fixture/integration test chứng minh |
| Hiện cảnh báo source data cũ | Backend có warning, UI chưa hiện |

## Phạm vi kiểm thử hiện tại

Test hiện tại chủ yếu là tám unit test về CSV, URL, archive cơ bản và thuật toán first/last. Chưa có integration test cho:

- Authorization và IDOR.
- Mapping lịch sử từ user A sang user B.
- Lease khi chạy nhiều API instance.
- Tính bất biến của raw event sau adjustment.
- Fixture thực tế gồm 6.878 rows.
- Hiển thị cảnh báo dữ liệu nguồn cũ.
- Archive symlink, encrypted hoặc vượt quota.

Xem [`attendance.test.ts`](../tests/api/attendance/attendance.test.ts).

## Kết luận

Nền móng domain và các cơ chế bảo mật chính đã có, nhưng mức độ hiện tại là **MVP đang hoàn thiện**, chưa phải **khớp 100%**.

Các blocker lớn nhất gồm:

1. Lifecycle trạng thái theo cutoff.
2. Policy effective-date và backfill.
3. Lỗi contract của API PATCH mapping.
4. Trạng thái absent trước cutoff.
5. Thiếu integration test cho các tiêu chí nghiệm thu quan trọng.
