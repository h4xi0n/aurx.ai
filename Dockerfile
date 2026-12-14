# Stage 1: Build & Compilation
FROM node:22-alpine AS builder

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/package.json
COPY packages/react/package.json ./packages/react/package.json
COPY packages/embed/package.json ./packages/embed/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --frozen-lockfile

# Copy source and build all workspace packages
COPY packages ./packages
COPY apps ./apps

RUN pnpm -r build && CI=true pnpm prune --prod

# Stage 2: Minimal Unprivileged Runtime
FROM node:22-alpine AS runtime

RUN addgroup -S -g 10001 appgroup && \
    adduser -S -u 10001 -G appgroup appuser

WORKDIR /app

# Copy pruned production dependencies and built artifacts
COPY --from=builder --chown=appuser:appgroup /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=appuser:appgroup /app/node_modules ./node_modules
COPY --from=builder --chown=appuser:appgroup /app/packages/core/package.json ./packages/core/package.json
COPY --from=builder --chown=appuser:appgroup /app/packages/core/dist ./packages/core/dist
COPY --from=builder --chown=appuser:appgroup /app/apps/server/package.json ./apps/server/package.json
COPY --from=builder --chown=appuser:appgroup /app/apps/server/dist ./apps/server/dist
COPY --from=builder --chown=appuser:appgroup /app/apps/server/node_modules ./apps/server/node_modules

RUN mkdir -p /data && chown -R appuser:appgroup /data

ENV NODE_ENV=production \
    PORT=8787 \
    AURX_STORE_PATH=/data/aurx-store.json

VOLUME ["/data"]
EXPOSE 8787

USER 10001:10001

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:8787/api/v1/health || exit 1

CMD ["node", "apps/server/dist/index.js"]
