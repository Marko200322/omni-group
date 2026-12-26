# ── Stage 1: Builder ──────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache python3 make g++

# Copy package files
COPY package*.json ./
COPY tsconfig.json ./

# Install all dependencies (including devDependencies for build)
RUN npm ci

# Copy source code
COPY src/ ./src/

# Build TypeScript
RUN npm run build

# ── Stage 2: Production ───────────────────────────────────────────────────────
FROM node:20-alpine AS production

WORKDIR /app

# Security: run as non-root
RUN addgroup -g 1001 -S atina && \
    adduser -S atina -u 1001 -G atina

# Runtime deps only — native modules come from builder (avoids a second npm ci).
# chromium + fonts: local Lighthouse runs for the SEO audit when PAGESPEED_API_KEY is not set.
RUN apk add --no-cache curl su-exec chromium ttf-freefont
ENV CHROME_PATH=/usr/bin/chromium-browser

COPY package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
RUN npm prune --omit=dev && npm cache clean --force

# Copy static files
COPY --chown=atina:atina src/database/migrations ./src/database/migrations

# Create logs directory
RUN mkdir -p logs && chown atina:atina logs

# Default FORGE_VAULT_PATH resolves to ./data/vault.db — mora biti writable za non-root.
RUN mkdir -p data && chown atina:atina data

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
