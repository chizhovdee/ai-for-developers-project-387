# syntax=docker/dockerfile:1

# Build the workspace with the exact Node.js and pnpm versions used locally.
FROM node:24.23.0-bookworm-slim AS build

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT="0"

RUN corepack enable && corepack prepare pnpm@12.26.0 --activate

WORKDIR /app

# Install from the lockfile first so dependency layers survive source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/frontend/package.json apps/frontend/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/api-contract/package.json packages/api-contract/package.json

RUN pnpm install --frozen-lockfile --ignore-scripts

COPY . .

RUN pnpm --filter @calendar/frontend build \
  && pnpm --filter @calendar/backend build

# Keep only the backend's production dependency tree for the runtime image.
FROM node:24.23.0-bookworm-slim AS production-dependencies

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT="0"
ENV NODE_ENV="production"

RUN corepack enable && corepack prepare pnpm@12.26.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/frontend/package.json apps/frontend/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/api-contract/package.json packages/api-contract/package.json

RUN pnpm install --prod --frozen-lockfile --ignore-scripts --filter @calendar/backend

FROM node:24.23.0-bookworm-slim AS runtime

# PORT is intentionally not set: Render injects it for the service, and local
# runs can override it. The server reads HOST and PORT from the environment.
ENV NODE_ENV="production"
ENV HOST="0.0.0.0"
ENV DATABASE_PATH="/data/calendar.sqlite"

WORKDIR /app

COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/apps/backend/node_modules ./apps/backend/node_modules
COPY --from=build /app/apps/backend/package.json ./apps/backend/package.json
COPY --from=build /app/apps/backend/dist ./apps/backend/dist
COPY --from=build /app/apps/backend/migrations ./apps/backend/migrations
COPY --from=build /app/apps/frontend/dist ./apps/frontend/dist

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 0755 /usr/local/bin/docker-entrypoint.sh \
  && mkdir -p /data \
  && chown node:node /data

EXPOSE 3000

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "apps/backend/dist/server.js"]
