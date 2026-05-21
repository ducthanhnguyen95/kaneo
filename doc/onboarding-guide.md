# Hướng dẫn Onboarding — Kaneo

Tài liệu này giúp dev mới clone repo, chạy local và hiểu kiến trúc. Mọi port, endpoint, class và biến môi trường đều lấy từ code trong repo (không suy đoán).

## Tài liệu liên quan

| Tài liệu | Mục đích |
|----------|----------|
| [`CLAUDE.md`](../CLAUDE.md) | Tổng quan kiến trúc + convention dành cho AI/agent |
| [`CONTRIBUTING.md`](../CONTRIBUTING.md) | Quy trình đóng góp + i18n chi tiết |
| [`ENVIRONMENT_SETUP.md`](../ENVIRONMENT_SETUP.md) | Setup env + troubleshooting đầy đủ |
| [`doc/entity-relationship-diagram.md`](./entity-relationship-diagram.md) | Sơ đồ ERD + giải thích chi tiết schema PostgreSQL |
| [`charts/kaneo/README.md`](../charts/kaneo/README.md) | Deploy Helm/Kubernetes |
| [`apps/docs/`](../apps/docs/) | Site công khai (Mintlify): https://kaneo.app/docs/core |
| [`.cursor/rules/`](../.cursor/rules/) | Project rules cho Cursor (database, frontend, backend, …) |

## Mục lục

