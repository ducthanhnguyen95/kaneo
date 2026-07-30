# TÀI LIỆU PHÂN TÍCH VÀ ĐẶC TẢ HỆ THỐNG WORKFLOW CHUYÊN BIỆT & KANBAN BOARD CHUẨN HÓA

Tài liệu này được biên soạn nhằm phân tích yêu cầu nghiệp vụ, đề xuất kiến trúc hệ thống (CSDL & Giao diện), và tổng hợp các câu hỏi cần làm rõ trước khi tiến hành thực hiện chức năng.

---

## 1. THIẾT KẾ CƠ SỞ DỮ LIỆU (DATABASE SCHEMA DESIGN)

Hiện tại, trạng thái của Task được lưu dưới dạng trường `status` (text) và liên kết với bảng `columnTable` (bảng cột của từng dự án). Bảng cột này hiện không phân biệt theo Issue Type.

Để đáp ứng cấu hình luồng trạng thái riêng biệt cho từng Issue Type ở cấp Workspace (kế thừa) hoặc cấp Project (tùy biến), chúng tôi đề xuất cấu trúc bảng mới như sau sử dụng **Drizzle ORM** trong `apps/api/src/database/schema.ts`:

### 1.1 Bảng `workflow_status` (Trạng thái Workflow)
Lưu trữ danh sách trạng thái của từng Issue Type cho cả cấp Workspace (Scheme) và cấp Project (Custom).

```typescript
export const workflowStatusTable = pgTable(
  "workflow_status",
  {
    id: text("id").$defaultFn(() => createId()).primaryKey(),
    scope: text("scope").notNull(), // 'workspace' hoặc 'project'
    workspaceId: text("workspace_id").references(() => workspaceTable.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projectTable.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // 'epic', 'story', 'task', 'bug', 'change_request', 'uat_bug', 'other', 'subtask'
    name: text("name").notNull(), // Tên của status (ví dụ: Backlog, Testing, Done)
    category: text("category").notNull(), // Nhóm danh mục: 'todo' | 'in_progress' | 'done'
    position: integer("position").notNull().default(0), // Thứ tự sắp xếp cột (trạng thái có position nhỏ nhất sẽ là mặc định khi tạo mới task)
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().$onUpdate(() => new Date()).notNull(),
  },
  (table) => [
    index("wf_status_workspace_idx").on(table.workspaceId),
    index("wf_status_project_idx").on(table.projectId),
  ]
);
```

### 1.2 Cập nhật bổ sung trên bảng `project`
Thêm cấu hình toggle bật/tắt kế thừa workflow hệ thống:
- `applyWorkflowScheme` (boolean): Mặc định `true` cho dự án mới, `false` cho các dự án đã tồn tại.

### 1.3 Cơ chế hoạt động của Database đáp ứng Yêu cầu Nghiệp vụ
Thiết kế database trên sử dụng cơ chế lưu trữ hợp nhất (Single-Table Inheritance Pattern) kết hợp cột điều hướng `scope`. Điều này giải quyết trọn vẹn và an toàn tất cả các kịch bản sử dụng:

1. **Khi tạo một Workspace mới (Workspace Defaults)**:
   - Hệ thống sẽ tự động chạy script seeding để tạo danh sách trạng thái mặc định cho cả 8 loại `type` (Epic, Story, Task, Bug, v.v.).
   - Các bản ghi này được lưu vào bảng `workflow_status` với:
     - `scope = 'workspace'`
     - `workspaceId = '[Workspace_ID_Mới]'`
     - `projectId = null`
   - Quản trị viên (Workspace Admin) có toàn quyền Thêm/Sửa/Xóa các trạng thái này tại mục **Workspace Settings >> Workflow Schemes**.

2. **Cách xử lý đối với Dự án Cũ (Legacy Projects)**:
   - Các dự án đã tồn tại trước đó sẽ có trường `applyWorkflowScheme = false` trên bảng `project` (được thiết lập tự động qua DB Migration).
   - Hệ thống tự động di chuyển (migrate) danh sách cột hiện hữu của dự án đó thành các trạng thái tùy biến riêng cho dự án đó trong bảng `workflow_status` với:
     - `scope = 'project'`
     - `projectId = '[Dự_Án_Cũ_ID]'`
   - Nhờ vậy, **dự án cũ hoàn toàn độc lập**, không bị ảnh hưởng hay áp đặt bởi bất kỳ cấu hình mới nào từ Workspace Scheme. Dữ liệu task cũ được bảo toàn 100%.

