# Kế Hoạch Triển Khai Chi Tiết: Nâng Cấp Giao Diện Tạo Task Trên Slack

Tài liệu này đặc tả chi tiết thiết kế và kế hoạch triển khai nâng cấp modal tạo task trên Slack để tương thích hoàn toàn với các trường thông tin trong modal tạo task trên Kaneo, hỗ trợ phân tách theo Workspace và hiển thị động danh sách Project, Label và Status tương ứng.

---

## 1. Đánh giá tính phù hợp của việc nâng cấp các trường thông tin

### Hiện trạng:
Hiện tại, modal tạo task trên Slack chỉ hỗ trợ 3 trường:
1. **Task Title**: Tên công việc (Plain Text).
2. **Project**: Lấy toàn bộ Project có trong hệ thống mà không phân nhóm theo Workspace.
3. **Assignee**: Người thực hiện (Slack User Select).

### Đánh giá:
* **Chưa thích hợp / Thiếu sót**: Việc chỉ có 3 trường buộc người dùng phải truy cập vào giao diện web Kaneo ngay sau khi tạo để bổ sung các thông tin quan trọng khác như: Mô tả (Description), Độ ưu tiên (Priority), Kiểu task (Task Type), Trạng thái ban đầu (Status), Nhãn dán (Labels), Ngày bắt đầu (Start Date), Hạn chót (Due Date). Điều này làm giảm đáng kể hiệu quả tiện ích tích hợp nhanh qua Slack.
* **Thiếu Workspace**: Không có bộ lọc Workspace khiến danh sách Project bị tràn lan và không kiểm soát được quyền hạn dự án của từng không gian làm việc.
* **Đồng bộ động Type & Priority**: Để đảm bảo tính mở rộng, không nên fix cứng danh sách Type (loại task) và Priority (độ ưu tiên) ở Slack Bot. Việc thiết kế Slack Bot gọi API sang Kaneo để lấy động các giá trị này (qua 2 endpoint mới `GET /api/integration/task-types` và `GET /api/integration/priorities`) sẽ giúp hệ thống luôn đồng bộ. Khi Kaneo thêm/bớt loại task hoặc độ ưu tiên trong tương lai, Slack sẽ tự động cập nhật mà không cần sửa code hay deploy lại Middleware.
* **Giải pháp đề xuất**: Nâng cấp modal tạo task trên Slack đầy đủ các trường tương tự giao diện Kaneo. Sử dụng cơ chế cập nhật giao diện động (Dynamic Interactive Modals) của Slack Block Kit để tự động tải các Project, Label và Status dựa trên Workspace và Project được chọn.

---

## 2. TÓM TẮT THỨ TỰ THỰC HIỆN CÁC TASK

1. **[TASK-01] Phát triển các API tích hợp (Integration APIs) mới trên Kaneo Backend**
2. **[TASK-02] Hỗ trợ gán nhãn dán khi tạo task qua API (Backend API & Controller)**
3. **[TASK-03] Xây dựng các hàm gọi API Kaneo trên Slack Bot Middleware**
4. **[TASK-04] Thiết lập Schema xác thực dữ liệu gửi lên từ Slack**
5. **[TASK-05] Xử lý luồng tương tác lọc động theo Workspace & Project (Slack Block Actions)**
6. **[TASK-06] Xử lý sự kiện lưu task (Slack View Submission)**
7. **[TASK-07] Kiểm thử tích hợp và kiểm chứng End-to-End**

---

## 3. CHI TIẾT LOGIC THỰC HIỆN TỪNG TASK

### 1. Phát triển các API tích hợp mới trên Kaneo Backend [TASK-01]
- **Mục tiêu**: Cung cấp các endpoints nhẹ, phân quyền theo API Key cho Slack Middleware truy vấn dữ liệu theo từng cấp (Workspace -> Project -> Columns/Labels).
- **Các file cần thay đổi**:
  - `apps/api/src/integration/index.ts`
