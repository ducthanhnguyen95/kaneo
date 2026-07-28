# Tài liệu Thiết kế Hệ thống Audit Log (Check Log) - Dự án Kaneo

Tài liệu này phân tích cấu trúc dự án Kaneo và đề xuất phương án tối ưu để ghi nhận lịch sử thay đổi (ai đã thay đổi, thay đổi những gì, khi nào) trên toàn bộ hệ thống (Workspace, Project, Sprint, Column, Task, Member, Integration,...) và thiết kế cơ sở dữ liệu để phục vụ việc hiển thị sau này.

---

## 1. Phân tích Cấu trúc Dự án Kaneo

Qua khảo sát mã nguồn dự án Kaneo, chúng ta có các thông tin kiến trúc cốt lõi sau:
* **Kiến trúc Monorepo:** Dự án được tổ chức dưới dạng monorepo quản lý bởi `pnpm` và `turbo`. Phần Backend nằm ở `apps/api`.
* **Framework Backend:** Sử dụng **Hono** (chạy trên môi trường Node.js server) với thư viện validation là **Valibot**.
* **Cơ sở dữ liệu:** Sử dụng **PostgreSQL** đi kèm với **Drizzle ORM** để quản lý Schema, Quan hệ và Migrations.
* **Xác thực người dùng:** Sử dụng **Better Auth**, thông tin người dùng được truyền qua middleware và có sẵn trong Hono Context (`c.get("userId")`).
* **Hệ thống Context & Event nội bộ:**
  * Có cơ chế **AsyncLocalStorage** (`eventContext`) đặt tại `apps/api/src/events/index.ts` để lưu vết `initiatorId` (UserId kèm theo thông tin Window ID từ Client) xuyên suốt một Request Thread.
  * Đang sở hữu một **Local Event Bus** (`publishEvent` và `subscribeToEvent` sử dụng Node.js `EventEmitter`). Hệ thống hiện tại đã phát sự kiện (publish) cho hầu hết các hành động liên quan đến Task (ví dụ: `task.created`, `task.moved`, `task.status_changed`, `task.priority_changed`, `task.due_date_changed`,...) và Sprint (`sprintCreated`, `sprintUpdated`,...).
* **Hệ thống Activity hiện tại:**
  * Lớp bảng `activityTable` hiện có chỉ hỗ trợ lưu nhật ký hoạt động **ở cấp độ Task** (bắt buộc liên kết với `task_id` khóa ngoại). Do đó, nó không thể lưu trữ log hệ thống chung cho các hoạt động ngoài Task như: tạo project mới, thay đổi cài đặt workspace, mời thành viên, thay đổi cột trạng thái, v.v.

---

## 2. Phương án Ghi Log: Event-Driven Audit Logging (Ghi log qua Sự kiện)

Phương án tối ưu nhất cho Kaneo là **Ghi log bất đồng bộ dựa trên Sự kiện (Event-Driven Audit Logging)**:

### 2.1. Nguyên lý hoạt động:
1. **Lắng nghe sự kiện:** Viết một Module Audit Log chạy ngầm. Khi server khởi động, module này đăng ký lắng nghe (`subscribeToEvent`) tất cả các sự kiện thay đổi trạng thái của thực thể (`workspace.*`, `project.*`, `sprint.*`, `column.*`, `task.*`, `integration.*`).
2. **Khai thác dữ liệu từ Event:**
  * **Ai thay đổi (Who):** Lấy từ thuộc tính `userId`/`currentUserId` truyền trong Payload của Event, hoặc trích xuất từ `eventContext` (`AsyncLocalStorage`) nếu có.
  * **Thay đổi những gì (What):** Sự khác biệt (diff) giữa dữ liệu cũ và mới. Trong payload của các sự kiện cập nhật hiện tại, hệ thống đã truyền kèm dữ liệu cũ/mới. Chúng ta sẽ chuẩn hóa dữ liệu này và lưu vào cột `changes` dạng JSONB.
  * **Thời điểm (When):** Lấy chính xác từ trường `timestamp` kiểu ISO-8601 được đính kèm trong Event Payload phát ra tại thời điểm thay đổi dữ liệu thực tế (được định nghĩa là `timestamp: new Date().toISOString()` ở `apps/api/src/events/index.ts`). Giá trị này sẽ được parse sang kiểu `Date` lưu vào DB để đảm bảo độ chính xác tuyệt đối (gồm đầy đủ giờ, phút, giây, ngày, tháng, năm và múi giờ).
