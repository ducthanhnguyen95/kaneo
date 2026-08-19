# Brainstorming: Tính năng Attendance (Chấm công) cho Kaneo

> Document này tổng hợp brainstorming về việc phát triển tính năng xem dữ liệu chấm công trên Kaneo.

## Quy trình chấm công hiện tại

```
Thiết bị vân tay → Máy PC kế toán (phần mềm chấm công) → Tool upload lên EC2 → Convert .mdb → .csv → Kaneo đọc CSV
```

---

## 📋 Tech Stack hiện tại của Kaneo

### Backend (`apps/api`)

- **Framework**: Hono.js
- **Database**: PostgreSQL + Drizzle ORM
- **Schema**: `apps/api/src/database/schema.ts`
- **Validation**: Valibot + hono-openapi
- **Auth**: better-auth (session-based, có API key support)
- **Pattern**: Feature folders (`/sprint`, `/time-entry`, `/task`...)
  - `index.ts` - Hono router với các endpoints
  - `controllers/` - business logic handlers

### Frontend (`apps/web`)

- **Framework**: React + TanStack Router
- **UI**: shadcn/ui + Tailwind + Lucide icons
- **i18n**: react-i18next
- **DnD**: @dnd-kit

### Data Model hierarchy

```
workspace (organization level)
  ├─ workspace_member (users in workspace)
  ├─ project (nhiều projects per workspace)
  │   ├─ project_member
  │   ├─ sprint
  │   └─ task
  └─ [attendance data should live here]
```

---

## 🎯 Kiến trúc đề xuất cho Attendance

### 1. Data Flow - Quy trình End-to-End

```
┌──────────────┐       ┌──────────────┐       ┌──────────────┐       ┌──────────────┐
│ Thiết bị vân │──MDB──│  PC kế toán  │──MDB──│  wiseeye-    │──CSV──│    Kaneo     │
│     tay      │       │  (phần mềm   │       │  receiver    │       │   (đọc CSV   │
│              │       │   chấm công) │       │  (EC2)       │       │   + display) │
└──────────────┘       └──────────────┘       └──────────────┘       └──────────────┘
```

### 2. Tích hợp Kaneo ↔ wiseeye-receiver

#### Option A: Pull model (Khuyến nghị cho MVP)

Kaneo backend định kỳ pull CSV từ wiseeye-receiver:

**Flow**:
1. Scheduler job trigger
2. Call `GET https://wiseeye-ec2.domain.com/download/csv/latest`
3. Parse CSV, transform sang format kaneo
4. Upsert vào bảng `attendance_record` (idempotent theo `deviceId + timestamp`)
5. Emit event/notification nếu có sự thay đổi

**Ưu điểm**:
- Đơn giản, decoupled
- wiseeye-receiver không cần biết Kaneo tồn tại
- Kaneo control sync frequency

**Nhược điểm**:
- Delay tối đa = cron interval (15-60 phút)
- Cần credentials để auth với wiseeye-receiver

#### Option B: Push model (webhook)

wiseeye-receiver push thông báo tới Kaneo khi có CSV mới:

1. Thêm endpoint vào wiseeye-receiver: sau khi convert xong CSV, POST webhook tới Kaneo
2. Kaneo nhận webhook → pull CSV ngay

**Ưu điểm**: real-time hơn

**Nhược điểm**: cần modify wiseeye-receiver (thêm phức tạp)

#### Option C: Shared volume

Nếu Kaneo deploy trên cùng EC2/network với wiseeye-receiver:

- Mount `/data/csv/` từ wiseeye-receiver container → read-only vào Kaneo
- Kaneo đọc file CSV trực tiếp từ filesystem

**Ưu điểm**: không cần HTTP call, ít latency

**Nhược điểm**: tight coupling, chỉ work khi cùng máy

---

### 3. Database Schema cho Attendance

