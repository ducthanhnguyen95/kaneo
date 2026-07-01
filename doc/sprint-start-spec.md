# Đặc tả Thiết kế & Phương án Kỹ thuật: Bắt đầu Sprint (Start Sprint)

Tài liệu này đặc tả luồng xử lý thiết kế và giải pháp kỹ thuật cho tính năng **Bắt đầu Sprint (Start Sprint)**, tuân thủ các Quy tắc Nghiệp vụ (BR) và Tiêu chí Nghiệm thu (AC).

---

## 1. Phân Tích Yêu Cầu Nghiệp Vụ (Requirements Analysis)

### 1.1. Luồng Bắt đầu Sprint (Start Sprint Flow)
1. **Điểm kích hoạt**: Nút "Start Sprint" nằm ở góc phải tiêu đề của Sprint Block ở trạng thái `planned` (kế hoạch).
2. **Ràng buộc nút bấm ngoài giao diện (BR-11 / AC-09)**:
   - Nếu Sprint đang trống (số lượng issue = 0), nút "Start Sprint" bị disable (mờ đi, không thể click và trỏ chuột hiển thị biểu tượng `not-allowed`).
   - Nút "Start Sprint" chỉ được bật (enable) khi Sprint có ít nhất 1 issue.
3. **Kiểm tra điều kiện chạy song song (Ex-02 / BR-14 / AC-11)**:
   - Mỗi dự án chỉ được phép có tối đa một Sprint ở trạng thái `active` tại một thời điểm.
   - Khi click "Start Sprint", hệ thống kiểm tra danh sách Sprint hiện tại:
     - Nếu đã tồn tại Sprint khác đang hoạt động (`active`), hệ thống chặn không mở Modal Setting và hiển thị Toast thông báo lỗi tiếng Anh: `"An active sprint already exists. Please complete it before starting a new one."`
4. **Modal Setting Sprint khi kích hoạt (6.2 / AC-10)**:
   - Khi đủ điều kiện kích hoạt, hệ thống mở Modal Setting Sprint.
   - Tiêu đề modal: `Edit Sprint: [Tên Sprint]`.
   - Các trường thông tin (Tên, Thời hạn, Ngày bắt đầu, Ngày kết thúc, Mục tiêu) được tự động điền sẵn (Auto-fill) dữ liệu hiện tại của Sprint.
   - Nút xác nhận: Nút **"OK"** màu xanh thương hiệu (thay vì nút Save thông thường) dùng để lưu và kích hoạt. Nút **"Cancel"** dùng để đóng modal, giữ nguyên trạng thái `planned`.
5. **Ràng buộc lưu dữ liệu trong Modal (Ex-03)**:
   - Tên Sprint không được bỏ trống (Hiển thị lỗi: `"Sprint name cannot be empty"` dưới ô nhập liệu và đổi màu viền input sang đỏ).
   - Ngày kết thúc (End Date) phải lớn hơn hoặc bằng Ngày bắt đầu (Start Date).
6. **Sau khi kích hoạt thành công (BR-13 / AC-12)**:
   - Trạng thái Sprint đổi thành `active`.
   - Trường dữ liệu **Start Date** và **End Date** của Sprint đó sẽ bị khóa hoàn toàn (Read-only / Disabled), không cho phép chỉnh sửa từ bất kỳ màn hình nào.
   - Toàn bộ ticket thuộc Sprint hoạt động này sẽ được hiển thị đồng bộ sang tab **Tasks** (Bảng Kanban Board/List view) để đội ngũ bắt đầu thực hiện.

---

## 2. Phương Án Kỹ Thuật (Technical Implementation Plan)

### 2.1. Cập Nhật API Backend

#### 1. Tạo API Endpoint: `PUT /api/sprint/:id/start`
- **Mô tả**: Dùng để kích hoạt Sprint lên trạng thái `active` kèm theo cập nhật cấu hình.
- **Ràng buộc nghiệp vụ (BR-12)**:
  - Kiểm tra xem Sprint đích có tồn tại trong database và có ở trạng thái `planned` không.
  - Đếm số lượng task có `sprintId === id`. Nếu bằng 0, báo lỗi không cho kích hoạt.
  - Truy vấn kiểm tra xem trong dự án đã có Sprint nào khác đang hoạt động (`status === "active"`) chưa. Nếu có, trả về mã lỗi 400 kèm thông báo cảnh báo.
  - Cập nhật thông tin Sprint (Name, Goal, StartDate, EndDate) và cập nhật `status = "active"`.
