#!/bin/bash
set -eu
root="$(cd "$(dirname "$0")/../.." && pwd)"
out="${1:?请提供新的绝对输出目录}"
case "$out" in /*) ;; *) echo '请指定绝对目录'; exit 1;; esac
if [ -e "$out" ] && [ ! -f "$out/.field-preview" ]; then echo '请使用新的专用目录';exit 1; fi
mkdir -p "$out"
touch "$out/.field-preview"
cd "$root/admin-web"
export VITE_TENCENT_MAP_KEY='' VITE_API_BASE_URL='/api/v1'
VITE_DATA_MODE=demo node_modules/.bin/vite build --mode preview-suite --outDir "$out/web" --emptyOutDir
VITE_DATA_MODE=backend node_modules/.bin/vite build --mode preview-suite --outDir "$out/linked" --emptyOutDir
cd "$root/miniapp"
temp="$(mktemp -d)"
node tools/export-preview.cjs "$temp/preview.tgz"
tar -xzf "$temp/preview.tgz" -C "$temp"
mkdir -p "$out/miniapp"
cp -R "$temp/prototype/" "$out/miniapp/"
cp "$root/tools/field-preview/serve.cjs" "$out/"
cp "$root/tools/field-preview/start.command" "$out/启动体验.command"
chmod +x "$out/启动体验.command"