3. **Thực hiện ghi log bất đồng bộ:** Việc ghi log vào database PostgreSQL được thực hiện bất đồng bộ trong hàm callback của Subscriber, đảm bảo không chặn thời gian phản hồi API chính của người dùng.

### 2.2. So sánh tính ưu việt với phương pháp HTTP Middleware (AOP-like):
* **Tính bao phủ toàn diện:** Phương án Event-Driven ghi nhận được thay đổi từ mọi luồng (HTTP REST API, WebSocket, Scheduler/Cron Job chạy ngầm, webhook từ Slack/Github/Jira). Trong khi đó, HTTP Middleware chỉ bắt được REST API thông thường, bỏ sót hoàn toàn các thay đổi từ WebSocket hoặc Cron Job.
* **Tối ưu hiệu năng:** Ghi log qua Event được xử lý bất đồng bộ, trong khi HTTP Middleware xử lý đồng bộ làm tăng độ trễ (latency).
* **Dễ lấy dữ liệu cũ (Old Value):** Service nghiệp vụ trước khi cập nhật DB có sẵn dữ liệu cũ để truyền vào Event payload. Nếu dùng HTTP Middleware, ta buộc phải query ngược lại DB trước khi lưu để lấy trạng thái cũ, gây lãng phí tài nguyên.

### 2.3. Các nguyên tắc thiết kế quan trọng (Key Design Decisions):
* **Thực thi Bất đồng bộ (Asynchronous Execution):** Việc xử lý tính toán diff và lưu trữ log vào database được chạy bất đồng bộ hoàn toàn qua cơ chế Event. API chính phản hồi ngay lập tức cho người dùng, không bị ảnh hưởng hiệu năng.
* **Phân quyền xem log (Access Control):** API xem lịch sử log chỉ cho phép các thành viên có vai trò (role) là `owner` hoặc `admin` của Workspace đó truy cập. Các vai trò khác (`member`, `guest`) khi gọi API sẽ nhận phản hồi lỗi `403 Forbidden`.
* **Không Backfill dữ liệu (No Backfill):** Hệ thống chỉ ghi nhận log từ thời điểm tính năng này được kích hoạt và triển khai mã nguồn trở đi. Không thực hiện quét ngược dữ liệu cũ và tự tạo log cho quá khứ.
* **An toàn dữ liệu khi xóa User (User Deletion Safety):** Khi tài khoản của một thành viên bị xóa khỏi hệ thống:
  - Bản ghi log quá khứ của họ **không bị mất**.
  - Khóa ngoại `user_id` (actor_id) liên kết với bảng User sẽ tự động chuyển về `null` nhờ cơ chế `onDelete: "set null"`.
  - Hệ thống vẫn hiển thị được chính xác danh tính người thực hiện nhờ các trường lưu trữ dự phòng `user_name` và `user_email` được sao chép (snapshot) trực tiếp tại thời điểm thao tác.
* **Tính bất biến của Audit Log (Log Immutability):** Hệ thống chỉ cung cấp duy nhất hai phương thức: Ghi log (chạy ngầm thông qua Event listener khi có thay đổi) và Đọc log (qua API GET cho Owner/Admin). Tuyệt đối **không xây dựng bất kỳ API PUT, PATCH, hay DELETE** nào đối với tài nguyên `audit_log`, đảm bảo thông tin lịch sử là hoàn toàn trung thực, tường minh và không thể bị sửa đổi hay chối bỏ.

---

---

## 3. Khảo sát mã nguồn: Danh sách các sự kiện cần bổ sung

Hệ thống hiện tại đã phát sự kiện đầy đủ cho **Task** và **Sprint**. Tuy nhiên, để đáp ứng yêu cầu check log toàn diện tất cả các thay đổi cấu trúc hệ thống, ta cần bổ sung mã nguồn để phát thêm các sự kiện còn thiếu ở các Controller sau:

