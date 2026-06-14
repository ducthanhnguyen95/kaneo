# Phân loại task: Kaneo vs Worker — Tích hợp Jira

> Nguồn: [`jira-integration-implementation-plan.md`](./jira-integration-implementation-plan.md)  
> Ranh giới: **Kaneo** ghi outbox + lookup request + UI/API; **Worker** poll outbox + lookup và gọi Jira API.

> **Cập nhật v1.1 — Worker DB-less.** Worker **không** truy cập PostgreSQL trực tiếp nữa; nó claim/complete/retry/dead và resolve credential qua API nội bộ `/jira/sync` của Kaneo (service token). Vì vậy logic claim nguyên tử + retry/dead-khi-hết-attempts nằm ở **Kaneo (API)**, không phải Worker. Xem [§5.3](./solution-jira-integration.md#53-api-nội-bộ-cho-worker-jirasync).

> **Cập nhật v1.2 — Lookup tương tác async pull.** Dropdown chọn project / issue type khi cấu hình integration cũng đi qua Worker theo **mô hình pull**: Kaneo ghi yêu cầu vào bảng `jira_lookup_request`, Worker claim trên cùng vòng lặp poll, gọi Jira rồi ghi kết quả về, browser poll kết quả. **Không có** chiều inbound API → Worker, nên Worker chạy được sau NAT. Xem [§5.4](./solution-jira-integration.md#54-lookup-tương-tác-dropdown-chọn-project--issue-type--async-pull).

---

## Ma trận tổng hợp: Task × Epic × Nơi phát triển

| Task | Epic | Phase | Nơi phát triển |
|---|---|---|---|
| DB-1 | EPIC 0 | P0 | Kaneo (API/DB) |
| DB-2 | EPIC 0 | P0 | Kaneo (API/DB) |
| DB-3 | EPIC 0 | P0 | Kaneo (API) |
| DB-4 | EPIC 0 | P0 | Kaneo (API) |
| WORKER-1 | EPIC 0 | P0 | Worker |
| WORKER-2 | EPIC 0 | P0 | Worker |
| API-CRED-1 | EPIC 1 | P1 | Kaneo (API) |
| API-CRED-2 | EPIC 1 | P1 | Kaneo (API) |
| WORKER-VAL | EPIC 1 | P1 | Worker |
| WEB-CRED | EPIC 1 | P1 | Kaneo (Web) |
| PLUGIN-1 | EPIC 2 | P2 | Kaneo (API) |
| PLUGIN-2 | EPIC 2 | P2 | Kaneo (API) |
| PLUGIN-3 | EPIC 2 | P2 | Kaneo (API) |
| WORKER-CREATE | EPIC 2 | P2 | Worker |
| WORKER-TRANSITION | EPIC 2 | P2 | Worker |
| WORKER-TOKEN | EPIC 2 | P2 | Worker |
| WORKER-RETRY | EPIC 2 | P2 | Worker |
| ALERT-1 | EPIC 2 | P2 | Worker |
| WEB-PROJ-CFG | EPIC 2 | P2 | Kaneo (Web) |
| FIELD-TITLE | EPIC 3 | P3 | Kaneo + Worker |
| FIELD-DESC | EPIC 3 | P3 | Kaneo + Worker |
| FIELD-PRIO | EPIC 3 | P3 | Kaneo + Worker |
| FIELD-COMMENT | EPIC 3 | P3 | Kaneo + Worker |
| ADF-LIB | EPIC 3 | P3 | Worker |
| ASSIGN-WIRE | EPIC 4 | P4 | Kaneo (API) |
| ASSIGN-JIRA | EPIC 4 | P4 | Kaneo + Worker |
| ASSIGN-EDGE | EPIC 4 | P4 | Worker |
| LINK-1 | EPIC 5 | P5 | Kaneo + Worker |
| OPS-DLQ | EPIC 5 | P5 | Kaneo + Worker |
| OPS-PAUSE | EPIC 5 | P5 | Kaneo + Worker |
| OBS-METRICS | EPIC 5 | P5 | Worker |
| OBS-ALERT2 | EPIC 5 | P5 | Worker |
| B-CFG | EPIC 6 | P6 | Kaneo (API + Web) |
| B-CREATE | EPIC 6 | P6 | Worker |
| B-EDGE | EPIC 6 | P6 | Worker |
| C-ORDER | EPIC 7 | P7 | Worker (+ Kaneo DB nếu cần) |
| C-PARENT | EPIC 7 | P7 | Worker |
| C-EDGE | EPIC 7 | P7 | Worker |

**Ghi chú phase:** MVP = EPIC 0 → EPIC 5 (P0–P5). EPIC 6/7 (P6/P7) là giai đoạn sau MVP.

---

## 1. Task phát triển bên PROJECT KANEO (`apps/api` + `apps/web`)

Các task động vào schema DB, plugin, controller/route API, và UI web.

| Task | Epic | Vùng code | Loại |
|---|---|---|---|
| **DB-1** | EPIC 0 (P0) | `database/schema.ts`, `relations.ts` | API/DB |
| **DB-2** | EPIC 0 (P0) | `database/schema.ts`, `relations.ts` | API/DB |
| **DB-3** | EPIC 0 (P0) | `plugins/jira/config.ts` | API |
| **DB-4** | EPIC 0 (P0) | `notification-preferences/secrets.ts` | API |
| **API-CRED-1** | EPIC 1 (P1) | `apps/api/src/jira/` | API |
| **API-CRED-2** | EPIC 1 (P1) | `apps/api/src/jira/` | API |
| **WEB-CRED** | EPIC 1 (P1) | `apps/web/.../settings/account/` | Web |
| **PLUGIN-1** | EPIC 2 (P2) | `plugins/jira/index.ts` | API |
| **PLUGIN-2** | EPIC 2 (P2) | `plugins/jira/events/task-created.ts` | API |
| **PLUGIN-3** | EPIC 2 (P2) | `plugins/jira/events/task-status-changed.ts` | API |
| **WEB-PROJ-CFG** | EPIC 2 (P2) | `apps/web/.../integrations` | Web |
| **ASSIGN-WIRE** | EPIC 4 (P4) | `plugins/registry.ts`, `plugins/types.ts` | API |

---

## 2. Task phát triển bên WORKER (`apps/jira-worker/`)

Tiến trình duy nhất chạm Jira: poll outbox **và lookup tương tác**, gọi API Jira, retry/dead-letter, Slack.

| Task | Epic | Vùng code |
|---|---|---|
| **WORKER-1** | EPIC 0 (P0) | `apps/jira-worker/` |
| **WORKER-2** | EPIC 0 (P0) | `apps/jira-worker/handlers/` |
| **WORKER-VAL** | EPIC 1 (P1) | `apps/jira-worker/handlers/validate-credential.ts` |
| **WORKER-CREATE** | EPIC 2 (P2) | `apps/jira-worker/handlers/create-issue.ts` |
| **WORKER-TRANSITION** | EPIC 2 (P2) | `apps/jira-worker/handlers/transition.ts` |
| **WORKER-TOKEN** | EPIC 2 (P2) | `apps/jira-worker/lib/resolve-credential.ts` |
| **WORKER-RETRY** | EPIC 2 (P2) | `apps/jira-worker/lib/retry.ts` |
| **ALERT-1** | EPIC 2 (P2) | `apps/jira-worker/lib/slack-alert.ts` |
| **ADF-LIB** | EPIC 3 (P3) | `apps/jira-worker/lib/adf.ts` |
| **ASSIGN-EDGE** | EPIC 4 (P4) | worker handler |
| **OBS-METRICS** | EPIC 5 (P5) | worker + endpoint/metrics |
| **OBS-ALERT2** | EPIC 5 (P5) | worker |

---

## 3. Task liên quan CẢ HAI (Kaneo + Worker)

Cần code một phần ở plugin/API/UI (Kaneo) và một phần ở handler (Worker).

| Task | Epic | Phần Kaneo | Phần Worker |
|---|---|---|---|
| **LOOKUP-DROPDOWN** | EPIC 2 (P2) | API công khai `POST /jira/lookups` (enqueue) + `GET /jira/lookups/:id` (poll, scope userId); internal `/jira/sync/lookups/*`; bảng `jira_lookup_request`; Web `run-jira-lookup.ts` + dropdown | poll lookup queue trong vòng lặp chính, gọi Jira (`/project/search`, `/project/{key}`), ghi kết quả về (`handlers/lookup.ts`) |
| **FIELD-TITLE** | EPIC 3 (P3) | plugin event `task-title-changed.ts` | handler `PUT /issue` (summary) |
| **FIELD-DESC** | EPIC 3 (P3) | plugin event | handler + `adf.ts` (convert ADF) |
| **FIELD-PRIO** | EPIC 3 (P3) | plugin event | handler `update_field(priority)` |
| **FIELD-COMMENT** | EPIC 3 (P3) | plugin event | handler `comment` (ADF) |
| **ASSIGN-JIRA** | EPIC 4 (P4) | plugin event `task-assignee-changed.ts` | handler `PUT /assignee` |
| **LINK-1** | EPIC 5 (P5) | API + UI (dán PROJ-123) | handler verify `GET /issue/{key}` |
| **OPS-DLQ** | EPIC 5 (P5) | API + UI trang dead-letter | worker đọc lại item requeue |
| **OPS-PAUSE** | EPIC 5 (P5) | API tắt `is_active` | worker bỏ qua item integration đã tắt |

---

## 4. Giai đoạn sau MVP (EPIC 6 & 7)

| Task | Epic | Nơi phát triển |
|---|---|---|
| **B-CFG** | EPIC 6 (P6) | Kaneo (API + Web) |
| **B-CREATE** | EPIC 6 (P6) | Worker |
| **B-EDGE** | EPIC 6 (P6) | Worker |
| **C-ORDER** | EPIC 7 (P7) | Worker (logic); có thể chạm enum status ở DB (Kaneo) |
| **C-PARENT** | EPIC 7 (P7) | Worker |
| **C-EDGE** | EPIC 7 (P7) | Worker |

---

## 5. Tóm tắt theo Epic

| Epic | Phase | Mục tiêu | Task chính |
|---|---|---|---|
| **EPIC 0** | P0 | Nền tảng DB + khung Worker | DB-1..4, WORKER-1, WORKER-2 |
| **EPIC 1** | P1 | Token cá nhân & validate | API-CRED-1/2, WORKER-VAL, WEB-CRED |
| **EPIC 2** | P2 | Sync status end-to-end (Flat) | PLUGIN-1..3, WORKER-CREATE/TRANSITION/TOKEN/RETRY, ALERT-1, WEB-PROJ-CFG, LOOKUP-DROPDOWN |
| **EPIC 3** | P3 | Full field sync | FIELD-TITLE/DESC/PRIO/COMMENT, ADF-LIB |
| **EPIC 4** | P4 | Assignee | ASSIGN-WIRE, ASSIGN-JIRA, ASSIGN-EDGE |
| **EPIC 5** | P5 | Link issue & vận hành | LINK-1, OPS-DLQ/PAUSE, OBS-METRICS/ALERT2 |
| **EPIC 6** | P6 | Phân cấp B: Leaf/Selective | B-CFG, B-CREATE, B-EDGE |
| **EPIC 7** | P7 | Phân cấp C: Full tree | C-ORDER, C-PARENT, C-EDGE |

---

## 6. Tóm tắt theo thành phần

| Thành phần | Trách nhiệm |
|---|---|
| **Kaneo (API + Web)** | DB/schema, mã hoá + **decrypt** token, plugin Jira (sinh outbox), controller credential, **API nội bộ `/jira/sync`** (claim/complete/retry/dead + resolve credential + lookup, logic claim nguyên tử & retry), enqueue + poll **lookup tương tác** (`jira_lookup_request`), UI (token cá nhân, cấu hình project, dropdown project/issue type, dead-letter). **Không gọi Jira trực tiếp.** |
| **Worker** | Poll/claim **outbox + lookup** **qua API `/jira/sync`** (DB-less), tạo/transition/update issue, lookup project/issue type, gọi Jira bằng token user, báo retry/dead, Slack alert, metrics, ADF. **Duy nhất chạm Jira API.** |

**Luồng (sync):** Kaneo phát hiện sự kiện → ghi `jira_sync_outbox` (cùng transaction) → Worker claim outbox **qua API** → gọi Jira → báo kết quả (complete/retry/dead) **qua API**.

**Luồng (lookup):** Browser yêu cầu dropdown → Kaneo ghi `jira_lookup_request` (trả `id`) → Worker claim **qua API** → gọi Jira → ghi kết quả **qua API** → Browser poll `GET /jira/lookups/:id` tới khi xong. Tất cả là Worker **pull**, không có inbound API → Worker.

EPIC 3/4/5 thường cần cả hai: plugin event (Kaneo) + handler tương ứng (Worker).