```typescript
// Bảng chính: lưu raw attendance records từ CSV
export const attendanceRecordTable = pgTable(
  "attendance_record",
  {
    id: text("id").$defaultFn(() => createId()).primaryKey(),
    
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    
    // Map với user trong workspace (có thể null nếu chưa map)
    userId: text("user_id").references(() => userTable.id, { onDelete: "set null" }),
    
    // Raw data từ thiết bị
    deviceUserId: text("device_user_id").notNull(), // ID từ máy chấm công
    deviceUserName: text("device_user_name"), // Tên từ máy (nếu có)
    deviceId: text("device_id"), // Serial number thiết bị
    
    // Timestamp chấm công
    clockTime: timestamp("clock_time", { mode: "date" }).notNull(),
    
    // Type: clock-in (vào), clock-out (ra), break-start, break-end...
    recordType: text("record_type").notNull(), // 'in' | 'out' | 'break-start' | 'break-end'
    
    // Metadata
    sourceFile: text("source_file"), // CSV filename gốc
    importedAt: timestamp("imported_at", { mode: "date" }).defaultNow().notNull(),
    
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("attendance_record_workspaceId_idx").on(table.workspaceId),
    index("attendance_record_userId_idx").on(table.userId),
    index("attendance_record_clockTime_idx").on(table.clockTime),
    
    // Unique constraint: same device user + timestamp = 1 record (idempotent import)
    unique("attendance_record_device_user_time_unique").on(
      table.workspaceId,
      table.deviceUserId,
      table.clockTime,
    ),
  ],
);

// Bảng mapping: thiết bị user ID → Kaneo user
export const attendanceUserMappingTable = pgTable(
  "attendance_user_mapping",
  {
    id: text("id").$defaultFn(() => createId()).primaryKey(),
    
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    
    deviceUserId: text("device_user_id").notNull(),
    deviceUserName: text("device_user_name"),
    
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("attendance_user_mapping_workspace_device_unique").on(
      table.workspaceId,
      table.deviceUserId,
    ),
  ],
);

// Bảng tổng hợp daily: cache computed data cho fast query
export const attendanceDailySummaryTable = pgTable(
  "attendance_daily_summary",
  {
    id: text("id").$defaultFn(() => createId()).primaryKey(),
    
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    
    date: text("date").notNull(), // YYYY-MM-DD
    
    // Computed fields
    firstClockIn: timestamp("first_clock_in", { mode: "date" }),
    lastClockOut: timestamp("last_clock_out", { mode: "date" }),
    workMinutes: integer("work_minutes").default(0), // đổi tên từ totalWorkMinutes để đồng bộ với breakMinutes
    breakMinutes: integer("break_minutes").default(0), // đổi tên từ totalBreakMinutes
    
    // Flags
    isLate: boolean("is_late").default(false),
    isEarlyLeave: boolean("is_early_leave").default(false),
    
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("attendance_daily_summary_workspace_user_date_unique").on(
      table.workspaceId,
      table.userId,
      table.date,
    ),
    index("attendance_daily_summary_date_idx").on(table.date),
  ],
);
```

