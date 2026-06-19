# Kế Hoạch Triển Khai Chi Tiết: Hệ Thống Thông Báo Slack & Link Preview

Tài liệu này đặc tả chi tiết danh sách nhiệm vụ (tasks) cần thực hiện và logic lập trình tương ứng để tích hợp hệ thống thông báo qua Slack và tính năng Link Preview cho nền tảng Kaneo.

---

## TÓM TẮT THỨ TỰ THỰC HIỆN CÁC TASK

1. **[TASK-01] Database Schema & Migration** (Backend)
2. **[TASK-02] Creator Default Roles Logic** (Backend)
3. **[TASK-03] APIs Follow/Unfollow & Task Details Query** (Backend)
4. **[TASK-04] Event Subscribers & Webhook Client Payload** (Backend)
5. **[TASK-05] Daily Sweeps & Báo cáo Daily Digest (Cron Schedulers)** (Backend)
6. **[TASK-06] Webhook DM Handler & Tránh Tự Tương Tác** (Middleware)
7. **[TASK-07] Link Preview (Link Unfurling) & Kiểm tra Quyền** (Middleware)
8. **[TASK-08] Giao diện Sidebar Properties & Nút Theo Dõi** (Frontend)
9. **[TASK-09] Ô Nhập Bình Luận `@mention` & Cấu trúc XML** (Frontend)
10. **[TASK-10] Kiểm thử Tích hợp & Kiểm chứng End-to-End** (Verification)

---

## CHI TIẾT LOGIC THỰC HIỆN TỪNG TASK

### 1. Database Schema & Migration [TASK-01]
- **Mục tiêu**: Hỗ trợ lưu trữ thông tin Reporter và danh sách Followers của từng ticket trong cơ sở dữ liệu PostgreSQL.
- **Các file cần thay đổi**:
  - `apps/api/src/database/schema.ts`
  - `apps/api/src/database/relations.ts`
- **Logic thực hiện**:
  1. Trong [schema.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/database/schema.ts):
     - Thêm cột `reporterId` vào `taskTable` dạng `text("reporter_id").references(() => userTable.id, { onDelete: "set null", onUpdate: "cascade" })`.
     - Tạo bảng `taskFollowerTable` lưu trữ danh sách followers:
       ```typescript
       export const taskFollowerTable = pgTable(
         "task_follower",
         {
           taskId: text("task_id")
             .notNull()
             .references(() => taskTable.id, { onDelete: "cascade", onUpdate: "cascade" }),
           userId: text("user_id")
             .notNull()
             .references(() => userTable.id, { onDelete: "cascade", onUpdate: "cascade" }),
           createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
         },
         (table) => [
           primaryKey({ columns: [table.taskId, table.userId] }),
           index("task_follower_taskId_idx").on(table.taskId),
           index("task_follower_userId_idx").on(table.userId),
         ],
       );
       ```
  2. Trong [relations.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/database/relations.ts):
     - Đăng ký `taskTableRelations` có `reporter: one(userTable, ...)` và `followers: many(taskFollowerTable)`.
     - Đăng ký `taskFollowerTableRelations` liên kết hai chiều ngược lại cho `task` và `user`.
  3. Chạy `pnpm --filter @kaneo/api db:generate` để tạo file migration SQL trong thư mục `apps/api/drizzle/` (đã tạo thành công file [0038_peaceful_the_spike.sql](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/drizzle/0038_peaceful_the_spike.sql)).

---

### 2. Creator Default Roles Logic [TASK-02]
- **Mục tiêu**: Thực hiện BR-01 và BR-03 khi khởi tạo ticket mới hoặc import hàng loạt.
- **Các file cần thay đổi**:
  - `apps/api/src/task/controllers/create-task.ts`
  - `apps/api/src/task/controllers/import-tasks.ts`
