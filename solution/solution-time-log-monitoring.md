# SOLUTION DESIGN — KIỂM TRA & THEO DÕI TIME LOG CHO WORKSPACE

> Phiên bản: 1.0 — Trạng thái: **DRAFT / In Review**
> Phương án đã chốt: **Compliance Engine theo workspace + Daily Summary + Ignore List có hiệu lực theo thời gian**
> Phạm vi quản trị: **Workspace Owner/Admin**; Member chỉ xem dữ liệu và trạng thái của chính mình
> Nguyên tắc Ignore List: user bị ignore **không được đánh giá, không xuất hiện trong Monitoring, không nhận cảnh báo**; dữ liệu `time_entry` gốc không bị xóa và user vẫn có thể tự log/xem time của mình
> Điều kiện bắt buộc trước MVP: chuẩn hóa `time_entry.duration` về **phút** và siết quyền workspace Timesheet về Owner/Admin

---

## MỤC LỤC
1. [PR/FAQ](#1-prfaq)
2. [Bối cảnh & phát biểu vấn đề](#2-bối-cảnh--phát-biểu-vấn-đề)
3. [Mục tiêu & Không-mục-tiêu (Goals / Non-goals)](#3-mục-tiêu--không-mục-tiêu)
4. [Thuật ngữ (Glossary)](#4-thuật-ngữ)
5. [Tổng quan kiến trúc](#5-tổng-quan-kiến-trúc)
6. [Thay đổi mô hình dữ liệu](#6-thay-đổi-mô-hình-dữ-liệu)
7. [Bản đồ dữ liệu Time Entry → Monitoring](#7-bản-đồ-dữ-liệu-time-entry--monitoring)
8. [Chiến lược đánh giá & Ignore List](#8-chiến-lược-đánh-giá--ignore-list)
9. [Luồng dữ liệu (Data Flow)](#9-luồng-dữ-liệu-data-flow)
10. [Lịch chạy, timezone & thời điểm chốt](#10-lịch-chạy-timezone--thời-điểm-chốt)
11. [Độ tin cậy: recompute, idempotency & nhất quán](#11-độ-tin-cậy-recompute-idempotency--nhất-quán)
12. [Bảo mật & quyền riêng tư](#12-bảo-mật--quyền-riêng-tư)
13. [Observability & vận hành](#13-observability--vận-hành)
14. [Ma trận edge case](#14-ma-trận-edge-case)
15. [Phương án thay thế đã cân nhắc](#15-phương-án-thay-thế-đã-cân-nhắc)
16. [Lộ trình triển khai (Rollout)](#16-lộ-trình-triển-khai-rollout)
17. [Rủi ro & câu hỏi mở](#17-rủi-ro--câu-hỏi-mở)
18. [Phụ lục: API contract & công thức](#18-phụ-lục-api-contract--công-thức)

---

## 1. PR/FAQ

### 1.1. Press Release (giả định ngày ra mắt)

**Kaneo Time Log Monitoring — Owner/Admin biết ai đã log đủ thời gian mà không phải kiểm tra thủ công.**

Từ hôm nay, Workspace Owner và Admin có thể thiết lập chính sách time log cho workspace, theo dõi mức độ hoàn thành theo ngày/tuần, nhanh chóng phát hiện thành viên chưa log hoặc log thiếu, và xem chi tiết các task đã ghi nhận thời gian. Dashboard tự động tính Expected, Logged và Missing theo timezone/ngày làm việc của workspace. Với **Ignore List**, các tài khoản không thuộc diện chấm time như service account, contractor đặc biệt hoặc nhân sự nghỉ dài hạn có thể được loại khỏi toàn bộ quá trình kiểm tra và nhắc nhở trong một khoảng thời gian xác định. Mọi thay đổi policy và ignore list đều được audit để bảo đảm minh bạch.

### 1.2. FAQ

**Q: Đây có phải tính năng theo dõi hoạt động máy tính hoặc thời gian online không?**
**Không.** Hệ thống chỉ đánh giá dữ liệu `time_entry` mà user chủ động ghi vào task trên Kaneo. Không thu thập bàn phím, chuột, tab trình duyệt, trạng thái online hay dữ liệu ngoài Kaneo.

**Q: Ai được xem dashboard toàn workspace?**
Chỉ `owner` và `admin`. `member` chỉ xem **My Time Logs** và trạng thái compliance của chính mình nếu workspace bật self-view.

**Q: Ignore List có xóa time log của user không?**
Không. Ignore chỉ loại user khỏi Compliance Engine, dashboard Monitoring, KPI compliance và notification. `time_entry` gốc vẫn tồn tại để user xem lịch sử cá nhân và để task giữ activity chính xác.

**Q: User bị ignore có còn log time được không?**
Có. Ignore không khóa hành vi tạo/sửa time log; nó chỉ vô hiệu hóa việc kiểm tra và theo dõi compliance đối với user đó trong khoảng hiệu lực.

**Q: Owner/Admin có mặc định bị loại khỏi kiểm tra không?**
Không. Mặc định mọi workspace member đang hoạt động đều được kiểm tra, không phụ thuộc role. Nếu một Owner/Admin không cần chấm time thì phải được thêm rõ ràng vào Ignore List.

**Q: Admin có thể ignore Owner hoặc Admin khác không?**
Đề xuất: Admin chỉ quản lý ignore cho `member`; Owner quản lý được mọi role. Điều này tránh Admin tự miễn kiểm tra hoặc loại Owner khỏi dashboard mà không có quyền cao nhất.

**Q: Khi nào một ngày bị đánh dấu Missing?**
Chỉ sau deadline của ngày đó. Ví dụ policy yêu cầu nộp time trước 10:00 ngày làm việc kế tiếp; trong khoảng trước deadline trạng thái là `not_due`, không phải `missing`.

**Q: Khi thêm user vào Ignore List, dữ liệu quá khứ có bị thay đổi không?**
MVP không sửa quá khứ mặc định. Ignore có `effectiveFrom`/`effectiveTo`; chỉ các ngày nằm trong khoảng hiệu lực được loại khỏi compliance. Recompute quá khứ là thao tác riêng, có xác nhận và audit.

**Q: Có gửi nhắc nhở không?**
MVP ưu tiên dashboard read-only. Phase sau có reminder cho member và daily/weekly digest cho Owner/Admin. Ignored user không nhận reminder.

**Q: Time log hiện tại đã đủ tin cậy để tính compliance chưa?**
Chưa hoàn toàn. Luồng tạo thủ công lưu `duration` theo phút, nhưng luồng update đang tính theo giây. P0 bắt buộc chuẩn hóa toàn bộ về phút trước khi bật Monitoring.

---

## 2. Bối cảnh & phát biểu vấn đề

### 2.1. Hiện trạng

- Kaneo đã có module Time Entry tại `apps/api/src/time-entry/` và bảng `time_entry` liên kết `task` + `user`.
- User có thể log số giờ thủ công trên task; frontend đổi giờ sang phút trước khi gửi API.
- Đã có trang **My Time Logs** và **Workspace Timesheet**, gồm filter theo ngày/tuần/tháng/năm và trang chi tiết từng employee.
- Workspace đã có role `owner`, `admin`, `member`; đã có tiện ích kiểm tra Owner/Admin và module Audit Log.
- `time_entry` không chứa `workspace_id`; workspace được suy ra theo chuỗi `time_entry → task → project → workspace`.
- `Workspace Timesheet` hiện chỉ dùng middleware kiểm tra membership, chưa bắt buộc Owner/Admin ở API.
- Query workspace timesheet còn áp dụng project visibility; Owner/Admin có thể thấy private project qua cơ chế override, nhưng member hiện vẫn gọi được endpoint và thấy phần dữ liệu trong các project họ truy cập.
- Chưa có policy về expected time, working days, timezone, submission deadline, tolerance hoặc ignore list.
- Chưa có summary compliance bền vững, reminder/digest, hoặc trạng thái Missing/Under/Complete.

### 2.2. Vấn đề cần giải quyết

1. Owner/Admin phải kiểm tra time log thủ công theo từng user/task, không có góc nhìn compliance toàn workspace.
2. Không thể kết luận “thiếu time” nếu chưa biết expected minutes, ngày làm việc, timezone và deadline.
3. Một số user không thuộc diện kiểm tra (service account, contractor, nghỉ dài hạn...) nhưng hiện không có Ignore List.
4. Nếu chỉ loại user ở frontend, API/notification/export vẫn có thể tiếp tục theo dõi họ → cần enforce ở backend.
5. Dữ liệu `duration` hiện có nguy cơ lẫn phút và giây → tổng giờ và compliance có thể sai lớn.
6. Nếu tính động toàn bộ lịch sử ở mọi request, query sẽ nặng và policy thay đổi có thể làm lịch sử biến động khó giải thích.
7. Time log là dữ liệu nhân sự nhạy cảm → cần phân quyền, audit và giới hạn mục đích sử dụng rõ ràng.

### 2.3. Vì sao chọn Compliance Engine + Daily Summary + Ignore List

Giải pháp tách Time Log Monitoring khỏi trang Timesheet thuần dữ liệu:

- **Compliance Engine** chuẩn hóa cách xác định expected/logged/gap/status.
- **Policy có hiệu lực theo thời gian** giúp thay đổi mục tiêu mà không làm sai lịch sử.
- **Daily Summary** lưu kết quả đánh giá theo user/ngày để dashboard nhanh, audit được và hỗ trợ notification idempotent.
- **Ignore List có khoảng hiệu lực** loại user ngay tại candidate selection, không chỉ lọc UI.
- **Event-driven invalidation + scheduled finalization** cho phép cập nhật gần real-time nhưng vẫn chốt đúng theo deadline/timezone.
- Không cần Worker/broker mới trong MVP; tái sử dụng API, PostgreSQL, Croner và Audit Log sẵn có.

---

## 3. Mục tiêu & Không-mục-tiêu

### 3.1. Mục tiêu (Goals)

- G1. Chỉ Workspace `owner`/`admin` xem được dashboard Monitoring toàn workspace.
- G2. Đánh giá time log theo ngày và tổng hợp theo tuần/custom range với các số: Expected, Logged, Gap và Compliance Rate.
- G3. Hỗ trợ trạng thái `not_due`, `missing`, `under_logged`, `complete`, `over_logged`, `non_working_day` và các anomaly flags.
- G4. Cho phép cấu hình policy cấp workspace: timezone, ngày làm việc, phút yêu cầu/ngày, tolerance, deadline và ngưỡng bất thường.
- G5. Ignore user theo workspace, có lý do, thời điểm bắt đầu/kết thúc và người thực hiện.
- G6. Ignored user không bị đánh giá, không xuất hiện trong monitoring detail/KPI và không nhận notification trong thời gian ignore.
- G7. User bị ignore vẫn có thể log time và xem dữ liệu cá nhân; không xóa `time_entry` gốc.
- G8. Audit mọi mutation nhạy cảm: policy, add/update/remove ignore, manual recompute.
- G9. Kết quả nhất quán khi nhiều API instance chạy scheduler đồng thời; recompute idempotent.
- G10. Chuẩn hóa `duration` về phút và timezone trước khi bật feature.
- G11. Thiết kế mở rộng được sang policy theo team/user, holiday/leave và notification mà không phá schema/API MVP.

### 3.2. Không-mục-tiêu (Non-goals)

- N1. Theo dõi thời gian online, idle, bàn phím/chuột, screenshot hoặc app đang sử dụng.
- N2. Tự động suy luận năng suất/chất lượng công việc từ số giờ log.
- N3. Payroll, tính lương, overtime approval hoặc billing/invoice.
- N4. Attendance/chấm công vật lý và dữ liệu máy chấm công.
- N5. Leave management/nghỉ phép đầy đủ trong MVP; ngày nghỉ đặc biệt được xử lý bằng Ignore List hoặc Non-working Day thủ công trước khi có module Leave.
- N6. Policy riêng theo team/user trong MVP; MVP dùng một policy hiệu lực cho toàn workspace.
- N7. Tự động sửa/xóa time entry bất thường.
- N8. Gửi reminder/digest trong phase đầu; dashboard và API là MVP trước.
- N9. Retroactive rewrite toàn bộ lịch sử khi policy/ignore thay đổi; chỉ recompute khi Owner/Admin yêu cầu rõ ràng.
- N10. Cho Owner/Admin sửa time log của member ngay từ Monitoring; Monitoring MVP là read-only drill-down.

---

## 4. Thuật ngữ

| Thuật ngữ | Ý nghĩa |
|---|---|
| **Time Entry** | Bản ghi thời gian của user trên một task (`time_entry`). |
| **Timesheet** | Màn hình hiển thị dữ liệu time log thực tế, không tự kết luận compliance. |
| **Monitoring** | Lớp kiểm tra expected/logged/gap/status dành cho Owner/Admin. |
| **Compliance Engine** | Service tính trạng thái time log theo policy, ignore list và local date. |
| **Policy** | Cấu hình workspace: timezone, working days, required minutes, tolerance, deadline. |
| **Expected Minutes** | Số phút user phải log trong một ngày theo policy. |
| **Logged Minutes** | Tổng `duration` hợp lệ của user gán vào local date đang đánh giá. |
| **Gap Minutes** | `max(expectedMinutes - loggedMinutes, 0)`. |
| **Compliance Rate** | Tỷ lệ logged/expected có cap cho KPI, xem [§18.2](#182-công-thức-chuẩn). |
| **Ignore List** | Danh sách user được loại khỏi Monitoring trong một khoảng hiệu lực. |
| **Effective-dated** | Bản ghi có `effectiveFrom`/`effectiveTo`; kết quả phụ thuộc ngày được đánh giá. |
| **Local Date** | Ngày `YYYY-MM-DD` trong timezone của policy, không phải ngày UTC. |
| **Submission Deadline** | Thời điểm sau đó một ngày mới được kết luận Missing/Under. |
| **Daily Summary** | Snapshot kết quả compliance của một user trong một local date. |
| **Open Day** | Ngày chưa qua deadline; summary có thể thay đổi khi user log thêm time. |
| **Finalized Day** | Ngày đã qua deadline và được scheduler chốt; vẫn có thể recompute có audit. |
| **Anomaly Flag** | Cờ dữ liệu bất thường song song với status, không tự động xóa/đổi time entry. |

---

## 5. Tổng quan kiến trúc

### 5.1. Sơ đồ thành phần

```mermaid
flowchart LR
  Member["Workspace Member"]
  Manager["Owner / Admin"]
  Web["Kaneo Web"]
  API["Kaneo API"]
  TE["Time Entry Module"]
  Engine["Time Log Compliance Engine"]
  Scheduler["Croner Evaluator"]
  DB[("PostgreSQL<br/>time_entry + policy + ignore + summary")]
  Audit["Audit Log"]
  Notify["Notification / Digest<br/>(phase sau)"]

  Member -->|"log time / xem My Time Logs"| Web
  Manager -->|"xem dashboard / cấu hình"| Web
  Web --> API
  API --> TE --> DB
  API --> Engine --> DB
  Scheduler --> Engine
  Engine --> DB
  API --> Audit
  Engine -.->|"sau MVP"| Notify
```

### 5.2. Nguyên tắc thiết kế

- **Monitoring ≠ raw Timesheet**: raw log và kết luận compliance dùng endpoint/model riêng.
- **Workspace-scoped everywhere**: mọi policy, ignore, summary và query phải có `workspace_id`.
- **Backend authorization first**: không dựa vào việc ẩn menu trên frontend.
- **Ignore before evaluation**: candidate query loại ignored user trước khi đọc/aggregate time entry cho Monitoring.
- **Không destructive**: ignore không sửa/xóa `time_entry`; anomaly không tự sửa dữ liệu.
- **Minutes is canonical**: toàn bộ API/DB/calculation dùng integer phút.
- **Timezone explicit**: local date lấy từ `policy.timezone`, không dùng timezone process/server.
- **Policy effective-dated**: summary giữ `policy_id` + expected snapshot để giải thích lịch sử.
- **Status + flags**: status phản ánh compliance; anomaly là cờ bổ sung để không mất thông tin.
- **Idempotent upsert**: một user + workspace + local date chỉ có một daily summary.
- **Near real-time for open days, scheduled finalization for closed days**.
- **Privacy by purpose**: chỉ xử lý dữ liệu đã log trong Kaneo, không mở rộng sang giám sát hành vi.

### 5.3. Module/API công khai

Tạo feature folder `apps/api/src/time-log-monitoring/` theo pattern router + controllers:

| Method & path | Quyền | Vai trò |
|---|---|---|
| `GET /time-log-monitoring/workspaces/:workspaceId/overview` | Owner/Admin | Summary + danh sách member theo range/status/team. |
| `GET /time-log-monitoring/workspaces/:workspaceId/members/:userId` | Owner/Admin | Calendar/day summary + drill-down time entry của một member được monitor. |
| `GET /time-log-monitoring/workspaces/:workspaceId/policy` | Owner/Admin | Lấy policy hiện tại và phiên bản sắp có hiệu lực. |
| `PUT /time-log-monitoring/workspaces/:workspaceId/policy` | Owner/Admin | Tạo phiên bản policy mới; không update phá lịch sử. |
| `GET /time-log-monitoring/workspaces/:workspaceId/ignore-list` | Owner/Admin | Danh sách ignore hiện tại/sắp tới/hết hạn. |
| `POST /time-log-monitoring/workspaces/:workspaceId/ignore-list` | Owner/Admin có rule role | Thêm user vào ignore list. |
| `PATCH /time-log-monitoring/workspaces/:workspaceId/ignore-list/:id` | Owner/Admin có rule role | Đổi reason/effective range. |
| `DELETE /time-log-monitoring/workspaces/:workspaceId/ignore-list/:id` | Owner/Admin có rule role | Kết thúc ignore tại thời điểm hiện tại, không hard delete. |
| `POST /time-log-monitoring/workspaces/:workspaceId/recompute` | Owner/Admin | Enqueue/chạy recompute range giới hạn, có audit. |
| `GET /time-log-monitoring/workspaces/:workspaceId/me` | Member | Trạng thái của session user; không nhận `userId` tùy ý. |

### 5.4. UI đề xuất

Thêm hai bề mặt:

1. **Workspace → Time Log Monitoring** (Owner/Admin)
   - Cards: Monitored, Complete, Missing, Under target, Ignored, Compliance rate.
   - Table theo user: Expected, Logged, Gap, Status, Last log.
   - Filter: period/custom, team, status, search user, “show ignored identities” (chỉ metadata, không time detail).
   - Member detail: calendar ngày + time entries theo task/project + anomaly flags.

2. **Workspace Settings → Time Log Monitoring** (Owner/Admin)
   - Policy form.
   - Ignore List table + add/edit/end dialog.
   - Hiển thị người cấu hình, lý do và khoảng hiệu lực.

Member giữ trang **My Time Logs** hiện tại; có thể bổ sung một card “Your time log status” khi `selfViewEnabled=true`.

---

## 6. Thay đổi mô hình dữ liệu

> Quy ước: liệt kê **bảng mới**, **bảng tái sử dụng** và **migration bắt buộc**.

### 6.1. Tái sử dụng (KHÔNG đổi cấu trúc)

| Bảng có sẵn | Vai trò | Ghi chú |
|---|---|---|
| `workspace` | Tenant/scope gốc. | Policy và ignore đều FK theo workspace. |
| `workspace_member` | Candidate users + role/`joined_at`. | Chỉ member đang tồn tại mới được đánh giá. |
| `user` | Identity cho dashboard/member detail. | Không copy email vào summary ở MVP. |
| `team` / `team_member` | Filter dashboard theo team. | Team-specific policy là phase sau. |
| `time_entry` | Dữ liệu logged time gốc. | Phải chuẩn hóa duration về phút. |
| `task` / `project` | Suy ra workspace và metadata drill-down. | `time_entry` chưa có `workspace_id`. |
| `audit_log` | Audit policy/ignore/recompute/export. | Tái dùng module hiện có. |

### 6.2. Migration bắt buộc — chuẩn hóa `time_entry.duration` về phút

Hiện trạng:

- Tạo log thủ công: frontend gửi `hours × 60` → **phút**.
- Update có `startTime/endTime`: backend dùng `(end - start) / 1000` → **giây**.
- Timesheet/Task UI format `duration` như **phút**.

Quyết định: giữ cột `duration` integer nhưng canonical unit là **phút**.

Migration/backfill:

```sql
UPDATE time_entry
SET duration = FLOOR(EXTRACT(EPOCH FROM (end_time - start_time)) / 60)
WHERE end_time IS NOT NULL
  AND end_time >= start_time;
```

Sau migration:

- `update-time-entry.ts` tính `/ 60000` thay vì `/ 1000`.
- Validator đặt upper bound hợp lý (vd `0..1440` phút/entry, policy có thể flag thấp hơn).
- API/OpenAPI/types ghi rõ `duration` có đơn vị phút.
- Test gồm create, update, aggregation và timezone boundary.

> Không dùng heuristic kiểu “duration > 1000 thì chia 60” vì có thể làm sai log dài hợp lệ. Với entry có `end_time`, timestamps là nguồn xác định để backfill; entry không có `end_time` giữ nguyên vì được tạo thủ công theo phút.

### 6.3. Bảng MỚI #1 — `time_log_monitoring_policy`

Policy được version theo thời gian; không overwrite một row duy nhất.

| Cột | Kiểu | Ràng buộc / Ý nghĩa |
|---|---|---|
| `id` | text (CUID2) | PK |
| `workspace_id` | text | FK → `workspace.id`, cascade |
| `name` | text | VD `Standard 8h weekdays` |
| `timezone` | text | IANA timezone, VD `Asia/Ho_Chi_Minh` |
| `working_days` | jsonb | Mảng ISO weekday `1..7`, VD `[1,2,3,4,5]` |
| `required_minutes_per_day` | integer | VD `480` |
| `allowed_variance_minutes` | integer | Tolerance để tránh thiếu vài phút, VD `15` |
| `over_logged_threshold_minutes` | integer | Ngưỡng trên expected để đánh dấu over, VD `120` |
| `max_entry_minutes` | integer | Ngưỡng flag một entry bất thường, VD `720` |
| `submission_deadline_time` | text | Local `HH:mm`, VD `10:00` |
| `submission_grace_days` | integer | Số ngày làm việc sau ngày log trước khi chốt, mặc định `1` |
| `self_view_enabled` | boolean | Member có xem compliance của mình hay không |
| `is_enabled` | boolean | Cho phép tạm dừng Monitoring mà không xóa policy/history |
| `effective_from` | date/text | Local date bắt đầu hiệu lực |
| `effective_to` | date/text nullable | Ngày kết thúc; null = còn hiệu lực |
| `created_by_user_id` | text | FK → `user.id` |
| `created_at` / `updated_at` | timestamp | Chuẩn Kaneo |

**Ràng buộc**:

- Các policy cùng workspace không được overlap effective range.
- `required_minutes_per_day >= 0`.
- `allowed_variance_minutes >= 0`.
- `max_entry_minutes > 0`.
- `timezone` phải validate bằng `Intl.DateTimeFormat`/IANA database khi ghi.
- Update policy tạo version mới và đóng `effective_to` của version cũ trong transaction.

### 6.4. Bảng MỚI #2 — `time_log_monitoring_ignore`

| Cột | Kiểu | Ràng buộc / Ý nghĩa |
|---|---|---|
| `id` | text (CUID2) | PK |
| `workspace_id` | text | FK → `workspace.id`, cascade |
| `user_id` | text | FK → `user.id`, cascade |
| `reason` | text | Bắt buộc, trim, giới hạn độ dài |
| `effective_from` | date/text | Local date bắt đầu ignore |
| `effective_to` | date/text nullable | Ngày cuối ignore; null = vô thời hạn |
| `created_by_user_id` | text | Actor thêm ignore |
| `ended_by_user_id` | text nullable | Actor kết thúc sớm |
| `created_at` / `updated_at` | timestamp | Chuẩn Kaneo |

**Ràng buộc**:

- User phải là member của đúng workspace tại thời điểm tạo.
- Không cho hai ignore range overlap cho cùng `(workspace_id, user_id)`.
- `effective_to >= effective_from` nếu có.
- Delete API là **soft end** (`effective_to = today` theo policy timezone); user quay lại Monitoring từ local date kế tiếp, không hard delete.
- Admin chỉ thao tác target role `member`; Owner thao tác mọi role.
- Không cho Admin tự ignore chính mình.

### 6.5. Bảng MỚI #3 — `time_log_daily_summary`

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text (CUID2) | PK |
| `workspace_id` | text | FK → `workspace.id`, cascade |
| `user_id` | text | FK → `user.id`, cascade |
| `policy_id` | text | FK → `time_log_monitoring_policy.id` |
| `local_date` | date/text | Ngày trong policy timezone |
| `expected_minutes` | integer | Snapshot expected tại ngày đánh giá |
| `logged_minutes` | integer | Tổng phút hợp lệ tại lần evaluate gần nhất |
| `gap_minutes` | integer | `max(expected - logged, 0)` |
| `entries_count` | integer | Số entry được aggregate |
| `status` | text | `not_due` / `missing` / `under_logged` / `complete` / `over_logged` / `non_working_day` |
| `flags` | jsonb | Mảng anomaly flags |
| `first_log_at` / `last_log_at` | timestamp nullable | Dùng dashboard và điều tra |
| `last_entry_created_at` | timestamp nullable | Xác định late submission |
| `is_finalized` | boolean | Đã qua deadline hay chưa |
| `evaluated_at` | timestamp | Lần compute gần nhất |
| `finalized_at` | timestamp nullable | Lần chốt đầu tiên |
| `calculation_version` | integer | Version thuật toán, hỗ trợ migration/recompute |
| `created_at` / `updated_at` | timestamp | Chuẩn Kaneo |

**Ràng buộc/index**:

- Unique `(workspace_id, user_id, local_date)`.
- Index `(workspace_id, local_date, status)` cho overview.
- Index `(workspace_id, user_id, local_date)` cho member detail.
- Không tạo summary cho user bị ignore tại `local_date` đó.
- Summary cũ tồn tại trước khi user được ignore retroactive sẽ bị loại khỏi query aggregate theo effective ignore range; chỉ xóa/rewrite qua recompute có audit.

### 6.6. Bảng MỚI #4 — `time_log_monitoring_run` (khuyến nghị)

Theo dõi scheduler/manual recompute, hữu ích khi nhiều instance và range lớn.

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text (CUID2) | PK |
| `workspace_id` | text | FK scope |
| `trigger_type` | text | `scheduled` / `event` / `manual` |
| `from_date` / `to_date` | date/text | Range local date |
| `status` | text | `pending` / `processing` / `done` / `failed` |
| `requested_by_user_id` | text nullable | Null với scheduler |
| `processed_users` / `processed_days` | integer | Vận hành/progress |
| `last_error` | text nullable | Lỗi gần nhất |
| `locked_by` / `locked_at` | text/timestamp nullable | Lease nhiều API instance |
| `started_at` / `completed_at` | timestamp nullable | Đo duration |
| `created_at` / `updated_at` | timestamp | Chuẩn Kaneo |

MVP nhỏ có thể chưa expose run UI, nhưng bảng này giúp manual recompute trả `202 { id }` thay vì giữ HTTP transaction dài.

### 6.7. Sơ đồ quan hệ (ERD rút gọn)

```mermaid
erDiagram
  workspace ||--o{ workspace_member : "có thành viên"
  user ||--o{ workspace_member : "tham gia workspace"
  workspace ||--o{ time_log_monitoring_policy : "policy version"
  workspace ||--o{ time_log_monitoring_ignore : "ignore ranges"
  user ||--o{ time_log_monitoring_ignore : "được ignore"
  workspace ||--o{ time_log_daily_summary : "daily compliance"
  user ||--o{ time_log_daily_summary : "được đánh giá"
  time_log_monitoring_policy ||--o{ time_log_daily_summary : "policy snapshot source"
  workspace ||--o{ project : "có project"
  project ||--o{ task : "có task"
  task ||--o{ time_entry : "có time log"
  user ||--o{ time_entry : "log time"
  workspace ||--o{ time_log_monitoring_run : "evaluation runs"
```

---

## 7. Bản đồ dữ liệu Time Entry → Monitoring

### 7.1. Nguồn dữ liệu và cách sử dụng

| Dữ liệu nguồn | Dùng cho | Quy tắc |
|---|---|---|
| `workspace_member.user_id` | Candidate user | Chỉ member thuộc workspace; role không tự động exempt. |
| `workspace_member.joined_at` | Ngày bắt đầu theo dõi | Không đánh giá ngày trước ngày join. |
| `policy.timezone` | Chuyển timestamp → local date | Không dùng timezone server. |
| `policy.working_days` | Expected/non-working | ISO weekday theo local date. |
| `policy.required_minutes_per_day` | Expected minutes | Snapshot vào summary. |
| `ignore.effective_*` | Loại candidate | Kiểm tra trước khi aggregate entry. |
| `time_entry.user_id` | Subject | Null user không thuộc compliance member. |
| `time_entry.start_time` | Gán local date | MVP gán toàn duration theo local date của start time. |
| `time_entry.duration` | Logged minutes | Sau P0 là integer phút. |
| `time_entry.created_at` | Late submission | So với deadline của local date. |
| `time_entry.end_time` | Validate/recompute duration | Nếu có, duration chuẩn = floor((end-start)/60000). |
| `task.project_id → project.workspace_id` | Scope tenant | Bắt buộc join đúng workspace. |
| `task/project metadata` | Drill-down | Không ảnh hưởng expected/status. |

### 7.2. Entry nào được tính vào Logged Minutes

Một entry được cộng vào `loggedMinutes` nếu:

1. `time_entry.user_id = subject user`.
2. Task thuộc project trong đúng workspace.
3. `start_time` khi đổi sang policy timezone thuộc local date đang đánh giá.
4. `duration > 0` và không null.

Quy tắc anomaly:

- `duration <= 0` hoặc null: không cộng; flag `invalid_duration`.
- `duration > policy.max_entry_minutes`: vẫn cộng để không tự ý thay dữ liệu, nhưng flag `excessive_entry`.
- `start_time` ở tương lai vượt tolerance: flag `future_entry`; không cộng cho tới khi local date tới.
- `end_time < start_time`: không cộng; flag `invalid_time_range`.
- Entry tạo sau deadline của ngày tương ứng: vẫn cộng sau recompute, flag `late_submission`.

### 7.3. Đơn vị canonical

| Lớp | Đơn vị |
|---|---|
| DB `time_entry.duration` | integer phút |
| API request/response | `durationMinutes` về mặt semantics; có thể giữ field `duration` tương thích trong migration |
| Policy | phút |
| Daily summary | phút |
| UI input | giờ thập phân hoặc `HH:mm`, đổi sang phút trước request |
| UI display | format phút → `xh ym` |

### 7.4. Quy tắc gán ngày

MVP dùng **start-date attribution**:

```text
localDate = date(timeEntry.startTime in policy.timezone)
```

Nếu một timer chạy qua nửa đêm, toàn bộ duration được gán vào ngày bắt đầu và flag `cross_midnight`. Phase sau có thể split duration qua từng local date. UI hiện chủ yếu log thủ công theo ngày nên quy tắc này phù hợp MVP và dễ giải thích.

---

## 8. Chiến lược đánh giá & Ignore List

### 8.1. Thứ tự đánh giá một user/ngày

```mermaid
flowchart TD
  A["Workspace member + localDate"] --> J{"Ngày trước joinedAt?"}
  J -- "Có" --> SKIP["Không tạo summary"]
  J -- "Không" --> I{"Có ignore range hiệu lực?"}
  I -- "Có" --> IG["Ignored: không aggregate entry,<br/>không summary, không notification"]
  I -- "Không" --> P{"Có policy hiệu lực?"}
  P -- "Không" --> ERR["configuration_error + metric"]
  P -- "Có" --> W{"Working day?"}
  W -- "Không" --> NW["non_working_day"]
  W -- "Có" --> D{"Đã qua deadline?"}
  D -- "Chưa" --> ND["not_due"]
  D -- "Rồi" --> SUM["Aggregate logged minutes"]
  SUM --> C{"So expected + tolerance"}
  C -->|"0 phút"| M["missing"]
  C -->|"thiếu quá tolerance"| U["under_logged"]
  C -->|"đạt target"| OK["complete"]
  C -->|"vượt ngưỡng over"| O["over_logged"]
```

### 8.2. Status precedence

1. `ignored` là trạng thái envelope từ ignore list, không phải row daily summary.
2. Trước ngày join: không có status/summary.
3. Ngày không làm việc: `non_working_day`.
4. Chưa đến deadline: `not_due`.
5. Qua deadline và logged = 0: `missing`.
6. Qua deadline và `logged < expected - tolerance`: `under_logged`.
7. `logged > expected + overLoggedThreshold`: `over_logged`.
8. Còn lại: `complete`.

Anomaly flags tồn tại song song. Ví dụ user có thể `complete` + `late_submission`, hoặc `over_logged` + `excessive_entry`.

### 8.3. Semantics của Ignore List

Trong thời gian ignore hiệu lực:

- Không tạo/cập nhật daily summary cho user.
- Không trả entry/detail của user từ Monitoring API.
- Không tính user vào monitored member count, expected total, gap total hoặc compliance rate.
- Không tạo reminder cho user hoặc đưa user vào manager digest.
- UI hiển thị user trong tab **Ignored** chỉ với identity, reason và effective range; không hiển thị time log.
- `My Time Logs` của chính user và time log trên task vẫn hoạt động bình thường.
- Raw Timesheet là dữ liệu vận hành riêng; quyết định có ẩn ignored user khỏi Workspace Timesheet cần product chốt (Q5). Đề xuất mặc định ẩn trong manager Timesheet khi Monitoring bật, không cho `includeIgnored` nếu mục tiêu là “không theo dõi”.

### 8.4. Khi thêm/gỡ Ignore

**Thêm ignore**:

- Mặc định `effectiveFrom = today` theo policy timezone.
- `effectiveTo` nullable.
- Validate role/overlap/membership.
- Summary từ `effectiveFrom` trở đi bị loại khỏi query ngay; scheduler không đánh giá tiếp.
- Ghi audit old/new + reason.

**Kết thúc ignore**:

- Không hard delete.
- Set `effectiveTo` là ngày cuối còn được ignore (mặc định hôm nay theo policy timezone) hoặc ngày do Owner chọn.
- Từ ngày kế tiếp user quay lại candidate set.
- Không tự động đánh giá các ngày đã ignore.

**Retroactive ignore/recompute**:

- Không thuộc UI mặc định MVP.
- Chỉ Owner được thực hiện.
- Phải preview số ngày/user bị ảnh hưởng, xác nhận và audit.

### 8.5. Policy change

- Policy mới có `effectiveFrom` mặc định là ngày kế tiếp để không đổi expected của ngày đang mở.
- Version cũ được đóng `effectiveTo` trong cùng transaction.
- Summary đã finalized giữ `policy_id`, `expected_minutes` và `calculation_version` cũ.
- Nếu Owner chọn effective today, open-day summaries được recompute; finalized history không tự đổi.

### 8.6. Tổng hợp range/weekly

Weekly/custom summary được derive từ daily summaries:

```text
expected = Σ expectedMinutes của monitored working days
logged   = Σ loggedMinutes
gap      = max(expected - logged, 0)
rate     = expected == 0 ? null : min(logged / expected, 1.0)
```

`over_logged` không đẩy compliance rate vượt 100%; số phút vượt được hiển thị riêng.

---

## 9. Luồng dữ liệu (Data Flow)

### 9.1. Owner cấu hình policy

```mermaid
sequenceDiagram
  actor O as Owner/Admin
  participant Web
  participant API
  participant DB
  participant Audit

  O->>Web: Mở Settings → Time Log Monitoring
  Web->>API: PUT policy { timezone, workingDays, requiredMinutes... }
  API->>API: requireWorkspaceAdmin + validate timezone/range
  API->>DB: Transaction: đóng policy cũ + insert version mới
  API->>Audit: time_log_policy.updated (old/new/effectiveFrom)
  API-->>Web: policy mới
```

### 9.2. Thêm user vào Ignore List

```mermaid
sequenceDiagram
  actor A as Owner/Admin
  participant Web
  participant API
  participant DB
  participant Audit

  A->>Web: Chọn user + reason + effective range
  Web->>API: POST ignore-list
  API->>DB: Kiểm tra actor role + target membership/role + overlap
  alt Hợp lệ
    API->>DB: INSERT ignore range
    API->>Audit: time_log_ignore.created
    API-->>Web: 201 Created
  else Không hợp lệ
    API-->>Web: 400/403/409 domain error
  end
```

### 9.3. User log time — cập nhật open day

```mermaid
sequenceDiagram
  actor U as Member
  participant API as Kaneo API
  participant DB
  participant E as Compliance Engine

  U->>API: POST /time-entry
  API->>DB: INSERT time_entry (duration phút)
  API-->>U: 200 OK
  API->>E: publish time-entry.created
  E->>DB: Resolve workspace + policy + ignore
  alt User đang ignored tại localDate
    E-->>E: Bỏ qua, không summary
  else User được monitor
    E->>DB: Upsert daily summary cho localDate
  end
```

> Cần bổ sung `time-entry.updated` và `time-entry.deleted`; hiện create có event nhưng update/delete chưa phát đủ event phục vụ invalidation/recompute.

### 9.4. Scheduler chốt ngày

```mermaid
sequenceDiagram
  participant C as Croner
  participant DB
  participant E as Compliance Engine

  C->>DB: Claim workspace/range cần evaluate (lease)
  C->>E: evaluate(workspaceId, dueLocalDates)
  E->>DB: Load effective policy + active members + ignore ranges
  loop Mỗi monitored user/ngày
    E->>DB: Aggregate time_entry theo local date
    E->>DB: UPSERT daily_summary, is_finalized=true
  end
  E->>DB: Mark monitoring_run done
```

### 9.5. Owner xem overview

```mermaid
sequenceDiagram
  actor O as Owner/Admin
  participant Web
  participant API
  participant DB

  O->>Web: Chọn tuần/team/status
  Web->>API: GET monitoring overview
  API->>API: requireWorkspaceAdmin
  API->>DB: Query daily_summary + current ignore metadata
  API-->>Web: stats + member rows + period
```

### 9.6. Notification (phase sau)

```mermaid
flowchart TD
  F["Daily summary finalized"] --> S{"Status missing/under?"}
  S -- "Không" --> STOP["Không gửi"]
  S -- "Có" --> I{"User đang ignored?"}
  I -- "Có" --> STOP
  I -- "Không" --> K{"delivery key đã tồn tại?"}
  K -- "Có" --> STOP
  K -- "Không" --> N["Tạo reminder/digest + lưu delivery key"]
```

---

## 10. Lịch chạy, timezone & thời điểm chốt

### 10.1. Timezone

- Mọi phép tính local date/deadline dùng `policy.timezone`.
- DB timestamp lưu UTC; chỉ convert tại service/query boundary.
- Không dùng `new Date().toISOString().split("T")[0]` để xác định business date.
- Library xử lý timezone phải nhất quán ở API và test (Temporal/polyfill hoặc thư viện chuẩn được project chấp nhận).

### 10.2. Deadline

Ví dụ:

```text
Local date cần log: 2026-08-12
Timezone: Asia/Ho_Chi_Minh
submissionGraceDays: 1 working day
submissionDeadlineTime: 10:00
Deadline: 2026-08-13 10:00 +07:00
```

Trước deadline: `not_due`. Sau deadline: tính `missing/under/complete/over`.

Nếu ngày kế tiếp là non-working day, “1 working day” nhảy tới working day kế tiếp. Holiday chưa có trong MVP nên chỉ xét `working_days`; holiday integration là phase sau.

### 10.3. Scheduler

- Chạy mỗi 15 phút.
- Với từng workspace có policy active, xác định local dates vừa qua deadline nhưng chưa finalized.
- Claim bằng DB lease/advisory lock theo workspace để nhiều API instance không chạy trùng.
- Mỗi run giới hạn range (vd tối đa 31 ngày) và số user batch.
- Event create/update/delete chỉ recompute ngày bị ảnh hưởng; scheduler vẫn là safety net.

### 10.4. Finalization và late log

- `is_finalized=true` không có nghĩa immutable tuyệt đối.
- Late time entry sau deadline trigger recompute finalized summary, cập nhật logged/gap/status và thêm `late_submission`.
- `finalized_at` giữ lần chốt đầu tiên; `evaluated_at` cập nhật mỗi recompute.
- Notification đã gửi không bị “thu hồi”; dashboard phản ánh trạng thái mới và audit cho thấy late update.

### 10.5. DST

IANA timezone có thể có daylight-saving transition. Deadline được dựng từ local date + local time trong timezone, không cộng cố định 24 giờ vào UTC. Test bắt buộc có timezone DST dù deployment hiện dùng Asia/Ho_Chi_Minh.

---

## 11. Độ tin cậy: recompute, idempotency & nhất quán

### 11.1. Idempotent summary

- Unique `(workspace_id, user_id, local_date)`.
- Engine tính lại hoàn toàn từ source-of-truth `time_entry` rồi upsert; không increment/decrement dựa trên event để tránh drift.
- Chạy cùng input nhiều lần cho cùng output.
- `calculation_version` cho phép rollout thuật toán mới có kiểm soát.

### 11.2. Eventual consistency

- Sau khi user log time, raw time entry trả về ngay.
- Summary được recompute async/event handler; UI có thể invalidate query hoặc hiển thị “Updating...”.
- Mục tiêu freshness open day: < 30 giây.
- Scheduler 15 phút là fallback nếu event handler lỗi/process restart.

### 11.3. Recompute

Recompute được trigger khi:

- Tạo/sửa/xóa time entry.
- Policy mới effective với open day.
- Ignore range thay đổi.
- Admin yêu cầu manual recompute.
- `calculation_version` tăng.

Manual recompute:

- Chỉ Owner/Admin.
- Range tối đa mặc định 31 ngày/request.
- Trả `202 { runId }` nếu xử lý background.
- Có audit actor/range/reason.

### 11.4. Concurrent updates

- Upsert summary trong transaction ngắn.
- Có thể dùng row lock hoặc last-write-wins vì mọi writer đều aggregate full source.
- `evaluated_at` và calculation version giúp phát hiện stale write; chỉ ghi nếu version mới không thấp hơn.
- Scheduler claim theo workspace, event recompute theo `(workspace,user,date)` có thể coalesce.

### 11.5. Notification idempotency (phase sau)

Tạo delivery key:

```text
workspaceId:userId:localDate:status:channel:policyId
```

Unique delivery key bảo đảm scheduler/recompute không gửi trùng. Nếu status đổi `missing → complete` sau late log, không gửi lại reminder missing; có thể gửi recovery notification nếu product yêu cầu.

### 11.6. Data retention

- `time_entry`: theo retention hiện tại của Kaneo.
- Daily summary: giữ theo workspace policy (đề xuất 24 tháng mặc định).
- Monitoring run: 90 ngày.
- Ignore/audit: giữ lâu hơn summary để giải thích vì sao user không xuất hiện trong một giai đoạn.
- Cleanup phải workspace-scoped và có metric.

---

## 12. Bảo mật & quyền riêng tư

### 12.1. Ma trận quyền

| Hành động | Owner | Admin | Member |
|---|---:|---:|---:|
| Xem workspace Monitoring | Có | Có | Không |
| Xem member detail | Có | Có | Không |
| Xem trạng thái chính mình | Có | Có | Có nếu policy bật |
| Sửa policy | Có | Có | Không |
| Ignore member | Có | Có | Không |
| Ignore Owner/Admin | Có | Không | Không |
| Tự ignore chính mình | Owner: có cảnh báo | Không | Không |
| Manual recompute | Có | Có | Không |
| Export compliance | Có | Có | Không |

### 12.2. Enforce backend

- Mọi manager endpoint gọi `requireWorkspaceAdmin(userId, workspaceId)` hoặc middleware generic tương đương.
- Refactor message hiện tại của `requireWorkspaceAdmin` khỏi wording “manage workspace labels” thành domain-neutral.
- Target `userId` phải được xác thực là member của đúng workspace trước khi trả identity/detail.
- Employee detail không query `user` global trước khi xác nhận membership; tránh lộ name/email qua arbitrary user ID.
- Workspace Timesheet hiện tại phải được siết Owner/Admin nếu sản phẩm xác định đây là manager view.
- `GET /me` lấy user từ session, không nhận `userId` query/param.

### 12.3. Ignore privacy contract

- Monitoring API không trả time entries của ignored user trong effective range.
- Ignore List API chỉ trả identity tối thiểu, reason, effective dates và actor metadata cần thiết.
- Không log reason/time-entry description vào application logs/metrics.
- Export phải áp dụng cùng ignore filter như API, không có đường vòng frontend.
- Raw task activity vẫn có time log vì đó là dữ liệu nghiệp vụ đã được user tạo; UI cần mô tả rõ để không hứa “xóa dấu vết”.

### 12.4. Audit events

| Event | Nội dung snapshot tối thiểu |
|---|---|
| `time_log_policy.created` | workspace, policy, effective range, actor |
| `time_log_policy.updated` | old/new policy version, actor |
| `time_log_ignore.created` | target user, reason, effective range, actor |
| `time_log_ignore.updated` | old/new reason/range, actor |
| `time_log_ignore.ended` | target, prior/new effectiveTo, actor |
| `time_log_monitoring.recomputed` | range, actor, runId, reason |
| `time_log_monitoring.exported` | range/filter/count, actor; không lưu file content |

### 12.5. Privacy principles

- Data minimization: chỉ dùng time entry user đã chủ động nhập.
- Purpose limitation: UI/copy gọi đây là time-log compliance, không gọi employee surveillance.
- Explainability: mỗi trạng thái có expected/logged/gap/deadline/policy version.
- No automated punishment: hệ thống cảnh báo, không tự khóa account/task/quyền.

---

## 13. Observability & vận hành

### 13.1. Metrics nên có

- `time_log_monitoring_evaluation_runs_total{status,trigger}`.
- `time_log_monitoring_evaluation_duration_seconds`.
- `time_log_monitoring_evaluated_user_days_total`.
- `time_log_monitoring_summary_total{status}`.
- `time_log_monitoring_ignored_members_total`.
- `time_log_monitoring_recompute_queue_age_seconds`.
- `time_log_monitoring_anomaly_total{flag}`.
- `time_log_monitoring_notification_total{type,status}` (phase sau).
- Tuổi của summary open/finalized chưa cập nhật gần nhất.

Không dùng `userId`, email hoặc workspaceId làm metric label cardinality cao; những định danh này chỉ nằm trong structured log có access control.

### 13.2. Structured logs

Log vận hành tối thiểu:

```text
event=monitoring_run_completed
runId=...
workspaceId=...
trigger=scheduled
from=2026-08-11
to=2026-08-11
processedUsers=42
processedDays=42
durationMs=...
```

Không log description của time entry hoặc reason ignore ở mức info.

### 13.3. Cảnh báo vận hành

- Scheduler không có run thành công vượt 2 chu kỳ.
- Monitoring run `processing` quá lease timeout.
- Tỷ lệ `failed` tăng đột biến.
- Summary chưa finalized quá deadline + SLA.
- Workspace có Monitoring bật nhưng không có policy active.
- Phát hiện duration unit anomaly sau migration.

### 13.4. Công cụ vận hành

- Trang/run detail nội bộ: status, range, processed count, last error.
- Nút retry failed run.
- Manual recompute range giới hạn.
- Preview ảnh hưởng trước policy/ignore retroactive.
- Feature flag rollout theo workspace trước khi bật global.

---

## 14. Ma trận edge case

| # | Tình huống | Hành vi hệ thống |
|---|---|---|
| E1 | User không log gì và đã qua deadline | `missing`, gap = expected. |
| E2 | User có log nhưng thiếu quá tolerance | `under_logged`. |
| E3 | Thiếu trong tolerance | `complete`, gap thực tế vẫn có thể hiển thị nhưng compliance đạt. |
| E4 | Log vượt target + threshold | `over_logged`; rate KPI cap 100%. |
| E5 | Ngày chưa qua deadline | `not_due`, không gửi reminder thiếu. |
| E6 | Non-working day không có log | `non_working_day`, expected = 0. |
| E7 | Non-working day có log | `non_working_day` + flag `worked_non_working_day`; logged vẫn hiển thị. |
| E8 | User nằm trong ignore range | Không summary/aggregate/detail/notification. |
| E9 | Ignore bắt đầu giữa tuần | Chỉ ngày từ `effectiveFrom` bị loại; ngày trước đó giữ nguyên. |
| E10 | Ignore hết hạn | User quay lại candidate từ ngày kế tiếp; không backfill ngày ignore. |
| E11 | Admin cố ignore Owner/Admin | 403; chỉ Owner được thao tác target privileged role. |
| E12 | Admin tự ignore | 403. |
| E13 | User rời workspace | Không tạo summary mới; lịch sử theo retention hiện hành. |
| E14 | User join giữa kỳ | Không expected cho ngày trước `joinedAt`; ngày join xử lý theo quyết định Q3. |
| E15 | Policy không tồn tại/overlap | Không đánh giá; configuration error + alert; write policy overlap trả 409. |
| E16 | Timezone policy đổi | Version mới effective future; lịch sử giữ policy cũ. |
| E17 | Entry `duration=0/null` | Không cộng; flag `invalid_duration`. |
| E18 | Entry dài hơn maxEntry | Vẫn cộng; flag `excessive_entry`. |
| E19 | Entry có end < start | Không cộng; flag `invalid_time_range`. |
| E20 | Entry qua nửa đêm | MVP gán ngày start + flag `cross_midnight`. |
| E21 | User log sau deadline | Recompute, cộng duration, flag `late_submission`; không thu hồi notification cũ. |
| E22 | Entry bị sửa từ ngày A sang ngày B | Recompute cả A và B. |
| E23 | Entry bị xóa | Recompute ngày cũ từ source-of-truth. |
| E24 | Nhiều API instance chạy scheduler | DB lease/advisory lock đảm bảo một workspace run active. |
| E25 | Event handler lỗi | Scheduler safety net recompute trong chu kỳ sau. |
| E26 | Range custom bao gồm ngày tương lai | Future days trả `not_due` hoặc bị clip theo API contract. |
| E27 | User thuộc nhiều team | Chỉ xuất hiện một lần; team filter là membership filter, không nhân summary. |
| E28 | Private project | Owner/Admin Monitoring aggregate theo quyền workspace override; member self-view chỉ dữ liệu họ được phép thấy theo policy sản phẩm. |
| E29 | `time_entry.user_id` null | Không thuộc compliance; raw legacy data không gán cho user. |
| E30 | DST đổi giờ | Deadline dựng theo local timezone; test ambiguous/nonexistent local time. |
| E31 | Manual recompute range quá lớn | 400 hoặc chia background batches; không giữ HTTP transaction dài. |
| E32 | Ignore retroactive trùng summary finalized | Query loại theo range; rewrite chỉ khi Owner xác nhận recompute. |

---

## 15. Phương án thay thế đã cân nhắc

| Phương án | Mô tả | Ưu | Nhược | Kết luận |
|---|---|---|---|---|
| **A. Chỉ mở rộng Timesheet frontend** | Tải raw entries rồi tính Missing/Under ở browser | Nhanh làm demo | Không bảo mật; logic lệch giữa client/export; query nặng; ignore dễ bypass | Loại |
| **B. Tính động toàn bộ ở mỗi API request** | Không có summary table | Không cần scheduler/schema summary | Chậm khi range/user lớn; policy đổi làm lịch sử biến động; khó notification/idempotency | Không chọn làm kiến trúc chính |
| **C. Compliance Engine + Daily Summary + Ignore List** | Compute/upsert theo ngày, effective policy/ignore | Nhanh, giải thích được, audit/recompute/notification tốt | Thêm bảng + scheduler | **CHỌN** |
| **D. Chỉ thêm `is_time_tracking_ignored` vào workspace_member** | Boolean đơn giản | Ít schema/code | Không reason, actor, thời hạn, lịch sử; khó audit | Loại |
| **E. Xóa/không lưu time_entry của ignored user** | Ignore tác động dữ liệu gốc | “Không theo dõi” tuyệt đối | Mất activity/audit, phá task totals, destructive | **Loại** |
| **F. Queue/Worker riêng** | Đánh giá qua service/worker độc lập | Scale lớn | Thêm hạ tầng sớm; Croner + DB lease đủ cho MVP | Để dành nâng cấp |
| **G. Dùng Attendance làm nguồn expected** | So time log với hiện diện | Có insight sâu | Phụ thuộc module khác, privacy/rule phức tạp | Phase analytics sau, không phải MVP |

> **Tại sao chọn C**: C cân bằng tốt giữa độ đúng, hiệu năng và khả năng giải thích mà vẫn tái sử dụng hạ tầng hiện có. Daily Summary không thay thế raw Time Entry; nó là projection có thể recompute.

---

## 16. Lộ trình triển khai (Rollout)

### 16.1. Các phase nền tảng và MVP

| Phase | Nội dung | Kết quả |
|---|---|---|
| **P0 — Data correctness & authorization** | Chuẩn hóa duration phút + backfill; test timezone; siết Workspace Timesheet/Employee detail về Owner/Admin; validate target membership | Dữ liệu và quyền đủ tin cậy |
| **P1 — Policy + Ignore List** | Migration policy/ignore; API CRUD; effective-range validation; audit; Settings UI | Owner/Admin cấu hình được đối tượng cần monitor |
| **P2 — Compliance Engine + Summary** | Daily summary, status/flags, event recompute, scheduler + lease, monitoring run | Có projection đúng và idempotent |
| **P3 — Monitoring Dashboard** | Overview cards/table/filter; member detail/calendar; ignored tab; member self-view tùy policy | MVP end-to-end |
| **P4 — Notification & Digest** | Member reminder, manager daily/weekly digest, delivery idempotency | Chủ động nhắc thiếu time |
| **P5 — Advanced policy** | Holiday, leave, team/user override, part-time schedule, cross-midnight split | Phủ trường hợp nhân sự thực tế |
| **P6 — Analytics/Export** | Trend, CSV export, Attendance comparison read-only, retention controls | Báo cáo nâng cao |

### 16.2. Feature flag rollout

Đề xuất feature flag cấp deployment và cấp workspace:

```text
ENABLE_TIME_LOG_MONITORING=true|false
workspace policy tồn tại + is_enabled=true
```

Rollout:

1. Deploy schema/code với global flag off.
2. Chạy backfill duration + báo cáo anomaly.
3. Bật cho một workspace pilot.
4. Chạy shadow calculation 1–2 tuần, chưa gửi notification.
5. So sánh Monitoring với manual report.
6. Chốt tolerance/deadline.
7. Bật dashboard; notification sau khi số liệu ổn định.

### 16.3. Tiêu chí nghiệm thu MVP

- Member không gọi được manager overview/member detail (`403`).
- Owner/Admin xem đúng monitored users, ignored users và totals.
- User trong ignore range không có summary/detail/notification và không tính KPI.
- User ignored vẫn tạo được time entry và xem My Time Logs.
- `duration=2.5h` được lưu/tính/display nhất quán là 150 phút qua create/update.
- Local date/deadline đúng với `Asia/Ho_Chi_Minh` và ít nhất một timezone DST test.
- Missing chỉ xuất hiện sau deadline.
- Create/update/delete/late log recompute đúng ngày liên quan.
- Policy/ignore mutation có Audit Log.
- Scheduler chạy nhiều instance không tạo duplicate summary/run.
- Manual recompute cùng range nhiều lần cho kết quả giống nhau.

---

## 17. Rủi ro & câu hỏi mở

| # | Vấn đề | Cần làm rõ / Đề xuất |
|---|---|---|
| Q1 | **Ignore có áp dụng cả Workspace Timesheet raw hay chỉ Monitoring?** | Đề xuất: Monitoring luôn loại; Workspace Timesheet mặc định cũng ẩn ignored user nếu yêu cầu là “không theo dõi”. Task activity và self log vẫn giữ. Cần Product chốt. |
| Q2 | Owner/Admin có thuộc diện monitor mặc định? | Đề xuất có; chỉ exempt qua ignore rõ ràng. |
| Q3 | User join giữa ngày có expected đủ ngày hay prorate? | MVP: bắt đầu expected từ ngày làm việc kế tiếp; tránh phạt ngày join. |
| Q4 | Deadline là ngày calendar hay working day tiếp theo? | Đề xuất working day tiếp theo; holiday cần phase sau. |
| Q5 | Admin được ignore những role nào? | Đề xuất chỉ `member`; Owner quản lý mọi role. |
| Q6 | Target ngày mặc định bao nhiêu giờ? | Không hard-code nghiệp vụ; seed UI default 480 phút nhưng Owner phải xác nhận khi bật. |
| Q7 | Có cho member xem compliance của chính mình? | Đề xuất có, điều khiển bởi `self_view_enabled`. |
| Q8 | Late log có cập nhật compliance lịch sử không? | Đề xuất có + flag late; notification cũ không thu hồi. |
| Q9 | Over-logged có phải vấn đề hay chỉ thông tin? | Đề xuất status riêng nhưng không xem là non-compliant mặc định; không giảm compliance rate. |
| Q10 | Entry qua nửa đêm phân bổ thế nào? | MVP gán ngày start; phase sau split. |
| Q11 | Dữ liệu cũ có entry `end_time` không đáng tin? | Chạy dry-run report trước migration, lưu count/range và backup theo quy trình DB hiện hành. |
| Q12 | Retention daily summary bao lâu? | Đề xuất 24 tháng, nhưng phụ thuộc policy nhân sự/pháp lý từng deployment. |
| Q13 | Notification gửi qua in-app, email hay Slack? | MVP không gửi; P4 ưu tiên in-app + digest, cấu hình theo workspace. |
| Q14 | Policy per team/user khi nào cần? | Chỉ làm sau khi có nhu cầu part-time/ca khác; schema versioned cho phép mở rộng. |
| Q15 | Có cần ngày nghỉ lễ/nghỉ phép ngay MVP? | Nếu cần compliance chính thức, holiday calendar là bắt buộc; nếu pilot nội bộ, dùng ignore range tạm thời. |
| Q16 | `time_entry` có cần thêm trực tiếp `workspace_id`? | MVP chưa cần; join task/project bảo đảm source. Cân nhắc denormalize khi query volume lớn, kèm consistency constraint. |
| Q17 | Có cho Manager sửa log từ member detail? | Đề xuất không trong MVP; nếu làm phải có approval/audit riêng. |

---

## 18. Phụ lục: API contract & công thức

### 18.1. Ví dụ response Overview

```json
{
  "period": {
    "from": "2026-08-10",
    "to": "2026-08-16",
    "timezone": "Asia/Ho_Chi_Minh"
  },
  "stats": {
    "monitoredMembers": 20,
    "ignoredMembers": 3,
    "completeMembers": 15,
    "underLoggedMembers": 3,
    "missingMembers": 2,
    "expectedMinutes": 48000,
    "loggedMinutes": 43800,
    "gapMinutes": 4200,
    "complianceRate": 0.9125
  },
  "members": [
    {
      "user": {
        "id": "user_123",
        "name": "Nguyen Van A",
        "email": "a@example.com"
      },
      "expectedMinutes": 2400,
      "loggedMinutes": 2280,
      "gapMinutes": 120,
      "status": "under_logged",
      "flags": ["late_submission"],
      "lastLogAt": "2026-08-14T09:12:00.000Z"
    }
  ]
}
```

Ignored identities trả ở collection riêng, không kèm logged/expected/detail:

```json
{
  "ignoredMembers": [
    {
      "user": { "id": "user_bot", "name": "Automation Bot" },
      "reason": "Service account",
      "effectiveFrom": "2026-08-01",
      "effectiveTo": null
    }
  ]
}
```

### 18.2. Công thức chuẩn

```text
expectedMinutes = isWorkingDay ? policy.requiredMinutesPerDay : 0

loggedMinutes = SUM(valid time_entry.duration in localDate)

gapMinutes = MAX(expectedMinutes - loggedMinutes, 0)

rawRate = expectedMinutes == 0 ? null : loggedMinutes / expectedMinutes

complianceRate = rawRate == null ? null : MIN(rawRate, 1.0)
```

Status:

```text
if nonWorkingDay:
  non_working_day
else if now < deadline:
  not_due
else if loggedMinutes == 0:
  missing
else if loggedMinutes < expectedMinutes - allowedVarianceMinutes:
  under_logged
else if loggedMinutes > expectedMinutes + overLoggedThresholdMinutes:
  over_logged
else:
  complete
```

### 18.3. Domain error codes đề xuất

| HTTP | Code | Trường hợp |
|---:|---|---|
| 400 | `INVALID_MONITORING_POLICY` | Working days/timezone/minutes không hợp lệ. |
| 400 | `INVALID_EFFECTIVE_RANGE` | `effectiveTo < effectiveFrom`. |
| 403 | `WORKSPACE_ADMIN_REQUIRED` | Member gọi manager endpoint. |
| 403 | `CANNOT_IGNORE_PRIVILEGED_MEMBER` | Admin ignore Owner/Admin. |
| 403 | `CANNOT_IGNORE_SELF` | Admin tự ignore. |
| 404 | `WORKSPACE_MEMBER_NOT_FOUND` | Target không thuộc workspace. |
| 404 | `MONITORING_POLICY_NOT_FOUND` | Workspace chưa cấu hình policy. |
| 404 | `IGNORE_ENTRY_NOT_FOUND` | Ignore id không thuộc workspace. |
| 409 | `MONITORING_POLICY_OVERLAP` | Policy effective ranges overlap. |
| 409 | `IGNORE_RANGE_OVERLAP` | User đã có ignore range overlap. |
| 409 | `MONITORING_RUN_IN_PROGRESS` | Manual recompute trùng range/workspace. |

### 18.4. Query shape rút gọn

Candidate selection phải loại ignore ở DB/service boundary:

```sql
SELECT wm.user_id
FROM workspace_member wm
WHERE wm.workspace_id = :workspaceId
  AND NOT EXISTS (
    SELECT 1
    FROM time_log_monitoring_ignore i
    WHERE i.workspace_id = wm.workspace_id
      AND i.user_id = wm.user_id
      AND i.effective_from <= :localDate
      AND (i.effective_to IS NULL OR i.effective_to >= :localDate)
  );
```

Aggregate time entry luôn scope qua project workspace:

```sql
SELECT te.user_id, SUM(te.duration)
FROM time_entry te
JOIN task t ON t.id = te.task_id
JOIN project p ON p.id = t.project_id
WHERE p.workspace_id = :workspaceId
  AND te.user_id = ANY(:candidateUserIds)
  AND te.start_time >= :utcStart
  AND te.start_time < :utcEnd
  AND te.duration > 0
GROUP BY te.user_id;
```

### 18.5. Vị trí code dự kiến

```text
apps/api/src/time-log-monitoring/
  index.ts
  controllers/
    get-overview.ts
    get-member-detail.ts
    get-policy.ts
    update-policy.ts
    get-ignore-list.ts
    create-ignore.ts
    update-ignore.ts
    end-ignore.ts
    request-recompute.ts
  services/
    compliance-engine.ts
    candidate-members.ts
    policy-resolver.ts
    ignore-resolver.ts
    scheduler.ts
  types.ts

apps/web/src/routes/.../workspace/$workspaceId/
  time-log-monitoring.tsx

apps/web/src/routes/.../settings/workspace/
  time-log-monitoring.tsx
```

---

> **Tóm tắt**: Thêm một lớp **Time Log Compliance** độc lập với raw Timesheet, dùng policy có hiệu lực theo thời gian để tính Expected/Logged/Gap theo local date, lưu projection vào Daily Summary và chỉ cho Workspace Owner/Admin xem toàn workspace. **Ignore List được enforce ở backend trước bước aggregate**, có reason/effective range/audit, bảo đảm user được ignore không bị đánh giá, không xuất hiện trong Monitoring và không nhận notification; time entry gốc vẫn được giữ để không phá dữ liệu task và lịch sử cá nhân. Trước khi rollout phải chuẩn hóa duration về phút và khép lỗ hổng phân quyền của Workspace Timesheet.