3. **Cách xử lý đối với Dự án Mới tạo (Newly Created Projects)**:
   - Dự án mới được tạo sẽ mặc định có trường `applyWorkflowScheme = true`.
   - Khi hiển thị cột Kanban hay chọn trạng thái cho Task thuộc dự án mới này, hệ thống sẽ thực hiện câu lệnh SQL:
     ```sql
     SELECT * FROM workflow_status
     WHERE scope = 'workspace' AND workspace_id = '[Workspace_ID_Của_Dự_Án]';
     ```
    - **Đặc biệt**: Hệ thống **không tạo hay lưu thêm bất kỳ bản ghi nào** ở cấp Project khi dự án ở chế độ kế thừa. Dự án chỉ đọc trực tiếp dữ liệu tĩnh từ Workspace. Điều này giúp tối ưu hóa bộ nhớ và không phát sinh dữ liệu rác.

4. **Khi Dự án ngắt kết nối khỏi Workspace để tự tùy biến (Tắt Toggle -> Custom)**:
   - Khi quản trị viên dự án tắt toggle Apply Workflow Scheme (`applyWorkflowScheme` chuyển sang `false`):
     - Hệ thống thực hiện bản sao (clone) toàn bộ danh sách trạng thái hiện tại của Workspace Scheme tương ứng để ghi vào bảng `workflow_status` dưới cấu hình riêng của dự án:
       - Các bản ghi mới được tạo với `scope = 'project'` và `projectId = '[Dự_Án_ID]'`.
     - Kể từ đây, mọi thay đổi (thêm, sửa, xóa trạng thái, đổi tên cột, định cấu hình trạng thái mặc định của từng loại Issue Type) tại trang **Project Settings >> Workflow** sẽ chỉ tác động lên các bản ghi có `projectId = '[Dự_Án_ID]'`. Dự án chính thức có bộ Workflow chuyên biệt của riêng mình.

5. **Khi Dự án quay lại kế thừa Workspace (Bật lại Toggle -> Inherited)**:
   - Hệ thống sẽ gọi API kiểm tra xung đột giữa các custom status của dự án với Workspace Scheme.
   - Sau khi người dùng thực hiện ánh xạ (map) trạng thái các task bị lệch thông qua Modal và lưu lại thành công:
     - Hệ thống cập nhật trạng thái các task liên quan sang trạng thái mới của Workspace.
     - Xóa bỏ các bản ghi custom có `scope = 'project'` và `projectId = '[Dự_Án_ID]'` để dọn dẹp dữ liệu.
     - Cập nhật `applyWorkflowScheme = true`. Dự án quay lại truy vấn trực tiếp từ Workspace Scheme.

---


## 2. PHƯƠNG ÁN XỬ LÝ & KIẾN TRÚC UI-UX

### 2.1 Cài đặt Workspace Settings >> Workflow Scheme
- Thêm menu **Workflow Schemes** bên cột trái (phía dưới Audit Logs).
- Sử dụng Radix UI / Base UI Accordion hiển thị 8 Issue Types (mở mặc định `Story` theo AC-01).
- Trong mỗi accordion gồm:
  - **Statuses List**: Quản lý các trạng thái bằng danh sách kéo thả sắp xếp (dnd-kit). Dropdown chọn loại Category (To Do - xanh, In Progress - vàng, Done - xanh lá). Cho phép thêm/sửa/xóa status trực tiếp.
    - **Quy tắc validate trùng tên**: Tên trạng thái mới/sửa đổi phải là duy nhất trong phạm vi Issue Type. Khi so sánh trùng lặp, hệ thống sẽ loại bỏ toàn bộ khoảng trắng (bao gồm cả khoảng trắng ở giữa) và chuyển đổi về chữ viết thường (ví dụ: "To Do" và "todo" được xem là trùng lặp và sẽ bị từ chối).

### 2.2 Cài đặt Project Settings >> Workflow
- Bổ sung Switch toggle **Apply Workflow Scheme** (Áp dụng Workflow Scheme chung toàn hệ thống).
- **Khi BẬT (Kế thừa)**: Disable toàn bộ UI Accordion cấu hình workflow của dự án, hiển thị Badge "Đang khóa theo Scheme".
- **Khi TẮT (Tự cấu hình)**: Mở khóa các accordion, cho phép role owner, admin thay đổi trạng thái của dự án đó một cách độc lập.
- **Xử lý Xung Đột Trạng Thái (Modal Map Status)**:
  - Khi gạt toggle từ TẮT sang BẬT, hệ thống gọi API để quét kiểm tra xem dự án có tồn tại Task nào mang trạng thái custom không có trong Workflow Scheme hệ thống không.
  - Nếu có, hiển thị Modal **Resolve Status Conflicts**: liệt kê danh sách các Custom Status bị lệch và dropdown chọn Target Status (chỉ gồm các trạng thái thuộc Scheme của Issue Type đó).
  - Nhấn **Apply** sẽ gọi API thực hiện bulk update đổi trạng thái của các task bị lệch sang trạng thái mới đã map trước khi lưu cấu hình bật Scheme.

