# Stage 1: Build
FROM node:22-slim AS builder
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci

# Copy source files
COPY . .

# Build the application
RUN npm run build

# Stage 2: Production
FROM node:22-slim
WORKDIR /app

# Install wkhtmltopdf, poppler-utils (pdftoppm untuk thumbnail JPG halaman 1
# nota, dipakai og:image halaman preview) dan curl untuk healthcheck
# wkhtmltopdf tersedia untuk amd64 dan arm64
RUN apt-get update && \
    apt-get install -y --no-install-recommends wkhtmltopdf poppler-utils curl && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# Copy built files dari builder
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
COPY --from=builder /app/receipt.html ./
COPY --from=builder /app/swagger.json ./

# Buat direktori logs
RUN mkdir -p logs

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/api/health || exit 1

# Start aplikasi
CMD ["node", "dist/server.cjs"]