| Thực thể | Hành động | Trạng thái hiện tại | Sự kiện cần phát hành (`publishEvent`) | Vị trí cần bổ sung |
| :--- | :--- | :--- | :--- | :--- |
| **Workspace** | Tạo mới | Đã có | `workspace.created` | `apps/api/src/auth.ts` (Organization hook) |
| | Cập nhật | **Thiếu** | `workspace.updated` | Khi chỉnh sửa tên, logo, cài đặt của Workspace |
| | Xóa | **Thiếu** | `workspace.deleted` | Khi xóa Workspace |
| | Mời thành viên | **Thiếu** | `workspace.member_invited` | Sau khi gửi email mời thành viên |
| | Nhận lời mời | **Thiếu** | `workspace.member_joined` | Khi thành viên bấm chấp nhận lời mời tham gia |
| | Thay đổi vai trò | **Thiếu** | `workspace.member_updated` | Khi thay đổi vai trò thành viên trong Workspace |
| | Xóa thành viên | **Thiếu** | `workspace.member_removed` | Khi xóa thành viên khỏi Workspace |
| | Hủy lời mời | **Thiếu** | `workspace.member_invited_cancelled` | Khi hủy/thu hồi lời mời thành viên |
| **Project** | Tạo mới | **Thiếu** | `project.created` | `apps/api/src/project/controllers/create-project.ts` |
| | Cập nhật | **Thiếu** | `project.updated` | `apps/api/src/project/controllers/update-project.ts` |
| | Lưu trữ | **Thiếu** | `project.archived` | `apps/api/src/project/controllers/archive-project.ts` |
| | Bỏ lưu trữ | **Thiếu** | `project.unarchived` | `apps/api/src/project/controllers/unarchive-project.ts` |
| | Xóa bỏ | **Thiếu** | `project.deleted` | `apps/api/src/project/controllers/delete-project.ts` |
| **Column** | Tạo mới | **Thiếu** | `column.created` | `apps/api/src/column/controllers/create-column.ts` |
| | Cập nhật tên | **Thiếu** | `column.updated` | `apps/api/src/column/controllers/update-column.ts` |
| | Sắp xếp vị trí | **Thiếu** | `column.reordered` | `apps/api/src/column/controllers/reorder-columns.ts` |
| | Xóa bỏ | **Thiếu** | `column.deleted` | `apps/api/src/column/controllers/delete-column.ts` |
| **Label** | Tạo mới | **Đã bổ sung** | `label.created` | `apps/api/src/label/controllers/create-label.ts` |
| | Cập nhật | **Đã bổ sung** | `label.updated` | `apps/api/src/label/controllers/update-label.ts` |
| | Xóa bỏ | **Đã bổ sung** | `label.deleted` | `apps/api/src/label/controllers/delete-workspace-label.ts` |
| | Gán nhãn cho task | **Đã bổ sung** | `task.label_assigned` | `apps/api/src/label/controllers/assign-label-to-task.ts` |
| | Gỡ nhãn khỏi task | **Đã bổ sung** | `task.label_unassigned` | `apps/api/src/label/controllers/unassign-label-from-task.ts` |
| **Task / Ticket**| Thêm/Sửa/Xoá Parent | **Đã bổ sung** | `task.parent_changed` | `apps/api/src/task/controllers/update-task.ts` |
| | Thay đổi Sprint | **Đã bổ sung** | `task.sprint_changed` | `apps/api/src/task/controllers/update-task.ts` |

*Lưu ý: Thao tác Log time (ghi nhận thời gian làm việc) không được lưu trữ trong Audit Log.*

---

### 3.2. Quy chuẩn Cấu trúc Event Payload (Event Payload Schema Standards)

Để Module Audit Log Listener có thể đọc và ghi log một cách đồng bộ, thống nhất, các sự kiện phát đi từ ứng dụng bắt buộc phải tuân theo giao ước cấu trúc Payload sau:

#### A. Đối với sự kiện Tạo mới (`*.created`) và Xóa bỏ (`*.deleted`):
```typescript
interface EntityMutationPayload {
  workspaceId: string;           // Bắt buộc (hoặc null đối với sự kiện global)
  projectId?: string;            // Bắt buộc đối với thực thể thuộc Project (task, sprint, column)
  userId: string;                // ID người thực hiện thao tác
  entityId: string;              // ID của thực thể bị tác động
  entityName: string;            // Tên/tiêu đề của thực thể tại thời điểm thao tác
  snapshot: Record<string, any>; // Ảnh chụp toàn bộ object (dùng để lưu trường snapshot trong DB)
}
```

