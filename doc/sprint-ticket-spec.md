# Đặc tả Thiết kế & Phương án Kỹ thuật: Thêm/Bỏ bớt Ticket vào Sprint (Tab Backlog & Chi tiết Ticket)

Tài liệu này đề xuất phương án kỹ thuật và kế hoạch triển khai tính năng **Thêm/Bỏ bớt Ticket vào Sprint** đáp ứng đầy đủ các Quy tắc Nghiệp vụ (Business Rules - BR) và Tiêu chí Nghiệm thu (Acceptance Criteria - AC) liên quan đến quản lý chu kỳ Sprint.

---

## 1. Phân Tích Yêu Cầu Nghiệp Vụ (Requirements Analysis)

### 1.1. Luồng Thêm Ticket vào Sprint
Cho phép gán một hoặc nhiều ticket vào một Sprint cụ thể bằng 3 điểm chạm (Touchpoints):
1. **Thao tác Kéo thả (Drag & Drop) ngoài giao diện Backlog**:
   - Người dùng nhấn giữ 1 ticket từ Backlog (Planned) hoặc từ một Sprint block khác, kéo thả vào Sprint đích (BR-08: Chỉ xử lý kéo thả đơn thẻ, không kéo hàng loạt).
   - Hệ thống cập nhật trường `sprintId` của ticket thành ID của Sprint đích, đồng thời chuyển trạng thái của ticket từ `planned` sang `to-do` (để hiển thị trên bảng Board) nếu kéo từ Backlog vào.
2. **Chọn Sprint trong màn hình chi tiết Ticket (Task Details)**:
   - Trong Task Details, trường **Sprint** hiển thị dưới dạng Dropdown Select (6.1).
   - **Quy tắc Dropdown (BR-07)**:
     - Giá trị mặc định là "No sprint".
     - Lựa chọn "No sprint" luôn được cố định ở đầu danh sách.
     - Chỉ hiển thị các Sprint **chưa kết thúc** (trạng thái `planned` hoặc `active`), loại trừ các Sprint có trạng thái `completed`.
     - Sắp xếp các Sprint còn lại theo thứ tự thời gian tạo giảm dần (`createdAt` desc - từ mới nhất đến cũ nhất).
   - Lưu thay đổi sẽ gán ticket vào Sprint tương ứng ngoài giao diện.
3. **Tạo trực tiếp từ nút "Create issue" tại Sprint Block (BR-09)**:
   - Click nút "Create issue" ở cuối danh sách Sprint Block, gõ tên và nhấn Enter.
   - Ticket mới tạo tự động được gán `sprintId` là ID của Sprint đó và có trạng thái mặc định là `to-do`.

### 1.2. Luồng Bỏ Ticket khỏi Sprint
1. **Kéo thả ra khỏi Sprint**:
   - Kéo ticket từ Sprint block hiện tại thả về block **Backlog** hoặc block **Completed** hoặc sang một Sprint block khác.
   - Thả về Backlog: Cập nhật `sprintId = null` và chuyển trạng thái về `planned`.
   - Thả về Completed: Cập nhật `sprintId = null` và chuyển trạng thái về `done`.
2. **Gỡ bỏ từ màn hình chi tiết Ticket**:
   - Chọn lại trường Sprint thành "No sprint".
   - Hệ thống lưu thay đổi, gỡ ticket khỏi block Sprint và hiển thị nó tại block Backlog (trạng thái `planned`).

### 1.3. Các Quy Tắc Hiển Thị & Số Lượng (Display & Issue Count Rules)
- **Hiển thị ticket trong Sprint (6.3)**:
  - Chỉ hiển thị các ticket thuộc loại: Story, Task, Bug, UAT Bug, CR, Other. (Loại trừ Epic và Sub-task khỏi Sprint block ngoài backlog).
  - Thứ tự hiển thị: Xắp xếp từ trên xuống dưới theo thời gian cập nhật mới nhất (`updatedAt` desc).
- **Cập nhật số lượng Header (BR-10)**:
  - Số lượng issues hiển thị trên tiêu đề của mỗi Sprint Block (ví dụ: `0 issues`, `3 issues`) phải tự động tăng/giảm theo thời gian thực (Real-time) tương ứng với hành động thêm/bớt ticket.
- **Hiển thị ticket trong tab Tasks (Board view - 6.4)**:
  - Khi người dùng xem tab **Tasks** (Bảng Kanban Board/List View), hệ thống chỉ hiển thị các ticket thuộc loại Story, Task, Bug, UAT Bug, CR, Other, và Sub-task **nằm trong Sprint đang có trạng thái `active`**.
  - Nếu dự án không có Sprint nào ở trạng thái `active`, bảng sẽ không hiển thị ticket chưa gán Sprint (giúp giữ bảng Kanban tập trung vào chu kỳ chạy thực tế).
- **Hiệu ứng kéo thả (6.2)**:
  - Khi kéo ticket qua vùng chứa của một Sprint Block hoặc block Backlog/Completed, vùng đó sẽ đổi màu nền nhẹ (`bg-primary/5` hoặc `bg-accent/35`) hoặc xuất hiện viền chỉ báo để người dùng nhận diện vùng có thể thả.

