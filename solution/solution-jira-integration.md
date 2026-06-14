# SOLUTION DESIGN — TÍCH HỢP ĐỒNG BỘ KANEO → JIRA (MỘT CHIỀU)

> Phiên bản: 1.2 — Trạng thái: **DRAFT / In Review**
> Phương án đã chốt: **Outbox + Worker chạy trong VPN công ty**
> Cập nhật v1.1: Worker **DB-less** — tiêu thụ outbox + resolve credential qua API nội bộ `/jira/sync` (service token), không truy cập PostgreSQL trực tiếp. Xem [§5.3](#53-api-nội-bộ-cho-worker-jirasync) & [§10](#10-topology-triển-khai--vpn).
> Cập nhật v1.2: Lookup tương tác (dropdown chọn project/issue type) dùng **async pull** qua bảng `jira_lookup_request` — bỏ chiều inbound API → Worker, Worker chạy được sau NAT. Xem [§5.4](#54-lookup-tương-tác-dropdown-chọn-project--issue-type--async-pull) & [§6.6](#66-bảng-mới-4--jira_lookup_request-lookup-tương-tác).
> Phạm vi sync: status, assignee, title, description, priority, comment (full field)
> Issue origin: **tạo mới HOẶC link issue có sẵn**
> Thiếu token user: **không fallback** — coi là đồng bộ thất bại, **dead-letter + Slack**
> Phạm vi phân cấp (hierarchy): **MVP = Flat (A) → Leaf/Selective (B) → Full tree (C)** — xem [§8](#8-chiến-lược-đồng-bộ-phân-cấp-epic--story--task--sub-task)

---

## MỤC LỤC
1. [PR/FAQ](#1-prfaq)
2. [Bối cảnh & phát biểu vấn đề](#2-bối-cảnh--phát-biểu-vấn-đề)
3. [Mục tiêu & Không-mục-tiêu (Goals / Non-goals)](#3-mục-tiêu--không-mục-tiêu)
4. [Thuật ngữ (Glossary)](#4-thuật-ngữ)
5. [Tổng quan kiến trúc](#5-tổng-quan-kiến-trúc)
6. [Thay đổi mô hình dữ liệu](#6-thay-đổi-mô-hình-dữ-liệu)
7. [Bản đồ ánh xạ field Kaneo → Jira](#7-bản-đồ-ánh-xạ-field-kaneo--jira)
8. [Chiến lược đồng bộ phân cấp (Epic → Story → Task → Sub-task)](#8-chiến-lược-đồng-bộ-phân-cấp-epic--story--task--sub-task)
9. [Luồng dữ liệu (Data Flow)](#9-luồng-dữ-liệu-data-flow)
10. [Topology triển khai & VPN](#10-topology-triển-khai--vpn)
11. [Độ tin cậy: thứ tự, retry, idempotency](#11-độ-tin-cậy-thứ-tự-retry-idempotency)
12. [Bảo mật & quyền riêng tư](#12-bảo-mật--quyền-riêng-tư)
13. [Observability & vận hành](#13-observability--vận-hành)
14. [Ma trận edge case](#14-ma-trận-edge-case)
15. [Phương án thay thế đã cân nhắc](#15-phương-án-thay-thế-đã-cân-nhắc)
16. [Lộ trình triển khai (Rollout)](#16-lộ-trình-triển-khai-rollout)
17. [Rủi ro & câu hỏi mở](#17-rủi-ro--câu-hỏi-mở)
18. [Phụ lục: tham chiếu Jira REST API](#18-phụ-lục-tham-chiếu-jira-rest-api)

---

## 1. PR/FAQ

### 1.1. Press Release (giả định ngày ra mắt)

**Kaneo auto sync data sang Jira — không còn cập nhật thủ công hai nơi.**

Từ hôm nay, mỗi project trong Kaneo có thể bật **"Sync to Jira"**. Khi member thay đổi status, assignee, tittle, description, priority hay thêm comment trên một task Kaneo, thay đổi đó được sync **một chiều** sang issue Jira tương ứng. Mỗi người dùng cấu hình API token Jira cá nhân một lần, nhờ đó **activity log trên Jira hiển thị đúng tên người thực hiện** thay vì một tài khoản bot chung. Hệ thống được thiết kế để hoạt động an toàn ngay cả khi Jira chỉ truy cập được qua VPN nội bộ, và **mọi lần đồng bộ thất bại đều được ghi nhận và cảnh báo vào một kênh Slack riêng** để xử lý, tuyệt đối không để xảy ra thất thoát dữ liệu dưới mọi hình thức.

### 1.2. FAQ

**Q: Đồng bộ một chiều hay hai chiều?**
**Một chiều, Kaneo → Jira.** Thay đổi bên Jira KHÔNG kéo ngược về Kaneo (ngoài phạm vi).

**Q: Có cần mọi user cấu hình token Jira không?**
**Có** — mỗi user thực hiện thay đổi trên Kaneo (hoặc được ghi là `actor` trên outbox) phải đã cấu hình token Jira cá nhân hợp lệ, để Jira ghi đúng người trên activity log. Nếu user **chưa cấu hình** hoặc token **không hợp lệ**, lần đồng bộ đó **thất bại** (không dùng credential mặc định của project): item chuyển **dead-letter** và **bắn cảnh báo Slack** kèm hướng dẫn user kết nối lại Jira.

**Q: Cây Epic → Story → Task → Sub-task của Kaneo có được giữ nguyên trên Jira không?**
**Theo từng giai đoạn.** MVP (chiến lược **A — Flat**) chỉ tạo issue phẳng, chưa giữ quan hệ cha–con. Sau đó nâng dần lên **B — Leaf/Selective** (chỉ sync loại được chọn) và **C — Full tree** (giữ đúng loại + quan hệ cha–con). Chi tiết ở [§8](#8-chiến-lược-đồng-bộ-phân-cấp-epic--story--task--sub-task).

**Q: Vì sao cần Worker riêng trong VPN?**
Jira chỉ gọi được qua VPN công ty. Tách phần gọi Jira ra một Worker đặt trong VPN giúp: 1 - không bắt toàn bộ Kaneo phải nằm trong VPN, 2 - có nơi retry và xử lý lỗi đáng tin cậy.

**Q: Nếu issue Jira đã bị xoá mà user vẫn đổi trạng thái bên Kaneo thì sao?**
Lần đồng bộ đó sẽ thất bại, được đánh dấu **dead-letter** và **bắn cảnh báo Slack** kèm đủ thông tin để xử lý thủ công. Task Kaneo không bị ảnh hưởng.

**Q: Có làm chậm thao tác của người dùng trên Kaneo không?**
Không. Việc đồng bộ là **bất đồng bộ**: thao tác Kaneo chỉ ghi data (ý định đồng bộ) vào queue (outbox) rồi trả về ngay; Worker xử lý background trong VPN.

**Q: Token Jira lưu thế nào?**
**Mã hoá AES-256-GCM** trong DB (tái dùng cơ chế mã hoá secret sẵn có của Kaneo). Không bao giờ trả token gốc về client.

**Q: Có thay đổi gì với các integration hiện có (GitHub/Gitea/Slack...) không?**
Không. Jira là một **plugin integration mới**, chạy song song, không đụng luồng cũ.

---

## 2. Bối cảnh & phát biểu vấn đề

### 2.1. Hiện trạng
- Kaneo là nền tảng quản lý dự án self-hosted (monorepo: API Hono + web React, PostgreSQL/Drizzle).
- Kaneo đã có **khung integration dạng plugin** (`apps/api/src/plugins/`): GitHub, Gitea, Slack, Discord, Telegram, generic-webhook. Plugin nhận **domain event** qua `EventEmitter` in-process và gọi API bên thứ ba.
- Đã có sẵn các bảng tái dùng được: `integration` (cấu hình tích hợp theo project), `external_link` (map task ↔ tài nguyên ngoài), cơ chế **mã hoá secret** (AES-256-GCM) ở module notification-preferences.
- Kaneo có **cây công việc phân cấp** (`task.type` + `task.parentId`): epic → story → task/bug/change_request/uat_bug → subtask.
- **Chưa có**: hàng đợi/job queue bền vững, cơ chế retry/dead-letter cho outbound, integration tới Jira, và token theo từng user.

### 2.2. Vấn đề cần giải quyết
1. Team dự án dùng song song Kaneo (nội bộ) và Jira (cho client) → phải cập nhật trạng thái 2 nơi, dễ lệch.
2. Jira nằm sau **VPN client** → process Kaneo (ngoài VPN) không gọi trực tiếp Jira được.
3. Cần Jira ghi nhận **đúng người thao tác** (activity log) → phải dùng token cá nhân của từng user.
4. Đồng bộ qua mạng luôn có khả năng **thất bại** (issue bị xoá, hết quyền, rate limit, VPN disconnect) → cần ghi nhận, retry và cảnh báo, tuyệt đối không mất dữ liệu thầm lặng.
5. Kaneo và Jira đều có **phân cấp** nhưng không trùng khớp 1-1 → cần chiến lược rõ ràng cho việc giữ (hay không giữ) quan hệ cha–con khi đồng bộ.

### 2.3. Vì sao chọn phương án Outbox + Worker run background trong VPN
Tách phần gọi Jira thành **Outbox (bảng queue trong DB) + Worker run background trong VPN**:
- Chỉ Worker cần route tới Jira → không ràng buộc toàn bộ Kaneo vào VPN, thu hẹp bề mặt mạng/bảo mật.
- Mô hình Outbox mang lại những đặc tính kiến trúc vượt trội bao gồm: tính lưu trữ bền vững (durability), cơ chế tự động thử lại (retry), quản lý tác vụ lỗi (dead-letter), và bảo toàn thứ tự xử lý theo từng tác vụ — những khả năng mà phương thức 'gọi trực tiếp (inline) trong event handler' hiện tại không thể đáp ứng.
- Hoạt động đúng cả khi Kaneo chạy **nhiều instance** (event in-memory không đảm bảo instance phát event là instance có route VPN).

---

## 3. Mục tiêu & Không-mục-tiêu

### 3.1. Mục tiêu (Goals)
- G1. Bật/tắt đồng bộ **theo từng project** (checkbox "Sync to Jira").
- G2. Đồng bộ **một chiều Kaneo → Jira** cho 6 nhóm thay đổi: **status, assignee, title, description, priority, comment**.
- G3. Hỗ trợ **tạo issue mới** trên Jira khi task tạo mới, **và** link task với issue Jira **có sẵn**.
- G4. Mỗi user cấu hình **token Jira cá nhân**; đồng bộ thực hiện dưới danh nghĩa đúng user đó.
- G5. **Bắt buộc token cá nhân** cho mỗi lần đồng bộ; thiếu/không hợp lệ → **thất bại có ghi nhận** (dead-letter + Slack), **không** fallback sang credential mặc định của project.
- G6. Hoạt động khi Jira **chỉ truy cập qua VPN**.
- G7. Mọi thất bại được **ghi log + cảnh báo Slack**, có **retry** tự động cho lỗi tạm thời.
- G8. **Không làm chậm** thao tác người dùng trên Kaneo (đồng bộ bất đồng bộ).
- G9. **Chiến lược đồng bộ phân cấp theo lộ trình**: MVP Flat (A), rồi Leaf/Selective (B), rồi Full tree (C) — cấu hình được theo project (xem [§8](#8-chiến-lược-đồng-bộ-phân-cấp-epic--story--task--sub-task)).

### 3.2. Không-mục-tiêu (Non-goals)
- N1. Đồng bộ **hai chiều** (Jira → Kaneo). Không làm trong phạm vi này.
- N2. Đồng bộ **attachment/file**, **sprint/board**, **custom field** phức tạp của Jira.
- N3. Đồng bộ **lịch sử quá khứ** hàng loạt (backfill) — chỉ đồng bộ thay đổi từ thời điểm bật trở đi (có thể bổ sung sau).
- N4. Hợp nhất tài khoản / SSO giữa Kaneo và Jira.
- N5. Real-time sub-giây — mục tiêu là "near real-time" (vài giây) qua Worker.
- N6. **Full tree (C) không thuộc MVP**: giữ đúng loại issue + quan hệ cha–con (parent/Epic Link) là mục tiêu **giai đoạn sau**; MVP chỉ làm Flat (A).

---

## 4. Thuật ngữ

| Thuật ngữ | Ý nghĩa |
|---|---|
| **Domain event** | Sự kiện nội bộ Kaneo phát ra khi task thay đổi (vd `task.status_changed`). |
| **Plugin** | Mô-đun integration đăng ký xử lý domain event (GitHub, Gitea, ... và **Jira** mới). |
| **Outbox** | Bảng DB chứa các "ý định đồng bộ" chờ Worker xử lý (transactional outbox pattern). |
| **Worker** | Background process **đặt trong VPN**, đọc Outbox và gọi Jira REST API. |
| **External link** | Bản ghi ánh xạ 1 task Kaneo ↔ 1 issue Jira. |
| **Transition** | Cách Jira đổi trạng thái issue (không set field trực tiếp mà thực hiện một bước chuyển workflow). |
| **ADF** | Atlassian Document Format — định dạng JSON cho mô tả/bình luận ở Jira Cloud API v3. |
| **accountId** | Định danh user trên Jira Cloud (dùng để gán assignee). |
| **Dead-letter** | Bản ghi outbox đã hết lượt retry / lỗi vĩnh viễn, chờ xử lý thủ công. |
| **Credential thiếu** | User chưa cấu hình token Jira hoặc token hết hạn/không hợp lệ — Worker **không** gọi Jira, đánh dấu dead-letter và cảnh báo Slack. |
| **Hierarchy** | Cây phân cấp công việc: Kaneo (`type` + `parentId`) ↔ Jira (Epic/Story/Task/Sub-task + parent/Epic Link). |
| **Leaf (lá)** | Node không có con trong cây (vd Sub-task, hoặc Task không có sub-task). |
| **Flat / Leaf / Tree** | Ba chiến lược đồng bộ phân cấp — xem [§8](#8-chiến-lược-đồng-bộ-phân-cấp-epic--story--task--sub-task). |

---

## 5. Tổng quan kiến trúc

### 5.1. Sơ đồ thành phần

```mermaid
flowchart LR
  subgraph Outside["Ngoài VPN (hoặc bất kỳ đâu)"]
    User["Người dùng Kaneo"]
    API["Kaneo API + Plugin Jira<br/>+ Sync API (/jira/sync)"]
    DB[("PostgreSQL<br/>incl. bảng Outbox")]
  end
  subgraph VPN["Trong VPN công ty"]
    Worker["Jira Sync Worker<br/>(DB-less)"]
    Jira[("Jira Cloud REST API<br/>ossworks.atlassian.net")]
  end
  Slack[("Slack channel<br/>cảnh báo")]

  User -->|"đổi task / chọn project (dropdown)"| API
  API -->|"publish domain event"| API
  API -->|"ghi ý định đồng bộ + yêu cầu lookup"| DB
  Worker -->|"poll/claim outbox + lookup qua HTTP (service token)"| API
  API -->|"đọc/cập nhật outbox + lookup + credential"| DB
  Worker -->|"gọi API bằng token user"| Jira
  Worker -->|"complete / retry / dead / kết quả lookup qua HTTP"| API
  Worker -->|"cảnh báo khi dead-letter"| Slack
```

> **Không có chiều inbound API → Worker.** Mọi tương tác Worker↔API đều do Worker chủ động (pull): tiêu thụ outbox **và** lookup tương tác (dropdown project/issue type) đều đi qua cùng vòng lặp poll. Nhờ vậy Worker có thể chạy sau NAT (chỉ cần outbound HTTPS), kể cả khi Kaneo nằm trên cloud — xem [§5.4](#54-lookup-tương-tác-dropdown-chọn-project--issue-type--async-pull).

> **Cập nhật v1.1 — Worker không truy cập DB trực tiếp.** Worker **không** kết nối PostgreSQL nữa; thay vào đó nó gọi nhóm API nội bộ `/jira/sync` của Kaneo (xác thực bằng **service token** dùng chung qua env `JIRA_WORKER_SERVICE_TOKEN`). Kaneo decrypt token Jira phía server rồi trả cho Worker, nên **khoá mã hoá (`NOTIFICATION_SECRET_ENCRYPTION_KEY`) chỉ còn nằm ở API**. Điều này quan trọng vì **nửa GHI (Transactional Outbox) không đổi** — API vẫn ghi outbox cùng transaction nghiệp vụ; chỉ **nửa ĐỌC (consume)** chuyển từ "truy vấn DB" sang "gọi HTTP". Lợi ích: Worker trong VPN chỉ cần HTTPS tới Kaneo API (không cần mở route Postgres, xem [§10](#10-topology-triển-khai--vpn) và câu hỏi mở Q1). Đánh đổi: token Jira đi qua HTTP nội bộ → bắt buộc TLS + service token.

### 5.2. Nguyên tắc thiết kế
- **Tái sử dụng tối đa**: dùng lại plugin registry, bảng `integration`, bảng `external_link`, util mã hoá secret. Phần thực sự mới: token theo user, bảng outbox, Worker, và logic đặc thù Jira.
- **Tách ghi và gọi (CQRS-lite)**: API chỉ *ghi ý định* (Outbox) trong cùng transaction với thay đổi nghiệp vụ; Worker *thực thi* việc gọi Jira. Đây là **Transactional Outbox** — mẫu phổ biến ở các hệ phân tán (đảm bảo "đã nhận thay đổi thì sớm muộn cũng đồng bộ").
- **Worker DB-less, đi qua API**: nửa tiêu thụ outbox (claim/complete/retry/dead) và resolve credential thực hiện qua API `/jira/sync` thay vì truy cập PostgreSQL. Logic claim nguyên tử (`FOR UPDATE SKIP LOCKED` + khoá per-task) và quyết định retry/dead-khi-hết-attempts nằm **trong API**, nên nhiều Worker vẫn không xử lý trùng.
- **Một chiều, không webhook Jira**: plugin Jira không cần `handleWebhook`.
- **Bất đồng bộ, idempotent, có thứ tự per-task**.
- **Phân cấp tiến hoá dần**: bắt đầu Flat (đơn giản, ít rủi ro), nâng dần lên Leaf rồi Full tree mà không phá vỡ dữ liệu đã đồng bộ.

### 5.3. API nội bộ cho Worker (`/jira/sync`)

Nhóm endpoint mounted **trước** middleware auth của user, tự bảo vệ bằng service token (`Authorization: Bearer <JIRA_WORKER_SERVICE_TOKEN>` hoặc header `x-jira-worker-token`):

| Method & path | Vai trò | Thay cho thao tác DB cũ |
|---|---|---|
| `POST /jira/sync/claim` | Claim item kế tiếp (`{ workerId }`) | `claimNext()` (SKIP LOCKED + khoá per-task) |
| `POST /jira/sync/items/:id/complete` | Đánh dấu `done` | `markDone()` |
| `POST /jira/sync/items/:id/retry` | Lên lịch retry hoặc dead khi hết attempts (`{ error, retryDelayMs? }`) | `scheduleRetryOrDead()` |
| `POST /jira/sync/items/:id/dead` | Dead-letter ngay (`{ error }`) | `markDead()` |
| `GET /jira/sync/credentials/:id` | Resolve credential (token đã giải mã server-side) | đọc `jira_user_credential` |
| `POST /jira/sync/credentials/:id/validation-result` | Ghi kết quả validate (`{ isValid, jiraAccountId?, displayName?, lastError? }`) | cập nhật `jira_user_credential` |
| `GET /jira/sync/items/:id/context` | Resolve config + external_link + credential của actor cho 1 item | đọc `integration` + `external_link` + `jira_user_credential` |
| `POST /jira/sync/items/:id/issue-link` | Ghi `external_link` của issue Jira vừa tạo (idempotent) | ghi `external_link` |
| `POST /jira/sync/lookups/claim` | Claim 1 yêu cầu lookup tương tác (`{ workerId }`) | claim `jira_lookup_request` (SKIP LOCKED) |
| `POST /jira/sync/lookups/:id/complete` | Ghi kết quả lookup (`{ result }`) | cập nhật `jira_lookup_request` |
| `POST /jira/sync/lookups/:id/fail` | Đánh dấu lookup lỗi (`{ error }`) | cập nhật `jira_lookup_request` |

Code: API ở `apps/api/src/jira/sync.ts` + `sync-service.ts`; client Worker ở `apps/jira-worker/src/lib/api-client.ts`.

### 5.4. Lookup tương tác (dropdown chọn project / issue type) — async pull

Khi cấu hình integration cho project, UI cần liệt kê **project** và **issue type** từ Jira để người dùng chọn thay vì gõ tay. Vì **chỉ Worker** mới chạm được Jira (trong VPN) và **API không gọi ngược Worker** (Worker có thể nằm sau NAT), lookup dùng **mô hình request–reply bất đồng bộ qua DB (async pull)**, tái sử dụng đúng cơ chế pull của outbox:

```mermaid
sequenceDiagram
  participant B as Browser
  participant API as Kaneo API
  participant DB as PostgreSQL
  participant W as Worker (VPN)
  participant J as Jira

  B->>API: POST /jira/lookups { type, projectKey?, siteUrl? }
  API->>DB: INSERT jira_lookup_request (status=pending)
  API-->>B: { id }
  W->>API: POST /jira/sync/lookups/claim (poll, cùng vòng lặp outbox)
  API->>DB: claim pending → processing (SKIP LOCKED)
  API-->>W: { lookup }
  W->>J: GET /project/search hoặc /project/{key}?expand=issueTypes
  W->>API: POST /jira/sync/lookups/:id/complete { result }
  API->>DB: status=done, result=...
  loop tới khi done/error/timeout
    B->>API: GET /jira/lookups/:id
    API-->>B: { status, result, error }
  end
```

- **Endpoint công khai** (sau auth user, ở `apps/api/src/jira/index.ts`): `POST /jira/lookups` (enqueue, trả `{ id }`) và `GET /jira/lookups/:id` (poll, **scope theo `userId`** nên user không đọc được kết quả của user khác).
- **Bảng `jira_lookup_request`** ([§6.6](#66-bảng-mới-4--jira_lookup_request-lookup-tương-tác)): hàng đợi tạm, **TTL prune ~10 phút** (dọn cơ hội mỗi lần tạo request, không cần scheduler).
- **Worker** poll lookup ngay trong vòng lặp chính (sau khi không còn outbox item), resolve credential qua `GET /jira/sync/credentials/:id` rồi gọi Jira; xử lý ở `apps/jira-worker/src/handlers/lookup.ts`.
- **Web** (`apps/web/src/fetchers/jira/run-jira-lookup.ts`) tạo request rồi poll mỗi ~1.2s, timeout 30s; nếu lỗi/timeout, UI **fallback** về ô nhập tay project key / issue type.
- **Vì sao không API → Worker trực tiếp?** Phương án cũ (API gọi HTTP server của Worker) yêu cầu kết nối inbound vào Worker — bất khả thi khi Kaneo ở cloud còn Worker chạy local sau NAT. Async pull bỏ hẳn chiều inbound đó: Worker chỉ cần outbound HTTPS tới API.

---

## 6. Thay đổi mô hình dữ liệu

> Quy ước: liệt kê **bảng mới** và **thay đổi bảng cũ**.

### 6.1. Tái sử dụng (KHÔNG đổi cấu trúc)

| Bảng có sẵn | Vai trò trong giải pháp Jira | Ghi chú |
|---|---|---|
| `integration` | Lưu **bật/tắt + cấu hình Jira theo project** với `type = "jira"`, trường `config` (JSON) chứa cấu hình. `is_active` = bật/tắt sync. | Đã có ràng buộc unique `(project_id, type)` → mỗi project tối đa 1 cấu hình Jira. |
| `external_link` | **Map task ↔ issue Jira**: `resource_type = "jira_issue"`, `external_id = "PROJ-123"`, `url = ".../browse/PROJ-123"`. | Tái dùng nguyên trạng; cũng là cơ sở để resolve **parent issue** ở chiến lược C. |

**Cấu trúc `integration.config` (JSON) cho Jira** — mô tả các khoá dữ liệu:

| Khoá | Kiểu | Ý nghĩa |
|---|---|---|
| `siteUrl` | string | VD `https://ossworks.atlassian.net` |
| `jiraProjectKey` | string | VD `PROJ` — project Jira đích |
| `defaultIssueType` | string | Loại issue khi tạo mới ở chiến lược **Flat** (VD `Task`) |
| `createIssueOnTaskCreated` | boolean | Bật tạo issue tự động khi task mới chưa có link |
| `statusMapping` | object | Map *column slug Kaneo* → *tên status Jira* (để tìm transition) |
| `priorityMapping` | object | Map priority Kaneo (`low/medium/high/...`) → tên priority Jira |
| `syncFields` | object | Cờ bật/tắt từng nhóm: status/assignee/title/description/priority/comment |
| `hierarchyStrategy` | string | `"flat"` (A, MVP) \| `"leaf"` (B) \| `"tree"` (C) — chiến lược phân cấp, xem [§8](#8-chiến-lược-đồng-bộ-phân-cấp-epic--story--task--sub-task) |
| `issueTypeMapping` | object | Map `task.type` Kaneo → tên issue type Jira (dùng ở B/C). VD `{ "epic": "Epic", "story": "Story", "task": "Task", "subtask": "Sub-task" }` |
| `syncedTaskTypes` | string[] | Danh sách `task.type` được phép sync (dùng ở B để chọn lọc, VD `["task","subtask"]`) |

> Các khoá `hierarchyStrategy`, `issueTypeMapping`, `syncedTaskTypes` **chỉ là dữ liệu cấu hình bên trong `config` (JSON)** — KHÔNG thêm cột/bảng mới. MVP có thể bỏ trống (mặc định `"flat"`).

### 6.2. Bảng MỚI #1 — `jira_user_credential` (token + map user theo user)

| Cột | Kiểu | Ràng buộc / Ý nghĩa |
|---|---|---|
| `id` | text (CUID2) | PK |
| `user_id` | text | FK → `user.id`, cascade |
| `site_url` | text | Site Jira (hỗ trợ nhiều site/tương lai) |
| `jira_email` | text | Email Atlassian của user (Basic Auth username) |
| `api_token_encrypted` | text | **Token mã hoá** (định dạng `enc:v1:...`) |
| `jira_account_id` | text | **accountId của user trên Jira** (lấy từ `/myself`) → dùng để gán assignee + map user |
| `is_valid` | boolean | Đánh dấu token còn hợp lệ (cập nhật khi validate / khi gọi lỗi 401) |
| `last_validated_at` | timestamp | Lần kiểm tra token gần nhất |
| `created_at` / `updated_at` | timestamp | Chuẩn Kaneo |

**Ràng buộc**: unique `(user_id, site_url)`. Đây đồng thời là **bảng map "kaneo user id ↔ jira user id"** mà yêu cầu #2 nêu (qua `user_id` ↔ `jira_account_id`).

### 6.3. Bảng MỚI #2 — `jira_sync_outbox` (hàng đợi đồng bộ)

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text (CUID2) | PK |
| `integration_id` | text | FK → `integration.id` (project nào) |
| `task_id` | text | FK → `task.id` |
| `actor_user_id` | text (nullable) | User gây ra thay đổi (= `event.userId`) → chọn token |
| `operation` | text | `create_issue` \| `transition` \| `update_field` \| `assign` \| `comment` |
| `payload` | jsonb | Snapshot dữ liệu cần đẩy (vd field mới, target status, comment body, type/parent ở B/C...) |
| `dedupe_key` | text | Khoá gộp/chống trùng (vd `taskId:operation:field`) |
| `status` | text | `pending` \| `processing` \| `done` \| `failed` \| `dead` \| `waiting_parent` (B/C) |
| `attempts` | integer | Số lần đã thử |
| `max_attempts` | integer | Ngưỡng chuyển dead-letter (vd 6) |
| `next_retry_at` | timestamp | Thời điểm được phép thử lại (backoff) |
| `last_error` | text | Thông điệp lỗi gần nhất |
| `locked_by` / `locked_at` | text / timestamp | Cho phép nhiều Worker chạy song song an toàn |
| `created_at` / `updated_at` | timestamp | Chuẩn Kaneo |

**Index**: theo `(status, next_retry_at)` để Worker poll nhanh; theo `task_id` để xử lý tuần tự per-task; theo `dedupe_key` để gộp.

> Trạng thái `waiting_parent` chỉ dùng từ chiến lược **B/C** (chờ issue cha được tạo trước). MVP **Flat** không dùng — xem [§8.4](#84-thứ-tự-tạo-ordering-cho-bc).

### 6.4. Bảng MỚI #3 (tùy chọn) — `jira_dead_letter` *hoặc* dùng chính `status = "dead"`
Có thể **không cần bảng riêng**: dùng `jira_sync_outbox.status = "dead"` làm dead-letter, kèm `last_error`. Giữ một bảng giúp đơn giản vận hành. (Quyết định: dùng cờ `status`, không tách bảng — xem [§17](#17-rủi-ro--câu-hỏi-mở).)

### 6.5. Sơ đồ quan hệ (ERD rút gọn)

```mermaid
erDiagram
  project ||--o| integration : "type=jira (1 cấu hình)"
  integration ||--o{ external_link : "issue đã link"
  task ||--o{ external_link : "task ↔ issue"
  task ||--o{ jira_sync_outbox : "ý định đồng bộ"
  integration ||--o{ jira_sync_outbox : "thuộc project"
  user ||--o{ jira_user_credential : "token + accountId"
  user ||--o{ jira_sync_outbox : "actor (người thao tác)"
  user ||--o{ jira_lookup_request : "yêu cầu lookup"
  jira_user_credential ||--o{ jira_lookup_request : "credential dùng để gọi Jira"
  task ||--o{ task : "parentId (cây phân cấp)"
```

### 6.6. Bảng MỚI #4 — `jira_lookup_request` (lookup tương tác)

Hàng đợi tạm cho dropdown chọn project / issue type ([§5.4](#54-lookup-tương-tác-dropdown-chọn-project--issue-type--async-pull)). **Ngắn hạn, không phải dữ liệu bền** — bị prune theo TTL.

| Cột | Kiểu | Mô tả |
|---|---|---|
| `id` | text (PK, CUID2) | Định danh request, trả về cho browser để poll |
| `user_id` | text → `user` (cascade) | Người yêu cầu; `GET /jira/lookups/:id` scope theo cột này |
| `credential_id` | text → `jira_user_credential` (cascade) | Credential Worker dùng để gọi Jira |
| `type` | text | `projects` \| `issue_types` |
| `project_key` | text (nullable) | Chỉ set cho `issue_types` |
| `status` | text | `pending` \| `processing` \| `done` \| `error` |
| `result` | jsonb (nullable) | Kết quả Worker ghi về (mảng project / issue type) |
| `error` | text (nullable) | Thông điệp lỗi nếu `status=error` |
| `locked_by` / `locked_at` | text / timestamp | Claim an toàn nhiều Worker (SKIP LOCKED) |
| `created_at` / `updated_at` | timestamp | Chuẩn Kaneo; `created_at` dùng cho TTL prune |

**Index**: `(status, created_at)` để Worker claim nhanh theo FIFO; `(user_id)` để truy vấn theo người dùng.

> Khác với `jira_sync_outbox` (bền, có retry/dead-letter), bảng này là **request–reply tạm**: không retry, hết hạn thì prune. Migration: `apps/api/drizzle/0037_amused_squirrel_girl.sql`.

---

## 7. Bản đồ ánh xạ field Kaneo → Jira

| Thay đổi Kaneo | Domain event nguồn | Operation outbox | Jira API đích | Lưu ý dữ liệu |
|---|---|---|---|---|
| Create task | `task.created` | `create_issue` | Create issue | Cần `jiraProjectKey`; loại issue & quan hệ cha–con phụ thuộc **chiến lược phân cấp** ([§8](#8-chiến-lược-đồng-bộ-phân-cấp-epic--story--task--sub-task)); sau khi tạo → ghi `external_link` |
| Change status / cột | `task.status_changed` | `transition` | Lấy danh sách transition rồi thực hiện transition tương ứng | Jira đổi status bằng **transition**, không set trực tiếp; dùng `statusMapping` |
| Change assignee | `task.assignee_changed` | `assign` | Assign assignee theo `accountId` | accountId lấy từ `jira_user_credential` của **người được giao**; chưa map → set null/bỏ qua + cảnh báo |
| Change title | `task.title_changed` | `update_field` (summary) | Update field `summary` | Thẳng (plain text) |
| Change description | `task.description_changed` | `update_field` (description) | Update field `description` | **Convert to ADF** |
| Change priority | `task.priority_changed` | `update_field` (priority) | Update field `priority` | Dùng `priorityMapping`; project Jira tắt priority → bỏ qua mềm (đánh dấu item done + ghi chú kiểu “priority không sync được vì project Jira không hỗ trợ field này”.) |
| Add comment | `task.comment_created` | `comment` | Add comment | Body **ADF** |

> **Khoảng trống cần lấp**: trong 7 sự kiện trên, `task.assignee_changed` hiện **chưa được nối** tới tầng plugin (chỉ phục vụ activity/realtime). Giải pháp: bổ sung một điểm nối assignee ở tầng plugin/registry (đồng nhất với 5 sự kiện còn lại đã có sẵn). Đây là thay đổi nhỏ ở **hành vi** (không phải dữ liệu) và được nêu để team API nắm.

> Việc **một thay đổi có sinh issue/operation hay không** còn phụ thuộc `task.type` và `hierarchyStrategy` — xem [§8](#8-chiến-lược-đồng-bộ-phân-cấp-epic--story--task--sub-task).

---

## 8. Chiến lược đồng bộ phân cấp (Epic → Story → Task → Sub-task)

> Mục này trả lời câu hỏi: *khi Kaneo có cây Epic → Story → Task → Sub-task thì đồng bộ sang Jira bao nhiêu issue, loại gì, có giữ quan hệ cha–con không?* Đây là phần **bổ sung dữ liệu cấu hình** (`hierarchyStrategy`, `issueTypeMapping`, `syncedTaskTypes` trong `integration.config`) và **logic chọn operation** khi `task.created`, không thêm bảng mới.

### 8.1. Vấn đề phân cấp

Kaneo và Jira đều có cây nhưng quy tắc khác nhau:

```mermaid
flowchart TD
  subgraph Kaneo["Cây Kaneo (type + parentId)"]
    E1["Epic"] --> S1["Story"]
    S1 --> T1["Task / Bug / CR / UAT"]
    T1 --> SUB1["Sub-task"]
  end
  subgraph JiraT["Cây Jira"]
    E2["Epic"] --> S2["Story"]
    S2 --> T2["Task"]
    T2 --> SUB2["Sub-task"]
  end
  Kaneo -.->|"cần ánh xạ"| JiraT
```

Ràng buộc Kaneo (đã có trong code, `validate-task-fields.ts`):

| Kaneo type | Parent hợp lệ |
|---|---|
| `epic` | (không có parent) |
| `story` | `epic` |
| `task` / `bug` / `change_request` / `uat_bug` | `story` hoặc `epic` |
| `subtask` | `task` / `bug` / `change_request` / `uat_bug` / `subtask` |

Đặc thù Jira: **Sub-task bắt buộc có parent là issue thường** (Task/Story); **Epic/Story link qua parent hoặc Epic Link**; project team-managed và company-managed có tập issue type khác nhau.

### 8.2. Ba chiến lược (theo lộ trình A → B → C)

| Chiến lược | `hierarchyStrategy` | Mô tả | Issue tạo trên Jira | Giữ quan hệ cha–con? | Độ phức tạp |
|---|---|---|---|---|---|
| **A — Flat** (MVP) | `"flat"` | Mọi task được sync tạo issue **phẳng**, cùng `defaultIssueType` | N issue rời, cùng 1 loại | **Không** | Thấp |
| **B — Leaf / Selective** | `"leaf"` | Chỉ sync các `task.type` trong `syncedTaskTypes` (vd chỉ `task` + `subtask`); map loại qua `issueTypeMapping`; bỏ qua hoặc giữ nội bộ các cấp khác | Ít issue hơn, đúng loại theo map | **Một phần** (chỉ giữa các node được sync) | Trung bình |
| **C — Full tree** | `"tree"` | Sync **toàn bộ** cây, đúng issue type + đặt **parent/Epic Link** theo cây Kaneo | Đầy đủ Epic/Story/Task/Sub-task | **Có** (đầy đủ) | Cao |

#### A — Flat (MVP)
- Mỗi `task.created` (nếu được phép) → `create_issue` với `defaultIssueType` (vd `Task`).
- Không đọc `parentId`, không set parent/Epic Link.
- Kết quả: `GLE-1, GLE-2, GLE-3, GLE-4` cùng loại Task, không liên kết.
- **Ưu**: đơn giản nhất, ít gọi API, ít phụ thuộc workflow/issue type của Jira → delivery nhanh.
- **Nhược**: Jira không phản ánh cấu trúc Epic/Story/Sub-task.

#### B — Leaf / Selective
- `syncedTaskTypes` quyết định **loại nào được tạo issue** (vd chỉ `task`, `subtask`).
- `issueTypeMapping` map loại Kaneo → loại Jira cho các node được sync.
- Các cấp không sync (vd `epic`, `story`) **giữ trên Kaneo**, hoặc gắn nhãn/label tham chiếu — không tạo issue.
- **Ưu**: Jira gọn, tập trung vào việc thực thi; phù hợp team đã quản lý Epic/Story sẵn trên Jira.
- **Nhược**: vẫn chưa giữ cây đầy đủ; cần xử lý quan hệ giữa các node được sync (nếu parent không sync thì leaf không có parent trên Jira).

#### C — Full tree
- Map **mọi** `task.type` qua `issueTypeMapping`; tạo issue cho từng node.
- Khi tạo node con → resolve `external_link` của node cha → set `parent` (Sub-task) hoặc Epic Link/parent (Story/Task) trên Jira.
- **Ưu**: phản chiếu trung thực cây Kaneo sang Jira.
- **Nhược**: phụ thuộc mạnh vào cấu hình issue type & workflow Jira; cần **ordering parent-first** ([§8.4](#84-thứ-tự-tạo-ordering-cho-bc)); nhiều edge case (Jira thiếu loại Epic/Sub-task, company vs team-managed).

### 8.3. Dữ liệu cấu hình bổ sung (trong `integration.config`)

```json
{
  "hierarchyStrategy": "flat",
  "defaultIssueType": "Task",
  "issueTypeMapping": {
    "epic": "Epic",
    "story": "Story",
    "task": "Task",
    "bug": "Bug",
    "change_request": "Task",
    "uat_bug": "Bug",
    "subtask": "Sub-task"
  },
  "syncedTaskTypes": ["task", "bug", "subtask"]
}
```

| Khoá | Dùng ở chiến lược | Vai trò |
|---|---|---|
| `defaultIssueType` | A | Loại issue chung khi tạo phẳng |
| `hierarchyStrategy` | A/B/C | Chọn chiến lược (`flat`/`leaf`/`tree`) |
| `syncedTaskTypes` | B | Lọc loại task được phép tạo issue |
| `issueTypeMapping` | B/C | Map loại Kaneo → loại Jira |

### 8.4. Thứ tự tạo (Ordering) cho B/C

Ở B/C, node con cần issue cha tồn tại trước khi set parent. Bổ sung trạng thái `waiting_parent` cho outbox:

```mermaid
flowchart TD
  T["task.created cho node con"] --> P{"Parent có external_link chưa?"}
  P -- "Có" --> C["create_issue + set parent<br/>status=pending"]
  P -- "Chưa" --> W["status=waiting_parent"]
  W --> R{"Worker thấy parent đã done"}
  R -- "Có" --> C
  R -- "Chưa" --> W
  C --> D["Worker tạo issue → ghi external_link"]
```

- Worker xử lý theo cây: tạo Epic → Story → Task → Sub-task.
- Nếu parent mãi không tạo được (parent lỗi → dead) → con cũng chuyển `dead` + cảnh báo (tránh treo vô hạn).
- MVP **Flat (A)** không cần cơ chế này vì không có quan hệ cha–con.

### 8.5. Bảng so sánh & quyết định lộ trình

| Tiêu chí | A — Flat (MVP) | B — Leaf/Selective | C — Full tree |
|---|---|---|---|
| Số issue tạo | Mọi task được sync | Chỉ loại trong `syncedTaskTypes` | Mọi node trong cây |
| Loại issue | 1 loại (`defaultIssueType`) | Theo `issueTypeMapping` | Theo `issueTypeMapping` |
| Quan hệ cha–con Jira | Không | Một phần | Đầy đủ |
| Cần ordering parent-first | Không | Có (nếu giữ quan hệ) | Có |
| Phụ thuộc issue type Jira | Thấp | Trung bình | Cao |
| Rủi ro edge case | Thấp | Trung bình | Cao |
| Giai đoạn | **MVP** | Kế tiếp | Cuối |

> **Quyết định**: triển khai theo thứ tự **A → B → C**. Mỗi bước nâng cấp **không phá** dữ liệu đã sync (issue cũ giữ nguyên; chỉ thay đổi cách tạo mới và bổ sung quan hệ). Lộ trình chi tiết ở [§16](#16-lộ-trình-triển-khai-rollout).

### 8.6. Tác động tới các phần khác
- **Field mapping ([§7](#7-bản-đồ-ánh-xạ-field-kaneo--jira))**: status/title/comment... vẫn sync trên **từng issue đã có `external_link`**, độc lập chiến lược. Chiến lược chỉ ảnh hưởng bước **`create_issue`**.
- **Outbox ([§6.3](#63-bảng-mới-2--jira_sync_outbox-hàng-đợi-đồng-bộ))**: thêm trạng thái `waiting_parent` (B/C); `payload` của `create_issue` mang thêm `type` + `parentTaskId`.
- **Edge case ([§14](#14-ma-trận-edge-case))**: bổ sung các tình huống thiếu issue type, sub-task không parent, parent dead.

---

## 9. Luồng dữ liệu (Data Flow)

### 9.1. Cấu hình token cá nhân (user setup)

```mermaid
sequenceDiagram
  actor U as User
  participant Web as Kaneo Web
  participant API as Kaneo API
  participant W as Worker (VPN)
  participant J as Jira

  U->>Web: Nhập email + API token (màn hình Account Settings)
  Web->>API: Lưu credential
  API->>API: Mã hoá token (AES-256-GCM)
  Note over API,W: Việc validate cần gọi Jira → phải qua VPN
  API->>API: Ghi outbox op=validate_credential
  W->>API: Poll outbox
  W->>J: GET /myself (Basic Auth: email:token)
  J-->>W: accountId, displayName
  W->>API: Lưu jira_account_id, is_valid=true
  Note over Web: Web hiển thị "Đã kết nối: <displayName>"
```

> Vì validate token cũng cần chạm Jira (qua VPN), việc validate cũng đi qua Worker (một loại operation đặc biệt). Token gốc **không bao giờ** rời khỏi tầng server và không trả về client.

### 9.2. Bật "Sync to Jira" cho project + link issue

```mermaid
sequenceDiagram
  actor Admin
  participant Web
  participant API
  Admin->>Web: Bật toggle + nhập jiraProjectKey, statusMapping, hierarchyStrategy...
  Web->>API: Upsert integration(type=jira, is_active=true, config)
  API-->>Web: OK
  Admin->>Web: (tuỳ chọn) Link task ↔ issue có sẵn (dán PROJ-123)
  Web->>API: Ghi outbox op=link_validate (kiểm tra issue tồn tại)
  Note over API: Worker xác minh issue rồi tạo external_link
```

### 9.3. Đồng bộ một thay đổi (ví dụ đổi status) — luồng chính

```mermaid
sequenceDiagram
  actor U as User
  participant API as Kaneo API (+plugin jira)
  participant DB as PostgreSQL (outbox)
  participant W as Worker (VPN)
  participant J as Jira

  U->>API: PATCH task status
  API->>DB: (transaction) cập nhật task + ghi outbox(pending)
  API-->>U: 200 OK (không chờ Jira)
  loop Worker poll
    W->>DB: Lấy 1 nhóm pending theo task (FIFO, khoá per-task)
    W->>DB: đánh dấu processing (lock)
    W->>J: Tìm external_link → GET transitions → POST transition (token user)
    alt Thành công
      J-->>W: 204
      W->>DB: status=done
    else Lỗi tạm thời (429/5xx/timeout/VPN)
      W->>DB: attempts++, next_retry_at=backoff, status=pending
    else Lỗi vĩnh viễn (404 issue xoá / 403 hết quyền)
      W->>DB: status=dead, last_error=...
      W->>Slack: cảnh báo dead-letter
    end
  end
```

### 9.4. Chọn token theo user (yêu cầu #3 — không fallback)

```mermaid
flowchart TD
  A["Outbox item có actor_user_id"] --> B{"actor_user_id có giá trị?"}
  B -- "Không" --> F["status=dead<br/>Slack: thiếu actor"]
  B -- "Có" --> C{"User có jira_user_credential<br/>is_valid=true cho site?"}
  C -- "Có" --> D["Giải mã token user → gọi Jira"]
  C -- "Không" --> F["status=dead<br/>Slack: thiếu credential Jira"]
  D --> G["Jira OK → done"]
  F --> H["Không gọi Jira"]
```

> **Không fallback**: Worker **không** dùng credential mặc định của project hay bất kỳ tài khoản Jira chung nào thay cho user. Thiếu/không hợp lệ credential được xử lý như **lỗi vĩnh viễn** (chuyển `dead` ngay, không retry backoff) và bắn Slack — cùng nhóm xử lý với các dead-letter khác ([§11.3](#113-retry--backoff), [§13.2](#132-cảnh-báo)).

### 9.5. Vòng đời một outbox item

```mermaid
stateDiagram-v2
  [*] --> pending: API ghi ý định
  pending --> processing: Worker khoá
  waiting_parent --> pending: parent đã done (B/C)
  pending --> waiting_parent: chờ issue cha (B/C)
  processing --> done: Jira OK
  processing --> pending: lỗi tạm thời (backoff)
  processing --> dead: lỗi vĩnh viễn / hết max_attempts
  dead --> pending: vận hành requeue thủ công
  done --> [*]
```

### 9.6. Tạo issue khi task mới (origin = "both" + chiến lược phân cấp)

```mermaid
flowchart TD
  T["task.created"] --> X{"Đã có external_link?"}
  X -- "Có" --> S["Bỏ qua tạo, chờ các sync field khác"]
  X -- "Không" --> Y{"config.createIssueOnTaskCreated?"}
  Y -- "Không" --> S
  Y -- "Có" --> H{"hierarchyStrategy?"}
  H -- "flat" --> Z1["outbox create_issue<br/>loại = defaultIssueType"]
  H -- "leaf" --> Q{"type thuộc syncedTaskTypes?"}
  Q -- "Không" --> S
  Q -- "Có" --> Z2["outbox create_issue<br/>loại theo issueTypeMapping"]
  H -- "tree" --> Z3["outbox create_issue<br/>loại + parent theo cây<br/>chờ parent nếu cần"]
  Z1 --> W["Worker tạo issue → lưu external_link"]
  Z2 --> W
  Z3 --> W
```

---

## 10. Topology triển khai & VPN

### 10.1. Bố trí thành phần

| Thành phần | Vị trí | Kết nối cần có |
|---|---|---|
| Kaneo API | EC2 | Tới PostgreSQL |
| PostgreSQL (gồm outbox) | EC2 | **Chỉ API** truy cập (Worker không còn cần) |
| **Jira Sync Worker** | **Trong VPN** | Tới **Kaneo API qua HTTPS** (`/api/jira/sync`) **và** tới `*.atlassian.net` |
| Slack | Internet/Webhook | Worker gọi được (hoặc qua proxy) |

### 10.2. Đặc điểm Worker
- Tiến trình độc lập (process/container riêng), **không phục vụ HTTP** — chỉ poll outbox **qua API `/jira/sync`** theo chu kỳ ngắn (mặc định 2s, env `JIRA_WORKER_POLL_INTERVAL_MS`).
- **DB-less**: Worker không kết nối PostgreSQL, không giữ schema/migration, không cần driver `pg`/`drizzle`.
- **Stateless**: trạng thái nằm ở outbox (do API quản lý); có thể chạy 1..N instance. Logic claim nguyên tử + khoá per-task chạy trong API nên không hai worker xử lý trùng một task.
- Cấu hình qua biến môi trường: `JIRA_WORKER_API_URL` (base URL gồm `/api`), `JIRA_WORKER_SERVICE_TOKEN` (xác thực với API), `JIRA_WORKER_ID`, `JIRA_WORKER_POLL_INTERVAL_MS`, URL Slack cảnh báo. **Không còn** cần `DATABASE_URL` hay khoá mã hoá secret.

### 10.3. Điều kiện tiên quyết hạ tầng
- Worker trong VPN **phải truy cập được Kaneo API qua HTTPS** (cổng 443/HTTP nội bộ) — **không cần** route tới PostgreSQL nữa (đơn giản hoá firewall, gỡ câu hỏi mở Q1).
- Worker truy cập được `*.atlassian.net` qua VPN.
- Hướng kết nối đều là **outbound từ VPN** (Worker → API, Worker → Jira); **không** cần mở inbound vào VPN.
- API và Worker chia sẻ cùng `JIRA_WORKER_SERVICE_TOKEN`. Kết nối Worker→API nên bật TLS (token Jira giải mã đi qua kênh này).
- Có cơ chế giám sát/khởi động lại Worker (systemd/k8s/supervisor).

### 10.4. Vì sao không đặt cả API trong VPN / không dùng proxy
- Đặt cả API trong VPN: mở rộng bề mặt mạng không cần thiết và ràng buộc toàn bộ traffic Kaneo.
- Proxy egress: vẫn phải tự xây retry/dead-letter; không giải quyết thứ tự per-task khi nhiều instance.
- (Chi tiết so sánh ở [§15](#15-phương-án-thay-thế-đã-cân-nhắc).)

> **Lưu ý bảo mật (v1.1):** vì Worker resolve token Jira qua `GET /jira/sync/credentials/:id` (token đã giải mã), kênh Worker→API **phải dùng TLS** và service token phải được bảo vệ như secret. Bù lại, **khoá mã hoá không còn rời khỏi API** và Postgres không bị phơi ra VPN — xem [§12](#12-bảo-mật--quyền-riêng-tư).

---

## 11. Độ tin cậy: thứ tự, retry, idempotency

### 11.1. Thứ tự (Ordering)
- Một lần cập nhật task có thể sinh **nhiều** event → nhiều outbox item cho cùng issue.
- Worker xử lý **tuần tự theo `task_id`** (sắp theo `created_at`), khoá per-task để không đảo thứ tự (vd transition phải sau create_issue).
- Ở chiến lược **B/C**, thêm ràng buộc **parent-first** qua trạng thái `waiting_parent` ([§8.4](#84-thứ-tự-tạo-ordering-cho-bc)).

### 11.2. Gộp (Coalescing)
- `dedupe_key` cho phép gộp các thao tác trùng loại còn pending (vd đổi title 3 lần liên tiếp → chỉ đẩy giá trị mới nhất). Giảm tải Jira và tối ưu trải nghiệm, tránh cập nhật dư thừa (issue Jira không còn nhảy qua "Fix bug" → "Fix login bug" → "Fix OAuth login bug" mà chỉ nhận giá trị cuối).

### 11.3. Retry & backoff
- Phân loại lỗi:
  - **Tạm thời**: timeout, mất VPN, `429 Too Many Requests`, `5xx` → retry với **exponential backoff** (vd 1m, 5m, 15m, 1h...), tối đa `max_attempts`.
  - **Vĩnh viễn**: `404` (issue đã xoá), `403` (hết quyền), `400` (transition không hợp lệ từ trạng thái hiện tại), **thiếu `actor_user_id`**, **thiếu/không hợp lệ token Jira của user** (`is_valid=false` hoặc không có bản ghi credential) → chuyển **dead** ngay, không retry vô ích, **Slack** nếu là lỗi credential/actor.
- `429` nên tôn trọng header `Retry-After` của Jira.
- **(v1.1)** Quyết định "retry vs dead khi hết `max_attempts`" và việc tăng `attempts`/đặt `next_retry_at` nằm **trong API** (`POST /jira/sync/items/:id/retry`); Worker chỉ báo lỗi + delay gợi ý. Phân loại tạm thời/vĩnh viễn (trả `retry`/`dead`) vẫn ở handler Worker.

### 11.4. Idempotency
- `create_issue`: kiểm tra `external_link` tồn tại trước khi tạo (chống tạo trùng nếu retry sau khi đã tạo nhưng chưa kịp ghi link). Cân nhắc thêm khoá idempotency tạm.
- `comment`: dùng khoá chống trùng (vd lưu external id của comment đã tạo) để retry không tạo comment lặp.
- Các `update_field`/`transition` vốn idempotent về kết quả cuối (đặt giá trị / chuyển tới trạng thái đích).

### 11.5. Retry không gây trùng lặp: mỗi thay đổi trên Kaneo chỉ tác động Jira một lần
Outbox ghi cùng transaction nghiệp vụ ⇒ không mất sự kiện. Worker có thể chạy lại ⇒ cần idempotent (mục 11.4). Đây là tiêu chuẩn thực tế của pipeline đồng bộ.

---

## 12. Bảo mật & quyền riêng tư

| Hạng mục | Thiết kế |
|---|---|
| Lưu token | **Mã hoá AES-256-GCM** (tái dùng cơ chế `enc:v1:` sẵn có); khoá (`NOTIFICATION_SECRET_ENCRYPTION_KEY`) **chỉ nằm ở API** (v1.1). API decrypt và trả token cho Worker qua `/jira/sync/credentials/:id`. |
| Lộ token ra client | **Không**. API credential trả cho UI chỉ có trạng thái "đã kết nối / chưa" + tên hiển thị, **không** trả token gốc. Token giải mã chỉ đi tới Worker qua API nội bộ (`/jira/sync`, service token + TLS bắt buộc). |
| Worker ↔ API | Worker xác thực bằng `JIRA_WORKER_SERVICE_TOKEN` (so sánh hằng-thời-gian phía API). Worker **không** truy cập PostgreSQL, **không** giữ khoá mã hoá. |
| Phân quyền cấu hình project | Chỉ Admin/owner project được bật sync & cấu hình mapping (site, project key, status/priority...). **Không** lưu token Jira dùng chung để thay thế user khi đồng bộ. |
| Phân quyền token cá nhân | User chỉ quản lý token của chính mình. |
| Quyền truy cập Jira | Tôn trọng quyền của account: nếu token user không đủ quyền với issue → thao tác fail → dead-letter (không leo thang quyền, không dùng credential khác). |
| Audit | `actor_user_id`, `last_error` trong outbox phục vụ truy vết; Slack ghi rõ user thiếu credential khi áp dụng. |
| Phạm vi mạng | Chỉ Worker chạm Jira; API không cần ra ngoài VPN. |
| Dữ liệu trong cảnh báo Slack | Chỉ chứa định danh tối thiểu (task, issue key, loại lỗi) — **không** kèm token/nội dung nhạy cảm. |

---

## 13. Observability & vận hành

### 13.1. Metrics nên có
- Số outbox theo trạng thái (`pending/processing/done/dead/waiting_parent`).
- Độ trễ đồng bộ (thời gian từ `created_at` → `done`).
- Tỷ lệ lỗi theo loại (429 / 5xx / 404 / 403 / `missing_credential`).
- "Tuổi" của item pending lâu nhất (phát hiện Worker chết / VPN rớt).

### 13.2. Cảnh báo
- **Slack (yêu cầu #5)**: bắn khi một item chuyển `dead`, kèm: project, task, issue key, operation, lý do, link tới task Kaneo. Với lỗi **thiếu credential**: thêm `actor_user_id` / tên user Kaneo và gợi ý "Cấu hình Jira trong Account Settings".
- Cảnh báo vận hành (khác kênh): khi `pending` tồn đọng vượt ngưỡng thời gian (nghi Worker/VPN sự cố), khi tỷ lệ `dead` tăng đột biến.

### 13.3. Công cụ vận hành
- Bảng/trang nội bộ liệt kê dead-letter, cho phép **requeue** thủ công (chuyển `dead → pending`) sau khi xử lý nguyên nhân.
- Khả năng tạm dừng sync theo project (set `is_active=false`) khi cần.

---

## 14. Ma trận edge case

| # | Tình huống | Hành vi hệ thống |
|---|---|---|
| E1 | Issue Jira đã bị xoá khi user đổi status | Gọi 404 → `dead` + Slack |
| E2 | User chưa có token / `is_valid=false` / không có `actor_user_id` | **Không gọi Jira** → `dead` ngay + Slack "thiếu credential Jira" (hoặc "thiếu actor"); không fallback credential project |
| E3 | Token user hết hạn / 401 khi gọi Jira | Đánh dấu `is_valid=false`, item **dead** + Slack nhắc user cấu hình lại token (401 sau khi đã có credential = lỗi vĩnh viễn cho item đó) |
| E4 | Transition không hợp lệ từ trạng thái hiện tại của issue | `400` → `dead` + Slack (gợi ý kiểm tra `statusMapping`/workflow Jira) |
| E5 | Project Jira tắt field priority | Bỏ qua mềm operation priority (đánh dấu done + ghi chú), không coi là lỗi |
| E6 | Assignee chưa map accountId | Gán null / bỏ qua assign + cảnh báo nhẹ (không dead) |
| E7 | Mất VPN / Worker chết | Item ở `pending`, tự xử lý lại khi phục hồi; cảnh báo nếu tồn đọng lâu |
| E8 | Jira rate limit 429 | Backoff theo `Retry-After`, không dead |
| E9 | Task chưa link issue mà chỉ đổi field | Nếu `createIssueOnTaskCreated` bật → ưu tiên tạo issue trước; nếu không → bỏ qua field sync + ghi chú |
| E10 | Nhiều thay đổi nhanh trên cùng field | Coalesce theo `dedupe_key`, đẩy giá trị mới nhất |
| E11 | Nhiều Worker chạy song song | Khoá per-task (`locked_by/locked_at`) tránh xử lý trùng |
| E12 | Task bị xoá ở Kaneo sau khi đã enqueue | Worker kiểm tra task tồn tại trước khi gọi; nếu mất → huỷ item (done/cancel) |
| E13 | Sync bị tắt giữa chừng (is_active=false) | Worker bỏ qua/huỷ item thuộc integration đã tắt |
| E14 | (B/C) Project Jira thiếu issue type trong `issueTypeMapping` (vd không có Sub-task) | `create_issue` lỗi → `dead` + Slack (gợi ý sửa `issueTypeMapping` hoặc bật loại trên Jira) |
| E15 | (B/C) Node con cần parent nhưng parent chưa/không tạo được | `waiting_parent`; nếu parent `dead` → con cũng `dead` + Slack (tránh treo) |
| E16 | (B) Task được sync nhưng parent (story/epic) không nằm trong `syncedTaskTypes` | Tạo issue **không** parent (leaf rời) + ghi chú; không coi là lỗi |
| E17 | Đổi `hierarchyStrategy` sau khi đã sync | Issue cũ giữ nguyên; chiến lược mới chỉ áp dụng cho task/issue tạo từ thời điểm đổi |

---

## 15. Phương án thay thế đã cân nhắc

| Phương án | Mô tả | Ưu | Nhược | Kết luận |
|---|---|---|---|---|
| **A. API trong VPN, gọi inline** | Plugin gọi Jira trực tiếp như GitHub | Ít code nhất | Bắt cả Kaneo vào VPN; tự xây retry; kém khi nhiều instance | Loại |
| **B. Outbox + Worker trong VPN** | Tách ghi/gọi, Worker đặt trong VPN | Bền vững, retry/dead-letter sẵn, thứ tự per-task, phạm vi mạng hẹp | Thêm 1 tiến trình + 1 bảng | **CHỌN** |
| **C. Egress proxy nội bộ** | API set proxy ra Jira | Ít sửa code | Vẫn phải tự xây retry/dead-letter; không giải quyết ordering đa instance | Loại |
| **D. Message broker (Redis/SQS) + Worker** | Hàng đợi qua broker | Scale tốt nhất | Thêm hạ tầng broker; phức tạp hơn B mà lợi ích chưa cần | Để dành nâng cấp |
| **E. Service account fallback** | Khi user thiếu token → dùng token chung của project | Vẫn đồng bộ được khi user chưa setup | Jira hiển thị sai người; che giấu thiếu credential; trái yêu cầu audit | **Loại** |

> **Tại sao chọn B**: B đạt đủ độ bền và đúng đắn (ordering, retry, dead-letter) **mà không thêm hạ tầng mới** — chỉ cần 1 bảng (đã có DB) và 1 tiến trình Worker. D chỉ đáng làm khi thông lượng rất lớn.

> Về **chiến lược phân cấp** (Flat/Leaf/Tree), so sánh và quyết định lộ trình A→B→C ở [§8.5](#85-bảng-so-sánh--quyết-định-lộ-trình).

---

## 16. Lộ trình triển khai (Rollout)

### 16.1. Các phase nền tảng & field sync

| Phase | Nội dung | Kết quả |
|---|---|---|
| **P0 — Nền tảng dữ liệu** | Bảng `jira_user_credential`, `jira_sync_outbox`; cấu hình `integration(type=jira)`; cơ chế mã hoá token; khung Worker (poll + lock) | Hạ tầng sẵn sàng, chưa gọi Jira |
| **P1 — Token & validate** | UI account settings nhập token; luồng validate qua Worker lấy `accountId`; map user | User kết nối được Jira |
| **P2 — Sync status (giá trị cao nhất, chiến lược A/Flat)** | `create_issue` (flat, `defaultIssueType`) + `transition`; `external_link`; dead-letter + Slack | Trạng thái đồng bộ end-to-end, phẳng |
| **P3 — Full field** | title, description (ADF), priority (mapping), comment | Đủ nhóm field |
| **P4 — Assignee** | Nối sự kiện assignee ở tầng plugin + map accountId | Assignee đồng bộ |
| **P5 — Link issue có sẵn / import + vận hành** | Link thủ công, trang dead-letter + requeue, metrics/alert | Hoàn thiện vận hành |

### 16.2. Các phase phân cấp (A → B → C)

| Phase | Chiến lược | Nội dung | Kết quả |
|---|---|---|---|
| **(đã có ở P2) — A. Flat** | `hierarchyStrategy="flat"` | Tạo issue phẳng, 1 loại `defaultIssueType`, không quan hệ cha–con | **MVP**: mọi task được sync → 1 issue Jira rời |
| **P6 — B. Leaf/Selective** | `hierarchyStrategy="leaf"` | `syncedTaskTypes` lọc loại; `issueTypeMapping` map loại; UI cấu hình | Chỉ sync loại được chọn (vd task/sub-task), đúng issue type |
| **P7 — C. Full tree** | `hierarchyStrategy="tree"` | Map mọi loại; set parent/Epic Link; trạng thái `waiting_parent` + ordering parent-first | Giữ đầy đủ cây Epic → Story → Task → Sub-task trên Jira |

> Nguyên tắc nâng cấp: **không phá dữ liệu cũ**. Khi chuyển A→B→C, issue đã tạo giữ nguyên; chiến lược mới chỉ áp dụng cho task/issue **tạo mới** từ thời điểm đổi (xem E17).

**Tiêu chí nghiệm thu tổng quát**: bật sync 1 project pilot → đổi status/assignee/title/description/priority/comment trên Kaneo → kiểm chứng phản chiếu đúng trên Jira **dưới đúng tên người thao tác** (user đã cấu hình token); user **chưa** cấu hình token thực hiện thay đổi → xác nhận **không** gọi Jira, item **dead-letter** + Slack; chủ động xoá 1 issue Jira rồi đổi status → xác nhận có cảnh báo Slack và item vào dead-letter. Với P6/P7: tạo cây Epic→Story→Task→Sub-task → kiểm chứng số issue, loại issue và quan hệ cha–con đúng theo chiến lược đã chọn.

---

## 17. Rủi ro & câu hỏi mở

| # | Vấn đề | Cần làm rõ |
|---|---|---|
| Q1 | **DB có nằm trong tầm với của Worker (VPN)?** | Xác nhận route Worker→PostgreSQL. Nếu DB ngoài VPN cần mở kết nối. |
| Q2 | Cách bắn Slack: dùng Slack plugin sẵn có hay webhook env riêng cho cảnh báo hệ thống? | Đề xuất webhook env riêng (tách khỏi thông báo nghiệp vụ). |
| Q3 | Map `statusMapping` cho mỗi project khác workflow Jira (Hiện trạng 1 task ở Kaneo đang ở todo có thể kéo sang done luôn, đối với jira thì workflow phải lần lượt todo -> inprogress -> done) | Cần UI cấu hình mapping + cảnh báo khi transition không khớp. |
| Q4 | Định danh user: dựa trên email khớp giữa Kaneo và Jira hay map thủ công? | Mặc định lấy `accountId` từ token cá nhân; assignee của người khác cần họ cũng đã cấu hình token (hoặc map thủ công). |
| Q5 | Backfill lịch sử khi mới bật sync | Mặc định **không** backfill (Non-goal N3); cân nhắc sau. |
| Q6 | Dead-letter: dùng cờ `status=dead` (không tách bảng) | Đề xuất: dùng cờ; chỉ tách bảng nếu khối lượng lớn. |
| Q7 | Chu kỳ poll vs Postgres `LISTEN/NOTIFY` | P0 dùng poll đơn giản; tối ưu sau bằng notify. |
| Q8 | Giới hạn rate Jira theo site | Theo dõi 429; cân nhắc throttle per-site trong Worker. |
| Q9 | (B/C) Issue type giữa các project Jira khác nhau (team vs company-managed) | Cần validate `issueTypeMapping` theo project khi cấu hình; cảnh báo nếu thiếu loại. |
| Q10 | (C) Đặt parent qua field `parent` hay Epic Link (`customfield_xxxxx` khác nhau theo site) | Cần dò field theo từng site/issue type trước khi bật C. |
| Q11 | Chọn chiến lược mặc định cho project mới | Đề xuất mặc định `"flat"` (MVP) cho đến khi team chốt B/C. |

---

## 18. Phụ lục: tham chiếu Jira REST API

| Mục đích | Phương thức & Endpoint | Ghi chú dữ liệu |
|---|---|---|
| Validate token / lấy accountId | `GET /rest/api/3/myself` | Trả `accountId`, `displayName`, `emailAddress` |
| Lấy thông tin project | `GET /rest/api/3/project/{key}` | Xác nhận `jiraProjectKey`, lấy issue types khả dụng |
| Liệt kê project | `GET /rest/api/3/project/search` | Hỗ trợ chọn project/cấu hình `issueTypeMapping` (B/C) |
| Lấy thông tin issue | `GET /rest/api/3/issue/{key}` | Kiểm tra tồn tại trước khi sync |
| Tạo issue | `POST /rest/api/3/issue` | Cần `project.key`, `issuetype`, `summary`; `description` ADF; `parent` cho Sub-task (C) |
| Lấy transitions khả dụng | `GET /rest/api/3/issue/{key}/transitions` | Tìm transition id tương ứng status đích |
| Thực hiện transition (đổi status) | `POST /rest/api/3/issue/{key}/transitions` | Body chứa `transition.id` |
| Cập nhật field (summary/description/priority/parent) | `PUT /rest/api/3/issue/{key}` | `description` & comment dùng **ADF**; Epic Link/parent (C) |
| Gán assignee | `PUT /rest/api/3/issue/{key}/assignee` | Body `{ "accountId": "..." }` |
| Thêm comment | `POST /rest/api/3/issue/{key}/comment` | Body ADF |

**Ví dụ Basic Auth :**

```bash
curl --request GET \
  --url "https://ossworks.atlassian.net/rest/api/3/myself" \
  --user "EMAIL:API_TOKEN" \
  --header "Accept: application/json"
```

---

> **Tóm tắt**: Thêm một *plugin Jira* dùng lại khung integration sẵn có; mọi thay đổi task được ghi vào *Outbox* trong DB và một *Worker đặt trong VPN* sẽ đẩy sang Jira dưới *đúng danh nghĩa người dùng* (token cá nhân bắt buộc — **không fallback** credential project), có *retry* và *cảnh báo Slack* khi thất bại (kể cả thiếu token user) — đồng bộ một chiều, bất đồng bộ, không làm chậm Kaneo, không bắt toàn hệ thống vào VPN, và **đồng bộ phân cấp theo lộ trình Flat → Leaf → Full tree**.
