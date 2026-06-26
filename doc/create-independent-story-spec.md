# ĐẶC TẢ PHƯƠNG PHÁP XỬ LÝ (TECHNICAL SPECIFICATION)
## Tính năng: Tạo Story độc lập & Quản lý Quan hệ Cha/Con (Parent/Child)

Tài liệu này đặc tả chi tiết giải pháp kỹ thuật để phát triển tính năng **Tạo Story độc lập** trực tiếp từ Tab Task và tính năng **Quản lý Quan hệ Cha/Con** linh hoạt trực tiếp tại màn hình chi tiết công việc (Task Properties Block).

---

## 1. PHÂN TÍCH YÊU CẦU & QUY TẮC NGHIỆP VỤ

### 1.1. Luồng Tạo Mới Story Độc Lập
- Cho phép tạo nhanh các loại Issue: `Story, Task, Bug, Bug UAT, Change Request, Other`.
- Mặc định, tất cả các Issue tạo từ Tab Task đều là các bản ghi độc lập (các trường liên kết như `Epic Link` và `Parent ID` được để trống - `null`).
- Thêm trường **Parent** trong form tạo mới (nằm phía sau/dưới nhãn Labels, có biểu tượng `Network` và hiển thị mặc định `"Parent (None)"` khi không có giá trị gán) để người dùng tùy chọn gán cha thủ công (tuân thủ quy tắc phân cấp).
- **Văn bản thay đổi**:
  - Breadcrumb: `New Task` => `New Issue`
  - Tiêu đề: `Task Title` => `Title`
  - Place-holder: `Add a description for your task…` => `Add a description for your issue…`
  - Nút: `Create Task` => `Create`
- Nút "Create" luôn ở trạng thái kích hoạt (Enable), nhưng bị vô hiệu hóa (disabled/làm mờ) khi trường tiêu đề trống.

### 1.2. Tính năng Quản lý Quan hệ Cha/Con Tại Màn Hình Chi Tiết
- **Vị trí**: Thiết kế mục **Parent** nằm tại khối Thuộc tính (Properties Block) bên phải của màn hình chi tiết (phía sau trường nhãn Label). Khi không có giá trị hiển thị nhãn "Parent (None)" kèm biểu tượng `Network`, khi có giá trị hiển thị nhãn của Parent kèm biểu tượng `Network`.
- **Ràng buộc loại Cha hợp lệ (BR-02 - Parent Matrix Rule)**:
  - **Epic**: Không được phép chọn ticket cha (mục Parent bị ẩn hoặc vô hiệu hóa hoàn toàn).
  - **Story**: Chỉ cho phép chọn cha là ticket loại **Epic**.
  - **Task / Bug / Change Request / Bug UAT / Other**: Cho phép chọn cha là ticket loại **Epic** hoặc **Story**.
  - **Sub-task**: Cho phép chọn cha là ticket loại **Task / Bug / Change Request / Bug UAT / Other**.
- **Cơ chế cập nhật**:
  - Cho phép thay thế cha cũ khi chọn cha mới (Single Parent Constraint - BR-03).
  - Lọc cứng (Hard-Filter): Chỉ hiển thị các ticket thuộc cùng dự án (Same Project Scope - BR-04).
  - Bản ghi cập nhật được ghi nhận vào lịch sử hành động (Activity Log).
- **Trình lọc trạng thái Done**:
  - Hỗ trợ checkbox `"Show done issue"` (mặc định không check, không hiển thị ticket đã Done). Khi tích chọn, danh sách hiển thị cả ticket đã Done.
- **Xóa liên kết [x]**:
  - Khi đã có cha gán sẵn, xuất hiện biểu tượng nút `[x]` nhỏ ở cuối nhãn. Click vào nút này sẽ trực tiếp xóa bỏ liên kết cha/con (đưa Parent về `null`).
- **Phản ánh hai chiều**:
  - Mối quan hệ được gán phản ánh chính xác tại cây cấu trúc phân cấp ở tab Epic.

---

## 2. PHƯƠNG ÁN XỬ LÝ CHI TIẾT (TECHNICAL SPECIFICATION)

### 2.1. Hợp Lệ Hóa Dữ Liệu Ở Backend API
1. **File**: [validate-task-fields.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/api/src/task/validate-task-fields.ts)
   - Thêm `"other"` vào danh sách `VALID_TASK_TYPES`.
   - Cập nhật hàm `assertValidTaskHierarchy` hỗ trợ kiểm tra loại `"other"`: bắt buộc phải nằm dưới `story` hoặc `epic` (nếu gán parent).
   - Cho phép `subtask` nhận parent có type là `"other"`.
