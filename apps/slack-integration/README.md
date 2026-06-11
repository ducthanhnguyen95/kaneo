# Kaneo ➔ Slack Integration Bot & Middleware

Dự án này là một **Server Integration Bot & Middleware** được viết bằng **TypeScript** chạy trên nền **Node.js** và **PostgreSQL**. Dự án đóng vai trò cầu nối hai chiều giữa nền tảng quản lý công việc **Kaneo** và ứng dụng **Slack** của doanh nghiệp.

---

## 🎯 Mục tiêu & Giải pháp (Business & Solution Architecture)

Hệ thống cung cấp giải pháp tích hợp hai chiều (Two-Way Integration):

### 1. Chiều đi: Kaneo ➔ Middleware ➔ Slack (Thông báo tự động)
- **Kích hoạt**: Khi một công việc (task) được tạo hoặc gán cho thành viên trên Kaneo, Kaneo sẽ phát một Webhook tới Middleware.
- **Xử lý**:
  - Đối chiếu email của người được gán (`assignee_email`) với tài khoản Slack để lấy **Slack User ID**.
  - Để tối ưu hiệu năng và tránh bị giới hạn rate-limit từ Slack API, hệ thống sử dụng một bảng cơ sở dữ liệu PostgreSQL (`user_mapping`) làm bộ nhớ cache vật lý bền vững.
    - **Lần đầu (Cache Miss)**: Gọi API Slack tra cứu ID qua email ➔ Lưu ID vào DB ➔ Gửi tin nhắn.
    - **Các lần sau (Cache Hit)**: Lấy trực tiếp Slack ID từ DB ➔ Gửi tin nhắn ngay lập tức.
- **Thông báo**: Gửi tin nhắn Direct Message (DM) tới thành viên đó dưới dạng giao diện **Slack Block Kit** trực quan, kèm nút bấm liên kết nhanh (Deep-link) mở thẳng chi tiết công việc trên Kaneo.

### 2. Chiều về: Slack App ➔ Middleware ➔ Kaneo (Tương tác & Tạo việc nhanh)
- **Slash Command**: Người dùng gõ lệnh `/kaneo` trên Slack.
- **Tạo nhanh qua dòng lệnh**: Gõ `/kaneo create [Tên công việc]` để tạo ngay một task mới trên Kaneo vào dự án mặc định.
- **Tạo qua giao diện (Interactive Modal)**:
  - Gõ lệnh `/kaneo` hoặc click nút bấm ➔ Hệ thống kích hoạt hiển thị một **Slack Modal Popup** ngay trên màn hình Slack.
  - Người dùng nhập tiêu đề công việc, chọn người thực hiện (Assignee) từ danh sách thành viên Slack.
  - Khi submit modal, middleware tự động giải mã thành viên Slack thành email tương ứng ➔ Tra cứu tài khoản Kaneo ➔ Gọi REST API của Kaneo để tạo task.

---

## 🛠️ Công nghệ sử dụng (Tech Stack)

- **Ngôn ngữ**: TypeScript (đảm bảo type-safe nghiêm ngặt, tự động biên dịch sang CommonJS JS).
- **Runtime**: Node.js v18+.
- **Framework & SDK**:
  - `@slack/bolt`: SDK chính thức của Slack để xây dựng Slack Apps (xử lý Web API, Event API, Slash Commands, Modals, và Verification).
  - `express`: Tích hợp định tuyến HTTP tùy chỉnh phục vụ cho Webhook từ Kaneo nhận về.
- **Cơ sở dữ liệu**:
  - `pg` (node-postgres): Thư viện tương tác PostgreSQL hiệu năng cao thông qua Connection Pooling.
- **Trình chạy và đóng gói**:
  - `tsx`: Chạy trực tiếp mã nguồn TypeScript cực nhanh với chế độ hot-reload watch khi dev.
  - `typescript` (`tsc`): Trình biên dịch mã nguồn TS thành JS chuẩn trước khi triển khai production.