- **Logic thực hiện**:
  1. Trong `createTask`:
     - Nhận `currentUserId` từ context và truyền vào trường `reporterId` khi chạy query `insert` vào `taskTable`.
     - Sau khi lưu thành công, gọi `db.insert(taskFollowerTable).values({ taskId: createdTask.id, userId: currentUserId })` để tự động cho người tạo theo dõi task.
     - **Ràng buộc Sub-task (BR-03)**: Thiết lập không sao chép hay thừa kế mảng followers của task cha. Mặc định chỉ chèn bản ghi follower của chính người tạo sub-task vào bảng `task_follower`.
  2. Trong `importTasks`:
     - Gán `reporterId` cho từng task import bằng `currentUserId`.
     - Chèn bản ghi tự động theo dõi tương ứng vào `taskFollowerTable` cho người thực hiện import.

---

### 3. APIs Follow/Unfollow, Flush Notifications & Task Details Query [TASK-03]
- **Mục tiêu**: Cho phép người dùng tham gia hoặc rời danh sách theo dõi (BR-02), flush thông báo từ buffer khi đóng Sidebar, đồng thời bổ sung thông tin trong API trả về.
- **Các file cần thay đổi**:
  - `apps/api/src/task/index.ts` (Đăng ký routes)
  - `apps/api/src/task/controllers/get-task.ts` (API chi tiết task)
  - `apps/api/src/schemas.ts` (Kiểu dữ liệu Valibot của Task)
- **Logic thực hiện**:
  1. Thêm các endpoints dạng `POST` được bảo mật bằng workspace/task middleware:
     - `POST /api/task/:id/follow`: Chèn bản ghi `(taskId, currentUserId)` vào `taskFollowerTable`. Sử dụng `onConflictDoNothing` để tránh lỗi trùng lặp.
     - `POST /api/task/:id/unfollow`: Xóa bản ghi `(taskId, currentUserId)` trong `taskFollowerTable`.
     - `POST /api/task/:id/flush-notifications`: Gọi hàm `flushTaskUpdateBuffer(id)` (được export từ notification service) để gửi ngay thông báo Slack về các thay đổi tích lũy của task đó và hủy bỏ timeout.
  2. Trong `getTask` ([get-task.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/task/controllers/get-task.ts)):
     - Cập nhật câu lệnh select và join để trả về thêm `reporterId`.
     - Thực hiện query lấy thông tin User của `reporter`.
     - Thực hiện query lấy danh sách thành viên đang theo dõi từ bảng `task_follower` join `userTable` để trả về mảng `followers` có dạng `[{ id, name, email, image }]`.
  3. Cập nhật `taskSchema` trong `apps/api/src/schemas.ts` để định nghĩa kiểu trả về chính xác cho OpenAPI, bao gồm: `reporterId`, `reporter`, và `followers`.

---

### 4. Event Subscribers & Webhook Client Payload [TASK-04]
- **Mục tiêu**: Tạo payload webhook đầy đủ thông tin gửi từ Kaneo API sang Slack bot middleware, bao gồm cả sự kiện cập nhật thông tin ticket.
- **Các file cần thay đổi**:
  - `apps/api/src/utils/task-bot-client.ts`
  - `apps/api/src/notification/index.ts`
