# Multi-stage Dockerfile for api, simulator, and web.
# Build a service image with: --build-arg APP=api|simulator|web
FROM node:22-alpine AS deps

ENV CI=true
RUN corepack enable
WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY scripts/prepare.mjs scripts/prepare.mjs
COPY packages/shared/package.json packages/shared/package.json
COPY packages/twin-core/package.json packages/twin-core/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/simulator/package.json apps/simulator/package.json
COPY apps/web/package.json apps/web/package.json

RUN pnpm install --frozen-lockfile

FROM deps AS build
ARG APP
COPY packages packages
COPY apps apps
RUN if [ "$APP" = "web" ]; then pnpm --filter @twin/web build; fi

FROM node:22-alpine AS runner
ARG APP
ENV APP=${APP}
ENV NODE_ENV=production
WORKDIR /repo

COPY --from=build /repo/package.json /repo/pnpm-workspace.yaml /repo/tsconfig.base.json ./
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/${APP} ./apps/${APP}

EXPOSE 4000 4001 5173

# Exec-form entrypoint with `exec` so PID 1 is node/tsx and receives SIGTERM directly.
ENTRYPOINT ["/bin/sh", "-c", "case \"$APP\" in api) exec ./apps/api/node_modules/.bin/tsx apps/api/src/index.ts ;; simulator) exec ./apps/simulator/node_modules/.bin/tsx apps/simulator/src/index.ts ;; web) exec ./apps/web/node_modules/.bin/tsx apps/web/src/server.ts ;; *) echo \"Unknown APP='$APP'. Expected api|simulator|web.\" >&2; exit 1 ;; esac"]
