#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "找不到 Node.js，請先安裝 18 以上版本"; exit 1; }
exec node server.js
