# syntax=docker/dockerfile:1

# Each stage reads only what it needs, so an edit reruns only what depends on
# it: a manifest or the lockfile reinstalls, a source file rebuilds and copies
# a few dist folders, anything else stays cached. No RUN --mount, so the
# classic builder (Docker without buildx) still builds it.

FROM node:24.22.1-alpine AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV TURBO_TELEMETRY_DISABLED=1
ARG TURBO_VERSION=2.11.10
RUN corepack enable pnpm && npm install -g turbo@${TURBO_VERSION}

FROM base AS pruner
WORKDIR /app
COPY . .
RUN turbo prune server --docker

FROM base AS deps
WORKDIR /app
COPY --from=pruner /app/out/json/ ./
RUN pnpm install --frozen-lockfile --no-runtime

# The production node_modules, from the manifests alone: a source edit never
# reruns it. The workspace packages land in it without their build output,
# which the runner copies in from the builder.
FROM deps AS prod-deps
RUN pnpm deploy --filter=server --prod /app/deploy

FROM deps AS builder
COPY --from=pruner /app/out/full/ ./
RUN pnpm turbo build --filter=server

FROM node:24.22.1-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
# The blob store's folder, owned by node so a fresh volume mounted on it is too.
RUN mkdir -p /var/lib/verdikt/blobs && chown node:node /var/lib/verdikt/blobs
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ready > /dev/null || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]
COPY --from=prod-deps --chown=node:node /app/deploy ./
# What the server imports at run time from each workspace package it depends
# on: its `exports` resolve to dist, or to src for the contract. A new
# workspace dependency of the server needs its line here.
COPY --from=builder --chown=node:node /app/packages/server-contract/src ./node_modules/@repo/server-contract/src
COPY --from=builder --chown=node:node /app/packages/logging/dist ./node_modules/@repo/logging/dist
COPY --from=builder --chown=node:node /app/packages/db/dist ./node_modules/@repo/db/dist
COPY --from=builder --chown=node:node /app/packages/core/dist ./node_modules/@repo/core/dist
COPY --from=builder --chown=node:node /app/apps/server/dist ./dist
ARG VERDIKT_APP_VERSION=0.0.0
ENV VERDIKT_APP_VERSION=${VERDIKT_APP_VERSION}