- **Logging**:
  - Bộ Logger tùy chỉnh tích hợp sẵn ([logger.ts](file:///Users/glenfiddich.be.victor/Documents/projects/kaneo/apps/slack-integration/src/utils/logger.ts)) hỗ trợ log màu sắc trực quan ở môi trường local/test và log định dạng JSON cấu trúc ở môi trường production (phục vụ Datadog, CloudWatch, GCP Logging).

---

## 📁 Cấu trúc thư mục dự án

```plaintext
slack-integration/
├── dist/                  # Thư mục chứa mã nguồn JS sau khi compile (Production run)
├── src/                   # Mã nguồn gốc TypeScript
│   ├── app.ts             # Điểm khởi chạy chính (Entry Point), setup Bolt App & routes Express
│   ├── config/
│   │   └── db.ts          # Cấu hình PostgreSQL Pool & Logic tự động khởi tạo bảng
│   ├── controllers/
│   │   └── webhook.ts     # Trình xử lý Webhook nhận payload từ Kaneo
│   ├── services/
│   │   └── slack.ts       # Service gọi API Slack (lookup ID, gửi Block Kit UI)
│   └── utils/
│       └── logger.ts      # Tiện ích logging chuẩn hóa đa môi trường
├── tsconfig.json          # Cấu hình compiler TypeScript
├── package.json           # Scripts chạy ứng dụng & quản lý dependencies
└── .env                   # Cấu hình tham số môi trường bí mật (chứa tokens, credentials)
```

---

## ⚙️ Hướng dẫn cài đặt và thiết lập Local

### Bước 1: Chuẩn bị Cơ sở dữ liệu
Đảm bảo bạn có 2 cơ sở dữ liệu PostgreSQL trống chạy trên máy local hoặc cloud:
1. Cơ sở dữ liệu của chính **Slack Integration** (Lưu bảng ánh xạ `user_mapping`).
2. Cơ sở dữ liệu của **Kaneo** (Bot cần quyền đọc bảng `user` và `project` của Kaneo để thực hiện tìm kiếm tài khoản khi tạo task).

### Bước 2: Tạo file cấu hình `.env`
Sao chép cấu hình mẫu sang file `.env` ở thư mục gốc của dự án:
```bash
cp .env.example .env
```
Điền đầy đủ các thông tin cấu hình dưới đây:
```env
# General URLs
APP_URL=http://localhost:3000

# Cấu hình Slack App (Lấy từ Slack API Dashboard)
SLACK_BOT_TOKEN=
SLACK_SIGNING_SECRET=

# Database của chính Bot để lưu mapping user
DATABASE_URL=

# Cấu hình liên kết đến Kaneo API để tạo task ngược lại
KANEO_API_URL=
KANEO_API_KEY=
```

### Bước 3: Cài đặt thư viện phụ thuộc
Dự án sử dụng trình quản lý gói `pnpm`:
```bash
pnpm install
```

### Bước 4: Khởi động PostgreSQL Database bằng Docker
Dự án cung cấp file `compose.yml` để quản lý PostgreSQL container. Đảm bảo bạn đã cài Docker & Docker Compose:

**Khởi động PostgreSQL:**
```bash
docker-compose up -d
```
Lệnh này sẽ:
- Tạo container PostgreSQL (tên: `slack_integration_postgres`)
- Map port 5435 (host) ➔ 5432 (container)
- Tạo database: `slack_integration_db`
- Tạo user: `slack_integration_user` / password: `slack_integration_password`
- Lưu data vào volume `slack_integration_postgres_data` (persistent storage)

**Dừng PostgreSQL:**
```bash
docker-compose down
```

**Xem logs PostgreSQL:**
```bash
docker-compose logs -f db
```

**Kết nối vào Database trực tiếp (nếu cần debug):**
```bash
docker-compose exec db psql -U slack_integration_user -d slack_integration_db
```

---

## 🚀 Các lệnh chạy dự án

| Lệnh | Môi trường | Mô tả |
| :--- | :--- | :--- |
| `pnpm dev` | **Local / Dev** | Khởi chạy server giám sát mã nguồn thay đổi trực tiếp (Watch Mode) bằng `tsx`. |
| `pnpm build` | **Build** | Biên dịch toàn bộ mã nguồn TypeScript (`src/`) sang JavaScript (`dist/`). |
| `pnpm start` | **Production** | Khởi chạy server bằng file JS đã biên dịch trong thư mục `dist/index.js`. |
| `pnpm format` | **Format** | Tự động định dạng (format) lại mã nguồn theo chuẩn Google Style qua Biome. |
| `pnpm lint` | **Lint** | Phân tích cú pháp tĩnh và cảnh báo chất lượng code bằng Biome linter. |
| `pnpm check` | **Format & Lint** | Kiểm tra và tự động sửa các lỗi định dạng cũng như lint trong thư mục `src/`. |

---

## 🌐 Thiết lập trên Slack API Dashboard

Để bot tương tác được, bạn cần cấu hình các tính năng sau trên trang cấu hình Slack App của bạn:

### 1️⃣ Tạo Slack App mới
- Vào [Slack API Dashboard](https://api.slack.com/apps)
- Click **"Create New App"** → Chọn **"From scratch"**
- Nhập **App Name**: `Slack Integration` (hoặc tên tuỳ thích)
- Chọn **Workspace** của bạn
- Click **Create App**

### 2️⃣ Cấu hình OAuth & Permissions (Scopes)
1. Vào phần **OAuth & Permissions** (sidebar trái)
2. Cuộn xuống **Scopes** → **Bot Token Scopes**
3. Click **Add an OAuth Scope** và thêm các scopes sau:
   - `chat:write` - Gửi tin nhắn trực tiếp
   - `users:read` - Xem thông tin user
   - `users:read.email` - **[QUAN TRỌNG]** Tra cứu User ID theo Email
   - `commands` - Nhận và xử lý Slash Commands (`/kaneo`)
4. Cuộn lên **OAuth Tokens for Your Workspace**
5. Click **Install to Workspace** (nếu lần đầu)
6. **Cho phép** quyền khi Slack yêu cầu
7. Copy token `xoxb-...` (Bot User OAuth Token) → dán vào `.env` (**`SLACK_BOT_TOKEN`**)

### 3️⃣ Lấy Signing Secret
1. Vào phần **Basic Information** (sidebar trái)
2. Tìm **App Credentials**
3. Copy **Signing Secret** → dán vào `.env` (**`SLACK_SIGNING_SECRET`**)

### 4️⃣ Bật Socket Mode & Lấy App Token
1. Vào phần **Basic Information** (sidebar trái) -> cuộn xuống **App-Level Tokens**
2. Click **Generate Token** -> Đặt tên (ví dụ: `AppToken`) -> Thêm scope `connections:write`
3. Copy token `xapp-...` -> dán vào `.env` (**`SLACK_APP_TOKEN`**)
4. Vào phần **Socket Mode** (sidebar trái) -> Bật toggle **"Enable Socket Mode"**

### 5️⃣ Cấu hình Event Subscriptions
1. Vào phần **Event Subscriptions** (sidebar trái) -> Bật toggle **"Enable Events"**
2. Cuộn xuống **Subscribe to bot events** -> Click **Add Bot User Event** và thêm:
   - `app_mention` - Khi ai đó mention bot
   - `message.im` - Direct message tới bot
3. Click **Save Changes**

### 6️⃣ Cấu hình Slash Command `/kaneo`
1. Vào phần **Slash Commands** (sidebar trái) -> Click **Create New Command**
2. Điền thông tin:
   - **Command**: `/kaneo`
   - **Short Description**: `Tạo task mới trên Kaneo`
   - **Usage hint**: `create [Tên công việc]` (tuỳ chọn)
3. Click **Save**

### 7️⃣ Cấu hình Interactivity (cho Modal & Buttons)
1. Vào phần **Interactivity & Shortcuts** (sidebar trái) -> Bật toggle **"Interactivity"**
2. Click **Save Changes**

---

## 🔍 Checklist Setup Bot & Kaneo

### ✅ Slack Bot Setup Checklist
- [ ] Slack App đã tạo
- [ ] OAuth Scopes: `chat:write`, `users:read`, `users:read.email`, `commands` ✅
- [ ] Bot Token (`SLACK_BOT_TOKEN`) đã lưu vào `.env`
- [ ] Signing Secret (`SLACK_SIGNING_SECRET`) đã lưu vào `.env`
- [ ] Bot đã install vào Workspace
- [ ] Event Subscriptions bật & Request URL hợp lệ
- [ ] Slash Command `/kaneo` đã tạo
- [ ] Interactivity bật & Request URL hợp lệ

### ✅ Kaneo API Setup Checklist
- [ ] Kaneo API Token/Key đã lưu vào `.env` (**`KANEO_API_KEY`**)
- [ ] Kaneo API Base URL đã lưu vào `.env` (**`KANEO_API_URL`**)
- [ ] Webhook từ Kaneo ➔ Bot: `http://localhost:3000/api/webhook/kaneo` (local) hoặc `http://slack-integration:3000/api/webhook/kaneo` (Docker network)

### ✅ Local Setup Checklist
- [ ] Node.js v18+ đã cài
- [ ] Docker & Docker Compose đã cài
- [ ] `pnpm install` đã chạy xong
- [ ] `.env` file đã tạo và điền đủ thông tin
- [ ] `docker-compose up -d` PostgreSQL chạy thành công
- [ ] Database connection test: `docker-compose exec db psql -U slack_integration_user -d slack_integration_db`

---

## 🧪 Các Endpoint chính & Hướng dẫn kiểm tra nhanh

### 1. Health Check Endpoint
Gọi API kiểm tra trạng thái hoạt động:
```bash
curl http://localhost:3000/health
```

### 2. Giả lập Kaneo gửi Webhook gán Task
Bạn có thể giả lập Kaneo đẩy thông báo sang cho Bot bằng cách gửi yêu cầu POST đến endpoint webhook:
```bash
curl -X POST http://localhost:3000/api/webhook/kaneo \
  -H "Content-Type: application/json" \
  -d '{
    "event_type": "task_assigned",
    "task_id": "TSK-9912",
    "task_name": "Tích hợp Slack Block Kit và TS migration",
    "assignee_email": "member@company.com",
    "task_url": "http://localhost:5173/tasks/TSK-9912"
  }'
```
- **Lần đầu gán**: Bạn sẽ thấy log `[Database] [MISS]` -> Tìm kiếm trên Slack -> Lưu DB -> Gửi tin nhắn Slack.
- **Lần sau gán**: Bạn sẽ thấy log `[Database] [HIT]` -> Lấy thông tin trực tiếp từ DB không cần gọi Slack API tra cứu nữa.

---

## 📋 Prerequisites & Chuẩn bị

Trước khi chạy dự án, hãy đảm bảo bạn có:

### 🖥️ Công cụ bắt buộc
- **Node.js v18+** - [Download tại nodejs.org](https://nodejs.org/)
- **pnpm v8+** - Cài bằng `npm install -g pnpm`
- **Docker & Docker Compose** - [Download tại docker.com](https://www.docker.com/products/docker-desktop)
- **Git** - Để version control

### 🔑 Accounts & Credentials
- **Slack Workspace** - Bạn phải có quyền admin để tạo Slack App
- **Kaneo Account** - Phải có API key & Database access
- **PostgreSQL** - Dự án cung cấp sẵn PostgreSQL container qua Docker

---

## 🚦 Quy trình khởi động Local Development

### Bước 1: Khởi động PostgreSQL
```bash
docker-compose up -d
# Kiểm tra container chạy: docker ps
```

### Bước 2: Khởi động Bot Server (Dev Mode)
Mở terminal mới:
```bash
pnpm dev
# Output: Server listening on http://localhost:3000
```


### Bước 4: Test Bot
Vào Slack Workspace của bạn → Gõ `/kaneo` hoặc mention bot → Kiểm tra response

---

## 🐛 Troubleshooting

### ❌ Bot không nhận Slash Command `/kaneo`
**Nguyên nhân**: Socket Mode chưa được kích hoạt hoặc cấu hình thiếu `SLACK_APP_TOKEN`
**Giải pháp**:
1. Đảm bảo toggle **Socket Mode** đã được bật trong Slack API Dashboard.
2. Đảm bảo biến `SLACK_APP_TOKEN` trong `.env` đã được điền chính xác.
3. Khởi động lại bot: `Ctrl+C` ➔ `pnpm dev`.

### ❌ "users_not_found" Error
**Nguyên nhân**: Email không tồn tại trên Slack Workspace
**Giải pháp**:
1. Kiểm tra email chính xác
2. Xác nhận Scope `users:read.email` đã cấp
3. Bot phải install lại trong workspace

### ❌ Database Connection Error
**Nguyên nhân**: PostgreSQL container không chạy hoặc `.env` DATABASE_URL sai
**Giải pháp**:
1. Kiểm tra container: `docker ps`
2. Khởi động lại: `docker compose restart db` (hoặc `docker compose -f compose.local.yml restart db`)
3. Kiểm tra `.env`: `DATABASE_URL=postgresql://kaneo:31077191ca7d1d41166c3fbd89b137e8@localhost:5433/kaneo`

---

## 📝 File `.env.example` - Mẫu Cấu hình

Tạo file `.env` từ mẫu này:
```env
# ===== General URLs =====
APP_URL=http://localhost:3000

# ===== SLACK CONFIGURATION =====
SLACK_BOT_TOKEN=xoxb-your-real-token-here
SLACK_SIGNING_SECRET=your-signing-secret-here
SLACK_APP_TOKEN=xapp-your-app-token-here

# ===== BOT DATABASE (PostgreSQL - slack-integration) =====
DATABASE_URL=postgresql://kaneo:31077191ca7d1d41166c3fbd89b137e8@localhost:5433/kaneo

# ===== KANEO INTEGRATION =====
KANEO_API_URL=https://kaneo.yourcompany.com/api
KANEO_API_KEY=your-kaneo-api-key-here

# ===== ENVIRONMENT =====
NODE_ENV=development
```