### 2.3 Hiển thị Kanban Board & Thao tác kéo thả
- **Vị trí hiển thị**: Kanban Board nằm trong tab **Tasks** (chế độ hiển thị **Board**) của dự án.
  - Route tương ứng: [board.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/board.tsx)
  - Component chính: [index.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/kanban-board/index.tsx)
- **Cấu trúc cột**: Kanban Board mặc định hiển thị đầy đủ tất cả các cột tương ứng với số lượng trạng thái khác nhau của dự án (ví dụ: tổng cộng 7 cột như trong hình: Draft, To Do, In Progress, In Review, Resolved, Testing, Done).
- **Quy tắc kéo thả động (Dynamic Column Hiding)**:
  - Khi người dùng click giữ và bắt đầu kéo thả (Drag Start) một Task có loại Issue cụ thể (ví dụ: Task có loại `Epic`, và `Epic` chỉ được cấu hình 3 trạng thái):
    - Hệ thống sẽ tự động quét và xác định danh sách các cột trạng thái thuộc Issue Type tương ứng của task đó.
    - Ẩn toàn bộ các cột trạng thái không thuộc Issue Type của Task (ví dụ: ẩn đi 4 cột không thuộc Epic).
    - 3 cột trạng thái còn lại sẽ được dồn sát lại với nhau để người dùng kéo thả dễ dàng và không bị kéo nhầm cột trạng thái không hợp lệ.
  - Khi người dùng thả chuột (Drag End/Drag Cancel): Tất cả các cột bị ẩn trước đó lập tức hiển thị trở lại bình thường.
- **Task Detail Modal**:
  - Bỏ đi phần nút bấm chuyển trạng thái ở góc trên/phần chi tiết. Việc thay đổi trạng thái sẽ được thực hiện thông qua kéo thả trực tiếp trên Kanban Board (hoặc qua dropdown chọn trạng thái tiêu chuẩn trong Modal chi tiết).

---

## 3. ĐÁNH GIÁ & CÁC CÂU HỎI CẦN LÀM RÕ (QUESTIONS FOR ALIGNMENT)

> [!IMPORTANT]
> Dưới đây là các điểm cần làm rõ và thống nhất trước khi tiến hành viết code:

### Câu hỏi 1: Cách xử lý dữ liệu và cấu hình mặc định cho các Dự án hiện tại (Migrations & Seeding)
- Khi áp dụng tính năng mới, các Dự án đã có từ trước (legacy projects) sẽ cấu hình toggle mặc định là **TẮT (Custom)**.
- 👉 **Đề xuất**: Tự động clone các cột hiện tại của dự án đó vào bảng `workflow_status` (phân bổ đều cho cả 8 loại Issue Types để đảm bảo tính liên tục của dữ liệu). Việc này giúp tránh trường hợp các task hiện tại bị mất trạng thái hoặc không hiển thị được do thiếu cấu hình workflow.

### Câu hỏi 2: Quy tắc quản lý trạng thái mặc định (BR-04)
- **Giải pháp**: Loại bỏ trường `isDefault`. Khi người dùng tạo mới task thuộc một Issue Type cụ thể, trạng thái khởi tạo mặc định sẽ được chọn tự động là **trạng thái có `position` nhỏ nhất (sắp xếp đầu tiên) trong nhóm `todo`** của Issue Type đó. Điều này giúp loại bỏ trường dữ liệu dư thừa.
- 👉 **Hành vi khi cập nhật**: Khi sắp xếp lại cột bằng kéo thả, trạng thái nào được đẩy lên đầu tiên trong nhóm To Do sẽ tự động trở thành trạng thái mặc định khi tạo mới task.

---

## 4. KẾ HOẠCH TRIỂN KHAI CHI TIẾT (IMPLEMENTATION PLAN)

```mermaid
graph TD
    A[Thiết kế database & Tạo Migration mới] --> B[Viết API quản lý Workflow Scheme & Custom Project Workflow]
    B --> C[Phát triển UI cấu hình Workflow ở Workspace Settings]
    C --> D[Phát triển UI cấu hình Workflow ở Project Settings & Modal giải quyết xung đột]
    D --> E[Cập nhật Kanban Board: Kéo thả động, tự ẩn/dồn cột dựa theo Issue Type]
    E --> F[Kiểm thử & Bàn giao]
```

