# SOLUTION DESIGN — AUDIT TRAIL (NHẬT KÝ KIỂM TOÁN) CHO KANEO

> Phiên bản: 1.0 — Trạng thái: **DRAFT / In Review**
> Phương án đề xuất: **Bảng `audit_log` append-only + Audit subscriber tái dùng event bus in-process sẵn có**
> Phạm vi ghi nhận: hành động quản trị & thay đổi dữ liệu quan trọng ở cấp **workspace / project / task / member / sprint / auth**
> Nguyên tắc: **không thêm hạ tầng mới** (không Redis/queue), tái dùng tối đa `publishEvent` + `eventContext` đã có.

---

## MỤC LỤC
1. [PR/FAQ](#1-prfaq)
2. [Bối cảnh & phát biểu vấn đề](#2-bối-cảnh--phát-biểu-vấn-đề)
3. [Mục tiêu & Không-mục-tiêu](#3-mục-tiêu--không-mục-tiêu)
4. [Thuật ngữ](#4-thuật-ngữ)
5. [Tổng quan kiến trúc](#5-tổng-quan-kiến-trúc)
6. [Thay đổi mô hình dữ liệu](#6-thay-đổi-mô-hình-dữ-liệu)
7. [Danh mục sự kiện audit (event → audit action)](#7-danh-mục-sự-kiện-audit-event--audit-action)
8. [Luồng dữ liệu (Data Flow)](#8-luồng-dữ-liệu-data-flow)
9. [Bắt sự kiện còn thiếu (Better Auth hooks & gaps)](#9-bắt-sự-kiện-còn-thiếu-better-auth-hooks--gaps)
10. [API đọc audit & phân quyền](#10-api-đọc-audit--phân-quyền)
11. [Giao diện Web](#11-giao-diện-web)
12. [Bảo mật & quyền riêng tư](#12-bảo-mật--quyền-riêng-tư)
13. [Retention, bất biến & hiệu năng](#13-retention-bất-biến--hiệu-năng)
14. [Observability & vận hành](#14-observability--vận-hành)
15. [Ma trận edge case](#15-ma-trận-edge-case)
16. [Phương án thay thế đã cân nhắc](#16-phương-án-thay-thế-đã-cân-nhắc)
17. [Lộ trình triển khai (Rollout)](#17-lộ-trình-triển-khai-rollout)
18. [Rủi ro & câu hỏi mở](#18-rủi-ro--câu-hỏi-mở)
19. [Phụ lục: schema & ví dụ code](#19-phụ-lục-schema--ví-dụ-code)

---

## 1. PR/FAQ

### 1.1. Press Release (giả định ngày ra mắt)

**Kaneo Audit Log — biết chính xác ai đã làm gì, khi nào.**

Từ hôm nay, mỗi workspace có mục **Audit Log** ghi lại các hành động quan trọng:
tạo/xoá project, mời/gỡ thành viên, đổi vai trò, đổi cấu hình workspace, thay đổi
sprint, xoá task… kèm **người thực hiện, thời điểm, đối tượng bị tác động, giá trị
trước/sau và địa chỉ IP**. Nhật ký là **append-only** (chỉ ghi thêm, không sửa/xoá),
phục vụ điều tra sự cố, tuân thủ (compliance) và minh bạch nội bộ. Tính năng tái dùng
hệ thống sự kiện sẵn có của Kaneo nên **không làm chậm thao tác người dùng** và
**không cần thêm hạ tầng** (không Redis, không message broker).

### 1.2. FAQ

**Q: Audit log khác gì với "Activity" trên task đang có?**
`activityTable` hiện tại chỉ ghi sự kiện **trong phạm vi 1 task** (đổi status, assignee,
title…) và **bị xoá theo task** (`onDelete: cascade`) — hiển thị cho người dùng cuối.
Audit log là bản ghi **cấp workspace, bất biến, không mất khi object bị xoá**, phục vụ
**quản trị/compliance**. Hai thứ khác mục đích → tách riêng (xem [§2.1](#21-hiện-trạng)).

**Q: Có làm chậm request không?**
Không. Ghi audit chạy **bất đồng bộ** qua event subscriber; lỗi ghi audit được nuốt
(không làm fail nghiệp vụ chính), giống cách các subscriber hiện tại xử lý.

**Q: Ai xem được audit log?**
Chỉ **owner/admin** của workspace. Đây là dữ liệu nhạy cảm nên endpoint phải enforce
role **thật** ở backend (xem [§10](#10-api-đọc-audit--phân-quyền) & [§12](#12-bảo-mật--quyền-riêng-tư)).

**Q: Có cần backfill lịch sử cũ không?**
Không (Non-goal). Audit chỉ ghi từ thời điểm bật trở đi.

**Q: Khi user bị xoá thì log của họ có mất không?**
Không. `actor_id` dùng `onDelete: set null` và lưu kèm **snapshot** `actor_email` /
`actor_name` để vẫn truy được "ai đã làm" dù tài khoản đã bị gỡ.

**Q: Có chạy được khi Kaneo scale nhiều instance không?**
Có. Mỗi instance tự ghi thẳng vào PostgreSQL; audit **không phụ thuộc** event bus
in-memory phải cùng tiến trình (khác với broadcast realtime). Không cần Redis.

---

## 2. Bối cảnh & phát biểu vấn đề

### 2.1. Hiện trạng

- Kaneo là nền tảng quản lý dự án self-hosted (monorepo: API Hono + web React,
  PostgreSQL/Drizzle).
- Đã có **event bus in-process** (`apps/api/src/events/index.ts`):
  `publishEvent(type, data)` / `subscribeToEvent(type, handler)` chạy trên
  `EventEmitter`. Quan trọng: `publishEvent` **tự chèn `initiatorId`** lấy từ
  `eventContext` (AsyncLocalStorage) — tức là **đã có sẵn "ai gây ra hành động"**.

```18:32:apps/api/src/events/index.ts
export async function publishEvent(
  eventType: string,
  data: unknown,
): Promise<void> {
  let enhancedData = null;
  if (typeof data === "object" && data !== null) {
    const store = eventContext.getStore();
    enhancedData = { ...data, initiatorId: store?.initiatorId };
  }

  const payload: EventPayload = {
    type: eventType,
    data: enhancedData || data,
    timestamp: new Date().toISOString(),
  };
```

- `eventContext` được nạp ở middleware chính, mang `initiatorId = userId` (hoặc
  `userId:windowId`):

```468:472:apps/api/src/index.ts
    const windowId = c.req.header("X-Kaneo-Window-Id");
    const userId = c.get("userId");
    const initiatorId = windowId ? `${userId}:${windowId}` : userId;

    return eventContext.run({ initiatorId }, next);
```

- Đã có **`activityTable`** — thực chất là "audit ở phạm vi task", sinh ra qua các
  subscriber trong `apps/api/src/activity/index.ts` (status_changed, assignee_changed,
  title_changed, time_logged…). Nhưng nó buộc `taskId` với `onDelete: "cascade"`:

```480:501:apps/api/src/database/schema.ts
export const activityTable = pgTable(
  "activity",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    type: text("type").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
```

- Đã có **rất nhiều `publishEvent`** rải khắp controller (task, comment, sprint,
  workspace.created…) — nền tảng để "cắm" audit vào mà không phải sửa nhiều nơi.

### 2.2. Vấn đề cần giải quyết

1. **Không có nhật ký cấp workspace/quản trị.** Các hành động nhạy cảm (xoá project,
   gỡ thành viên, đổi role, đổi settings) **không được ghi lại ở đâu** để truy vết.
2. **`activityTable` không phù hợp làm audit**: chỉ theo task, **mất theo khi task bị
   xoá** (cascade) → vi phạm nguyên tắc audit "bất biến, không mất".
3. **Thiếu ngữ cảnh bảo mật**: hiện không lưu IP / User-Agent / giá trị trước-sau.
4. **Một số hành động đi qua Better Auth** (mời/gỡ member, đổi role) **không phát
   domain event** → cần bổ sung điểm bắt sự kiện (hooks).
5. Nhu cầu **compliance & điều tra sự cố** ("ai xoá project X lúc mấy giờ, từ IP nào").

### 2.3. Vì sao chọn "bảng append-only + subscriber tái dùng event bus"

- **Tái dùng tối đa**: `publishEvent` + `eventContext.initiatorId` đã cung cấp sẵn
  "ai + sự kiện gì" ở hầu hết luồng ghi → chỉ cần thêm 1 module lắng nghe.
- **Không thêm hạ tầng**: audit ghi thẳng DB, không cần Redis/queue.
- **Tách mối quan tâm**: audit là bảng riêng, **không nhồi vào `activityTable`** (khác
  mục đích, khác vòng đời dữ liệu, khác quyền xem).
- **An toàn khi scale**: mỗi tiến trình tự ghi DB; không phụ thuộc event in-memory
  phải cùng instance.

---

## 3. Mục tiêu & Không-mục-tiêu

### 3.1. Mục tiêu (Goals)
- G1. Ghi **append-only** các hành động quan trọng ở cấp workspace/project/task/member/
  sprint/auth vào bảng `audit_log`.
- G2. Mỗi bản ghi có: **actor** (id + snapshot email/tên + loại: user/api_key/system),
  **workspace**, **resource** (type + id + snapshot tên), **action**, **changes**
  (trước/sau), **metadata**, **IP**, **User-Agent**, **thời điểm**.
- G3. **Không mất log** khi resource/user bị xoá (không FK cứng tới resource; actor
  `set null` + snapshot).
- G4. **Không làm chậm** thao tác người dùng (ghi bất đồng bộ, nuốt lỗi).
- G5. **Chỉ owner/admin** xem được, có **filter** (theo actor, resource type, khoảng
  thời gian, action) + phân trang.
- G6. Tái dùng event bus hiện có; **bổ sung** điểm bắt cho hành động chưa phát event
  (đặc biệt member/role qua Better Auth).
- G7. Hoạt động đúng khi chạy **nhiều instance** mà không cần hạ tầng thêm.

### 3.2. Không-mục-tiêu (Non-goals)
- N1. **Backfill** lịch sử trước khi bật tính năng.
- N2. **Audit ở cấp field-diff siêu chi tiết** cho mọi bảng (chỉ diff các field quan
  trọng đã liệt kê ở [§7](#7-danh-mục-sự-kiện-audit-event--audit-action)).
- N3. **Xuất/streaming ra SIEM ngoài** (Splunk/ELK) — có thể bổ sung sau qua export.
- N4. **Chống giả mạo bằng chữ ký mật mã / hash-chain** (tamper-evident) — cân nhắc ở
  giai đoạn nâng cao ([§18](#18-rủi-ro--câu-hỏi-mở)).
- N5. Thay thế `activityTable` — audit **song song**, không đụng activity hiện có.
- N6. Ghi audit cho **thao tác đọc (read)** — chỉ ghi hành động thay đổi/quản trị (trừ
  vài sự kiện auth như login nếu bật).

---

## 4. Thuật ngữ

| Thuật ngữ | Ý nghĩa |
|---|---|
| **Audit log** | Bản ghi bất biến "ai làm gì, khi nào, trên cái gì" ở cấp workspace. |
| **Actor** | Chủ thể thực hiện hành động: user, API key, hoặc system (job nền). |
| **Resource** | Đối tượng bị tác động (project, task, member, sprint, workspace, api_key…). |
| **Action** | Loại hành động: `created`, `updated`, `deleted`, `invited`, `removed`, `role_changed`, `archived`… |
| **Changes** | JSON diff `{ field: { old, new } }` cho hành động cập nhật. |
| **Domain event** | Sự kiện nội bộ Kaneo (`task.deleted`, `workspace.created`…) phát qua `publishEvent`. |
| **Audit subscriber** | Module lắng nghe domain event và ghi `audit_log`. |
| **Append-only** | Chỉ INSERT; không UPDATE/DELETE (trừ prune theo retention). |
| **Snapshot** | Bản chụp giá trị (tên/email) tại thời điểm ghi, để không phụ thuộc bản ghi gốc. |

---

## 5. Tổng quan kiến trúc

### 5.1. Sơ đồ thành phần

```mermaid
flowchart LR
  User["Người dùng"] -->|"thao tác (PATCH/POST/DELETE)"| API["Kaneo API + Controller"]
  API -->|"nghiệp vụ + publishEvent(...)"| BUS["Event bus in-process<br/>(EventEmitter + eventContext)"]
  BUS -->|"domain event kèm initiatorId"| AUD["Audit subscriber<br/>(apps/api/src/audit)"]
  AUD -->|"INSERT append-only"| DB[("PostgreSQL<br/>audit_log")]
  BetterAuth["Better Auth<br/>(member/role/org)"] -->|"organizationHooks / databaseHooks"| AUD
  Admin["Owner/Admin"] -->|"GET /audit (filter)"| API
  API -->|"đọc (chỉ owner/admin)"| DB
```

### 5.2. Nguyên tắc thiết kế
- **Tái sử dụng**: dùng lại `publishEvent`/`subscribeToEvent` và `eventContext`
  (`initiatorId`) đã có; mô hình subscriber giống hệt `activity/index.ts`,
  `notification/index.ts`, `plugins/registry.ts`.
- **Tách ghi/đọc**: controller chỉ phát event; audit subscriber tự ghi (không sửa
  logic nghiệp vụ, không thêm await nặng vào request chính).
- **Bất biến & độc lập**: `audit_log` không FK cứng tới resource → xoá resource
  không làm mất log.
- **Non-blocking, fail-safe**: lỗi ghi audit chỉ log ra console, **không** ném lên
  request (giống `subscribeToEvent` đang nuốt lỗi).
- **Enforce phân quyền thật ở API đọc** (không chỉ ẩn UI) — liên quan tới hiện trạng
  "API chỉ check membership" đã ghi ở ma trận phân quyền.

### 5.3. Vì sao subscriber tách khỏi controller?
Nếu ghi audit **inline** trong từng controller thì phải sửa hàng chục file và dễ bỏ
sót. Lắng nghe **domain event** giúp: (1) tập trung mapping ở 1 nơi, (2) không đụng
nghiệp vụ, (3) tự động phủ mọi nơi đã `publishEvent`. Chỗ nào chưa có event thì bổ
sung event/hook ([§9](#9-bắt-sự-kiện-còn-thiếu-better-auth-hooks--gaps)).

---

## 6. Thay đổi mô hình dữ liệu

> Quy ước: chỉ **thêm mới**, không đổi cấu trúc bảng cũ.

### 6.1. Bảng MỚI — `audit_log`

| Cột | Kiểu | Ràng buộc / Ý nghĩa |
|---|---|---|
| `id` | text (CUID2) | PK (`$defaultFn(() => createId())`) |
| `workspace_id` | text (nullable) | FK → `workspace.id`, `onDelete: cascade`. Null cho sự kiện ngoài workspace (vd auth toàn cục) |
| `actor_id` | text (nullable) | FK → `user.id`, **`onDelete: set null`** (giữ log khi user bị xoá) |
| `actor_email` | text (nullable) | **Snapshot** email actor lúc ghi |
| `actor_name` | text (nullable) | **Snapshot** tên actor lúc ghi |
| `actor_type` | text | `user` \| `api_key` \| `system`; default `user` |
| `resource_type` | text | `project` \| `task` \| `member` \| `sprint` \| `workspace` \| `label` \| `api_key`… |
| `resource_id` | text (nullable) | Id đối tượng (KHÔNG FK cứng → không mất log khi object bị xoá) |
| `resource_name` | text (nullable) | Snapshot tên/tiêu đề đối tượng lúc ghi |
| `action` | text | `created` \| `updated` \| `deleted` \| `invited` \| `removed` \| `role_changed` \| `archived` \| `restored` \| `login`… |
| `changes` | jsonb (nullable) | `{ field: { old, new } }` cho cập nhật |
| `metadata` | jsonb (nullable) | Ngữ cảnh thêm (payload gốc rút gọn, projectId, sprintId…) |
| `ip_address` | text (nullable) | IP client (từ header/`eventContext`) |
| `user_agent` | text (nullable) | User-Agent client |
| `created_at` | timestamp | `defaultNow().notNull()` — thời điểm hành động |

**KHÔNG** có `updated_at` (bảng append-only). Đầy đủ schema code ở [§19.1](#191-schema-drizzle-đề-xuất).

### 6.2. Index đề xuất

| Index | Cột | Mục đích |
|---|---|---|
| `audit_log_workspaceId_idx` | `workspace_id` | Lọc theo workspace (mọi truy vấn đều theo scope này) |
| `audit_log_actorId_idx` | `actor_id` | Lọc theo người thực hiện |
| `audit_log_resource_idx` | `resource_type, resource_id` | Truy vết lịch sử 1 đối tượng |
| `audit_log_createdAt_idx` | `created_at` | Sắp xếp/lọc theo thời gian, phục vụ prune |
| `audit_log_ws_created_idx` | `workspace_id, created_at` | Truy vấn danh sách theo workspace + phân trang thời gian (composite) |

### 6.3. Relations & đăng ký schema
- Thêm `auditLogTableRelations` (actor → `userTable`, workspace → `workspaceTable`)
  trong `apps/api/src/database/relations.ts`.
- Export `auditLogTable` + relations trong `apps/api/src/database/index.ts` (giống
  cách `activityTable` được export ở đó).
- Sinh migration: `pnpm --filter @kaneo/api db:generate` → migration tự chạy khi API
  khởi động.

### 6.4. ERD rút gọn

```mermaid
erDiagram
  workspace ||--o{ audit_log : "phạm vi (cascade)"
  user ||--o{ audit_log : "actor (set null)"
  audit_log }o..o{ project : "resource_id (mềm, không FK)"
  audit_log }o..o{ task : "resource_id (mềm, không FK)"
```

> Quan hệ tới project/task là **mềm** (chỉ lưu id + tên snapshot), cố ý không FK để
> log tồn tại sau khi object bị xoá.

---

## 7. Danh mục sự kiện audit (event → audit action)

> Đây là "bản đồ ánh xạ" trung tâm: mỗi domain event đã `publishEvent` sẽ map thành 1
> bản ghi audit. Nhóm theo `resource_type`. Cột **Trạng thái** cho biết event đã có
> sẵn hay cần bổ sung.

### 7.1. Đã có event — chỉ cần subscribe

| Domain event | resource_type | action | Ghi chú dữ liệu | Trạng thái |
|---|---|---|---|---|
| `task.created` | task | created | taskId, projectId, title | ✅ có |
| `task.deleted` | task | deleted | taskId, title (snapshot) | ✅ có |
| `task.status_changed` | task | updated | changes: status {old,new} | ✅ có |
| `task.priority_changed` | task | updated | changes: priority | ✅ có |
| `task.assignee_changed` / `task.unassigned` | task | updated | changes: assignee | ✅ có |
| `task.title_changed` | task | updated | changes: title | ✅ có |
| `task.description_changed` | task | updated | (không log nội dung dài, chỉ đánh dấu) | ✅ có |
| `task.due_date_changed` / `start_date_changed` | task | updated | changes: date | ✅ có |
| `task.moved` | task | updated | from/to project + status | ✅ có |
| `comment.created` / `updated` / `deleted` | comment | created/updated/deleted | commentId, taskId | ✅ có |
| `sprintCreated` | sprint | created | sprintId, projectId, name | ✅ có |
| `sprintUpdated` | sprint | updated | sprintId (start/complete/update) | ✅ có |
| `sprintDeleted` | sprint | deleted | sprintId | ✅ có |
| `workspace.created` | workspace | created | workspaceId, name, ownerId | ✅ có |
| `time-entry.created` | time_entry | created | taskId, duration | ✅ có (tuỳ chọn) |

> Với sprint start/complete hiện đều phát `sprintUpdated`; nếu muốn phân biệt trong
> audit (`started`/`completed`), có thể đọc `metadata.status` trong payload hoặc thêm
> event chuyên biệt (tuỳ chọn nhỏ).

### 7.2. Cần bổ sung điểm phát sự kiện (xem [§9](#9-bắt-sự-kiện-còn-thiếu-better-auth-hooks--gaps))

| Hành động | Nguồn hiện tại | resource_type | action | Cách bổ sung |
|---|---|---|---|---|
| Xoá project | `deleteProject` (không publishEvent) | project | deleted | Thêm `publishEvent("project.deleted", …)` |
| Tạo/sửa project | `create/update-project` | project | created/updated | Thêm event (hoặc audit inline gọn) |
| Đổi visibility project | `update-project` (isPublic) | project | updated | changes: isPublic |
| Mời thành viên | `afterCreateInvitation` | member | invited | hook (actor = `inviter`) |
| Thành viên nhận lời mời (join) | `afterAcceptInvitation` | member | joined | hook (actor = `user`, có `member`) |
| Huỷ lời mời | `afterCancelInvitation` | member | invitation_cancelled | hook (actor = `cancelledBy`) |
| Gỡ thành viên | `afterRemoveMember` | member | removed | hook (actor = `user` thao tác) |
| Đổi role thành viên | `afterUpdateMemberRole` | member | role_changed | hook có `previousRole` → changes: role |
| Xoá workspace | `afterDeleteOrganization` | workspace | deleted | hook (actor = `user`) |
| Cập nhật workspace | `afterUpdateOrganization` | workspace | updated | hook (actor = `user`) |
| Tạo/xoá API key | Better Auth apiKey plugin | api_key | created/deleted | wrapper route (chưa có hook plugin riêng) |
| Login (tuỳ chọn) | `databaseHooks.session.create` | auth | login | hook (actor = user của session) |

> **Đã xác nhận** với `better-auth@1.6.9` (xem `apps/api/package.json`): các
> `organizationHooks` ở trên đều tồn tại. Danh sách đầy đủ: `beforeCreateOrganization`,
> `afterCreateOrganization`, `before/afterUpdateOrganization`,
> `before/afterDeleteOrganization`, `before/afterAddMember`, `before/afterRemoveMember`,
> `before/afterUpdateMemberRole`, `before/afterCreateInvitation`,
> `before/afterAcceptInvitation`, `before/afterRejectInvitation`,
> `before/afterCancelInvitation`, và nhóm team (`before/afterCreateTeam`,
> `UpdateTeam`, `DeleteTeam`, `AddTeamMember`, `RemoveTeamMember`).

---

## 8. Luồng dữ liệu (Data Flow)

### 8.1. Ghi audit cho hành động thường (ví dụ: xoá task)

```mermaid
sequenceDiagram
  actor U as User
  participant API as Kaneo API (controller)
  participant BUS as Event bus (eventContext)
  participant AUD as Audit subscriber
  participant DB as PostgreSQL (audit_log)

  U->>API: DELETE /task/:id
  API->>API: xoá task (nghiệp vụ)
  API->>BUS: publishEvent("task.deleted", { taskId, title, projectId })
  Note over BUS: tự chèn initiatorId từ eventContext
  API-->>U: 200 OK (không chờ audit)
  BUS-->>AUD: task.deleted (kèm initiatorId)
  AUD->>AUD: resolve workspaceId từ projectId + snapshot actor
  AUD->>DB: INSERT audit_log (append-only)
```

### 8.2. Resolve `workspaceId` & actor

Nhiều event chỉ mang `taskId`/`projectId`, không có `workspaceId`. Audit subscriber
cần một **resolver** (tương tự `lookupWorkspaceId` trong
`apps/api/src/utils/workspace-access-middleware.ts`):

```mermaid
flowchart TD
  E["Domain event"] --> A{"event có workspaceId?"}
  A -- "Có" --> W["dùng luôn"]
  A -- "Không" --> B{"có projectId/taskId?"}
  B -- "projectId" --> P["JOIN project → workspaceId"]
  B -- "taskId" --> T["JOIN task→project → workspaceId"]
  W --> ACT["Resolve actor: initiatorId → tách userId → snapshot email/name"]
  P --> ACT
  T --> ACT
  ACT --> INS["INSERT audit_log"]
```

> `initiatorId` có dạng `userId` hoặc `userId:windowId` → audit tách phần trước dấu
> `:` để lấy `userId`, rồi đọc `user` lấy snapshot email/name. Nếu không có actor
> (job nền) → `actor_type = "system"`.

### 8.3. Bắt IP / User-Agent (mở rộng eventContext)

Hiện `eventContext` chỉ mang `initiatorId`. Để có IP/UA trong audit mà không phải sửa
mọi controller, **mở rộng store** tại middleware `index.ts`:

```mermaid
flowchart LR
  MW["Middleware index.ts"] -->|"eventContext.run({ initiatorId, ipAddress, userAgent })"| CTX["AsyncLocalStorage"]
  CTX --> PUB["publishEvent chèn kèm ip/ua"]
  PUB --> AUD["Audit subscriber đọc ip/ua"]
```

---

## 9. Bắt sự kiện còn thiếu (Better Auth hooks & gaps)

### 9.1. Hành động qua Better Auth (member/role/workspace)

Mời/gỡ member, đổi role, xoá/sửa workspace đi qua **Better Auth Organization plugin**
(client gọi `authClient.organization.*`) nên **không** đi qua controller Kaneo →
không có `publishEvent`. Giải pháp: dùng **`organizationHooks`** (đã dùng sẵn
`afterCreateOrganization` trong `apps/api/src/auth.ts`) để phát event hoặc ghi audit:

```278:288:apps/api/src/auth.ts
      organizationHooks: {
        afterCreateOrganization: async ({ organization, user }) => {
          publishEvent("workspace.created", {
            workspaceId: organization.id,
            workspaceName: organization.name,
            ownerEmail: user.name,
            ownerId: user.id,
          });
        },
      },
```

Với `better-auth@1.6.9` (đã kiểm chứng), bổ sung các hook: `afterCreateInvitation`
(mời), `afterAcceptInvitation` (join), `afterCancelInvitation` (huỷ mời),
`afterRemoveMember` (gỡ), `afterUpdateMemberRole` (đổi role, có `previousRole`),
`afterUpdateOrganization` / `afterDeleteOrganization`.

> ⚠️ **Lưu ý quan trọng về actor trong hook (đã kiểm chứng bằng code):** auth handler
> được mount ở `api.on([...], "/auth/*", ...)` **trước** middleware nạp `eventContext`
> (`api.use("*", ...)`) trong `apps/api/src/index.ts`. Do đó **bên trong Better Auth
> hooks KHÔNG có `eventContext.initiatorId`** (đây cũng là lý do `afterCreateOrganization`
> hiện phải truyền `ownerId: user.id` thủ công). ⇒ Trong các hook này **phải lấy actor
> từ chính payload hook** (`user` / `inviter` / `cancelledBy`), **không** dựa vào
> `eventContext`. IP/User-Agent cũng **không** có sẵn trong hook (khác với luồng
> controller thường) → có thể để trống hoặc lấy qua cơ chế riêng nếu cần.

Ví dụ ghi audit trực tiếp trong hook (khuyến nghị cho luồng Better Auth, vì đã có sẵn
đối tượng đầy đủ và không phụ thuộc event bus):

```typescript
// apps/api/src/auth.ts — trong organizationHooks
afterRemoveMember: async ({ member, user, organization }) => {
  await createAuditLog({
    workspaceId: organization.id,
    actorId: user.id,            // người thực hiện thao tác gỡ
    actorEmail: user.email,
    actorName: user.name,
    resourceType: "member",
    resourceId: member.userId,
    action: "removed",
    metadata: { removedUserId: member.userId, role: member.role },
  });
},
afterUpdateMemberRole: async ({ member, previousRole, user, organization }) => {
  await createAuditLog({
    workspaceId: organization.id,
    actorId: user.id,
    actorEmail: user.email,
    actorName: user.name,
    resourceType: "member",
    resourceId: member.userId,
    action: "role_changed",
    changes: { role: { old: previousRole, new: member.role } },
  });
},
```

> Với các hành động **member/role**, ưu tiên **ghi audit trực tiếp trong hook** (gọi
> `createAuditLog`) thay vì `publishEvent`, vì hook đã có đủ dữ liệu + actor và không
> chịu ràng buộc `eventContext`.

### 9.2. Hành động qua controller chưa phát event

Ví dụ `deleteProject` hiện **không** `publishEvent`:

```7:22:apps/api/src/project/controllers/delete-project.ts
async function deleteProject(id: string, workspaceId: string) {
  const existingProject = await getProject(id, workspaceId);

  const [deletedProject] = await db
    .delete(projectTable)
    .where(eq(projectTable.id, id))
    .returning();

  if (!deletedProject) {
    throw new HTTPException(500, {
      message: "Failed to delete project",
    });
  }

  return existingProject;
}
```

→ Bổ sung `await publishEvent("project.deleted", { projectId: id, workspaceId, name: existingProject.name })`
trước khi return. Tương tự cho create/update project.

### 9.3. Nguyên tắc bổ sung
- Ưu tiên **phát event** (nhất quán, audit subscriber lo phần ghi) hơn ghi audit
  inline.
- Với luồng Better Auth không tiện phát event, có thể **ghi audit trực tiếp trong
  hook** (gọi cùng controller `createAuditLog`).

---

## 10. API đọc audit & phân quyền

### 10.1. Endpoint

| Method & path | Vai trò | Query |
|---|---|---|
| `GET /audit` | Liệt kê audit của 1 workspace (phân trang) | `workspaceId` (bắt buộc), `actorId?`, `resourceType?`, `resourceId?`, `action?`, `from?`, `to?`, `cursor?`, `limit?` |
| `GET /audit/resource/:resourceType/:resourceId` | Lịch sử của 1 đối tượng | `workspaceId` |

- Đặt module tại `apps/api/src/audit/` (controller + route + subscriber), mount
  `api.route("/audit", audit)` trong `index.ts` (giống các module khác).
- Dùng `describeRoute` + `validator` (Valibot) theo chuẩn dự án.

### 10.2. Phân quyền (quan trọng)

Audit log là dữ liệu nhạy cảm → **phải enforce role thật ở backend**, không chỉ ẩn UI.
Hiện middleware `workspaceAccess` **chỉ kiểm tra membership** (xem ma trận phân quyền
`doc/phân quyền người dùng/`), nên cần thêm một bước kiểm tra **owner/admin**:

```mermaid
flowchart TD
  R["GET /audit"] --> M["workspaceAccess (membership)"]
  M --> ROLE{"role ∈ {owner, admin}?"}
  ROLE -- "Không" --> E403["403 Forbidden"]
  ROLE -- "Có" --> Q["Query audit_log theo filter"]
```

> Đây cũng là cơ hội tạo tiện ích `requireWorkspaceRole("admin")` tái dùng cho các
> tính năng khác — khớp với hướng "siết enforce backend" trong tài liệu phân quyền.

---

## 11. Giao diện Web

- **Vị trí**: Settings → Workspace → **Audit Log** (thêm mục vào
  `apps/web/src/routes/_layout/_authenticated/dashboard/settings/workspace.tsx`,
  chỉ hiện khi `isAdmin`).
- **Fetcher/hook**: `apps/web/src/fetchers/audit/get-audit-logs.ts` +
  `apps/web/src/hooks/queries/audit/use-audit-logs.ts` (TanStack Query, cursor
  pagination / infinite scroll).
- **UI**: bảng với cột **Thời gian · Người thực hiện · Hành động · Đối tượng · Chi
  tiết (diff) · IP**; thanh filter theo actor / resource type / action / khoảng thời
  gian; nút xem JSON `changes`.
- Dùng bộ component sẵn có (Table, Select, DateRange) và toast (sonner) cho lỗi.

```mermaid
flowchart LR
  UI["Audit Log page (isAdmin)"] --> H["use-audit-logs (TanStack Query)"]
  H --> F["get-audit-logs fetcher"]
  F --> API["GET /audit?workspaceId=..."]
```

---

## 12. Bảo mật & quyền riêng tư

| Hạng mục | Thiết kế |
|---|---|
| Quyền xem | Chỉ **owner/admin** (enforce backend, không chỉ ẩn UI). |
| Bất biến | Không expose endpoint update/delete cho audit; chỉ INSERT + prune theo retention. |
| Dữ liệu nhạy cảm | **Không** log token, mật khẩu, nội dung comment/description dài. `changes` chỉ chứa field cần thiết; description/comment chỉ đánh dấu "đã đổi", không lưu full text. |
| PII | IP/User-Agent là PII → nêu trong chính sách; cho phép cấu hình tắt ghi IP nếu cần tuân thủ. |
| Toàn vẹn | Giai đoạn đầu dựa vào quyền DB (không cấp UPDATE/DELETE cho app role). Hash-chain tamper-evident là tuỳ chọn nâng cao ([§18](#18-rủi-ro--câu-hỏi-mở)). |
| Actor giữ vết | `actor_id` set null khi user bị xoá nhưng vẫn còn `actor_email`/`actor_name` snapshot. |
| Ghi lỗi | Lỗi ghi audit chỉ log console, không lộ ra client, không chặn nghiệp vụ. |

---

## 13. Retention, bất biến & hiệu năng

### 13.1. Retention (giữ log bao lâu)
- Cấu hình qua env, vd `AUDIT_RETENTION_DAYS` (mặc định 365).
- **Prune** bằng job trong scheduler sẵn có (`apps/api/src/scheduler/`) chạy định kỳ,
  xoá bản ghi `created_at < now - retention`.
- Khối lượng lớn: cân nhắc **partition theo tháng** (PostgreSQL partitioning) — giai
  đoạn sau.

### 13.2. Bất biến
- App chỉ dùng thao tác INSERT + SELECT với bảng này. Không viết controller
  update/delete. Prune là ngoại lệ duy nhất (theo lịch, có kiểm soát).

### 13.3. Hiệu năng (non-blocking)
- Ghi audit chạy trong subscriber → **ngoài** đường phản hồi request chính (event
  emit là fire-and-forget với error nuốt như hiện tại).
- Với thao tác hàng loạt (vd `bulk-update-tasks` phát nhiều event) → cân nhắc **gộp**
  thành 1 bản ghi audit `action: bulk_updated` với `metadata.count` để tránh phình
  bảng.
- Index composite `(workspace_id, created_at)` phục vụ truy vấn danh sách nhanh.

---

## 14. Observability & vận hành

- **Metrics**: số bản ghi audit/ngày theo workspace; số lỗi ghi audit (subscriber
  fail); độ trễ ghi.
- **Cảnh báo vận hành**: nếu tỷ lệ lỗi ghi audit tăng (mất subscriber) → log/alert.
- **Công cụ**: trang admin liệt kê + export CSV/JSON theo filter (phục vụ điều tra);
  không cho sửa/xoá.
- **Sức khoẻ**: theo dõi kích thước bảng `audit_log` để kích hoạt prune/partition.

---

## 15. Ma trận edge case

| # | Tình huống | Hành vi hệ thống |
|---|---|---|
| E1 | Resource bị xoá sau khi ghi audit | Log vẫn còn (không FK cứng); `resource_name` snapshot giúp hiển thị |
| E2 | User (actor) bị xoá | `actor_id` → null; vẫn còn `actor_email`/`actor_name` |
| E3 | Event không có `workspaceId` | Resolver JOIN project/task để suy ra; không suy được → ghi `workspace_id = null` + metadata |
| E4 | Không xác định được actor (job nền/webhook) | `actor_type = "system"`, `actor_id = null` |
| E5 | Ghi audit lỗi (DB tạm lỗi) | Nuốt lỗi + log console; **không** chặn nghiệp vụ chính |
| E6 | Thao tác bulk phát nhiều event | Gộp thành 1 audit `bulk_*` với `metadata.count` (tránh phình) |
| E7 | Hành động qua Better Auth (member/role) | Bắt qua `organizationHooks` (xem §9.1) |
| E8 | Actor là API key | `actor_type = "api_key"`, lưu id/tên key trong metadata (không lưu secret) |
| E9 | Field nhạy cảm (token/password) | Không đưa vào `changes`/`metadata` (allowlist field) |
| E10 | Member (không phải admin) gọi `GET /audit` | 403 (enforce role backend) |
| E11 | Import task hàng loạt (`import-tasks`) | Ghi 1 audit `imported` với số lượng, không ghi từng task |
| E12 | Nhiều instance API cùng ghi | Mỗi instance INSERT độc lập; không cần khoá; không trùng vì mỗi event xử lý ở instance phát ra |

---

## 16. Phương án thay thế đã cân nhắc

| Phương án | Mô tả | Ưu | Nhược | Kết luận |
|---|---|---|---|---|
| **A. Mở rộng `activityTable`** | Nhồi audit vào bảng activity hiện có | Ít bảng mới | Cascade theo task (mất log); lẫn mục đích user-facing vs admin; khó phân quyền | **Loại** |
| **B. Bảng `audit_log` + subscriber event bus** | Bảng riêng append-only, lắng nghe domain event | Bất biến; tách mối quan tâm; tái dùng event + initiatorId; không hạ tầng thêm | Cần resolver workspaceId; bổ sung vài event/hook | **CHỌN** |
| **C. Ghi audit inline trong từng controller** | Mỗi controller tự ghi | Kiểm soát trực tiếp | Sửa nhiều file, dễ sót, lặp code | Loại (chỉ dùng cho vài hook Better Auth) |
| **D. Postgres trigger/CDC (logical decoding)** | DB tự ghi thay đổi mọi bảng | Phủ 100% thay đổi DB | Mất ngữ cảnh "ai/IP"; khó map action nghiệp vụ; vận hành phức tạp | Loại (cân nhắc bổ trợ compliance sâu) |
| **E. Ghi ra file log/SIEM ngoài** | Bắn log sang ELK/Splunk | Tách hệ thống, phân tích mạnh | Cần hạ tầng ngoài; self-hosted khó | Để dành (export sau) |

> **Vì sao chọn B**: đạt tính bất biến + đúng đắn (ai/gì/khi nào/IP) mà **tái dùng
> hoàn toàn** hạ tầng sự kiện có sẵn, không thêm thành phần vận hành. D/E dành cho nhu
> cầu compliance nâng cao về sau.

---

## 17. Lộ trình triển khai (Rollout)

| Phase | Nội dung | Kết quả |
|---|---|---|
| **P0 — Nền tảng** | Bảng `audit_log` + relations + migration; controller `create-audit-log`; module `apps/api/src/audit/` + resolver workspaceId | Hạ tầng ghi sẵn sàng |
| **P1 — Subscribe event có sẵn** | Đăng ký subscriber cho task/comment/sprint/workspace.created ([§7.1](#71-đã-có-event--chỉ-cần-subscribe)) | Audit phủ các thao tác task/sprint |
| **P2 — Bổ sung event thiếu** | `project.deleted/created/updated`; mở rộng `eventContext` (IP/UA) | Audit phủ project + có IP |
| **P3 — Better Auth hooks** | member invited/removed/role_changed, workspace updated/deleted, api_key | Audit phủ quản trị thành viên |
| **P4 — API đọc + phân quyền** | `GET /audit` + filter + enforce owner/admin (`requireWorkspaceRole`) | Truy vấn an toàn |
| **P5 — Web UI** | Trang Settings → Workspace → Audit Log (filter, diff, export) | Người dùng admin xem được |
| **P6 — Vận hành** | Retention prune (scheduler), metrics, export CSV/JSON | Hoàn thiện vận hành |
| **(tuỳ chọn) P7 — Nâng cao** | Hash-chain tamper-evident, partition theo tháng, login audit | Compliance nâng cao |

**Tiêu chí nghiệm thu**: thực hiện xoá project / gỡ member / đổi status task →
kiểm chứng có bản ghi audit đúng actor, resource, changes, IP; xoá luôn resource →
log vẫn còn; đăng nhập bằng member thường gọi `GET /audit` → nhận 403; owner/admin
lọc theo actor/thời gian → ra đúng kết quả.

---

## 18. Rủi ro & câu hỏi mở

| # | Vấn đề | Cần làm rõ |
|---|---|---|
| Q1 | ~~Tên chính xác các `organizationHooks`~~ | **ĐÃ CHỐT** (better-auth@1.6.9): dùng `afterCreateInvitation` / `afterAcceptInvitation` / `afterCancelInvitation` / `afterRemoveMember` / `afterUpdateMemberRole` / `afterUpdate/DeleteOrganization`. **Actor lấy từ payload hook, KHÔNG dùng `eventContext`** (auth mount trước middleware) — xem [§9](#9-bắt-sự-kiện-còn-thiếu-better-auth-hooks--gaps) |
| Q2 | Có ghi **login/logout** không? | Mặc định không (Non-goal N6); bật qua `databaseHooks.session.create` nếu cần compliance |
| Q3 | Mức độ chi tiết `changes` cho description/comment | Đề xuất chỉ đánh dấu "đã đổi", không lưu full text (tránh PII/kích thước) |
| Q4 | Ghi IP có vi phạm chính sách riêng tư nội bộ? | Cho phép tắt qua env; nêu trong privacy policy |
| Q5 | Tamper-evident (hash-chain) có cần cho MVP? | Không; giai đoạn P7 nếu yêu cầu audit độc lập với admin DB |
| Q6 | Bulk operations có thể phình bảng | Gộp bản ghi bulk (E6/E11); theo dõi kích thước, bật partition khi cần |
| Q7 | Enforce role backend hiện chưa có tiện ích chung | Tạo `requireWorkspaceRole` — dùng cho audit và mở rộng cho phân quyền chung |
| Q8 | Đa ngôn ngữ cho mô tả action trên UI | Map action code → i18n key ở web (không lưu text đã dịch trong DB) |

---

## 19. Phụ lục: schema & ví dụ code

### 19.1. Schema Drizzle đề xuất

```typescript
// apps/api/src/database/schema.ts
export const auditLogTable = pgTable(
  "audit_log",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),

    workspaceId: text("workspace_id").references(() => workspaceTable.id, {
      onDelete: "cascade",
    }),

    actorId: text("actor_id").references(() => userTable.id, {
      onDelete: "set null",
    }),
    actorEmail: text("actor_email"),
    actorName: text("actor_name"),
    actorType: text("actor_type").notNull().default("user"), // user | api_key | system

    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    resourceName: text("resource_name"),

    action: text("action").notNull(),

    changes: jsonb("changes"),
    metadata: jsonb("metadata"),

    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),

    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("audit_log_workspaceId_idx").on(table.workspaceId),
    index("audit_log_actorId_idx").on(table.actorId),
    index("audit_log_resource_idx").on(table.resourceType, table.resourceId),
    index("audit_log_createdAt_idx").on(table.createdAt),
    index("audit_log_ws_created_idx").on(table.workspaceId, table.createdAt),
  ],
);
```

### 19.2. Controller ghi audit (append-only)

```typescript
// apps/api/src/audit/controllers/create-audit-log.ts
import db from "../../database";
import { auditLogTable } from "../../database/schema";

type CreateAuditLogInput = {
  workspaceId?: string | null;
  actorId?: string | null;
  actorEmail?: string | null;
  actorName?: string | null;
  actorType?: "user" | "api_key" | "system";
  resourceType: string;
  resourceId?: string | null;
  resourceName?: string | null;
  action: string;
  changes?: Record<string, { old: unknown; new: unknown }> | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export default async function createAuditLog(input: CreateAuditLogInput) {
  try {
    const [row] = await db
      .insert(auditLogTable)
      .values({ actorType: "user", ...input })
      .returning();
    return row;
  } catch (error) {
    // Không để lỗi audit làm hỏng nghiệp vụ chính
    console.error("Failed to write audit log:", error);
    return null;
  }
}
```

### 19.3. Audit subscriber (tái dùng event bus)

```typescript
// apps/api/src/audit/index.ts (rút gọn)
import { subscribeToEvent } from "../events";
import createAuditLog from "./controllers/create-audit-log";
import { resolveWorkspaceId, resolveActor } from "./context";

subscribeToEvent<{
  taskId: string;
  projectId: string;
  title?: string;
  initiatorId?: string;
}>("task.deleted", async (d) => {
  const actor = await resolveActor(d.initiatorId);
  const workspaceId = await resolveWorkspaceId({ projectId: d.projectId });
  await createAuditLog({
    ...actor,
    workspaceId,
    resourceType: "task",
    resourceId: d.taskId,
    resourceName: d.title ?? null,
    action: "deleted",
    metadata: { projectId: d.projectId },
  });
});

// ... tương tự cho task.status_changed (changes), sprintCreated, workspace.created,
//     project.deleted, member.role_changed ...
```

### 19.4. Mở rộng eventContext để mang IP/User-Agent

```typescript
// apps/api/src/events/index.ts
export const eventContext = new AsyncLocalStorage<{
  initiatorId: string;
  ipAddress?: string;
  userAgent?: string;
}>();

// apps/api/src/index.ts (middleware)
const initiatorId = windowId ? `${userId}:${windowId}` : userId;
const ipAddress =
  c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
  c.req.header("x-real-ip") ||
  null;
const userAgent = c.req.header("user-agent") || null;
return eventContext.run({ initiatorId, ipAddress, userAgent }, next);
```

---

> **Tóm tắt**: Thêm bảng **`audit_log` append-only** (bất biến, không mất khi resource
> bị xoá) và một **module audit** lắng nghe các **domain event sẵn có** qua event bus
> in-process — tái dùng `initiatorId` trong `eventContext` để biết "ai làm". Bổ sung
> vài event/hook (project.deleted, member/role qua Better Auth) và IP/User-Agent. API
> đọc chỉ cho **owner/admin** (enforce role thật ở backend). **Không thêm hạ tầng**,
> không làm chậm người dùng, chạy tốt đa-instance; lộ trình P0→P6 và các tuỳ chọn
> nâng cao (hash-chain, partition, login audit) để dành sau.
