#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if [ -f "$HOME/Downloads/Codex/农事服务平台/admin-web/.env.local" ]; then
  export XQ_MAP_ENV="$HOME/Downloads/Codex/农事服务平台/admin-web/.env.local"
fi
if ! command -v node >/dev/null; then echo "请先安装 Node.js 22 或更高版本。"; exit 1; fi
if [ "$(curl -sf http://127.0.0.1:4328/__preview)" = "xiangqiao-web-4328" ] && [ "$(curl -sf http://127.0.0.1:4329/__preview)" = "xiangqiao-miniapp-4329" ]; then open http://127.0.0.1:4328/platform; exit; fi
( sleep 1; if [ "$(curl -sf http://127.0.0.1:4328/__preview)" = "xiangqiao-web-4328" ]; then open http://127.0.0.1:4328/platform; fi ) &
echo '关闭这个终端窗口可停止本次启动的服务。'
exec node serve.cjs
