# SOLUTION DESIGN — TÍNH NĂNG ATTENDANCE (CHẤM CÔNG) CHO KANEO

> Phiên bản: 1.1 — Trạng thái: **DRAFT / In Review** — đã đối chiếu package mẫu `20260810-022625-csv`
> Tài liệu nguồn: [`docs/attendance-feature-brainstorm.md`](../docs/attendance-feature-brainstorm.md)
> UX tham chiếu: [`doc/attendance-prototype.html`](../doc/attendance-prototype.html)
> Phương án đã chốt: **Kaneo chủ động Pull file ZIP export từ WiseEye Receiver, giải nén an toàn theo allowlist CSV, rồi đồng bộ theo lịch + cho phép Admin/Owner chạy thủ công**
> Phạm vi quyền: **Admin/Owner xem và quản lý toàn workspace; Member chỉ xem, export và yêu cầu điều chỉnh dữ liệu của chính mình**
> Nguồn sự thật: **raw attendance event bất biến**; mapping, daily summary và trạng thái là dữ liệu dẫn xuất có thể tính lại
> Phạm vi MVP: đồng bộ Device User + sự kiện check-in/out, mapping Device User → Kaneo User, bảng công ngày/tháng, màn cá nhân, export CSV và xử lý dữ liệu thiếu cơ bản

---

## MỤC LỤC

