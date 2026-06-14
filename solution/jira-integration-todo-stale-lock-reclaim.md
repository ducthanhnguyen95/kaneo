# TODO — Stale-lock reclaim cho outbox (Jira sync)

> Trạng thái: **CHƯA LÀM** — cần xong trước khi chạy ≥2 worker instance hoặc deploy production.
> Nguồn: review EPIC 1 (vấn đề #2). Liên quan: [`jira-integration-epic0-gaps.md`](./jira-integration-epic0-gaps.md) (gap #1).

---

## Vấn đề

Sau khi chuyển worker sang DB-less (v1.1), việc claim/chuyển trạng thái outbox nằm ở **API**
(`apps/api/src/jira/sync-service.ts`). Hàm `claimNextOutboxItem` hiện chỉ claim item ở trạng thái
`pending`. Item ở trạng thái `processing` **không bao giờ được nhặt lại**.

Hậu quả: nếu một item bị kẹt ở `processing`, nó treo vĩnh viễn. Hai kịch bản gây kẹt:

1. **Worker crash giữa chừng** (kill -9, OOM, mất điện) sau khi đã claim (`status=processing`,
   `locked_by/locked_at` đã set) nhưng trước khi gọi `complete/retry/dead`.

   ```
   pending → processing (locked) → 💥 crash → kẹt vĩnh viễn processing
   ```

2. **Lời gọi worker→API thất bại do mạng** sau khi handler đã chạy: ví dụ handler đã validate Jira
   thành công nhưng `POST /jira/sync/items/:id/complete` ném lỗi mạng. Handler coi như xong nhưng
   item vẫn `processing`.

   Xem `apps/jira-worker/src/worker.ts` (`processItem`): nếu `kaneoApi.complete()` ném,
   lỗi rơi vào catch của vòng poll, item không được chuyển trạng thái.

## Vì sao chưa làm trong EPIC 1

- Đây vốn là gap EPIC 0 (#1), trước đây thuộc worker; sau refactor v1.1 **chuyển trách nhiệm sang API**.
- Cần kèm test (mô phỏng crash) nên tách riêng để không phình EPIC 1.
- MVP local 1 worker, xác suất kẹt thấp; nhưng **bắt buộc** xử lý trước multi-instance/production.

## Hướng fix đề xuất

Trong `claimNextOutboxItem` (hoặc một bước riêng chạy trước mỗi vòng claim), **reclaim** item
`processing` có `locked_at` quá hạn:

- Thêm hằng số timeout (ví dụ env `JIRA_WORKER_LOCK_TIMEOUT_MS`, mặc định 60_000ms) ở phía API.
- Reset về `pending`:

  ```sql
  UPDATE jira_sync_outbox
  SET status = 'pending',
      locked_by = NULL,
      locked_at = NULL,
      last_error = 'stale lock reclaimed'
  WHERE status = 'processing'
    AND locked_at < now() - interval '<timeout> ms';
  ```

  (Cân nhắc tăng `attempts` khi reclaim để tránh loop vô hạn nếu một item luôn làm worker chết.)

- **Lưu ý heartbeat:** nếu handler EPIC 2+ (gọi Jira thật) có thể chạy lâu hơn timeout, cần cơ chế
  gia hạn lock (heartbeat) để tránh bị reclaim oan khi vẫn đang xử lý.

## Idempotency là điều kiện đi kèm

Reclaim nghĩa là một item có thể chạy **nhiều lần**. Các handler phải idempotent (đúng tinh thần
[§11.4 solution](./solution-jira-integration.md)):

- `validate_credential` (EPIC 1): chỉ ghi kết quả validate → an toàn khi chạy lại.
- `create_issue` (EPIC 2): phải check `external_link` trước khi tạo (tránh tạo issue trùng).
- `comment` (EPIC 3): cần khoá chống trùng.

## DoD

- [ ] `claimNextOutboxItem` (hoặc bước trước nó) reclaim được item `processing` quá hạn → `pending`.
- [ ] Env `JIRA_WORKER_LOCK_TIMEOUT_MS` (phía API) + tài liệu trong `ENVIRONMENT_SETUP.md`.
- [ ] Test: mô phỏng item `processing` với `locked_at` cũ → vòng claim tiếp theo nhặt lại được.
- [ ] Test concurrency: 2 worker, item reclaim không bị xử lý song song trùng.
- [ ] (Khi cần) heartbeat gia hạn lock cho handler chạy lâu ở EPIC 2+.
