# Hướng dẫn sử dụng Time Log Monitoring dành cho Owner và Admin

> Cập nhật: 12/08/2026
>
> Đối tượng sử dụng: Workspace Owner và Workspace Admin

## 1. Time Log Monitoring là gì?

Time Log Monitoring giúp Owner/Admin kiểm tra việc log time của các thành viên trong workspace theo một chính sách chung, bao gồm:

- Số phút cần log trong mỗi ngày làm việc.
- Thành viên đã log đủ, log thiếu, chưa log hoặc log vượt ngưỡng.
- Các time entry bất thường như entry quá dài, log sau hạn hoặc log vào ngày không làm việc.
- Danh sách thành viên được loại khỏi quá trình kiểm tra bằng Ignore list.

Tính năng này chỉ đánh giá dữ liệu time entry mà người dùng chủ động nhập trên Kaneo. Tính năng không theo dõi bàn phím, chuột, thời gian online hoặc hoạt động trên máy tính.

## 2. Điều kiện sử dụng và phân quyền

### 2.1. Bật feature flag

Người vận hành hệ thống cần cấu hình biến môi trường sau cho Kaneo API:

```env
ENABLE_TIME_LOG_MONITORING=true
```

Sau khi thay đổi `.env`, cần khởi động lại ứng dụng/API để cấu hình có hiệu lực.

Nếu menu **Time Log Monitoring** không xuất hiện, hãy kiểm tra feature flag trên hoặc liên hệ người quản trị hệ thống.

### 2.2. Quyền của Owner và Admin

| Thao tác | Owner | Admin |
|---|---:|---:|
| Xem dashboard toàn workspace | Có | Có |
| Tạo và quản lý policy | Có | Có |
| Chạy Recompute | Có | Có |
| Thêm member vào Ignore list | Có | Có |
| Ignore Owner/Admin | Có | Không |
| Remove khỏi Ignore list | Có | Có, trong phạm vi được phép quản lý |

Admin chỉ có thể đưa các user có role `member` khác chính mình vào Ignore list. Owner có thể quản lý mọi role trong workspace.

## 3. Thiết lập lần đầu

Thực hiện theo thứ tự sau:

1. Mở **Workspace Settings**.
2. Chọn **Time Log Monitoring**.
3. Kiểm tra và nhập các trường trong phần **Policy**.
4. Chọn các ngày làm việc trong **Working days**.
5. Bật công tắc policy.
6. Nhấn **Save policy**.
7. Mở màn **Time Log Monitoring** của workspace.
8. Chọn khoảng thời gian cần kiểm tra và nhấn **Recompute** nếu chưa có kết quả.

Policy đầu tiên có thể bắt đầu từ ngày hiện tại hoặc một ngày trong tương lai. Không thể tạo policy có ngày hiệu lực trong quá khứ.

## 4. Cấu hình Policy

### 4.1. Ý nghĩa các trường

| Trường trên UI | Ý nghĩa | Ví dụ |
|---|---|---|
| **Policy name** | Tên giúp nhận biết policy hoặc phiên bản quy định đang áp dụng. | `Standard work week` |
| **Timezone** | Múi giờ dùng để xác định ngày làm việc và deadline. Phải là timezone IANA. | `Asia/Ho_Chi_Minh` |
| **Required minutes per day** | Tổng số phút cần log trong một ngày làm việc. | `480` = 8 giờ |
| **Allowed variance** | Mức thiếu hụt vẫn được xem là hoàn thành. | Required `480`, variance `15`: log từ `465` phút được xem là Complete |
| **Over-logged threshold** | Số phút vượt quá yêu cầu trước khi ngày được đánh dấu Over logged. | Required `480`, threshold `120`: trên `600` phút là Over logged |
| **Maximum single entry** | Thời lượng tối đa hợp lý của một time entry. Entry dài hơn giá trị này vẫn được tính nhưng nhận cảnh báo **Long time entry**. | `720` phút = 12 giờ |
| **Submission deadline** | Giờ chốt log time sau số ngày grace. | `10:00` |
| **Grace working days** | Số ngày làm việc được phép chờ trước khi xác định Missing/Under logged. Chỉ đếm những ngày được chọn trong Working days. | `1`: time log của thứ Hai có deadline vào 10:00 thứ Ba nếu thứ Ba là ngày làm việc |
| **Effective from** | Ngày policy bắt đầu có hiệu lực. Không được nhỏ hơn ngày hiện tại khi tạo hoặc cập nhật policy tương lai. | `12/08/2026` |
| **Allow self view** | Cho phép member xem compliance của chính họ trong **My Time Logs**. | Bật/Tắt |
| **Working days** | Những ngày được tính là ngày làm việc và có expected time. | Mon–Fri |

