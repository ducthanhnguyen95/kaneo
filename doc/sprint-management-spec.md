# Đặc tả Thiết kế & Phương án Kỹ thuật: Tạo và Chỉnh sửa Sprint (Tab Backlog)

Tài liệu này đề xuất phương án kỹ thuật và kế hoạch triển khai tính năng **Tạo & Chỉnh sửa Sprint** trong tab **Backlog** của dự án Kaneo, đảm bảo đáp ứng đầy đủ các Quy tắc Nghiệp vụ (Business Rules) và Tiêu chí Nghiệm thu (Acceptance Criteria) đã yêu cầu.

---

## 1. Phân Tích Yêu Cầu Nghiệp Vụ (Requirements Analysis)

### 1.1. Luồng Tạo Sprint Mặc Định (Default Sprint Creation)
- **Tác nhân**: Người dùng click vào nút "Create Sprint".
- **Hành vi**: Hệ thống khởi tạo nhanh một Sprint trống ở trạng thái `planned` (Plan) trực tiếp trên cơ sở dữ liệu và hiển thị ngay trên giao diện Backlog mà không cần điền form xác nhận (BR-02).
- **Quy tắc đặt tên mặc định (BR-03)**: Tên Sprint = `[Tên dự án] Sprint [x]`, với `x` là số nguyên tự động tăng từ trường `sprintSeq` của dự án (luôn tăng đơn điệu kể cả khi các Sprint trước đó bị xóa để đảm bảo tính duy nhất).
- **Giao diện mặc định (AC-01)**: Hiển thị tiêu đề mặc định, số lượng issue là "0 issues", có nút "Create issue" và icon chiếc bút để chỉnh sửa.

### 1.2. Luồng Chỉnh Sửa Sprint Qua Modal (Sprint Editing via Modal)
- **Tác nhân**: Click icon cây bút (Edit) trên thanh tiêu đề Sprint Block.
- **Form chỉnh sửa**: Hiển thị Modal cấu hình chi tiết thông tin Sprint hiện tại bao gồm:
  - **Sprint Name**: Trường bắt buộc, độ dài tối đa 255 ký tự, không chứa toàn khoảng trắng (BR-04, AC-04).
  - **Duration**: Dropdown Select gồm các mốc cố định. Để đảm bảo khả năng mô tả và tường minh, giá trị này được lưu dưới dạng chuỗi định danh (string union/literal) trong database bao gồm: `"1_week"`, `"2_weeks"`, `"3_weeks"`, `"4_weeks"`, `"custom"`. Mặc định chọn `"custom"` khi tạo sprint mới.
  - **Start Date**: Chọn ngày bắt đầu (Datepicker).
  - **End Date**: Chọn ngày kết thúc (Datepicker).
  - **Sprint Goal**: Textarea tùy chọn, độ dài tối đa 500 ký tự (BR-04).
- **Quy tắc hiển thị văn bản dài (Truncation)**:
  - Để đảm bảo tính thẩm mỹ và giao diện gọn gàng, khi Sprint Name hoặc Sprint Goal có nội dung quá dài vượt quá không gian ngang hiển thị, hệ thống sẽ thực hiện cắt ngắn và hiển thị dấu ba chấm `...` (CSS text truncation).
  - Khi người dùng di chuột (hover) vào Sprint Goal, hệ thống sẽ hiển thị toàn bộ nội dung của Sprint Goal dưới dạng tooltip (thuộc tính `title` HTML).
- **Logic tính toán thời gian (BR-05)**:
  - Khi chọn Duration cố định (1/2/3/4 weeks): Trường **End Date** bị khóa (Read-only/Disabled). Khi người dùng thay đổi **Start Date**, hệ thống tự động tính toán và điền **End Date** = `Start Date + (Duration * 7)`.
  - Khi chọn Duration `Custom`: Cả hai trường **Start Date** và **End Date** đều mở khóa, ràng buộc dữ liệu `End Date >= Start Date`.
- **Lưu dữ liệu**: Khi nhấn "Save", hệ thống thực hiện validate dữ liệu. Nếu hợp lệ, đóng modal và cập nhật ngay lập tức thông tin mới ra giao diện. Nếu không hợp lệ (ví dụ: tên trống), hiển thị thông báo lỗi trực tiếp trên modal và giữ nguyên giao diện modal (Ex-01, AC-04).
- **Hủy bỏ**: Khi nhấn "Cancel" hoặc nút đóng "X", đóng modal và hủy bỏ mọi thay đổi, giữ nguyên dữ liệu cũ.

