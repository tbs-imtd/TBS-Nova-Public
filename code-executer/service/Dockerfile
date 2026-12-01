# File Server Dockerfile
ARG BASE_REGISTRY=docker.io/library
FROM docker.io/oven/bun:1.4.2 AS base
WORKDIR /app

# Install dependencies
FROM base AS install
RUN mkdir -p /temp/dev
COPY service/package.json service/bun.lock /temp/dev/
COPY service/patches /temp/dev/patches
RUN cd /temp/dev && bun install --frozen-lockfile

RUN mkdir -p /temp/prod
COPY service/package.json service/bun.lock /temp/prod/
COPY service/patches /temp/prod/patches
RUN cd /temp/prod && bun install --frozen-lockfile --production

# Build all entry points
FROM base AS builder
COPY --from=install /temp/dev/node_modules node_modules
COPY service/src ./src
COPY service/scripts ./scripts
COPY shared /shared
COPY packages/code/src /packages/code/src
COPY service/tsconfig.json ./
RUN bun build ./src/file-server.ts --minify --outdir .build --target bun --external '@opentelemetry/*'
RUN bun build ./src/api-server.ts --minify --outdir .build-api --target bun --external '@opentelemetry/*'
RUN bun build ./scripts/rehydrate-session-cache.ts --minify --outdir .build-migrations --target bun --external '@opentelemetry/*'
RUN bun build ./src/worker-server.ts --minify --outdir .build-worker --target bun --external '@opentelemetry/*'
RUN bun build ./src/egress-gateway.ts --minify --outdir .build-egress-gateway --target bun --external '@opentelemetry/*'

# File server production
FROM docker.io/oven/bun:1.4.2 AS production
ENV NODE_ENV=production
WORKDIR /app
COPY --from=install /temp/prod/node_modules ./node_modules
COPY --from=builder /app/.build ./.build
USER 1000:1000
CMD ["bun", "run", ".build/file-server.js"]

# API server (HTTP on port 3112)
FROM docker.io/oven/bun:1.4.2 AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=install /temp/prod/node_modules ./node_modules
COPY --from=builder /app/.build-api ./.build-api
COPY --from=builder /app/.build-migrations ./.build-migrations
COPY --from=builder /app/src/*.py ./src/
RUN chmod -R a+rX,go-w /app/src
USER 1000:1000
CMD ["bun", "run", ".build-api/api-server.js"]

# Worker server (job processor, health on port 3113)
FROM docker.io/oven/bun:1.4.2 AS worker
ENV NODE_ENV=production
WORKDIR /app
COPY --from=install /temp/prod/node_modules ./node_modules
COPY --from=builder /app/.build-worker ./.build-worker
COPY --from=builder /app/src/*.py ./src/
RUN chmod -R a+rX,go-w /app/src
USER 1000:1000
CMD ["bun", "run", ".build-worker/worker-server.js"]

# Egress gateway (sandbox outbound delegation)
FROM docker.io/oven/bun:1.4.2 AS egress-gateway
ENV NODE_ENV=production
WORKDIR /app
COPY --from=install /temp/prod/node_modules ./node_modules
COPY --from=builder /app/.build-egress-gateway ./.build-egress-gateway
USER 1000:1000
CMD ["bun", "run", ".build-egress-gateway/egress-gateway.js"]

# Development stage  
FROM base AS development
ENV NODE_ENV=development
COPY --from=install /temp/dev/node_modules node_modules
COPY service/src ./src
COPY shared /shared
COPY packages/code/src /packages/code/src
COPY service/tsconfig.json ./
EXPOSE 3000 9230
CMD ["bun", "run", "--watch", "src/file-server.ts"]
