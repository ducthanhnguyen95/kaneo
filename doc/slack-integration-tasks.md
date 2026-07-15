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
11. **[TASK-11] Giao diện Quản trị cấu hình (Admin UI Settings)** (Frontend)

---

## CHI TIẾT LOGIC THỰC HIỆN TỪNG TASK

### 1. Database Schema & Migration [TASK-01]
- **Mục tiêu**: Hỗ trợ lưu trữ thông tin Reporter và danh sách Followers của từng ticket, đồng thời triển khai cấu hình nhắc nhở Slack động cho từng dự án sử dụng mô hình Bể cấu hình dùng chung (Shared Settings Pool).
- **Các file cần thay đổi**:
  - `apps/api/src/database/schema.ts`
  - `apps/api/src/database/relations.ts`
- **Logic thực hiện**:
  **Đánh giá phương án thiết kế cơ sở dữ liệu (Shared Settings Pool)**:
  Bạn đề xuất thiết kế trong đó:
  1. Tạo bảng `slack_reminder_setting` với các giá trị mặc định cho từng cột.
  2. Khi tạo project mới, gán ID cấu hình mặc định (bản ghi có `createdAt` nhỏ nhất trong `slack_reminder_setting`) cho project đó.
  3. Khi project cập nhật cài đặt, backend check xem cấu hình đó đã tồn tại trong `slack_reminder_setting` chưa:
     - Nếu chưa: Tạo mới bản ghi cấu hình trong bảng, lấy ID gán vào project.
     - Nếu đã có: Lấy ID cấu hình có sẵn gán vào project.
  4. UI/UX cấu hình sẽ tích hợp trong trang Project Settings -> Project Integrations -> Slack Integration.

  *Đánh giá của chúng tôi về phương án của bạn*:
  - **Ưu điểm cực lớn**:
    - **Khử trùng lặp dữ liệu (Deduplication)**: Tránh việc lưu trữ lặp đi lặp lại hàng trăm hàng cấu hình giống hệt nhau khi đa số dự án sử dụng cấu hình mặc định (3 ngày trước hạn chót lúc 00:05, trễ 1 ngày lúc 06:00).
    - **Cập nhật mặc định thông minh**: Nếu Workspace Admin muốn thay đổi cài đặt mặc định cho TẤT CẢ dự án chưa tùy chỉnh, họ chỉ cần update bản ghi mặc định gốc (bản ghi có `createdAt` nhỏ nhất) trong bảng `slack_reminder_setting`. Mọi dự án đang tham chiếu tới ID này sẽ lập tức nhận cấu hình mới mà không cần chạy cập nhật vòng lặp DB từng dự án.
  - **Lưu ý & Điểm cần xử lý**:
    - **Seeding ban đầu & Bù dữ liệu (Chạy 1 lần duy nhất)**: Cần chạy migration/seed ít nhất một bản ghi mặc định vào bảng `slack_reminder_setting` đầu tiên để làm mốc cấu hình mặc định (tạo ra bản ghi có `createdAt` nhỏ nhất). Khi thực hiện seeding lần đầu tiên này, backend sẽ chạy câu lệnh update tất cả các project hiện có có `slack_reminder_setting_id` là NULL sang ID mặc định đó. Các lần khởi động ứng dụng sau đó sẽ không chạy cập nhật lại nữa vì dữ liệu cài đặt mặc định đã tồn tại.
    - **Dọn dẹp rác (Garbage Collection)**: Khi các project cập nhật, các bản ghi cấu hình cũ có thể không còn project nào trỏ tới nữa (bản ghi mồ côi). Ta sẽ thiết lập một cron job dọn dẹp định kỳ để xóa các bản ghi trong `slack_reminder_setting` không có project nào tham chiếu (ngoại trừ bản ghi mặc định đầu tiên).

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
     - Tạo bảng `slackReminderSettingTable` độc lập chứa các tổ hợp cấu hình nhắc nhở duy nhất (Shared Pool):
       ```typescript
       export const slackReminderSettingTable = pgTable(
         "slack_reminder_setting",
         {
           id: text("id")
             .$defaultFn(() => createId())
             .primaryKey(),
           dueDateReminderTime: text("due_date_reminder_time").notNull().default("00:05"),
           dueDateReminderDays: integer("due_date_reminder_days").notNull().default(3),
           overdueWarningTime: text("overdue_warning_time").notNull().default("06:00"),
           overdueWarningDays: integer("overdue_warning_days").notNull().default(1),
           dailyDigestTime: text("daily_digest_time").notNull().default("09:00"),
           dailyDigestDaysOfWeek: jsonb("daily_digest_days_of_week").notNull().default([1, 2, 3, 4, 5]),
           createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
           updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().$onUpdate(() => new Date()).notNull(),
         }
       );
       ```
     - Bổ sung cột khóa ngoại `slackReminderSettingId` vào bảng `projectTable` trỏ tới bảng cấu hình dùng chung trên:
       ```typescript
       // Trong định nghĩa projectTable
       slackReminderSettingId: text("slack_reminder_setting_id")
         .references(() => slackReminderSettingTable.id, { onDelete: "set null", onUpdate: "cascade" }),
       ```
  2. Trong [relations.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/database/relations.ts):
     - Đăng ký `taskTableRelations` có `reporter: one(userTable, ...)` và `followers: many(taskFollowerTable)`.
     - Đăng ký `taskFollowerTableRelations` liên kết hai chiều ngược lại cho `task` và `user`.
     - Đăng ký quan hệ 1 chiều `project: one(slackReminderSettingTable)` trong `projectRelations`.
  3. Cài đặt logic khi tạo Project mới (Create Project):
     - Query bản ghi có `createdAt` nhỏ nhất trong `slackReminderSettingTable`:
       ```typescript
       const defaultSetting = await db
         .select()
         .from(slackReminderSettingTable)
         .orderBy(asc(slackReminderSettingTable.createdAt))
         .limit(1);
       const defaultSettingId = defaultSetting[0]?.id;
       ```
     - Gán `slackReminderSettingId: defaultSettingId` khi thực hiện `insert` vào bảng `projectTable`.
  4. Chạy `pnpm --filter @kaneo/api db:generate` để tạo file migration SQL trong thư mục `apps/api/drizzle/`.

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
     - **Lưu ý quan trọng về Webhook URL**: webhookUrl (Incoming Webhook URL dùng để bắn tin nhắn vào Slack Channel chung) **chỉ được sử dụng duy nhất** cho Use Case 6.8 (Daily Digest). Đối với các thông báo khác (như edit task, comment, status change, new tasks, v.v.), thông báo sẽ **không** đi qua Incoming Webhook URL này mà được gửi trực tiếp qua DM (Direct Message) cho Assignee/Followers nhờ Slack Bot (Task Bot), và các hook sự kiện tương ứng của `slackPlugin` trên backend API sẽ bị vô hiệu hóa/loại bỏ để tránh gửi trùng lặp hoặc gửi không mong muốn vào channel chung.

