# Hướng dẫn test tay — EPIC 2 (Sync status end-to-end, Flat)

> Phạm vi: nghiệm thu **EPIC 2** — tạo issue Jira phẳng (`create_issue`), đồng bộ status (`transition`), dead-letter + Slack khi thất bại vĩnh viễn.
>
> Tiền đề: **EPIC 0** (outbox + worker) và **EPIC 1** (token cá nhân + validate) đã chạy được.
>
> Tài liệu liên quan:
> - [`jira-integration-implementation-plan.md`](./jira-integration-implementation-plan.md) — DoD EPIC 2
> - [`solution-jira-integration.md`](./solution-jira-integration.md) — kiến trúc & edge cases
> - [`../doc/huong-dan-chay-project.md`](../doc/huong-dan-chay-project.md) — chạy local
> - [`../ENVIRONMENT_SETUP.md`](../ENVIRONMENT_SETUP.md) — biến môi trường
> - [`jira-integration-todo-stale-lock-reclaim.md`](./jira-integration-todo-stale-lock-reclaim.md) — item kẹt `processing`

---

## 1. Chuẩn bị Jira (PRE-5)

Cần một **Jira Cloud** thật (hoặc site pilot team đang dùng):

| Thông tin | Ví dụ | Ghi chú |
|---|---|---|
| **Site URL** | `https://your-company.atlassian.net` | Không có `/` cuối |
| **Project key** | `KAN`, `PROJ` | Project test, bạn có quyền tạo issue |
| **Default issue type** | `Task` | Tên phải **trùng chính xác** trên Jira |
| **Email Atlassian** | `you@company.com` | Dùng cho Basic Auth |
| **API token** | (tạo tại Atlassian) | Không gửi qua chat / không commit |