- **Logic thực hiện**:
  1. **API lấy danh sách Workspace** (`GET /api/integration/workspaces`):
     - Truy vấn bảng `workspaceTable` join với `workspaceUserTable` lọc theo `userId` từ token tích hợp.
     - Trả về danh sách: `[{ id: string, name: string }]`.
  2. **API lấy danh sách Project theo Workspace** (`GET /api/integration/projects`):
     - Chấp nhận tham số query `workspaceId` (optional).
     - Nếu có `workspaceId`, kiểm tra quyền của user trong workspace đó và chỉ trả về các dự án thuộc workspace này thay vì toàn bộ dự án.
  3. **API lấy danh sách Labels theo Project** (`GET /api/integration/projects/:projectId/labels`):
     - Xác định `workspaceId` của dự án từ `projectId`.
     - Lấy danh sách nhãn dán dùng chung của Workspace đó nơi `taskId IS NULL`.
     - Trả về danh sách: `[{ id: string, name: string, color: string }]`.
  4. **API lấy danh sách Trạng thái/Cột theo Project** (`GET /api/integration/projects/:projectId/columns`):
     - Lấy danh sách cột từ bảng `columnTable` nơi `projectId = projectId` sắp xếp theo `position`.
     - Trả về danh sách tên cột để làm tùy chọn Status, bao gồm cả trạng thái ảo (`planned`, `archived`).
  5. **API lấy danh sách Task Types** (`GET /api/integration/task-types`):
     - Trích xuất danh sách `VALID_TASK_TYPES` được định nghĩa trong hệ thống.
     - Trả về danh sách đối tượng chứa `value` và `label` thân thiện với người dùng (ví dụ: `[{ value: "task", label: "Task" }, { value: "bug", label: "Bug" }]`).
  6. **API lấy danh sách Priorities** (`GET /api/integration/priorities`):
     - Trích xuất danh sách `VALID_PRIORITIES` được định nghĩa trong hệ thống.
     - Trả về danh sách đối tượng chứa `value` và nhãn hiển thị kèm icon màu sắc trực quan (ví dụ: `[{ value: "urgent", label: "Urgent 🔴" }, { value: "high", label: "High 🟠" }]`).

---

### 2. Hỗ trợ gán nhãn dán khi tạo task qua API [TASK-02]
- **Mục tiêu**: Cho phép truyền mảng nhãn dán (`labelIds`) khi tạo task mới bằng API để không cần gán thủ công sau đó.
- **Các file cần thay đổi**:
  - `apps/api/src/task/index.ts`
  - `apps/api/src/task/controllers/create-task.ts`
- **Logic thực hiện**:
  1. Trong `apps/api/src/task/index.ts` (Validator của route `POST /:projectId`):
     - Bổ sung trường `labelIds: v.optional(v.array(v.string()))` vào schema kiểm tra đầu vào.
  2. Trong `apps/api/src/task/controllers/create-task.ts` (Controller `createTask`):
     - Nhận danh sách tham số `labelIds?: string[]`.
     - Sau khi insert thành công bản ghi vào `taskTable`, nếu có `labelIds`, tiến hành duyệt qua các ID nhãn dán:
       - Query lấy thông tin nhãn dán tương ứng từ `labelTable`.
       - Xác minh nhãn dán thuộc cùng `workspaceId` của dự án hiện tại.
       - Thực hiện insert bản ghi liên kết mới vào `labelTable` với `taskId = task.id`, `name = label.name`, `color = label.color` (tránh xung đột bằng `onConflictDoNothing`).

---

### 3. Xây dựng các hàm gọi API Kaneo trên Slack Bot Middleware [TASK-03]
- **Mục tiêu**: Đóng gói các hàm gọi API mới từ Middleware sang Backend Kaneo thông qua HTTP Client sử dụng API Key bảo mật.
- **Các file cần thay đổi**:
  - `apps/slack-integration/src/services/kaneo.ts`
- **Logic thực hiện**:
  1. Thêm hàm `getKaneoWorkspaces()` gửi request tới `GET /api/integration/workspaces`.
  2. Cập nhật hàm `getKaneoProjects(workspaceId?: string)` để truyền tham số query `workspaceId`.
  3. Thêm hàm `getKaneoProjectLabels(projectId: string)` gửi request tới `GET /api/integration/projects/:projectId/labels`.
  4. Thêm hàm `getKaneoProjectColumns(projectId: string)` gửi request tới `GET /api/integration/projects/:projectId/columns`.
  5. Thêm hàm `getKaneoTaskTypes()` gửi request tới `GET /api/integration/task-types`.
  6. Thêm hàm `getKaneoPriorities()` gửi request tới `GET /api/integration/priorities`.

