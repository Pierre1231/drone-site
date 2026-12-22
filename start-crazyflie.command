#!/bin/zsh

set -e

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${CRAZYFLIE_PORT:-8765}"
URL="http://127.0.0.1:${PORT}/crazyflie.html"
LOG_FILE="${TMPDIR:-/tmp}/crazyflie-http-server.log"

cd "$PROJECT_DIR"

if ! command -v python3 >/dev/null 2>&1; then
    echo "找不到 python3，无法启动本地服务器。"
    read -r "?按回车关闭..."
    exit 1
fi

if ! python3 - <<PY >/dev/null 2>&1
import socket
socket.create_connection(("127.0.0.1", int("$PORT")), 0.3).close()
PY
then
    python3 -m http.server "$PORT" --bind 127.0.0.1 >"$LOG_FILE" 2>&1 &
    SERVER_PID=$!
    trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT INT TERM
    sleep 0.5
fi

open "$URL"
echo "Crazyflie 页面已打开"
echo "$URL"
echo
echo "保持这个窗口打开，关闭窗口会停止本地服务器。"
wait
