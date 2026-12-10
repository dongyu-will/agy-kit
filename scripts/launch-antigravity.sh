#!/usr/bin/env bash
set -euo pipefail

DEBUG_FLAG="--remote-debugging-port=0"
OS_NAME="$(uname -s)"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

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

  USER_DATA_DIR="${ANTIGRAVITY_USER_DATA_DIR:-${HOME}/Library/Application Support/Antigravity}"
  LOG_DIR="${ANTIGRAVITY_APP_DATA_DIR:-${HOME}/.gemini/antigravity}/plugin_data/agy-kit"
  LOG_PATH="${LOG_DIR}/relaunch.log"

  if /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$APP_PATH/Contents/" '{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) found=1 } END { exit !found }'; then
    if /bin/ps -axww -o command | grep -F "Antigravity.app/Contents/MacOS/Antigravity" | grep -Fq -- "--remote-debugging-port"; then
      echo "Antigravity is already running with remote debugging enabled."
      /usr/bin/open -a "$APP_PATH"
      exit 0
    fi

    echo "Restarting running Antigravity instance with $DEBUG_FLAG..."
    mkdir -p "$LOG_DIR"
    UID_NUM="$(id -u)"
    LABEL="com.agy-kit.launch.$$.$RANDOM"
    PLIST_PATH="${TMPDIR:-/tmp}/${LABEL}.plist"
    DOMAIN="gui/${UID_NUM}"
    SERVICE_TARGET="${DOMAIN}/${LABEL}"
    NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
    if [ -z "$NODE_BIN" ]; then
      echo "node is required to relaunch Antigravity" >&2
      exit 1
    fi
    RELAUNCH_SCRIPT="$("$NODE_BIN" --input-type=module -e '
      import { writeFileSync } from "node:fs";
      import { pathToFileURL } from "node:url";
      const mod = await import(pathToFileURL(process.argv[1]).href);
      const script = mod.buildMacRelaunchScript();
      const plist = mod.buildMacRelaunchPlist({
        label: process.argv[2],
        script,
        appPath: process.argv[3],
        userDataDir: process.argv[4],
        plistPath: process.argv[5],
        serviceTarget: process.argv[6],
        logPath: process.argv[7]
      });
      writeFileSync(process.argv[5], plist, { encoding: "utf8", mode: 0o600 });
      process.stdout.write(script);
    ' "$ROOT_DIR/lib/debug-launcher.mjs" "$LABEL" "$APP_PATH" "$USER_DATA_DIR" "$PLIST_PATH" "$SERVICE_TARGET" "$LOG_PATH")"
    chmod 600 "$PLIST_PATH" 2>/dev/null || true

    if launchctl bootstrap "$DOMAIN" "$PLIST_PATH" >/dev/null 2>&1; then
      echo "Scheduled Antigravity relaunch with $DEBUG_FLAG ($APP_PATH)"
      exit 0
    fi
    rm -f "$PLIST_PATH" >/dev/null 2>&1 || true

    /bin/sh -c "$RELAUNCH_SCRIPT" agy-relaunch "$APP_PATH" "$USER_DATA_DIR" "" ""
    exit 0
  fi

  if ! /usr/bin/open -a "$APP_PATH" --args "$DEBUG_FLAG"; then
    env -u ELECTRON_RUN_AS_NODE nohup "$APP_PATH/Contents/MacOS/Antigravity" "$DEBUG_FLAG" </dev/null >/dev/null 2>&1 &
  fi
  echo "Launched Antigravity with $DEBUG_FLAG ($APP_PATH)"
  exit 0
fi

if ! command -v antigravity >/dev/null 2>&1; then
  echo "antigravity command not found in PATH" >&2
  exit 1
fi

if pgrep -x antigravity >/dev/null 2>&1 || pgrep -x Antigravity >/dev/null 2>&1; then
  if ps -axww -o command | grep -E "antigravity|Antigravity" | grep -Fq -- "--remote-debugging-port"; then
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