### Các bước thực hiện chi tiết:

#### 1. Database (CSDL)
- [ ] **Task 1.1: Định nghĩa Schema Drizzle**
  - Thêm định nghĩa bảng `workflow_status` trong `apps/api/src/database/schema.ts` với các trường: `id`, `scope`, `workspaceId`, `projectId`, `type`, `name`, `category`, `position`, `createdAt`, `updatedAt` và các chỉ mục (indexes).
  - Thêm cột `apply_workflow_scheme` kiểu boolean vào bảng `projectTable` (mặc định là `true` cho các dự án mới tạo sau này, nhưng trong file migration phải đặt giá trị ban đầu là `false` cho các dự án đã tồn tại để tránh làm hỏng cấu hình cũ).
- [ ] **Task 1.2: Tạo & Chạy DB Migration**
  - Chạy lệnh sinh tệp migration mới.
  - Chạy migration để áp dụng thay đổi cấu trúc bảng lên PostgreSQL.

#### 2. Backend (API Services)
- [ ] **Task 2.1: API quản lý Workspace Workflow Scheme**
  - Viết API lấy danh sách trạng thái theo Issue Type của Workspace: `GET /api/workspaces/:workspaceId/workflow-scheme`.
  - Viết API lưu/cập nhật trạng thái của Workspace: `POST /api/workspaces/:workspaceId/workflow-scheme/statuses` (hỗ trợ validate duy nhất tên status trong cùng Issue Type không phân biệt khoảng trắng và chữ hoa/thường, và bắt buộc ít nhất 1 To Do làm mặc định).
- [ ] **Task 2.2: API quản lý Project Workflow**
  - Viết API lấy danh sách trạng thái của dự án: `GET /api/projects/:projectId/workflow`.
  - Viết API chỉnh sửa trạng thái custom cho dự án khi toggle tắt: `POST /api/projects/:projectId/workflow/statuses`.
  - Viết API cập nhật toggle kế thừa: `PATCH /api/projects/:projectId/workflow/toggle-scheme`.
    - **Khi tắt toggle (Custom)**: Thực hiện clone toàn bộ trạng thái hiện tại của Workspace Scheme sang project-level `workflow_status` (`scope = 'project'`) trước khi set `applyWorkflowScheme = false`.
    - **Khi bật toggle (Inherit)**: Nếu dự án không có task xung đột, thực hiện xóa dữ liệu custom project-level và set `applyWorkflowScheme = true`. Nếu có xung đột, yêu cầu frontend thực hiện qua API Resolve Conflicts.
- [ ] **Task 2.3: API Quét xung đột & Ánh xạ giải quyết xung đột**
  - Viết API quét xung đột trạng thái của các task khi chuẩn bị bật toggle Apply Workflow Scheme: `GET /api/projects/:projectId/workflow/check-conflicts`.
  - Viết API thực thi ánh xạ hàng loạt (Bulk Update) đổi trạng thái các task bị xung đột sang trạng thái mới của Scheme: `POST /api/projects/:projectId/workflow/resolve-conflicts`.
    - API này thực hiện cập nhật toàn bộ trạng thái task bị xung đột ➔ Xóa toàn bộ các bản ghi project-level custom workflow status ➔ Cập nhật `applyWorkflowScheme = true` cho dự án.
- [ ] **Task 2.4: Seeding / Clone dữ liệu tự động cho dự án hiện có**
  - Viết hàm tự động clone cấu hình cột hiện tại từ `columnTable` sang bảng `workflow_status` ứng với từng dự án đã có để tránh làm hỏng dữ liệu task cũ khi chuyển sang hệ thống mới.

#### 3. Frontend (Giao diện & Logic Client)
- [ ] **Task 3.1: Giao diện cấu hình Workspace Settings >> Workflow Scheme**
  - Thêm menu/trang cấu hình Workflow Scheme phía dưới Audit Logs.
  - Tạo UI Accordion hiển thị 8 Issue Types (mở mặc định Story).
  - Tích hợp giao diện quản lý Statuses List hỗ trợ sửa đổi tên, xóa, thêm, dropdown Category và kéo thả sắp xếp bằng `dnd-kit`.