### 1.3. Cấu Trúc Hiển Thị Giao Diện Tab Backlog (Layout Structure - BR-01)
Chuyển đổi giao diện Tab Backlog sang cấu trúc xếp chồng từ dưới lên trên:
1. **Completed (Dưới cùng)**: Chứa các ticket đã hoàn thành (trạng thái `done` hoặc thuộc cột có thuộc tính `isFinal` là true).
2. **Backlog (Nằm giữa)**: Chứa các ticket đang lập kế hoạch (trạng thái `planned`).
3. **Sprint Blocks (Nằm trên cùng)**: Xếp chồng lên nhau theo thứ tự thời gian tạo giảm dần (Sprint mới tạo xếp lên trên Sprint cũ hơn).
- **Yêu cầu hiển thị**: Toàn bộ các block này phải nằm trong **cùng một vùng cuộn (scroll container)**, thay vì chia nửa màn hình như giao diện cũ, giúp tối ưu hóa không gian hiển thị và tạo cảm giác liền mạch.

---

## 2. Phương Án Kỹ Thuật (Technical Implementation Plan)

### 2.1. Cập Nhật Database & API Backend
Mã nguồn hiện tại đã có cấu trúc dữ liệu và API hoàn chỉnh để lưu trữ và quản lý thông tin Sprint:
- **Project table (`apps/api/src/database/schema.ts`)**: Lưu trường `sprintSeq` để lưu trữ số đếm tự động tăng khi sinh tên Sprint mới (BR-03).
- **Sprint table (`apps/api/src/database/schema.ts`)**: Lưu thông tin chi tiết của Sprint bao gồm các trường:
  - `id`: Định danh duy nhất.
  - `projectId`: Liên kết tới dự án.
  - `name`: Tên Sprint (bắt buộc, tối đa 255 ký tự).
  - `goal`: Mục tiêu Sprint (tùy chọn, tối đa 500 ký tự).
  - `status`: Trạng thái Sprint (`planned`, `active`, `completed`).
  - `startDate`: Ngày bắt đầu.
  - `endDate`: Ngày kết thúc.

#### 1. Cập nhật API Endpoints & Validations:
- **API Tạo Sprint (`POST /api/sprint/`)**:
  - Nhận tham số `projectId`.
  - Thực hiện tăng `sprintSeq` trong bảng `project` thêm 1 đơn vị.
  - Sinh bản ghi Sprint mới ở trạng thái `planned` với tên mặc định theo định dạng `[Tên dự án] Sprint [sprintSeq]`.
- **API Cập nhật Sprint (`PATCH /api/sprint/:id`)**:
  - Nhận các trường thông tin cập nhật gồm `name` (bắt buộc, không trống), `goal`, `startDate`, `endDate`, `status`.
  - Tiến hành validate độ dài và khoảng trắng của tên (BR-04) và tính hợp lệ của thời gian (BR-05).
  - Cập nhật thông tin và trả về bản ghi Sprint đã chỉnh sửa.


### 2.2. Tái Cấu Trúc Giao Diện Tab Backlog (Frontend Web App)

Chúng ta sẽ điều chỉnh các component Frontend của ứng dụng web tại folder `apps/web/src`:

#### 1. File Router: `apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/backlog.tsx`
- **Thay đổi**: Loại bỏ container bọc các Sprint Block riêng biệt ở phía trên. Thay vào đó, truyền danh sách `sprintList` và các hàm callback điều khiển (`onEdit`, `onCreateIssue`) trực tiếp vào component `BacklogListView` dưới dạng props.
- điều này giúp đưa cả Sprint Blocks, Backlog Block và Completed Block vào cùng một component kiểm soát giao diện cuộn thống nhất.

#### 2. Component Danh Sách: `apps/web/src/components/backlog-list-view/index.tsx`
- **Nhận Props mới**:
  ```typescript
  type BacklogListViewProps = {
    project?: ProjectWithTasks;
    sprints?: Sprint[];
    onEditSprint?: (sprint: Sprint) => void;
    onCreateSprintIssue?: (sprint: Sprint) => void;
    disableDragDrop?: boolean;
  };
  ```
- **Tách Lọc Dữ Liệu Task**:
  - **Backlog Tasks**: Lấy từ `project.plannedTasks` (các task có trạng thái `planned`).
  - **Completed Tasks**: Lọc từ cột hoàn thành của dự án:
    ```typescript
    const completedTasks = project.columns.find((col) => col.slug === "done" || col.isFinal)?.tasks || [];
    ```
