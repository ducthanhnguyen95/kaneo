# Đặc tả Kỹ thuật: Khắc phục Lỗi Múi giờ (TimeZone Bug) cho due_date và start_date (Phương án B)

Tài liệu này đặc tả phương pháp khắc phục lỗi lệch ngày (múi giờ) của trường `due_date` và `start_date` trong thông báo Slack bằng cách sử dụng **Phương án B** (Giữ nguyên cấu trúc database, thực hiện convert timezone về múi giờ chuẩn `Asia/Ho_Chi_Minh` khi định dạng ngày trong thông báo).

---

## 1. Nguyên nhân Gây lỗi (Root Cause)

1. **Lưu trữ dạng Timestamp**:
   - Trường `start_date` và `due_date` được lưu trữ dưới dạng `timestamp without time zone` trong PostgreSQL.
   - Khi Frontend (UTC+7) gửi chuỗi ISO UTC (ví dụ: `"2026-06-18T17:00:00.000Z"` cho ngày `2026-06-19`), database lưu trữ giá trị thô `"2026-06-18 17:00:00"`.

2. **Định dạng theo múi giờ máy chủ**:
   - Khi truy vấn, Node.js parse chuỗi này thành đối tượng Date.
   - Khi gửi sự kiện qua webhook, trường này được serialize thành `"2026-06-18T17:00:00.000Z"`.
   - Tại máy chủ Slack Integration hoặc các hàm xử lý log thay đổi của API (chạy ở múi giờ UTC), code sử dụng `new Date(date).toLocaleDateString("vi-VN")` mà không chỉ định múi giờ.
   - Do đó, máy chủ định dạng theo múi giờ UTC của nó, in ra ngày `18/06/2026` thay vì ngày gốc đúng là `19/06/2026` (lệch 1 ngày).

---

## 2. Giải pháp Thực hiện (Phương án B)

Chúng ta sẽ giữ nguyên kiểu dữ liệu của cơ sở dữ liệu và mã nguồn ở các tầng khác để đảm bảo tính ổn định tối đa và không cần chạy migrations. Lỗi hiển thị ngày sẽ được khắc phục triệt để bằng cách chỉ định rõ múi giờ `Asia/Ho_Chi_Minh` khi định dạng ngày tại các phần sinh thông báo.

### 2.1. Cấu hình định dạng ngày chuẩn múi giờ `Asia/Ho_Chi_Minh`
Mọi nơi định dạng ngày hiển thị cho thông báo Slack sẽ được chỉ định thêm tùy chọn `{ timeZone: "Asia/Ho_Chi_Minh" }` trong `toLocaleDateString`.

---

## 3. Các File Cần Cập Nhật

### 1. Slack Integration Webhook (`apps/slack-integration/src/controllers/webhook.ts`)
- **Mục tiêu**: Đảm bảo ngày hạn chót trong tin nhắn nhắc nhở (`task.due_date_reminder`) hiển thị đúng theo múi giờ Việt Nam.
- **Thay đổi**:
  ```typescript
  // Trước:
  const formattedDueDate = due_date
    ? new Date(due_date).toLocaleDateString("vi-VN")
    : "chưa xác định";

  // Sau:
  const formattedDueDate = due_date
    ? new Date(due_date).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "chưa xác định";
  ```

### 2. API Task Controller (`apps/api/src/task/controllers/update-task.ts`)
- **Mục tiêu**: Định dạng lịch sử thay đổi (audit log / changes) của `startDate` và `dueDate` hiển thị chính xác ngày múi giờ UTC+7 trước khi đẩy sang Slack.
- **Thay đổi**:
  ```typescript
  // Trước:
  const oldStartDate = existingTask.startDate
    ? new Date(existingTask.startDate).toLocaleDateString("vi-VN")
    : "";
  const newStartDate = updatedTask.startDate
    ? new Date(updatedTask.startDate).toLocaleDateString("vi-VN")
    : "";
  ...
  const oldDueDate = existingTask.dueDate
    ? new Date(existingTask.dueDate).toLocaleDateString("vi-VN")
    : "";
  const newDueDate = updatedTask.dueDate
    ? new Date(updatedTask.dueDate).toLocaleDateString("vi-VN")
    : "";

  // Sau:
  const oldStartDate = existingTask.startDate
    ? new Date(existingTask.startDate).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "";
  const newStartDate = updatedTask.startDate
    ? new Date(updatedTask.startDate).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "";
  ...
  const oldDueDate = existingTask.dueDate
    ? new Date(existingTask.dueDate).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "";
  const newDueDate = updatedTask.dueDate
    ? new Date(updatedTask.dueDate).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "";
  ```

### 3. API Notification Event Listener (`apps/api/src/notification/index.ts`)
- **Mục tiêu**: Gom và gửi thông báo khi thay đổi hạn chót qua event `task.due_date_changed` đúng múi giờ.
- **Thay đổi**:
  ```typescript
  // Trước:
  const oldVal = data.oldDueDate
    ? new Date(data.oldDueDate).toLocaleDateString("vi-VN")
    : "";
  const newVal = data.newDueDate
    ? new Date(data.newDueDate).toLocaleDateString("vi-VN")
    : "";

  // Sau:
  const oldVal = data.oldDueDate
    ? new Date(data.oldDueDate).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "";
  const newVal = data.newDueDate
    ? new Date(data.newDueDate).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
    : "";
  ```

