# Đặc tả Thiết kế & Phương án Kỹ thuật: Hoàn thành Sprint (Complete Sprint)

Tài liệu này đặc tả luồng xử lý thiết kế và giải pháp kỹ thuật cho tính năng **Hoàn thành Sprint (Complete Sprint)**, tuân thủ các Quy tắc Nghiệp vụ (BR) và Tiêu chí Nghiệm thu (AC).

---

## 1. Phân Tích Yêu Cầu Nghiệp Vụ (Requirements Analysis)

### 1.1. Luồng Hoàn thành Sprint (Complete Sprint Flow)
1. **Điểm kích hoạt**: Nút "Complete Sprint" nằm ở góc phải tiêu đề của Sprint Block đang hoạt động (`status === "active"`).
2. **Kiểm tra trạng thái Task tồn đọng (AC-13 / AC-14)**:
   - Khi người dùng bấm nút, hệ thống kiểm tra các công việc trong Sprint:
     - **Trường hợp 1 (Tất cả việc đã Done - AC-13)**: Nếu toàn bộ công việc trong Sprint đã ở trạng thái hoàn thành (nằm trong các cột có thuộc tính `isFinal === true`), hệ thống sẽ lập tức cập nhật trạng thái Sprint thành `completed` và ẩn block này khỏi giao diện Backlog mà không hiển thị Modal cảnh báo.
     - **Trường hợp 2 (Còn việc chưa Done - AC-14)**: Nếu còn ít nhất 1 ticket chưa hoàn thành, hệ thống sẽ mở Modal Complete Sprint.
3. **Modal Complete Sprint (6.1 / AC-14 / AC-15)**:
   - Tiêu đề modal: `Complete [Tên Sprint]`.
   - Cảnh báo tiếng Anh: `"This sprint contains x incomplete issues. Select where you want to move them:"` (với x là số lượng ticket chưa xong).
   - Liệt kê danh sách ticket chưa xong dưới dạng chuỗi các mã Ticket ID, định dạng link màu xanh dương có gạch chân. Khi click chuột vào sẽ mở một tab mới trỏ đến trang chi tiết ticket đó: `/dashboard/workspace/[workspaceId]/project/[projectId]/task/[taskId]`.
   - Dropdown chọn đích đến (Move to): 
     - Lựa chọn gồm: `"Backlog"` và các Sprint chưa hoàn thành khác (Plan, Active).
     - Placeholder: `"Select a sprint or Backlog"`.
     - Dropdown này là **bắt buộc chọn** (Required).
   - **Chặn lưu dữ liệu khi chưa chọn (AC-15)**:
     - Nếu người dùng để trống và nhấn **"OK"**, hệ thống chặn lại, tô viền đỏ dropdown và hiển thị cảnh báo lỗi: `"Please select a destination to move incomplete issues."`
4. **Xử lý dời vị trí và hoàn thành (BR-15 / BR-17 / AC-16)**:
   - Khi người dùng nhấn **"OK"** với đích đến hợp lệ:
     - Hệ thống cập nhật trạng thái Sprint thành `completed`.
     - Cập nhật trường `sprintId` của toàn bộ các ticket chưa xong sang Sprint mới được chọn hoặc chuyển sang `null` (nếu chọn Backlog).
     - **Bảo toàn dữ liệu Task (BR-17)**: Trạng thái (status) gốc và cột (column) của các ticket này được giữ nguyên, chỉ thay đổi duy nhất giá trị `sprintId`.
     - Giao diện cập nhật lập tức ẩn Sprint Block vừa hoàn thành khỏi màn hình Backlog để đảm bảo không gian làm việc sạch sẽ (BR-15).

---

## 2. Phương Án Kỹ Thuật (Technical Implementation Plan)

### 2.1. Cập Nhật API Backend