- **Logic thực hiện**:
  1. Trong [task-bot-client.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/utils/task-bot-client.ts):
     - Mở rộng hàm `sendToTaskBot` để query thêm các thông tin từ database:
       - Danh sách email của toàn bộ followers thuộc task hiện tại:
         ```typescript
         const followers = await db
           .select({ email: userTable.email })
           .from(taskFollowerTable)
           .innerJoin(userTable, eq(taskFollowerTable.userId, userTable.id))
           .where(eq(taskFollowerTable.taskId, taskData.id));
         const followersEmails = followers.map(f => f.email);
         ```
       - Tìm email của người vừa thực hiện hành động (`actor_email`) thông qua ID lấy từ `eventContext.getStore()?.initiatorId` hoặc parameter truyền vào.
     - Đóng gói thông tin và gửi yêu cầu POST đến `TASK_BOT_URL`.
  2. Trong `apps/api/src/notification/index.ts`:
     - Lắng nghe các sự kiện:
       - `task.assignee_changed` (khi gán việc - Use Case 6.3) & `task.status_changed` (khi đổi trạng thái - Use Case 6.4): Thay vì gửi thông báo ngay lập tức, các thay đổi này sẽ được đưa vào bộ đệm `taskUpdateBuffers` (Map) tương tự như sự kiện cập nhật thông tin chi tiết.
       - `task.comment_created` (khi có bình luận): Phân tích văn bản bình luận tìm thẻ `<mention id="...">` để tách nhóm user được mention, gửi webhook sự kiện `task.comment_created` kèm nội dung bình luận và danh sách thông tin người bị mention (Sự kiện này vẫn được gửi ngay lập tức).
       - `task.updated` (khi ticket được cập nhật thông tin - Use Case 6.10, bao gồm cả Status và Assignee thay đổi): Gom nhóm các thay đổi thông qua bộ đệm `taskUpdateBuffers` (Map). Khi có cập nhật mới (Status, Assignee, Title, Description, Priority, Start/Due Date, Attachments), gộp các thay đổi vào bộ đệm:
         - **Cơ chế so sánh giá trị cũ và mới:** Mỗi khi API update nhỏ lẻ cập nhật DB, controller luôn query bản ghi trước khi update để lấy `oldValue`, sau đó phát event chứa cả `oldValue` và `newValue`. Khi backend subscriber nhận được event:
           - Nếu trường đó chưa có trong buffer: Lưu lại `oldValue` của event làm `oldValue` gốc, và `newValue` làm `newValue`.
           - Nếu trường đó đã có trong buffer: Chỉ cập nhật `newValue` mới nhất. Giữ nguyên `oldValue` gốc.
           - Trước khi so sánh, thực hiện `trim()` loại bỏ khoảng trắng trước và sau ở cả hai giá trị `oldValue` và `newValue`. Nếu `oldValue.trim() === newValue.trim()` (hoặc sau khi trim chúng bằng nhau): Tự động xóa trường đó khỏi buffer (hoặc không lưu vào buffer).
         - **Bỏ hoàn toàn cơ chế tự động gửi bằng Timeout fallback.** Thông báo chỉ được gửi đi sang Slack bot khi Client thực sự gọi API `POST /api/task/:id/flush-notifications` (Khi đóng Sidebar/Modal).
         - Cung cấp hàm export `flushTaskUpdateBuffer(taskId: string): Promise<boolean>` để API endpoint `POST /api/task/:id/flush-notifications` gọi trực tiếp nhằm gửi thông báo Slack ngay lập tức.

---

### 5. Daily Sweeps & Báo cáo Daily Digest (Cron Schedulers) [TASK-05]
- **Mục tiêu**: Quét cơ sở dữ liệu định kỳ để gửi cảnh báo hạn chót, quá hạn, và báo cáo Daily Digest vào các khung giờ quy định.
- **Các file cần thay đổi**:
  - `apps/api/src/scheduler/due-date-reminders.ts` (Sửa đổi/Tạo mới các hàm quét)
  - `apps/api/src/scheduler/index.ts` (Đăng ký lịch trình)
- **Logic thực hiện**:
  1. **Nhắc nhở sắp đến hạn (00:05 AM hằng ngày)**:
     - Câu lệnh SQL quét tìm các task có `status != 'done'` (hoặc cột `isFinal` của cột tương ứng khác true), có assignee (`userId` không null) và có hạn chót (`dueDate`) cách thời điểm hiện tại đúng 3 ngày (tính theo ngày).
     - Với mỗi task tìm thấy, gọi `sendToTaskBot` gửi event `task.due_date_reminder` tới Assignee.
  2. **Cảnh báo quá hạn (06:00 AM hằng ngày)**:
     - Quét tìm các task chưa hoàn thành có `dueDate` trễ hơn hiện tại đúng 1 ngày (BR-05).
     - Với mỗi task, lấy danh sách email của cả Assignee và các Followers, gọi `sendToTaskBot` gửi event `task.overdue_warning`.
  3. **Daily Digest (09:00 AM, Thứ 2 - Thứ 6)**:
     - Lấy danh sách dự án có active Slack integration (tìm trong `integrationTable` nơi `type = 'slack'`).
     - Với mỗi dự án, tìm các ticket thuộc Sprint đang có trạng thái `Active`.
     - Sắp xếp danh sách ticket tăng dần theo Status (To Do -> In Progress -> Done). Các ticket cùng Status thì xếp theo `updatedAt` mới nhất (BR-05).
     - Đóng gói toàn bộ thông tin và gọi webhook sang Middleware cùng `webhook_url` để middleware format Block Kit và bắn vào Slack Channel của dự án.
  4. Đăng ký các jobs vào Croner trong `apps/api/src/scheduler/index.ts`:
     - Lịch nhắc nhở đến hạn: `5 0 * * *`
     - Lịch nhắc nhở quá hạn: `0 6 * * *`
     - Báo cáo Daily Digest: `0 9 * * 1-5`

