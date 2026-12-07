# Production image (PR-1): a production build of the Nuxt server on Node.js 24, data on the /data volume.
#   docker compose up -d --build        then open http://localhost:3000
# Settings come from environment variables (see .env.example and docker-compose.yml). No key is baked in.

# ---- 1. build ----
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- 2. run ----
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/app.sqlite \
    LOG_DIR=/data/logs \
    BACKUP_DIR=/data/backups \
    PROMPTS_DIR=/app/prompts
WORKDIR /app
# The built server carries its own node_modules. The operator scripts (import, user:create, backup, restore)
# run the same server code with Node's TypeScript support, so they need the production libraries too.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/.output ./.output
COPY server ./server
COPY shared ./shared
COPY scripts ./scripts
COPY prompts ./prompts
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
