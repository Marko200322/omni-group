#!/bin/bash
set -euo pipefail
cd /opt/omni-group/atina-platform/atina

echo "=== host files ==="
ls -la src/modules/autonomy-loop/data/
ls -la src/modules/client-hunter/data/

echo "=== docker build context dry-run via tar ==="
# What would docker send? Use docker buildx with a probe Dockerfile
cat > /tmp/Dockerfile.probe <<'EOF'
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
COPY tsconfig.json ./
COPY src/ ./src/
RUN echo "=== in image ===" && \
    ls -la src/modules/autonomy-loop/data/ && \
    ls -la src/modules/client-hunter/data/ && \
    test -f src/modules/autonomy-loop/data/industry-seed.ts && \
    test -f src/modules/client-hunter/data/job-board-catalog.ts && \
    echo PROBE_FILES_OK
EOF

docker build -f /tmp/Dockerfile.probe -t omni-probe:data . 2>&1 | tail -60