Tạo API token: [https://id.atlassian.com/manage-profile/security/api-tokens](https://id.atlassian.com/manage-profile/security/api-tokens) → **Create API token**.

Ghi nhận **tên status** trên workflow Jira (To Do, In Progress, Done, …) — dùng cho **status mapping** ở bước 4.

---

## 2. Cấu hình `.env`

File `.env` ở **root repo** (xem [`.env.sample`](../.env.sample)).

### Bắt buộc

```bash
DATABASE_URL=postgresql://...
AUTH_SECRET=<>=32 ký tự>
NOTIFICATION_SECRET_ENCRYPTION_KEY=<key mã hoá token Jira>
KANEO_CLIENT_URL=http://localhost:5173
KANEO_API_URL=http://localhost:1337

# Worker ↔ API (cùng giá trị ở cả API và worker)
JIRA_WORKER_SERVICE_TOKEN=<openssl rand -hex 32>
JIRA_WORKER_API_URL=http://localhost:1337/api
```

### Tùy chọn (ALERT-1 — dead-letter Slack)

```bash
JIRA_WORKER_SLACK_WEBHOOK_URL=https://hooks.slack.com/services/T.../B.../...
```

Cách lấy webhook: Slack App → **Incoming Webhooks** → Add to channel → copy URL. Để trống vẫn test được EPIC 2; worker chỉ **log** dead-letter ra console.

Test webhook nhanh:

```bash
curl -X POST "$JIRA_WORKER_SLACK_WEBHOOK_URL" \
  -H "Content-Type: application/json" \
  -d '{"text":"Test Kaneo Jira dead-letter webhook"}'
```

### Lưu ý quan trọng

- Sau khi sửa `.env`, **lưu file trên đĩa** (IDE đôi khi chỉ hiển thị chưa save).
- **Restart API** sau khi thêm/sửa `JIRA_WORKER_SERVICE_TOKEN` — nếu không, API trả lỗi plain text và worker báo lỗi parse JSON.
- `siteUrl` ở Account Settings (EPIC 1) phải **khớp** `siteUrl` cấu hình project (EPIC 2).

---

## 3. Chạy hệ thống

Mở **3 terminal** (hoặc 2 nếu `pnpm dev` đã gom API + web):

```bash
# Terminal 1 — API + Web
pnpm dev

# Terminal 2 — Jira worker
pnpm --filter @kaneo/jira-worker dev
```

Worker phải in dạng:

```text
[jira-worker] started id=jira-worker-... api=http://localhost:1337/api poll=2000ms
```

Lỗi thường gặp:

| Lỗi | Cách xử lý |
|---|---|
| `JIRA_WORKER_SERVICE_TOKEN is required` | Thêm token vào `.env`, restart worker |
| `SyntaxError: Unexpected token 'J'...` | Restart **API** để load token |
| Worker poll lỗi 401 | Token worker ≠ token API |

Chi tiết chạy local: [`doc/huong-dan-chay-project.md`](../doc/huong-dan-chay-project.md).

---

## 4. EPIC 1 — Kết nối Jira cá nhân

1. Web → **Settings → Account → Jira**
2. Nhập **Site URL**, **Email**, **API token** → Connect
3. Đợi vài giây (UI poll ~3s) → hiện **Connected as &lt;displayName&gt;**

Worker chạy outbox `validate_credential` → `GET /rest/api/3/myself`. Nếu token/site sai → `lastError` trên UI.

---

## 5. EPIC 2 — Bật sync theo project

1. Web → **Settings → Projects → &lt;project pilot&gt; → Integrations**
2. Mở section **Jira**, điền:
   - **Site URL** — cùng site đã connect ở bước 4
   - **Project key** — ví dụ `KAN`
   - **Default issue type** — ví dụ `Task`
   - Bật **Create a Jira issue when a task is created**
   - Bật **Sync status changes to Jira**
   - **Status mapping** — map slug cột Kaneo → tên status Jira:

     | Cột Kaneo (slug) | Jira status (ví dụ) |
     |---|---|
     | `todo` | `To Do` |
     | `in-progress` | `In Progress` |
     | `done` | `Done` |

     Để trống một ô → worker dùng **tên cột Kaneo** làm tên status Jira.

3. **Connect** → bật toggle **Active**

---

## 6. Kịch bản nghiệm thu

### A. Tạo issue (`create_issue`) — kịch bản chính

**Thao tác**

1. User **đã connect Jira** tạo task mới trong project pilot.

**Kỳ vọng (trong ~2–10s)**

- [ ] Issue xuất hiện trên Jira (`KAN-123`), tạo **dưới tên user** (reporter = bạn)
- [ ] Task Kaneo có **external link** tới issue (`resource_type = jira_issue`)
- [ ] Outbox: item `create_issue` → `done`

**SQL kiểm tra**

```sql
SELECT id, operation, status, last_error, created_at
FROM jira_sync_outbox
WHERE operation = 'create_issue'
ORDER BY created_at DESC
LIMIT 5;

SELECT task_id, external_id, url
FROM external_link
WHERE resource_type = 'jira_issue'
ORDER BY created_at DESC
LIMIT 5;
```

---

### B. Đổi status (`transition`)

**Thao tác**

1. Kéo task sang cột khác (vd **To Do → In Progress**).

**Kỳ vọng**

- [ ] Status issue trên Jira đổi tương ứng
- [ ] Outbox: item `transition` → `done`

**Lưu ý workflow Jira**

- Jira đổi status qua **transition**, không set trực tiếp.
- Nếu Kaneo cho phép nhảy **To Do → Done** nhưng Jira workflow bắt buộc qua **In Progress** → transition không khả dụng → item **`dead`** + Slack (edge case E4 — đúng thiết kế).
- Kiểm tra `statusMapping`: value phải là **tên status đích** trên Jira, không phải tên transition.

---

### C. Idempotent `create_issue` (retry không tạo trùng)

**Thao tác**

1. Tạo task → đợi issue Jira xuất hiện.
2. (Tuỳ chọn) Insert tay outbox `create_issue` trùng `task_id` hoặc restart worker giữa lúc đang xử lý.

**Kỳ vọng**

- [ ] **Không** có issue Jira thứ hai cho cùng task
- [ ] Handler thấy `external_link` / context.issueLink → trả `done` ngay

---

### D. Thiếu token → dead + Slack (không fallback)

**Thao tác**

1. User **B** chưa connect Jira (hoặc Disconnect ở Account → Jira).
2. User B đổi status một task (hoặc tạo task nếu test create).

**Kỳ vọng**

- [ ] **Không** gọi Jira thành công dưới identity user khác
- [ ] Outbox → `dead`, `last_error` kiểu *"Actor has no Jira credential..."* hoặc *"invalid"*
- [ ] Slack nhận alert (nếu đã cấu hình webhook) hoặc worker log `dead-letter (Slack not configured)`

---

### E. Issue Jira bị xóa → dead + Slack

**Thao tác**

1. Hoàn thành kịch bản A (task đã link `KAN-123`).
2. Trên Jira: **xóa** issue đó.
3. Trên Kaneo: đổi status task.

**Kỳ vọng**

- [ ] `GET transitions` → 404 → outbox **`dead`**
- [ ] Slack / log dead-letter với lý do HTTP 404

---

### F. Transition / mapping sai → dead

**Thao tác**

1. Cấu hình `statusMapping` sai (vd map `done` → `NonExistentStatus`).
2. Đổi status task sang cột `done`.

**Kỳ vọng**

- [ ] Dead với message *"No Jira transition to ..."* hoặc HTTP 400
- [ ] Gợi ý sửa mapping / workflow trên Slack alert

---

### G. Tạm dừng sync (pause)

**Thao tác**

1. Project Integrations → Jira → tắt toggle **Active**.

**Kỳ vọng**

- [ ] Plugin không enqueue outbox mới (integration `is_active=false`)
- [ ] Item đã pending trước đó vẫn có thể được worker xử lý (OPS-PAUSE đầy đủ ở EPIC 5)

---

## 7. Quan sát & debug

### Log worker

```text
[jira-worker] ... processing <outbox-id> (op=create_issue)
[jira-worker] ... processing <outbox-id> (op=transition)
[jira-worker] dead-letter (Slack not configured): ...
```

### Outbox theo status

```sql
SELECT status, operation, COUNT(*) 
FROM jira_sync_outbox 
GROUP BY status, operation;
```

| `status` | Ý nghĩa |
|---|---|
| `pending` | Chờ worker / scheduled retry |
| `processing` | Worker đang xử lý |
| `done` | Thành công |
| `dead` | Dead-letter (xem `last_error`) |

### Item kẹt `processing`

Nếu worker crash giữa chừng, item có thể kẹt `processing` (chưa có stale-lock reclaim — xem [`jira-integration-todo-stale-lock-reclaim.md`](./jira-integration-todo-stale-lock-reclaim.md)).

Tạm thời (chỉ dev):

```sql
UPDATE jira_sync_outbox
SET status = 'pending', locked_by = NULL, locked_at = NULL
WHERE id = '<outbox-id>' AND status = 'processing';
```

---

## 8. Checklist DoD EPIC 2 (tóm tắt)

- [ ] Bật sync 1 project pilot
- [ ] User có token: tạo task → issue Jira + external_link
- [ ] Đổi status → transition đúng trên Jira
- [ ] Retry create không tạo issue trùng
- [ ] User không token đổi status → dead (+ Slack nếu cấu hình)
- [ ] Xóa issue Jira rồi đổi status → dead (+ Slack)
- [ ] Worker + API chạy ổn, không lỗi token/CORS khi test UI

---

## 9. Lỗi thường gặp

| Triệu chứng | Nguyên nhân có thể |
|---|---|
| Không có issue Jira | Integration chưa Active; `createIssueOnTaskCreated` tắt; actor thiếu token; `defaultIssueType` / `jiraProjectKey` sai |
| `create_issue` dead HTTP 400 | Issue type không tồn tại; project key sai; thiếu quyền tạo issue |
| `transition` dead | Mapping sai; workflow Jira không cho bước nhảy; issue chưa tạo (chưa có link) |
| UI "Validating..." mãi | Worker không chạy; token API/worker lệch; validate outbox không được consume |
| Slack không nhận alert | `JIRA_WORKER_SLACK_WEBHOOK_URL` trống hoặc sai; chưa restart worker |

---

## 10. Script tham khảo (EPIC 0)

Harness seed outbox qua DB (worker vẫn qua API):

```bash
pnpm --filter @kaneo/jira-worker exec tsx scripts/epic0-acceptance.mts
```

EPIC 2 chưa có script acceptance tự động; test end-to-end hiện dùng UI + SQL như trên.
