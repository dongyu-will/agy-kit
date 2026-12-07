#!/usr/bin/env bash
set -euo pipefail

DEBUG_FLAG="--remote-debugging-port=0"
OS_NAME="$(uname -s)"

xml_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' -e "s/'/\&apos;/g"
}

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
    RELAUNCH_SCRIPT='trap '\'''\'' HUP TERM
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
APP_PATH="$1"
USER_DATA_DIR="$2"
PLIST_PATH="$3"
SERVICE_TARGET="$4"
SHOULD_BOOTOUT=1
cleanup() {
  [ -n "$PLIST_PATH" ] && rm -f "$PLIST_PATH" >/dev/null 2>&1 || true
  if [ "$SHOULD_BOOTOUT" = "1" ] && [ -n "$SERVICE_TARGET" ]; then
    launchctl bootout "$SERVICE_TARGET" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
bundle_pids() {
  /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$1" '\''{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) print pid }'\''
}
bundle_alive() {
  /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$APP_PATH/Contents/" '\''{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) found=1 } END { exit !found }'\''
}
echo "[agy-relaunch] $(date) starting relaunch for $APP_PATH"
sleep 0.45
main_pids=$(bundle_pids "$APP_PATH/Contents/MacOS/")
if [ -n "$main_pids" ]; then
  echo "[agy-relaunch] sending SIGTERM to main pids: $main_pids"
  kill -TERM $main_pids >/dev/null 2>&1 || true
fi
i=0
while [ "$i" -lt 40 ] && bundle_alive; do
  sleep 0.25
  i=$((i + 1))
done
if bundle_alive; then
  pids=$(bundle_pids "$APP_PATH/Contents/")
  if [ -n "$pids" ]; then
    echo "[agy-relaunch] escalating SIGTERM to bundle pids: $pids"
    kill -TERM $pids >/dev/null 2>&1 || true
    i=0
    while [ "$i" -lt 12 ] && bundle_alive; do
      sleep 0.25
      i=$((i + 1))
    done
  fi
fi
if bundle_alive; then
  pids=$(bundle_pids "$APP_PATH/Contents/")
  if [ -n "$pids" ]; then
    echo "[agy-relaunch] escalating SIGKILL to bundle pids: $pids"
    kill -KILL $pids >/dev/null 2>&1 || true
    i=0
    while [ "$i" -lt 15 ] && bundle_alive; do
      sleep 0.2
      i=$((i + 1))
    done
  fi
fi
rm -f "$USER_DATA_DIR/DevToolsActivePort" >/dev/null 2>&1 || true
sleep 1.0
if /usr/bin/open -a "$APP_PATH" --args --remote-debugging-port=0; then
  echo "[agy-relaunch] open succeeded"
else
  echo "[agy-relaunch] open failed ($?), falling back to direct launch"
  SHOULD_BOOTOUT=0
  env -u ELECTRON_RUN_AS_NODE nohup "$APP_PATH/Contents/MacOS/Antigravity" --remote-debugging-port=0 </dev/null >/dev/null 2>&1 &
fi
sleep 2
/bin/ps -axww -o pid=,command= | grep -F "$APP_PATH/Contents/MacOS/Antigravity" | grep -v grep || true'

    cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$(xml_escape "$LABEL")</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>$(xml_escape "$RELAUNCH_SCRIPT")</string>
    <string>agy-relaunch</string>
    <string>$(xml_escape "$APP_PATH")</string>
    <string>$(xml_escape "$USER_DATA_DIR")</string>
    <string>$(xml_escape "$PLIST_PATH")</string>
    <string>$(xml_escape "$SERVICE_TARGET")</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <false/>
  <key>AbandonProcessGroup</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$(xml_escape "$LOG_PATH")</string>
  <key>StandardErrorPath</key>
  <string>$(xml_escape "$LOG_PATH")</string>
</dict>
</plist>
EOF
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