---

## 2. Phương Án Kỹ Thuật (Technical Implementation Plan)

### 2.1. Cập Nhật API Backend
Chúng ta cần tạo một API chuyên biệt hoặc tích hợp vào API cập nhật task hiện tại:
- **Tạo API chuyên biệt**: `PUT /api/task/sprint/:id` nhận payload `{ sprintId: string | null }`.
- Controller `updateTaskSprint` sẽ cập nhật cột `sprintId` của task trong DB.
- Khi gán từ Backlog vào Sprint: Tự động đổi trạng thái từ `planned` sang `to-do`.
- Khi gỡ khỏi Sprint về Backlog: Tự động đổi trạng thái về `planned`.

### 2.2. Xây Dựng Component Frontend

#### 1. Thêm Popover chọn Sprint trong Task Details: `apps/web/src/components/task/task-sprint-popover.tsx`
- Tạo component popover hiển thị danh sách Sprint:
  - Gọi hook `useGetSprints(projectId)`.
  - Lọc và sắp xếp theo quy tắc **BR-07**: `sprint.status !== 'completed'`, sắp xếp theo `createdAt` giảm dần.
  - Thêm lựa chọn "No sprint" ở trên cùng.
  - Khi chọn, gọi mutation `useUpdateTask` hoặc `useUpdateTaskSprint` để cập nhật dữ liệu.

#### 2. Tích hợp vào Sidebar thuộc tính: `apps/web/src/components/task/task-properties-sidebar.tsx`
- Nhập component `TaskSprintPopover` vừa tạo.
- Hiển thị thuộc tính **Sprint** (nằm dưới Due Date và trên Labels):
  - Nhãn hiển thị: Tên của Sprint được gán, hoặc "No sprint" (mặc định) có màu text mờ (muted).

#### 3. Điều chỉnh `BacklogListView` (`apps/web/src/components/backlog-list-view/index.tsx`):
- Truyền danh sách `tasks` cho từng `SprintBlock` ứng với `sprint.id`.
- Triển khai `useDroppable` cho từng `SprintBlock` để nhận diện sự kiện kéo thả.
- Hiển thị hiệu ứng viền/màu nền khi kéo task đè qua block (sử dụng trạng thái `isOver` hoặc kiểm tra `over.id === sprintId` để thêm class CSS phù hợp).
- Cập nhật logic `handleDragEnd` để phân tích:
  - Nếu thả vào `sprint-${id}`: Gán `sprintId = id`. Nếu status đang là `planned`, tự động chuyển sang `to-do`.
  - Nếu thả vào `planned` (Backlog): Gán `sprintId = null`, chuyển status về `planned`.
  - Nếu thả vào `completed` (Completed): Gán `sprintId = null`, chuyển status về `done`.
  - Gọi mutation lưu dữ liệu lên server.

#### 4. Cập nhật trang Board/Tasks (`apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/board.tsx`):
- Gọi hook `useGetSprints(projectId)` để tìm Sprint có `status === "active"`.
- Lọc danh sách task hiển thị trên Kanban Board/List view: Chỉ hiển thị các task có `task.sprintId === activeSprint.id`.

---

## 3. Kế Hoạch Kiểm Thử Thủ Công (Manual Verification Plan)

| Bước | Hành động | Kết quả mong đợi |
| :--- | :--- | :--- |
| **1** | Mở Dropdown Sprint trong chi tiết một ticket | Danh sách hiển thị theo thứ tự: "No sprint" -> các Sprint ở trạng thái Active/Plan (từ mới nhất đến cũ nhất). Sprint đã completed không xuất hiện |
| **2** | Chọn một Sprint bất kỳ và lưu | Ticket biến mất khỏi block Backlog và xuất hiện trong Sprint block tương ứng. Số lượng đếm của Sprint tăng thêm 1 |
| **3** | Mở chi tiết ticket đang trong Sprint và chọn "No sprint" | Ticket chuyển về nằm trong block Backlog. Số lượng đếm của Sprint giảm đi 1 |
| **4** | Kéo thả 1 ticket từ Backlog thả vào block "Sprint 2" | Vùng block "Sprint 2" đổi màu nền nhẹ khi kéo qua. Thả ra: ticket nằm trong "Sprint 2" |
| **5** | Kéo thả ticket trực tiếp từ "Sprint 2" sang "Sprint 1" | Ticket chuyển sang "Sprint 1", cập nhật số lượng đếm của cả 2 block |
| **6** | Click nút "Create issue" tại block "Sprint 1" | Nhập tên và lưu -> Ticket mới xuất hiện ngay lập tức trong block "Sprint 1" với số lượng issue tăng thêm 1. Mở chi tiết ticket thấy trường Sprint tự gán là "Sprint 1" |
| **7** | Vào tab Tasks (Kanban Board) khi có Sprint active | Chỉ hiển thị các công việc thuộc Sprint active. Các công việc thuộc Sprint ở trạng thái Plan hoặc Backlog không hiển thị trên bảng |
