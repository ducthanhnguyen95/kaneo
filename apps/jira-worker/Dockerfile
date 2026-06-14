# Build stage
FROM --platform=$BUILDPLATFORM node:20.20.2-alpine AS builder

RUN apk add --no-cache python3 make g++ && \
  corepack enable && \
  corepack prepare pnpm@10.32.1 --activate

WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/jira-worker/package.json ./apps/jira-worker/
COPY packages/typescript-config/package.json ./packages/typescript-config/

RUN pnpm install --frozen-lockfile

COPY packages/typescript-config ./packages/typescript-config
COPY apps/jira-worker ./apps/jira-worker

WORKDIR /app/apps/jira-worker
RUN pnpm run build

# Production stage — minimal runtime: bundled dist + dotenv-mono only
FROM node:20.20.2-alpine AS runtime

RUN addgroup -g 1001 appuser && \
  adduser -u 1001 -G appuser -D appuser && \
  mkdir -p /app && \
  chown -R appuser:appuser /app

WORKDIR /app

COPY --from=builder /app/apps/jira-worker/dist ./dist
COPY --from=builder /app/apps/jira-worker/package.json ./package.json

RUN npm pkg delete devDependencies && \
  npm install --omit=dev && \
  chown -R appuser:appuser /app

ENV NODE_ENV=production

USER appuser

# Lookup server (project / issue-type pickers). Override with JIRA_WORKER_HTTP_PORT.
EXPOSE 3002

CMD ["node", "dist/index.js"]