---

## 4. Xác Minh và Kiểm Thử

Sau khi cập nhật code:
1. Chạy API Backend và Slack Integration cục bộ.
2. Cập nhật `start_date` hoặc `due_date` của task trên giao diện Web.
3. Kiểm tra thông báo thay đổi gửi qua Slack (ví dụ: `Due Date: 18/06/2026 -> 19/06/2026` thay vì hiển thị ngày lệch).
4. Xác nhận nhắc nhở hạn chót của Slack Bot gửi đúng ngày đã khai báo.

---

## 5. Khắc phục Lỗi Định dạng Thông báo Slack khi cập nhật Task (Mô tả & File đính kèm)

### 5.1. Nguyên nhân Gây lỗi (Root Cause)

1. **Trùng lặp sự kiện**: Khi người dùng tải lên một tệp tin/hình ảnh trong phần Mô tả (Description), endpoint `/finalize` của S3 sẽ phát đi sự kiện `task.updated` với trường `attachments` chứa tên của tệp vừa được lưu. Sau đó, thao tác cập nhật mô tả tiếp tục phát đi sự kiện `task.description_changed`. Hai sự kiện này đẩy vào hàng đợi khiến thông báo Slack bị chia nhỏ hoặc ghi đè, hiển thị không đúng ngữ cảnh thay đổi tệp tin.
2. **Nội dung Description chứa Markdown của tệp**: Cú pháp Markdown của hình ảnh `![alt](url)` hoặc thẻ `<kaneo-attachment ...>` được truyền thẳng sang Slack từ sự kiện `task.description_changed`, khiến dòng `Description` hiển thị rất dài và chứa các mã thô gây mất thẩm mỹ.
3. **Thiếu thông tin tệp cũ**: Khi người dùng thay thế một tệp tin này bằng một tệp tin khác, thông báo Slack chỉ ghi nhận tên tệp mới được thêm mà không hiển thị tệp cũ bị loại bỏ (định dạng mong muốn: `tên_tệp_cũ → tên_tệp_mới`).
4. **Không có liên kết ẩn**: Các tên tệp tin gửi sang Slack chỉ là văn bản thô, người nhận không thể click trực tiếp để xem/tải tệp.

### 5.2. Giải pháp Thực hiện

Chúng sẽ điều chỉnh quy trình xử lý tại tầng API Backend (Notification Service) để đồng bộ hóa và làm sạch thông tin trước khi chuyển tiếp sang Slack Integration:

1. **Bỏ qua sự kiện từ Finalize**: Trong endpoint finalize tải lên tệp của `apps/api/src/task/index.ts`, nếu tệp được tải lên từ phần mô tả (`surface === "description"`), chúng ta sẽ không phát sự kiện `task.updated` riêng lẻ nữa. Mọi thay đổi về tệp sẽ được tính toán gián tiếp thông qua việc so sánh nội dung mô tả trước và sau khi lưu.
2. **Trích xuất và Làm sạch Description**: Trong sự kiện `task.description_changed` (`apps/api/src/notification/index.ts`), ta tiến hành:
   - Sử dụng Regex để quét tất cả Asset ID từ mô tả cũ và mới (các ID có định dạng `/api/asset/<id>`).
   - Xóa bỏ toàn bộ cú pháp hình ảnh Markdown `![alt](url)` và các thẻ `<kaneo-attachment ...>` khỏi chuỗi mô tả của cả hai phiên bản để giữ lại nội dung văn bản thuần túy.
   - Chỉ cập nhật buffer `description` nếu nội dung văn bản thuần túy thực sự thay đổi.
3. **Tính toán và Định dạng Attachments**:
   - So sánh danh sách Asset ID cũ và mới để xác định xem tệp đính kèm có thay đổi hay không (bao gồm cả số lượng và thứ tự tệp).
   - Truy vấn thông tin tên tệp (`filename`) từ cơ sở dữ liệu `assetTable` cho tất cả các Asset ID hiện diện ở cả mô tả cũ và mới.
   - Xây dựng liên kết ẩn dạng Slack Hyperlink `<url|tên_tệp>` dựa trên biến môi trường `KANEO_API_URL`.
   - Cập nhật toàn bộ danh sách tệp đính kèm cũ và mới vào buffer `attachments` (ví dụ: `<url_cũ|tên_cũ> → <url_mới|tên_mới_1>, <url_mới|tên_mới_2>`). Việc lưu trữ toàn bộ danh sách giúp khắc phục triệt để lỗi mất dữ liệu khi người dùng thêm/bớt nhiều tệp cùng lúc trong một phiên chỉnh sửa.

---

## 6. Khắc phục Lỗi Định dạng File đính kèm trong Bình luận (Comments/Mentions) gửi sang Slack

### 6.1. Nguyên nhân Gây lỗi (Root Cause)

