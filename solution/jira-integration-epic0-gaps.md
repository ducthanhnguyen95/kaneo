# EPIC 0 — Các vấn đề còn thiếu / nợ kỹ thuật

> Ghi chú sau khi hoàn thành commit EPIC 0 (`feat: add Jira sync foundation and worker skeleton`).
> Mục đích: checklist fix trước production hoặc trong EPIC 1–2.
> Tham chiếu plan: [`jira-integration-implementation-plan.md`](./jira-integration-implementation-plan.md)

**Trạng thái EPIC 0:** nghiệm thu thủ công đã pass (outbox → worker claim → no-op → `done`; 2 worker không trùng).

> **Cập nhật sau EPIC 1:** crypto được giải quyết theo hướng *mỗi service tự đóng gói* (API dùng `notification-preferences/secrets.ts`; worker có bản local `apps/jira-worker/src/lib/secret.ts`), **byte-compatible** với `@kaneo/libs/crypto`. Lý do: `@kaneo/libs` là package TS source (web/Vite dùng được), nhưng API/worker bundle bằng esbuild `--packages=external` nên import workspace package sẽ không resolve lúc runtime, và môi trường hiện tại không link được workspace dep sạch. Vì vậy gap #2 và #4 đổi bản chất (xem ghi chú từng mục).

> **Cập nhật v1.1 (Worker DB-less):** Worker đã chuyển sang gọi API `/jira/sync` thay vì truy cập PostgreSQL trực tiếp. Hệ quả tới các gap dưới đây:
> - **Gap #4 (worker depend `@kaneo/libs`)** và **gap #2 (shared crypto cho worker)** → **không còn áp dụng cho worker**: worker **không** decrypt token nữa (API decrypt và trả qua `GET /jira/sync/credentials/:id`), nên `apps/jira-worker/src/lib/secret.ts` đã **bị xoá** và worker không cần khoá mã hoá. Khoá `NOTIFICATION_SECRET_ENCRYPTION_KEY` chỉ còn ở API. (Việc gom API về `@kaneo/libs/crypto` vẫn là cải thiện tuỳ chọn phía API.)
> - **Gap #1 (stale lock reclaim)** → trách nhiệm chuyển sang **API** (`claimNextOutboxItem` trong `apps/api/src/jira/sync-service.ts`), không còn ở worker. Vẫn **chưa implement** — cần reset item `processing` quá hạn về `pending` trong API trước khi deploy multi-instance. Chi tiết & DoD: [`jira-integration-todo-stale-lock-reclaim.md`](./jira-integration-todo-stale-lock-reclaim.md).
> - **Gap #3 (test worker tự động)** → nay là test cho API `/jira/sync` (claim/retry/dead) + client worker.

---

## Tóm tắt nhanh

| # | Vấn đề | Mức độ | Có trong plan epic sau? | Ưu tiên fix |
|---|--------|--------|-------------------------|-------------|
| 1 | Stale lock reclaim chưa implement | Production | ❌ Không | Cao — trước deploy multi-instance |
| 2 | API chưa dùng `@kaneo/libs/crypto` | Maintainability | ⚠️ Ngụ ý EPIC 1 | Trung bình — khi làm `API-CRED-1` |
| 3 | Không có test worker tự động | Regression | ⚠️ Cross-cutting / EPIC 2+ | Trung bình — trước EPIC 2 |
| 4 | Worker chưa depend `@kaneo/libs` | EPIC 1 blocker | — | Cao — khi worker cần decrypt token |
| 5 | Retry/backoff chỉ là placeholder | Chấp nhận EPIC 0 | ✅ EPIC 2 `WORKER-RETRY` | Thấp — đúng lộ trình |
| 6 | Plan doc lệch thực tế (DB-4 path) | Docs | — | Thấp — cập nhật khi rảnh |

---

## 1. Stale lock reclaim — chưa implement

### Hiện trạng

- Config đã có `lockTimeoutMs` (env `JIRA_WORKER_LOCK_TIMEOUT_MS`, mặc định 60s):

  `apps/jira-worker/src/config.ts` — dòng 26–28

- **`claimNext()` không dùng biến này.** Chỉ claim item `status = pending`.
- Item đang `processing` không bao giờ được reclaim.

### Hậu quả

Worker crash giữa chừng (kill -9, OOM, mất điện) **trước khi** set `done`/`dead`/`pending`:

```
pending → processing (locked_by, locked_at) → 💥 crash → kẹt vĩnh viễn processing
```