2. **File**: [update-task.ts (Fetcher)](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/fetchers/task/update-task.ts)
   - Bổ sung `type` và `parentId` vào JSON payload trong hàm `updateTask` để sửa lỗi các thuộc tính này bị mất khi cập nhật bản nháp (Draft Task).
3. **Đồng bộ hóa dữ liệu Tab Epics (React Query Invalidation)**:
   - Cập nhật các mutation hooks để tự động invalidate cache `["epics"]` khi có thay đổi, đảm bảo giao diện cây phân cấp và tiến trình (progress) của Epic cập nhật tức thời mà không cần reload trang:
     - [use-create-task.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/hooks/mutations/task/use-create-task.ts): Invalidate `["epics", variables.projectId]` khi tạo task mới.
     - [use-delete-task.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/hooks/mutations/task/use-delete-task.ts): Invalidate `["epics", data.projectId]` khi xóa task.
     - [use-bulk-operations.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/hooks/mutations/task/use-bulk-operations.ts): Invalidate `["epics"]` khi thay đổi trạng thái/xóa hàng loạt.
     - [use-move-task.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/hooks/mutations/task/use-move-task.ts): Invalidate `["epics", result.sourceProjectId]` và `["epics", result.destinationProjectId]` khi chuyển dự án.

---

### 2.2. Giao Diện Người Dùng & Các Component (Frontend Client)

#### A. Cập Nhật Kiểu TypeScript & Badge
- **File**: [index.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/types/task/index.ts)
  - Thêm `"other"` vào union type `TaskType`.
- **File**: [task-type-badge.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/task/task-type-badge.tsx)
  - Thêm `"other"` vào `TYPE_CONFIG` với màu tím nhạt và biểu tượng `HelpCircle`.

#### B. Component Chọn Parent Tái Sử Dụng (TaskParentPopover)
- **File Mới [NEW]**: [task-parent-popover.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/task/task-parent-popover.tsx)
  - Thiết kế popover tương thích với hệ thống popover hiện tại.
  - Sử dụng hook `useGetTasks(projectId)` để fetch danh sách ticket trong dự án.
  - Bộ lọc cứng theo BR-02:
    - Nếu task hiện tại là `story`: Lọc ứng viên có `type === "epic"`.
    - Nếu task hiện tại là `task | bug | change_request | uat_bug | other`: Lọc ứng viên có `type === "epic" || type === "story"`.
    - Nếu task hiện tại là `subtask`: Lọc ứng viên có `type === "task" || type === "bug" || type === "change_request" || type === "uat_bug" || type === "other"`.
    - Epic: Popover này sẽ bị ẩn/vô hiệu hóa.
  - Sắp xếp: Sắp xếp theo thứ tự cập nhật mới nhất (`updatedAt` hoặc `createdAt` giảm dần).
  - Tích hợp ô input tìm kiếm (chấp nhận tìm theo Summary hoặc Key `SLUG-Number`). Khi mở popover, ô tìm kiếm được pre-fill bằng thông tin parent hiện đang chọn, tự động bôi đen (select) toàn bộ nội dung khi focus, và hiển thị icon `x` bên phải để người dùng click xóa nhanh parent (parentId chuyển về `null`).
  - Loại bỏ tùy chọn gán "No parent (Independent)" ở dưới danh sách ứng viên (sử dụng icon `x` trong ô input để xóa).
  - Checkbox "Show done issue":
    - Trạng thái state `showDone` (mặc định là `false`).
    - Nếu `showDone` là `false`, lọc bỏ các task có `status === "done"`.
  - Hỗ trợ nút `[x]` ở nhãn hiển thị khi đã chọn để xóa quan hệ trực tiếp (set `parentId` về `null`).

#### C. Tích Hợp Vào Task Properties Sidebar (Màn hình chi tiết)
- **File**: [task-properties-sidebar.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/task/task-properties-sidebar.tsx)
  - Đặt trường Parent nằm phía sau/dưới trường Label.
  - Bọc bằng `TaskParentPopover` truyền `task` và `workspaceId`.
  - Ẩn/vô hiệu hóa hoàn toàn trường Parent nếu `task.type === "epic"`.
  - Đảm bảo hiển thị nhãn của Parent hiện tại dưới dạng: `[Network icon] Parent_Key: Parent_Title` (hoặc `Parent (None)` nếu không gán) kèm nút `[x]` để xóa nhanh.

