# Backend API for Render (or any Docker host). The three frontends are deployed separately (Vercel).
# Chromium is included because PDFs (quotations, invoices, user manuals, reports) are printed by headless Chrome.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-noto-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

COPY server ./server
COPY shared ./shared
COPY scripts ./scripts
COPY web/public/fonts ./web/public/fonts
COPY tsconfig.json ./

ENV NODE_ENV=production \
    CHROME_PATH=/usr/bin/chromium \
    PORT=10000
EXPOSE 10000
# Runs as the unprivileged "node" user; uploads go to /app/var (use S3 or a Render disk to keep them across deploys).
RUN mkdir -p /app/var/uploads && chown -R node:node /app/var
USER node
CMD ["npx", "tsx", "server/index.ts"]