---

### 4. Thiết lập Schema xác thực dữ liệu gửi lên từ Slack [TASK-04]
- **Mục tiêu**: Định nghĩa Zod Schema mở rộng để kiểm tra tính hợp lệ của toàn bộ các trường dữ liệu lấy từ giao diện Modal của Slack gửi lên trước khi tạo task.
- **Các file cần thay đổi**:
  - `apps/slack-integration/src/schemas/slack.ts`
- **Logic thực hiện**:
  1. Cập nhật `slackCreateTaskViewSchema`:
     ```typescript
     export const slackCreateTaskViewSchema = z.object({
       title: z.string().trim().min(1, "Task title cannot be empty"),
       workspaceId: z.string().min(1, "Workspace cannot be empty"),
       projectId: z.string().min(1, "Project cannot be empty"),
       description: z.string().optional(),
       type: z.string().optional(),
       status: z.string().optional(),
       priority: z.string().optional(),
       startDate: z.string().nullable().optional(),
       dueDate: z.string().nullable().optional(),
       labelIds: z.array(z.string()).optional(),
       slackUserId: z.string().nullable().optional(),
     });
     ```
  2. Cập nhật hàm `validateCreateTaskViewState(viewStateValues: any)` để trích xuất đầy đủ giá trị từ các blocks mới.

---

### 5. Xử lý luồng tương tác lọc động theo Workspace & Project [TASK-05]
- **Mục tiêu**: Tải động dữ liệu của dự án khi thay đổi Workspace và danh sách trạng thái khi thay đổi Project, sau đó cập nhật lại giao diện modal Slack trong thời gian thực.
- **Các file cần thay đổi**:
  - `apps/slack-integration/src/slack/actions.ts`
- **Logic thực hiện**:
  1. **Khởi tạo modal tạo task ban đầu**:
     - Khi mở modal, gọi đồng thời `getKaneoWorkspaces()`, `getKaneoTaskTypes()`, và `getKaneoPriorities()`.
     - Tự động chọn Workspace đầu tiên `workspaces[0]`.
     - Lấy danh sách Project của Workspace đầu tiên từ cache/API thông qua `getProjectsForWorkspace(workspaceId)`.
     - Tự động chọn Project đầu tiên `projects[0]`, lấy danh sách Labels của Project này từ cache/API thông qua `getLabelsForProject(projectId)`.
     - Render modal hiển thị Workspace, Project và Labels đã tải sẵn.
  2. **Xử lý action khi đổi Workspace** (`workspace_select`):
     - Lấy `workspaceId` được chọn.
     - Gọi `getProjectsForWorkspace(workspaceId)` để lấy các dự án thuộc Workspace mới.
     - Tự động chọn Project đầu tiên `projects[0]`.
     - Gọi `getLabelsForProject(projects[0].id)` để lấy danh sách nhãn thuộc dự án này.
     - Tạo lại danh sách block giao diện bằng cách thay đổi `block_id` của Project block (`project_block_${selectedWorkspaceId}`) để Slack xoá sạch dữ liệu Project cũ và đặt giá trị mặc định mới.
     - Gọi `client.views.update` để cập nhật lại Project và Labels mới.
  3. **Xử lý action khi đổi Project** (`project_select`):
     - Lấy `projectId` được chọn.
     - Gọi `getLabelsForProject(projectId)` để lấy danh sách nhãn mới.
     - Tạo lại danh sách block giao diện bằng cách thay đổi `block_id` của Labels block (`task_labels_block_${selectedProjectId}`) để Slack xoá sạch nhãn đã chọn của Project cũ.
     - Gọi `client.views.update` để cập nhật danh sách Labels mới.

---

### 6. Xử lý sự kiện lưu task (Slack View Submission) [TASK-06]
- **Mục tiêu**: Tổng hợp dữ liệu biểu mẫu từ view submission, thực hiện ánh xạ định dạng và lưu trữ thông qua API Kaneo.
- **Các file cần thay đổi**:
  - `apps/slack-integration/src/slack/views.ts`