1. **Hiển thị thô cú pháp tệp/hình ảnh**: Khi một người dùng tạo bình luận (hoặc nhắc tên đồng nghiệp) kèm theo hình ảnh hoặc tệp đính kèm, nội dung thông báo Slack chứa cú pháp Markdown nguyên bản của hình ảnh `![alt](url)` hoặc thẻ `<kaneo-attachment ...>`. Điều này hiển thị đường dẫn thô dài dòng, gây rối mắt cho người xem trong các kênh hoặc tin nhắn trực tiếp.

### 6.2. Giải pháp Thực hiện

Chúng ta sẽ tinh chỉnh logic định dạng nội dung bình luận tại máy chủ Slack Integration (`apps/slack-integration/src/controllers/webhook.ts`):

1. **Phân tích và Trích xuất liên kết tệp**: Trong hàm định dạng bình luận (`formatCommentMentions`), chúng ta bổ sung bước phân tích tất cả các cú pháp hình ảnh Markdown `![alt](url)` và thẻ `<kaneo-attachment ...>` có URL thuộc định dạng `/api/asset/<id>`.
2. **Truy vấn cơ sở dữ liệu để lấy tên tệp chính xác**: Sử dụng kết nối PostgreSQL (`pool`) của Slack Integration để tìm kiếm thông tin tệp tin (`filename`) dựa trên Asset ID trích xuất được từ bảng `"asset"`.
3. **Định dạng lại thành Slack Link**: Thay thế toàn bộ thẻ thô bằng Slack Hyperlink dạng `<url|tên_tệp>`. Nhờ đó, tin nhắn gửi đi sẽ cực kỳ sạch đẹp (chỉ hiển thị tên file có màu xanh liên kết) và người dùng có thể nhấp chuột trực tiếp vào đó để mở tệp.



---

## 7. Khắc phục Lỗi Hiển thị Markdown URL truyền trực tiếp trong Slack (Description & Comments)

### 7.1. Nguyên nhân Gây lỗi (Root Cause)

1. **Editor định dạng URL thành Markdown Link**: Khi người dùng nhập trực tiếp một đường dẫn URL (ví dụ: link Google Sheets) vào phần Mô tả (Description) hoặc Bình luận (Comment), trình soạn thảo (Editor) ở frontend tự động chuyển đổi nó thành định dạng Markdown Link dạng `[URL](URL)`.
2. **Slack không hỗ trợ định dạng Markdown Link**: Slack không hỗ trợ định dạng markdown `[text](url)` thông thường. Khi nhận được chuỗi `[URL](URL)`, Slack sẽ hiển thị thô toàn bộ chuỗi này trên khung chat.
3. **Hiện tượng tự động xuống dòng và bóc tách**: Vì URL thường rất dài và không chứa khoảng trắng, Slack coi chuỗi `[URL](URL)` là một từ dài. Do đó, khi hiển thị trên màn hình chat hẹp, Slack sẽ tự động ngắt dòng và bóc tách phần `[URL]` (hiển thị dạng text) và `(URL)` (hiển thị dạng link click được) thành các dòng khác nhau, khiến người dùng hiểu nhầm rằng hệ thống tự động bóc tách link ra như file đính kèm.

### 7.2. Giải pháp Thực hiện

Chúng ta sẽ bổ sung một hàm chuyển đổi định dạng markdown links sang định dạng Slack chuẩn (`convertMarkdownLinksToSlack`) tại máy chủ Slack Integration (`apps/slack-integration/src/controllers/webhook.ts`):

1. **Nhận diện Markdown Link**: Sử dụng biểu thức chính quy (Regex) `(?<!\!)\[([^\]]+)\]\((https?:\/\/[^\s]+)\)` để quét toàn bộ văn bản và tìm các link dạng `[text](url)` (đồng thời loại trừ hình ảnh `![alt](url)`).
2. **Xử lý URL truyền trực tiếp và dấu ngoặc cân bằng**:
   - Để tránh làm mất dấu ngoặc đóng `)` khi URL chứa dấu ngoặc (như link Wikipedia hoặc tham số URL lồng nhau), ta thực hiện duyệt kiểm tra và cắt bỏ dấu ngoặc đóng dư thừa ở cuối URL bằng cách so sánh số lượng ngoặc đóng và ngoặc mở.
   - Nếu phần hiển thị `text` trùng khớp với `url`, hoặc nếu phần hiển thị `text` bắt đầu bằng `http://` hoặc `https://` (tức là người dùng dán link thô trực tiếp), ta sẽ chuyển đổi nó về dạng **URL thô (Raw URL)** mà không có dấu ngoặc vuông/tròn bao quanh. Slack sẽ tự động nhận diện và hiển thị link click được trên cùng một dòng cùng với văn bản gốc.
   - Nếu phần hiển thị `text` là một mô tả tùy chỉnh (ví dụ: `[Google](https://google.com)`), ta sẽ chuyển đổi sang định dạng Slack chuẩn dạng `<url|text>`.
3. **Áp dụng**: Hàm helper này sẽ được áp dụng cho cả nội dung mô tả của task trong sự kiện cập nhật (`task.updated`) và nội dung bình luận (`task.comment_created`).
