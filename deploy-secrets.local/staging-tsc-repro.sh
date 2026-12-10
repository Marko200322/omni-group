#!/bin/bash
set -euo pipefail
cd /opt/omni-group/atina-platform/atina
du -sh src
echo "ts_count=$(find src -name '*.ts' | wc -l)"

docker run --rm -v "$PWD:/app" -w /app node:20-alpine sh -c '
set -e
apk add --no-cache python3 make g++ >/dev/null
npm ci
echo "=== tsc ==="
npx tsc --noEmit --pretty false 2>&1 | head -50 || true
echo "tsc_pipe_done"
# Does resolve work via node?
node -e "console.log(require(\"fs\").existsSync(\"src/modules/autonomy-loop/data/industry-seed.ts\"))"
# Show package.json build script and tsc version
node -e "console.log(require(\"./package.json\").scripts.build)"
npx tsc -v
'