#### B. Đối với sự kiện Cập nhật cấu hình/giá trị (`*.updated` hoặc các thay đổi thuộc tính cụ thể):
Hệ thống **hỗ trợ cả hai dạng dưới đây và sẽ sử dụng song song tùy thuộc vào từng trường hợp cụ thể** để tối ưu hóa hiệu năng và mang lại sự tiện lợi nhất cho lập trình viên khi viết code:

* **Dạng 1: Dành cho thay đổi đơn lẻ (Single Field Change) - Sử dụng khi thay đổi 1-2 thuộc tính xác định:**
  * **Trường hợp áp dụng:** Các thao tác thay đổi nhanh một trường duy nhất như: đổi độ ưu tiên Task, chuyển trạng thái cột, đổi ngày hết hạn.
  * **Đặc điểm:** Payload cực kỳ gọn nhẹ, Controller chỉ cần bắn trực tiếp tên trường và cặp giá trị cũ/mới mà không cần lấy toàn bộ dữ liệu đối tượng lên để so sánh.
  ```typescript
  interface SingleUpdatePayload {
    workspaceId: string;
    projectId?: string;
    userId: string;
    entityId: string;
    entityName: string;
    changes: Array<{
      field: string;
      oldValue: any;
      newValue: any;
    }>;
  }
  ```

* **Dạng 2: Dành cho thay đổi lớn (Full State Update) - Sử dụng khi cập nhật Form lớn hoặc nhiều thuộc tính đồng thời:**
  * **Đánh giá khả năng xảy ra:** **Chắc chắn xảy ra và cực kỳ phổ biến** trong dự án Kaneo. Ví dụ khi người dùng chỉnh sửa thông tin dự án (tên, mô tả, logo, slug, quyền riêng tư cùng lúc tại `update-project.ts`), cập nhật thông tin cài đặt Workspace, hoặc cập nhật chi tiết một Sprint (`update-sprint.ts`). 
  * **Đặc điểm:** Giúp lập trình viên rảnh tay. Controller chỉ cần lấy bản ghi cũ (`oldData` trước khi lưu) và bản ghi mới (`newData` sau khi lưu) gửi qua Event payload. Module Audit Log Listener sẽ tự động chạy hàm đệ quy để tính toán sự khác biệt (deep diff) và lưu mảng `changes` vào DB, giảm thiểu code thủ công ở tầng Controller.
  ```typescript
  interface FullStateUpdatePayload {
    workspaceId: string;
    projectId?: string;
    userId: string;
    entityId: string;
    entityName: string;
    oldData: Record<string, any>;
    newData: Record<string, any>;
  }
  ```

### 3.2.1. Hướng dẫn chọn dạng phù hợp và Cách xử lý trong Code
Trong mã nguồn, Audit Log Listener sẽ phân biệt 2 dạng payload này bằng **TypeScript Type Guards (hoặc kiểm tra thuộc tính)** để xử lý ghi log tương ứng:

```typescript
// Hàm kiểm tra định dạng Payload tại Audit Log Listener
function isSingleUpdatePayload(payload: any): payload is SingleUpdatePayload {
  return "changes" in payload && Array.isArray(payload.changes);
}

// Logic xử lý ghi log
subscribeToEvent<any>("*.updated", async (payload) => {
  let finalChanges: Array<{ field: string; oldValue: any; newValue: any }> = [];

  if (isSingleUpdatePayload(payload)) {
    // DẠNG 1: Sử dụng mảng thay đổi có sẵn
    finalChanges = payload.changes;
  } else if ("oldData" in payload && "newData" in payload) {
    // DẠNG 2: Tự động so khớp tìm khác biệt (Deep Diff)
    finalChanges = calculateDeepDiff(payload.oldData, payload.newData);
  }

  // Thực hiện ghi log vào DB...
});
```

