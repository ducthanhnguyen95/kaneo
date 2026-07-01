# Đặc tả Thiết kế & Phương án Kỹ thuật: Xóa Sprint trống (Delete Empty Sprint)

Tài liệu này đặc tả luồng xử lý thiết kế và giải pháp kỹ thuật cho tính năng **Xóa Sprint trống (Delete Empty Sprint)**, tuân thủ các Quy tắc Nghiệp vụ (BR) và Tiêu chí Nghiệm thu (AC) liên quan.

---

## 1. Phân Tích Yêu Cầu Nghiệp Vụ (Requirements Analysis)

### 1.1. Luồng Xóa Sprint trống
1. **Mục tiêu**: Cho phép xóa trực tiếp và nhanh chóng các Sprint vừa tạo nhầm hoặc không dùng tới mà chưa có việc, tối ưu hóa thao tác người dùng bằng cách bỏ qua mọi bước popup xác nhận trung gian.
2. **Tiền điều kiện và Ràng buộc kích hoạt (BR-17)**:
   - Chỉ được phép xóa Sprint thỏa mãn 2 điều kiện song song:
     - Sprint ở trạng thái kế hoạch (`status === "planned"`).
     - Sprint trống rỗng, không chứa bất kỳ ticket nào bên trong (Số lượng issue = 0).
3. **Hiển thị giao diện (AC-17)**:
   - Trên thanh tiêu đề của Sprint Block, chỉ hiển thị icon hình **Thùng rác (Trash)** nhỏ khi Sprint đó thỏa mãn điều kiện là `planned` và có `0 issues`.
   - Vị trí hiển thị: Nằm liền kề bên trái của nút bấm "Start Sprint".
4. **Hành vi thực thi (AC-18)**:
   - Khi click vào icon Thùng rác, hệ thống thực hiện gọi API xóa ngay lập tức.
   - Bỏ qua mọi bước popup hay dialog xác nhận trung gian để thực hiện dọn dẹp trực tiếp.
   - Khối Sprint Block sẽ lập tức biến mất khỏi giao diện Tab Backlog tại thời gian thực và bản ghi dưới database được cập nhật trạng thái xóa mềm (deleted_at = thời gian hiện tại).

---

## 2. Phương Án Kỹ Thuật (Technical Implementation Plan)

### 2.1. Cập Nhật API Backend

#### 1. Tạo API Endpoint: `DELETE /api/sprint/:id`
- **Mô tả**: Xóa mềm bản ghi Sprint khỏi DB.
- **Xác thực dữ liệu (BR-17)**:
  - Kiểm tra xem bản ghi Sprint đích có tồn tại không.
  - Kiểm tra xem trạng thái Sprint có phải là `planned` không. Nếu khác, trả về lỗi 400 Bad Request.
  - Đếm số lượng task có `sprintId === id` sử dụng cú pháp:
    ```typescript
    const [taskCountResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(taskTable)
      .where(eq(taskTable.sprintId, id));
    ```
  - Nếu số lượng task > 0, ném lỗi 400 Bad Request để ngăn chặn hành động xóa Sprint có chứa task.
  - Tiến hành cập nhật `deletedAt = new Date()` cho bản ghi trong `sprintTable` thuộc DB.
- **Tập tin tạo mới**: `apps/api/src/sprint/controllers/delete-sprint.ts`.
- **Tích hợp router**: `apps/api/src/sprint/index.ts`.

---

### 2.2. Giao Giao Diện Người Dùng Frontend

#### 1. Tạo Hook Mutation: `apps/web/src/hooks/mutations/sprint/use-delete-sprint.ts`
- Tạo mutation `useDeleteSprint(projectId)` gọi endpoint `DELETE /api/sprint/:id`.
- Khi thành công, invalidate truy vấn danh sách sprint (`["sprints", projectId]`) và tasks (`["tasks", projectId]`).

#### 2. Cập nhật `SprintBlock` (`apps/web/src/components/sprint/sprint-block.tsx`):
- Bổ sung icon `Trash2` từ thư viện `lucide-react`.
- Thực hiện kiểm tra điều kiện hiển thị:
  ```tsx
  {sprint.status === "planned" && issueCount === 0 && (
    <Button
      variant="ghost"
      size="icon"
      className="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
      onClick={(e) => {
        e.stopPropagation();
        onDeleteSprint?.();
      }}
    >
      <Trash2 className="h-3.5 w-3.5" />
    </Button>
  )}
  ```
- Đặt nút này ngay trước nút "Start Sprint" trên thanh tiêu đề.

#### 3. Quản lý Sự kiện ngoài trang Backlog (`apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/backlog.tsx`):
- Bổ sung callback `onDeleteSprint={handleDeleteSprint}` truyền vào `BacklogListView`.
- Thực thi gọi trực tiếp mutation `deleteSprint(sprintId)`.
- Khi xóa thành công, hệ thống tự động tải lại dữ liệu và block biến mất trong thời gian thực.

---

## 3. Kế Hoạch Kiểm Thử (Manual Verification Plan)

| Bước | Hành động | Kết quả mong đợi |
| :--- | :--- | :--- |
| **1** | Tạo một Sprint mới | Sprint hiển thị ở trạng thái planned, có `0 issues`. Xuất hiện icon **Thùng rác** bên cạnh nút "Start Sprint" |
| **2** | Kéo 1 ticket từ Backlog vào Sprint đó | Số lượng chuyển thành `1 issue`. Icon **Thùng rác** lập tức biến mất khỏi tiêu đề block |
| **3** | Kéo ticket đó trả lại Backlog | Số lượng quay về `0 issues`. Icon **Thùng rác** xuất hiện trở lại |
| **4** | Click trực tiếp vào icon **Thùng rác** | Không có thông báo xác nhận trung gian nào. Khối Sprint biến mất ngay lập tức khỏi giao diện Backlog. Bản ghi trong DB bị xóa sạch |
