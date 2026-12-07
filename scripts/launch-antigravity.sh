#!/usr/bin/env bash
set -euo pipefail

DEBUG_FLAG="--remote-debugging-port=0"
OS_NAME="$(uname -s)"

if [ "$OS_NAME" = "Darwin" ]; then
  APP_PATH="${ANTIGRAVITY_APP_PATH:-}"
  if [ -z "$APP_PATH" ]; then
    if [ -d "/Applications/Antigravity.app" ]; then
      APP_PATH="/Applications/Antigravity.app"
    elif [ -d "${HOME}/Applications/Antigravity.app" ]; then
      APP_PATH="${HOME}/Applications/Antigravity.app"
    else
      echo "Antigravity.app not found in /Applications or ~/Applications" >&2
      exit 1
    fi
  fi

  if pgrep -x Antigravity >/dev/null 2>&1; then
    if ps -ax -o command | grep -F "Antigravity.app/Contents/MacOS/Antigravity" | grep -Fq -- "--remote-debugging-port"; then
      echo "Antigravity is already running with remote debugging enabled."
      open -a "$APP_PATH"
      exit 0
    fi
    echo "Restarting running Antigravity instance with $DEBUG_FLAG..."
    osascript -e 'tell application "Antigravity" to quit' >/dev/null 2>&1 || true
    i=0
    while [ "$i" -lt 40 ]; do
      pgrep -x Antigravity >/dev/null 2>&1 || break
      sleep 0.25
      i=$((i + 1))
    done
  fi

  open -a "$APP_PATH" --args "$DEBUG_FLAG"
  echo "Launched Antigravity with $DEBUG_FLAG ($APP_PATH)"
  exit 0
fi

if ! command -v antigravity >/dev/null 2>&1; then
  echo "antigravity command not found in PATH" >&2
  exit 1
fi

if pgrep -x antigravity >/dev/null 2>&1 || pgrep -x Antigravity >/dev/null 2>&1; then
  if ps -ax -o command | grep -E "antigravity|Antigravity" | grep -Fq -- "--remote-debugging-port"; then
    echo "Antigravity is already running with remote debugging enabled."
    exit 0
  fi
  echo "Restarting running Antigravity instance with $DEBUG_FLAG..."
  pkill -TERM -x antigravity >/dev/null 2>&1 || pkill -TERM -x Antigravity >/dev/null 2>&1 || true
  i=0
  while [ "$i" -lt 40 ]; do
    pgrep -x antigravity >/dev/null 2>&1 || pgrep -x Antigravity >/dev/null 2>&1 || break
    sleep 0.25
    i=$((i + 1))
  done
fi

nohup antigravity "$DEBUG_FLAG" >/dev/null 2>&1 &
echo "Launched Antigravity with $DEBUG_FLAG"