#### Quy tắc lựa chọn khi viết code ở Controller/Service:
1. **Chọn Dạng 1 khi:** API của bạn là API chuyên biệt sửa 1-2 trường cố định (Ví dụ: `update-task-priority`, `update-task-status`). Việc truyền trực tiếp Dạng 1 giúp giảm tải truy vấn DB và payload cực nhẹ.
2. **Chọn Dạng 2 khi:** API của bạn là API cập nhật form lớn, nhận vào body chứa nhiều trường thay đổi linh hoạt (Ví dụ: `updateProject`, `updateSprint`). Việc sử dụng Dạng 2 giúp lập trình viên không phải viết hàng chục dòng `if-else` so sánh thủ công cho từng thuộc tính.

---

### 3.3. Logic phân giải Siêu dữ liệu tại Audit Log Listener (Metadata Resolution Logic)

Khi nhận được sự kiện từ Event Bus, Audit Log Listener sẽ thực hiện các bước xử lý ngầm (background tasks) sau trước khi ghi vào Database:

1. **Phân giải thông tin Người thao tác (Actor Resolution):**
   * Sử dụng `userId` trong Payload sự kiện để truy vấn nhanh `userTable` nhằm lấy `name` và `email` hiện tại.
   * Gán giá trị lấy được vào cột `userName` và `userEmail` trong bảng `audit_log`.
   * **Dự phòng (Fallback):** Nếu không tìm thấy user (ví dụ: tài khoản hệ thống hoặc bị gỡ bỏ trước đó), gán mặc định `userName = "system"` hoặc `"Thành viên đã gỡ"`.

2. **Phân giải thông tin Tên Dự án & Workspace:**
   * **Đối với các hành động thông thường (INSERT/UPDATE):** Sử dụng `projectId` và `workspaceId` từ Payload sự kiện để thực hiện query nhanh tên hiển thị hiện tại trong `projectTable` và `workspaceTable`, sau đó gán vào `projectName` và `workspaceName`.
   * **Đối với hành động Xóa (DELETE - Quan trọng):** Khi một thực thể bị xóa cứng khỏi database (Ví dụ: `project.deleted`), ta **không thể query** tên của nó từ bảng dữ liệu được nữa. Trong trường hợp này, Audit Log Listener phải lấy trực tiếp tên dự án/workspace được đính kèm sẵn trong Payload sự kiện (`projectName` / `workspaceName`) để lưu thẳng vào DB log.

---

## 4. Thiết kế Cơ sở dữ liệu (Database Schema Design)

Bảng `audit_log` được khai báo trong file `apps/api/src/database/schema.ts` với cấu trúc như sau:

### 4.1. Mã nguồn khai báo bảng (Drizzle ORM):

```typescript
import { pgTable, text, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { createId } from "@paralleldrive/cuid2";
import { userTable } from "./user";
import { workspaceTable } from "./workspace";
import { projectTable } from "./project";

export const auditLogTable = pgTable(
  "audit_log",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .references(() => workspaceTable.id, { onDelete: "cascade" }), // Để null đối với một số hành động toàn hệ thống
    workspaceName: text("workspace_name"), // Lưu dự phòng tên workspace phòng trường hợp workspace bị xóa cứng
    projectId: text("project_id")
      .references(() => projectTable.id, { onDelete: "set null" }),
    projectName: text("project_name"), // Lưu dự phòng tên project phòng trường hợp project bị xóa cứng
    userId: text("user_id")
      .references(() => userTable.id, { onDelete: "set null" }),
    userName: text("user_name"),   // Lưu dự phòng tên người thao tác để hiển thị nếu user bị xóa cứng sau này
    userEmail: text("user_email"), // Lưu dự phòng email người thao tác
    action: text("action").notNull(), // Ví dụ: 'task.status_changed', 'sprint.started', 'project.created'
    entityType: text("entity_type").notNull(), // Ví dụ: 'workspace', 'project', 'sprint', 'column', 'task', 'member'
    entityId: text("entity_id").notNull(), // ID của thực thể bị tác động
    entityName: text("entity_name"), // Lưu tiêu đề/tên thực thể tại thời điểm đó (để hiển thị nếu thực thể bị xóa cứng)
    changes: jsonb("changes"), // Chi tiết thay đổi: [{ field: "status", oldValue: "todo", newValue: "done" }]
    snapshot: jsonb("snapshot"), // Lưu snapshot trạng thái đối tượng khi tạo mới hoặc xóa bỏ
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).notNull(), // Lưu múi giờ chính xác từ Event timestamp
  },
  (table) => [
    index("audit_log_workspace_id_created_at_idx").on(table.workspaceId, table.createdAt),
    index("audit_log_project_id_created_at_idx").on(table.projectId, table.createdAt),
    index("audit_log_user_id_created_at_idx").on(table.userId, table.createdAt),
    index("audit_log_entity_type_entity_id_idx").on(table.entityType, table.entityId),
  ]
);
```

