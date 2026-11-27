#!/usr/bin/env bash
# Per-user uninstaller for cc-haha-skin on macOS and Linux.
# Removes launchers, desktop entries and manager program files without touching cc-haha.
# Preserves imported user themes and settings unless --purge is passed.
set -euo pipefail

OS="$(uname -s)"
BIN_DIR="${HOME}/.local/bin"
DATA_DIR=""
PURGE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --bin-dir) BIN_DIR="${2:-}"; shift 2 ;;
    --purge) PURGE=1; shift ;;
    -h|--help)
      echo "Usage: bash uninstall.sh [--data-dir <dir>] [--bin-dir <dir>] [--purge]"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [ -z "$DATA_DIR" ]; then
  if [ "$OS" = "Darwin" ]; then
    DATA_DIR="${HOME}/Library/Application Support/cc-haha-skin"
  else
    DATA_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}/cc-haha-skin"
  fi
fi

rm -f "${BIN_DIR}/cc-haha-skin" "${BIN_DIR}/cc-haha-skin-mcp"

if [ "$OS" = "Darwin" ]; then
  rm -f "${HOME}/Applications/cc-haha (主题版).command"
else
  APPS_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}/applications"
  rm -f "${APPS_DIR}/cc-haha-skin.desktop"
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPS_DIR" || true
  fi
fi

if [ "$PURGE" -eq 1 ]; then
  rm -rf "$DATA_DIR"
  echo "Removed cc-haha-skin launchers and all user data in: ${DATA_DIR}"
else
  rm -rf "${DATA_DIR}/app"
  echo "Removed cc-haha-skin launchers and program files. Imported themes in ${DATA_DIR} were kept."
  echo "Re-run with --purge to remove imported themes and settings too."
fi
