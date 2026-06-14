# KẾ HOẠCH TRIỂN KHAI & CHIA TASK — TÍCH HỢP KANEO → JIRA

> Nguồn: [`solution/solution-jira-integration.md`](./solution-jira-integration.md)
> Phạm vi: đồng bộ một chiều Kaneo → Jira qua **Outbox + Worker trong VPN**, token cá nhân bắt buộc (không fallback), cảnh báo Slack khi thất bại.
> Trạng thái: DRAFT để team estimate & phân công.

> **Cập nhật v1.1 — Worker DB-less.** Worker **không** truy cập PostgreSQL trực tiếp. Mọi thao tác outbox (claim/complete/retry/dead) và resolve credential đi qua API nội bộ `/jira/sync` của Kaneo (xác thực bằng `JIRA_WORKER_SERVICE_TOKEN`). Cụ thể: các task **WORKER-1/WORKER-2/WORKER-VAL** đã đổi từ "query DB" sang "gọi HTTP"; logic claim nguyên tử (`SKIP LOCKED` + khoá per-task) và quyết định retry/dead-khi-hết-attempts nằm ở **API** (`apps/api/src/jira/sync.ts` + `sync-service.ts`), client ở `apps/jira-worker/src/lib/api-client.ts`. Chi tiết: [§5.3](./solution-jira-integration.md#53-api-nội-bộ-cho-worker-jirasync) & [§10](./solution-jira-integration.md#10-topology-triển-khai--vpn).

---

## 1. Nguyên tắc chia task

- **Bám lộ trình P0 → P7** của [§16](./solution-jira-integration.md) trong solution design.
- **Tái sử dụng** khung có sẵn: plugin registry (`apps/api/src/plugins/`), bảng `integration` + `external_link` (`schema.ts`), util mã hoá (`notification-preferences/secrets.ts`).
- Mỗi task có: mã, mô tả, file/đường dẫn chính, tiêu chí hoàn thành (DoD), phụ thuộc, ước lượng (S ≤ 0.5d, M ≈ 1–2d, L ≈ 3–5d, XL > 5d).
- MVP = **P0 → P5 (chiến lược Flat)**. B/C (P6/P7) là giai đoạn sau.

---

## 2. Các workstream (track song song)

| Track | Phạm vi | Vùng code |
|---|---|---|
| **DB** | Schema, migration | `apps/api/src/database/` |
| **API/Plugin** | Plugin Jira, ghi outbox, controller cấu hình, **API nội bộ `/jira/sync`** cho worker | `apps/api/src/plugins/jira/`, `apps/api/src/jira/` (gồm `sync.ts`, `sync-service.ts`) |
| **Worker** | Tiến trình poll outbox **qua API** (DB-less), gọi Jira, báo retry/dead-letter | `apps/jira-worker/` (không kết nối DB) |
| **Web** | UI token cá nhân, UI cấu hình project, trang dead-letter | `apps/web/src/` |
| **Alert/Obs** | Slack alert, metrics | Worker + cấu hình env |
| **QA** | Unit/integration/E2E | `tests/api/`, `tests/api-integration/` |

---

## 3. Việc cần chốt trước khi code (P-0 / pre-work)

> Tham chiếu [§17 Rủi ro & câu hỏi mở](./solution-jira-integration.md).

| Mã | Câu hỏi cần chốt | Ảnh hưởng |
|---|---|---|
| PRE-1 | Worker có route tới PostgreSQL trong VPN không? (Q1) | Chặn toàn bộ Worker track |
| PRE-2 | Slack alert: webhook env riêng hay dùng plugin Slack? (Q2) — đề xuất webhook riêng | EPIC-ALERT |
| PRE-3 | Chu kỳ poll vs LISTEN/NOTIFY (Q7) — P0 dùng poll | WORKER-1 |
| PRE-4 | Khoá mã hoá: tái dùng `NOTIFICATION_SECRET_ENCRYPTION_KEY` hay tạo key Jira riêng? | DB-2, API-CRED |
| PRE-5 | Site Jira pilot + project key + tài khoản test | P1/P2 nghiệm thu |

---

## 4. EPIC & TASK

### EPIC 0 — Nền tảng dữ liệu & khung Worker (P0)

**Mục tiêu:** hạ tầng sẵn sàng, chưa gọi Jira.

| Task | Mô tả | File chính | DoD | Phụ thuộc | Est |
|---|---|---|---|---|---|
| **DB-1** | Bảng `jira_user_credential` (user_id, site_url, jira_email, api_token_encrypted, jira_account_id, is_valid, last_validated_at). Unique `(user_id, site_url)`. | `database/schema.ts`, `relations.ts` | Migration generate + chạy được; index + unique đúng | PRE-4 | M |
| **DB-2** | Bảng `jira_sync_outbox` (integration_id, task_id, actor_user_id, operation, payload jsonb, dedupe_key, status, attempts, max_attempts, next_retry_at, last_error, locked_by/at). Index `(status,next_retry_at)`, `task_id`, `dedupe_key`. | `database/schema.ts`, `relations.ts` | Migration OK; enum status gồm `waiting_parent` | — | M |
| **DB-3** | Chuẩn hoá `integration.config` cho Jira (siteUrl, jiraProjectKey, defaultIssueType, statusMapping, priorityMapping, syncFields, hierarchyStrategy...). Type + validator. | `plugins/jira/config.ts` | Valibot schema validate config; có default `flat` | — | M |
| **DB-4** | Tiện ích mã hoá token Jira (tái dùng `encryptSecret`/`decryptSecret`). | `notification-preferences/secrets.ts` (tái dùng) hoặc helper Jira | Mã hoá/giải mã round-trip pass test | PRE-4 | S |
| **WORKER-1** | Khung Worker: tiến trình độc lập, vòng poll outbox **qua API `/jira/sync`** (claim/complete/retry/dead), graceful shutdown. Claim nguyên tử + lock per-task chạy phía API. | `apps/jira-worker/`, `apps/api/src/jira/sync.ts` | Worker start, poll, claim & release item; chạy 1..N instance không trùng | DB-2, PRE-3 (PRE-1 không còn là blocker) | L |
| **WORKER-2** | Bộ định tuyến operation (skeleton): map `operation` → handler rỗng, cập nhật `status`. | `apps/jira-worker/handlers/` | Item pending → done giả lập (no-op) | WORKER-1 | M |

**Nghiệm thu EPIC 0:** ghi tay 1 outbox item → Worker claim, chạy no-op, set `done`; nhiều worker không xử lý trùng.

---

### EPIC 1 — Token cá nhân & validate (P1)

**Mục tiêu:** user kết nối Jira, lấy `accountId`.

| Task | Mô tả | File chính | DoD | Phụ thuộc | Est |
|---|---|---|---|---|---|
| **API-CRED-1** | Endpoint lưu credential (email + token), mã hoá, tạo bản ghi `jira_user_credential` (is_valid=false ban đầu) + ghi outbox `validate_credential`. | `apps/api/src/jira/` (controller + route) | POST lưu mã hoá; không trả token gốc | DB-1, DB-4 | M |
| **API-CRED-2** | Endpoint đọc trạng thái kết nối (đã/chưa, displayName), endpoint xoá credential. | `apps/api/src/jira/` | GET trả status, không lộ token | API-CRED-1 | S |
| **WORKER-VAL** | Handler `validate_credential`: resolve credential qua `GET /jira/sync/credentials/:id` (token giải mã server-side), gọi `GET /myself`, báo kết quả qua `POST .../validation-result`. | `apps/jira-worker/handlers/validate-credential.ts` | Token đúng → is_valid=true + accountId; sai → is_valid=false | WORKER-2, API-CRED-1 | M |
| **WEB-CRED** | UI Account Settings: form nhập email+token, hiển thị "Đã kết nối: \<displayName\>" / lỗi, nút disconnect. | `apps/web/src/.../settings/account/` | Nhập token → thấy trạng thái cập nhật (poll/refetch) | API-CRED-1/2 | L |

**Nghiệm thu EPIC 1:** user nhập token hợp lệ → UI báo đã kết nối đúng tên Jira; token sai → báo lỗi rõ.

---

### EPIC 2 — Sync status end-to-end, chiến lược Flat (P2) — **trục giá trị cao nhất**

**Mục tiêu:** đổi status Kaneo → phản chiếu Jira; tạo issue phẳng; dead-letter + Slack.

| Task | Mô tả | File chính | DoD | Phụ thuộc | Est |
|---|---|---|---|---|---|
| **PLUGIN-1** | Tạo plugin Jira đăng ký vào registry (`type: "jira"`, `validateConfig`, các `onTask*`). | `plugins/jira/index.ts`, `plugins/index.ts` | Plugin xuất hiện trong `listPlugins()` | DB-3 | M |
| **PLUGIN-2** | `onTaskCreated` (flat): nếu `createIssueOnTaskCreated` và chưa có `external_link` → ghi outbox `create_issue` (cùng transaction nghiệp vụ nếu khả thi). | `plugins/jira/events/task-created.ts` | Outbox `create_issue` sinh đúng; idempotent theo external_link | PLUGIN-1, DB-2 | M |
| **PLUGIN-3** | `onTaskStatusChanged` → ghi outbox `transition` với target status + `dedupe_key`. | `plugins/jira/events/task-status-changed.ts` | Outbox `transition` sinh đúng | PLUGIN-1 | M |
| **WORKER-CREATE** | Handler `create_issue`: gọi `POST /issue`, ghi `external_link` (`resource_type=jira_issue`, `external_id=PROJ-123`). Idempotent. | `apps/jira-worker/handlers/create-issue.ts` | Tạo issue + link; retry không tạo trùng | WORKER-2, EPIC1 | L |
| **WORKER-TRANSITION** | Handler `transition`: `GET /transitions` → tìm theo `statusMapping` → `POST /transitions`. | `apps/jira-worker/handlers/transition.ts` | Status Jira đổi đúng; transition sai → lỗi vĩnh viễn | WORKER-CREATE | L |
| **WORKER-TOKEN** | Resolve token theo `actor_user_id` (KHÔNG fallback): thiếu/không hợp lệ/thiếu actor → `dead` + Slack. | `apps/jira-worker/lib/resolve-credential.ts` | Đúng flowchart [§9.4](./solution-jira-integration.md); set `dead` ngay | EPIC1, DB-1 | M |
| **WORKER-RETRY** | Phân loại lỗi tạm thời/vĩnh viễn, backoff theo `next_retry_at`, `max_attempts` → `dead`. Tôn trọng `Retry-After` (429). | `apps/jira-worker/lib/retry.ts` | 5xx/timeout retry; 404/403/400/credential → dead | WORKER-2 | M |
| **ALERT-1** | Gửi Slack khi item → `dead` (project, task, issue key, operation, lý do, link Kaneo; thêm actor khi thiếu credential). | `apps/jira-worker/lib/slack-alert.ts` | Item dead → message Slack đúng nội dung | PRE-2 | M |
| **WEB-PROJ-CFG** | UI bật "Sync to Jira" theo project + nhập siteUrl/projectKey/statusMapping/defaultIssueType (upsert `integration`). | `apps/web/src/.../settings/projects/.../integrations` | Admin bật/tắt + lưu config; chỉ admin/owner | DB-3 | L |

**Nghiệm thu EPIC 2:** bật sync project pilot → tạo task (user có token) → issue Jira tạo dưới đúng tên user; đổi status → transition đúng; xoá issue Jira rồi đổi status → dead-letter + Slack; user không token đổi status → dead + Slack (không fallback).

---

### EPIC 3 — Full field sync (P3)

| Task | Mô tả | File chính | DoD | Phụ thuộc | Est |
|---|---|---|---|---|---|
| **FIELD-TITLE** | `onTaskTitleChanged` → outbox `update_field(summary)`; handler `PUT /issue`. | `plugins/jira/events/task-title-changed.ts`, worker handler | Title Jira đổi; coalesce theo dedupe_key | EPIC2 | M |
| **FIELD-DESC** | `onTaskDescriptionChanged` → `update_field(description)`; **convert sang ADF**. | plugin event + `apps/jira-worker/lib/adf.ts` | Description hiển thị đúng ADF | EPIC2 | L |
| **FIELD-PRIO** | `onTaskPriorityChanged` → `update_field(priority)` theo `priorityMapping`; project tắt priority → bỏ qua mềm (done + ghi chú). | plugin event + worker handler | Priority map đúng; E5 handled | EPIC2 | M |
| **FIELD-COMMENT** | `onTaskCommentCreated` → `comment` (ADF); chống trùng comment khi retry. | plugin event + worker handler | Comment lên Jira; retry không nhân đôi | FIELD-DESC (ADF) | M |
| **ADF-LIB** | Thư viện convert text/markdown Kaneo → ADF (dùng chung desc + comment). | `apps/jira-worker/lib/adf.ts` | Unit test các case cơ bản | — | M |

**Nghiệm thu EPIC 3:** đổi title/description/priority + thêm comment → phản chiếu đúng trên Jira.

---

### EPIC 4 — Assignee (P4)

> **Lưu ý:** event `task.assignee_changed` đã được publish (`task/controllers/update-task-assignee.ts:65`, `bulk-update-tasks.ts`) nhưng `plugins/registry.ts` **chưa subscribe**.

| Task | Mô tả | File chính | DoD | Phụ thuộc | Est |
|---|---|---|---|---|---|
| **ASSIGN-WIRE** | Thêm subscribe `task.assignee_changed` + `broadcastTaskAssigneeChanged` + type + hook `onTaskAssigneeChanged` vào plugin interface. | `plugins/registry.ts`, `plugins/types.ts` | Event tới được plugin layer (đồng nhất 5 event kia) | EPIC2 | M |
| **ASSIGN-JIRA** | `onTaskAssigneeChanged` → outbox `assign`; handler `PUT /issue/{key}/assignee` theo `accountId` của **người được giao**. | `plugins/jira/events/task-assignee-changed.ts`, worker handler | Assignee map đúng accountId | ASSIGN-WIRE | M |
| **ASSIGN-EDGE** | Người được giao chưa map accountId → set null/bỏ qua + cảnh báo nhẹ (không dead) (E6). | worker handler | Không dead; ghi chú | ASSIGN-JIRA | S |

**Nghiệm thu EPIC 4:** đổi assignee (người đó đã có token) → Jira gán đúng người; người chưa map → bỏ qua mềm + cảnh báo nhẹ.

---

### EPIC 5 — Link issue có sẵn & vận hành (P5)

| Task | Mô tả | File chính | DoD | Phụ thuộc | Est |
|---|---|---|---|---|---|
| **LINK-1** | Link task ↔ issue Jira có sẵn (dán PROJ-123) → outbox `link_validate`; Worker verify `GET /issue/{key}` → tạo `external_link`. | API + worker handler + UI | Link hợp lệ tạo external_link; sai key → lỗi rõ | EPIC2 | L |
| **OPS-DLQ** | Trang nội bộ liệt kê dead-letter + **requeue** (`dead → pending`). | `apps/web/src/.../settings` + API | Liệt kê + requeue chạy | EPIC2 | L |
| **OPS-PAUSE** | Tạm dừng sync theo project (`is_active=false`); Worker bỏ qua item integration đã tắt (E13). | API + worker | Tắt → item dừng xử lý | EPIC2 | S |
| **OBS-METRICS** | Metrics: outbox theo status, độ trễ done, tỷ lệ lỗi (429/5xx/404/403/missing_credential), tuổi pending lâu nhất. | worker + endpoint/metrics | Số liệu quan sát được | EPIC2 | M |
| **OBS-ALERT2** | Cảnh báo vận hành (khác kênh dead-letter): pending tồn đọng vượt ngưỡng, dead tăng đột biến. | worker | Bắn cảnh báo theo ngưỡng | ALERT-1 | M |

**Nghiệm thu EPIC 5:** link issue cũ; dead-letter requeue được; tắt sync theo project; có metrics + cảnh báo tồn đọng.

---

### EPIC 6 — Phân cấp B: Leaf/Selective (P6) — *sau MVP*

| Task | Mô tả | DoD | Est |
|---|---|---|---|
| **B-CFG** | Thêm `syncedTaskTypes`, `issueTypeMapping` vào config + UI. | Lọc loại + map issue type | M |
| **B-CREATE** | `create_issue` chọn loại theo `issueTypeMapping`; bỏ loại ngoài `syncedTaskTypes`. | Chỉ tạo loại được chọn | M |
| **B-EDGE** | E16: parent không sync → leaf rời + ghi chú; E14 thiếu issue type → dead + Slack. | Edge handled | M |

### EPIC 7 — Phân cấp C: Full tree (P7) — *sau cùng*

| Task | Mô tả | DoD | Est |
|---|---|---|---|
| **C-ORDER** | Trạng thái `waiting_parent` + ordering parent-first ([§8.4](./solution-jira-integration.md)). | Cha tạo trước con | L |
| **C-PARENT** | Set `parent`/Epic Link theo cây; dò field theo site (Q10). | Quan hệ cha–con đúng | XL |
| **C-EDGE** | E15: parent dead → con dead + Slack (tránh treo). | Không treo vô hạn | M |

---

## 5. Thứ tự & sprint gợi ý

```mermaid
flowchart LR
  PRE[Pre-work\nPRE-1..5] --> E0[EPIC0\nDB + Worker skeleton]
  E0 --> E1[EPIC1\nToken + validate]
  E1 --> E2[EPIC2\nStatus + Flat + Slack]
  E2 --> E3[EPIC3\nFull field]
  E2 --> E4[EPIC4\nAssignee]
  E2 --> E5[EPIC5\nLink + vận hành]
  E3 --> E6[EPIC6\nLeaf B]
  E5 --> E6
  E6 --> E7[EPIC7\nTree C]
```

| Sprint | Nội dung | Kết quả |
|---|---|---|
| **S1** | PRE-work + EPIC 0 | Hạ tầng outbox + Worker no-op |
| **S2** | EPIC 1 | User kết nối Jira |
| **S3** | EPIC 2 (phần 1: PLUGIN + WORKER core + token) | Tạo issue + status nội bộ |
| **S4** | EPIC 2 (phần 2: Slack + retry + UI project) | Status end-to-end + dead-letter |
| **S5** | EPIC 3 + EPIC 4 | Full field + assignee |
| **S6** | EPIC 5 | Vận hành (DLQ, metrics, link) — **kết thúc MVP** |
| **S7+** | EPIC 6 → EPIC 7 | Phân cấp Leaf → Tree |

---

## 6. Cross-cutting (áp dụng mọi EPIC)

| Hạng mục | Yêu cầu |
|---|---|
| **Test** | Unit (`tests/api/`) cho config validator, ADF, retry classifier, resolve-credential; integration (`tests/api-integration/`) cho outbox + plugin; mock Jira API trong Worker test. |
| **Bảo mật** | Không log token; chỉ Worker chạm Jira; Slack alert không kèm token/nội dung nhạy cảm ([§12](./solution-jira-integration.md)). |
| **Migration** | `pnpm --filter @kaneo/api db:generate`; không sửa migration cũ. |
| **Lint/build** | `pnpm lint`, pre-commit chạy `biome ci` + `pnpm build`. |
| **Env Worker** | DB URL, khoá mã hoá (dùng chung API), Slack webhook cảnh báo, site Jira. |
| **Idempotency** | `create_issue` check external_link; `comment` chống trùng; transition/update_field idempotent ([§11.4](./solution-jira-integration.md)). |

---

## 7. Định nghĩa Hoàn thành (DoD) cấp tính năng (MVP)

- [ ] Bật sync 1 project pilot, đổi status/title/description/priority/comment/assignee → phản chiếu đúng trên Jira **dưới đúng tên người thao tác**.
- [ ] User chưa cấu hình token đổi field → **không gọi Jira**, item `dead` + Slack.
- [ ] Xoá issue Jira rồi đổi status → dead-letter + Slack.
- [ ] Trang dead-letter requeue được; tắt sync theo project hoạt động.
- [ ] Có metrics outbox + cảnh báo tồn đọng.
- [ ] Test unit/integration xanh; `pnpm build` pass.