### 4.2. Điểm cải tiến và kiểm tra tính đầy đủ của thiết kế:
* **`createdAt` với `withTimezone: true`:** PostgreSQL sẽ tạo trường kiểu `timestamp with time zone` (TIMESTAMPTZ) để lưu trữ đầy đủ ngày tháng năm, giờ phút giây kèm múi giờ của client/event một cách chính xác nhất.
* **`user_name` và `user_email` (Lưu dự phòng):** Đảm bảo hiển thị đúng danh tính người dùng thực hiện hành động (Actor) kể cả khi tài khoản của họ bị gỡ bỏ cứng khỏi database. Khóa ngoại `user_id` sẽ nhận giá trị `null` (`onDelete: "set null"`) để không vi phạm ràng buộc dữ liệu, nhưng thông tin lưu dự phòng vẫn hiển thị tốt.
* **`entity_name` (Lưu dự phòng):** Tương tự như thông tin người dùng, khi một Task, Sprint hoặc Column bị xóa cứng, tên nguyên bản của chúng vẫn hiển thị bình thường trong lịch sử thay đổi.
* **`workspace_name` và `project_name` (Lưu dự phòng):** Nếu một dự án hoặc không gian làm việc bị xóa hoàn toàn khỏi DB, các bản ghi log cũ liên quan sẽ không hiển thị các thông báo trống rỗng hoặc lỗi mã khóa ngoại. Chúng vẫn hiển thị rõ ràng thuộc về dự án nào và không gian nào trước đây.
* **`workspace_id` chuyển thành Nullable:** Để hỗ trợ ghi log các hành động đăng ký tài khoản mới hoặc tạo mới Workspace đầu tiên (tại thời điểm đó chưa xác định được workspace context trong session).

---

---

## 5. Thiết kế API truy vấn Audit Log (Query API Design)

Để phục vụ giao diện hiển thị lịch sử thay đổi (check log) linh hoạt, trực quan và tối ưu hiệu năng cho người dùng, API truy vấn Audit Log được thiết kế như sau:

### 5.1. Thông tin Endpoint
* **HTTP Method:** `GET`
* **Path:** `/api/workspaces/:workspaceId/audit-logs`
* **Xác thực & Phân quyền:** 
  - Người dùng phải đăng nhập hệ thống.
  - Phải có quyền truy cập vào Workspace chỉ định.
  - **Giới hạn vai trò:** Chỉ cho phép các thành viên có vai trò `owner` hoặc `admin` trong bảng thành viên Workspace (`workspace_member.role`) truy cập. Yêu cầu này sẽ được kiểm tra thông qua middleware tùy chỉnh (custom middleware) trước khi xử lý truy vấn. Các vai trò khác như `member` hay `guest` sẽ bị chặn với mã lỗi `403 Forbidden`.

### 5.2. Các Query Parameters hỗ trợ (Bộ lọc & Tìm kiếm)

| Tham số | Kiểu dữ liệu | Mô tả | Chi tiết truy vấn DB |
| :--- | :--- | :--- | :--- |
| **`projectId`** | `String` | Lọc log thuộc một dự án cụ thể. | `eq(auditLogTable.projectId, projectId)` |
| **`taskId`** | `String` | Lọc log thuộc một Task cụ thể. | `and(eq(auditLogTable.entityType, 'task'), eq(auditLogTable.entityId, taskId))` |
| **`sprintId`** | `String` | Lọc log thuộc một Sprint cụ thể. | `and(eq(auditLogTable.entityType, 'sprint'), eq(auditLogTable.entityId, sprintId))` |
| **`userId`** | `String` | Lọc theo người thực hiện hành động. | `eq(auditLogTable.userId, userId)` |
| **`entityType`**| `String` | Lọc theo loại thực thể (Ví dụ: `task`, `project`, `sprint`, `column`). | `eq(auditLogTable.entityType, entityType)` |
| **`action`** | `String` | Lọc theo hành động cụ thể (Ví dụ: `task.status_changed`). | `eq(auditLogTable.action, action)` |
| **`startDate`** | `String` | Lọc log bắt đầu từ thời điểm này (Dạng ISO-8601). | `gte(auditLogTable.createdAt, new Date(startDate))` |
| **`endDate`** | `String` | Lọc log kết thúc tại thời điểm này (Dạng ISO-8601). | `lte(auditLogTable.createdAt, new Date(endDate))` |
| **`search`** | `String` | Tìm kiếm tự do theo từ khóa (Không phân biệt chữ hoa chữ thường). | So khớp `ilike` trên các trường: `user_name`, `user_email`, `entity_name`, `action`. |
| **`page`** | `Number` | Số trang cần lấy (Mặc định: `1`). | Sử dụng trong tính toán `offset` |
| **`limit`** | `Number` | Số lượng bản ghi trên mỗi trang (Mặc định: `50`, tối đa `100`). | Sử dụng trong `.limit(pageSize)` |