### 4.2. Ví dụ cách tính

Giả sử policy có:

- Required minutes per day: `480`.
- Allowed variance: `15`.
- Over-logged threshold: `120`.
- Grace working days: `1`.
- Submission deadline: `10:00`.

Kết quả:

| Logged time | Trạng thái sau deadline |
|---:|---|
| `0` phút | Missing |
| `1–464` phút | Under logged |
| `465–600` phút | Complete |
| Trên `600` phút | Over logged |

Trước deadline, ngày chưa đủ time sẽ ở trạng thái **Not due**, chưa bị đánh dấu Missing hoặc Under logged.

## 5. Quản lý phiên bản Policy

### 5.1. Policy đang có hiệu lực

Policy hiện tại được hiển thị ở chế độ chỉ đọc. Hệ thống không cho sửa trực tiếp policy đã có hiệu lực vì việc đó có thể làm thay đổi cách hiểu dữ liệu lịch sử.

Để thay đổi quy định:

1. Nhấn **Create new version**.
2. Chỉnh các giá trị cần thay đổi.
3. Chọn **Effective from** từ ngày hiện tại hoặc tương lai. Mặc định UI đề xuất ngày kế tiếp.
4. Nhấn **Save policy**.

### 5.2. Policy tương lai chưa có hiệu lực

Nếu đã có scheduled policy nhưng chưa đến ngày hiệu lực, Owner/Admin có thể chỉnh trực tiếp policy đó và nhấn **Update scheduled policy**.

Không cần tạo thêm version nếu chỉ đang sửa một policy tương lai chưa có kết quả compliance.

### 5.3. Các lưu ý quan trọng

- Không thể đặt **Effective from** trong quá khứ.
- Khi policy mới có hiệu lực, policy trước đó tự kết thúc trước ngày bắt đầu của policy mới.
- Mỗi ngày được đánh giá theo policy có hiệu lực tại ngày đó.
- Tắt công tắc policy trong một version sẽ làm các ngày thuộc version đó không được đánh giá.

## 6. Sử dụng màn Time-log compliance

Mở workspace và chọn **Time Log Monitoring**.

### 6.1. Chọn khoảng thời gian

Các lựa chọn hiện có:

- **Today**: ngày hiện tại.
- **This week**: tuần hiện tại.
- **This month**: tháng hiện tại.
- **Custom**: tự chọn ngày bắt đầu và ngày kết thúc.

Khoảng Custom dùng định dạng ngày của trình duyệt. Một lần Recompute hỗ trợ tối đa 31 ngày.

### 6.2. Tìm kiếm và lọc

Owner/Admin có thể:

- Tìm theo tên Kaneo hoặc email.
- Lọc theo status.
- Lọc theo team.

Khi lọc theo status, số liệu và danh sách member phản ánh các ngày phù hợp với status đã chọn trong khoảng thời gian hiện tại.

### 6.3. Đọc các thẻ tổng quan

| Thẻ | Ý nghĩa |
|---|---|
| **Monitored members** | Số member có kết quả compliance trong khoảng đang xem. |
| **Missing days** | Tổng số ngày đã qua deadline nhưng chưa có time log. |
| **Under logged** | Tổng số ngày đã qua deadline và log thiếu quá mức variance. |
| **Complete days** | Tổng số ngày đạt yêu cầu. |
| **Over logged** | Tổng số ngày log vượt expected và over-logged threshold. |
| **Ignored members** | Số user thuộc Ignore list có hiệu lực giao với khoảng đang xem. |

### 6.4. Đọc bảng Member

Mỗi dòng hiển thị tên Kaneo, email và các số liệu:

| Cột | Ý nghĩa |
|---|---|
| **Logged / expected** | Tổng số phút/giờ đã log so với tổng yêu cầu. |
| **Gap** | Số thời gian còn thiếu. Gap bằng `0` nếu đã đạt hoặc vượt yêu cầu. |
| **Missing** | Số ngày Missing. |
| **Under** | Số ngày Under logged. |
| **Anomalies** | Số ngày có ít nhất một anomaly flag. |

Nhấn vào một member để mở chi tiết theo ngày. Ngày được hiển thị theo định dạng `DD/MM/YYYY`, kèm:

- Logged time / expected time.
- Số lượng time entry.
- Status của ngày.
- Các anomaly flag.
- Danh sách task và thời lượng đã log.

## 7. Ý nghĩa các trạng thái

| Status | Ý nghĩa |
|---|---|
| **Not due** | Chưa đến deadline; user vẫn còn thời gian bổ sung time log. |
| **Missing** | Đã qua deadline và chưa log phút nào cho ngày làm việc. |
| **Under logged** | Đã qua deadline, có log time nhưng còn thiếu quá Allowed variance. |
| **Complete** | Đã đạt mức yêu cầu sau khi áp dụng Allowed variance. |
| **Over logged** | Log vượt Required minutes per day cộng Over-logged threshold. |
| **Non-working day** | Ngày không nằm trong Working days, expected time bằng 0. |

Ngày Missing không bị khóa. User vẫn có thể log time cho ngày đó; hệ thống sẽ tính lại và có thể đổi status thành Under logged, Complete hoặc Over logged.

## 8. Ý nghĩa các cảnh báo Anomaly

Anomaly tồn tại song song với status. Ví dụ một ngày có thể vừa **Complete** vừa có cảnh báo **Late submission**.

| Badge trên UI | Ý nghĩa |
|---|---|
| **Late submission** | Time entry cuối cùng được tạo sau submission deadline. |
| **Long time entry** | Một entry dài hơn Maximum single entry. |
| **Invalid duration** | Entry có duration bằng 0 hoặc không hợp lệ. Entry này không được cộng vào logged time. |
| **Invalid time range** | End time nhỏ hơn start time. Entry này không được cộng vào logged time. |
| **Future-dated entry** | Start time nằm trong tương lai. Entry này không được cộng vào logged time. |
| **Cross-midnight entry** | Entry bắt đầu và kết thúc ở hai ngày khác nhau theo timezone của policy. |
| **Logged on non-working day** | Có time entry trong ngày không được cấu hình là Working day. |

## 9. Recompute dữ liệu Compliance

### 9.1. Khi nào cần Recompute?

Sử dụng **Recompute** khi:

- Vừa tạo policy hoặc thay đổi scheduled policy và muốn kiểm tra lại kết quả.
- User vừa bổ sung/chỉnh sửa time log nhưng dashboard chưa cập nhật.
- Muốn tính lại một ngày hoặc một khoảng thời gian cụ thể.
- Vừa remove user khỏi Ignore list và muốn xác nhận dữ liệu đã được phục hồi.

### 9.2. Cách Recompute

1. Chọn **Today**, **This week**, **This month** hoặc **Custom**.
2. Nếu dùng Custom, chọn From và To; khoảng tối đa là 31 ngày.
3. Nhấn **Recompute** ở góc trên bên phải.
4. Khi thấy thông báo `Compliance recompute has been queued`, yêu cầu đã được đưa vào hàng đợi.
5. Chờ xử lý hoàn tất rồi tải lại hoặc mở lại khoảng thời gian cần xem nếu dữ liệu chưa đổi ngay.

Recompute là thao tác idempotent: chạy lại cùng một khoảng thời gian không tạo thêm time log và không làm tăng số phút ngoài dữ liệu gốc.

## 10. Quản lý Ignore list

### 10.1. Ignore list dùng để làm gì?

Dùng Ignore list cho những user không thuộc diện chấm time trong một khoảng thời gian, ví dụ:

- Contractor dùng hệ thống ghi nhận thời gian khác.
- Service account.
- Nhân sự nghỉ dài hạn.
- Owner/Admin không thuộc diện chấm công.

User bị ignore:

- Không xuất hiện trong bảng Member và không được tính vào KPI compliance trong thời gian ignore.
- Xuất hiện riêng tại **Excluded from monitoring** với tên Kaneo và email.
- Vẫn có thể tạo, sửa và xem time log của chính họ.
- Không bị xóa raw time entry khỏi task.

### 10.2. Thêm user vào Ignore list

1. Mở **Workspace Settings → Time Log Monitoring**.
2. Tại phần **Ignore list**, nhấn **Add member**.
3. Chọn member. Dropdown hiển thị tên Kaneo và email.
4. Nhập **Reason** nếu cần; trường này là optional.
5. Chọn **Effective from**.
6. Nhấn **Add to ignore list**.

Không thể tạo hai khoảng ignore bị chồng lấn cho cùng một user.

