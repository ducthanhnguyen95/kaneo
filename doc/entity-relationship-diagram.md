# Entity Relationship Diagram — Kaneo

Tài liệu mô tả mô hình dữ liệu PostgreSQL của Kaneo, được định nghĩa bằng [Drizzle ORM](https://orm.drizzle.team/). Mục tiêu của tài liệu là giúc bạn nhanh chóng nắm được:

- Có những bảng nào, vai trò nghiệp vụ của từng bảng.
- Quan hệ và ràng buộc (FK, unique, cascade) giữa các bảng.
- Các quy ước (naming, soft-delete, archive, audit) được áp dụng nhất quán.
- Cách thay đổi schema và sinh migration.

> **File tham chiếu chính:**
> - Runtime schema: [`apps/api/src/database/schema.ts`](../apps/api/src/database/schema.ts)
> - Định nghĩa quan hệ Drizzle: [`apps/api/src/database/relations.ts`](../apps/api/src/database/relations.ts)
> - Migration đã áp dụng: [`apps/api/drizzle/`](../apps/api/drizzle/)
>
> File [`apps/api/auth-schema.ts`](../apps/api/auth-schema.ts) là **bản sinh ra bởi Better Auth CLI** (`npx @better-auth/cli generate`) — phục vụ kiểm tra/đồng bộ với plugin Better Auth, **không được nạp lúc runtime**. Khi có khác biệt thì lấy `schema.ts` làm chuẩn.

---

## 1. Quy ước & nguyên tắc thiết kế

### 1.1. Quy ước đặt tên

| Đối tượng | Quy ước | Ví dụ |
|-----------|---------|-------|
| Tên bảng | `snake_case`, số ít | `task`, `workspace_member` |
| Tên cột | `snake_case` | `project_id`, `created_at` |
| Khóa ngoại | hậu tố `_id` | `user_id`, `task_id` |
| Index | `{table}_{column}_idx` | `task_projectId_idx` |
| Unique constraint | `{table}_{cols}_unique` | `task_project_number_unique` |

Trong TypeScript thì biến bảng dùng `camelCase` + hậu tố `Table` (ví dụ `taskTable`, `workspaceUserTable`), khi định nghĩa `pgTable("…")` thì truyền tên thực ở DB.

### 1.2. Trường bắt buộc của mọi bảng

Hầu hết các bảng đều có:

- **`id: text`** — khóa chính, sinh bằng [`@paralleldrive/cuid2`](https://github.com/paralleldrive/cuid2):
  ```ts
  id: text("id").$defaultFn(() => createId()).primaryKey()
  ```
- **`created_at: timestamp`** — `defaultNow().notNull()`, không bao giờ thay đổi.
- **`updated_at: timestamp`** — `defaultNow().$onUpdate(() => new Date()).notNull()`, tự cập nhật mỗi lần Drizzle ghi.

Một số bảng cũ (Better Auth) như `session`, `team`, `team_member`, `apikey` dùng `id` do client tạo (không `$defaultFn`) hoặc thiếu `updated_at` mặc định — đây là chủ ý để tương thích với Better Auth.

### 1.3. Cascade behaviour

Quy ước trong [`.cursor/rules/database-schema.mdc`](../.cursor/rules/database-schema.mdc):

- **Xóa entity cha → xóa entity con** mặc định dùng `onDelete: "cascade"`.
- **Trường nullable + muốn giữ lại con** dùng `onDelete: "set null"` (ví dụ `task.column_id`, `task.parent_id`, `asset.created_by`).
- **`onUpdate: "cascade"`** được dùng nhất quán để cho phép đổi ID mà không vỡ FK.

### 1.4. Soft delete & archive

- `task.is_deleted` + `task.deleted_at` — task được xóa mềm, vẫn nằm trong DB để khôi phục hoặc audit.
- `project.archived_at` — đánh dấu dự án đã đóng (không xóa, vẫn truy vấn được).

Các bảng còn lại dùng hard-delete (rely on cascade).

### 1.5. Khóa ngoại tổng hợp (composite FK)

Để chống "rò rỉ" giữa các workspace, một vài quan hệ dùng composite FK trên `(workspace_id, …)`:

- `project_workspace_id_id_unique` trên `project(workspace_id, id)` — đóng vai trò "target" cho composite FK.
- `user_notification_workspace_rule` có unique `(workspace_id, id)` cùng mục đích.
- `user_notification_workspace_project` reference đồng thời `(workspace_id, workspace_rule_id)` và `(workspace_id, project_id)` để bắt buộc rule và project phải cùng workspace.

---

## 2. Tổng quan theo miền

| Miền | Bảng chính | Bảng phụ trợ |
|------|------------|--------------|
| Xác thực & người dùng | `user` | `session`, `account`, `verification`, `apikey`, `device_code` |
| Tổ chức | `workspace` | `workspace_member`, `team`, `team_member`, `invitation` |
| Dự án & Kanban | `project`, `column` | `workflow_rule` |
| Công việc | `task` | `task_relation`, `task_reminder_sent`, `time_entry`, `activity`, `comment`, `label`, `external_link` |
| Tệp đính kèm | `asset` | — |
| Thông báo | `notification` | `user_notification_preference`, `user_notification_workspace_rule`, `user_notification_workspace_project` |
| Tích hợp | `integration` | `github_integration`, `external_link`, `workflow_rule` |

**Phân cấp nghiệp vụ chính:**

```
workspace ──┬─ workspace_member ── user
            ├─ team ── team_member ── user
            ├─ invitation
            └─ project ──┬─ column ──┬─ task ── activity / comment / time_entry / label / asset / external_link
                         │           └─ workflow_rule (column đích)
                         ├─ integration ── external_link
                         └─ github_integration
```

---

## 3. Sơ đồ tổng quan (high-level)

Sơ đồ rút gọn giúp nhìn bao quát các liên kết quan trọng nhất:

```mermaid
erDiagram
    user ||--o{ workspace_member : joins
    user ||--o{ team_member : joins
    workspace ||--o{ workspace_member : has
    workspace ||--o{ team : has
    workspace ||--o{ project : contains
    workspace ||--o{ invitation : sends

    project ||--o{ column : defines
    project ||--o{ task : contains
    project ||--o| github_integration : has
    project ||--o{ integration : configures

    column ||--o{ task : groups
    user ||--o{ task : assigned

    task ||--o{ activity : logs
    task ||--o{ comment : has
    task ||--o{ time_entry : tracks
    task ||--o{ label : tags
    task ||--o{ external_link : links
    task ||--o{ asset : attaches
    task ||--o{ task : parent_child

    integration ||--o{ external_link : maps

    user ||--o{ notification : receives
    user ||--o| user_notification_preference : configures
    user ||--o{ user_notification_workspace_rule : per_workspace
```

Các sơ đồ chi tiết theo miền nằm ở Phần [4. Sơ đồ chi tiết theo miền](#4-sơ-đồ-chi-tiết-theo-miền).

---

## 4. Sơ đồ chi tiết theo miền

### 4.1. Xác thực & người dùng

```mermaid
erDiagram
    user ||--o{ session : has
    user ||--o{ account : has
    user ||--o{ apikey : owns_via_reference
    user ||--o| user_notification_preference : configures
    user ||--o{ notification : receives
    user ||--o{ device_code : may_authorize

    user {
        text id PK
        text name
        text email UK
        boolean email_verified
        text image
        text locale
        boolean is_anonymous
        timestamp created_at
        timestamp updated_at
    }

    session {
        text id PK
        text user_id FK
        text token UK
        timestamp expires_at
        text ip_address
        text user_agent
        text active_organization_id
        text active_team_id
    }

    account {
        text id PK
        text user_id FK
        text account_id
        text provider_id
        text access_token
        text refresh_token
        text id_token
        timestamp access_token_expires_at
        timestamp refresh_token_expires_at
        text scope
        text password
    }

    verification {
        text id PK
        text identifier
        text value
        timestamp expires_at
    }

    apikey {
        text id PK
        text reference_id FK
        text user_id FK
        text key
        text prefix
        boolean enabled
        boolean rate_limit_enabled
        integer rate_limit_max
        integer remaining
        timestamp expires_at
    }

    device_code {
        text id PK
        text user_id FK
        text device_code UK
        text user_code UK
        text status
        timestamp expires_at
    }
```

**Giải thích:**

- **`user`** là trung tâm của miền xác thực. `email` unique; `is_anonymous = true` đại diện guest account của Better Auth (đăng nhập tạm thời, có thể "link" vào account thật sau).
- **`session`** lưu phiên đăng nhập đang hoạt động (token, IP, user-agent). `active_organization_id` / `active_team_id` lưu context workspace/team mà session đang chọn — dùng để biết hiện user "đang ở" workspace nào mà không cần truyền lên mỗi request.
- **`account`** giữ credentials cho mỗi provider (`credential` cho local password, `google`, `github`, …). Một `user` có thể có nhiều `account` (linked accounts). `password` ở đây là hash cho provider `credential`.
- **`verification`** lưu token xác minh email / quên mật khẩu / magic-link. `identifier` thường là email; **không có FK** tới `user` (cố ý — token được tạo trước khi user tồn tại).
- **`apikey`** (Better Auth API Key plugin) có **hai cột FK tới `user`**:
  - `reference_id` (NOT NULL): user chủ sở hữu chính thức của key (Better Auth dùng cột này).
  - `user_id` (nullable): trường legacy/phụ trợ, cùng tham chiếu tới `user`.
  Có các trường rate-limit (`rate_limit_*`, `remaining`, `request_count`) phục vụ throttle ngay tại tầng API key.
- **`device_code`** triển khai [OAuth 2.0 Device Authorization Grant](https://datatracker.ietf.org/doc/html/rfc8628) — dùng cho CLI / TV / IoT đăng nhập. `user_id` **nullable** vì lúc tạo code chưa biết user nào sẽ approve; `status` lưu trạng thái (`pending` / `approved` / `denied` / `expired`).

### 4.2. Workspace, team & thành viên

```mermaid
erDiagram
    workspace ||--o{ workspace_member : has
    workspace ||--o{ team : has
    workspace ||--o{ project : contains
    workspace ||--o{ invitation : sends
    workspace ||--o{ asset : stores
    workspace ||--o{ label : may_define

    user ||--o{ workspace_member : joins
    user ||--o{ team_member : joins
    user ||--o{ invitation : invites

    team ||--o{ team_member : has

    workspace {
        text id PK
        text name
        text slug UK
        text logo
        text metadata
        text description
        timestamp created_at
    }

    workspace_member {
        text id PK
        text workspace_id FK
        text user_id FK
        text role
        timestamp joined_at
    }

    team {
        text id PK
        text workspace_id FK
        text name
        timestamp created_at
        timestamp updated_at
    }

    team_member {
        text id PK
        text team_id FK
        text user_id FK
        text role
        timestamp created_at
    }

    invitation {
        text id PK
        text workspace_id FK
        text inviter_id FK
        text email
        text role
        text team_id
        text status
        timestamp expires_at
        timestamp created_at
    }
```

**Giải thích:**

- **`workspace`** là **tenant** — đơn vị phân vùng dữ liệu cấp cao nhất (toàn bộ project, task, asset đều thuộc về một workspace). `slug` unique toàn hệ thống và dùng làm URL.
- **`workspace_member`** là bảng nối **N:M** giữa `user` và `workspace`. `role` chứa quyền hạn (mặc định `"member"`, các giá trị khác: `"owner"`, `"admin"`, …). `joined_at` đánh dấu thời điểm tham gia.
- **`team`** là nhóm con bên trong workspace để chia tổ/phòng ban. **`team_member`** lại là bảng nối **N:M** user ↔ team.
- **`invitation`** lưu lời mời tham gia workspace qua email:
  - `inviter_id` là user gửi lời mời.
  - `team_id` (text, **không có FK**) lưu ID team đề xuất gắn — đây là quyết định thiết kế tạm thời để tránh ràng buộc cứng.
  - `status` thường mang giá trị `"pending"` / `"accepted"` / `"rejected"` / `"expired"`.
  - `expires_at` để invalidate lời mời.

### 4.3. Project, cột Kanban & task

```mermaid
erDiagram
    workspace ||--o{ project : owns
    project ||--o{ column : defines
    project ||--o{ task : contains
    project ||--o{ workflow_rule : automates
    project ||--o| github_integration : links
    project ||--o{ integration : configures

    column ||--o{ task : groups
    column ||--o{ workflow_rule : targets

    user ||--o{ task : assigned
    task ||--o{ task : parent_child
    task ||--o{ task_relation : source
    task ||--o{ task_relation : target

    project {
        text id PK
        text workspace_id FK
        text slug
        text icon
        text name
        text description
        boolean is_public
        timestamp archived_at
        timestamp created_at
    }

    column {
        text id PK
        text project_id FK
        text name
        text slug
        integer position
        text icon
        text color
        boolean is_final
        timestamp created_at
        timestamp updated_at
    }

    task {
        text id PK
        text project_id FK
        text assignee_id FK
        text column_id FK
        text parent_id FK
        integer number
        integer position
        text title
        text description
        text status
        text priority
        text type
        timestamp start_date
        timestamp due_date
        integer estimated_time
        integer progress
        boolean is_deleted
        timestamp deleted_at
        timestamp created_at
        timestamp updated_at
    }

    workflow_rule {
        text id PK
        text project_id FK
        text column_id FK
        text integration_type
        text event_type
        timestamp created_at
        timestamp updated_at
    }

    task_relation {
        text id PK
        text source_task_id FK
        text target_task_id FK
        text relation_type
        timestamp created_at
    }
```

**Giải thích:**

- **`project`** thuộc về một `workspace`. Trường nổi bật:
  - `slug` — định danh thân thiện trong URL (chỉ unique trong project hay không phụ thuộc constraint, hiện chỉ có `project_workspace_id_id_unique` trên `(workspace_id, id)`).
  - `icon` mặc định `"Layout"` (tên icon Lucide).
  - `is_public` cho phép share readonly.
  - `archived_at` — soft archive (project không bị xóa).
- **`column`** là cột Kanban / trạng thái workflow của riêng từng project:
  - `position` — thứ tự hiển thị (ASC).
  - `is_final` — cột "đóng" task (Done). Dùng cho thống kê % hoàn thành và rule tự động.
  - `icon`, `color` — UI.
- **`task`** là entity quan trọng nhất:
  - **⚠️ Cột TS `userId` map sang cột DB `assignee_id`** (xem `text("assignee_id")` trong schema). Code Drizzle viết là `task.userId` nhưng SQL/migration là `assignee_id`.
  - `number` là số thứ tự task **trong từng project** (`TASK-1`, `TASK-2`, …); có unique `task_project_number_unique(project_id, number)`.
  - `status` (text) lưu trạng thái logic (`"to-do"` mặc định, có thể `"in-progress"`, `"done"`, …). Đây độc lập với `column_id` — cột có thể đại diện cho status tùy ý.
  - `column_id` **nullable** + `ON DELETE SET NULL` — xóa cột thì task vẫn còn (treo "không có cột").
  - `parent_id` **self-FK** → subtask. `ON DELETE SET NULL` để xóa parent không kéo theo subtask.
  - `type` (text, default `"task"`) phân loại entity: task, subtask, bug, story, … tùy convention frontend.
  - `priority` default `"low"`, `progress` (0..100), `estimated_time` (phút).
  - Soft delete: `is_deleted` + `deleted_at`.
- **`task_relation`** mô hình hóa **liên kết logic giữa hai task** (khác với `parent_id` vốn là cha-con):
  - `relation_type`: `"blocks"`, `"blocked_by"`, `"relates_to"`, `"duplicates"`, …
  - Hai FK đều CASCADE; quan hệ N:M nên cần bảng nối có thuộc tính.
- **`workflow_rule`** là rule tự động hóa: khi `integration_type` (ví dụ `"github"`) phát ra `event_type` (ví dụ `"pull_request.merged"`), task tự chuyển sang `column_id` chỉ định. Quan hệ:
  - `project_id` → project chứa rule.
  - `column_id` → cột đích.

### 4.4. Hoạt động trên task (activity / comment / time / label / external link)

```mermaid
erDiagram
    task ||--o{ activity : logs
    task ||--o{ comment : has
    task ||--o{ time_entry : tracks
    task ||--o{ label : tags
    task ||--o{ external_link : links
    task ||--o{ task_reminder_sent : reminded
    task ||--o{ asset : attaches

    user ||--o{ activity : authors
    user ||--o{ comment : writes
    user ||--o{ time_entry : records

    integration ||--o{ external_link : provides

    activity {
        text id PK
        text task_id FK
        text user_id FK
        text type
        text content
        jsonb event_data
        text external_source
        text external_url
        text external_user_name
        text external_user_avatar
        timestamp created_at
    }

    comment {
        text id PK
        text task_id FK
        text user_id FK
        text content
        timestamp created_at
        timestamp updated_at
    }

    time_entry {
        text id PK
        text task_id FK
        text user_id FK
        text description
        timestamp start_time
        timestamp end_time
        integer duration
        timestamp created_at
    }

    label {
        text id PK
        text task_id FK
        text workspace_id FK
        text name
        text color
        timestamp created_at
        timestamp updated_at
    }

    external_link {
        text id PK
        text task_id FK
        text integration_id FK
        text resource_type
        text external_id
        text url
        text title
        text metadata
        timestamp created_at
        timestamp updated_at
    }

    task_reminder_sent {
        text id PK
        text task_id FK
        text reminder_type
        timestamp created_at
    }
```

**Giải thích:**

- **`activity`** là feed nhật ký sự kiện trên task. Sự kiện có thể đến từ:
  - **Người dùng nội bộ**: `user_id` set, `external_*` rỗng. `type` ví dụ `"status_changed"`, `"assignee_updated"`, `"comment_added"`.
  - **Hệ thống ngoài** (qua webhook tích hợp): `external_source` = `"github"`, `"gitlab"`, …, `external_url` là link đến event, `external_user_name` / `external_user_avatar` hiển thị actor bên ngoài.
  - Có unique `activity_task_external_source_external_url_unique(task_id, external_source, external_url)` để chống ghi trùng khi webhook redeliver.
  - `event_data` (jsonb) lưu payload chi tiết tùy `type`.
- **`comment`** thẳng thắn là bình luận của user trên task. Nhật ký comment thường được nhân bản dưới dạng `activity` `type = "comment_added"` để hiện trong feed.
- **`time_entry`** ghi log thời gian: `start_time` / `end_time` / `duration` (giây). Cho phép `user_id` null (entry hệ thống/legacy).
- **`label`** là nhãn (tag) — thiết kế **lưỡng dụng**:
  - Khi `task_id` không null: label gắn trực tiếp vào task.
  - Khi `task_id` null + `workspace_id` không null: label cấp workspace (template, dùng làm danh sách sẵn).
  - Hai unique constraint riêng cho hai chế độ: `label_task_name_unique(task_id, name)` và `label_workspace_name_unique(workspace_id, name) WHERE task_id IS NULL` (partial unique index).
- **`external_link`** lưu liên kết đến tài nguyên thuộc một tích hợp (PR GitHub, issue Jira, …):
  - `integration_id` chỉ ra **cấu hình tích hợp** nào (xem mục 4.7) đang sở hữu link.
  - `resource_type`: `"pull_request"`, `"issue"`, `"commit"`, …
  - `external_id` + `url`: ID gốc và URL hiển thị.
- **`task_reminder_sent`** là bảng tracker để **chống gửi trùng** nhắc deadline. Mỗi `(task_id, reminder_type)` chỉ tồn tại một bản ghi (unique constraint). Scheduler [`apps/api/src/scheduler/due-date-reminders.ts`](../apps/api/src/scheduler/due-date-reminders.ts) ghi vào đây sau mỗi lần gửi.

### 4.5. Asset (file đính kèm)

```mermaid
erDiagram
    workspace ||--o{ asset : scopes
    project ||--o{ asset : scopes
    task ||--o{ asset : optional
    activity ||--o{ asset : optional
    user ||--o{ asset : created_by

    asset {
        text id PK
        text workspace_id FK
        text project_id FK
        text task_id FK
        text activity_id FK
        text object_key UK
        text filename
        text mime_type
        integer size
        text kind
        text surface
        text created_by FK
        timestamp created_at
    }
```

**Giải thích:**

- File thực tế được lưu ở **object storage** (S3/MinIO); DB chỉ giữ metadata. `object_key` unique = key tuyệt đối trong bucket.
- Ba scope luôn xác định (`workspace_id`, `project_id`) + scope tùy chọn (`task_id`, `activity_id`) cho phép biết file thuộc về task hay nội dung activity nào (ví dụ ảnh paste vào comment).
- `kind` (default `"image"`): `"image"`, `"video"`, `"document"`, … để client render phù hợp.
- `surface` (default `"description"`): bề mặt hiển thị (`"description"`, `"comment"`, `"cover"`, …).
- `created_by` → `user.id` với **`ON DELETE SET NULL`** — xóa user không xóa file (tránh mất dữ liệu).

### 4.6. Thông báo (notification)

```mermaid
erDiagram
    user ||--o| user_notification_preference : global_prefs
    user ||--o{ user_notification_workspace_rule : per_workspace
    workspace ||--o{ user_notification_workspace_rule : scoped
    user_notification_workspace_rule ||--o{ user_notification_workspace_project : filters_projects
    project ||--o{ user_notification_workspace_project : selected
    user ||--o{ notification : receives

    user_notification_preference {
        text id PK
        text user_id FK,UK
        boolean email_enabled
        boolean ntfy_enabled
        text ntfy_server_url
        text ntfy_topic
        text ntfy_token
        boolean gotify_enabled
        text gotify_server_url
        text gotify_token
        boolean webhook_enabled
        text webhook_url
        text webhook_secret
    }

    user_notification_workspace_rule {
        text id PK
        text user_id FK
        text workspace_id FK
        boolean is_active
        boolean email_enabled
        boolean ntfy_enabled
        boolean gotify_enabled
        boolean webhook_enabled
        text project_mode
    }

    user_notification_workspace_project {
        text id PK
        text workspace_id FK
        text workspace_rule_id FK
        text project_id FK
    }

    notification {
        text id PK
        text user_id FK
        text title
        text content
        text type
        jsonb event_data
        boolean is_read
        text resource_id
        text resource_type
        timestamptz created_at
    }
```

**Giải thích — pipeline routing thông báo:**

1. **Global preference** (`user_notification_preference`, 1:1 với user — `user_id` có UNIQUE):
   - Bật/tắt kênh `email`, `ntfy`, `gotify`, `webhook` ở cấp toàn cục.
   - Lưu thông tin kết nối cho mỗi kênh (server URL, token, …).
2. **Workspace rule** (`user_notification_workspace_rule`, N:1 với user, N:1 với workspace, unique `(user_id, workspace_id)`):
   - Override mức global theo từng workspace.
   - `project_mode`: `"all"` (mọi project), hoặc khác (`"include"` / `"exclude"`) → lúc đó cần bảng `user_notification_workspace_project` để chọn project áp dụng.
   - `is_active = false` → tắt thông báo toàn bộ workspace cho user.
3. **Project filter** (`user_notification_workspace_project`):
   - Dùng **composite FK** đảm bảo `workspace_rule` và `project` cùng workspace:
     - `(workspace_id, workspace_rule_id)` → `user_notification_workspace_rule(workspace_id, id)`.
     - `(workspace_id, project_id)` → `project(workspace_id, id)`.
   - Unique `(workspace_rule_id, project_id)` — không trùng project trong cùng rule.
4. **Notification** (`notification`):
   - Thông báo in-app cuối cùng được lưu — kèm `resource_id` + `resource_type` để client mở đúng entity.
   - `created_at` dùng `timestamp("created_at", { withTimezone: true })` — **cột duy nhất trong toàn schema dùng timezone-aware** (do đặc thù hiển thị thời gian theo locale của user).
   - `event_data` (jsonb) lưu payload tùy `type`.

Logic delivery thực tế: [`apps/api/src/notification-preferences/delivery.ts`](../apps/api/src/notification-preferences/delivery.ts).

### 4.7. Tích hợp bên ngoài

```mermaid
erDiagram
    project ||--o| github_integration : one_to_one
    project ||--o{ integration : many_types
    integration ||--o{ external_link : maps
    project ||--o{ workflow_rule : automates

    github_integration {
        text id PK
        text project_id FK,UK
        text repository_owner
        text repository_name
        integer installation_id
        boolean is_active
    }

    integration {
        text id PK
        text project_id FK
        text type
        text config
        boolean is_active
    }
```

**Giải thích:**

- **`github_integration`** là bảng riêng cho GitHub App vì cần chứa `installation_id` (numeric, do GitHub cấp) và là **1:1** với project (UNIQUE trên `project_id`). Đây là tích hợp "first-class".
- **`integration`** là bảng generic cho mọi tích hợp khác (`gitlab`, `bitbucket`, `jira`, custom webhook, …):
  - `type` phân loại tích hợp.
  - `config` (text) thường là JSON đã serialize (token, base URL, mapping fields, …).
  - Unique `(project_id, type)` — mỗi project chỉ có một cấu hình cho mỗi loại tích hợp.
- **`external_link`** (đã ở mục 4.4) là sản phẩm runtime: webhook từ tích hợp tạo bản ghi link đến PR / issue cụ thể.
- **`workflow_rule`** sử dụng `integration_type` + `event_type` để định tuyến sự kiện sang cột Kanban.

---

## 5. Bảng tóm tắt quan hệ

| Bảng con | Bảng cha | Cardinality | OnDelete |
|----------|----------|-------------|----------|
| `session` | `user` | N:1 | CASCADE |
| `account` | `user` | N:1 | CASCADE |
| `apikey` | `user` (reference_id, user_id) | N:1 mỗi cột | CASCADE |
| `device_code` | `user` (nullable) | N:1 | CASCADE |
| `workspace_member` | `workspace`, `user` | N:1 mỗi bên | CASCADE |
| `team` | `workspace` | N:1 | CASCADE |
| `team_member` | `team`, `user` | N:1 mỗi bên | CASCADE |
| `invitation` | `workspace`, `user` (inviter) | N:1 | CASCADE |
| `project` | `workspace` | N:1 | CASCADE |
| `column` | `project` | N:1 | CASCADE |
| `workflow_rule` | `project`, `column` | N:1 mỗi bên | CASCADE |
| `task` | `project` | N:1 | CASCADE |
| `task` | `user` (assignee, nullable) | N:1 | CASCADE |
| `task` | `column` (nullable) | N:1 | SET NULL |
| `task` | `task` (parent, nullable) | self N:1 | SET NULL |
| `task_relation` | `task` × 2 | N:1 mỗi bên | CASCADE |
| `task_reminder_sent` | `task` | N:1 | CASCADE |
| `time_entry` | `task`, `user` (nullable) | N:1 | CASCADE |
| `activity` | `task`, `user` (nullable) | N:1 | CASCADE |
| `comment` | `task`, `user` | N:1 | CASCADE |
| `label` | `task` ∨ `workspace` (nullable) | N:1 | CASCADE |
| `external_link` | `task`, `integration` | N:1 | CASCADE |
| `asset` | `workspace`, `project` | N:1 | CASCADE |
| `asset` | `task`, `activity` (nullable) | N:1 | CASCADE |
| `asset` | `user` (created_by, nullable) | N:1 | SET NULL |
| `notification` | `user` | N:1 | CASCADE |
| `user_notification_preference` | `user` (unique) | 1:1 | CASCADE |
| `user_notification_workspace_rule` | `user`, `workspace` | N:1 | CASCADE |
| `user_notification_workspace_project` | `user_notification_workspace_rule`, `project` | N:1 (composite FK) | CASCADE |
| `integration` | `project` | N:1 | CASCADE |
| `github_integration` | `project` (unique) | 1:1 | CASCADE |

---

## 6. Danh sách bảng (tham chiếu nhanh)

### Xác thực

| Bảng | Mô tả ngắn |
|------|------------|
| `user` | Người dùng hệ thống |
| `session` | Phiên đăng nhập (Better Auth) |
| `account` | Tài khoản OAuth / credential theo provider |
| `verification` | Mã xác minh email, reset password, magic-link |
| `apikey` | API key của user (có rate-limit nội tại) |
| `device_code` | OAuth 2.0 Device Authorization Grant (CLI, IoT) |

### Tổ chức

| Bảng | Mô tả ngắn |
|------|------------|
| `workspace` | Tenant cấp cao nhất, phân vùng toàn bộ dữ liệu |
| `workspace_member` | Bảng nối user ↔ workspace + role |
| `team` | Nhóm con bên trong workspace |
| `team_member` | Bảng nối user ↔ team |
| `invitation` | Lời mời tham gia workspace qua email |

### Dự án & công việc

| Bảng | Mô tả ngắn |
|------|------------|
| `project` | Dự án trong workspace |
| `column` | Cột Kanban / trạng thái workflow của project |
| `workflow_rule` | Tự động chuyển cột theo sự kiện tích hợp |
| `task` | Task / issue (DB column `assignee_id` cho người được giao) |
| `task_relation` | Liên kết logic giữa hai task (blocks, duplicates, …) |
| `task_reminder_sent` | Tracker chống gửi trùng nhắc hạn |
| `time_entry` | Bản ghi log thời gian làm việc |
| `activity` | Nhật ký sự kiện trên task (nội bộ + ngoài) |
| `comment` | Bình luận trên task |
| `label` | Nhãn (gắn task hoặc làm template ở workspace) |
| `external_link` | Liên kết đến tài nguyên ngoài qua integration |

### Asset & thông báo

| Bảng | Mô tả ngắn |
|------|------------|
| `asset` | Metadata file đính kèm (object storage) |
| `notification` | Thông báo in-app của user |
| `user_notification_preference` | Cấu hình kênh thông báo global (1:1 user) |
| `user_notification_workspace_rule` | Override theo workspace + lọc project |
| `user_notification_workspace_project` | Chọn project cụ thể khi `project_mode ≠ "all"` |

### Tích hợp

| Bảng | Mô tả ngắn |
|------|------------|
| `integration` | Cấu hình tích hợp generic (1 record / type / project) |
| `github_integration` | Tích hợp GitHub App (1:1 project, có `installation_id`) |

---

## 7. Tra cứu nhanh các pitfall

- **`task.userId` ↔ DB `assignee_id`**: khi viết SQL trực tiếp / migration thủ công nhớ dùng `assignee_id`. Trong code Drizzle thì là `taskTable.userId`.
- **`apikey` có hai FK đến `user`** (`reference_id` và `user_id`): Better Auth dùng `reference_id`; truy vấn user's keys theo `referenceId` để an toàn.
- **`label` lưỡng dụng**: nhớ xét `task_id IS NULL` khi liệt kê nhãn workspace-level. Có **partial unique index** ràng buộc tên trong workspace.
- **`activity` chống trùng** dựa trên `(task_id, external_source, external_url)` — khi tạo activity từ webhook nhớ truyền đủ ba trường này.
- **`user_notification_workspace_project` dùng composite FK** — không thể chèn record với `workspace_rule_id` thuộc workspace khác `project`.
- **`notification.created_at` timezone-aware**, các bảng khác dùng `timestamp` không timezone — nếu join và so sánh cần ép kiểu cùng loại.
- **Soft-delete chỉ áp cho `task`** (`is_deleted`, `deleted_at`); các bảng khác hard-delete.
- **`project.archived_at` không phải soft delete** — record vẫn truy vấn bình thường, chỉ là cờ trạng thái UI.

---

## 8. Cập nhật schema

Sau khi sửa [`apps/api/src/database/schema.ts`](../apps/api/src/database/schema.ts):

```bash
pnpm --filter @kaneo/api db:generate
```

Migration sinh ra ở [`apps/api/drizzle/`](../apps/api/drizzle/) và **chạy tự động khi API khởi động** (xem [`apps/api/src/index.ts`](../apps/api/src/index.ts)):

```ts
await migrate(db, { migrationsFolder: `${process.cwd()}/drizzle` });
```

**Quy tắc khi sửa schema:**

1. Không bao giờ sửa migration đã commit — tạo migration mới.
2. Nếu thêm bảng/quan hệ, **đồng thời** cập nhật:
   - `apps/api/src/database/relations.ts` (cho relational queries).
   - File này (`doc/entity-relationship-diagram.md`).
   - [`apps/api/auth-schema.ts`](../apps/api/auth-schema.ts) nếu liên quan đến Better Auth.
3. Mọi FK nên có cascade rõ ràng (CASCADE hoặc SET NULL).
4. Cột FK luôn cần index (`{table}_{column}_idx`).
5. Sau khi thay đổi: chạy `pnpm --filter @kaneo/api typecheck` để Drizzle kiểm tra kiểu.