- [ ] **Task 3.2: Giao diện cài đặt Project Settings >> Workflow & Resolve Conflicts Modal**
  - Thêm Switch toggle **Apply Workflow Scheme** vào trang cài đặt workflow dự án.
  - Phân quyền chỉ cho `owner` và `admin` bật/tắt toggle này.
  - Khi toggle BẬT, hiển thị giao diện ở chế độ Read-only kèm badge cảnh báo.
  - Tích hợp Modal **Resolve Status Conflicts**: hiển thị bảng conflict khi bật toggle (nhóm theo Issue Type, Current Status, Issue Count và dropdown chọn Target Status thuộc Scheme). Disable nút Apply cho tới khi hoàn tất ánh xạ.
- [ ] **Task 3.3: Kanban Board kéo thả động (Dynamic Column Hiding)**
  - Chỉnh sửa logic kéo thả trong `apps/web/src/components/kanban-board/index.tsx`:
    - Khi bắt đầu kéo task (`onDragStart`), lấy `type` của task đó.
    - Lọc và ẩn tất cả các cột trạng thái không thuộc `type` của task đang kéo, dồn sát các cột hợp lệ còn lại.
    - Khi thả hoặc hủy kéo (`onDragEnd`/`onDragCancel`), khôi phục hiển thị tất cả các cột của dự án như bình thường.
- [ ] **Task 3.4: Cập nhật Task Details Modal**
  - Loại bỏ các nút bấm chuyển trạng thái cũ trong modal chi tiết task [task-detail.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/task/task-detail.tsx). Chỉ cho phép đổi trạng thái thông qua kéo thả ngoài board hoặc dropdown tiêu chuẩn.

---

## 5. KẾ HOẠCH CHUYỂN ĐỔI HỆ THỐNG TỪ COLUMN SANG WORKFLOW_STATUS

Dưới đây là phương án xử lý chi tiết đối với dữ liệu cũ và danh sách các phần code cần cập nhật khi chuyển đổi hoàn toàn từ sử dụng bảng `column` sang bảng `workflow_status`.

### 5.1 Phân tích Phương án Lưu trữ Trạng thái trong Task & Đề xuất Cải tiến

Hiện tại có hai phương án thiết kế để định danh trạng thái (status) của Task khi chuyển đổi từ hệ thống cũ sang hệ thống mới:

| Tiêu chí | Phương án A: Lưu dạng Text (`status` string) | Phương án B: Lưu dạng ID (`status_id` tham chiếu tới `workflow_status.id`) |
| :--- | :--- | :--- |
| **Đổi tên Status** | **Phức tạp**: Khi đổi tên status ở cài đặt, bắt buộc phải chạy lệnh Bulk Update cập nhật tất cả giá trị text của các task thuộc loại Issue đó sang tên mới để tránh bị mồ côi (orphaned task). | **Dễ dàng & Tức thì**: Chỉ cần sửa cột `name` của bản ghi trong bảng `workflow_status`. Không cần thay đổi bất kỳ bản ghi nào trong bảng `task` vì task tham chiếu qua ID không đổi. |
| **Bật/Tắt Apply Scheme** | **Dễ dàng**: Khi bật/tắt toggle kế thừa, do tên các status giống nhau (ví dụ: "To Do"), task tự động ăn theo cấu hình mới mà không cần cập nhật dữ liệu. | **Cần cập nhật mapping**: Khi bật/tắt toggle, danh sách ID cũ bị xóa/thay thế, hệ thống cần chạy một lệnh cập nhật SQL để map `status_id` của task sang các ID mới tương ứng. |
| **Ràng buộc Dữ liệu (Data Integrity)** | **Kém**: Không có khóa ngoại ràng buộc ở DB. Code có thể vô tình ghi một chuỗi bất kỳ vào cột `status` khiến dữ liệu bị sai lệch. | **Rất tốt**: Ràng buộc khóa ngoại (`foreign key`) đảm bảo task luôn thuộc về một trạng thái hợp lệ tồn tại trong hệ thống. |
| **Tích hợp bên thứ ba (Webhooks, Import)** | **Đơn giản**: Chỉ cần truyền text `"To Do"`, `"Done"` là có thể map được ngay. | **Cần bước trung gian**: Đầu vào webhooks truyền text cần chạy qua một hàm phụ để truy vấn ra ID tương ứng của status đó trước khi ghi vào task. |

👉 **Đề xuất lựa chọn Phương án B (Lưu dạng ID - `status_id`)**: Đây là thiết kế chuẩn hóa CSDL (Database Normalization) được các hệ thống quản lý dự án lớn (như Jira, Linear) áp dụng. Phương án này đảm bảo tính nhất quán dữ liệu ở cấp cơ sở dữ liệu và giúp thao tác đổi tên status diễn ra an toàn, không tốn tài nguyên chạy Bulk Update trên hàng triệu task.