1. [PR/FAQ](#1-prfaq)
2. [Bối cảnh & phát biểu vấn đề](#2-bối-cảnh--phát-biểu-vấn-đề)
3. [Mục tiêu & Không-mục-tiêu (Goals / Non-goals)](#3-mục-tiêu--không-mục-tiêu)
4. [Thuật ngữ (Glossary)](#4-thuật-ngữ)
5. [Tổng quan kiến trúc](#5-tổng-quan-kiến-trúc)
6. [Thay đổi mô hình dữ liệu](#6-thay-đổi-mô-hình-dữ-liệu)
7. [Bản đồ ánh xạ field WiseEye → Kaneo](#7-bản-đồ-ánh-xạ-field-wiseeye--kaneo)
8. [Chiến lược tổng hợp ngày công & tính trạng thái](#8-chiến-lược-tổng-hợp-ngày-công--tính-trạng-thái)
9. [Luồng dữ liệu (Data Flow)](#9-luồng-dữ-liệu-data-flow)
10. [Topology triển khai & kết nối mạng](#10-topology-triển-khai--kết-nối-mạng)
11. [Độ tin cậy: thứ tự, retry, idempotency](#11-độ-tin-cậy-thứ-tự-retry-idempotency)
12. [Bảo mật & quyền riêng tư](#12-bảo-mật--quyền-riêng-tư)
13. [Observability & vận hành](#13-observability--vận-hành)
14. [Ma trận edge case](#14-ma-trận-edge-case)
15. [Phương án thay thế đã cân nhắc](#15-phương-án-thay-thế-đã-cân-nhắc)
16. [Lộ trình triển khai (Rollout)](#16-lộ-trình-triển-khai-rollout)
17. [Rủi ro & câu hỏi mở](#17-rủi-ro--câu-hỏi-mở)
18. [Phụ lục: hợp đồng WiseEye Receiver & API Kaneo](#18-phụ-lục-hợp-đồng-wiseeye-receiver--api-kaneo)

---

## 1. PR/FAQ

### 1.1. Press Release (giả định ngày ra mắt)

**Kaneo Attendance — xem dữ liệu chấm công, bảng công và bất thường ngay trong workspace.**

Từ hôm nay, Admin/Owner có thể kết nối Kaneo với WiseEye Receiver, chủ động **Đồng bộ** Device User và sự kiện check-in/check-out, sau đó liên kết ID trên máy chấm công với đúng tài khoản Kaneo. Dữ liệu sau khi mapping tự động xuất hiện trong tổng quan hôm nay, bảng công tháng và trang chi tiết nhân viên. Mỗi thành viên có màn **Chấm công của tôi** để xem giờ vào/ra, lịch sử, ngày đi muộn hoặc thiếu dữ liệu và gửi yêu cầu điều chỉnh. Kaneo giữ nguyên dữ liệu nguồn, chống nhập trùng, lưu audit cho thao tác quản trị và không cho user xem dữ liệu chấm công của người khác.

### 1.2. FAQ

**Q: Kaneo lấy dữ liệu chấm công bằng cách nào?**  
Kaneo **chủ động pull một file ZIP export** từ WiseEye Receiver theo lịch mặc định 30 phút/lần. Mỗi run tải ZIP vào thư mục tạm, kiểm tra checksum/size, giải nén an toàn và chỉ đọc các CSV nằm trong allowlist. Admin/Owner có thể bấm **Đồng bộ** để chạy ngay. WiseEye Receiver không cần gọi inbound vào Kaneo trong MVP.

**Q: Nút “Đồng bộ” có còn upload CSV thủ công không?**  
Không trong luồng chính. Nút này yêu cầu Kaneo lấy Device User và sự kiện mới từ nguồn đã cấu hình. Upload file thủ công có thể được bổ sung như công cụ phục hồi, nhưng không thuộc MVP.

**Q: Device User chưa mapping thì dữ liệu có bị mất không?**  
Không. Raw event vẫn được lưu với Device User tương ứng nhưng chưa gán `user_id`, chưa xuất hiện trong bảng công cá nhân. Sau khi Admin mapping, hệ thống resolve lại lịch sử và tính lại daily summary.

**Q: Một Kaneo User có thể có nhiều Device User ID không?**  
Có, ví dụ cùng nhân viên có ID khác nhau ở hai database/site hoặc nguồn WiseEye độc lập. Trong cùng package/database, một `UserEnrollNumber` vẫn là một Device User dù event đến từ nhiều máy. Mỗi Device User chỉ map tới tối đa một Kaneo User tại một thời điểm; một Kaneo User có thể nhận nhiều mapping.

**Q: Member có xem dữ liệu người khác không?**  
Không. Member chỉ truy cập endpoint `/me/*`. Endpoint manager, mapping, cấu hình nguồn và sync đều bắt buộc role `owner` hoặc `admin` ở API, không chỉ ẩn nút trên UI.

**Q: Attendance có giống Time Logs/Timesheet hiện tại không?**  
Không. Attendance mô tả **thời gian hiện diện** từ thiết bị; Time Entry mô tả **thời gian log vào task/project**. Hai module lưu riêng. Màn phân tích có thể so sánh hai số liệu nhưng không đồng nhất chúng và không mặc định dùng chênh lệch để đánh giá hiệu suất.

**Q: Kaneo có tự tính lương, phép và tăng ca không?**  
Không trong MVP. MVP cung cấp dữ liệu hiện diện, trạng thái và export; payroll, leave balance và quy trình overtime là non-goal.

**Q: Nếu sync chạy lại cùng một ZIP thì có tạo dữ liệu trùng không?**  
Không. Sync có idempotency ở hai lớp: hash/ETag của **ZIP** và fingerprint của từng row `CheckInOut.csv`. Pipeline chấp nhận delivery at-least-once nhưng effect trong DB là một lần.

**Q: File nào trong ZIP thực sự chứa dữ liệu chấm công?**  
`CheckInOut.csv` là nguồn sự kiện chấm công; `UserInfo.csv` là danh mục nhân viên trên thiết bị; `Machines.csv` là danh mục máy. `RelationDept.csv`, `Schedule.csv`, `Shifts.csv`, `WSchedules.csv`, `InOutArr.csv` và `Weekend.csv` chỉ là metadata hỗ trợ. Các file template vân tay/ảnh/quản trị không được ingest.

**Q: Yêu cầu điều chỉnh có sửa raw event không?**  
Không. Raw event là bất biến. Yêu cầu được duyệt trở thành override khi tính daily summary, có reviewer và audit log; dữ liệu gốc vẫn giữ để đối soát.

---

## 2. Bối cảnh & phát biểu vấn đề

### 2.1. Hiện trạng

- Luồng hiện tại: **Thiết bị vân tay → PC kế toán/WiseEye → tool upload EC2 → convert `.mdb` thành một ZIP chứa thư mục CSV → Kaneo download, unzip và đọc các file cần thiết**.
- Kaneo là monorepo gồm API Hono, Web React/TanStack Router, PostgreSQL/Drizzle, Better Auth organization và Croner scheduler.
- Workspace đã có role `owner`, `admin`, `member`; đã có `team`, `workspace_member`, audit log, cơ chế mã hóa secret và module Time Entry.
- Chưa có domain Attendance, chưa lưu raw clock event, chưa có mapping Device User, daily summary, cấu hình ca làm hoặc workflow điều chỉnh.
- Prototype hiện tại định nghĩa hai trải nghiệm riêng:
  - **Manager Attendance**: Tổng quan hôm nay, Bảng công, Phân tích, Mapping nhân viên và nút Đồng bộ.
  - **My Attendance**: trạng thái hôm nay, policy, thống kê tháng, lịch sử, lịch tháng và yêu cầu điều chỉnh.

### 2.2. Vấn đề cần giải quyết

1. CSV chứa ID/tên từ máy chấm công, không bảo đảm trùng với `user.id`/email Kaneo.
2. Dữ liệu có thể được tải lại nhiều lần, đến trễ, thiếu event hoặc sai thứ tự; cần ingest bền vững và không trùng.
3. Cần tổng hợp event rời rạc thành ngày công nhanh để phục vụ UI theo ngày/tháng.
4. Quy tắc đi muộn, về sớm, ca qua đêm, ngày nghỉ và timezone không thể hard-code toàn hệ thống.
5. Attendance là dữ liệu nhân sự nhạy cảm; kiểm soát quyền phải nằm ở API và chống IDOR.
6. Mapping thay đổi phải đưa lịch sử về đúng user và tính lại summary mà không phá dữ liệu gốc.
7. Scheduler có thể chạy trên nhiều API instance; không được để hai instance sync cùng source đồng thời.
8. User cần cơ chế yêu cầu sửa dữ liệu nhưng không được tự ý thay raw event.
9. Archive chứa nhiều bảng của WiseEye, bao gồm dữ liệu sinh trắc/credential không liên quan; parser phải dùng allowlist, không ingest cả thư mục.
10. Dữ liệu mẫu không có event type vào/ra đáng tin cậy: `OriginType` có `I/O/OTI` nhưng không phản ánh vị trí check-in/check-out nhất quán.

### 2.3. Vì sao chọn Pull + raw event + summary dẫn xuất

- **Pull ZIP** không yêu cầu sửa WiseEye Receiver để gọi webhook, không mở inbound mới và cho Kaneo kiểm soát lịch chạy.
- **Raw event bất biến** bảo toàn bằng chứng nguồn, cho phép đổi policy/mapping rồi tính lại.
- **Daily summary materialized** tránh scan toàn bộ event mỗi lần mở dashboard hoặc bảng tháng.
- **Mapping tách riêng** giải quyết Device User không ổn định mà không ép sửa tài khoản Kaneo.
- **Sync run + DB lease** cung cấp retry, quan sát và an toàn đa instance mà chưa cần thêm message broker/worker riêng.

---

## 3. Mục tiêu & Không-mục-tiêu

### 3.1. Mục tiêu (Goals)

- G1. Đồng bộ Device User và raw clock event từ WiseEye Receiver theo lịch; hỗ trợ Admin/Owner trigger thủ công.
- G2. Ingest idempotent; chạy lại file/event không sinh trùng và không làm sai summary.
- G3. Admin/Owner map/sửa mapping Device User → Kaneo User, có fuzzy suggestion và backfill lịch sử.
- G4. Admin/Owner xem tổng quan workspace, bảng công ngày/tháng, chi tiết nhân viên, bất thường và export.
- G5. Member xem trạng thái hôm nay, lịch sử, lịch tháng, stats và export **chỉ dữ liệu của mình**.
- G6. Tính first in, last out, work minutes, break minutes và trạng thái theo policy có timezone/effective date.
- G7. Giữ raw event bất biến; daily summary có thể recompute theo mapping, policy hoặc adjustment.
- G8. User gửi yêu cầu điều chỉnh; Admin/Owner duyệt/từ chối, có audit trail.
- G9. Tái sử dụng `workspaceAccess`, `requireWorkspaceAdmin`, `audit_log`, util mã hóa secret, Croner và conventions feature folder của Kaneo.
- G10. Tách Attendance khỏi Time Entry nhưng cho phép aggregate read-only để so sánh ở tab Phân tích.
- G11. Download/unzip an toàn: chống Zip Slip/zip bomb, giới hạn kích thước và chỉ extract/read file trong allowlist.
- G12. Hỗ trợ strategy tổng hợp theo source; WiseEye ZIP hiện tại dùng **first/last boundary**, không dựa vào `OriginType` để gán in/out.

### 3.2. Không-mục-tiêu (Non-goals)

- N1. Tính lương, khấu trừ, thuế hoặc xuất payroll.
- N2. Quản lý số dư phép và phê duyệt nghỉ phép hoàn chỉnh.
- N3. Đánh giá năng suất dựa trên thời gian hiện diện hoặc chênh lệch Time Logs.
- N4. Thay thế phần mềm/firmware của máy chấm công.
- N5. Đồng bộ real-time sub-second. Mục tiêu MVP là tối đa một chu kỳ 30 phút hoặc chạy thủ công.
- N6. Sửa/xóa raw event từ UI thông thường.
- N7. Upload `.mdb` hoặc CSV trực tiếp trên UI manager trong MVP.
- N8. Overtime/ca phức tạp, geofence, mobile check-in và face recognition trong MVP.
- N9. Team leader xem toàn team trong MVP; chỉ `owner/admin` có quyền manager. Có thể mở rộng bằng permission riêng sau.

---

## 4. Thuật ngữ

| Thuật ngữ | Ý nghĩa |
|---|---|
| **WiseEye Receiver** | Service trên EC2 nhận/convert dữ liệu WiseEye thành CSV/API để Kaneo pull. |
| **Export ZIP** | Archive một lần xuất từ WiseEye; sau giải nén chứa nhiều CSV tương ứng các bảng nguồn. |
| **CSV allowlist** | Danh sách file Kaneo được phép extract/parse; các file ngoài danh sách bị bỏ qua. |
| **Attendance Source** | Cấu hình nguồn chấm công của một workspace: URL, credential, timezone, lịch sync. |
| **Device User** | Người dùng theo định danh của nguồn/thiết bị, chưa chắc tương ứng tài khoản Kaneo. |
| **Mapping** | Liên kết một Device User với một Kaneo User. |
| **Raw Event** | Một sự kiện nguồn bất biến: check-in, check-out, break-start, break-end hoặc unknown. |
| **Event fingerprint** | Khóa ổn định dùng chống trùng khi nguồn không cung cấp event ID. |
| **Sync Run** | Một lần đồng bộ scheduled/manual/backfill với trạng thái, cursor và số liệu kết quả. |
| **Cursor/Watermark** | Mốc WiseEye đã xử lý thành công; chỉ advance sau khi commit dữ liệu. |
| **Daily Summary** | Bản tổng hợp materialized theo `workspace + user + local date`. |
| **Attendance Policy** | Quy tắc ca: timezone, giờ chuẩn, grace period, break, ngày làm và hiệu lực. |
| **Incomplete** | Ngày có event nhưng không tạo được cặp vào/ra hợp lệ hoặc thiếu check-out. |
| **In progress** | Đã check-in và ngày/ca hiện tại chưa có check-out; là trạng thái tạm thời. |
| **Adjustment** | Yêu cầu của user đề nghị bổ sung/sửa giờ; không thay raw event. |
| **Backfill/Recompute** | Resolve lại user và tính lại summary cho dữ liệu quá khứ. |
| **At-least-once ingest** | Một event có thể được tải nhiều lần nhưng unique fingerprint bảo đảm effect một lần. |
| **First/last boundary** | Với source không có hướng in/out tin cậy: mốc sớm nhất trong ngày là check-in, muộn nhất là check-out; các mốc giữa chỉ giữ làm raw. |

---

## 5. Tổng quan kiến trúc

### 5.1. Sơ đồ thành phần

```mermaid
flowchart LR
  subgraph Office["Mạng văn phòng"]
    Device["Thiết bị vân tay"]
    PC["PC kế toán + WiseEye"]
  end
  subgraph Receiver["EC2 / WiseEye Receiver"]
    Convert["MDB → ZIP export\n(chứa thư mục CSV)"]
    ReceiverAPI["ZIP Download/Manifest API"]
  end
  subgraph Kaneo["Kaneo"]
    Web["Kaneo Web\nManager + My Attendance"]
    API["Kaneo API\nAttendance module"]
    Scheduler["Croner Sync Coordinator"]
    Staging["Temporary staging\nvalidate + safe unzip + allowlist"]
    DB[("PostgreSQL\nraw + mapping + summary")]
  end

  Device --> PC --> Convert --> ReceiverAPI
  Scheduler -->|"pull ZIP qua HTTPS + source credential"| ReceiverAPI
  Scheduler --> Staging --> API
  API --> DB
  Web -->|"authenticated API"| API
```

> MVP không thêm Worker riêng. Attendance sync chạy trong API process qua Croner nhưng dùng **DB lease/advisory lock theo source**, nên nhiều API instance không chạy trùng. Khi lưu lượng tăng, coordinator có thể tách thành process riêng mà không đổi schema/API công khai.

### 5.2. Nguyên tắc thiết kế

- **Raw-first**: ingest `CheckInOut.csv` trước, derive sau; không biến CSV thành summary trực tiếp rồi bỏ dữ liệu nguồn.
- **Archive is untrusted input**: validate ZIP signature/checksum/size, cấm path traversal/symlink, giới hạn số file và tổng uncompressed bytes, chỉ đọc allowlist.
- **Workspace-scoped everywhere**: mọi bảng nghiệp vụ có `workspace_id`; mọi query kiểm tra membership/role.
- **Explicit manager vs self API**: không nhận `userId` tùy ý trên endpoint member.
- **Policy effective-dated**: summary biết policy nào được áp dụng tại ngày đó.
- **Immutable source, reversible derivation**: mapping/policy/adjustment thay đổi thì recompute, không sửa bằng chứng nguồn.
- **At-least-once + idempotency**: file có thể pull lại; DB unique biến effect thành exactly-once ở tầng lưu trữ.
- **Không giữ HTTP transaction dài**: manual sync tạo/claim Sync Run và trả `202`; UI poll trạng thái.
- **Audit mọi mutation nhạy cảm**: source config, mapping, adjustment approval và export workspace.

### 5.3. Module và API công khai

Tạo feature folder `apps/api/src/attendance/` theo pattern router + controllers:

| Method & path | Quyền | Vai trò |
|---|---|---|
| `GET /attendance/workspaces/:workspaceId/overview` | Owner/Admin | Stats và danh sách tình trạng ngày chọn; filter `date`, `teamId`, `status`. |
| `GET /attendance/workspaces/:workspaceId/calendar` | Owner/Admin | Matrix user × ngày; filter `from`, `to`, `teamId`, `userId`. |
| `GET /attendance/workspaces/:workspaceId/records` | Owner/Admin | Raw/detail đã resolve; dùng cho drawer và điều tra. |
| `GET /attendance/workspaces/:workspaceId/analytics` | Owner/Admin | Aggregate Attendance + Time Entry read-only. |
| `GET /attendance/workspaces/:workspaceId/device-users` | Owner/Admin | Danh sách Device User gồm mapped/unmapped. |
| `POST /attendance/workspaces/:workspaceId/mappings` | Owner/Admin | Tạo mapping. |
| `PATCH /attendance/workspaces/:workspaceId/mappings/:id` | Owner/Admin | Đổi Kaneo User của mapping. |
| `DELETE /attendance/workspaces/:workspaceId/mappings/:id` | Owner/Admin | Unmap; không xóa raw event. |
| `POST /attendance/workspaces/:workspaceId/sync-runs` | Owner/Admin | Trigger sync manual/backfill; trả `202 { id }`. |
| `GET /attendance/workspaces/:workspaceId/sync-runs/:id` | Owner/Admin | Poll tiến trình sync. |
| `GET/PUT /attendance/workspaces/:workspaceId/source` | Owner/Admin | Xem/cập nhật source config; response không lộ secret. |
| `GET /attendance/workspaces/:workspaceId/export` | Owner/Admin | Export workspace theo filter. |
| `GET /attendance/workspaces/:workspaceId/me/overview` | Member | Trạng thái hôm nay, policy và stats của session user. |
| `GET /attendance/workspaces/:workspaceId/me/calendar` | Member | Lịch/thống kê tháng của session user. |
| `GET /attendance/workspaces/:workspaceId/me/records` | Member | Lịch sử của session user; không có `userId` param. |
| `GET /attendance/workspaces/:workspaceId/me/export` | Member | Export dữ liệu chính mình. |
| `GET/POST /attendance/workspaces/:workspaceId/me/adjustments` | Member | Xem/gửi yêu cầu điều chỉnh của mình. |
| `GET /attendance/workspaces/:workspaceId/adjustments` | Owner/Admin | Inbox yêu cầu điều chỉnh. |
| `POST /attendance/workspaces/:workspaceId/adjustments/:id/review` | Owner/Admin | Approve/reject với review note. |

Middleware chuẩn:

1. `workspaceAccess.fromParam("workspaceId")` xác nhận membership.
2. Endpoint manager gọi thêm `requireWorkspaceAdmin(c.get("userId"), workspaceId)`.
3. Endpoint `/me/*` lấy `userId` từ context, **không tin `userId` từ query/body**.

### 5.4. Sync coordinator & Receiver adapter

`apps/api/src/scheduler/sync-attendance.ts` chạy mỗi 5 phút để tìm source có `next_sync_at <= now`; interval thực tế của source mặc định 30 phút.

```mermaid
flowchart TD
  C["Cron/manual tạo Sync Run"] --> L{"Claim lease theo source"}
  L -- "Không claim được" --> E["Bỏ qua: source đang chạy"]
  L -- "Claim được" --> F["Receiver adapter download ZIP"]
  F --> V["Validate ZIP + safe extract allowlist\nvào thư mục tạm riêng của run"]
  V --> P["Parse UserInfo/Machines trước\nrồi CheckInOut theo batch"]
  P --> U["Upsert Device User + insert Raw Event ON CONFLICT DO NOTHING"]
  U --> R["Resolve mapping + recompute ngày bị ảnh hưởng"]
  R --> S["Commit cursor + run=succeeded/partial"]
  F --> X["run=failed + next retry"]
```

- Adapter MVP: `wiseeye_zip_http`.
- Receiver contract ưu tiên manifest/cursor; nếu chỉ có endpoint download latest ZIP, dùng `ETag` hoặc `archive_sha256` làm cursor.
- Required file: `CheckInOut.csv`. Recommended: `UserInfo.csv`, `Machines.csv`. Optional metadata: `RelationDept.csv`, `Schedule.csv`, `Shifts.csv`, `WSchedules.csv`, `InOutArr.csv`, `Weekend.csv`, `Holiday.csv`.
- Deny/ignore: `Template.csv`, `AttPhotos.csv`, `BadPhotos.csv`, `Administrator.csv`, `UserAccount.csv` và mọi blob/template sinh trắc.
- Extract vào thư mục tạm tạo riêng bằng `mkdtemp`; luôn cleanup trong `finally`. Không dùng tên folder bên trong ZIP làm đường dẫn tin cậy.
- Parse theo batch (đề xuất 1.000 rows) để giới hạn memory và thời gian transaction.
- `cursor` chỉ cập nhật sau khi raw event và recompute tương ứng commit thành công.

### 5.5. Frontend & route boundary

Prototype hiện tại được chuẩn hóa thành hai route:

```text
apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/
  attendance.tsx       # Owner/Admin: Overview, Calendar, Analytics, Mapping
  my-attendance.tsx    # mọi member: dữ liệu của chính mình
```

- Owner/Admin thấy cả hai nav item; member chỉ thấy **Chấm công của tôi**.
- UI manager không render nếu role không đủ, nhưng API vẫn là lớp bảo vệ quyết định.
- `Mapping nhân viên` là tab manager; nút **Đồng bộ** mở dialog chọn sync Device User, events hoặc backfill.
- Component UI triển khai bằng primitive hiện có của Kaneo/coss, dùng i18n thay vì hard-code tiếng Việt.

---

## 6. Thay đổi mô hình dữ liệu

> Quy ước: raw event và run là dữ liệu vận hành; summary là dữ liệu dẫn xuất. Tất cả timestamp nguồn lưu `timestamptz`; ngày công lưu theo local date của policy.

### 6.1. Tái sử dụng (KHÔNG đổi cấu trúc)

| Bảng/module có sẵn | Vai trò trong Attendance |
|---|---|
| `workspace`, `workspace_member` | Scope tenant và kiểm tra role owner/admin/member. |
| `user` | Kaneo User đích của mapping và chủ sở hữu dữ liệu cá nhân. |
| `team`, `team_member` | Filter manager và policy override theo team (phase sau). |
| `time_entry`, `task`, `project` | Aggregate read-only cho tab Phân tích; không FK từ Attendance sang Time Entry. |
| `audit_log` | Ghi mapping/source/adjustment/export actions. |
| `notification-preferences/secrets.ts` | Mã hóa API key/Basic secret của Receiver bằng AES-256-GCM. |
| Croner scheduler | Trigger scheduled sync và retry. |

### 6.2. Bảng MỚI #1 — `attendance_source`

| Cột | Kiểu | Ràng buộc / Ý nghĩa |
|---|---|---|
| `id` | text (CUID2) | PK |
| `workspace_id` | text | FK → `workspace.id`, cascade |
| `name` | text | VD `Máy chấm công VP Hà Nội` |
| `type` | text | MVP: `wiseeye_zip_http` |
| `base_url` | text | URL Receiver, không chứa credential |
| `auth_type` | text | `api_key` \| `basic` \| `none` (chỉ private network) |
| `credential_encrypted` | text nullable | Secret mã hóa `enc:v1:...` |
| `timezone` | text | IANA timezone, mặc định `Asia/Ho_Chi_Minh` |
| `aggregation_strategy` | text | MVP source này: `first_last_boundary`; tương lai có `explicit_in_out` |
| `sync_interval_minutes` | integer | Mặc định 30, min theo config hệ thống |
| `is_active` | boolean | Bật/tắt source |
| `cursor` | text nullable | Cursor/ETag/hash đã commit |
| `last_success_at` / `last_error_at` | timestamptz | Vận hành |
| `next_sync_at` | timestamptz | Scheduler chọn source đến hạn |
| `locked_by` / `locked_at` | text / timestamptz | Lease đa instance |
| `created_at` / `updated_at` | timestamptz | Chuẩn Kaneo |

**Ràng buộc MVP**: unique `(workspace_id, type, name)`. Cho phép nhiều source tương lai; UI MVP có thể giới hạn một source/workspace.

### 6.3. Bảng MỚI #2 — `attendance_sync_run`

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text | PK |
| `workspace_id` / `source_id` | text | FK scope |
| `trigger` | text | `scheduled` \| `manual` \| `backfill` |
| `requested_by_user_id` | text nullable | Null nếu scheduler |
| `status` | text | `queued` \| `running` \| `succeeded` \| `partial` \| `failed` |
| `cursor_before` / `cursor_after` | text nullable | Truy vết watermark |
| `archive_name` / `archive_sha256` | text nullable | Truy vết ZIP nguồn |
| `archive_size_bytes` / `uncompressed_size_bytes` | bigint nullable | Kiểm soát archive/zip bomb |
| `extracted_manifest` | jsonb nullable | Danh sách filename, row count, hash và trạng thái parse |
| `max_event_time` | timestamptz nullable | Event mới nhất trong archive; dùng freshness check |
| `device_users_seen` | integer | Số Device User đọc được |
| `events_seen/inserted/skipped/error` | integer | Thống kê ingest |
| `summaries_recomputed` | integer | Thống kê derive |
| `attempts` / `next_retry_at` | integer / timestamptz | Retry run lỗi tạm thời |
| `last_error` | text nullable | Lỗi đã sanitize |
| `started_at` / `finished_at` / `created_at` | timestamptz | Vận hành |

**Index**: `(source_id, status, created_at)`, `(status, next_retry_at)`, `(workspace_id, created_at desc)`.

### 6.4. Bảng MỚI #3 — `attendance_device_user`

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text | PK nội bộ |
| `workspace_id` / `source_id` | text | FK scope |
| `user_namespace` | text | Namespace ID nhân viên; sample dùng `default`. Chỉ đổi theo site/database khi Receiver trộn các namespace độc lập. |
| `external_user_id` | text | ID trên thiết bị, VD `001` |
| `display_name` | text nullable | Tên raw, VD `NGUYEN VAN A` |
| `employee_code` | text nullable | `UserInfo.UserFullCode`, VD `00001`; giữ dạng text |
| `enroll_name` / `called_name` | text nullable | Tên không dấu/tên gọi từ `UserInfo.csv`, hỗ trợ suggestion |
| `source_department_id` | text nullable | `UserInfo.UserIDD`; chỉ metadata/suggestion |
| `source_schedule_id` | text nullable | `UserInfo.SchID`; không tự động áp policy nếu chưa xác nhận |
| `first_seen_at` / `last_seen_at` | timestamptz | Quan sát nguồn |
| `is_active` | boolean | Device User còn hoạt động |
| `created_at` / `updated_at` | timestamptz | Chuẩn Kaneo |

**Ràng buộc**: unique `(source_id, user_namespace, external_user_id)`. Trong package hiện tại, `UserInfo.UserEnrollNumber` là danh mục user cấp database và event từ nhiều máy (nếu có) phải cùng trỏ tới một Device User; không tạo một mapping mới cho mỗi `MachineNo`. Nếu Receiver gộp nhiều database/site có không gian ID độc lập, adapter phải cấp namespace ổn định cho từng database/site.

### 6.5. Bảng MỚI #4 — `attendance_user_mapping`

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text | PK |
| `workspace_id` | text | FK scope |
| `device_user_id` | text | FK → `attendance_device_user.id`, unique |
| `user_id` | text | FK → `user.id` |
| `mapped_by_user_id` | text nullable | Admin/Owner thực hiện |
| `match_method` | text | `manual` \| `suggested_confirmed` |
| `match_score` | integer nullable | 0–100, chỉ hỗ trợ giải thích suggestion |
| `created_at` / `updated_at` | timestamptz | Chuẩn Kaneo |

Không unique `user_id`: một Kaneo User có thể có Device User ở nhiều source. Khi sửa mapping, audit lưu old/new user.

### 6.6. Bảng MỚI #5 — `attendance_event` (raw event)

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text | PK |
| `workspace_id` / `source_id` | text | FK scope |
| `device_user_id` | text | FK → `attendance_device_user.id` |
| `resolved_user_id` | text nullable | FK → `user.id`; snapshot resolve hiện tại để query nhanh |
| `source_event_id` | text nullable | ID ổn định nếu Receiver cung cấp |
| `fingerprint` | text | SHA-256 canonical event; chống trùng fallback |
| `occurred_at` | timestamptz | Thời điểm event chuẩn hóa |
| `event_type` | text | Với sample hiện tại luôn `unknown`; chỉ set `in/out/...` khi source contract đáng tin cậy |
| `origin_type` / `new_type` | text nullable | Snapshot `CheckInOut.OriginType/NewType`; không đồng nghĩa in/out |
| `verification_method` | text nullable | `CheckInOut.Source`, sample là `FP` |
| `work_code` | text nullable | `CheckInOut.WorkCode`, giữ raw |
| `device_key` | text | Snapshot thiết bị |
| `source_file` / `source_row` | text / integer nullable | Truy vết CSV |
| `raw_payload` | jsonb | Các cột gốc đã sanitize; không dùng làm business query |
| `sync_run_id` | text | FK → `attendance_sync_run.id` |
| `imported_at` / `created_at` | timestamptz | Chuẩn Kaneo |

**Ràng buộc**: unique `(source_id, fingerprint)`; nếu source event ID bảo đảm global thì thêm partial unique `(source_id, source_event_id)`.

> `resolved_user_id` có thể thay đổi khi mapping đổi; các trường nguồn còn lại bất biến. Unmap đặt lại null và recompute summary bị ảnh hưởng.

### 6.7. Bảng MỚI #6 — `attendance_policy`

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text | PK |
| `workspace_id` | text | FK scope |
| `team_id` | text nullable | Null = workspace default; phase sau hỗ trợ team override |
| `name` | text | VD `Ca hành chính` |
| `timezone` | text | IANA timezone |
| `start_time` / `end_time` | text | `HH:mm`; cho phép end ở ngày kế tiếp |
| `grace_minutes` | integer | Ngưỡng đi muộn |
| `expected_break_minutes` | integer | Break chuẩn |
| `working_days` | jsonb | VD `[1,2,3,4,5]` |
| `effective_from` / `effective_to` | text nullable | Local date `YYYY-MM-DD` |
| `is_default` | boolean | Default workspace |
| `created_at` / `updated_at` | timestamptz | Chuẩn Kaneo |

MVP có một default policy/workspace. Không hard-code `08:15`/`17:00` trong business logic.

### 6.8. Bảng MỚI #7 — `attendance_daily_summary`

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text | PK |
| `workspace_id` / `user_id` | text | FK scope |
| `attendance_date` | text | Local date `YYYY-MM-DD` theo policy |
| `policy_id` | text nullable | Policy dùng khi tính |
| `first_clock_in` / `last_clock_out` | timestamptz nullable | Biên ngày/ca |
| `work_minutes` / `break_minutes` | integer | Tổng hiệu lực |
| `event_count` | integer | Số raw events tham gia |
| `primary_status` | text | `on_time`, `late`, `early_leave`, `in_progress`, `incomplete`, `absent`, `day_off` |
| `flags` | jsonb | Nhiều cờ đồng thời: `late`, `early_leave`, `remote`, `adjusted`, `pending_review`... |
| `work_mode` | text nullable | `office` \| `remote` \| `unknown` |
| `applied_adjustment_id` | text nullable | Adjustment approved đang áp dụng |
| `calculation_version` | integer | Cho phép migration thuật toán |
| `computed_at` / `updated_at` | timestamptz | Vận hành |

**Ràng buộc**: unique `(workspace_id, user_id, attendance_date)`; index `(workspace_id, attendance_date)`, `(user_id, attendance_date)`.

### 6.9. Bảng MỚI #8 — `attendance_adjustment_request`

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | text | PK |
| `workspace_id` / `user_id` | text | Chủ dữ liệu |
| `attendance_date` | text | Ngày cần sửa |
| `type` | text | `add_in`, `add_out`, `change_time`, `change_work_mode`, `other` |
| `proposed_clock_in/out` | timestamptz nullable | Giá trị đề nghị |
| `proposed_work_mode` | text nullable | Nếu đổi địa điểm |
| `reason` | text | Bắt buộc |
| `status` | text | `pending` \| `approved` \| `rejected` \| `cancelled` |
| `reviewed_by_user_id` | text nullable | Owner/Admin reviewer |
| `review_note` | text nullable | Lý do duyệt/từ chối |
| `reviewed_at` / `created_at` / `updated_at` | timestamptz | Chuẩn Kaneo |

Chỉ một request `pending` cho cùng `user + date + type`; approve trigger recompute nhưng không sửa `attendance_event`.

### 6.10. Sơ đồ quan hệ (ERD rút gọn)

```mermaid
erDiagram
  workspace ||--o{ attendance_source : has
  attendance_source ||--o{ attendance_sync_run : runs
  attendance_source ||--o{ attendance_device_user : discovers
  attendance_device_user ||--o| attendance_user_mapping : maps
  user ||--o{ attendance_user_mapping : receives
  attendance_device_user ||--o{ attendance_event : emits
  user ||--o{ attendance_event : resolved_to
  user ||--o{ attendance_daily_summary : owns
  attendance_policy ||--o{ attendance_daily_summary : calculates
  user ||--o{ attendance_adjustment_request : requests
  attendance_adjustment_request ||--o| attendance_daily_summary : overrides
```

---

## 7. Bản đồ ánh xạ field WiseEye → Kaneo

### 7.1. File chính — `CheckInOut.csv` (6.878 rows trong sample)

Đây là **nguồn chính và đầy đủ để đồng bộ các mốc chấm công thực tế**. `AttPhotos.csv` cũng có một timestamp ảnh legacy nhưng chỉ là dữ liệu đối soát ảnh, không phải attendance ledger và không được dùng thay `CheckInOut.csv`.

| Field CSV | Đích Kaneo | Chuẩn hóa / validation |
|---|---|---|
| `UserEnrollNumber` | join Device User; `attendance_device_user.external_user_id` | Required; giữ text, không cast integer trong storage. Sample có 44 ID và khớp đủ 44 user trong `UserInfo.csv`. |
| `TimeStr` | `attendance_event.occurred_at` | Required; format thực tế `MM/DD/YY HH:mm:ss`, không có offset; parse bằng source timezone rồi lưu UTC. Range mẫu: 14/10/2025–20/05/2026. |
| `TimeDate` | local attendance date validation | Format `MM/DD/YY 00:00:00`; trong sample khớp 100% với date của `TimeStr`. Không dùng thay `TimeStr`. |
| `OriginType` | `attendance_event.origin_type` | Raw code `I`, `O`, `OTI`. **Không map trực tiếp thành check-in/out** vì cả ba code xuất hiện ở vị trí đầu và cuối ngày. |
| `NewType` | `attendance_event.new_type` | Sample trống 100%; giữ raw cho tương lai, không dùng tính status. |
| `Source` | `attendance_event.verification_method` | Sample `FP` 100% (fingerprint). Không chứa template sinh trắc. |
| `MachineNo` | join `Machines.MachineID` | Required/fallback `unknown`; sample `1` 100%. Sau join dùng `Machines.SerialNumber` làm `device_key` ổn định. |
| `WorkCode` | `attendance_event.work_code` | Sample `0` 100%; giữ raw, không có business meaning trong MVP. |
| filename + row number | `source_file/source_row` | Truy vết lỗi parser. |
| toàn bộ row | `raw_payload` | JSON sanitize. |
| source + device key + user + `TimeStr` + raw type/source/work code | `fingerprint` | SHA-256 canonical; sample không có exact duplicate business key. |

### 7.2. Danh mục nhân viên — `UserInfo.csv` (44 rows)

| Field CSV | Đích/usage | Ghi chú |
|---|---|---|
| `UserEnrollNumber` | join `CheckInOut.UserEnrollNumber` | Khóa kỹ thuật chính. |
| `UserFullCode` | `attendance_device_user.employee_code` | Mã nhân viên có leading zero, VD `00001`; giữ text. |
| `UserFullName` | `attendance_device_user.display_name` | Tên tốt nhất để hiển thị/fuzzy suggest. |
| `UserEnrollName` | `enroll_name` | Tên Latin/không dấu, hỗ trợ match. |
| `UserCalledName` | `called_name` | Tên gọi tiếng Anh/nickname, chỉ hỗ trợ tìm kiếm. |
| `UserEnabled` | `attendance_device_user.is_active` | Sample đều `1`. |
| `UserIDD` | `source_department_id`; join `RelationDept.ID` | Có thể hiển thị department để Admin xác nhận mapping; không tự map thành Kaneo Team. |
| `SchID` | `source_schedule_id`; join `Schedule.SchID` | 33 user dùng `1`, 11 user dùng `0`; không đủ để tự áp policy cho tất cả. |
| `UserCardNo` | không ingest mặc định | Sample đều `0000000000`; không hữu ích cho mapping. |

Package không có email nhân viên. Vì vậy mapping sang Kaneo phải ưu tiên **manual confirm**, gợi ý theo `UserFullName`, `UserEnrollName`, `UserCalledName`, department; `UserFullCode` chỉ match nếu Kaneo bổ sung employee code tương ứng.

### 7.3. Danh mục máy — `Machines.csv`

| Field CSV | Đích/usage | Ghi chú |
|---|---|---|
| `MachineID` | join `CheckInOut.MachineNo` | Sample khớp `1`. |
| `SerialNumber` | `device_key` | Khóa thiết bị ổn định hơn MachineNo; sample `1313235300525`. |
| `MachineName` | tên nguồn/thiết bị hiển thị | Sample `Máy 1`. |
| `TimeZone` | timezone hint | Sample `7`; cần map sang `Asia/Ho_Chi_Minh`, không lưu như IANA string trực tiếp. |
| `Status` | device active hint | Không quyết định freshness của event. |
| `IPAddress`, `ActiveKey`, `CommKey` | **không ingest/log** | Dữ liệu cấu hình nhạy cảm, không cần cho Attendance. |

### 7.4. File metadata tùy chọn

| File | Quan hệ/giá trị | Quyết định MVP |
|---|---|---|
| `RelationDept.csv` | `UserInfo.UserIDD → RelationDept.ID`; department names | Ingest snapshot để hỗ trợ filter/suggestion, không tự map Team. |
| `Schedule.csv` | `UserInfo.SchID → Schedule.SchID`; chọn `InOutID` | Chỉ metadata; cấu hình mẫu có cả hành chính và ca. |
| `InOutArr.csv` | Strategy nguồn; `InOutID=1` là “Chọn giờ tự động - Trong ngày” | Xác nhận first/last boundary phù hợp source hiện tại. |
| `Shifts.csv` | Ca, giờ vào/ra, lunch, working minutes, late/early | Không tự import thành Kaneo policy trước khi business duyệt; sample `HC=10:00–19:00`, khác prototype. |
| `WSchedules.csv` | `SchID + DayID → ShiftID` | Quan hệ có nhiều shift trên cùng ngày trong sample; cần giải nghĩa nghiệp vụ. |
| `Weekend.csv`, `Holiday.csv`, `Absent.csv` | ngày nghỉ/lễ/vắng | `Holiday` và `Absent` rỗng trong sample; phase sau. |
| `EndCycle.csv` | marker chu kỳ cũ | Không dùng: 1.003 rows nhưng `CheckIn/CheckOut` đều trống và phần lớn dữ liệu legacy 2013. |

### 7.5. File phải bỏ qua

- `Template.csv`: template vân tay (dữ liệu sinh trắc học).
- `AttPhotos.csv`, `BadPhotos.csv`: ảnh/log ảnh; sample chỉ có một row legacy mỗi file từ 2015, không dùng làm clock event.
- `Administrator.csv`, `UserAccount.csv`: credential/quyền phần mềm nguồn.
- `Commands.csv`, `OperationLogs.csv`, `RosePrivileges.csv`, `Roses.csv`, menu và các danh mục nhân khẩu/hành chính khác.

Các file này không được đưa vào `raw_payload`, log, error sample hay artifact lưu trữ của Attendance.

**CSV parser contract**:

- Package mẫu là UTF-8/ASCII CSV, comma-delimited; parser vẫn hỗ trợ UTF-8 BOM.
- Adapter WiseEye ZIP dùng tên file + header signature để nhận diện; required header của `CheckInOut.csv` phải khớp contract.
- Row lỗi không chặn toàn file: run thành `partial`, lưu count + sample lỗi đã giới hạn.
- Timestamp không parse được hoặc thiếu Device User ID: reject row; không tạo event giả.
- Không suy diễn `OriginType` thành in/out. Source hiện tại dùng `aggregation_strategy=first_last_boundary`.
- Archive timestamp/folder name không được coi là event watermark: package `20260810-022625-csv` có event mới nhất 20/05/2026, chậm 82 ngày so với tên package; phải cảnh báo stale.

---

## 8. Chiến lược tổng hợp ngày công & tính trạng thái

### 8.1. Ranh giới ngày/ca

1. Chọn policy theo workspace/team và `effective_from/to` tại thời điểm event.
2. Convert `occurred_at` sang timezone policy.
3. Ca thường gán theo local date.
4. Ca qua đêm gán event sau midnight về ngày bắt đầu nếu nằm trong cửa sổ ca + tolerance.
5. Dùng half-open interval `[shiftStart, nextShiftStart)` để tránh một event thuộc hai ngày.

### 8.2. Thuật toán pairing

```mermaid
flowchart TD
  E["Events user + local date/shift window\nsort occurred_at, id"] --> M{"aggregation_strategy?"}
  M -- "explicit_in_out" --> P["Ghép IN→OUT; break_start→break_end"]
  M -- "first_last_boundary (WiseEye ZIP)" --> C{"Số mốc?"}
  C -- "0" --> N["absent/day_off nếu policy đủ dữ liệu"]
  C -- "1" --> I["in_progress nếu ca hiện tại\nhoặc incomplete nếu đã qua cutoff"]
  C -- ">=2" --> F["earliest = first_clock_in\nlatest = last_clock_out"]
  F --> G["gross_presence_minutes = latest-earliest\nintermediate events giữ raw"]
  P --> S["work/break minutes từ interval rõ ràng"]
  G --> A["áp policy + flags"]
  S --> A
```

- Event cùng timestamp được order bằng source sequence/ID rồi internal ID.
- Duplicate đã loại ở ingest, không loại lần hai bằng heuristic thời gian.
- Với sample: 3.380 user-day; 3.183 ngày có ít nhất 2 mốc và 197 ngày chỉ có một mốc.
- `OriginType` không dùng để phân hướng: trong sample, `I`, `O`, `OTI` đều xuất hiện ở first/last/only/middle.
- Với `first_last_boundary`, `work_minutes` ở MVP thực chất là **gross presence minutes**. Không được trừ/ước lượng break từ các mốc giữa vì không có semantics đáng tin cậy.
- `break_minutes = null` (hoặc 0 kèm flag `not_available`) cho source này, trừ khi policy business quyết định fixed break deduction rõ ràng.
- Nếu có từ 3 mốc, earliest/latest vẫn là boundary; các mốc giữa phục vụ audit/anomaly, không tự ghép thành break.

### 8.3. Status và flags

Không dùng một status độc quyền để biểu diễn mọi vấn đề. Summary lưu:

- `primary_status`: nhãn ưu tiên cho bảng/UI.
- `flags`: nhiều thuộc tính đồng thời để filter/report đúng.

Priority hiển thị đề xuất:

```text
incomplete > in_progress > late > early_leave > on_time > absent > day_off
```

Quy tắc:

| Điều kiện | Primary/flag |
|---|---|
| Có IN, chưa OUT, ca chưa qua cutoff | `in_progress` |
| Thiếu cặp sau cutoff / sequence sai | `incomplete` + `pending_review` |
| `firstIn > start + grace` | flag `late`; primary `late` nếu không incomplete |
| `lastOut < end - earlyLeaveTolerance` | flag `early_leave`; primary nếu không late/incomplete |
| Có cả late + early leave | primary `late`, giữ cả hai flags |
| Có event hợp lệ | flag `present` |
| Work mode remote | flag `remote`; không thay primary attendance status |
| Ngày làm việc không có event sau cutoff | `absent` (chỉ khi roster/policy đủ dữ liệu) |
| Ngày không làm | `day_off` |

### 8.4. Mapping & backfill

Khi tạo/sửa mapping:

1. Lock mapping theo `device_user_id`.
2. Xác nhận Kaneo User là member của cùng workspace.
3. Cập nhật mapping và audit old/new.
4. Update `attendance_event.resolved_user_id` của Device User.
5. Tập hợp `attendance_date` và cả user cũ/user mới bị ảnh hưởng.
6. Recompute summary theo batch; summary cũ không còn event bị xóa hoặc chuyển về zero/absent theo policy.
7. UI mapping chuyển trạng thái sau khi save; lịch sử có thể hiển thị “đang tính lại” nếu backfill lớn.

Auto-suggest chỉ hỗ trợ quyết định:

- Normalize Unicode NFD, bỏ dấu, lowercase, chuẩn hóa whitespace.
- Rank exact normalized name, token similarity, Levenshtein; không auto-save.
- Hiển thị email/team để Admin xác nhận; score không được coi là định danh.

### 8.5. Adjustment override

- User không chỉnh raw event trực tiếp.
- Approve tạo hiệu lực từ fields trong request và đặt `applied_adjustment_id` khi recompute.
- Reject không thay summary.
- Mapping/policy recompute sau này vẫn tái áp adjustment approved.
- Nếu raw data mới đến và làm adjustment không còn hợp lệ, giữ adjustment + flag conflict để Admin review; không âm thầm bỏ.

### 8.6. Tác động tới các phần khác

- **Time Entry**: không thay schema; analytics aggregate theo `workspace + user + date` và gắn nhãn rõ “presence” vs “logged”.
- **Team**: dùng filter và policy override tương lai; membership hiện tại không snapshot lịch sử nên báo cáo team quá khứ là current-team trừ khi bổ sung history.
- **Audit log**: thêm action `attendance.source_updated`, `attendance.mapping_created/changed/deleted`, `attendance.adjustment_submitted/approved/rejected`, `attendance.workspace_exported`.
- **i18n**: status lưu code ổn định; label dịch ở Web.

---

## 9. Luồng dữ liệu (Data Flow)

### 9.1. Cấu hình Attendance Source

```mermaid
sequenceDiagram
  actor A as Owner/Admin
  participant W as Kaneo Web
  participant API as Kaneo API
  participant DB as PostgreSQL
  participant R as WiseEye Receiver

  A->>W: Nhập URL, auth, timezone, interval
  W->>API: PUT /attendance/workspaces/:id/source
  API->>API: requireWorkspaceAdmin + encrypt secret
  API->>R: Health/metadata request
  alt hợp lệ
    API->>DB: Upsert source + audit
    API-->>W: connected, secretConfigured=true
  else lỗi
    API-->>W: validation error, không trả secret
  end
```

### 9.2. Scheduled sync

```mermaid
sequenceDiagram
  participant C as Croner
  participant API as Attendance Sync Coordinator
  participant DB as PostgreSQL
  participant R as WiseEye Receiver

  C->>API: scan due sources
  API->>DB: claim source lease + create run(running)
  API->>R: GET manifest/latest ZIP với cursor/ETag
  R-->>API: ZIP hoàn chỉnh + metadata
  API->>API: hash + validate ZIP + safe extract allowlist
  API->>DB: parse UserInfo/Machines, upsert Device User metadata
  API->>DB: parse CheckInOut, normalize + fingerprint + insert idempotent
  API->>DB: resolve mapping + recompute affected summaries
  API->>DB: commit cursor + manifest + maxEventTime
  API->>DB: run=succeeded/partial, release lease
  API->>API: cleanup staging trong finally
```

Thứ tự parse của một archive:

1. Tải ZIP vào staging riêng của run; kiểm tra `Content-Length` nếu có và tính SHA-256 khi stream.
2. Validate central directory trước khi extract; reject archive mã hóa, symlink, nested archive, path tuyệt đối hoặc path thoát staging.
3. Chỉ extract/read `UserInfo.csv`, `Machines.csv`, `CheckInOut.csv` và các lookup tùy chọn trong allowlist.
4. Upsert Device User và device metadata trước, sau đó ingest event; không phụ thuộc thứ tự entry bên trong ZIP.
5. Ghi `extracted_manifest`, row counts, lỗi giới hạn và `max_event_time`; chỉ advance cursor sau khi phần dữ liệu bắt buộc đã commit.
6. Xóa ZIP và thư mục giải nén dù run thành công hay thất bại.

`archive createdAt` và `max_event_time` là hai khái niệm khác nhau. Nếu ZIP mới nhưng event mới nhất cũ hơn ngưỡng cấu hình, run có thể thành công về kỹ thuật nhưng phải phát cảnh báo `stale_source_data`.

### 9.3. Manual sync từ UI

1. Admin mở dialog **Đồng bộ** và chọn Device User, events hoặc backfill.
2. `POST /sync-runs` validate role/source và tạo run `queued`; nếu source đang chạy trả `409 SOURCE_BUSY` kèm run hiện tại.
3. Coordinator claim run; API trả `202` ngay, Web poll `GET /sync-runs/:id`.
4. Hoàn tất hiển thị `eventsInserted`, `skipped`, `errors`, `unmappedDeviceUsers` và thời điểm đồng bộ.

### 9.4. Mapping nhân viên

```mermaid
sequenceDiagram
  actor A as Owner/Admin
  participant W as Mapping UI
  participant API as Kaneo API
  participant DB as PostgreSQL

  W->>API: GET device-users?status=unmapped
  API-->>W: raw name + fuzzy suggestions
  A->>W: Chọn Kaneo User, Save
  W->>API: POST/PATCH mapping
  API->>DB: transaction: validate membership + upsert mapping + audit
  API->>DB: resolve raw events + recompute affected dates
  API-->>W: mapping + recompute status
```

### 9.5. Manager xem Attendance

- `overview`: query summary của ngày + active workspace members để tính present/late/incomplete/remote/absent.
- `calendar`: query summary theo range, không scan raw event.
- click user/day: fetch detail intervals/raw source provenance đã resolve.
- `analytics`: aggregate summary và `time_entry` riêng rồi join theo user/date.
- Private project visibility không áp dụng cho presence; chỉ khi drill vào Time Logs mới dùng quy tắc visibility hiện có.

### 9.6. Member xem “Chấm công của tôi”

```mermaid
sequenceDiagram
  actor U as Member
  participant W as My Attendance UI
  participant API as Kaneo API
  participant DB as PostgreSQL

  U->>W: Mở Chấm công của tôi
  W->>API: GET /me/overview + /me/calendar + /me/records
  API->>API: resolve userId từ session
  API->>DB: WHERE workspace_id=? AND user_id=session.userId
  API-->>W: today, policy, stats, history, requests
```

### 9.7. Yêu cầu điều chỉnh

1. Member submit ngày, loại, giờ đề nghị và lý do.
2. API validate request thuộc chính user, ngày trong retention window và không có request trùng pending.
3. Owner/Admin review; không cho requester tự approve kể cả họ vừa được nâng role (policy có thể cho phép nhưng mặc định cấm self-review).
4. Approve → recompute summary + audit + notification; reject → lưu note + notification.

### 9.8. Export

- Export nhỏ trả stream CSV; XLSX và export lớn chuyển thành async job ở phase sau.
- Manager export có filter và audit; member endpoint luôn ép `user_id=session.userId`.
- Date range tối đa mặc định 366 ngày/request để tránh query quá lớn.

---

## 10. Topology triển khai & kết nối mạng

### 10.1. Bố trí thành phần

| Thành phần | Vị trí | Kết nối cần có |
|---|---|---|
| Thiết bị + WiseEye | Văn phòng/PC kế toán | Luồng hiện có tới Receiver |
| WiseEye Receiver | EC2 hiện tại | Cung cấp HTTPS download/manifest cho Kaneo |
| Kaneo API + Scheduler | Kaneo deployment | Tới PostgreSQL và outbound HTTPS tới Receiver |
| Kaneo Web | Browser | Tới Kaneo API; không gọi Receiver trực tiếp |
| PostgreSQL | Kaneo infrastructure | Chỉ Kaneo API truy cập |

### 10.2. Đặc điểm Sync Coordinator

- Chạy cùng API process trong MVP, đăng ký qua `initializeScheduler()`.
- Cron tick không đồng nghĩa chạy sync ngay; coordinator chỉ claim source/run đến hạn.
- Claim nguyên tử bằng row lease (`locked_at` timeout) hoặc PostgreSQL advisory lock theo `source_id`.
- Không giữ ZIP/thư mục giải nén lâu dài sau parse; chỉ lưu archive hash, extracted manifest và raw row payload tối thiểu cần đối soát.
- Có thể tách thành `apps/attendance-worker` nếu volume tăng; schema/run contract không đổi.

### 10.3. Điều kiện tiên quyết hạ tầng

- Receiver có hostname/TLS tin cậy hoặc nằm private network/VPC peering.
- Firewall chỉ cho Kaneo egress tới Receiver; nếu Receiver public, whitelist Kaneo egress IP.
- Secret cấu hình qua encrypted DB field; encryption key chỉ nằm ở API.
- Đồng hồ Receiver/PC/device cần NTP hoặc phải xác nhận độ lệch.
- Receiver phải chỉ công bố ZIP sau khi ghi hoàn tất; ưu tiên publish bằng atomic rename và trả `Content-Length`, `ETag`/SHA-256.
- Giới hạn khởi tạo đề xuất, cấu hình được: 50 MiB compressed, 250 MiB uncompressed, tối đa 100 entries và compression ratio tối đa 20:1.
- Staging volume cần quota, không executable và đủ quyền cleanup; không giải nén vào workspace/app directory.

### 10.4. Vì sao chưa cần Worker riêng hoặc webhook

- Tải dự kiến thấp, cadence 30 phút và Kaneo đã có Croner.
- DB lease giải quyết overlap đa instance trong MVP.
- Webhook cần sửa Receiver, ký request và xử lý inbound; lợi ích latency chưa đủ lớn.
- Khi sync/parser làm ảnh hưởng API latency hoặc volume tăng, tách coordinator thành worker là bước nâng cấp không phá contract.

---

## 11. Độ tin cậy: thứ tự, retry, idempotency

### 11.1. Thứ tự (Ordering)

- Sort event theo `(occurred_at, source_sequence?, id)` trước pairing.
- Một source chỉ có một run `running`; run sau không advance cursor vượt run trước.
- Mapping transaction tuần tự theo `device_user_id`.
- Adjustment approved được áp theo `reviewed_at`; chỉ một adjustment effective cho cùng loại/ngày.

### 11.2. Gộp và recompute

- Một sync batch thu tập unique `(user, attendance_date)` rồi recompute mỗi ngày đúng một lần.
- Nhiều raw event cùng ngày không enqueue nhiều recompute riêng.
- Policy/mapping backfill dùng batch và checkpoint để resume.

### 11.3. Retry & backoff

- **Tạm thời**: timeout, DNS, Receiver `429/5xx`, DB serialization → retry exponential backoff (1m, 5m, 15m, 1h), tôn trọng `Retry-After`.
- **Vĩnh viễn/config**: `401/403`, schema CSV thiếu cột bắt buộc, URL invalid → run `failed`, disable auto retry sau ngưỡng và cảnh báo Admin.
- **Row-level**: row hỏng → count error, run `partial`; không retry toàn file nếu phần còn lại đã ingest idempotent.
- Lease quá timeout được run kế tiếp reclaim; ghi cảnh báo `stale_lock_reclaimed`.

### 11.4. Idempotency

- Archive-level: `(source_id, archive_sha256)` phát hiện ZIP đã xử lý; không dựa riêng vào filename hoặc folder timestamp.
- Entry-level: extracted manifest lưu `(normalized_filename, content_sha256, row_count)` để audit thay đổi trong ZIP.
- Event-level: unique `(source_id, fingerprint)` là bảo vệ chính.
- Mapping save lặp cùng device/user là no-op có response hiện tại.
- Approve/reject dùng conditional update `WHERE status='pending'`; request review lặp trả trạng thái cuối.
- Summary upsert theo unique `(workspace,user,date)` và `calculation_version`.

### 11.5. Cam kết xử lý

Pipeline cung cấp **at-least-once delivery, exactly-once effect trong DB**. Không tuyên bố exactly-once end-to-end vì Receiver/file transfer có thể lặp hoặc không có event ID; fingerprint + unique constraint là cơ chế hội tụ.

---

## 12. Bảo mật & quyền riêng tư

| Hạng mục | Thiết kế |
|---|---|
| Source credential | Mã hóa AES-256-GCM bằng util hiện có; API không trả secret gốc. |
| Receiver transport | HTTPS + API key/Basic; ưu tiên private network và IP allowlist. |
| Manager API | `workspaceAccess` + `requireWorkspaceAdmin`; member nhận 403. |
| Self API | User ID lấy từ session; bỏ qua/reject mọi `userId` do client gửi. |
| Mapping | User đích phải là member cùng workspace; chống cross-workspace FK/IDOR. |
| Adjustment | Member tạo/xem của mình; chỉ Owner/Admin review; audit old/new. |
| Export | Range limit, audit manager export, filename không chứa dữ liệu nhạy cảm. |
| Raw payload | Chỉ lưu cột cần đối soát; không lưu template vân tay/sinh trắc học. |
| Log/error | Không log credential, full CSV hay email hàng loạt; sanitize sample row. |
| Archive | Xem ZIP là input không tin cậy; chống Zip Slip/zip bomb, reject symlink/encrypted/nested archive và enforce allowlist. |
| Sensitive CSV | Không extract/ingest `Template.csv`, `AttPhotos.csv`, `BadPhotos.csv`, `Administrator.csv`, credential/config hoặc bảng tài khoản. |
| Device metadata | Chỉ nhận `MachineID`, tên, timezone và serial cần join; không lưu/log IP, `ActiveKey`, `CommKey`. |
| Retention | Raw event theo policy pháp lý; xóa/anonymize khi offboarding theo quyết định business. |
| Analytics | Gắn disclaimer; không dùng mặc định để chấm KPI/năng suất. |

> Attendance chỉ nhận **log thời gian**, không nhận dữ liệu sinh trắc học. Nếu Receiver có fingerprint template/ảnh, adapter phải loại bỏ trước khi ghi DB.

---

## 13. Observability & vận hành

### 13.1. Metrics nên có

- `attendance_sync_runs_total{status,trigger,source}`.
- `attendance_sync_duration_seconds`.
- `attendance_events_seen/inserted/skipped/error_total`.
- `attendance_unmapped_device_users` theo workspace/source.
- `attendance_sync_lag_seconds = now - source.last_success_at`.
- `attendance_source_data_lag_seconds = now - max_event_time` để phát hiện ZIP mới nhưng dữ liệu chấm công cũ.
- `attendance_archive_compressed_bytes`, `attendance_archive_uncompressed_bytes`, số entry và compression ratio.
- `attendance_archive_rejected_total{reason}` (`zip_slip`, `zip_bomb`, `encrypted`, `symlink`, `schema`).
- `attendance_recompute_duration_seconds` và số summary recompute.
- Số adjustment pending và tuổi request lâu nhất.
- Parser error theo code (`invalid_timestamp`, `missing_user`, `unknown_type`, `encoding`).

### 13.2. Cảnh báo

- Source không sync thành công quá 2 chu kỳ.
- Run failed liên tiếp hoặc `partial` có error ratio vượt ngưỡng.
- Unmapped Device User tăng sau sync.
- Stale lease bị reclaim.
- Adjustment pending quá SLA.
- Chênh lệch số event giảm bất thường so với baseline (có thể Receiver ngừng upload).
- `max_event_time` cũ hơn ngưỡng dù archive vừa được tải thành công.
- Archive bị reject, thiếu `CheckInOut.csv`, header bắt buộc thay đổi hoặc vượt giới hạn giải nén.

### 13.3. Công cụ vận hành

- UI lịch sử Sync Run: trigger, status, counts, cursor, lỗi và retry.
- Nút retry run failed và backfill date range cho Admin/Owner.
- Tab Mapping lọc unmapped, fuzzy suggestion, sửa/unmap và hiển thị recompute status.
- Trang/source setting có health check và last success.
- CLI/script recompute summary theo workspace/user/date cho sự cố production.

---

## 14. Ma trận edge case

| # | Tình huống | Hành vi hệ thống |
|---|---|---|
| E1 | Pull lại cùng ZIP | Archive hash trùng; có thể skip archive. Event fingerprint vẫn bảo vệ nếu buộc parse lại. |
| E2 | Hai file chứa cùng event | `ON CONFLICT DO NOTHING`; count `skipped`, không cộng đôi summary. |
| E3 | Device User chưa map | Lưu Device User + raw event với `resolved_user_id=null`; cảnh báo mapping; không hiện ở self view. |
| E4 | ID `001` chấm trên hai máy trong cùng database | Cùng một Device User/mapping; `MachineNo` chỉ xác định thiết bị của event. Nếu là hai database độc lập, phân biệt bằng `user_namespace`. |
| E5 | Sửa mapping sang user khác | Resolve lại events; recompute cả user cũ và mới; audit old/new. |
| E6 | Kaneo User rời workspace | Mapping bị vô hiệu/unmap theo offboarding policy; raw giữ; không rò dữ liệu qua self API. |
| E7 | CSV timestamp không timezone | Parse theo source timezone; ghi warning; reject nếu timezone source invalid. |
| E8 | Đồng hồ thiết bị lệch | Không tự sửa; flag anomaly và xử lý bằng source offset config sau khi business xác nhận. |
| E9 | Check-in không check-out trong ngày hiện tại | `in_progress`; sau cutoff chuyển `incomplete`. |
| E10 | Check-out trước check-in / sequence sai | `incomplete`, giữ raw và đưa vào exception inbox. |
| E11 | Nhiều event trong ngày từ WiseEye sample | Strategy `first_last_boundary`: lấy mốc sớm nhất/muộn nhất; giữ mốc giữa để audit, không tự suy ra break. |
| E12 | Ca qua đêm | Gán theo shift window/ngày bắt đầu, không cắt cứng midnight. |
| E13 | Event đến trễ cho ngày đã summary | Insert event và recompute ngày tương ứng. |
| E14 | Policy đổi có hiệu lực quá khứ | Tạo backfill run; không sửa summary từng row thủ công. |
| E15 | Source đang sync, Admin bấm Đồng bộ | Trả `409 SOURCE_BUSY` + active run; không chạy song song. |
| E16 | API instance chết khi giữ lease | Instance khác reclaim sau timeout, retry idempotent. |
| E17 | Receiver 401/403 | Run failed config error; không retry vô hạn; cảnh báo Admin. |
| E18 | CSV row lỗi giữa file | Run partial, ingest row hợp lệ, lưu count/sample lỗi giới hạn. |
| E19 | Cùng user vừa late vừa early leave | Lưu hai flags, primary `late`. |
| E20 | Remote nhưng có attendance event | `work_mode=remote`, primary vẫn on-time/late/... |
| E21 | Member truyền `userId` người khác | Self endpoint bỏ/reject param; query luôn dùng session user. |
| E22 | Admin tự duyệt request của chính mình | Mặc định reject self-review; owner khác xử lý hoặc policy riêng. |
| E23 | Raw event mới xung đột adjustment approved | Giữ cả hai, summary dùng override và flag conflict để review. |
| E24 | Export range rất lớn | Reject quá limit hoặc chuyển async ở phase sau. |
| E25 | Time Entry thuộc private project | Analytics chỉ aggregate phần viewer được phép xem; attendance không bị ẩn theo project. |
| E26 | `OriginType` không phân hướng đáng tin cậy | Lưu raw code; event type canonical là `unknown`; dùng strategy `first_last_boundary`, không alternating. |
| E27 | ZIP có `../`, path tuyệt đối hoặc symlink | Reject toàn archive trước extract; run failed với lý do an toàn. |
| E28 | ZIP bomb/quá quota/encrypted/nested archive | Reject theo limit; cleanup staging; không retry vô hạn. |
| E29 | Thiếu `CheckInOut.csv` hoặc header sai | Run failed schema error, không advance cursor; hiển thị cột thiếu cho Admin. |
| E30 | Thiếu `UserInfo.csv` | Có thể ingest raw event nhưng run `partial`; tạo Device User placeholder theo ID, yêu cầu mapping thủ công. |
| E31 | ZIP mới nhưng `max_event_time` quá cũ | Run thành công/partial theo row, đồng thời cảnh báo `stale_source_data`; không giả định “đã cập nhật”. |
| E32 | `UserFullCode` có số 0 đầu | Parse dưới dạng text, không cast number để tránh mất mã nhân viên. |

---

## 15. Phương án thay thế đã cân nhắc

| Phương án | Mô tả | Ưu | Nhược | Kết luận |
|---|---|---|---|---|
| **A. Pull scheduled từ Kaneo** | Kaneo lấy manifest/ZIP mỗi 30 phút, giải nén allowlist + manual sync | Decoupled, không sửa Receiver, kiểm soát retry/cursor | Delay theo interval, cần hardening ZIP | **CHỌN MVP** |
| **B. Receiver push webhook** | Receiver báo Kaneo khi file mới | Latency thấp | Phải sửa Receiver, ký webhook, mở inbound | Phase sau/hybrid |
| **C. Shared volume** | Mount thư mục CSV vào Kaneo | Ít network | Tight coupling deployment, khó scale/migrate | Loại |
| **D. Upload CSV thủ công** | Admin upload file qua Web | Dễ demo/phục hồi | Quy trình thủ công, file nhạy cảm qua browser | Chỉ recovery tool sau |
| **E. API parse và chỉ lưu summary** | Bỏ raw event | Ít storage | Không audit/recompute, mất dữ liệu nguồn | Loại |
| **F. Query raw event mỗi lần** | Không daily summary | Ít bảng | Chậm calendar/stats, logic lặp | Loại |
| **G. Redis/SQS + worker riêng ngay** | Async ingestion qua broker | Scale và isolation tốt | Thêm hạ tầng vượt nhu cầu MVP | Để dành nâng cấp |
| **H. Auto-map tên không cần xác nhận** | Fuzzy match rồi save | Ít thao tác | Rủi ro gán nhầm dữ liệu nhân sự | Loại; chỉ suggest |

> **Tại sao chọn A**: phù hợp luồng EC2 hiện có, ít thay đổi nhất ở WiseEye Receiver và đủ độ tin cậy khi kết hợp Sync Run, lease, cursor và fingerprint. Webhook có thể bổ sung chỉ để đánh thức pull, không thay ingest idempotent.

---

## 16. Lộ trình triển khai (Rollout)

### 16.1. Các phase nền tảng & MVP

| Phase | Nội dung | Kết quả |
|---|---|---|
| **P0 — Contract & sample data** | Đóng băng folder mẫu hiện có làm fixture; lấy ZIP gốc; chốt encoding/delimiter, ZIP endpoint, auth/manifest và giới hạn archive | Fixture/parser/archive contract được duyệt |
| **P1 — Source + raw ingest** | Source, sync run, device user, event tables; parser; scheduled/manual sync; lease/idempotency | Raw event vào DB không trùng, có quan sát |
| **P2 — Mapping** | Mapping API/UI, fuzzy suggestion, backfill/recompute, audit | Device User liên kết đúng Kaneo User |
| **P3 — Summary & policy** | Default policy, pairing, daily summary, statuses/flags | Query ngày/tháng ổn định |
| **P4 — Manager UI** | Overview, calendar, detail drawer, exception filter, mapping, sync dialog, CSV export | Owner/Admin vận hành end-to-end |
| **P5 — My Attendance** | Self endpoints/UI, policy card, calendar/history, self export | Member xem đúng dữ liệu cá nhân |
| **P6 — Adjustment** | Submit/review/approve/reject, override recompute, notification/audit | Dữ liệu thiếu có workflow xử lý |

### 16.2. Các phase nâng cao

| Phase | Nội dung | Kết quả |
|---|---|---|
| **P7 — Analytics** | Presence vs Time Logs, trend/late frequency, disclaimer/privacy | Phân tích read-only |
| **P8 — Policy nâng cao** | Team/shift override, holiday, overnight, overtime | Hỗ trợ vận hành phức tạp |
| **P9 — Hybrid near-real-time** | Receiver webhook ký số để trigger pull; vẫn fingerprint | Latency thấp hơn |
| **P10 — Scale/retention** | Worker riêng, partition tháng, archive/purge | Vận hành volume lớn |

**Tiêu chí nghiệm thu MVP**:

1. Sync cùng ZIP hai lần không tăng event/summary.
2. Device User chưa map xuất hiện ở Mapping nhưng không xuất hiện ở self view.
3. Mapping `007` sang user A làm lịch sử cũ xuất hiện đúng; sửa sang user B chuyển lịch sử và audit đầy đủ.
4. Member A không thể đọc/export record của member B kể cả gọi API trực tiếp.
5. Missing checkout chuyển `in_progress → incomplete` đúng cutoff.
6. Scheduler hai instance chỉ một instance claim source.
7. Raw event không đổi khi adjustment được approve; summary phản ánh override.
8. Manager UI khớp prototype: nút Đồng bộ, bốn tab; My Attendance là màn riêng.
9. ZIP chứa path traversal/symlink hoặc vượt quota bị reject và staging luôn được cleanup.
10. Sample `CheckInOut.csv` ingest đủ 6.878 row, không mất số 0 đầu ở employee code và không dùng `OriginType` làm in/out.
11. ZIP mới nhưng event mới nhất cũ hơn freshness threshold phải hiện cảnh báo nguồn dữ liệu cũ.

---

## 17. Rủi ro & câu hỏi mở

| # | Vấn đề | Cần làm rõ / đề xuất |
|---|---|---|
| Q1 | Schema CSV thật | Đã xác nhận schema sample ngày 2026-08-10; cần lưu fixture tối thiểu/ẩn danh và contract test để phát hiện WiseEye đổi header/encoding. |
| Q2 | Receiver API hiện hỗ trợ gì | Xác nhận endpoint latest/manifest trả ZIP, `Content-Length`, ETag/hash, auth, range/backfill và health endpoint. |
| Q3 | Event type có tin cậy không | Sample cho thấy `OriginType` không đủ tin cậy; MVP chốt `first_last_boundary`. Chỉ đổi strategy khi có tài liệu nghiệp vụ/vendor xác nhận. |
| Q4 | Device User namespace | Sample cho thấy `UserEnrollNumber` là khóa chung với `UserInfo`; cần xác nhận Receiver tương lai có gộp nhiều database/site trùng ID hay không. Nếu có, adapter phải cung cấp namespace. |
| Q5 | Giờ chuẩn hiện tại | Prototype dùng 09:00–18:00/grace 10, brainstorm dùng 08:15/17:00, còn `Shifts.csv` có nhiều ca khác; phải chốt policy business, không tự import. |
| Q6 | Break time | Sample không cho biết break đáng tin cậy; mặc định `null/not_available`, chỉ dùng fixed deduction sau khi business xác nhận. |
| Q7 | Ca qua đêm/multiple shifts | Có thuộc MVP không? Đề xuất model hỗ trợ, UI/config phase P8. |
| Q8 | Ngày lễ/nghỉ phép | Nếu chưa có calendar/leave source, không kết luận `absent` cho ngày đặc biệt. |
| Q9 | Data retention/pháp lý | Chốt 1/2/3 năm, quyền export và quy trình xóa khi user rời công ty. |
| Q10 | Một hay nhiều source/workspace | Schema hỗ trợ nhiều; UI MVP có thể giới hạn một. |
| Q11 | Team historical membership | Báo cáo quá khứ có cần team tại thời điểm đó không? Nếu có cần snapshot/history. |
| Q12 | Adjustment SLA và reviewer | Owner/Admin nào nhận notification; có cấm self-review tuyệt đối không? |
| Q13 | Backfill 30 ngày trong prototype | Chỉ bật khi Receiver có range/history; nếu không, ghi rõ available files. |
| Q14 | Export XLSX | MVP CSV; XLSX cần spreadsheet writer/async job và giới hạn. |
| Q15 | Analytics privacy | Chốt ai được xem và ngôn ngữ disclaimer trước P7. |
| Q16 | Receiver network/auth | API key hay Basic, public/private subnet, IP allowlist và TLS certificate. |
| Q17 | Clock drift | Có offset đã biết theo device không; cần dashboard cảnh báo drift? |
| Q18 | Partitioning | Chỉ triển khai khi volume/retention được xác nhận; index trước, partition phase P10. |
| Q19 | Freshness của source | Folder tên 2026-08-10 nhưng event mới nhất là 2026-05-20; cần xác nhận export bị cũ, bộ lọc WiseEye hay pipeline upload thiếu dữ liệu. |
| Q20 | Schedule metadata | `WSchedules.csv` gán nhiều ShiftID cho cùng weekday và 11 user có `SchID=0`; chưa đủ để tự sinh policy/roster. |

---

## 18. Phụ lục: hợp đồng WiseEye Receiver & API Kaneo

### 18.1. Receiver contract đề xuất

| Mục đích | Method & endpoint đề xuất | Ghi chú |
|---|---|---|
| Health | `GET /health` | Không chứa data nhạy cảm |
| Manifest | `GET /api/v1/attendance/exports?after=<cursor>` | Trả archive id/name/hash/createdAt/size/downloadUrl |
| Latest compatibility | `GET /download/attendance/latest.zip` | Trả một ZIP hoàn chỉnh; bắt buộc `Content-Type: application/zip`, ưu tiên `ETag` |
| Download archive | `GET /api/v1/attendance/exports/:id` | Stream ZIP hoàn tất; hỗ trợ `Content-Length`; không trả folder đã giải nén |
| Historical range | `GET /api/v1/attendance/exports?from=&to=` | Tùy chọn để liệt kê archive phục vụ backfill |

Ví dụ manifest:

```json
{
  "cursor": "2026-08-12T10:30:00Z",
  "exports": [
    {
      "id": "wiseeye-20260810-022625",
      "name": "20260810-022625-csv.zip",
      "sha256": "...",
      "sizeBytes": 123456,
      "createdAt": "2026-08-09T19:26:25Z",
      "downloadUrl": "/api/v1/attendance/exports/wiseeye-20260810-022625"
    }
  ]
}
```

### 18.2. Contract package WiseEye thực tế

Sau safe extract, adapter nhận diện file theo basename + header, không phụ thuộc tên thư mục gốc trong ZIP:

| File | Mức độ | Header/cột cần dùng |
|---|---|---|
| `CheckInOut.csv` | Required | `UserEnrollNumber,TimeStr,TimeDate,OriginType,NewType,Source,MachineNo,WorkCode` |
| `UserInfo.csv` | Recommended | `UserEnrollNumber,UserFullCode,UserFullName,UserEnrollName,UserCalledName,UserEnabled,UserIDD,SchID` |
| `Machines.csv` | Recommended | `MachineID,MachineName,TimeZone,SerialNumber` |
| `RelationDept.csv` | Optional | `ID,DepartmentName` và các cột tên tương đương theo header thực tế |
| `Schedule.csv`, `InOutArr.csv`, `Shifts.csv`, `WSchedules.csv`, `Weekend.csv`, `Holiday.csv`, `Absent.csv` | Optional/read-only metadata | Chỉ phục vụ giải nghĩa hoặc phase policy sau; không tự áp vào Kaneo MVP |

Ví dụ row event thực tế:

```csv
UserEnrollNumber,TimeStr,TimeDate,OriginType,NewType,Source,MachineNo,WorkCode
9,11/06/25 17:59:51,11/06/25 00:00:00,OTI,,FP,1,0
```

Adapter map row thực tế về DTO canonical:

```typescript
type CanonicalAttendanceEvent = {
  sourceEventId: string | null;
  deviceKey: string;
  externalUserId: string;
  deviceUserName: string | null;
  occurredAt: Date;
  eventType: "unknown";
  originType: string | null;
  newType: string | null;
  verificationMethod: string | null;
  workCode: string | null;
  sourceFile: string | null;
  sourceRow: number | null;
  rawPayload: Record<string, unknown>;
};
```

Nếu một source tương lai có type đáng tin cậy, DTO chung có thể mở lại union `in/out/break_start/break_end`; contract WiseEye sample này vẫn phải để `unknown`.

### 18.3. Response sync run đề xuất

```json
{
  "id": "run_...",
  "status": "partial",
  "trigger": "manual",
  "eventsSeen": 240,
  "eventsInserted": 18,
  "eventsSkipped": 220,
  "eventsError": 2,
  "archiveName": "20260810-022625-csv.zip",
  "archiveSha256": "...",
  "maxEventTime": "2026-05-20T12:18:03Z",
  "warnings": ["stale_source_data"],
  "deviceUsersSeen": 6,
  "unmappedDeviceUsers": 2,
  "summariesRecomputed": 9,
  "startedAt": "2026-08-12T03:42:00Z",
  "finishedAt": "2026-08-12T03:42:04Z"
}
```

### 18.4. Error codes công khai

| Code | HTTP | Ý nghĩa |
|---|---:|---|
| `ATTENDANCE_SOURCE_NOT_CONFIGURED` | 409 | Workspace chưa cấu hình nguồn |
| `ATTENDANCE_SOURCE_BUSY` | 409 | Source đã có run đang chạy |
| `ATTENDANCE_SOURCE_UNREACHABLE` | 502 | Không kết nối Receiver |
| `ATTENDANCE_ARCHIVE_INVALID` | 422 | Payload không phải ZIP hợp lệ, bị mã hóa hoặc hỏng |
| `ATTENDANCE_ARCHIVE_UNSAFE` | 422 | Archive có Zip Slip, symlink, nested archive hoặc entry bị cấm |
| `ATTENDANCE_ARCHIVE_LIMIT_EXCEEDED` | 413 | ZIP vượt compressed/uncompressed/file-count/ratio limit |
| `ATTENDANCE_CSV_SCHEMA_INVALID` | 422 | File thiếu cột/config mapping bắt buộc |
| `ATTENDANCE_MAPPING_CONFLICT` | 409 | Device User đã map hoặc version cũ |
| `ATTENDANCE_USER_NOT_IN_WORKSPACE` | 422 | Kaneo User đích không thuộc workspace |
| `ATTENDANCE_ADJUSTMENT_CONFLICT` | 409 | Có request pending trùng |
| `ATTENDANCE_EXPORT_RANGE_TOO_LARGE` | 422 | Date range vượt giới hạn |

---

> **Tóm tắt**: Thêm một domain Attendance ở cấp workspace, trong đó Kaneo định kỳ **pull ZIP export** từ WiseEye Receiver, validate và giải nén an toàn theo allowlist, lấy Device User từ `UserInfo.csv`, thiết bị từ `Machines.csv` và raw clock event từ `CheckInOut.csv`. Vì `OriginType` của sample không phân biệt vào/ra ổn định, summary dùng strategy **first/last boundary**, giữ raw event bất biến và cảnh báo dữ liệu nguồn cũ. Pipeline chống trùng bằng cursor/archive hash/event fingerprint, map **Device User → Kaneo User** qua xác nhận của Admin, rồi tính lại daily summary. Admin/Owner có tổng quan, bảng công, phân tích, mapping và nút **Đồng bộ**; member có **Chấm công của tôi** và workflow yêu cầu điều chỉnh. Quyền được cưỡng chế bằng endpoint manager/self riêng, mutation nhạy cảm có audit và summary có thể recompute khi mapping, policy hoặc adjustment thay đổi.
