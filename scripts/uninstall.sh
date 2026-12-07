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
TARGET_LINK="${HOME}/.gemini/config/plugins/agy-kit"
DATA_DIR="${ANTIGRAVITY_APP_DATA_DIR:-${HOME}/.gemini/antigravity}/plugin_data/agy-kit"

if [ -L "$TARGET_LINK" ]; then
  CURRENT_TARGET="$(cd "$(dirname "$TARGET_LINK")" && cd "$(readlink "$TARGET_LINK")" 2>/dev/null && pwd || true)"
  if [ "$CURRENT_TARGET" != "$REPO_DIR" ] && [ "$FORCE" -ne 1 ]; then
    echo "Symlink $TARGET_LINK points to $CURRENT_TARGET (not $REPO_DIR)." >&2
    echo "Re-run with --force to remove it anyway." >&2
    exit 1
  fi
  rm -f "$TARGET_LINK"
  echo "Removed plugin symlink: $TARGET_LINK"
elif [ -e "$TARGET_LINK" ]; then
  echo "Target is not a symlink ($TARGET_LINK); skipping removal." >&2
  exit 1
else
  echo "Plugin symlink not found at $TARGET_LINK (already uninstalled)."
fi

echo "Plugin data preserved at: $DATA_DIR"