#### Chi tiết thay đổi Cấu trúc Cơ sở Dữ liệu (Schema Changes) theo Phương án B:

1. **Bảng `column` (Bị loại bỏ)**:
   - Loại bỏ hoàn toàn bảng `column` ra khỏi schema vì vai trò của nó đã được thay thế hoàn chỉnh bởi bảng `workflow_status`.

2. **Bảng `task`**:
   - Xóa cột `column_id` (tham chiếu cũ tới `column.id`).
   - Thêm cột `status_id` (text) liên kết khóa ngoại tới `workflow_status.id` kèm thuộc tính `onDelete: "restrict"` (hoặc tự động giải quyết thông qua nghiệp vụ).
   - Tiếp tục giữ lại cột `status` (text) để làm trường hiển thị dự phòng hoặc hỗ trợ hiển thị nhanh chóng không cần join bảng.

3. **Bảng `workflow_rule`**:
   - Thay đổi cột `column_id` thành `status_id` (text) tham chiếu trực tiếp đến `workflow_status.id`. Đối với webhooks tích hợp, API sẽ nhận diện tên text và phân giải (resolve) sang ID tương ứng của dự án trước khi lưu.

### 5.2 Phương án Di trú dữ liệu cũ (Legacy Data Migration)

Để bảo toàn dữ liệu cũ 100% khi chuyển sang cấu trúc ID-based, chúng ta sẽ chạy script di trú (Drizzle Migration / Startup Task) theo trình tự sau:

1. **Khởi tạo dữ liệu `workflow_status` cấp Project**:
   - Chuyển đổi toàn bộ các cột từ bảng `column` sang bảng `workflow_status` với `scope = 'project'` cho cả 8 loại Issue Type (đã chạy thành công ở bước di trú legacy projects).

2. **Cập nhật cột `status_id` cho toàn bộ các Task hiện tại**:
   - Dựa vào liên kết dự án, loại Task (`type`), và cột cũ (`column_id`), truy vấn ra ID của status mới tương ứng trong bảng `workflow_status` để cập nhật vào cột `status_id` của task:
     ```sql
     UPDATE task
     SET status_id = (
       SELECT ws.id 
       FROM workflow_status ws
       JOIN "column" c ON c.name = ws.name
       WHERE ws.project_id = task.project_id
         AND ws.type = task.type
         AND c.id = task.column_id
     )
     WHERE column_id IS NOT NULL;
     ```

3. **Di trú cấu hình Workflow Rules cũ**:
   - Ánh xạ tương tự để cập nhật `status_id` cho bảng `workflow_rule` dựa trên `column_id` cũ:
     ```sql
     UPDATE workflow_rule
     SET status_id = (
       SELECT ws.id 
       FROM workflow_status ws
       JOIN "column" c ON c.name = ws.name
       WHERE ws.project_id = workflow_rule.project_id
         AND c.id = workflow_rule.column_id
         LIMIT 1
     )
     WHERE column_id IS NOT NULL;
     ```

4. **Xóa dọn dẹp các cột và bảng cũ**:
   - Thực hiện câu lệnh Drizzle migration xóa bỏ cột `column_id` trên bảng `task`, cột `column_id` trên bảng `workflow_rule`, và xóa hoàn toàn bảng `column`.

### 5.3 Danh sách các API & Controller cần cập nhật trên Backend

1. **Task Controllers**:
   * [move-task.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/task/controllers/move-task.ts): Thay đổi logic tính toán vị trí, giới hạn kéo thả dựa trên bảng `workflow_status` thay vì bảng `column`.
   * [create-task.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/task/controllers/create-task.ts): Khi tạo mới task, lấy trạng thái mặc định (vị trí `position` nhỏ nhất thuộc nhóm `todo` của Issue Type đó trong bảng `workflow_status`).
   * [bulk-update-tasks.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/task/controllers/bulk-update-tasks.ts) & [update-task-status.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/task/controllers/update-task-status.ts): Xác thực trạng thái mới của task có tồn tại trong bảng `workflow_status` của dự án đối với Issue Type tương ứng hay không.

2. **Integration Plugins (Automation Rules)**:
   * Cập nhật các hàm xử lý webhooks tự động hóa của GitHub và Gitea để tự động di chuyển task sang tên trạng thái cấu hình trong rule:
     * [resolve-column.ts (GitHub)](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/plugins/github/utils/resolve-column.ts)
     * [resolve-column.ts (Gitea)](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/plugins/gitea/utils/resolve-column.ts)
     * [task-service.ts (GitHub)](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/plugins/github/services/task-service.ts)

