# Build stage
FROM --platform=$BUILDPLATFORM node:20.20.2-alpine AS builder

RUN corepack enable && \
	corepack prepare pnpm@10.32.1 --activate

WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/typescript-config/package.json ./packages/typescript-config/
COPY apps/slack-integration/package.json ./apps/slack-integration/

RUN pnpm install --frozen-lockfile

COPY packages/typescript-config ./packages/typescript-config
COPY apps/slack-integration ./apps/slack-integration

WORKDIR /app/apps/slack-integration
RUN pnpm run build

# Production stage
FROM node:20.20.2-alpine AS runtime

RUN addgroup -g 1001 appuser && \
	adduser -u 1001 -G appuser -D appuser && \
	mkdir -p /app && \
	chown -R appuser:appuser /app

WORKDIR /app

COPY --from=builder /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=builder /app/apps/slack-integration/package.json ./apps/slack-integration/
COPY --from=builder /app/packages/typescript-config/package.json ./packages/typescript-config/

RUN sed -i 's/"prepare": "husky"/"prepare": ""/g' package.json && \
	corepack enable && \
	corepack prepare pnpm@10.32.1 --activate && \
	HUSKY=0 NODE_ENV=production pnpm install --prod --frozen-lockfile --no-optional

COPY --from=builder /app/apps/slack-integration/dist ./apps/slack-integration/dist

ENV NODE_ENV=production

USER appuser
WORKDIR /app/apps/slack-integration
EXPOSE 3000

CMD ["node", "dist/index.js"]