---

### 6. Webhook DM Handler & Tránh Tự Tương Tác [TASK-06]
- **Mục tiêu**: Xử lý logic gửi tin nhắn tại Middleware, đảm bảo tính năng lọc tự tương tác (BR-04), xử lý lỗi kết nối và định dạng tin nhắn cho sự kiện cập nhật ticket.
- **Các file cần thay đổi**:
  - `apps/slack-integration/src/controllers/webhook.ts`
  - `apps/slack-integration/src/services/slack.ts`
- **Logic thực hiện**:
  1. Tại Middleware `handleKaneoWebhook`:
     - Nhận payload từ Kaneo API. Phân tích `event_type` tương ứng.
     - Áp dụng **BR-04**: So sánh email người nhận tin nhắn với `actor_email`. Nếu trùng khớp, loại bỏ người này ra khỏi mảng nhận DM để tránh spam thông báo.
     - Duyệt danh sách nhận tin (Assignee, Followers, Mentions):
       - Ánh xạ email sang Slack User ID qua bảng `slack-integration.user_mapping` (Nếu không có, gọi Slack API lookup by email và ghi lại vào cache - EX-01).
       - Cú pháp tin nhắn gửi đi qua DM Slack Bot:
         - **Nhắc tên**: `💬 <@Slack_User_ID> đã nhắc tên bạn trong một bình luận tại ticket [Ticket_ID] Tên ticket: "Nội dung bình luận..."`
         - **Bình luận thường**: `💬 Có bình luận mới tại ticket bạn đang theo dõi/xử lý [Ticket_ID] Tên ticket từ [Người bình luận].`
         - **Nhắc nhở hạn chót**: `⚠️ [Nhắc nhở hạn chót] Ticket của bạn [Ticket_ID] Tên ticket sắp đến hạn vào ngày [Due Date]. Vui lòng cập nhật tiến độ công việc.`
         - **Cảnh báo quá hạn**: `🚨 [Cảnh báo quá hạn] [Ticket_ID] Tên ticket đã quá hạn ngày nhưng chưa được hoàn thành.`
         - **Gán việc (Use Case 6.3 - Trigger khi đóng Sidebar)**: `Bạn vừa được gán vào: [Ticket_ID] Tên ticket bởi [Tên người gán].` (DM gửi cho Assignee mới, loại trừ người tự gán).
         - **Đổi trạng thái (Use Case 6.4 - Trigger khi đóng Sidebar)**: `Cập nhật trạng thái: Người dùng [Tên người dùng] đã chuyển trạng thái ticket [Ticket_ID] Tên ticket từ [Trạng thái cũ] sang [Trạng thái mới].` (DM gửi cho Assignee và Followers).
         - **Cập nhật ticket (Use Case 6.10 - Trigger khi đóng Sidebar)**: Gửi tin nhắn thông báo dạng DM qua Slack Bot cho Assignee và toàn bộ Followers của ticket. Chỉ hiển thị các dòng tương ứng với các trường có thông tin thay đổi. Cú pháp:
           ```
           📝 [Ticket_ID] Tên ticket đã được cập nhật bởi [Tên người cập nhật]
           Title: [Title cũ] → [Title mới]
           Description: [Description cũ] → [Description mới]
           Priority: [Priority cũ] → [Priority mới]
           Start Date: [Start Date cũ] → [Start Date mới]
           Due Date: [Due Date cũ] → [Due Date mới]
           Attachment: [Tên file cũ] → [Tên file mới]
           Estimate: [Estimate cũ] → [Estimate mới] (Định dạng dạng "XhYm" hoặc "Ym", ví dụ: "1h20m", làm tròn giờ và phút thành số nguyên, ví dụ: 20.49m thành 20m, 20.51m thành 21m)
           ```
         - **Daily Digest**: Format giao diện list dạng bảng/Slack Blocks và gửi thẳng vào Slack Channel qua webhook URL nhận được từ payload.
     - **EX-02 (Retry & Error logging)**: Sử dụng khối catch gọi Slack API. Nếu lỗi kết nối, đưa tin nhắn vào mảng queue thực hiện gửi lại (retry) tối đa 3 lần với khoảng cách 1 giây. Nếu vẫn lỗi sau 3 lần thì ghi nhận Log Error.

