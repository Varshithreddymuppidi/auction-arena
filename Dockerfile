# syntax=docker/dockerfile:1

# ---- Build stage: type-check + build the static frontend into dist/ ----
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# Build-time monitoring keys (vite.config.ts inlines them via `define`).
# Declare as ARG so platforms (Railway service vars / `docker build
# --build-arg`) can pass them into the frontend build; empty = monitoring
# off and no SDK code ships. POSTHOG_KEY/SENTRY_DSN are publishable client
# keys, safe to embed in the bundle — never put ADMIN_TOKEN here.
ARG POSTHOG_KEY=""
ARG POSTHOG_HOST=""
ARG SENTRY_DSN=""
ARG SENTRY_FRONTEND_DSN=""
ARG SITE_ORIGIN=""
ENV SENTRY_FRONTEND_DSN=$SENTRY_FRONTEND_DSN POSTHOG_KEY=$POSTHOG_KEY POSTHOG_HOST=$POSTHOG_HOST SENTRY_DSN=$SENTRY_DSN

COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
RUN npm run build

# ---- Runtime stage: one long-lived Node process (see docs/DEPLOYMENT.md) ----
# The server executes TypeScript directly (--experimental-strip-types), so the
# runtime image needs the server graph sources, not compiled JS:
#   server/index.ts -> server/roomManager.ts -> src/domain/auction.ts
#   -> src/data/teams.ts, src/data/ipl2027.ts (+ JSON), src/domain/rules.ts
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY src/domain ./src/domain
COPY src/data ./src/data
COPY --from=build /app/dist ./dist

EXPOSE 3001
CMD ["node", "--experimental-strip-types", "server/index.ts"]