- **Logic thực hiện**:
  1. Lắng nghe view submit `create_task_modal_submit`.
  2. Gọi `validateCreateTaskViewState(view.state.values)` để lấy toàn bộ dữ liệu đã điền.
  3. Sử dụng email của Slack User của `slackUserId` để tra cứu Kaneo User ID (nếu được chọn) nhằm thiết lập Assignee.
  4. Thực hiện POST dữ liệu tới `${env.KANEO_API_URL}/api/task/${projectId}` với payload:
     ```json
     {
       "title": title,
       "description": description || "",
       "status": status || "to-do",
       "priority": priority || "no-priority",
       "type": type || "task",
       "startDate": startDate || undefined,
       "dueDate": dueDate || undefined,
       "userId": kaneoUserId || undefined,
       "labelIds": labelIds || []
     }
     ```
  5. Gửi tin nhắn phản hồi thành công hoặc lỗi qua Slack chat cho người gửi.

---

### 7. Kiểm thử tích hợp và kiểm chứng End-to-End [TASK-07]
- **Mục tiêu**: Đảm bảo luồng tương tác chọn Workspace/Project diễn ra nhanh chóng, giao diện hiển thị đúng các nhãn dán, trạng thái của từng dự án và lưu trữ thành công trên Kaneo.
- **Logic thực hiện**:
  1. Kiểm tra luồng gọi API và kiểm tra tốc độ phản hồi các hành động `block_actions` trong giới hạn 3 giây của Slack.
  2. Tạo thử task mới trên Slack -> Kiểm tra trên Web Kaneo xem đầy đủ các thông tin: tiêu đề, mô tả, ngày bắt đầu/kết thúc, nhãn dán, độ ưu tiên, trạng thái, người thực hiện có chính xác hay không.

---

## 4. ĐÁNH GIÁ VÀ THIẾT KẾ UI/UX TƯƠNG ĐỒNG KANEO

### Phân tích so sánh UI/UX:
* **Triết lý của Kaneo Web**: Giao diện tạo task trên Kaneo cực kỳ tối giản. Tiêu đề và Mô tả nằm nổi bật ở vùng nhập liệu chính, trong khi các thuộc tính (Status, Type, Priority, Assignee, Dates, Labels) được gom gọn thành một hàng nút (Pills/Buttons) nằm ngang ở cạnh dưới. Thiết kế này giúp người dùng không bị ngợp và dễ dàng tập trung.
* **Hạn chế của Slack Block Kit**: Slack Modals mặc định hiển thị theo dạng xếp chồng dọc (vertical stack). Nếu xếp dọc liên tiếp 11 trường nhập liệu, giao diện sẽ cực kỳ dài, rối mắt và bắt buộc cuộn chuột rất nhiều.
* **Giải pháp tối ưu hóa trên Slack**:
  1. **Phân cấp thông tin (Visual Hierarchy)**:
     - Đặt các trường thiết lập nguồn (**Workspace** & **Project**) lên đầu để làm tiền đề lọc dữ liệu.
     - Tiếp theo là thông tin cốt lõi (**Task Title** & **Description**).
     - Phân tách phần thuộc tính bằng một đường kẻ `divider`.
  2. **Tiết kiệm chiều cao Modal**:
     - Gom **Start Date** và **Due Date** nằm chung trên một dòng bằng cách sử dụng Block `actions` chứa 2 `datepicker`.
  3. **Đồng bộ hóa nhận diện thương hiệu (Visual Cues)**:
     - Sử dụng emoji biểu tượng tương ứng với các icon trên giao diện Kaneo Web để tạo cảm giác quen thuộc cho người dùng.
  4. **Chỉ dẫn động (Dynamic Guide Placeholders)**:
     - Khi chưa chọn Workspace: Dropdown Project và Labels hiển thị placeholder `⚠️ Chọn Workspace trước...` và ở trạng thái tạm khóa.
     - Khi chưa chọn Project: Dropdown Status hiển thị placeholder `⚠️ Chọn Project trước...` và ở trạng thái tạm khóa.
## 4. ĐÁNH GIÁ VÀ THIẾT KẾ UI/UX TƯƠNG ĐỒNG KANEO (CẬP NHẬT)