### 5.3. Định dạng Dữ liệu Phản hồi (JSON Response Body)

Hệ thống sẽ trả về cấu trúc phân trang chuẩn để Frontend dễ dàng hiển thị giao diện phân trang (Pagination):

```json
{
  "data": [
    {
      "id": "cuid_audit_log_1",
      "workspaceId": "cuid_workspace_123",
      "projectId": "cuid_project_456",
      "userId": "cuid_user_789",
      "userName": "Nguyễn Văn A",
      "userEmail": "a.nguyen@kaneo.dev",
      "action": "task.status_changed",
      "entityType": "task",
      "entityId": "cuid_task_999",
      "entityName": "Thiết kế API Check Log",
      "changes": [
        {
          "field": "status",
          "oldValue": "in-progress",
          "newValue": "in-review"
        }
      ],
      "snapshot": null,
      "ipAddress": "192.168.1.100",
      "userAgent": "Mozilla/5.0...",
      "createdAt": "2026-07-07T04:31:00.123Z"
    }
  ],
  "pagination": {
    "total": 125,
    "page": 1,
    "limit": 50,
    "totalPages": 3
  }
}
```

---

## 6. Thiết kế Giao diện UI/UX ở phía Frontend (FE UI/UX Design)

Để đảm bảo lịch sử thay đổi (check log) được hiển thị mạch lạc, khoa học và dễ sử dụng cho các quản trị viên, giao diện Frontend cần tuân thủ các hướng dẫn thiết kế sau:

### 6.1. Vị trí đặt Log trên giao diện (UI Placement)
* **Cấp độ Workspace (Workspace-level Log):** 
  * Đây là nơi hiển thị toàn bộ lịch sử biến động cấu trúc hệ thống của mọi dự án thuộc Workspace.
  * Vị trí đặt: Thêm một tab tên là **"Audit Logs" (Nhật ký hệ thống)** trong màn hình **Workspace Settings (Cài đặt Workspace)**.
  * Phân quyền: Tab này **chỉ hiển thị** cho người dùng có vai trò `owner` hoặc `admin`. Đối với thành viên thường (`member`, `guest`), tab này sẽ hoàn toàn ẩn đi.
* **Cấp độ Task (Task-level Log):**
  * Lịch sử hoạt động riêng của từng Task sẽ tiếp tục hiển thị tại tab **"Activity"** trong modal chi tiết của Task đó để các thành viên thông thường dễ dàng theo dõi tiến độ.

### 6.2. Thiết kế Màn hình hiển thị danh sách Log (List Log View)
Giao diện Audit Logs cấp Workspace sẽ bao gồm các phần chính sau:

#### A. Thanh bộ lọc và Tìm kiếm (Filter & Search Header)
* **Thanh tìm kiếm (`Search Input`):** Cho phép nhập từ khóa tìm kiếm nhanh, lọc theo tên người thực hiện, email, hoặc tên thực thể.
* **Dropdown Lọc Dự án (`Select Project`):** Lọc các thay đổi thuộc về một dự án cụ thể.
* **Dropdown Lọc Loại Thực thể (`Select Entity Type`):** Lọc theo các loại `task`, `sprint`, `project`, `column`, `member`, `integration`.
* **Bộ chọn Khoảng thời gian (`Date Range Picker`):** Lọc các thay đổi phát sinh từ ngày/giờ nào đến ngày/giờ nào.