- **Điều Chỉnh Layout (BR-01)**:
  Đặt tất cả các Block trong cùng một scroll container:
  ```tsx
  <div className="w-full h-full overflow-auto bg-muted/20">
    {/* 1. Sprint Blocks (Nằm trên cùng) */}
    {sprints.length > 0 && (
      <div className="p-3 md:p-4 flex flex-col gap-2 border-b border-border/50 bg-card/50">
        {sprints.map((sprint) => (
          <SprintBlock
            key={sprint.id}
            sprint={sprint}
            onEdit={onEditSprint}
            onCreateIssue={() => onCreateSprintIssue(sprint)}
          />
        ))}
      </div>
    )}

    <div className="divide-y divide-border/50">
      {/* 2. Backlog Block (Nằm giữa) */}
      <BacklogSection
        sectionId="planned"
        title={t("tasks:backlog.sections.planned", { defaultValue: "Backlog" })}
        icon={Clock}
        tasks={plannedTasks}
        showAddButton={true}
      />

      {/* 3. Completed Block (Dưới cùng) */}
      <BacklogSection
        sectionId="completed"
        title={t("tasks:backlog.sections.completed", { defaultValue: "Completed" })}
        icon={Archive}
        tasks={completedTasks}
      />
    </div>
  </div>
  ```
- **Cập Nhật Logic Drag & Drop**:
  - Cập nhật `expandedSections` chứa `planned` và `completed`.
  - Hỗ trợ kéo thả giữa `"planned"` (Backlog) và `"completed"` (Done). Khi kéo thả sang `"completed"`, trạng thái của task được cập nhật thành `"done"`, và ngược lại là `"planned"`. Cập nhật logic `handleDragOver` và `handleDragEnd` để đồng bộ đúng danh sách cột và gửi cập nhật lên API Backend qua mutation `updateTask`.

#### 3. Component Edit Modal: `apps/web/src/components/sprint/sprint-edit-dialog.tsx`
- Xác minh và tinh chỉnh logic chọn Duration:
  - Khi `duration !== "custom"` và `startDate` thay đổi, tự động điền `endDate` bằng công thức `addWeeks(startDate, getWeeksFromDuration(duration))`.
  - Khóa trường `endDate` bằng thuộc tính `disabled={duration !== "custom"}`.
  - Hiển thị viền đỏ cảnh báo khi `name` rỗng thông qua thuộc tính `aria-invalid={nameError ? true : undefined}` của component `<Input />`.
  - Hiển thị văn bản thông báo lỗi `Sprint name cannot be empty` ngay dưới ô nhập liệu nếu người dùng xóa sạch tên và nhấn Save.

#### 4. Component Sprint Block: `apps/web/src/components/sprint/sprint-block.tsx`
- **Truncate Sprint Name**: Sử dụng class CSS `truncate` kết hợp flexbox (`min-w-0 flex-1`) để tự động thu gọn tên Sprint thành dấu `...` khi thu hẹp màn hình.
- **Truncate Sprint Goal**: Sử dụng class CSS `truncate` và `flex-1 min-w-0` cho Sprint Goal, bọc trong cặp dấu ngoặc kép. Thêm thuộc tính `title={sprint.goal}` để hỗ trợ hiển thị toàn bộ goal khi hover chuột.

---

## 3. Kế Hoạch Kiểm Thử Thủ Công (Manual Verification Plan)

Chúng ta sẽ kiểm thử kỹ lưỡng các kịch bản sau trên giao diện Web:

| Bước | Hành động | Kết quả mong đợi |
| :--- | :--- | :--- |
| **1** | Truy cập Tab Backlog của một dự án chưa có sprint nào | Hiển thị duy nhất 2 block: Backlog (nằm trên) và Completed (nằm dưới cùng) |
| **2** | Nhấp vào nút "Create Sprint" lần 1 | Tạo ngay một Sprint block ở trạng thái Plan nằm trên cùng. Tên hiển thị dạng: `[Tên dự án] Sprint 1` |
| **3** | Nhấp tiếp vào nút "Create Sprint" lần 2 | Tạo tiếp một block có tên `[Tên dự án] Sprint 2` và block này được xếp phía trên `[Tên dự án] Sprint 1` |
| **4** | Click icon chiếc bút tại `Sprint 1` | Hiển thị Modal Edit Sprint với các thông tin điền sẵn. Trường Duration mặc định chọn "Custom" |
| **5** | Xóa sạch trường Sprint Name và nhấn "Save" | Modal không đóng, viền ô nhập tên chuyển sang màu đỏ, xuất hiện dòng thông báo "Sprint name cannot be empty" |
| **6** | Điền lại tên, chọn Duration: "2 weeks", chọn Start Date bất kỳ | Hệ thống tự tính toán và điền End Date (+14 ngày) và khóa không cho sửa trường End Date |
| **7** | Nhập Goal bất kỳ và nhấn "Save" | Modal đóng thành công. Sprint Block cập nhật đúng tên mới, hiển thị đúng khoảng ngày bắt đầu - kết thúc, và hiển thị Goal dạng `Goal: ...` |
| **8** | Thực hiện kéo thả ticket | Thử kéo thả ticket giữa block Backlog và block Completed, đảm bảo danh sách cập nhật trực quan và dữ liệu lưu chính xác |