Graceful shutdown (SIGINT) **đã có** — worker chờ xong item rồi mới thoát. Chỉ thiếu phục hồi khi crash.

### Plan có cover không?

- **WORKER-1** (EPIC 0): poll + lock + graceful shutdown — **không** yêu cầu stale reclaim.
- **WORKER-RETRY** (EPIC 2): retry lỗi Jira — **khác** với reclaim lock treo.
- Solution gốc cũng **không** mô tả timeout reclaim.

### Gợi ý fix

Trong `claimNext()` (hoặc bước riêng trước poll), reset item `processing` nếu:

```sql
locked_at < now() - lockTimeoutMs
```

→ set lại `status = pending`, clear `locked_by`/`locked_at`, có thể tăng `attempts` hoặc ghi `last_error = 'stale lock reclaimed'`.

**Lưu ý:** Nếu handler thực sự chạy lâu hơn `lockTimeoutMs`, cần heartbeat gia hạn lock — EPIC 0 no-op không cần; EPIC 2+ gọi Jira có thể cần.

### DoD khi fix

- [ ] Item `processing` với `locked_at` quá cũ → worker khác claim lại được.
- [ ] Test tự động hoặc script tái hiện crash (xem mục 3).
- [ ] Document env `JIRA_WORKER_LOCK_TIMEOUT_MS` trong `ENVIRONMENT_SETUP.md` (nếu chưa có).

---

## 2. API chưa dùng shared crypto (`@kaneo/libs/crypto`)

### Hiện trạng

EPIC 0 tạo lib dùng chung:

- `packages/libs/src/crypto/secret.ts` — export `@kaneo/libs/crypto`
- Test: `packages/libs/src/crypto/secret.test.ts` ✅

API vẫn dùng bản **duplicate**, gắn Hono:

- `apps/api/src/notification-preferences/secrets.ts`
- Dùng bởi: `service.ts`, `delivery.ts`

Hai bản **cùng thuật toán** (`enc:v1:`, AES-256-GCM, SHA256 key) — tương thích round-trip. Comment trong `packages/libs` đã ghi rõ mục đích interoperable.

### Hậu quả

- Sửa format/key ở một nơi, dễ quên nơi kia → API encrypt, worker decrypt **lệch**.
- DB-4 plan ghi `notification-preferences/secrets.ts`; implementation đã lệch sang `packages/libs` nhưng API chưa migrate.

### Plan có cover không?

- **DB-4** / **API-CRED-1** (EPIC 1): yêu cầu mã hoá token — **không** có task refactor API sang shared lib.

### Gợi ý fix

1. Refactor `apps/api/src/notification-preferences/secrets.ts` → thin wrapper quanh `@kaneo/libs/crypto` (map `SecretEncryptionError` → `HTTPException` nếu cần).
2. Khi implement **API-CRED-1**, import trực tiếp `@kaneo/libs/crypto`, không copy thêm.
3. Cập nhật plan: DB-4 file chính = `packages/libs/src/crypto/secret.ts`.

### DoD khi fix

- [ ] Một implementation crypto duy nhất trong `packages/libs`.
- [ ] API notification-preferences vẫn hoạt động (existing encrypted values decrypt được).
- [ ] `pnpm test` pass (crypto tests + notification tests nếu có).

---

## 3. Không có test worker tự động

### Hiện trạng

| Loại test | Có? | Vị trí |
|-----------|-----|--------|
| Crypto round-trip | ✅ | `packages/libs/src/crypto/secret.test.ts` |
| Worker poll/claim/concurrency | ❌ | — |
| Worker graceful shutdown | ❌ | — |
| Stale lock reclaim | ❌ | (feature chưa có) |

- `apps/jira-worker/` **không có** file test, **không có** script `test` trong `package.json`.
- **Không có** vitest config cho jira-worker.
- Nghiệm thu EPIC 0: **thủ công** (insert SQL + chạy 2 terminal worker).

### Plan có cover không?

- §6 Cross-cutting: unit + integration + mock Jira — **ngang**, không gán epic.
- §7 DoD MVP: “Test unit/integration xanh” — cuối MVP, không EPIC 0.
- Không có task riêng cho poll/claim test.

### Gợi ý fix

Tối thiểu (integration, cần Postgres test DB — pattern giống `tests/api-integration/`):

1. Seed 1+ outbox item `pending`.
2. Gọi `claimNext()` / chạy 1 vòng worker.
3. Assert `status = done`, `locked_by = null`.

Nâng cao:

- 2 worker song song → mỗi item chỉ `processing` một lần.
- Crash simulation → reclaim (sau mục 1).

