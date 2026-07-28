#!/bin/bash
set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

DEPLOY_PATH="/home/keuangan/laporan-pembayaran"

echo -e "${GREEN}🚀 Starting deployment...${NC}"

# Cek apakah direktori ada
if [ ! -d "$DEPLOY_PATH" ]; then
    echo -e "${RED}❌ Directory $DEPLOY_PATH not found${NC}"
    exit 1
fi

cd "$DEPLOY_PATH"

# Cek apakah .env ada
if [ ! -f ".env" ]; then
    echo -e "${RED}❌ .env file not found${NC}"
    exit 1
fi

# Login ke GHCR jika GITHUB_TOKEN tersedia
# if [ -n "$GITHUB_TOKEN" ]; then
#     echo -e "${YELLOW}🔑 Logging in to GHCR...${NC}"
#     echo "$GITHUB_TOKEN" | docker login ghcr.io -u cipulan --password-stdin
# fi

# Pull image terbaru
echo -e "${YELLOW}📦 Pulling latest image...${NC}"
docker compose -f docker-compose.prod.yml pull

# Restart services
echo -e "${YELLOW}🔄 Restarting services...${NC}"
docker compose -f docker-compose.prod.yml down
docker compose -f docker-compose.prod.yml up -d

# Tunggu health check
echo -e "${YELLOW}⏳ Waiting for health check...${NC}"
sleep 15

# Cek status
echo -e "${GREEN}✅ Service status:${NC}"
docker compose -f docker-compose.prod.yml ps

echo -e "${GREEN}🔍 API status:${NC}"
curl -s http://localhost:3030/api/status 2>/dev/null || echo "API starting..."

echo -e "${GREEN}✅ Deployment complete!${NC}"