---

### 7. Link Preview (Link Unfurling) & Kiểm tra Quyền [TASK-07]
- **Mục tiêu**: Bắt sự kiện chia sẻ link của Slack và tự động hiển thị card preview giàu thông tin kèm bảo mật.
- **Các file cần thay đổi/tạo mới**:
  - `apps/slack-integration/src/slack/events/unfurl.ts` [NEW]
  - `apps/slack-integration/src/slack/index.ts`
- **Logic thực hiện**:
  1. Đăng ký handler bắt event `link_shared` từ Slack:
     ```typescript
     app.event("link_shared", async ({ event, client }) => { ... })
     ```
  2. Với mỗi link được chia sẻ:
     - Trích xuất ID/Số hiệu task từ URL.
     - Gửi request truy xuất chi tiết task từ Kaneo API.
     - **EX-03 (Timeout 2.0 giây)**: Đóng gói quá trình gọi API và xử lý bằng `Promise.race` với một timer timeout `2000ms`. Nếu quá hạn, tự động hủy bỏ tiến trình để Slack hiển thị link thô mặc định.
     - **EX-04 (Kiểm tra quyền thẻ xem trước)**:
       - Query thông qua Kaneo API để kiểm tra xem Project chứa task này đã bật tích hợp Slack (`integrationTable` có dòng project tương ứng hoạt động) hay chưa.
       - Nếu dự án chưa xác thực hoặc không liên kết Slack, hiển thị card preview chứa dòng chữ: `Bạn không có quyền xem thông tin ticket này`.
       - Nếu hợp lệ: Dựng giao diện Block Kit chứa 6 trường thông tin cốt lõi:
         1. Loại ticket (Task Type)
         2. Tên ticket (Ticket Title)
         3. ID Ticket
         4. Trạng thái (Status)
         5. Độ ưu tiên (Priority)
         6. Assignee (Tên hiển thị)
       - Gọi API `client.chat.unfurl` để trả lại kết quả xem trước trên khung chat Slack.

---

### 8. Giao diện Sidebar Properties & Nút Theo Dõi [TASK-08]
- **Mục tiêu**: Hiển thị vai trò Reporter, nút Theo dõi/Hủy theo dõi trên trang chi tiết task và gọi API flush thông báo khi đóng Sidebar.
- **Các file cần thay đổi**:
  - `apps/web/src/components/task/task-properties-sidebar.tsx`
- **Logic thực hiện**:
  1. Trong properties sidebar:
     - Thêm một row hiển thị **Reporter** (chỉ hiển thị, không cho sửa).
     - Định dạng hiển thị tên của Assignee và Reporter theo cú pháp:
       - `Tên Người Dùng (Assignee)`
       - `Tên Người Dùng (Reporter)`
  2. Thêm nút icon con mắt (Follow toggle) ở thanh công cụ đầu Sidebar (nằm cạnh nút Copy Link):
     - Kiểm tra xem `currentUserId` có tồn tại trong danh sách `followers` được API trả về hay không.
     - If yes: Render icon con mắt màu xanh dương sáng (Active).
     - If no: Render icon con mắt màu xám nhạt/outline (Inactive).
     - Bấm vào nút icon: Kích hoạt gọi API `/follow` nếu đang Inactive hoặc `/unfollow` nếu đang Active thông qua query mutation, sau đó làm mới dữ liệu của task để cập nhật giao diện thời gian thực.
  3. **Gọi API Flush Notifications**:
     - Khi Sidebar/Modal chi tiết của task được đóng (unmount), component `TaskPropertiesSidebar` sẽ thực hiện gửi request `POST /api/task/${taskId}/flush-notifications` lên Backend để gửi ngay thông báo tổng hợp về các thay đổi (nếu có) sang Slack bot mà không cần đợi timeout.