### 5.4 Danh sách các Giao diện cần cập nhật trên Frontend

1. **Kanban Board Component**:
   * [index.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/kanban-board/index.tsx): Đọc danh sách cột động từ API `workflow_status` (theo Issue Type của task đang kéo) thay vì đọc danh sách cột tĩnh của dự án.
   * [board.tsx (Route)](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/board.tsx): Cập nhật query fetch columns để gọi API lấy trạng thái workflow thay vì lấy các cột cũ của dự án.

## 6. PHƯƠNG ÁN XỬ LÝ KHI XÓA STATUS ĐANG CHỨA TICKET (TỐI ƯU HÓA UI/UX)

### 6.1 Đánh giá các giải pháp

| Phương án | Ưu điểm | Nhược điểm | Đánh giá |
| :--- | :--- | :--- | :--- |
| **Phương án 1: Tự động chuyển về trạng thái mặc định (Auto-Fallback)** | - Đơn giản về mặt kỹ thuật.<br>- Không yêu cầu giao diện phức tạp. | - Trải nghiệm người dùng kém (UX kém).<br>- Người dùng không kiểm soát được ticket bị dời đi đâu (ví dụ: đang "In Review" bị đẩy về "To Do"). | Không tối ưu, dễ gây nhầm lẫn dữ liệu cho người sử dụng. |
| **Phương án 2: Hiển thị bảng/dialog ánh xạ thủ công (Resolve Conflicts Modal)** | - UX tuyệt vời (giống Jira, Linear).<br>- Người dùng có toàn quyền quyết định chuyển ticket sang trạng thái phù hợp. | - Phức tạp hơn ở cả Frontend và Backend.<br>- Cần xử lý kịch bản Workspace ảnh hưởng nhiều dự án. | **Tối ưu nhất**, đảm bảo dữ liệu luôn chính xác và nhất quán. |

### 6.2 Đề xuất Phương án tối ưu (Chọn Phương án 2)
Xây dựng cơ chế **Resolve Conflicts** tương ứng khi người dùng thực hiện xóa trạng thái trực tiếp trong luồng chỉnh sửa cấu hình Workflow:

#### Kịch bản 1: Xóa status ở cấu hình cấp Dự án (Project-level Workflow)
- **Mô tả**: Dự án đang ở chế độ Custom (không kế thừa Scheme). Người dùng xóa một status (ví dụ: `Pending`).
- **Luồng xử lý**:
  1. Khi người dùng click nút "Xóa" status trong danh sách, nếu phát hiện status đó đang có chứa ticket (check client-side hoặc gọi API check nhanh), hiển thị Modal **"Resolve Status Conflicts"** tương tự như khi bật Scheme.
  2. Modal hiển thị: *"Trạng thái 'Pending' đang có X ticket. Hãy chọn trạng thái đích để chuyển các ticket này sang:"* kèm một dropdown chứa các trạng thái còn lại của Issue Type đó trong dự án.
  3. Khi bấm Save, frontend gửi payload kèm theo mảng ánh xạ:
     ```json
     {
       "statuses": [...],
       "statusMappings": [
         { "fromStatusId": "pending_id", "toStatusId": "todo_id" }
       ]
     }
     ```
  4. Backend cập nhật các task theo `statusMappings` trước khi xóa bản ghi status cũ.

#### Kịch bản 2: Xóa status ở cấu hình cấp Workspace (Workspace-level Scheme)
- **Mô tả**: Quản trị viên xóa một status trong Workspace Scheme (ví dụ: `Backlog`).
- **Luồng xử lý**:
  1. Status bị xóa có thể đang chứa ticket ở nhiều dự án con khác nhau đang kế thừa Workspace Scheme này.
  2. Giao diện Workspace Settings hiển thị Modal thông báo tổng quát: *"Trạng thái 'Backlog' đang chứa tổng cộng Y ticket trên tất cả các dự án đang kế thừa. Chọn trạng thái trong Scheme để chuyển các ticket này sang:"* kèm dropdown danh sách các trạng thái còn lại trong Workspace Scheme của Issue Type đó.
  3. Khi bấm Save, frontend gửi payload chứa `statusMappings` lên API lưu Workspace Workflow.
  4. Backend chạy lệnh cập nhật SQL hàng loạt: tìm toàn bộ dự án thuộc workspace có `applyWorkflowScheme = true`, đổi toàn bộ `status_id` của các task trong các dự án đó đang trỏ tới status bị xóa sang status đích mới, sau đó xóa status cũ trong DB.