#### B. Luồng Lịch sử Hoạt động (Activity Timeline Feed)
Hiển thị danh sách log theo định dạng dòng thời gian (Timeline) từ mới nhất đến cũ nhất. Mỗi dòng log gồm các phần:
1. **Mốc thời gian (Timestamp):** Hiển thị ngày giờ đầy đủ (Ví dụ: `07/07/2026 13:42:23`), tự động chuyển đổi sang múi giờ địa phương của trình duyệt người dùng.
2. **Ảnh đại diện & Thông tin người thực hiện (Actor):**
   * Hiển thị Avatar tròn + Tên người thực hiện + Email.
   * Nếu người thao tác đã bị xóa khỏi hệ thống, hiển thị thông tin email dự phòng kèm nhãn màu xám: `[Đã gỡ tài khoản]`.
3. **Mô tả hành động bằng ngôn ngữ tự nhiên (Formatted Sentence):** Dựa vào trường `action` và `changes` để sinh câu thông báo trực quan bằng tiếng Việt:
   * *Tạo mới:* "Đã tạo dự án mới **[Tên dự án]**" hoặc "Đã thêm Task mới **[Tiêu đề Task]**".
   * *Thay đổi:* "Đã thay đổi **Độ ưu tiên** của Task **[Tiêu đề]** từ `Thấp` sang `Cao`".
   * *Xóa:* "Đã xóa Sprint **[Tên Sprint]**".
4. **Nhãn phân loại hành động (Action Badge):** Sử dụng các biểu tượng và màu sắc khác nhau để dễ nhận diện:
   * **Tạo mới (Create):** Icon cộng xanh lá (`+`).
   * **Chỉnh sửa (Update):** Icon bút chì xanh dương (`✏️`).
   * **Xóa bỏ (Delete):** Icon thùng rác đỏ (`🗑️`).
5. **Xem chi tiết thay đổi (Diff Detail Panel):**
   * Đối với các hành động cập nhật, cung cấp một nút bấm **"Chi tiết" (Toggle details)**.
   * Khi click, sẽ mở rộng hiển thị một bảng so sánh nhỏ chỉ ra chính xác:
     * *Thuộc tính thay đổi (Field)*
     * *Giá trị cũ (Old Value) - Highlight nền đỏ nhẹ*
     * *Giá trị mới (New Value) - Highlight nền xanh lá nhẹ*

#### C. Thanh Phân trang (Pagination)
* Hiển thị dropdown cho phép chọn số dòng trên mỗi trang (`20`, `50`, `100`).
* Nút điều hướng trang (`Trước`, `Sau`) kèm văn bản hiển thị vị trí hiện tại: `Trang X trên tổng số Y trang (Tổng cộng Z bản ghi)`.

---

## 7. Kế hoạch Triển khai (Step-by-Step Implementation)

1. **Bước 1: Cập nhật Schema & Chạy Migration**
   * Khai báo bảng `auditLogTable` trong `apps/api/src/database/schema.ts`.
   * Export bảng trong `apps/api/src/database/index.ts` và relations trong `apps/api/src/database/relations.ts`.
   * Chạy lệnh tạo migration và deploy cập nhật database.

2. **Bước 2: Bổ sung các Sự kiện còn thiếu**
   * Thực hiện chèn code `publishEvent` vào các vị trí Controller được liệt kê ở mục số 3.

3. **Bước 3: Phát triển Module Audit Log Listener**
   * Tạo thư mục `apps/api/src/audit-log/` và file `index.ts`.
   * Đăng ký lắng nghe các sự kiện qua `subscribeToEvent`.
   * Khi nhận được sự kiện, trích xuất dữ liệu, định dạng thông tin thay đổi vào `changes` hoặc `snapshot`.
   * Thực hiện lưu vào bảng `audit_log` với trường `createdAt` được lấy bằng `new Date(event.timestamp)`.

4. **Bước 4: Thiết lập API truy vấn Log phục vụ hiển thị**
   * Xây dựng API GET `/api/workspaces/:workspaceId/audit-logs` trong thư mục `apps/api/src/audit-log/` sử dụng schema query ở mục số 5.
   * Đăng ký route này vào server chính trong `apps/api/src/index.ts`.