> **Note - status "Đang làm" (in_progress)**: không cần field riêng, suy ra từ
> `firstClockIn != null && lastClockOut == null`. Xem chi tiết logic tính status
> đầy đủ ở mục [8. Status Logic](#8-status-logic).

---

### 4. Backend API Endpoints

Tạo `apps/api/src/attendance/` (theo pattern hiện tại):

#### `GET /attendance/records/:workspaceId`

- List attendance records (raw + filtered)
- Query params: `userId`, `from`, `to`, `recordType`
- Auth: `workspaceAccess.fromParam("workspaceId")` — admin xem tất cả, user chỉ xem của mình
- **Response DTO**:

```typescript
type AttendanceRecordDTO = {
  id: string;
  userId: string;
  userDisplayName: string;
  userAvatarInitials: string;  // e.g. "NA" từ "Nguyễn Văn A"
  date: string;                // YYYY-MM-DD
  clockIn: string | null;      // HH:mm
  clockOut: string | null;     // HH:mm, null nếu đang làm
  totalMinutes: number | null;
  status: 'on_time' | 'late' | 'early_leave' | 'in_progress';
  deviceId: string | null;
}
```

#### `GET /attendance/summary/:workspaceId`

- Get daily attendance summary (like timesheet view)
- Query params: `userId`, `period` (today, this_week, this_month, custom), `from`, `to`
- Auth: `workspaceAccess.fromParam("workspaceId")` — admin xem tất cả, user chỉ xem của mình
- **Response DTO**:

```typescript
type AttendanceSummaryDTO = {
  userId: string;
  userDisplayName: string;
  userAvatarInitials: string;
  date: string;             // YYYY-MM-DD
  firstClockIn: string | null;   // HH:mm
  lastClockOut: string | null;   // HH:mm
  workMinutes: number | null;
  breakMinutes: number | null;
  status: 'on_time' | 'late' | 'early_leave' | 'in_progress';
}
```

#### `GET /attendance/stats/:workspaceId`

- Admin stats cards (tổng quan workspace hôm nay)
- Auth: `workspaceAccess.fromParam("workspaceId", "admin")` — **admin only**
- **Response DTO**:

```typescript
type AttendanceStatsDTO = {
  todayPresent: number;      // số người đã chấm công hôm nay (e.g. 45)
  todayTotal: number;        // tổng số nhân viên (e.g. 52)
  todayLate: number;         // số người đi muộn hôm nay
  todayEarlyLeave: number;   // số người về sớm hôm nay
  avgWeeklyHours: number;    // giờ làm trung bình tuần này (e.g. 8.2)
}
```

#### `GET /attendance/my-stats/:workspaceId`

- Personal stats cho regular user (stats card cá nhân)
- Auth: `workspaceAccess.fromParam("workspaceId")` — trả về data của user đang đăng nhập
- **Response DTO**:

```typescript
type AttendanceMyStatsDTO = {
  weeklyMinutes: number;        // tổng phút đã làm trong tuần này
  monthlyMinutes: number;       // tổng phút đã làm trong tháng này
  lateCountThisMonth: number;   // số lần đi muộn trong tháng
  todayClockIn: string | null;  // HH:mm
  todayClockOut: string | null; // HH:mm, null nếu chưa ra
}
```

#### `POST /attendance/sync/:workspaceId`

- Manually trigger sync từ wiseeye-receiver (trước đây tên là `/import`, đổi tên cho rõ nghĩa)
- Auth: `workspaceAccess.fromParam("workspaceId", "admin")`
- Response: `{ synced: number, skipped: number, errors: number }`

#### `GET /attendance/export/:workspaceId`

- Export attendance data ra file
- Query params: `userId`, `from`, `to`, `format` (`csv` | `xlsx`)
- Auth: `workspaceAccess.fromParam("workspaceId")` — admin export tất cả, user chỉ export của mình

#### `POST /attendance/user-mapping/:workspaceId`

- Map a device user ID to a Kaneo user (xem thêm flow chi tiết tại mục [9. User Mapping Flow](#9-user-mapping-flow))
- Auth: `workspaceAccess.fromParam("workspaceId", "admin")`

#### `GET /attendance/user-mapping/:workspaceId`

- List all device-to-user mappings (bao gồm cả unmapped device users)
- Auth: `workspaceAccess.fromParam("workspaceId", "admin")`

---

### 5. Background Sync Job

```typescript
// apps/api/src/scheduler/sync-attendance.ts
import { Cron } from "croner";

export function initializeAttendanceSync() {
  // Chạy mỗi 30 phút
  Cron("*/30 * * * *", async () => {
    console.log("[Attendance Sync] Starting...");
    
    try {
      const workspaces = await db.query.workspaceTable.findMany({
        where: /* có config wiseeye */
      });
      
      for (const workspace of workspaces) {
        const csvData = await fetchLatestCSV(workspace.wiseeye_url);
        const records = parseCSV(csvData, workspace.id);
        
        await db.insert(attendanceRecordTable)
          .values(records)
          .onConflictDoNothing();
        
        console.log(`[Attendance Sync] Workspace ${workspace.id}: imported ${records.length} records`);
      }
    } catch (error) {
      console.error("[Attendance Sync] Error:", error);
    }
  });
}
```

Register trong `apps/api/src/scheduler/index.ts`:

```typescript
import { initializeAttendanceSync } from "./sync-attendance";

export function initializeScheduler() {
  // ... existing jobs ...
  initializeAttendanceSync();
}
```

---

### 6. Permissions theo Role

> Dựa trên UI prototype, phân quyền cần chi tiết hơn policy cũ "admin xem all, member xem self".

| Feature | Admin / Owner | Regular User |
|---|---|---|
| Stats tổng quan workspace (hôm nay 45/52, đi muộn 8...) | ✅ | ❌ |
| Xem dữ liệu chấm công của tất cả nhân viên | ✅ | ❌ |
| Filter theo nhân viên | ✅ | ❌ |
| Trigger sync manual (`POST /sync`) | ✅ | ❌ |
| Export toàn bộ workspace | ✅ | ❌ |
| Tab Mapping nhân viên | ✅ | ❌ |
| Xem stats cá nhân (tuần này, tháng này, đi muộn X lần) | ❌ | ✅ |
| Xem giờ vào/ra hôm nay của mình | ❌ | ✅ |
| Xem lịch sử chấm công của chính mình | ✅ | ✅ |
| Export dữ liệu của chính mình | ✅ | ✅ |

**Cách implement**: API tự detect role từ session, không cần query param:
- Nếu `role === 'admin' || role === 'owner'` → return all workspace data
- Nếu `role === 'member'` → filter `WHERE userId = currentUser.id`

---

### 7. Frontend UI

#### Route structure

> **Cập nhật từ prototype**: thay vì 3 routes riêng biệt, tất cả nằm trong 1 page duy nhất với tabs — đơn giản hơn và khớp với UX prototype.

```
apps/web/src/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/
  └─ attendance.tsx    ← 1 route duy nhất, chứa tất cả tabs
       ├─ Tab "Lịch sử chấm công"   (default, cả admin + user)
       ├─ Tab "Tổng hợp theo ngày"  (cả admin + user)
       └─ Tab "Mapping nhân viên"   (admin only, ẩn với regular user)
```

#### Component hierarchy

```tsx
// apps/web/src/components/attendance/attendance-page.tsx
// Container chính: detect role, fetch stats, render tabs
export function AttendancePage({ workspaceId }) {
  const { isAdmin } = useWorkspaceRole(workspaceId);
  // Admin: fetch /stats, User: fetch /my-stats
}

// apps/web/src/components/attendance/admin-stats-bar.tsx
// 4 stat cards cho admin (hôm nay 45/52, đi muộn 8, về sớm 3, avg 8.2h)
export function AdminStatsBar({ stats: AttendanceStatsDTO }) {}

// apps/web/src/components/attendance/user-stats-bar.tsx
// Personal stats card cho regular user (tuần này, tháng này, hôm nay vào/ra)
export function UserStatsBar({ stats: AttendanceMyStatsDTO }) {}

// apps/web/src/components/attendance/attendance-table.tsx
// Tab "Lịch sử chấm công"
// Columns: Nhân viên (hidden for user), Ngày, Giờ vào, Giờ ra, Tổng giờ, Trạng thái, Thiết bị
export function AttendanceTable({ workspaceId, records: AttendanceRecordDTO[] }) 

// apps/web/src/components/attendance/attendance-summary-table.tsx
// Tab "Tổng hợp theo ngày"
// Columns: Nhân viên (hidden for user), Ngày, Vào đầu tiên, Ra cuối cùng, Tổng giờ làm, Giờ nghỉ, Trạng thái
export function AttendanceSummaryTable({ workspaceId, summaries: AttendanceSummaryDTO[] }) {}

// apps/web/src/components/attendance/user-mapping-table.tsx
// Tab "Mapping nhân viên" (admin only)
// Hiển thị device user → Kaneo user, highlight unmapped rows
export function UserMappingTable({ workspaceId, mappings }) {}

// apps/web/src/components/attendance/user-mapping-dialog.tsx
// Dialog "Map ngay" / "Sửa mapping"
// Dropdown fuzzy-suggest Kaneo user từ device name
export function UserMappingDialog({ deviceUserId, deviceUserName, onSave }) {}

// apps/web/src/components/attendance/attendance-filters.tsx
// Filter bar: time range chips (Hôm nay / Tuần này / Tháng này / Custom date)
//             + nhân viên dropdown (admin only)
//             + Export button + Sync button (admin only)
export function AttendanceFilters({ isAdmin, onFilterChange, onExport, onSync }) {}
```

---

### 8. Status Logic

Prototype hiển thị 4 status: `Đúng giờ`, `Đi muộn`, `Về sớm`, `Đang làm`. Cần định nghĩa rõ ngưỡng và priority khi tính status cho mỗi record/summary.

#### Ngưỡng (cần confirm ở mục [Next Steps](#-next-steps), tạm đề xuất)

- **Late threshold**: `clockIn > 08:15`
- **Early leave threshold**: `clockOut < 17:00`
- **In progress**: `clockIn != null && clockOut == null` (chưa chấm ra)

#### Priority khi tính status (trường hợp vừa muộn vừa về sớm)

```typescript
function computeStatus(record: {
  clockIn: Date | null;
  clockOut: Date | null;
}): 'in_progress' | 'late' | 'early_leave' | 'on_time' {
  if (record.clockIn && !record.clockOut) return 'in_progress';

  const isLate = record.clockIn && isAfter(record.clockIn, LATE_THRESHOLD);
  const isEarlyLeave = record.clockOut && isBefore(record.clockOut, EARLY_LEAVE_THRESHOLD);

  // Đề xuất: "late" ưu tiên hiển thị trước "early_leave" vì đi muộn
  // thường được xem là vi phạm nghiêm trọng hơn (ảnh hưởng giờ họp/ca làm đầu ngày)
  if (isLate) return 'late';
  if (isEarlyLeave) return 'early_leave';
  return 'on_time';
}
```

> ⚠️ Priority `late > early_leave` chỉ là đề xuất mặc định — cần confirm với business
> vì trường hợp vừa đi muộn vừa về sớm khá phổ biến và ảnh hưởng đến cách tính lương/KPI.

---

### 9. User Mapping Flow

Prototype có nút **"Map ngay"** ở các device user chưa map. Flow chi tiết:

1. **Trigger**: Admin click "Map ngay" trên 1 row trong tab Mapping (deviceUserId chưa có mapping)
2. **Dialog mở ra** với:
   - Hiển thị `deviceUserId` + `deviceUserName` (raw data từ máy chấm công, ví dụ `NGUYEN VAN A`)
   - Dropdown search chọn Kaneo user trong workspace
   - **Auto-suggest**: normalize + unaccent tên để fuzzy match
     - `NGUYEN VAN A` → unaccent + lowercase → `nguyen van a`
     - So sánh với danh sách workspace members đã unaccent tương tự → gợi ý `Nguyễn Văn A` làm default selection
     - Dùng thư viện đơn giản (Levenshtein distance hoặc string similarity) để rank candidates
3. **Admin xác nhận** (có thể sửa nếu auto-suggest sai) → Save
4. **Backend xử lý khi save mapping**:
   - Insert/update record vào `attendance_user_mapping`
   - **Backfill**: `UPDATE attendance_record SET user_id = :userId WHERE workspace_id = :workspaceId AND device_user_id = :deviceUserId AND user_id IS NULL`
   - Trigger re-compute `attendance_daily_summary` cho các ngày bị ảnh hưởng (những ngày có record vừa được backfill)
5. **Kết quả**: row trong tab Mapping chuyển từ badge "⚠ Chưa map" → "✓ Đã map", và toàn bộ lịch sử cũ của device user đó tự động xuất hiện trong tab Lịch sử/Tổng hợp của Kaneo user tương ứng.

> 💡 Nếu 1 device user đã map nhưng cần đổi sang Kaneo user khác ("Sửa" trong prototype) — áp dụng lại bước 4 (backfill) với `userId` mới, không cần điều kiện `user_id IS NULL`.

---

## 🔧 Implementation Plan - Phân pha

### Phase 1: MVP - Core Functionality (1-2 tuần)

- [ ] Database schema (3 tables: record, mapping, daily_summary)
- [ ] Backend API endpoints: `GET /records`, `GET /summary`, `POST /sync` (đổi tên từ "import"), `GET/POST /user-mapping`
- [ ] Role-based permission filter tại API layer (admin xem all, user chỉ xem của mình — xem mục 6)
- [ ] `GET /stats` (admin) + `GET /my-stats` (user) — cần ngay từ MVP vì stats bar luôn hiển thị theo prototype
- [ ] CSV parser utility + scheduler job (30 min interval)
- [ ] User mapping UI + auto-suggest (fuzzy match) + backfill records cũ sau khi map (xem mục 9)
- [ ] Frontend: 1 page với 3 tabs (Lịch sử chấm công / Tổng hợp theo ngày / Mapping nhân viên) + stats bar theo role
- [ ] Manual sync trigger button (admin only)

**Deliverable**: Admin/user xem được lịch sử chấm công đúng theo role, admin map được device user, stats bar hiển thị đúng

### Phase 2: Aggregation & Reports (1 tuần)

- [ ] Daily summary computation (first in, last out, work/break minutes)
- [ ] Status logic: tính `on_time / late / early_leave / in_progress` theo priority `in_progress > late > early_leave > on_time` (xem mục 8)
- [ ] Tab "Tổng hợp theo ngày" — table UI (không phải calendar, theo đúng prototype)
- [ ] `GET /export` (csv/xlsx), nút Export Excel trên UI

**Deliverable**: Admin/user xem được tổng hợp chấm công theo ngày/tuần/tháng, export được dữ liệu

### Phase 3: Advanced Features (optional, 1-2 tuần)

- [ ] Work schedule configuration (giờ vào chuẩn: 8:00, giờ ra: 17:00)
- [ ] Overtime calculation
- [ ] Leave request integration
- [ ] Real-time notification (webhook push từ wiseeye-receiver)
- [ ] Analytics dashboard (trends, late frequency chart)

---

## 🚨 Những vấn đề cần làm rõ

1. **CSV format từ wiseeye-receiver**:
   - Columns chính xác: `timestamp, user_id, user_name, event_type, device_serial`?
   - Encoding: UTF-8 or Windows-1252 (tiếng Việt)?
   - Delimiter: comma hay semicolon?
   - **→ Cần sample CSV file để test parser**

2. **User ID mapping strategy**:
   - Device user ID format: numeric "001", "123" hay alphanumeric?
   - Có thể dùng tên (name matching) để auto-suggest mapping không?
   - **→ Nên có UI auto-match by fuzzy name, manual confirm**

3. **Multi-workspace support**:
   - 1 wiseeye-receiver có thể serve nhiều workspace không?
   - Mỗi workspace config wiseeye URL riêng?
   - **→ Thêm workspace setting: `wiseeye_receiver_url`, `wiseeye_auth_token`**

4. **Security cho wiseeye-receiver endpoint**:
   - Kaneo access bằng Basic Auth hay API key?
   - Network: EC2 private subnet hay public?
   - **→ Khuyến nghị: API key header, whitelist Kaneo IP**

5. **Data retention**:
   - Giữ attendance records bao lâu? 1 năm? 3 năm?
   - Archive strategy?
   - **→ Implement partition by month, archive after 2 years**

---

## 🎯 Quyết định kiến trúc quan trọng

| Decision | Recommendation | Lý do |
|----------|----------------|-------|
| **Sync method** | **Pull (scheduled, 30 phút/lần)** | Đơn giản, không modify wiseeye-receiver; admin có thể trigger manual qua `POST /sync` |
| **Storage** | **PostgreSQL (không cache CSV)** | Single source of truth, query linh hoạt |
| **User mapping** | **Manual + auto-suggest (unaccent fuzzy match)** | Device ID/name không có chuẩn, cần human confirm; backfill tự động sau khi map |
| **Aggregation** | **Materialized table (`attendance_daily_summary`)** | Fast query cho reports, recompute mỗi lần sync |
| **Permissions** | **Role-based: admin xem all / user xem của mình** | Xem bảng chi tiết ở mục 6; implement tại API layer, không cần query param |
| **API naming** | **`/sync` thay vì `/import`** | "Sync" rõ nghĩa hơn — pull từ nguồn ngoài, không phải upload file |
| **Frontend routing** | **1 route với tabs** | Đơn giản hơn 3 routes riêng; mapping tab ẩn với regular user |
| **Status priority** | **`in_progress > late > early_leave > on_time`** | late ưu tiên trước early_leave; cần confirm với business |
| **Field naming** | **`workMinutes` / `breakMinutes`** | Đồng bộ tên (bỏ prefix `total`) để dùng nhất quán trong DTO và schema |

---

## 📝 Next Steps

1. **Lấy sample CSV** từ wiseeye-receiver để viết parser
2. **Confirm business rules**:
   - Late threshold: > 8:15 AM?
   - Overtime: > 17:30 PM?
   - Break time tính vào total hours không?
3. **Setup workspace config**: thêm setting cho wiseeye URL + credentials vào workspace table
4. **Implement Phase 1**: schema → API → scheduler → basic UI
