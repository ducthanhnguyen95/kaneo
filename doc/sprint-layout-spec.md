# Đặc tả Thiết kế & Phương án Kỹ thuật: Bố cục & Logic hiển thị Tab Backlog

Tài liệu này đặc tả thiết kế bố cục mới và quy tắc lọc dữ liệu (Data Exclusion & Inclusion Matrix) trên tab Backlog của dự án Kaneo.

---

## 1. Phân Tích Yêu Cầu Nghiệp Vụ (Requirements Analysis)

### 1.1. Thay đổi cấu trúc Tab Backlog (AC-01)
- Loại bỏ hoàn toàn hai phân vùng cũ là **Plan** và **Archive**.
- Thay thế bằng hai phân vùng mới có tên hiển thị là:
  - **Completed** (Hoàn thành)
  - **Backlog** (Hàng đợi)
- Các khối Sprint Block (đang ở trạng thái `planned` hoặc `active`) được hiển thị cuộn chung trong cùng một giao diện, xếp chồng lên trên block Backlog.

### 1.2. Ma trận Lọc Dữ Liệu Task (Data Exclusion Matrix)

Để đảm bảo tính chính xác và tránh trùng lặp hoặc sót ticket giữa các block, chúng ta phân loại các task dựa trên `sprintId`, trạng thái hoàn thành (`isFinal` / Done), và trạng thái của Sprint liên kết:

| Phân vùng hiển thị | Điều kiện hiển thị Task | Mô tả hành vi & Quy tắc |
| :--- | :--- | :--- |
| **Sprint Block** <br>(Plan hoặc Active) | `task.sprintId === sprint.id` | **AC-02**: Mọi ticket thuộc Sprint này (bao gồm cả chưa hoàn thành và đã Done) đều hiển thị trong Sprint block đó. Khi chuyển trạng thái của ticket thành Done, ticket **vẫn hiển thị** trong Sprint đó chứ không biến mất hay tự chuyển đi. |
| **Completed Block** | `task.status === "done"` AND <br>(`task.sprintId === null` OR `sprint.status === "completed"`) | **AC-03**: Hiển thị tất cả các ticket đã Done không thuộc Sprint nào, cộng thêm toàn bộ ticket đã Done của các Sprint đã hoàn thành (`status === "completed"` - các Sprint này đã bị ẩn khỏi giao diện Backlog). |
| **Backlog Block** | `task.status !== "done"` AND <br>`task.sprintId === null` | **AC-04**: Chỉ hiển thị các ticket chưa hoàn thành và chưa được gán vào bất kỳ Sprint nào. Khi kéo/gán ticket từ Backlog vào Sprint (tức là `sprintId` khác null), ticket sẽ **bị ẩn** khỏi mục Backlog. |

---

## 2. Phương Án Kỹ Thuật (Technical Implementation Plan)

### 2.1. Lọc và Phân loại Dữ liệu ở Frontend
Trong component `BacklogListView` (`apps/web/src/components/backlog-list-view/index.tsx`), chúng ta sẽ thực hiện phân loại toàn bộ danh sách task nhận được từ API (`project.tasks`) như sau:

```typescript
// 1. Xác định các status tương ứng với cột hoàn thành (Done)
const doneSlugs = project.columns
  .filter((col) => col.isFinal || col.slug === "done")
  .map((col) => col.slug);
if (doneSlugs.length === 0) {
  doneSlugs.push("done");
}

// 2. Lọc danh sách cho block Backlog (AC-04)
const backlogTasks = tasks.filter(
  (task) => task.sprintId === null && !doneSlugs.includes(task.status)
);

// 3. Lọc danh sách cho block Completed (AC-03)
const completedTasks = tasks.filter((task) => {
  const isDone = doneSlugs.includes(task.status);
  if (!isDone) return false;

  // Nếu không thuộc sprint nào
  if (!task.sprintId) return true;

  // Nếu thuộc về sprint đã completed
  const sprint = sprints.find((s) => s.id === task.sprintId);
  return sprint ? sprint.status === "completed" : true;
});

// 4. Lọc danh sách cho từng Sprint block (AC-02)
// Với mỗi sprint trong danh sách sprints (planned hoặc active):
const getSprintTasks = (sprintId: string) => {
  return tasks.filter((task) => task.sprintId === sprintId);
};
```

### 2.2. Điều chỉnh giao diện và ngôn ngữ dịch (Localization)
- Thay đổi tiêu đề của block Archive cũ thành Completed.
- Thay đổi tiêu đề của block Plan cũ thành Backlog.
- Đảm bảo các tệp tin dịch ngôn ngữ (JSON translation) cập nhật các khóa dịch tương ứng.

---

## 3. Kế Hoạch Kiểm Thử (Manual Verification Plan)

| Bước | Hành động | Kết quả mong đợi |
| :--- | :--- | :--- |
| **1** | Truy cập Tab Backlog | Không còn mục Plan/Archive. Giao diện hiển thị mục **Backlog** (ở giữa), mục **Completed** (dưới cùng) và các Sprint block (ở trên) |
| **2** | Mark một ticket trong "Sprint 1" (Active) thành Done | Ticket **vẫn nằm nguyên** trong block "Sprint 1", không tự chuyển sang block Completed (AC-02) |
| **3** | Thực hiện Complete "Sprint 1" | Sprint 1 bị ẩn khỏi giao diện. Các ticket chưa xong dời sang đích mới. Các ticket đã Done của "Sprint 1" tự động gom và hiển thị trong block **Completed** (AC-03) |
| **4** | Kéo thả một ticket chưa xong từ mục Backlog vào "Sprint 2" (Plan) | Ticket biến mất hoàn toàn khỏi block **Backlog** và xuất hiện bên trong block "Sprint 2" (AC-04) |