### Phân tích so sánh UI/UX:
* **Triết lý của Kaneo Web**: Giao diện tạo task trên Kaneo cực kỳ tối giản, sử dụng **Tiếng Anh** cho tất cả các nhãn (labels). Tiêu đề và Mô tả nằm nổi bật ở vùng nhập liệu chính, trong khi các thuộc tính (Type, Priority, Assignee, Dates, Labels) được gom gọn thành một hàng nút nằm ngang ở cạnh dưới. Trạng thái (Status) mặc định khi tạo mới luôn là **to-do** (không cho phép người dùng thay đổi lúc tạo).
* **Giải pháp tối ưu hóa trên Slack**:
  1. **Ngôn ngữ**: Sử dụng Tiếng Anh cho toàn bộ giao diện (Title, Labels, Placeholders, Buttons) tương tự Kaneo Web.
  2. **Hiển thị Project & Labels**: Để tránh lỗi thiếu hụt giao diện (Project/Labels biến mất khi mở modal), bot sẽ **tự động chọn Workspace đầu tiên** ngay khi mở modal, đồng thời tải sẵn các Project và Labels của Workspace này để hiển thị ngay lập tức.
  3. **Loại bỏ trạng thái (Status)**: Trạng thái của task khi tạo mới trên Slack sẽ mặc định gửi là `to-do`. Do đó, loại bỏ dropdown Status khỏi giao diện Modal để tối giản hóa thiết kế theo đúng yêu cầu.
  4. **Phân cấp thông tin (Visual Hierarchy)**:
     - Đặt các trường thiết lập nguồn (**Workspace** & **Project**) lên đầu.
     - Tiếp theo là thông tin cốt lõi (**Task Title** & **Description**).
     - Phân tách phần thuộc tính bằng một đường kẻ `divider`.
  5. **Tiết kiệm chiều cao Modal**:
     - Gom **Start Date** và **Due Date** nằm chung trên một dòng bằng cách sử dụng Block `actions` chứa 2 `datepicker`.
  6. **Đồng bộ hóa nhận diện thương hiệu (Visual Cues)**:
     - Sử dụng emoji biểu tượng tương ứng với các icon trên giao diện Kaneo Web.

### Chi tiết cấu trúc các Block trong Slack Modal (English Version):

| Khối Block | Loại Block Element | Tên trường hiển thị trên Slack | Vai trò & Logic hiển thị |
| :--- | :--- | :--- | :--- |
| **Header** | `section` (markdown) | **🏢 General Settings** | Nhóm cấu hình Workspace và Project |
| **Input 1** | `static_select` | `🏢 Workspace` | Tải danh sách khi mở modal, tự động chọn Workspace đầu tiên |
| **Input 2** | `static_select` | `📁 Project` | Hiển thị danh sách project thuộc Workspace đang chọn |
| **Divider** | `divider` | — | Ngăn cách cấu hình dự án với nội dung task |
| **Input 3** | `plain_text_input` | `📌 Task Title` | Nhập tiêu đề task (Bắt buộc) |
| **Input 4** | `plain_text_input` (multiline) | `📝 Description (optional)` | Nhập mô tả công việc (Tùy chọn) |
| **Divider** | `divider` | — | Ngăn cách phần nội dung với phần thuộc tính |
| **Header** | `section` (markdown) | **⚙️ Properties** | Nhóm các thông tin phân loại và phân công |
| **Input 5** | `static_select` | `🏷️ Type` | Tải động từ API `task-types` (Mặc định: Task) |
| **Input 6** | `static_select` | `🚨 Priority` | Tải động từ API `priorities` (Mặc định: No priority) |
| **Input 7** | `users_select` | `👤 Assignee` | Tự động ánh xạ Slack User sang Kaneo Assignee |
| **Actions (Input 8 & 9)** | 2 x `datepicker` trên 1 hàng | `📅 Start date` & `📅 Due date` | Đặt chung trên một dòng để tiết kiệm không gian |
| **Input 10** | `multi_static_select` | `🏷️ Labels` | Tải động từ Workspace Labels (Tùy chọn chọn nhiều) |

---

