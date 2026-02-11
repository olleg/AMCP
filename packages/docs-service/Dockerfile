# Build stage
FROM node:22-alpine AS builder

# Install pnpm
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

WORKDIR /app

# Copy workspace files
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY packages/mcp-framework/package.json ./packages/mcp-framework/
COPY packages/docs-service/package.json ./packages/docs-service/

# Install dependencies
RUN pnpm install --frozen-lockfile

# Copy source code
COPY packages/mcp-framework/tsconfig.json ./packages/mcp-framework/
COPY packages/mcp-framework/src ./packages/mcp-framework/src

COPY packages/docs-service/tsconfig.json ./packages/docs-service/
COPY packages/docs-service/src ./packages/docs-service/src

# Build packages
RUN pnpm --filter @axinom/mcp-framework build
RUN pnpm --filter @axinom/docs-service build

# Production stage
FROM node:22-alpine AS production

# Install pnpm
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

WORKDIR /app

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# Copy built artifacts and dependencies
COPY --from=builder /app/package.json ./
COPY --from=builder /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules

COPY --from=builder /app/packages/mcp-framework/package.json ./packages/mcp-framework/
COPY --from=builder /app/packages/mcp-framework/dist ./packages/mcp-framework/dist
COPY --from=builder /app/packages/mcp-framework/node_modules ./packages/mcp-framework/node_modules

COPY --from=builder /app/packages/docs-service/package.json ./packages/docs-service/
COPY --from=builder /app/packages/docs-service/dist ./packages/docs-service/dist
COPY --from=builder /app/packages/docs-service/node_modules ./packages/docs-service/node_modules

# Set environment
ENV NODE_ENV=production
ENV LOG_LEVEL=info

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

# Switch to non-root user
USER nodejs

EXPOSE 3000

# Start the service
CMD ["node", "packages/docs-service/dist/index.js"]