#### D. Tích Hợp Vào Hộp Thoại Tạo Mới (CreateTaskModal)
- **File**: [create-task-modal.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/shared/modals/create-task-modal.tsx)
  - Mở rộng danh sách `WORK_ITEM_TYPES` chứa cả `story` và `other`.
  - Tích hợp Popover chọn Parent (áp dụng logic lọc tương tự `TaskParentPopover` nhưng hoạt động với state nội bộ của form).
  - Vị trí: Đặt selector chọn Parent ở sau selector chọn Labels (trong hàng các nút thuộc tính inline), hiển thị biểu tượng `Network` và nhãn `Parent (None)` mặc định (hoặc `{Key}: {Title}` khi có giá trị).
  - Đồng bộ logic: Đổi `taskType` tự động kiểm tra và reset `parentId` về `null` nếu cha hiện tại không còn thỏa mãn phân cấp.
  - Đảm bảo `handleSubmit` gửi đầy đủ `parentId` và `type` khi lưu và cập nhật bản nháp.

#### E. Loại Bỏ Nút Archive
- **File**: [column-header.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/kanban-board/column/column-header.tsx)
  - Thay vì xóa bỏ, tiến hành comment lại khối code hiển thị nút Archive (dòng 64-73) và thêm dòng chú thích `// TODO: Remove archive button if no longer needed` để phục vụ dọn dẹp sau này.

---

### 2.3. Bản Dịch & Bản Địa Hóa (Localization)

Cập nhật tệp tin `en-US.json` (và các file ngôn ngữ khác tương ứng):
- `common:modals.createTask.title`: `"New Issue"`
- `common:modals.createTask.breadcrumbTask`: `"ISSUE"`
- `common:modals.createTask.taskTitlePlaceholder`: `"Title"`
- `common:modals.createTask.descriptionPlaceholder`: `"Add a description for your issue..."`
- `common:modals.createTask.createButton`: `"Create"`
- Bổ sung dịch nghĩa Parent:
  - `tasks.properties.parent`: `"Parent"`
  - `tasks.properties.searchParent`: `"Search parent issue..."`
  - `tasks.properties.noParent`: `"No parent (Independent)"`
  - `tasks.properties.noParentsFound`: `"No eligible parent issues found"`
  - `tasks.properties.showDone`: `"Show done issues"`
  - `tasks.types.other`: `"Other"`

---

## 3. KỊCH BẢN NGHIỆM THU (ACCEPTANCE CRITERIA)

### AC1: Gán Parent tại màn hình Chi Tiết thành công
- **Given**: Task 'TASK-01' đang có parent là 'STORY-10'.
- **When**: Click vào mục Parent ở sidebar phải, danh sách hiển thị, chọn 'STORY-20'.
- **Then**: `parentId` cập nhật thành 'STORY-20', liên kết với 'STORY-10' bị hủy. Nhãn hiển thị `'STORY-20'`.

### AC2: Hủy Parent qua nút [x] tại màn hình Chi Tiết
- **Given**: Task 'TASK-01' đang hiển thị parent 'STORY-20'.
- **When**: Click vào biểu tượng `[x]` nhỏ ở cuối nhãn hiển thị.
- **Then**: Liên kết cha bị xóa hoàn toàn, mục Parent trở về trạng thái trống `"None"`.

### AC3: Epic không hiển thị mục Parent
- **Given**: Epic 'EPIC-99' đang mở ở màn hình chi tiết.
- **When**: Người dùng kiểm tra khối thuộc tính bên phải.
- **Then**: Trường Parent bị ẩn hoặc không thể tương tác (Read-only/Disabled).

### AC4: Tìm kiếm lọc Done issues
- **Given**: Người dùng click vào mục Parent, Epic 'EPIC-05' đã Done.
- **When**: Không check checkbox "Show done issue".
- **Then**: 'EPIC-05' không xuất hiện trong dropdown.
- **When**: Tích chọn checkbox "Show done issue".
- **Then**: 'EPIC-05' xuất hiện trong danh sách dropdown.

---

## 4. RÀNG BUỘC GIAO DIỆN & DỮ LIỆU (UI & DATA RULES)
- **Nút "Create" tại Tab Task (Thanh công cụ BoardToolbar)**:
  - Vị trí: Đặt ngay phía sau nút **Sort** trong thanh công cụ.
  - Thiết kế: Nút có nền đen chữ trắng, biểu tượng dấu cộng `Plus` (`+ Create`).
  - Trạng thái: Luôn luôn hiển thị ở trạng thái kích hoạt (Enable). Khi người dùng click, mở trực tiếp hộp thoại `CreateTaskModal` để tạo mới issue.
- **Phương pháp xử lý (Technical implementation)**:
  - Bổ sung thuộc tính `onCreateTask?: () => void` vào `BoardToolbarProps` của component [board-toolbar.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/components/board/board-toolbar.tsx).
  - Truyền hàm callback `() => setIsTaskModalOpen(true)` từ file route [board.tsx](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/board.tsx).
  - Sử dụng Tailwind class: `bg-foreground text-background font-semibold hover:bg-foreground/90 transition-colors` để đảm bảo nút hiển thị đúng nền đen chữ trắng theo thiết kế.
