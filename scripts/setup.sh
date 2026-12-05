#!/usr/bin/env bash
# Lamboorg Drive: one-shot setup for Arch / CachyOS (works from fish: `bash scripts/setup.sh`).
#
#   1. installs system packages (nodejs, npm, git, libsecret, gnome-keyring)
#   2. installs Proton's official proton-drive CLI into ~/.local/bin
#   3. installs the npm dependencies of this repo
#
# Safe to re-run. Set PROTON_CLI_VERSION to pick another CLI release.
set -euo pipefail

PROTON_CLI_VERSION="${PROTON_CLI_VERSION:-0.9.0}"
BIN_DIR="$HOME/.local/bin"
CLI="$BIN_DIR/proton-drive"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

bold() { printf '\n\033[1m%s\033[0m\n' "$*"; }

bold "1/3 System packages"
if command -v pacman >/dev/null 2>&1; then
  want=()
  command -v node >/dev/null 2>&1 || want+=(nodejs)   # keeps an existing nodejs-lts-* install
  command -v npm >/dev/null 2>&1 || want+=(npm)
  command -v git >/dev/null 2>&1 || want+=(git)
  pacman -Qq libsecret >/dev/null 2>&1 || want+=(libsecret)
  pacman -Qq gnome-keyring >/dev/null 2>&1 || pacman -Qq kwallet >/dev/null 2>&1 || want+=(gnome-keyring)
  if [ ${#want[@]} -gt 0 ]; then sudo pacman -S --needed "${want[@]}"; else echo "All present."; fi
else
  echo "Not an Arch-based system: install nodejs (>= 20), npm, git and libsecret with your package manager."
fi
node --version && npm --version

bold "2/3 Proton Drive CLI ($PROTON_CLI_VERSION)"
case "$(uname -m)" in
  x86_64) ARCH=linux-x64 ;;
  aarch64 | arm64) ARCH=linux-arm64 ;;
  *) echo "Unsupported CPU: $(uname -m)"; exit 1 ;;
esac
if [ -x "$CLI" ] && "$CLI" version 2>/dev/null | grep -q "$PROTON_CLI_VERSION"; then
  echo "proton-drive $PROTON_CLI_VERSION already installed at $CLI"
else
  mkdir -p "$BIN_DIR"
  URL="https://proton.me/download/drive/cli/$PROTON_CLI_VERSION/$ARCH/proton-drive"
  echo "Downloading $URL"
  curl -fL --progress-bar -o "$CLI.tmp" "$URL"
  chmod +x "$CLI.tmp"
  mv "$CLI.tmp" "$CLI"
fi
echo
echo "SHA-512 of $CLI:"
sha512sum "$CLI" | cut -d' ' -f1
echo "Compare it with the checksum on https://proton.me/download/drive/cli/index.html"
"$CLI" version || {
  echo "proton-drive did not start. If you saw 'Illegal instruction', grab the baseline build from Proton's download page."
  exit 1
}
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "Note: $BIN_DIR is not on your PATH. In fish: fish_add_path ~/.local/bin (Lamboorg Drive finds it either way)." ;;
esac

bold "3/3 npm dependencies"
cd "$REPO_DIR"
npm install
# Some npm setups skip postinstall scripts; make sure Electron's binary is there.
[ -x node_modules/electron/dist/electron ] || node node_modules/electron/install.js

bold "Done"
cat <<'EOF'
Run it:            npm run dev          (hot reload)
Install as an app: npm run dist:pacman && sudo pacman -U dist/lamboorg-drive-*.pacman

On first start, click "Sign in with browser". Proton's sign-in page opens and
the session is stored in your keyring (GNOME Keyring).
EOF
