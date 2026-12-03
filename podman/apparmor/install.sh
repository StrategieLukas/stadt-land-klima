#!/usr/bin/env bash
# Install the slk-rootless AppArmor profile and enforcement canary.
# Run as root from a reviewed root-owned checkout: ./podman/apparmor/install.sh
# Then as the deploy user: ./podman/apparmor/install.sh --canary
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROFILE_SOURCE="$SCRIPT_DIR/slk-rootless"
PROFILE_TARGET="/etc/apparmor.d/slk-rootless"

if [[ "$#" -gt 1 || ( "$#" -eq 1 && "$1" != "--canary" ) ]]; then
  printf 'Usage: %s [--canary]\n' "$0" >&2
  exit 2
fi

if [[ "${1:-}" == "--canary" ]]; then
  if [[ "$(id -u)" == "0" ]]; then
    echo "Run --canary as the deployment user, not root." >&2
    exit 1
  fi
  mkdir -p "$HOME/.local/state"
  touch "$HOME/.local/state/slk-apparmor-denied"
  chmod 600 "$HOME/.local/state/slk-apparmor-denied"
  echo "Canary created at $HOME/.local/state/slk-apparmor-denied (mode 0600)"
  exit 0
fi

if [[ "$(id -u)" != "0" ]]; then
  echo "Run as root: sudo $0" >&2
  exit 1
fi

if [[ ! -f "$PROFILE_SOURCE" ]]; then
  echo "Profile not found at $PROFILE_SOURCE" >&2
  exit 1
fi
if ! command -v apparmor_parser >/dev/null 2>&1; then
  echo "apparmor_parser is required to install $PROFILE_TARGET" >&2
  exit 1
fi

install -m 0644 "$PROFILE_SOURCE" "$PROFILE_TARGET"
echo "Installed $PROFILE_TARGET"
apparmor_parser -r "$PROFILE_TARGET"
echo "Loaded profile with apparmor_parser"

if command -v aa-status >/dev/null 2>&1; then
  aa-status | grep slk-rootless || true
fi

echo ""
echo "Now run as the deployment user:"
echo "  $0 --canary"