---

### 5. Daily Sweeps & Báo cáo Daily Digest (Cron Schedulers) [TASK-05]
- **Mục tiêu**: Quét cơ sở dữ liệu định kỳ để gửi cảnh báo hạn chót, quá hạn, và báo cáo Daily Digest theo cấu hình động từ bảng cấu hình dùng chung `slack_reminder_setting` được tham chiếu bởi từng Project.
- **Các file cần thay đổi**:
  - `apps/api/src/scheduler/slack-sweeps.ts` (Sửa đổi/Tạo mới các hàm quét)
  - `apps/api/src/scheduler/index.ts` (Đăng ký lịch trình)
- **Logic thực hiện**:
  1. **Cơ chế tải cấu hình nhắc nhở của Project (Shared Pool Resolver Logic)**:
     - Khi thực hiện quét hoặc tính toán thời gian chạy của một dự án cụ thể:
       1. Thực hiện `leftJoin` bảng `projectTable` với `slackReminderSettingTable` thông qua cột `project.slackReminderSettingId`.
       2. Nếu liên kết trả về null (trường hợp ngoại lệ), hệ thống sẽ sử dụng các giá trị mặc định của hệ thống (System Fallback hoặc bản ghi có `createdAt` nhỏ nhất).
       3. Lấy cấu hình các trường: `dueDateReminderTime`, `dueDateReminderDays`, `overdueWarningTime`, `overdueWarningDays`, `dailyDigestTime`, `dailyDigestDaysOfWeek` để áp dụng.

  2. **Nhắc nhở sắp đến hạn (Due Date Reminder)**:
     - **Tần suất & Thời gian chạy**: Quét ngầm hằng ngày dựa trên cấu hình `dueDateReminderTime` liên kết với từng dự án (Ví dụ mặc định: `00:05 AM`).
     - **Logic & Thuật toán ngày**:
       - Tìm các task có:
         - Trạng thái chưa hoàn thành (`status != 'done'`).
         - Có Assignee (`userId` không null).
         - Có hạn chót (`dueDate` không null).
         - Thời gian hạn chót nằm trong phạm vi từ ngày mai (`today + 1` ngày) tới cách hạn chót `x` ngày (`today + x` ngày, với `x` lấy từ `dueDateReminderDays`, mặc định `3` ngày).
         - Công thức toán học: `today + 1 <= dueDate <= today + x` (ngày tính theo múi giờ `Asia/Ho_Chi_Minh`).
       - **Ví dụ**: Nếu ngày hôm nay là ngày 18/06/2026:
         - Khoảng ngày tìm kiếm: `18 + 1 = 19` đến `18 + 3 = 21` (gồm các ngày 19, 20, 21).
         - Tất cả ticket chưa Done có `dueDate` rơi vào ngày 19, 20, hoặc 21 sẽ được gửi thông báo đến Assignee.
         - Giờ gửi thông báo: Vào lúc `00:05 AM` ngày 18/06/2026 (hoặc giờ được cấu hình cụ thể).
       - Với mỗi task tìm thấy, gọi `sendToTaskBot` gửi event `task.due_date_reminder` tới Assignee.

  3. **Cảnh báo quá hạn (Overdue Warning)**:
     - **Tần suất & Thời gian chạy**: Quét ngầm hằng ngày dựa trên cấu hình `overdueWarningTime` liên kết với từng dự án (Ví dụ mặc định: `06:00 AM`).
     - **Logic & Thuật toán ngày**:
       - Tìm các task chưa hoàn thành (`status != 'done'`), có assignee hoặc followers và đã quá hạn đúng `y` ngày (với `y` lấy từ `overdueWarningDays`, mặc định `1` ngày).
       - Hệ thống sẽ lọc các task có ngày hạn chót đúng bằng `today - y` ngày.
         - Công thức toán học: `dueDate = today - y` (ngày tính theo múi giờ `Asia/Ho_Chi_Minh`).
       - **Ví dụ**: Nếu ngày hôm nay là ngày 18/06/2026:
         - Ngày hạn chót cần quét: Đúng bằng `18 - 1 = 17` (ngày 17/06/2026).
         - Tất cả ticket chưa Done có `dueDate` là ngày 17 sẽ được gửi thông báo.
         - Giờ gửi thông báo: Vào lúc `06:00 AM` ngày 18/06/2026 (hoặc giờ được cấu hình cụ thể).
       - Với mỗi task, lấy danh sách email của cả Assignee và các Followers, gọi `sendToTaskBot` gửi event `task.overdue_warning`.

  4. **Daily Digest (Use Case 6.8: Gửi báo cáo tóm tắt hàng ngày (Daily Digest) vào Slack Channel)**:
     - **Tác nhân**: Hệ thống (Chạy tự động lúc 09:00 AM các ngày trong tuần (Thứ 2 - Thứ 6) hoặc theo thời gian cấu hình tùy chỉnh).
     - **Luồng sự kiện chính**:
       1. Hệ thống thu thập toàn bộ các ticket thuộc Sprint đang ở trạng thái Active của từng dự án (lọc theo `taskTable.sprintId = activeSprint.id` và lấy tất cả các loại ticket ngoại trừ `epic` và `subtask`).
       2. Thực hiện sắp xếp danh sách ticket theo độ ưu tiên giảm dần (từ cao xuống thấp: Urgent -> High -> Medium -> Low -> No Priority; các ticket cùng độ ưu tiên sắp xếp theo `updatedAt` mới nhất).
       3. Tổng hợp toàn bộ danh sách thành một khối thông tin định dạng Slack Block Kit gửi trực tiếp vào Slack Channel chung của dự án thông qua `webhook_url` với cấu trúc UI/UX:
          - **Header**: Icon 📅 và tiêu đề `Daily Digest - Sprint: [Sprint Name]`.
          - **Stats Bar**: Hiển thị dạng thanh ngang chứa các block code inline side-by-side đại diện cho `Total Active Tasks` và số lượng task cho 3 status tương ứng (To Do, In Progress, Done) nhằm đảm bảo hiển thị trên một hàng ngang duy nhất. Chỉ hiển thị 4 thành phần này, loại bỏ toàn bộ các trạng thái khác.
          - **Task List**: Hiển thị danh sách phẳng (flat list) toàn bộ ticket đã được lọc và sắp xếp theo độ ưu tiên giảm dần (không phân nhóm theo trạng thái).
          - **Task Item**: Mỗi hàng task hiển thị dạng 2 cột song song (sử dụng thuộc tính `fields` của Section block trong Slack Block Kit để tự động căn chỉnh thẳng hàng dọc tuyệt đối):
            - **Cột bên trái**: `<type_icon>  *<task_url|KEY>* <title>` (Nếu tiêu đề task vượt quá 20 ký tự, tự động cắt ngắn và thêm dấu `...` phía sau).
            - **Cột bên phải**: `<STATUS>  •  <PRIORITY>  •  📅 <due_date> (nếu có)  •  <assignee_name>`.
            Trong đó:
            - Issue Type Icon: `:kaneo_story:` (Story), `:kaneo_task:` (Task), `:kaneo_bug:` (Bug), `:kaneo_change_request:` (Change Request), `:kaneo_uat_bug:` (UAT Bug), `:kaneo_other:` (Other).
            - **Đồng bộ hóa Icon (Custom Slack Emojis)**: Để hiển thị icon giống 100% với giao diện Kaneo Web, cần tải lên các tệp SVG tương ứng trong thư mục [doc/slack-custom-emojis/](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/doc/slack-custom-emojis/) vào cài đặt Workspace Slack của bạn làm Custom Emojis với các tên (shortcodes) lần lượt là: `kaneo_story`, `kaneo_task`, `kaneo_bug`, `kaneo_change_request`, `kaneo_uat_bug`, và `kaneo_other`.
            - Status: Tên trạng thái viết hoa (ví dụ: `IN PROGRESS`, `DONE`). Không có inline code block (không dùng backticks).
            - Priority: Tên độ ưu tiên bằng chữ (ví dụ: `Urgent`, `High`, `Medium`, `Low`, `No Priority`).
            - Due Date: Định dạng `📅 MMM DD` (ví dụ: `📅 Jul 12`). Không có inline code block (không dùng backticks).
            - Assignee Name: Tên người được gán (ví dụ: `Victor`, `Unassigned`), không có icon avatar `👤` ở trước.
          - **Dashboard Action**: Nút bấm màu xanh `↗ View in Kaneo Dashboard` dẫn trực tiếp tới dự án trên Kaneo.
          - **Footer Context**: Hiển thị thời gian tự động gửi báo cáo dưới dạng: `As of today at [Time]  •  Automated by Kaneo`.

  5. **Đăng ký các jobs vào Scheduler**:
     - Lịch trình quét (cron daemon) sẽ chạy mỗi phút/mỗi giờ để kiểm tra xem có Project nào có giờ quét (`dueDateReminderTime`, `overdueWarningTime`, `dailyDigestTime`) khớp với thời gian hiện tại hay không, hoặc thiết lập lập lịch cron động cho từng cấu hình khi cập nhật cơ sở dữ liệu.

  6. **Tối ưu hóa hiệu năng & Độ trễ (Performance Optimization)**:
     - **Lý do xử lý chậm (Latency Bottleneck)**:
       - **Quét dự án tuần tự ở Backend**: Hàm `runDynamicSlackSweeps` lặp qua danh sách integration bằng `for...of` và `await` tuần tự kết quả xử lý của từng dự án. Các dự án phải chờ nhau để hoàn thành.
       - **Gửi tin nhắn tuần tự**: Trong mỗi dự án, việc gửi webhook URL hay thông báo qua `sendToTaskBot` (đặc biệt là đối với Daily Digest) phải chờ các cuộc gọi HTTP POST hoàn tất tuần tự.
       - **Xử lý API Slack tuần tự ở Middleware**:
         - Khi nhận webhook, hàm `getSlackIdsForEmails` ở middleware thực hiện tìm kiếm Slack ID tuần tự từng email một bằng cách `await` từng cuộc gọi `getSlackIdByEmail` (gọi API Slack `users.lookupByEmail` để lấy Slack ID).
         - Khi gửi tin nhắn DM cho các user nhận tin (Assignee và Followers), middleware sử dụng vòng lặp `for...of` để gửi DM tuần tự bằng cách `await sendSlackDM(...)`.
       - Mỗi kết nối mạng (Network Call) đến API Slack hay HTTP POST webhook thường mất từ 300ms đến 3 giây. Khi có nhiều dự án, nhiều ticket và nhiều follower, việc xử lý tuần tự này làm thời gian trễ cộng dồn lên tới vài phút.
     - **Phương pháp xử lý (Solution)**:
       - **Song song hóa cấp Project ở Backend**: Chuyển đổi vòng lặp `for...of` của các dự án tích hợp Slack trong `runDynamicSlackSweeps` thành `Promise.all` để xử lý quét và gửi thông báo song song cho tất cả các dự án cùng lúc.
       - **Song song hóa cấp Message & User Lookup ở Middleware**:
         - Chuyển đổi hàm `getSlackIdsForEmails` tại `webhook.ts` của middleware sang sử dụng `Promise.all` để tìm kiếm Slack ID cho tất cả email cùng lúc.
         - Chuyển đổi các vòng lặp gửi tin nhắn DM cho nhiều người nhận (`slackIds.map(...)`) tại `webhook.ts` của middleware sang sử dụng `Promise.all` để gửi DM song song thay vì gửi tuần tự.
       - **Xác minh chỉ mục DB (Database Index Verification)**:
         - Đã kiểm tra và chỉ ra các index đang được áp dụng trong cơ sở dữ liệu để tối ưu tốc độ truy vấn:
           - Bảng `task`: Có index `task_projectId_idx` (cột `project_id`), `task_dueDate_idx` (cột `due_date`), `task_parentId_idx` (cột `parent_id`), và unique index `task_project_number_unique` (cột `project_id, number`).
           - Bảng `task_follower`: Có index `task_follower_taskId_idx` (cột `task_id`), `task_follower_userId_idx` (cột `user_id`), và primary key `(task_id, user_id)`.
           - Bảng `integration`: Có index `integration_projectId_idx` (cột `project_id`), `integration_type_idx` (cột `type`), và unique index `integration_project_type_unique` (cột `project_id, type`).
           - Bảng `column`: Có index `column_projectId_idx` (cột `project_id`).
           - Bảng `sprint`: Có index `sprint_projectId_idx` (cột `project_id`).
           - Bảng `user`: Có index `user_email_unique` (cột `email`).
           - Bảng `user_mapping` (ở Middleware): Cột `email` là khóa chính (Primary Key - tự động đánh index), giúp tìm kiếm Slack ID cực nhanh.
         - **Kết luận về Index**: Tất cả các bảng và cột dùng để truy vấn, lọc dữ liệu đều đã được đánh chỉ mục đầy đủ và tối ưu. Nút thắt hiệu năng nằm hoàn toàn ở I/O mạng tuần tự và sẽ được giải quyết triệt để bằng phương pháp song song hóa (Parallelization).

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

