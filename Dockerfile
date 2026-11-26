# One image definition for all services. Choose the service with: --build-arg APP=api|simulator|web
# The services are stubs until W5, W6, W7 and W8 land; W9 optimises this file (multi-stage, prod build).
FROM node:22-alpine

ARG APP
ENV APP=${APP}
ENV CI=true

RUN corepack enable
WORKDIR /repo

COPY . .
RUN pnpm install --frozen-lockfile

# Shell form so $APP is expanded at run time.
CMD pnpm --filter @twin/$APP start
# W9 TODO: switch to exec-form CMD + entrypoint so SIGTERM reaches node.
