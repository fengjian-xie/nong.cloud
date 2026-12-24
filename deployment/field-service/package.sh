#!/bin/bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
out="${1:?请给出产物绝对目录}"
[[ "$out" = /* && ! -f "$out/.env" && ! -d "$out/private" ]] || { echo '请指定不含运行配置的新目录'; exit 1; }
mkdir -p "$out"
cd "$root"
cp deployment/field-service/{Caddyfile,initdb.sh,compose.yaml,init.py,run.sh} "$out/"
(cd backend && "${MVN:-mvn}" -B -ntp package)
cp backend/target/platform-1.0.0.jar "$out/platform.jar"
cd admin-web
export VITE_TENCENT_MAP_KEY='' VITE_DATA_MODE=backend VITE_API_BASE_URL=/api/v1
node_modules/.bin/vite build --mode production-suite --outDir "$out/web" --emptyOutDir
cd "$out"
python3 - <<'PY'
from pathlib import Path
import hashlib
targets=[p for p in Path('.').rglob('*') if p.is_file() and p.name!='SHA256SUMS' and not any(x.startswith('.') for x in p.parts)]
with open('SHA256SUMS','w') as f:
 for p in sorted(targets): print(hashlib.sha256(p.read_bytes()).hexdigest(),str(p),sep='  ',file=f)
PY