---

### 9. Ô Nhập Bình Luận `@mention` & Cấu trúc XML [TASK-09]
- **Mục tiêu**: Xây dựng dropdown gợi ý khi gõ ký tự `@` trong ô bình luận và lưu trữ thông tin đúng định dạng payload XML.
- **Các file cần thay đổi**:
  - `apps/web/package.json` (Thêm dependency)
  - `apps/web/src/components/activity/comment-editor.tsx`
- **Logic thực hiện**:
  1. Cài đặt `@tiptap/extension-mention` làm dependency cho web project.
  2. Cấu hình extension `Mention` trong file [comment-editor.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/activity/comment-editor.tsx):
     - Định nghĩa `suggestion` để kích hoạt dropdown popup khi người dùng gõ `@`.
     - Dropdown popup hiển thị inline ngay dưới con trỏ nhập liệu.
     - Mỗi dòng thành viên hiển thị: Avatar tròn bên trái + Tên hiển thị bên phải + `@username` mờ hơn bên cạnh.
     - **Logic Tìm kiếm**: Chuyển đổi tên sang dạng không dấu (Tiếng Việt) để lọc tìm kiếm case-insensitive chính xác. Giới hạn danh sách gợi ý hiển thị tối đa 5 người trùng khớp nhất. Nếu không có kết quả, hiển thị dòng chữ `"No result."`.
     - Cho phép di chuyển lựa chọn bằng phím mũi tên Lên/Xuống trên bàn phím và chọn bằng phím Enter. Dòng đang focus đổi màu nền sang màu xanh nhạt.
     - Phạm vi truy vấn: Chỉ hiển thị các thành viên thuộc dự án hiện tại (Project Members).
  3. Hành vi trong Editor:
     - Khi nhấn chọn, tag `@Tên hiển thị` được đóng gói thành 1 block sáng màu xanh dương trong ô input. Nút Backspace sẽ xóa cả block thay vì xóa từng ký tự.
     - **Định dạng Payload (8.2)**: Trước khi gửi dữ liệu bình luận lên Backend, parse văn bản HTML/Markdown của editor để thay thế các tag mention thành cấu trúc chuẩn: `<mention id='Kaneo_User_ID'>@Nguyễn Văn A</mention>`.

---

### 10. Kiểm thử Tích hợp & Kiểm chứng End-to-End [TASK-10]
- **Mục tiêu**: Đảm bảo tất cả các luồng hoạt động ổn định và đúng với đặc tả trước khi bàn giao.
- **Logic thực hiện**:
  1. Chạy test suite hiện tại để đảm bảo không lỗi regression:
     ```bash
     pnpm --filter @kaneo/api test
     ```
  2. Dựng môi trường giả lập Slack bot (Socket Mode) và ngrok tunnel cục bộ.
  3. Thực hiện kiểm thử thủ công:
     - Tạo task mới trên Kaneo Web -> Kiểm tra tài khoản tự động được gán là Reporter, Follower và icon con mắt sáng màu.
     - Gán task cho user khác -> Slack Bot gửi DM thông báo. Tự gán task cho bản thân -> Slack Bot không gửi thông báo (BR-04).
     - Thay đổi trạng thái task -> Slack Bot gửi DM thông báo cho Assignee và Followers.
     - Đăng bình luận có `@mention` -> User bị mention nhận DM đẩy, Followers nhận DM thường.
     - Cập nhật thông tin chi tiết của task (Title, Description, Priority, Start/Due Date, Attachments) -> Slack Bot gửi DM thông báo cập nhật, hiển thị các trường thay đổi tương ứng cho Assignee và Followers.
     - Paste link task vào Slack chat -> Card unfurl hiển thị đủ thông tin chi tiết.
     - Kiểm thử truy cập thẻ xem trước với project chưa tích hợp Slack -> Hiển thị cảnh báo bảo mật.