## 5. DỮ LIỆU TRẠNG THÁI TRUNG GIAN (PRIVATE METADATA)
Sử dụng trường `private_metadata` trong modal để lưu trữ các thông tin trạng thái:
```json
{
  "selected_workspace_id": "ws_xxxx",
  "selected_project_id": "proj_yyyy",
  "channel_id": "Cxxxxxx",
  "trigger_id": "xxxxx"
}
```
Điều này đảm bảo khi bot nhận sự kiện `workspace_select` hay `project_select` và gọi `client.views.update`, bot vẫn giữ nguyên ngữ cảnh kênh chat ban đầu để gửi tin nhắn thông báo kết quả sau khi submit thành công.

---

## 6. PHƯƠNG PHÁP LẤY DỮ LIỆU ĐỘNG: PHƯƠNG ÁN 3 - CACHE BỘ NHỚ TẠM (IN-MEMORY CACHING) (CẬP NHẬT)

Sau khi đánh giá kỹ lưỡng các phương án thiết kế luồng dữ liệu động:
* **Phương án 1 (Call API 1 lần duy nhất lấy toàn bộ dữ liệu của tất cả Workspace/Project)**: Bị loại bỏ do dữ liệu quá lớn, dễ làm quá tải gói tin và vượt quá giới hạn 3KB `private_metadata` của Slack khi lưu trạng thái.
* **Phương án 2 (Call API Kaneo mỗi lần thay đổi dropdown mà không cache)**: Bị loại bỏ vì độ trễ mạng khi thay đổi Workspace/Project có thể vượt quá giới hạn phản hồi 3 giây của Slack, gây ra lỗi timeout trên Slack Client.

Chúng tôi chính thức lựa chọn và triển khai **Phương án 3: Lấy dữ liệu động kết hợp Cache bộ nhớ tạm (In-Memory Caching)** ngay trên Slack Bot Middleware. Để tối ưu hoá tối đa trải nghiệm người dùng và triệt tiêu hoàn toàn độ trễ khi chuyển đổi Workspace/Project trên Slack, chúng tôi áp dụng cơ chế **Preload Cache khi mở Modal**:

### Cơ chế hoạt động:
1. **Preload dữ liệu khi mở Modal**:
   - Khi người dùng click nút tạo task, Bot sẽ gọi đồng thời 2 API gom cụm dữ liệu trên Kaneo Backend:
     - `GET /api/integration/projects/grouped`: Trả về toàn bộ dự án đang hoạt động của người dùng, phân nhóm theo từng `workspaceId`.
     - `GET /api/integration/labels/grouped`: Trả về toàn bộ nhãn dán đang hoạt động, phân nhóm theo từng `workspaceId`.
   - Bot lập tức phân tách và lưu trữ các mảng dữ liệu này vào bộ nhớ cache local (`projectsCache` và `labelsCache` theo khoá tương ứng là `workspaceId` hoặc `projectId`) với thời gian sống (TTL - 5 phút).
2. **Luồng tương tác tức thời (Instant Interactive Updates)**:
   - Khi người dùng chuyển đổi Workspace hoặc Project, Bot sẽ lấy trực tiếp dữ liệu từ local cache thay vì call API sang Kaneo Backend.
   - Hành động này đạt thời gian phản hồi siêu tốc (< 50ms) và loại bỏ hoàn toàn nguy cơ timeout 3 giây của Slack.
3. **Cơ chế Fallback (Cache Miss)**:
   - Nếu dữ liệu trong Cache hết hạn (hơn 5 phút) hoặc bị Cache Miss vì bất kỳ lý do gì, Bot vẫn giữ luồng gọi API đơn lẻ (`GET /api/integration/projects?workspaceId=...` và `GET /api/integration/projects/:projectId/labels`) để bổ sung dữ liệu vào Cache.

### Lợi ích:
* **Tốc độ phản hồi tức thì**: Chuyển đổi Workspace/Project phản hồi ngay lập tức do không có độ trễ mạng, triệt tiêu lỗi interactive timeout.
* **Giảm tải cho Backend**: Chỉ thực hiện 1 đợt truy vấn gom cụm duy nhất khi mở Modal thay vì liên tục gọi API mỗi khi click đổi dropdown.
* **Đảm bảo an toàn**: Metadata của Slack (`private_metadata`) chỉ lưu `channel_id` (< 100 bytes), không chứa danh sách dự án hay nhãn dán, tuyệt đối an toàn với giới hạn 3KB.


