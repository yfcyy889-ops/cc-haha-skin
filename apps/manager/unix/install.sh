#!/usr/bin/env bash
# Per-user installer for cc-haha-skin on macOS and Linux.
# Never requires root/sudo, never modifies cc-haha's own files, and never
# talks to the network during installation.
set -euo pipefail

SCRIPT_DIR="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)"
REPO_ROOT="$(CDPATH='' cd -- "$SCRIPT_DIR/../../.." && pwd -P)"
OS="$(uname -s)"

APP_PATH=""
INSTALL_DIR=""
BIN_DIR="${HOME}/.local/bin"
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: bash install.sh [options]

Options:
  --app <path>          Path to unmodified cc-haha executable
  --install-dir <dir>   Per-user app install folder (default: <data-dir>/app)
  --bin-dir <dir>       Folder for the cc-haha-skin launcher (default: ~/.local/bin)
  --dry-run             Resolve paths and print actions without writing files
  -h, --help            Show this help message
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --app)
      [ $# -ge 2 ] && [ -n "${2:-}" ] || { echo "--app requires a path" >&2; exit 2; }
      APP_PATH="$2"; shift 2 ;;
    --install-dir)
      [ $# -ge 2 ] && [ -n "${2:-}" ] || { echo "--install-dir requires a directory" >&2; exit 2; }
      INSTALL_DIR="$2"; shift 2 ;;
    --bin-dir)
      [ $# -ge 2 ] && [ -n "${2:-}" ] || { echo "--bin-dir requires a directory" >&2; exit 2; }
      BIN_DIR="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [ -z "$INSTALL_DIR" ]; then
  if [ "$OS" = "Darwin" ]; then
    INSTALL_DIR="${HOME}/Library/Application Support/cc-haha-skin/app"
  else
    INSTALL_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}/cc-haha-skin/app"
  fi
fi

canonical_path() {
  local target="$1"
  if [ -d "$target" ]; then
    (CDPATH='' cd -- "$target" && pwd -P)
    return 0
  fi
  local parent base
  parent="$(dirname -- "$target")"
  base="$(basename -- "$target")"
  if [ -d "$parent" ]; then
    local cp
    cp="$(CDPATH='' cd -- "$parent" && pwd -P)"
    if [ "$cp" = "/" ]; then printf '/%s\n' "$base"; else printf '%s/%s\n' "$cp" "$base"; fi
    return 0
  fi
  printf '%s\n' "$target"
}