Có thể:

- Thêm `apps/jira-worker/vitest.config.ts` + `"test": "vitest run"`, hoặc
- Đặt test trong `tests/jira-worker-integration/` ở repo root.

### DoD khi fix

- [ ] CI (`pnpm test`) chạy ít nhất 1 test claim + mark done.
- [ ] Test concurrency (optional nhưng nên có).

---

## 4. Worker chưa depend `@kaneo/libs`

### Hiện trạng

`apps/jira-worker/package.json` dependencies: `dotenv-mono`, `drizzle-orm`, `pg` — **không có** `@kaneo/libs`.

Worker EPIC 0 chưa decrypt token (no-op handlers). EPIC 1 **WORKER-VAL** sẽ cần decrypt `api_token_encrypted`.

### Gợi ý fix (EPIC 1)

```json
"@kaneo/libs": "workspace:*"
```

Import `decryptSecret` từ `@kaneo/libs/crypto`; env `NOTIFICATION_SECRET_ENCRYPTION_KEY` (hoặc key Jira riêng nếu PRE-4 chốt khác).

### DoD

- [ ] Worker package depend `@kaneo/libs`.
- [ ] `pnpm build` / worker bundle resolve workspace package.

---

## 5. Retry/backoff — placeholder (chấp nhận được)

### Hiện trạng

`apps/jira-worker/src/worker.ts` — `scheduleRetryOrDead()`:

- Fixed delay = `pollIntervalMs`
- Không phân loại lỗi tạm thời/vĩnh viễn
- Không tôn trọng `Retry-After` (429)

Comment trong code đã ghi: full logic ở **EPIC 2 `WORKER-RETRY`**.

### Hành động

**Không cần fix trước EPIC 2.** Giữ nguyên cho đến khi có handler Jira thật.

---

## 6. Plan / doc lệch implementation

| Plan ghi | Thực tế EPIC 0 |
|----------|----------------|
| DB-4 → `notification-preferences/secrets.ts` | `packages/libs/src/crypto/secret.ts` |
| WORKER-1 DoD đủ cho production lock | Thiếu stale reclaim (mục 1) |
| Cross-cutting test worker | Chưa có (mục 3) |

### Hành động

Cập nhật `jira-integration-implementation-plan.md` và/hoặc `jira-integration-kaneo-vs-worker.md` khi fix xong các mục trên — **không blocking**.

---

## Thứ tự fix đề xuất

```mermaid
flowchart TD
  A[EPIC 0 done] --> B{Deploy worker sớm?}
  B -->|Có| C[1. Stale lock reclaim]
  B -->|Không| D[EPIC 1 API-CRED-1]
  C --> D
  D --> E[2. API + worker dùng @kaneo/libs/crypto]
  E --> F[4. Worker depend @kaneo/libs]
  F --> G[3. Test worker poll/claim]
  G --> H[EPIC 2 WORKER-RETRY]
```

1. **Stale lock reclaim** — nếu chạy ≥2 worker instance hoặc deploy staging/production.
2. **Shared crypto + worker dependency** — cùng lúc EPIC 1 (`API-CRED-1`, `WORKER-VAL`).
3. **Test worker** — trước hoặc song song EPIC 2 (khi logic phức tạp hơn).
4. **WORKER-RETRY** — đúng plan EPIC 2, không nhầm với mục 1.

---

## File liên quan

```
apps/jira-worker/src/worker.ts          # claimNext, retry placeholder
apps/jira-worker/src/config.ts          # lockTimeoutMs (unused)
apps/jira-worker/package.json           # thiếu @kaneo/libs, script test

packages/libs/src/crypto/secret.ts      # shared crypto ✅
packages/libs/src/crypto/secret.test.ts # crypto test ✅

apps/api/src/notification-preferences/secrets.ts  # duplicate crypto

solution/jira-integration-implementation-plan.md  # plan gốc
```

---

## Checklist tổng (copy khi fix)

- [ ] Stale lock reclaim trong `claimNext()` hoặc helper
- [ ] API refactor sang `@kaneo/libs/crypto`
- [ ] `API-CRED-1` dùng shared crypto (EPIC 1)
- [ ] Worker thêm `@kaneo/libs` + decrypt trong `WORKER-VAL` (EPIC 1)
- [ ] Test tự động poll/claim (và concurrency nếu có thể)
- [ ] Cập nhật env docs (`JIRA_WORKER_LOCK_TIMEOUT_MS`, encryption key)
- [ ] Cập nhật implementation plan (DB-4 path, WORKER-1 DoD)