1. [Tầng 1 — Business](#tầng-1--business)
2. [Glossary](#glossary)
3. [Kiến trúc](#kiến-trúc)
4. [Tầng 2 — Tech stack & Setup local](#tầng-2--tech-stack--setup-local)
5. [Ports & thứ tự khởi động](#ports--thứ-tự-khởi-động)
6. [Coding convention](#coding-convention)
7. [Tầng 3 — Git flow & CI/CD](#tầng-3--git-flow--cicd)
8. [Module structure](#module-structure)
9. [Luồng nghiệp vụ chính](#luồng-nghiệp-vụ-chính)
10. [Walkthrough — thêm 1 feature từ A đến Z](#walkthrough--thêm-1-feature-từ-a-đến-z)
11. [Testing](#testing)
12. [i18n quick reference](#i18n-quick-reference)
13. [Troubleshooting (rút gọn)](#troubleshooting-rút-gọn)
14. [Phụ lục — API/RPC summary](#phụ-lục--apirpc-summary)

---

## Tầng 1 — Business

### Bài toán

**Kaneo** là nền tảng quản lý dự án **self-hosted**, mã nguồn mở (MIT), tập trung vào giao diện gọn và hiệu năng — không phải bộ công cụ “all-in-one” nặng. Dữ liệu nằm trên hạ tầng của bạn; có thể triển khai qua Docker Compose, Helm/Kubernetes hoặc [drim](https://github.com/usekaneo/drim).

### Bảng service / khả năng

| Thành phần | Package / image | Khả năng chính |
|------------|-----------------|----------------|
| **API** | `@kaneo/api` · `ghcr.io/usekaneo/api` | REST + OpenAPI, auth (Better Auth), WebSocket realtime, tích hợp GitHub/Gitea/Slack/Discord/Telegram/webhook, MCP server, scheduler nhắc due date |
| **Web** | `@kaneo/web` · `ghcr.io/usekaneo/web` | SPA React: board Kanban, backlog, Gantt, epics, settings workspace/project, i18n |
| **Kaneo (all-in-one)** | `ghcr.io/usekaneo/kaneo` | API + nginx phục vụ static web trên **một cổng 5173** (`Dockerfile.kaneo`, `deploy/kaneo-entrypoint.sh`) |
| **PostgreSQL** | `postgres:16-alpine` | Lưu trữ chính (Drizzle ORM, migration tự chạy khi API khởi động) |
| **Redis / Valkey** (tùy chọn) | `valkey/valkey` (comment trong `compose.yml`) | Pub/Sub WebSocket khi chạy nhiều instance API |
| **Docs** | `apps/docs/` (Mintlify) | Tài liệu công khai tại [kaneo.app/docs](https://kaneo.app/docs/core) |
| **MCP CLI** | `packages/mcp` | Client MCP cho IDE/agent (`kaneo-mcp`) |

**Không có trong repo:** gRPC, Kafka, message queue nghiệp vụ — realtime dùng **WebSocket** + **EventEmitter** trong process (và Redis Pub/Sub khi HA).

### Stakeholders (theo repo & docs)

| Vai trò | Liên quan |
|---------|-----------|
| Người dùng cuối | Workspace, project, task, thời gian, thông báo |
| Admin / self-hoster | `.env`, Docker/Helm, `ENVIRONMENT_SETUP.md` |
| Contributor | `CONTRIBUTING.md`, CI, Conventional Commits, Husky |
| Tích hợp bên ngoài | GitHub App webhook, Gitea webhook, outgoing webhooks, MCP |

---

## Glossary

### Hạ tầng & runtime

| Thuật ngữ | Trong code / config |
|-----------|---------------------|
| Monorepo | `pnpm-workspace.yaml`: `apps/**`, `packages/**` |
| Turbo | `turbo.json` — orchestrate `build`, `dev`, `lint`, `test` |
| API server | `apps/api/src/index.ts` — `createApp()`, `startServer(port=1337)` |
| Web dev server | `apps/web/vite.config.ts` — `server.port: 5173` |
| DB migration | `runStartupTasks()` → `migrate(db, { migrationsFolder: .../drizzle })` |
| Health check | `GET /api/health` → `{ status: "ok" }` |
| OpenAPI | `GET /api/openapi` — merge Hono + Better Auth schema |
| CORS | `apps/api/src/index.ts` — `CORS_ORIGINS`, `KANEO_CLIENT_URL` |
| HA WebSocket | `REDIS_URL` / `REDIS_SENTINELS` / `REDIS_CLUSTER_NODES` → `RedisBroadcastAdapter` |
| Scheduler | `apps/api/src/scheduler/index.ts` — Cron `*/5 * * * *` → `checkDueDateReminders` |

### Nghiệp vụ (domain)

| Khái niệm | Bảng / module |
|-----------|----------------|
| User / Session | `userTable`, `sessionTable`, `accountTable` — `apps/api/src/auth.ts` |
| Workspace | `workspaceTable`, `workspaceUserTable` — plugin `organization` (Better Auth) |
| Team | `teamTable`, `teamMemberTable` — `apps/api/src/team/` |
| Project | `projectTable` — `apps/api/src/project/` |
| Column (trạng thái board) | `columnTable` — `apps/api/src/column/` |
| Task | `taskTable` — `apps/api/src/task/` |
| Epic / subtask | `taskTable` + `parentId`, `types` — `listEpics`, hierarchy |
| Label | `labelTable` — `apps/api/src/label/` |
| Comment / Activity | `commentTable`, `activityTable` |
| Time entry | `timeEntryTable` — `apps/api/src/time-entry/` |
| Workflow rule | `workflowRuleTable` — `apps/api/src/workflow-rule/` |
| Notification | `notificationTable`, preferences — `notification/`, `notification-preferences/` |
| Integration | `githubIntegrationTable`, `integrationTable` + plugins trong `apps/api/src/plugins/` |
| Asset (file) | `assetTable` + S3 — `apps/api/src/storage/s3` |
| API key | `apikeyTable` — Better Auth `@better-auth/api-key` |
| Device auth (CLI/MCP) | `deviceCodeTable`, client mặc định `kaneo-cli`, `kaneo-mcp` |

---

## Kiến trúc

### Sơ đồ tổng quan (development)

```mermaid
flowchart TB
  subgraph client["Client"]
    Browser["Browser :5173\n@kaneo/web"]
    MCP["MCP Client\npackages/mcp"]
  end

  subgraph api["API :1337"]
    Hono["Hono app\napps/api/src/index.ts"]
    Auth["Better Auth\n/api/auth/*"]
    WS["WebSocket\n/api/ws/:projectId"]
    Events["EventEmitter\napps/api/src/events"]
    Plugins["Plugins\napps/api/src/plugins"]
  end

  subgraph data["Data"]
    PG[("PostgreSQL :5432")]
    Redis[("Redis :6379\noptional")]
    S3["S3 / object storage\noptional"]
  end

  Browser -->|"HTTP + cookies\nVITE_API_URL"| Hono
  Browser -->|"WS"| WS
  MCP -->|"/api/mcp"| Hono
  Hono --> Auth
  Hono --> PG
  WS --> Events
  Events --> Plugins
  WS -.->|"Pub/Sub if configured"| Redis
  Hono --> S3
```

### Bảng giao tiếp

| Từ | Đến | Giao thức | Đường dẫn / ghi chú |
|----|-----|-----------|---------------------|
| Web → API | HTTP(S) | REST JSON dưới prefix `/api` | Client: `packages/libs/src/hono.ts` — `hc<AppType>(apiUrl)` |
| Web → API | WebSocket | `ws://host/api/ws/:projectId?windowId=` | Header `X-Kaneo-Window-Id` trên HTTP; query `windowId` trên WS |
| Browser → API | Auth | Better Auth | `basePath: "/api/auth"` (`auth.ts`) |
| GitHub → API | Webhook | HTTP POST | `/api/github-integration/webhook` |
| Gitea → API | Webhook | HTTP POST | `/api/gitea-integration/webhook/:integrationId` |
| MCP → API | MCP Streamable HTTP | OAuth + `/api/mcp` | `apps/api/src/mcp/index.ts` |
| API → PostgreSQL | TCP | `DATABASE_URL` | Drizzle |
| API ↔ Redis | TCP (optional) | `REDIS_*` | `InMemoryBroadcastAdapter` hoặc `RedisBroadcastAdapter` |
| API → SMTP | TCP (optional) | `SMTP_*` | `@kaneo/email` templates |
| API → S3 | HTTPS (optional) | AWS SDK | upload asset task |

### Production — image `kaneo` (một container)

```mermaid
flowchart LR
  User["User :5173"] --> Nginx["nginx :5173"]
  Nginx -->|"/api/*"| API["Node API :1337"]
  Nginx -->|"/* static"| SPA["React build"]
  API --> PG[("PostgreSQL")]
```

Cấu hình proxy: `apps/web/nginx.kaneo.conf` — `/api/` → `127.0.0.1:1337`, static → `/usr/share/nginx/html`.

---

## Tầng 2 — Tech stack & Setup local

### Tech stack (version từ `package.json` / CI)

| Layer | Công nghệ | Version (repo) |
|-------|-----------|----------------|
| Runtime | Node.js | `>=20.19.0` (root); CI/Docker: **20.20.2** |
| Package manager | pnpm | **10.32.1** (`packageManager`) |
| Monorepo | Turbo | **^2.7.2** |
| API framework | Hono | **^4.12.16** (api), override **4.12.14** (root) |
| API runtime | `@hono/node-server`, `@hono/node-ws` | **^1.19.13**, **^1.3.0** |
| ORM | Drizzle + `pg` | **^0.45.2**, **^8.20.0** |
| Auth | better-auth | **^1.6.9** |
| Validation | Valibot | **^1.2.0** |
| API build | esbuild | **0.27.3** / **0.27.4** |
| Frontend | React | **^19.2.4** |
| Router / data | TanStack Router, React Query | **^1.167.0**, **^5.100.9** |
| Bundler | Vite | **^7.3.2** |
| CSS | Tailwind | **^4.2.1** |
| Lint/format | Biome | **2.4.8** |
| DB (compose) | PostgreSQL | **16-alpine** |
| Test | Vitest | **^4.1.5** |
| TypeScript | | **5.8.3** (root), **~5.9.3** (api) |

### Prerequisites

- **Node.js** ≥ 20.19 (khuyến nghị 20.20.x như CI)
- **pnpm** 10.32.1 (`corepack enable && corepack prepare pnpm@10.32.1 --activate`)
- **PostgreSQL** 16 (local hoặc Docker)
- **Git**

Tùy chọn: Docker (Compose), Redis (test HA WebSocket).

### Setup local — từng bước

#### 1. Clone & cài dependency

```bash
git clone https://github.com/usekaneo/kaneo.git
cd kaneo
pnpm install
```

#### 2. Infra — PostgreSQL

**Cách A — Docker Compose (chỉ DB):**

```bash
# Tạo .env từ mẫu
cp .env.sample .env
# Điền POSTGRES_PASSWORD, AUTH_SECRET (openssl rand -hex 32)

docker compose up -d postgres
```

`compose.yml`: Postgres **5432**, healthcheck `pg_isready -U kaneo -d kaneo`.

**Cách B — Postgres có sẵn:** set `DATABASE_URL` trong `.env`.

#### 3. Biến môi trường (bắt buộc tối thiểu)

File **một** `.env` ở root (xem `.env.sample`, `ENVIRONMENT_SETUP.md`):

| Biến | Ví dụ dev | Ghi chú |
|------|-----------|---------|
| `KANEO_CLIENT_URL` | `http://localhost:5173` | URL web |
| `KANEO_API_URL` | `http://localhost:1337` | URL API (mặc định `http://localhost:1337` nếu unset — xem `apps/api/src/auth.ts` dòng 38) |
| `AUTH_SECRET` | ≥ 32 ký tự (`openssl rand -hex 32`) | Nếu **set mà < 32 ký tự** → API exit (`auth.ts:73`). Nếu **unset**: image `kaneo` tự sinh random ephemeral (`deploy/kaneo-entrypoint.sh:47`) — sessions không sống qua restart. Production phải set cố định. |
| `DATABASE_URL` | `postgresql://kaneo:pass@localhost:5432/kaneo` | Hoặc derive từ `POSTGRES_*` trong Docker entrypoint |
| `POSTGRES_DB` / `USER` / `PASSWORD` | `kaneo` / `kaneo` / `...` | Dùng cho Compose |
| `VITE_API_URL` | `http://localhost:1337` | Tùy chọn dev web — client tự thêm `/api` (`packages/libs/src/api-url.ts`) |
| `VITE_APP_URL` | `http://localhost:5173` | Tùy chọn — dùng cho link tuyệt đối |
| `DEVICE_AUTH_CLIENT_IDS` | `kaneo-cli,kaneo-mcp` (mặc định) | Whitelist OAuth Device Flow client IDs. Để trống = chấp nhận `kaneo-cli` + `kaneo-mcp`. Thêm custom: `kaneo-cli,kaneo-mcp,my-app` |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated. Để trống trong dev = allow all |

Tùy chọn nâng cao (xem [`ENVIRONMENT_SETUP.md`](../ENVIRONMENT_SETUP.md)): `REDIS_*` (HA WebSocket), `SMTP_*` (email), `GITHUB_OAUTH_*` (SSO), `GITHUB_APP_*` (integration), `DISABLE_REGISTRATION`, `DISABLE_PASSWORD_REGISTRATION`.

#### 4. Build (lần đầu hoặc trước commit)

```bash
pnpm build
```

#### 5. Chạy service

```bash
# API + Web song song (Turbo)
pnpm dev
```

Hoặc từng app:

```bash
pnpm --filter @kaneo/api dev      # tsx watch → :1337
pnpm --filter @kaneo/web dev      # Vite → :5173
```

**URLs hữu ích khi chạy local:**

| URL | Mô tả |
|-----|-------|
| http://localhost:5173 | Web (SPA) |
| http://localhost:1337/api/health | API health check |
| http://localhost:1337/api/config | Config public (registration, providers, …) |
| http://localhost:1337/api/openapi | OpenAPI 3.0.3 JSON (load vào Swagger UI / Postman) |
| http://localhost:1337/api/auth/get-session | Session hiện tại (sau khi đăng nhập) |
| http://localhost:4983 | Drizzle Studio (chạy `pnpm --filter @kaneo/api db:studio`) |

**Migration:** tự chạy trong `runStartupTasks()` khi API start — không cần `db:migrate` thủ công trừ khi generate schema mới:

```bash
pnpm --filter @kaneo/api db:generate   # sau sửa schema.ts → tạo file SQL trong apps/api/drizzle/
pnpm --filter @kaneo/api db:migrate    # chạy tay (nếu muốn không qua API)
pnpm --filter @kaneo/api db:studio     # mở Drizzle Studio (DB GUI)
```

Xem chi tiết schema và quan hệ trong [`doc/entity-relationship-diagram.md`](./entity-relationship-diagram.md).

#### First-day checklist

- [ ] Clone repo + `corepack enable && pnpm install`.
- [ ] Copy `.env.sample` → `.env`, đặt `POSTGRES_PASSWORD` và `AUTH_SECRET=$(openssl rand -hex 32)`.
- [ ] `docker compose up -d postgres` (hoặc dùng Postgres có sẵn).
- [ ] `pnpm dev` → mở http://localhost:5173.
- [ ] Đăng ký tài khoản đầu tiên (user đầu tiên không bị giới hạn).
- [ ] Tạo workspace + project test.
- [ ] Mở http://localhost:1337/api/openapi load vào Swagger UI để xem toàn bộ endpoint.
- [ ] Chạy `pnpm --filter @kaneo/api db:studio` để xem dữ liệu thật trong Drizzle Studio.
- [ ] Đọc [`doc/entity-relationship-diagram.md`](./entity-relationship-diagram.md) hiểu mô hình dữ liệu.
- [ ] Đọc [`CLAUDE.md`](../CLAUDE.md) hiểu pattern và convention.

#### 6. Compose dev tách API/Web (tùy chọn)

```bash
cp .env.sample .env.local   # điền đủ biến
docker compose -f compose.local.yml up --build
```

`compose.local.yml`: `postgres` → `api:1337` → `web:5173`.

### Kiểm tra nhanh

```bash
curl http://localhost:1337/api/health
curl http://localhost:1337/api/config
pnpm test                    # unit tests (Turbo)
pnpm test:integration        # cần Postgres (CI dùng kaneo_test)
pnpm lint
```

---

## Ports & thứ tự khởi động

| Service | Port (host) | File tham chiếu |
|---------|-------------|----------------|
| PostgreSQL | **5432** | `compose.yml`, `compose.local.yml` |
| API | **1337** | `apps/api/src/index.ts` (`startServer(..., 1337)`) |
| Web (Vite dev) | **5173** | `apps/web/vite.config.ts` |
| Web/API (image `kaneo`) | **5173** (public) | nginx → API nội bộ **1337** |
| Redis (optional) | **6379** | comment `compose.yml` |
| Kubernetes (Helm) | **5173** ClusterIP | `charts/kaneo/values.yaml` → `kaneo.service.port` |

### Thứ tự khởi động

```mermaid
sequenceDiagram
  participant PG as PostgreSQL
  participant API as @kaneo/api
  participant Web as @kaneo/web

  PG->>PG: healthy (pg_isready)
  API->>PG: migrate + plugins + WS adapter
  Note over API: runStartupTasks()
  Web->>API: fetch /api/config, auth
```

1. **PostgreSQL** — phải healthy trước (`depends_on: condition: service_healthy`).
2. **API** — migration, `initializePlugins()`, `initializeScheduler()`, `initializeWebSocketAdapter()`.
3. **Web** — dev proxy không bắt buộc; production nginx đợi API healthy (`kaneo-entrypoint.sh` poll `/api/health`).

Image **kaneo**: API process trước → nginx sau (`deploy/kaneo-entrypoint.sh`).

---

## Coding convention

### Cây thư mục chính

```
kaneo/
├── apps/
│   ├── api/src/
│   │   ├── index.ts              # Entry, mount routes /api
│   │   ├── auth.ts               # betterAuth config
│   │   ├── database/schema.ts    # Drizzle tables
│   │   ├── {feature}/            # Route + controllers/
│   │   ├── events/               # publishEvent / subscribeToEvent
│   │   ├── ws/                   # WebSocket broadcast
│   │   ├── plugins/              # GitHub, Slack, ...
│   │   └── mcp/                  # MCP server routes
│   ├── web/src/
│   │   ├── routes/               # TanStack Router (file-based)
│   │   ├── fetchers/{feature}/   # Gọi API
│   │   ├── hooks/queries|mutations/
│   │   └── components/
│   └── docs/                     # Mintlify MDX
├── packages/
│   ├── libs/                     # hc client, resolveApiBaseUrl
│   ├── email/                    # React email templates
│   ├── mcp/                      # MCP npm package
│   └── typescript-config/
├── i18n/                         # en-US.json, resources.ts
├── charts/kaneo/                 # Helm
├── compose.yml                   # Prod-like: kaneo + postgres
├── compose.local.yml             # Dev Docker: api + web + postgres
├── Dockerfile.kaneo              # All-in-one image
└── .github/workflows/ci.yml
```

### Naming

| Loại | Quy ước | Ví dụ |
|------|---------|--------|
| DB table export | `*Table` camelCase | `taskTable`, `projectTable` |
| API feature folder | kebab-case | `task-relation/`, `github-integration/` |
| Controller file | kebab-case | `get-task.ts`, `create-project.ts` |
| React component | PascalCase | `TaskCard.tsx` |
| Hook file | `use-*.ts` | `use-get-task.ts` |
| OpenAPI | `operationId` camelCase | `listTasks`, `createProject` |
| Commit | Conventional Commits | `feat:`, `fix:`, `docs:` |
| Branch | prefix/`mô-tả` | `feat/bulk-task-ops` |

### Pattern 1 — API route + controller

Route mỏng, logic trong `controllers/`, validate Valibot, document OpenAPI:

```typescript
// apps/api/src/project/index.ts (rút gọn)
.get("/", describeRoute({ operationId: "listProjects", tags: ["Projects"] }), ...)
```

```typescript
// apps/api/src/task/index.ts — mount path
.get("/tasks/:projectId", ...)   // list theo project
.get("/:id", ...)                // get one task
```

### Pattern 2 — Frontend fetcher + React Query

```typescript
// apps/web/src/fetchers/task/get-task.ts
const response = await client.task[":id"].$get({ param: { id: taskId } });
```

```typescript
// apps/web/src/hooks/queries/task/use-get-task.ts
useQuery({ queryKey: ["task", taskId], queryFn: () => getTask(taskId) });
```

Client typed từ `AppType` export API (`packages/libs/src/hono.ts`).

### Pattern 3 — Event → WebSocket

```typescript
// apps/api/src/events/index.ts
await publishEvent("task.updated", { projectId, taskId, ... });

// apps/api/src/ws/index.ts — subscribe → broadcastToProject(...)
// Message types: TASK_CREATED, TASK_UPDATED, TASK_DELETED, ...
```

`eventContext` gắn `initiatorId` từ `X-Kaneo-Window-Id` để tránh echo về tab gửi.

---

## Tầng 3 — Git flow & CI/CD

### Git flow

| Bước | Thực hành trong repo |
|------|----------------------|
| Branch | `feat/`, `fix/`, `docs/`, `refactor/`, `chore/` (`CONTRIBUTING.md`) |
| Commit message | [Conventional Commits](https://www.conventionalcommits.org/) — enforced bởi `commitlint.config.js` + `.husky/commit-msg` |
| Pre-commit | `.husky/pre-commit`: `pnpm exec biome ci .` + `pnpm run build` |
| PR | Push branch → GitHub PR; CI phải pass |
| Dependabot | `.github/workflows/auto-merge.yml` — auto-merge patch/minor nếu check pass |

### CI pipeline

```mermaid
flowchart LR
  subgraph trigger["Trigger"]
    Push["push / pull_request"]
  end

  subgraph jobs["jobs (ci.yml)"]
    Lint["lint\nbiome ci"]
    Unit["unit\npnpm test"]
    Build["build\npnpm build"]
    Int["integration\npnpm test:integration\n+ Postgres 16"]
    Docker["docker-build\nDockerfile.kaneo smoke"]
  end

  Push --> Lint
  Push --> Unit
  Push --> Build
  Push --> Int
  Push --> Docker
```

| Job | Runner | Node | Ghi chú |
|-----|--------|------|---------|
| `lint` | ubuntu-24.04 | 20.20.2 | `pnpm exec biome ci .` |
| `unit` | ubuntu-24.04 | 20.20.2 | `pnpm test` |
| `build` | ubuntu-24.04 | 20.20.2 | `pnpm build` |
| `integration` | ubuntu-24.04 | 20.20.2 | Service `postgres:16`, DB `kaneo_test` |
| `docker-build` | ubuntu-24.04 | — | Build `Dockerfile.kaneo`, không push |

### CD / Docker images

Workflow **thủ công** `.github/workflows/docker.yml` (`workflow_dispatch`):

| Dockerfile | Image GHCR |
|------------|------------|
| `Dockerfile.kaneo` | `ghcr.io/<owner>/kaneo` |
| `apps/web/Dockerfile` | `ghcr.io/<owner>/web` |
| `apps/api/Dockerfile` | `ghcr.io/<owner>/api` |

Platforms: `linux/amd64`, `linux/arm64`. Release version: `.github/workflows/release.yml` (conventional bump + GitHub Release).

### Docker — chế độ triển khai

| File | Mục đích |
|------|----------|
| `compose.yml` | `postgres` + `ghcr.io/usekaneo/kaneo:latest` (:5173) |
| `compose.local.yml` | Build `apps/api` + `apps/web` + postgres |
| `compose.production.yml` | `postgres` + `api` + `web` + `nginx` (:5173→:80) |
| `Dockerfile.kaneo` | Multi-stage: api-builder + web-builder → runtime nginx+node |

---

## Module structure

### Shared vs deployable

| Loại | Path | Deploy? |
|------|------|---------|
| **Deployable** | `apps/api`, `apps/web` | Có (container / `pnpm dev`) |
| **Deployable (docs)** | `apps/docs` | Site Mintlify riêng |
| **Shared lib** | `packages/libs`, `packages/email`, `packages/typescript-config` | Bundle vào API/web build |
| **Publishable** | `packages/mcp` | npm / `publish-mcp.yml` |
| **Config / ops** | `charts/`, `compose*.yml`, `nginx/` | Helm / Compose |

### Entry points

| App | Entry | Lệnh dev |
|-----|-------|----------|
| API | `apps/api/src/index.ts` | `pnpm --filter @kaneo/api dev` |
| Web | Vite → `apps/web/index.html` | `pnpm --filter @kaneo/web dev` |
| MCP CLI | `packages/mcp/src/cli.ts` | package `@kaneo/mcp` |

### Cơ chế realtime (không Kafka/gRPC)

| Cơ chế | Implementation |
|--------|----------------|
| **In-process events** | `EventEmitter` — `publishEvent()`, `subscribeToEvent()` (`events/index.ts`) |
| **WebSocket** | `@hono/node-ws` — endpoint `GET /api/ws/:projectId` (`index.ts`) |
| **Cross-instance** | `RedisBroadcastAdapter` / `InMemoryBroadcastAdapter` (`ws/`) |
| **Plugins side-effect** | `apps/api/src/plugins/registry.ts` — đăng ký handler theo event |

### Plugin tích hợp (khởi tạo trong `initializePlugins()`)

- `githubPlugin`, `giteaPlugin`, `slackPlugin`, `discordPlugin`, `genericWebhookPlugin`, `telegramPlugin`

### Mô hình dữ liệu

Mô hình ER đầy đủ + ràng buộc FK / unique / cascade nằm trong **[`doc/entity-relationship-diagram.md`](./entity-relationship-diagram.md)**. Một số điểm cần biết khi đọc code:

- Mọi PK dùng **CUID2** (`text`, sinh bằng `createId()`).
- Mọi bảng có `created_at` / `updated_at` (trừ vài bảng Better Auth legacy).
- Quy ước cascade: xóa cha → xóa con; nếu muốn giữ con thì FK dùng `SET NULL` (vd. `task.column_id`, `task.parent_id`, `asset.created_by`).
- **`task.userId` trong code Drizzle map sang DB column `assignee_id`** — dễ nhầm khi viết SQL.
- `apikey` có 2 FK đến `user`: `reference_id` (Better Auth dùng) và `user_id` (phụ trợ).
- Multi-tenant isolation: composite FK `(workspace_id, …)` trong `user_notification_workspace_project` và unique `(workspace_id, id)` trên `project`, `user_notification_workspace_rule`.

---

## Luồng nghiệp vụ chính

### 1. Đăng ký / đăng nhập & tạo workspace

```mermaid
sequenceDiagram
  participant U as User
  participant W as Web :5173
  participant A as API /api/auth
  participant DB as PostgreSQL

  U->>W: /auth/sign-in
  W->>A: Better Auth (emailOTP / magicLink / OAuth)
  A->>DB: user, session, account
  A-->>W: Set-Cookie session
  W->>A: organization APIs (workspace)
  Note over A: plugin organization — workspaceTable
```

- Auth client: `apps/web/src/lib/auth-client.ts` — `basePath: "/api/auth"`.
- Server: `apps/api/src/auth.ts` — `basePath: "/api/auth"`, plugins: `organization`, `apiKey`, `deviceAuthorization`, ...

### 2. Tạo task & cập nhật board (realtime)

```mermaid
sequenceDiagram
  participant W as Web
  participant A as API
  participant E as EventEmitter
  participant WS as WS /api/ws/:projectId

  W->>A: POST /api/task (createTask)
  A->>E: publishEvent("task.created", ...)
  E->>WS: broadcast TASK_CREATED
  WS-->>W: JSON message (các tab khác)
  W->>A: PATCH /api/task/:id/status (updateTaskStatus)
  A->>E: task.status_changed
  E->>WS: TASK_UPDATED
```

Board UI: `.../project/$projectId/board.tsx`. Danh sách task: `GET /api/task/tasks/:projectId`.

### 3. Mời thành viên workspace

```mermaid
sequenceDiagram
  participant Admin as Admin
  participant A as API
  participant Email as @kaneo/email
  participant Invitee as Invitee

  Admin->>A: invitation (Better Auth organization)
  A->>Email: sendWorkspaceInvitationEmail (nếu SMTP)
  Invitee->>A: GET /api/invitation/public/:id
  Invitee->>W: /invitation/accept.$inviteId
```

Public: `invitationPublicApi` — `GET /api/invitation/public/:id` (không qua middleware auth chung).

### 4. GitHub App — webhook đồng bộ

```mermaid
sequenceDiagram
  participant GH as GitHub
  participant A as API
  participant P as githubPlugin

  GH->>A: POST /api/github-integration/webhook
  Note over A: handleGithubWebhookRoute — không auth user
  A->>P: xử lý payload
  P->>A: publishEvent / cập nhật task, external links
```

Cấu hình env: `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET` (`.env.sample`).

---

## Walkthrough — thêm 1 feature từ A đến Z

Ví dụ thêm chức năng **"Bookmark task"** (user lưu task yêu thích) — đi đúng pattern của repo, từ DB đến UI.

### B1. Schema + migration

Sửa [`apps/api/src/database/schema.ts`](../apps/api/src/database/schema.ts):

```ts
export const bookmarkTable = pgTable(
  "bookmark",
  {
    id: text("id").$defaultFn(() => createId()).primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade", onUpdate: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, { onDelete: "cascade", onUpdate: "cascade" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("bookmark_userId_idx").on(table.userId),
    index("bookmark_taskId_idx").on(table.taskId),
    unique("bookmark_user_task_unique").on(table.userId, table.taskId),
  ],
);
```

Thêm relations vào [`apps/api/src/database/relations.ts`](../apps/api/src/database/relations.ts), rồi:

```bash
pnpm --filter @kaneo/api db:generate
```

→ migration sinh ra trong `apps/api/drizzle/`, sẽ tự chạy lần API start kế tiếp.

Cập nhật [`doc/entity-relationship-diagram.md`](./entity-relationship-diagram.md) cho nhất quán.

### B2. Controller

Tạo `apps/api/src/bookmark/controllers/create-bookmark.ts`:

```ts
import db from "../../database";
import { bookmarkTable } from "../../database/schema";

export default async function createBookmark(userId: string, taskId: string) {
  const [bookmark] = await db
    .insert(bookmarkTable)
    .values({ userId, taskId })
    .onConflictDoNothing()
    .returning();
  return bookmark;
}
```

Tách 1 controller / 1 hành động. Logic phức tạp (transaction, event publish, …) đặt trong controller, không trong route handler.

### B3. Route + OpenAPI + Valibot

Tạo `apps/api/src/bookmark/index.ts`:

```ts
import { Hono } from "hono";
import { describeRoute, validator } from "hono-openapi";
import * as v from "valibot";
import createBookmark from "./controllers/create-bookmark";

const bookmarkApi = new Hono<{ Variables: { userId: string } }>().post(
  "/",
  describeRoute({
    operationId: "createBookmark",
    tags: ["Bookmarks"],
    description: "Bookmark a task for the current user",
  }),
  validator("json", v.object({ taskId: v.pipe(v.string(), v.minLength(1)) })),
  async (c) => {
    const userId = c.get("userId");
    const { taskId } = c.req.valid("json");
    const bookmark = await createBookmark(userId, taskId);
    return c.json(bookmark);
  },
);

export default bookmarkApi;
```

Mount vào `apps/api/src/index.ts` dưới prefix `/bookmark` (tìm chỗ `.route("/task", taskApi)` và thêm `.route("/bookmark", bookmarkApi)`).

### B4. Fetcher + React Query hook

Tạo `apps/web/src/fetchers/bookmark/create-bookmark.ts`:

```ts
import { client } from "@/lib/client";

export async function createBookmark(taskId: string) {
  const res = await client.bookmark.$post({ json: { taskId } });
  if (!res.ok) throw new Error("Failed to create bookmark");
  return res.json();
}
```

Mutation hook `apps/web/src/hooks/mutations/bookmark/use-create-bookmark.ts`:

```ts
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createBookmark } from "@/fetchers/bookmark/create-bookmark";

export function useCreateBookmark() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createBookmark,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bookmarks"] });
      toast.success("Bookmarked");
    },
    onError: () => toast.error("Failed to bookmark"),
  });
}
```

### B5. UI component

Trong component task, dùng hook trên:

```tsx
const { mutate: bookmark, isPending } = useCreateBookmark();

<button onClick={() => bookmark(task.id)} disabled={isPending}>
  {isPending ? "Saving…" : "Bookmark"}
</button>
```

### B6. Realtime (nếu cần)

Trong controller publish event:

```ts
import { publishEvent } from "../../events";
await publishEvent("bookmark.created", { userId, taskId });
```

WS handler trong `apps/api/src/ws/` lắng nghe event này và `broadcastToProject` nếu cần đồng bộ giữa các tab.

### B7. Test

- Unit: `tests/api/bookmark/create-bookmark.test.ts` (mock DB).
- Integration: `tests/api-integration/bookmark.test.ts` (Postgres thật).
- Chạy: `pnpm test` + `pnpm test:integration`.

### B8. i18n

Nếu có copy mới: thêm key vào [`i18n/en-US.json`](../i18n/en-US.json), dùng `t("tasks:bookmark.label")`, chạy `pnpm i18n:check` trước PR.

### Checklist trước PR

- [ ] Migration generated + commit (`apps/api/drizzle/`).
- [ ] Cập nhật [`doc/entity-relationship-diagram.md`](./entity-relationship-diagram.md).
- [ ] OpenAPI doc đầy đủ (`describeRoute`).
- [ ] Valibot validator cho mọi input.
- [ ] React Query invalidate đúng key.
- [ ] Test pass (`pnpm test`).
- [ ] `pnpm lint` sạch.
- [ ] `pnpm i18n:check` sạch (nếu có copy mới).
- [ ] Commit theo Conventional Commits.

---

## Testing

### Cấu trúc test

| Loại | Vị trí | Config | Lệnh |
|------|--------|--------|------|
| API unit | [`tests/api/`](../tests/api/) | `apps/api/vitest.config.ts` | `pnpm --filter @kaneo/api test` |
| API integration | [`tests/api-integration/`](../tests/api-integration/) | `apps/api/vitest.integration.config.ts` | `pnpm test:integration` |
| Web unit/component | `apps/web/src/**/*.test.{ts,tsx}` | `apps/web/vitest.config.ts` | `pnpm --filter @kaneo/web test` |
| Tất cả | (Turbo gộp) | — | `pnpm test` |

### Integration tests cần PostgreSQL

- Setup env trong [`tests/api-integration/setup.ts`](../tests/api-integration/setup.ts) (đặt `DATABASE_URL`, `AUTH_SECRET`, …).
- CI dùng service `postgres:16` với DB `kaneo_test` (xem [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)).
- Local: trỏ `DATABASE_URL` đến một Postgres riêng (đừng dùng DB dev — sẽ bị truncate giữa các test).

### Convention viết test

- Vitest + `describe` / `it` (không Jest).
- Test cùng pattern controller — 1 file test cho 1 controller.
- Integration test gọi API qua HTTP (boot Hono app trong `setup.ts`).
- Mock DB ở unit test bằng `vi.mock()` trên `database` module.

### Test commands hay dùng

```bash
pnpm --filter @kaneo/api test --watch          # watch mode
pnpm --filter @kaneo/api test bookmark         # filter theo tên file
pnpm test:integration -- --reporter=verbose
```

---

## i18n quick reference

Kaneo dùng [i18next](https://www.i18next.com/) + react-i18next. Locale files trong [`i18n/`](../i18n/) — `en-US.json` là file gốc, các locale khác đồng bộ theo file này.

### Quy tắc cơ bản

- Mọi user-facing string **bắt buộc** qua `t()`, không hardcode.
- Key dùng format `namespace:path.to.key` (vd: `tasks:status.todo`).
- Key tĩnh — không dùng `t(someVariable)` hay template string (script i18n không validate được).
- Interpolation: `t("projects:greeting", { name: userName })`.

### Lệnh

| Lệnh | Mục đích |
|------|----------|
| `pnpm i18n:check` | So sánh `en-US.json` với locale khác, báo key missing/extra |
| `pnpm i18n:check:fix` | Tự thêm key missing dùng text English làm placeholder |
| `pnpm i18n:report` | Quét `.ts`/`.tsx`, báo key chưa dùng / dùng nhưng chưa có |
| `pnpm i18n:report:fix` | Xóa key không dùng |
| `pnpm i18n:schema` | Sinh `i18n/schema.json` cho editor validation |

Chi tiết quy trình thêm locale mới và best practices: [`CONTRIBUTING.md` § Localization](../CONTRIBUTING.md#localization-i18n).

---

## Troubleshooting (rút gọn)

Phiên bản đầy đủ kèm symptoms/diagnostics: [`ENVIRONMENT_SETUP.md` § Common Issues](../ENVIRONMENT_SETUP.md#common-issues--troubleshooting).

### Lỗi hay gặp

| Triệu chứng | Nguyên nhân thường gặp | Fix |
|-------------|-------------------------|-----|
| API exit ngay với log `AUTH_SECRET is less than 32 characters` | Set `AUTH_SECRET` ngắn | `openssl rand -hex 32` thay lại |
| Login OK nhưng reload mất session | Image `kaneo` không có `AUTH_SECRET` (auto-gen ephemeral) | Set cố định `AUTH_SECRET` trong `.env` |
| Browser console: `CORS blocked` | `CORS_ORIGINS` không khớp `KANEO_CLIENT_URL` | Trống trong dev hoặc set đúng URL frontend |
| API `ECONNREFUSED 127.0.0.1:5432` | Postgres chưa start | `docker compose up -d postgres` rồi đợi healthcheck |
| API start fail: `relation "..." does not exist` | Migration không chạy | Xóa rồi `pnpm --filter @kaneo/api db:migrate`; kiểm tra `DATABASE_URL` |
| Pre-commit chạy chậm | Pre-commit chạy `pnpm run build` toàn monorepo (xem [`.husky/pre-commit`](../.husky/pre-commit)) | Bình thường — cứ đợi; hoặc `git commit --no-verify` cho commit WIP |
| `commitlint` reject commit | Sai Conventional Commits | Dùng prefix: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:` |
| WS không nhận event giữa nhiều tab khi chạy nhiều instance API | Thiếu Redis | Set `REDIS_URL` (hoặc Sentinel/Cluster) |
| MCP client báo unknown `client_id` | Client ID không trong whitelist | Thêm vào `DEVICE_AUTH_CLIENT_IDS` (mặc định chỉ chấp `kaneo-cli`, `kaneo-mcp`) |
| Web build fail trên `pnpm build` nhưng dev OK | TypeScript strict / unused import | Chạy `pnpm --filter @kaneo/web build` xem chi tiết; chạy `pnpm lint` fix auto |
| Drizzle `Cannot find module './drizzle/meta/_journal.json'` | Migration folder rỗng / chưa generate | `pnpm --filter @kaneo/api db:generate` |

### Tips debug

- API logs: bật `DEBUG=better-auth:*` trước khi `pnpm dev` để debug Better Auth.
- DB inspect: `pnpm --filter @kaneo/api db:studio` → http://localhost:4983.
- API request inspect: load `http://localhost:1337/api/openapi` vào Swagger UI hoặc Bruno/Postman.
- Session inspect: `curl --cookie cookies.txt http://localhost:1337/api/auth/get-session` (sau khi login lưu cookie).
- WS inspect: DevTools → Network → WS → `ws://localhost:1337/api/ws/<projectId>?windowId=…`.

---

## Phụ lục — API/RPC summary

**Base URL:** `{KANEO_API_URL}/api` (ví dụ `http://localhost:1337/api`).

**Auth:** Session cookie hoặc `Authorization: Bearer <api_key|token>`. Protected routes qua `authenticateApiRequest` (`apps/api/src/utils/authenticate-api-request.ts`).

**Không có gRPC.** **MCP** dùng HTTP Streamable tại `/api/mcp` (không phải REST CRUD truyền thống).

### Public / đặc biệt (không hoặc khác middleware)

| Method | Path | operationId / ghi chú |
|--------|------|------------------------|
| GET | `/api/health` | — |
| GET | `/api/config` | `getConfig` |
| GET | `/api/openapi` | OpenAPI 3.0.3 |
| GET | `/api/auth/*` | Better Auth |
| GET | `/api/auth/get-session` | `getSession` |
| GET | `/api/public-project/:id` | public project |
| GET | `/api/invitation/public/:id` | `getInvitationDetails` |
| GET | `/api/asset/:id` | `getAsset` |
| POST | `/api/github-integration/webhook` | GitHub App |
| POST | `/api/gitea-integration/webhook/:integrationId` | Gitea |
| GET | `/.well-known/oauth-*` | MCP OAuth metadata (root app) |

### REST modules (prefix `/api`)

| Prefix | Tags / operationId chính |
|--------|---------------------------|
| `/project` | `listProjects`, `createProject`, `getProject`, `updateProject`, `deleteProject`, `archiveProject`, `unarchiveProject` |
| `/task` | `listTasks`, `createTask`, `getTask`, `moveTask`, `updateTask*`, `bulkUpdateTasks`, `importTasks`, `exportTasks`, ... |
| `/column` | `getColumns`, `createColumn`, `reorderColumns`, `updateColumn`, `deleteColumn` |
| `/workspace` | `getWorkspaceMembers` |
| `/team` | `listTeams`, `getTeamMembers`, `addTeamMember`, ... |
| `/label` | `getTaskLabels`, `createLabel`, `attachLabelToTask`, ... |
| `/comment` | `getTaskComments`, `createTaskComment`, ... |
| `/activity` | `getActivities`, `createActivity`, ... |
| `/time-entry` | `getMyTimeLogs`, `createTimeEntry`, ... |
| `/notification` | `listNotifications`, `markNotificationAsRead`, ... |
| `/notification-preferences` | `getNotificationPreferences`, ... |
| `/search` | `globalSearch` |
| `/workflow-rule` | `getWorkflowRules`, `upsertWorkflowRule`, ... |
| `/task-relation` | `getTaskRelations`, `createTaskRelation`, ... |
| `/external-link` | `getExternalLinksByTask` |
| `/invitation` | `getUserPendingInvitations`, ... |
| `/github-integration` | `getGitHubIntegration`, `importGitHubIssues`, ... |
| `/gitea-integration` | `listGiteaRepositories`, `importGiteaIssues`, ... |
| `/slack-integration` | CRUD integration |
| `/discord-integration` | CRUD integration |
| `/telegram-integration` | CRUD integration |
| `/generic-webhook-integration` | outgoing webhooks |
| `/oauth` | `getOAuthIdToken` |

### WebSocket

| Endpoint | Auth | Payload |
|----------|------|---------|
| `WS /api/ws/:projectId?windowId=` | Cookie / Bearer (giống API) | `TASK_CREATED`, `TASK_UPDATED`, `TASK_DELETED`, `TASK_MOVED`, `TASK_RELATION_UPDATED`, `TASK_LABEL_UPDATED`, `COMMENT_UPDATED` |

### MCP (Model Context Protocol)

| Method | Path | Mô tả |
|--------|------|--------|
| POST | `/api/mcp/register` | Đăng ký OAuth client |
| GET | `/api/mcp/authorize` | OAuth authorize |
| POST | `/api/mcp/token` | Đổi code lấy token |
| ALL | `/api/mcp` | MCP Streamable HTTP (`McpServer` name: `kaneo-mcp`) |
| GET | `/api/.well-known/oauth-protected-resource/api/mcp` | Resource metadata |
| GET | `/api/.well-known/oauth-authorization-server/api` | Auth server metadata |

Device flow mặc định client: `kaneo-cli`, `kaneo-mcp` (`DEVICE_AUTH_CLIENT_IDS`).

### Tài liệu API đầy đủ

- Runtime: `GET /api/openapi`
- MDX: `apps/docs/api-reference/`
- Published: https://kaneo.app/docs/core

---

## Tham chiếu nhanh lệnh

```bash
pnpm install && pnpm dev
pnpm build && pnpm lint && pnpm test
pnpm --filter @kaneo/api db:generate
pnpm test:integration
docker compose up -d          # postgres + kaneo image
docker compose -f compose.local.yml up --build
```

**Đọc thêm:** `ENVIRONMENT_SETUP.md`, `CONTRIBUTING.md`, `CLAUDE.md`, `charts/kaneo/README.md`.