validate_install_dir() {
  local dir="$1"
  if [ -z "$dir" ]; then
    echo "Refusing empty --install-dir." >&2
    exit 1
  fi
  case "$dir" in
    *$'\n'*|*$'\r'*)
      echo "Refusing --install-dir containing newline characters." >&2
      exit 1 ;;
  esac
  if [ -L "$dir" ]; then
    echo "Refusing symlink --install-dir: $dir" >&2
    exit 1
  fi
  local canon home_canon xdg_canon mac_canon
  canon="$(canonical_path "$dir")"
  home_canon="$(canonical_path "${HOME:-/nonexistent}")"
  xdg_canon="$(canonical_path "${XDG_DATA_HOME:-${HOME}/.local/share}")"
  mac_canon="$(canonical_path "${HOME}/Library/Application Support")"

  case "$canon" in
    ""|"/"|"$home_canon"|"$xdg_canon"|"$mac_canon"|"$REPO_ROOT")
      echo "Refusing unsafe --install-dir: $canon (must be a dedicated <data-dir>/app folder)" >&2
      exit 1 ;;
  esac
  case "$REPO_ROOT" in
    "$canon"/*)
      echo "Refusing --install-dir that is a parent of the repository: $canon" >&2
      exit 1 ;;
  esac
  if [ -e "${dir}/settings.json" ]; then
    echo "Refusing --install-dir containing settings.json ($dir). Pass <data-dir>/app, not <data-dir>." >&2
    exit 1
  fi
  local z
  for z in "${dir}/themes"/*.zip; do
    if [ -e "$z" ]; then
      echo "Refusing --install-dir containing user themes/*.zip ($dir). Pass <data-dir>/app, not <data-dir>." >&2
      exit 1
    fi
  done
  for sub in apps packages themes; do
    if [ -L "${dir}/${sub}" ]; then
      echo "Refusing symlink inside --install-dir: ${dir}/${sub}" >&2
      exit 1
    fi
  done
  INSTALL_DIR="$canon"
}

desktop_exec_escape() {
  local s="$1"
  case "$s" in
    *$'\n'*|*$'\r'*)
      echo "Refusing path with newline characters in .desktop entry." >&2
      exit 1 ;;
  esac
  # XDG Desktop Entry Spec: escape backslashes, quotes, backticks, dollar signs, and percent signs
  # inside double-quoted Exec arguments (double-escaping for Desktop Entry string + Exec unescaping).
  s="${s//\\/\\\\\\\\}"
  s="${s//\"/\\\\\"}"
  s="${s//\`/\\\\\`}"
  s="${s//\$/\\\\\$}"
  s="${s//%/%%}"
  printf '"%s"' "$s"
}

validate_install_dir "$INSTALL_DIR"

detect_app() {
  if [ -n "$APP_PATH" ]; then
    [ -x "$APP_PATH" ] && { printf '%s\n' "$APP_PATH"; return 0; }
    echo "Specified cc-haha executable is not found or not executable: $APP_PATH" >&2
    return 1
  fi
  if [ "$OS" = "Darwin" ]; then
    for cand in \
      "/Applications/Claude Code Haha.app/Contents/MacOS/Claude Code Haha" \
      "${HOME}/Applications/Claude Code Haha.app/Contents/MacOS/Claude Code Haha" \
      "/Applications/cc-haha.app/Contents/MacOS/cc-haha" \
      "${HOME}/Applications/cc-haha.app/Contents/MacOS/cc-haha"; do
      if [ -x "$cand" ]; then printf '%s\n' "$cand"; return 0; fi
    done
  else
    for cand in \
      "/opt/Claude Code Haha/claude-code-desktop" \
      "/opt/cc-haha/claude-code-desktop" \
      "/usr/bin/claude-code-desktop" \
      "${HOME}/.local/bin/claude-code-desktop"; do
      if [ -x "$cand" ]; then printf '%s\n' "$cand"; return 0; fi
    done
  fi
  return 1
}

FOUND_APP="$(detect_app || true)"
if [ -z "$FOUND_APP" ]; then
  echo "Could not find cc-haha automatically. Re-run with: bash install.sh --app \"/path/to/cc-haha\"" >&2
  exit 1
fi

for req in \
  "apps/manager/src" \
  "apps/manager/version.json" \
  "apps/mcp/src" \
  "apps/mcp/README.md" \
  "packages/engine/src" \
  "themes" \
  "apps/web/data/official.json"; do
  if [ ! -e "${REPO_ROOT}/${req}" ]; then
    echo "Missing required payload path: ${REPO_ROOT}/${req}" >&2
    exit 1
  fi
done

echo "cc-haha-skin installer (${OS})"
echo "  cc-haha:     ${FOUND_APP}"
echo "  install dir: ${INSTALL_DIR}"
echo "  launcher:    ${BIN_DIR}/cc-haha-skin"
echo "  mcp server:  ${BIN_DIR}/cc-haha-skin-mcp"

if [ "$DRY_RUN" -eq 1 ]; then
  echo "Dry run complete (no files written)."
  exit 0
fi

mkdir -p "$INSTALL_DIR" "$BIN_DIR"
validate_install_dir "$INSTALL_DIR"

# Copy only the manager payload into the user-owned app directory.
rm -rf "${INSTALL_DIR}/apps" "${INSTALL_DIR}/packages" "${INSTALL_DIR}/themes"
mkdir -p "${INSTALL_DIR}/apps/manager/unix" "${INSTALL_DIR}/apps/mcp" "${INSTALL_DIR}/apps/web/data" "${INSTALL_DIR}/packages/engine"
cp -R "${REPO_ROOT}/apps/manager/src" "${INSTALL_DIR}/apps/manager/src"
cp "${REPO_ROOT}/apps/manager/version.json" "${INSTALL_DIR}/apps/manager/version.json"
cp -R "${REPO_ROOT}/apps/mcp/src" "${INSTALL_DIR}/apps/mcp/src"
cp "${REPO_ROOT}/apps/mcp/README.md" "${INSTALL_DIR}/apps/mcp/README.md"
cp "${SCRIPT_DIR}/uninstall.sh" "${INSTALL_DIR}/apps/manager/unix/uninstall.sh"
chmod +x "${INSTALL_DIR}/apps/manager/unix/uninstall.sh"
if [ -f "${SCRIPT_DIR}/cc-haha-skin.png" ]; then
  cp "${SCRIPT_DIR}/cc-haha-skin.png" "${INSTALL_DIR}/apps/manager/unix/cc-haha-skin.png"
fi
cp -R "${REPO_ROOT}/packages/engine/src" "${INSTALL_DIR}/packages/engine/src"
cp -R "${REPO_ROOT}/themes" "${INSTALL_DIR}/themes"
cp "${REPO_ROOT}/apps/web/data/official.json" "${INSTALL_DIR}/apps/web/data/official.json"

LAUNCHER="${BIN_DIR}/cc-haha-skin"
Q_APP="$(printf '%q' "$FOUND_APP")"
Q_RUN="$(printf '%q' "${INSTALL_DIR}/apps/manager/src/run.ts")"
Q_MCP="$(printf '%q' "${INSTALL_DIR}/apps/mcp/src/cli.ts")"
Q_LAUNCHER="$(printf '%q' "$LAUNCHER")"

{
  printf '%s\n' '#!/usr/bin/env bash'
  printf '%s\n' 'set -euo pipefail'
  printf '%s\n' 'unset NODE_OPTIONS'
  printf '%s\n' 'export ELECTRON_RUN_AS_NODE=1'
  printf '%s\n' 'if [ "$#" -eq 1 ]; then'
  printf '%s\n' '  case "$1" in'
  printf '%s\n' '    [Cc][Cc]-[Hh][Aa][Hh][Aa]-[Ss][Kk][Ii][Nn]:*)'
  printf '      exec %s %s --app %s -- --protocol-uri "$1"\n' "$Q_APP" "$Q_RUN" "$Q_APP"
  printf '%s\n' '      ;;'
  printf '%s\n' '  esac'
  printf '%s\n' 'fi'
  printf 'exec %s %s --app %s -- "$@"\n' "$Q_APP" "$Q_RUN" "$Q_APP"
} > "$LAUNCHER"
chmod +x "$LAUNCHER"

MCP_LAUNCHER="${BIN_DIR}/cc-haha-skin-mcp"
{
  printf '%s\n' '#!/usr/bin/env bash'
  printf '%s\n' 'set -euo pipefail'
  printf '%s\n' 'unset NODE_OPTIONS'
  printf '%s\n' 'export ELECTRON_RUN_AS_NODE=1'
  printf 'exec %s %s "$@"\n' "$Q_APP" "$Q_MCP"
} > "$MCP_LAUNCHER"
chmod +x "$MCP_LAUNCHER"

if [ "$OS" = "Darwin" ]; then
  MAC_CMD="${HOME}/Applications/cc-haha (主题版).command"
  mkdir -p "${HOME}/Applications"
  {
    printf '%s\n' '#!/usr/bin/env bash'
    printf '%s\n' 'set -euo pipefail'
    printf '%s\n' 'unset NODE_OPTIONS'
    printf 'exec %s "$@"\n' "$Q_LAUNCHER"
  } > "$MAC_CMD"
  chmod +x "$MAC_CMD"
  echo "Created macOS launcher: ${MAC_CMD}"
else
  APPS_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}/applications"
  DESKTOP_FILE="${APPS_DIR}/cc-haha-skin.desktop"
  mkdir -p "$APPS_DIR"
  EXEC_LAUNCHER="$(desktop_exec_escape "$LAUNCHER")"
  ICON_PATH="${INSTALL_DIR}/apps/manager/unix/cc-haha-skin.png"
  ICON_ESCAPED="${ICON_PATH//\\/\\\\}"
  {
    printf '%s\n' '[Desktop Entry]'
    printf '%s\n' 'Type=Application'
    printf '%s\n' 'Name=cc-haha (Themes)'
    printf '%s\n' 'Name[zh_CN]=cc-haha（主题版）'
    printf '%s\n' 'Comment=Launch unmodified cc-haha with cc-haha-skin themes'
    printf 'Exec=%s %%u\n' "$EXEC_LAUNCHER"
    printf 'Icon=%s\n' "$ICON_ESCAPED"
    printf '%s\n' 'Terminal=false'
    printf '%s\n' 'Categories=Development;Utility;'
    printf '%s\n' 'MimeType=x-scheme-handler/cc-haha-skin;'
  } > "$DESKTOP_FILE"
  if command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default cc-haha-skin.desktop x-scheme-handler/cc-haha-skin || true
  fi
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPS_DIR" || true
  fi
  echo "Created desktop entry & cc-haha-skin:// handler: ${DESKTOP_FILE}"
fi

echo ""
echo "Installed cc-haha-skin successfully."
echo "Quit any running cc-haha window first, then run: ${LAUNCHER}"
echo "To uninstall: bash \"${INSTALL_DIR}/apps/manager/unix/uninstall.sh\""