#### 1. Tạo API Endpoint: `PUT /api/sprint/:id/complete`
- **Mô tả**: Dùng để kết thúc Sprint kèm theo dời vị trí các task tồn đọng.
- **Ràng buộc nghiệp vụ**:
  - Kiểm tra xem Sprint đích có tồn tại trong database và có ở trạng thái `active` không.
  - Xác định các cột hoàn thành (`isFinal === true`) của dự án này.
  - Tìm toàn bộ các task có `sprintId === id` và `status` không nằm trong danh sách hoàn thành.
  - Nếu có task chưa xong:
    - Đọc tham số `destinationSprintId` từ body. Nếu có truyền ID, kiểm tra xem Sprint đó có thuộc dự án và chưa hoàn thành không.
    - Tiến hành cập nhật cột `sprintId` của các task chưa xong sang `destinationSprintId` (hoặc `null` nếu chọn Backlog), giữ nguyên các cột khác (BR-17).
  - Cập nhật trạng thái của Sprint hiện tại thành `completed`.
- **Tập tin tạo mới**: `apps/api/src/sprint/controllers/complete-sprint.ts`.
- **Tích hợp router**: `apps/api/src/sprint/index.ts`.

---

### 2.2. Giao Diện Người Dùng Frontend

#### 1. Tạo Hook Mutation: `apps/web/src/hooks/mutations/sprint/use-complete-sprint.ts`
- Tạo mutation `useCompleteSprint(projectId)` gọi endpoint `PUT /api/sprint/:id/complete`.
- Khi thành công, invalidate các query cache (`["sprints", projectId]`, `["tasks", projectId]`).

#### 2. Tạo Component Modal Complete: `apps/web/src/components/sprint/sprint-complete-dialog.tsx`
- Thiết lập hộp thoại chứa:
  - Text cảnh báo đếm số task tồn đọng.
  - Hàng chứa các liên kết của các task chưa xong (dẫn đến `/dashboard/workspace/:workspaceId/project/:projectId/task/:taskId` với `target="_blank"`).
  - Select dropdown cho phép chọn Backlog hoặc danh sách Sprint chưa hoàn thành khác.
  - State kiểm soát viền đỏ và text cảnh báo lỗi khi click OK mà chưa chọn đích.
  - Nút OK gọi mutation `useCompleteSprint` và nút Cancel đóng dialog.

#### 3. Quản lý Sự kiện Click ngoài trang Backlog (`apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/backlog.tsx`):
- Khi click "Complete Sprint" trên block:
  - Lọc ra các task của Sprint chưa xong: `task.sprintId === sprint.id && !doneSlugs.includes(task.status)`.
  - Nếu số lượng bằng 0: Gọi trực tiếp mutation hoàn thành sprint lập tức.
  - Nếu số lượng > 0: Set state để mở Modal Complete và truyền danh sách task chưa xong vào.

---

## 3. Kế Hoạch Kiểm Thử (Manual Verification Plan)

| Bước | Hành động | Kết quả mong đợi |
| :--- | :--- | :--- |
| **1** | Mở một Sprint đang active có tất cả các công việc đã kéo sang cột **Done** | Nút **"Complete Sprint"** hiển thị trên header block |
| **2** | Click nút "Complete Sprint" này | Hệ thống lập tức hoàn thành Sprint mà không hiển thị Modal cảnh báo. Block Sprint biến mất khỏi màn hình Backlog |
| **3** | Click nút "Complete Sprint" của một Sprint active đang có 2 ticket chưa hoàn thành | Hệ thống mở Modal Complete Sprint hiển thị dòng chữ: `"This sprint contains 2 incomplete issues. Select where you want to move them:"` |
| **4** | Quan sát danh sách mã ticket trong Modal và click vào mã ticket | Các mã hiển thị dạng link chữ xanh có gạch chân. Khi click, mở một tab trình duyệt mới dẫn trực tiếp đến chi tiết công việc đó |
| **5** | Nhấn nút **"OK"** khi ô chọn dropdown "Move to" đang trống | Hệ thống chặn không lưu dữ liệu. Đường viền của dropdown chuyển màu đỏ và hiện dòng lỗi: `"Please select a destination to move incomplete issues."` |
| **6** | Chọn đích đến là `"Backlog"` và nhấn **"OK"** | Modal đóng lại. Sprint biến mất khỏi danh sách Backlog. Các ticket chưa xong quay về nằm trong block Backlog và giữ nguyên trạng thái xử lý trước đó (ví dụ: In Progress) |
| **7** | Chọn đích đến là một Sprint planned khác và nhấn **"OK"** | Modal đóng lại. Sprint biến mất khỏi danh sách Backlog. Các ticket chưa xong lập tức chuyển sang nằm bên trong block Sprint đích đã chọn |