### 10.3. Remove user khỏi Ignore list

1. Tìm user trong bảng Ignore list.
2. Nhấn **Remove**.
3. Kiểm tra tên và email trong hộp thoại xác nhận.
4. Nhấn **Remove** lần nữa để xác nhận.

Sau khi remove:

- Bản ghi được xóa khỏi Ignore list.
- User quay lại diện theo dõi.
- Compliance trong khoảng từng bị ignore được tính lại từ raw time entry hiện có.
- Ignore list và dashboard Monitoring được làm mới.

Thao tác add/remove ignore được ghi nhận trong Audit Log.

## 11. Quy trình kiểm tra hằng ngày đề xuất

1. Mở **Time Log Monitoring** và chọn **Today** hoặc **This week**.
2. Xem các thẻ Missing days và Under logged.
3. Lọc lần lượt theo **Missing** và **Under logged**.
4. Nhấn vào member để xem ngày và task cụ thể.
5. Kiểm tra anomaly, đặc biệt là **Late submission** và **Long time entry**.
6. Đối chiếu **Excluded from monitoring** để chắc chắn không bỏ sót user đang được miễn kiểm tra.
7. Chạy **Recompute** nếu time log vừa được cập nhật nhưng kết quả chưa phản ánh.

## 12. Xử lý sự cố thường gặp

### Không thấy menu Time Log Monitoring

- Kiểm tra `ENABLE_TIME_LOG_MONITORING=true`.
- Khởi động lại API/app sau khi sửa `.env`.
- Xác nhận tài khoản hiện tại có role Owner hoặc Admin.

### Hiển thị “Monitoring policy is not configured”

Workspace chưa có policy. Vào **Workspace Settings → Time Log Monitoring**, tạo policy đầu tiên và bật policy.

### Đã sửa policy nhưng dữ liệu không thay đổi

- Kiểm tra Effective from của version mới.
- Policy tương lai chỉ có hiệu lực từ ngày đã chọn.
- Chọn đúng khoảng thời gian rồi nhấn **Recompute**.

### Ngày hiện là Not due thay vì Missing

Ngày đó chưa qua deadline được tính từ:

- Working days.
- Grace working days.
- Submission deadline.
- Timezone của policy.

### User đã log bổ sung nhưng ngày vẫn Missing

- Kiểm tra time entry có thuộc đúng workspace, task và ngày cần đánh giá không.
- Kiểm tra entry có Invalid duration, Invalid time range hoặc Future-dated entry không.
- Chạy Recompute cho đúng ngày.

### Không thấy user trong bảng Member

- Kiểm tra user có nằm trong Ignore list hay không.
- Kiểm tra mục **Excluded from monitoring**.
- Kiểm tra bộ lọc status, team, khoảng thời gian và ô tìm kiếm.
- User mới tham gia workspace bắt đầu được đánh giá từ ngày local kế tiếp sau ngày tham gia.

### Nút Add to ignore list chưa được bật

Phải chọn một member. Reason là optional nên có thể để trống.

### Không thể ignore một Owner/Admin

Chỉ Owner có quyền ignore Owner hoặc Admin. Workspace Admin chỉ được quản lý user có role member khác chính mình.

## 13. Khuyến nghị vận hành

- Chốt timezone trước khi tạo policy đầu tiên.
- Đặt tên version policy dễ truy vết, ví dụ `Standard policy - Aug 2026`.
- Không đặt Allowed variance hoặc Over-logged threshold quá lớn đến mức che mất sai lệch cần kiểm tra.
- Dùng Reason trong Ignore list dù không bắt buộc để Owner/Admin khác hiểu lý do miễn kiểm tra.
- Chọn Effective from cẩn thận trước khi lưu policy version.
- Chỉ Recompute đúng khoảng cần thiết; giới hạn mỗi lần là 31 ngày.
- Kiểm tra Audit Log khi cần xác định ai đã thay đổi policy hoặc Ignore list.

## 14. Tóm tắt nhanh

- **Cấu hình:** Workspace Settings → Time Log Monitoring.
- **Theo dõi:** Workspace → Time Log Monitoring.
- **Thiếu time:** lọc Missing hoặc Under logged.
- **Xem chi tiết:** nhấn vào dòng member.
- **Tính lại:** chọn period rồi nhấn Recompute.
- **Miễn kiểm tra:** Add member vào Ignore list.
- **Theo dõi lại:** Remove member khỏi Ignore list.
- **Member tự xem:** bật Allow self view.