## 7. THUẬT TOÁN SẮP XẾP CỘT TRẠNG THÁI TỔNG HỢP (COMBINED KANBAN BOARD SORTING)

### 7.1 Thách thức
Trên màn hình Kanban Board tổng thể (hiển thị tất cả các loại Issue Type):
* CSDL lưu trữ `position` riêng biệt cho từng trạng thái của mỗi Issue Type.
* Vị trí của một trạng thái (ví dụ: `To Do`) có thể khác nhau giữa các Issue Type (ví dụ: Story có `To Do` ở vị trí 1, Epic có `To Do` ở vị trí 0).
* Một trạng thái có thể không tồn tại ở một số Issue Type.
* Do đó, nếu sắp xếp cột theo `position` thuần túy của một bản ghi ngẫu nhiên, thứ tự hiển thị cột sẽ bị xáo trộn và không phản ánh đúng ý đồ cấu hình của người dùng.

### 7.2 Đề xuất Thuật toán Sắp xếp tối ưu (Sort by Baseline Type + Relative Insertion)
Chúng tôi đề xuất thuật toán sắp xếp các cột Kanban tổng hợp bằng cách sử dụng cấu hình trạng thái của Issue Type `task` làm chuẩn (baseline) và chèn các trạng thái của các Issue Type khác vào dựa trên mối quan hệ tương đối:

1. **Xây dựng danh sách chuẩn (Baseline List)**: Lấy toàn bộ danh sách các trạng thái của Issue Type `task` được sắp xếp theo `position` tăng dần làm danh sách chuẩn ban đầu $L$.

2. **Chèn các trạng thái khác dựa vào vị trí tương đối**: Với mỗi Issue Type $T \neq \text{"task"}$, lấy danh sách trạng thái của nó được sắp xếp theo `position` tăng dần. Duyệt qua từng trạng thái $s$ của $T$:
   * Nếu trạng thái $s$ đã tồn tại trong $L$ (không phân biệt chữ hoa/thường và khoảng trắng), bỏ qua.
   * Nếu $s$ chưa tồn tại trong $L$, ta tìm vị trí thích hợp để chèn $s$ vào $L$:
     * **Tìm trạng thái kề trước (Predecessor)**: Tìm trạng thái $p$ kề trước $s$ trong Issue Type $T$ mà $p$ đã tồn tại trong $L$.
       - Nếu tìm thấy $p$: Xác định chỉ mục $idx(p)$ của $p$ trong $L$. Đếm số lượng trạng thái mới $c$ của Issue Type $T$ nằm giữa $p$ và $s$ (bao gồm cả $s$). Chèn $s$ vào $L$ tại vị trí $idx(p) + c$.
     * **Tìm trạng thái kề sau (Successor) nếu không có kề trước**: Tìm trạng thái $q$ kề sau $s$ trong Issue Type $T$ mà $q$ đã tồn tại trong $L$.
       - Nếu tìm thấy $q$: Xác định chỉ mục $idx(q)$ của $q$ trong $L$. Đếm số lượng trạng thái mới $c$ của Issue Type $T$ nằm giữa $s$ and $q$ (bao gồm cả $s$). Chèn $s$ vào $L$ tại vị trí $\max(0, idx(q) - c + 1)$.
     * **Nếu không có cả kề trước và kề sau**: Chèn $s$ vào cuối danh sách $L$.

3. **Kết quả**: Thứ tự các phần tử trong danh sách $L$ sau khi duyệt qua toàn bộ các Issue Type chính là thứ tự hiển thị cột Kanban Board tổng hợp cuối cùng.




### 7.3 Sắp xếp cột trong quá trình Kéo thả (Kanban Drag-and-Drop Columns Sorting)
Khác với chế độ hiển thị tổng hợp, khi người dùng thực hiện **kéo thả** một ticket cụ thể:
1. **Lọc cột theo Type**: Kanban Board lọc và chỉ hiển thị các cột trạng thái hợp lệ của riêng Issue Type đó (ví dụ: kéo ticket Story thì chỉ hiện các cột hợp lệ của Story).
2. **Sắp xếp theo vị trí thực tế của Type (Type-specific Position)**:
   * Không áp dụng vị trí trung bình (Average Position).
   * Thay vào đó, thứ tự các cột hiển thị khi kéo thả sẽ được sắp xếp tăng dần theo đúng trường `position` của trạng thái đó trong cấu hình riêng biệt của Issue Type đang được kéo thả.
   * Điều này đảm bảo trải nghiệm kéo thả tự nhiên, đúng thứ tự quy trình nghiệp vụ đã được định nghĩa cho Issue Type cụ thể đó.
