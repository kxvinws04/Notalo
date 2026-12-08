# syntax=docker/dockerfile:1

# ---- Dependencies ----
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --no-audit --no-fund

# ---- Website build (Astro) ----
FROM deps AS build
ENV ASTRO_TELEMETRY_DISABLED=1
COPY astro.config.mjs ./
COPY src ./src
RUN npm run build

# ---- Runtime ----
FROM node:24-bookworm-slim
WORKDIR /app

# FFmpeg decodes the audio; tini forwards stop signals so the bot shuts down cleanly
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg tini ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    # Listen on all interfaces inside the container; docker-compose decides what is reachable from outside
    SITE_HOST=0.0.0.0 \
    DATABASE_PATH=/app/data/notalo.db

COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json LICENSE ./
COPY src ./src

# Run as the unprivileged "node" user; the database lives in /app/data
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
VOLUME ["/app/data"]

EXPOSE 8080

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "src/index.js"]
