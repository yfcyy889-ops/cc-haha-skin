#!/usr/bin/env bash
# Per-user installer for cc-haha-skin on macOS and Linux.
# Never requires root/sudo, never modifies cc-haha's own files, and never
# talks to the network during installation.
set -euo pipefail

SCRIPT_DIR="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH='' cd -- "$SCRIPT_DIR/../../.." && pwd)"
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
  --install-dir <dir>   Per-user install folder (defaults to OS data dir)
  --bin-dir <dir>       Folder for the cc-haha-skin launcher (default: ~/.local/bin)
  --dry-run             Resolve paths and print actions without writing files
  -h, --help            Show this help message
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --app) APP_PATH="${2:-}"; shift 2 ;;
    --install-dir) INSTALL_DIR="${2:-}"; shift 2 ;;
    --bin-dir) BIN_DIR="${2:-}"; shift 2 ;;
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
cat > "$LAUNCHER" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export ELECTRON_RUN_AS_NODE=1
exec "${FOUND_APP}" "${INSTALL_DIR}/apps/manager/src/run.ts" --app "${FOUND_APP}" "\$@"
EOF
chmod +x "$LAUNCHER"

MCP_LAUNCHER="${BIN_DIR}/cc-haha-skin-mcp"
cat > "$MCP_LAUNCHER" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export ELECTRON_RUN_AS_NODE=1
exec "${FOUND_APP}" "${INSTALL_DIR}/apps/mcp/src/cli.ts" "\$@"
EOF
chmod +x "$MCP_LAUNCHER"

if [ "$OS" = "Darwin" ]; then
  MAC_CMD="${HOME}/Applications/cc-haha (主题版).command"
  mkdir -p "${HOME}/Applications"
  cat > "$MAC_CMD" <<EOF
#!/usr/bin/env bash
exec "${LAUNCHER}" "\$@"
EOF
  chmod +x "$MAC_CMD"
  echo "Created macOS launcher: ${MAC_CMD}"
else
  APPS_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}/applications"
  DESKTOP_FILE="${APPS_DIR}/cc-haha-skin.desktop"
  mkdir -p "$APPS_DIR"
  cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=cc-haha (Themes)
Name[zh_CN]=cc-haha（主题版）
Comment=Launch unmodified cc-haha with cc-haha-skin themes
Exec="${LAUNCHER}" %u
Icon=${INSTALL_DIR}/apps/manager/unix/cc-haha-skin.png
Terminal=false
Categories=Development;Utility;
MimeType=x-scheme-handler/cc-haha-skin;
EOF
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