---

### 11. Giao Diện Cấu Hình Admin Cho Slack Integration [TASK-11]
- **Mục tiêu**: Xây dựng màn hình cấu hình các tham số nhắc nhở tự động (quét due date, quá hạn, và lịch Daily Digest) dành cho Admin/Project Manager trực tiếp trong Project Settings.
- **Vị trí thiết kế**:
  - Tích hợp trực tiếp tại giao diện cài đặt: **Project Settings -> Project Integrations -> Slack Integration** (Bổ sung thêm 1 phân mục quản lý các tham số nhắc nhở tự động bên dưới phần cấu hình webhook Slack hiện tại).
- **Các file cần thay đổi**:
  - `apps/web/src/components/project/slack-integration-settings.tsx`
  - `apps/api/src/database/schema.ts`
- **Logic thực hiện**:
  1. **Khi tải giao diện Project Settings (Load data)**:
     - Frontend gọi API lấy chi tiết cấu hình Slack reminder của project hiện tại (thông qua JOIN giữa `project` và `slack_reminder_setting` bằng `slackReminderSettingId`).
     - Đổ các giá trị lấy được vào các trường của form (chắc chắn có giá trị do khi tạo project mới đã gán ID bản ghi mặc định ban đầu).

  2. **Khi người dùng chỉnh sửa cấu hình và nhấn Lưu (Save changes)**:
     - Frontend gửi payload gồm đầy đủ các giá trị cài đặt mới: `dueDateReminderTime`, `dueDateReminderDays`, `overdueWarningTime`, `overdueWarningDays`, `dailyDigestTime`, `dailyDigestDaysOfWeek` lên API backend.
     - Backend thực hiện các bước kiểm tra (Deduplication Check):
       1. Tìm kiếm trong bảng `slack_reminder_setting` xem có bản ghi nào khớp hoàn toàn với các trường giá trị trong payload hay chưa.
       2. **Trường hợp đã tồn tại**:
          - Lấy `id` của bản ghi trùng khớp đó.
          - Cập nhật trường `slackReminderSettingId` của project hiện tại thành ID này.
       3. **Trường hợp chưa tồn tại**:
          - Chèn (Insert) một bản ghi cấu hình mới vào bảng `slack_reminder_setting` với các giá trị từ payload.
          - Lấy `id` của bản ghi mới tạo đó.
          - Cập nhật trường `slackReminderSettingId` của project hiện tại thành ID mới này.
     - Phản hồi kết quả thành công về client và cập nhật lại cache client.
