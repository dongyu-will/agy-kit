#!/usr/bin/env bash
set -euo pipefail

FORCE=0
for arg in "$@"; do
  case "$arg" in
    --force|-f) FORCE=1 ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PLUGINS_DIR="${HOME}/.gemini/config/plugins"
TARGET_LINK="${PLUGINS_DIR}/agy-kit"

mkdir -p "$PLUGINS_DIR"

if [ -L "$TARGET_LINK" ]; then
  CURRENT_TARGET="$(cd "$(dirname "$TARGET_LINK")" && cd "$(readlink "$TARGET_LINK")" 2>/dev/null && pwd || true)"
  if [ "$CURRENT_TARGET" = "$REPO_DIR" ]; then
    echo "agy-kit is already installed at $TARGET_LINK -> $REPO_DIR"
    exit 0
  fi
  rm -f "$TARGET_LINK"
elif [ -e "$TARGET_LINK" ]; then
  if [ "$FORCE" -ne 1 ]; then
    echo "Refusing to overwrite existing non-symlink path: $TARGET_LINK" >&2
    echo "Re-run with --force to back it up and replace it with a symlink." >&2
    exit 1
  fi
  BACKUP_PATH="${TARGET_LINK}.bak.$(date +%Y%m%d%H%M%S)"
  mv "$TARGET_LINK" "$BACKUP_PATH"
  echo "Backed up existing directory to $BACKUP_PATH"
fi

ln -s "$REPO_DIR" "$TARGET_LINK"
echo "Installed agy-kit: $TARGET_LINK -> $REPO_DIR"
echo "Restart Antigravity in debug mode (npm run launch) to activate Agy Kit."
