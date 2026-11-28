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
    --data-dir)
      [ $# -ge 2 ] && [ -n "${2:-}" ] || { echo "--data-dir requires a directory" >&2; exit 2; }
      DATA_DIR="$2"; shift 2 ;;
    --bin-dir)
      [ $# -ge 2 ] && [ -n "${2:-}" ] || { echo "--bin-dir requires a directory" >&2; exit 2; }
      BIN_DIR="$2"; shift 2 ;;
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

canonical_existing_dir() {
  local d="$1"
  if [ -d "$d" ]; then
    (CDPATH='' cd -- "$d" && pwd -P)
  else
    printf '%s\n' "$d"
  fi
}

validate_data_dir() {
  local raw="$1"
  if [ -z "$raw" ]; then
    echo "Refusing empty --data-dir." >&2
    exit 1
  fi
  if [ -L "$raw" ]; then
    echo "Refusing symlink --data-dir: $raw" >&2
    exit 1
  fi
  if [ ! -e "$raw" ]; then
    DATA_DIR=""
    return 0
  fi
  if [ ! -d "$raw" ]; then
    echo "Refusing non-directory --data-dir: $raw" >&2
    exit 1
  fi
  local canon home_canon xdg_canon mac_canon local_share_canon
  canon="$(CDPATH='' cd -- "$raw" && pwd -P)"
  home_canon="$(canonical_existing_dir "${HOME:-/nonexistent}")"
  local_share_canon="$(canonical_existing_dir "${HOME}/.local/share")"
  xdg_canon="$(canonical_existing_dir "${XDG_DATA_HOME:-${HOME}/.local/share}")"
  mac_canon="$(canonical_existing_dir "${HOME}/Library/Application Support")"

  case "$canon" in
    ""|"/"|"/tmp"|"/var"|"/usr"|"/etc"|"/Applications"|"$home_canon"|"$local_share_canon"|"$xdg_canon"|"$mac_canon"|"${home_canon}/.local"|"${home_canon}/Library"|"${home_canon}/Applications")
      echo "Refusing critical directory as --data-dir: $canon" >&2
      exit 1 ;;
  esac

  if [ ! -f "${canon}/app/apps/manager/version.json" ] \
    && [ ! -f "${canon}/app/apps/manager/src/main.ts" ] \
    && [ ! -f "${canon}/settings.json" ]; then
    echo "Refusing to remove directory without cc-haha-skin ownership sentinel: $canon" >&2
    exit 1
  fi

  if [ -L "${canon}/app" ]; then
    echo "Refusing symlink app directory: ${canon}/app" >&2
    exit 1
  fi

  DATA_DIR="$canon"
}

validate_data_dir "$DATA_DIR"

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

if [ -z "$DATA_DIR" ]; then
  echo "Removed cc-haha-skin launchers. Data directory was already absent."
elif [ "$PURGE" -eq 1 ]; then
  rm -rf "$DATA_DIR"
  echo "Removed cc-haha-skin launchers and all user data in: ${DATA_DIR}"
else
  rm -rf "${DATA_DIR}/app"
  echo "Removed cc-haha-skin launchers and program files. Imported themes in ${DATA_DIR} were kept."
  echo "Re-run with --purge to remove imported themes and settings too."
fi
