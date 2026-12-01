# syntax=docker/dockerfile:1
# v0.8.6

FROM node:24-alpine AS base

RUN apk upgrade --no-cache
RUN apk add --no-cache jemalloc python3 py3-pip uv \
    libreoffice font-carlito font-liberation font-noto

ENV LD_PRELOAD=/usr/lib/libjemalloc.so.2
COPY --from=ghcr.io/astral-sh/uv:0.9.5-python3.12-alpine /usr/local/bin/uv /usr/local/bin/uvx /bin/
RUN uv --version

RUN mkdir -p /app && chown node:node /app
WORKDIR /app
USER node

# Install workspaces from manifests only, before any application source changes.
FROM base AS manifests
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node api/package.json ./api/package.json
COPY --chown=node:node client/package.json ./client/package.json
COPY --chown=node:node packages/data-provider/package.json ./packages/data-provider/package.json
COPY --chown=node:node packages/data-schemas/package.json ./packages/data-schemas/package.json
COPY --chown=node:node packages/api/package.json ./packages/api/package.json
COPY --chown=node:node packages/client/package.json ./packages/client/package.json
COPY --chown=node:node vendor/xlsx-0.20.3.tgz ./vendor/xlsx-0.20.3.tgz

ARG NPM_CI_TIMEOUT_SECONDS=1500
ARG NPM_CI_ATTEMPTS=2
RUN npm config set fetch-retry-maxtimeout 600000 && \
    npm config set fetch-retries 5 && \
    npm config set fetch-retry-mintimeout 15000

FROM manifests AS build-deps
RUN --mount=type=cache,id=nova-npm-build,target=/home/node/.npm,uid=1000,gid=1000 \
    attempt=1; \
    until timeout "$NPM_CI_TIMEOUT_SECONDS" npm ci --no-audit; do \
        status=$?; \
        if [ "$attempt" -ge "$NPM_CI_ATTEMPTS" ]; then exit "$status"; fi; \
        echo "npm ci failed with exit code $status; retrying attempt $((attempt + 1))/$NPM_CI_ATTEMPTS"; \
        attempt=$((attempt + 1)); \
        sleep 10; \
    done
ARG NODE_MAX_OLD_SPACE_SIZE=6144
ENV NODE_OPTIONS=--max-old-space-size=${NODE_MAX_OLD_SPACE_SIZE}

# Production dependencies are cached independently of compilation. No prune is
# needed, and build dependencies/npm downloads never enter the runtime image.
FROM manifests AS production-deps
RUN --mount=type=cache,id=nova-npm-production,target=/home/node/.npm,uid=1000,gid=1000 \
    attempt=1; \
    until timeout "$NPM_CI_TIMEOUT_SECONDS" npm ci --omit=dev --no-audit; do \
        status=$?; \
        if [ "$attempt" -ge "$NPM_CI_ATTEMPTS" ]; then exit "$status"; fi; \
        echo "npm ci --omit=dev failed with exit code $status; retrying attempt $((attempt + 1))/$NPM_CI_ATTEMPTS"; \
        attempt=$((attempt + 1)); \
        sleep 10; \
    done

FROM build-deps AS data-provider-build
COPY --chown=node:node packages/data-provider ./packages/data-provider
RUN npm run build:data-provider

FROM build-deps AS data-schemas-build
COPY --chown=node:node packages/data-schemas ./packages/data-schemas
COPY --from=data-provider-build --chown=node:node /app/packages/data-provider/dist ./packages/data-provider/dist
RUN npm run build:data-schemas

FROM build-deps AS api-package-build
COPY --chown=node:node packages/api ./packages/api
COPY --from=data-provider-build --chown=node:node /app/packages/data-provider/dist ./packages/data-provider/dist
COPY --from=data-schemas-build --chown=node:node /app/packages/data-schemas/dist ./packages/data-schemas/dist
RUN npm run build:api

FROM build-deps AS client-package-build
COPY --chown=node:node packages/client ./packages/client
COPY --from=data-provider-build --chown=node:node /app/packages/data-provider/dist ./packages/data-provider/dist
RUN npm run build:client-package

FROM build-deps AS frontend-build
COPY --chown=node:node client ./client
COPY --from=data-provider-build --chown=node:node /app/packages/data-provider/dist ./packages/data-provider/dist
COPY --from=client-package-build --chown=node:node /app/packages/client/dist ./packages/client/dist
# Tailwind scans the component library source when generating frontend styles.
COPY --from=client-package-build --chown=node:node /app/packages/client/src ./packages/client/src
RUN npm run build:client

# Retain the target used by the Azure pipeline and the existing runtime files.
FROM production-deps AS node
COPY --chown=node:node . .
COPY --from=data-provider-build --chown=node:node /app/packages/data-provider/dist ./packages/data-provider/dist
COPY --from=data-schemas-build --chown=node:node /app/packages/data-schemas/dist ./packages/data-schemas/dist
COPY --from=api-package-build --chown=node:node /app/packages/api/dist ./packages/api/dist
COPY --from=client-package-build --chown=node:node /app/packages/client/dist ./packages/client/dist
COPY --from=frontend-build --chown=node:node /app/client/dist ./client/dist
RUN touch .env && \
    mkdir -p client/public/images logs uploads data && \
    node -e "for (const name of ['librechat-data-provider', '@librechat/data-schemas', '@librechat/api']) { require.resolve(name); }" && \
    test -f packages/api/dist/telemetry.js && \
    test -f client/dist/index.html

# Changing CI metadata must not invalidate dependency installation or compilation.
ARG BUILD_COMMIT=
ARG BUILD_BRANCH=
ARG BUILD_DATE=
ENV BUILD_COMMIT=${BUILD_COMMIT}
ENV BUILD_BRANCH=${BUILD_BRANCH}
ENV BUILD_DATE=${BUILD_DATE}

EXPOSE 3080
ENV HOST=0.0.0.0
ENV NODE_ENV=production
CMD ["node", "--require", "./config/load-package-version.cjs", "api/server/index.js"]