- **Tập tin tạo mới**: `apps/api/src/sprint/controllers/start-sprint.ts`.
- **Tích hợp router**: `apps/api/src/sprint/index.ts`.

#### 2. Khóa cập nhật ngày của Active Sprint trong API cũ (`apps/api/src/sprint/controllers/update-sprint.ts`):
- Khi thực hiện API `PUT /api/sprint/:id`, kiểm tra trạng thái gốc của Sprint trong DB.
- Nếu trạng thái là `active`, so sánh các tham số `startDate` và `endDate` nhận vào. Nếu phát hiện thay đổi hoặc gửi giá trị mới, ném lỗi 400 từ chối cập nhật.

---

### 2.2. Cập Nhật Giao Diện Frontend

#### 1. Tạo Hook Mutation: `apps/web/src/hooks/mutations/sprint/use-start-sprint.ts`
- Tạo mutation `useStartSprint(projectId)` gọi endpoint `PUT /api/sprint/:id/start`.
- Khi gọi thành công, invalidate truy vấn danh sách sprint (`["sprints", projectId]`) và tasks (`["tasks", projectId]`).

#### 2. Cập nhật `SprintBlock` (`apps/web/src/components/sprint/sprint-block.tsx`):
- Nhận diện số lượng ticket đang chứa bên trong.
- Nếu `issueCount === 0`, thiết lập thuộc tính `disabled` cho nút "Start Sprint" cùng class CSS `disabled:cursor-not-allowed`.

#### 3. Điều chỉnh `SprintEditDialog` (`apps/web/src/components/sprint/sprint-edit-dialog.tsx`):
- Nhận thêm prop `mode?: "edit" | "start"`.
- Nếu `mode === "start"`:
  - Đặt tiêu đề là `Edit Sprint: [Tên Sprint]`.
  - Thay đổi nút Save thành nút **"OK"** màu xanh.
  - Khi submit, kích hoạt mutation `useStartSprint` thay vì `useUpdateSprint`.
- Nếu `sprint.status === "active"`:
  - Khóa các trường: `startDate`, `endDate`, và ô chọn `duration` (`disabled={true}`).

#### 4. Quản lý Sự kiện ngoài trang Backlog (`apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/backlog.tsx`):
- Bổ sung hàm xử lý khi click nút Start:
  ```typescript
  const handleStartSprint = (sprint: Sprint) => {
    const hasActive = sprintList.some(s => s.status === "active");
    if (hasActive) {
      toast.error("An active sprint already exists. Please complete it before starting a new one.");
      return;
    }
    setStartingSprint(sprint); // Kích hoạt mở Dialog Start
  };
  ```

---

## 3. Kế Hoạch Kiểm Thử (Manual Verification Plan)

| Bước | Hành động | Kết quả mong đợi |
| :--- | :--- | :--- |
| **1** | Mở một Sprint mới ở trạng thái planned, chưa gán ticket nào | Nút **"Start Sprint"** trên header block bị mờ (Disable), rê chuột qua hiển thị icon `not-allowed` |
| **2** | Kéo 1 ticket vào Sprint đó | Nút **"Start Sprint"** được mở khóa (Enable) |
| **3** | Click nút "Start Sprint" khi dự án đã có 1 Sprint active khác đang chạy | Không mở modal. Hiện toast thông báo lỗi: `"An active sprint already exists. Please complete it before starting a new one."` |
| **4** | Click nút "Start Sprint" khi dự án không có Sprint active nào | Hiển thị Modal `Edit Sprint: [Tên Sprint]` với thông tin điền sẵn. Nút xác nhận có nhãn **"OK"** |
| **5** | Sửa đổi thông tin hợp lệ và nhấn **"OK"** | Modal đóng lại. Trạng thái block chuyển sang tag màu biểu thị trạng thái **Active**. Nút "Start Sprint" biến mất |
| **6** | Bấm vào nút Sửa Sprint (Pencil icon) của Sprint vừa Active | Các trường nhập ngày Start Date, End Date và Chọn thời lượng (Duration) bị mờ (Disabled), chỉ cho phép sửa Tên và Mục tiêu |
| **7** | Di chuyển sang tab Tasks (Bảng Board) | Bảng chỉ hiển thị các ticket của Sprint đang Active này |
