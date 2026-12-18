#!/usr/bin/env bash
# Link the Elyra Agent SDK (@elyra/agent-sdk) into this repo.
#
# The SDK is not published to npm yet (verified: registry returns 404), and
# npm cannot install it as a git dependency because it lives in the sdk/
# subdirectory of github.com/ElyraDev0/elyra-protocol. So: clone that repo
# into .elyra-sdk/ (gitignored), build the SDK, and install it from the
# local folder with --no-save. Re-run any time to update.
set -euo pipefail
cd "$(dirname "$0")/.."

SDK_DIR=".elyra-sdk/elyra-protocol"
if [ -d "$SDK_DIR/.git" ]; then
  echo "Updating Elyra protocol clone..."
  git -C "$SDK_DIR" pull --ff-only
else
  echo "Cloning Elyra protocol (SDK source)..."
  mkdir -p .elyra-sdk
  git clone --depth 1 https://github.com/ElyraDev0/elyra-protocol "$SDK_DIR"
fi

echo "Building the Elyra Agent SDK..."
(cd "$SDK_DIR/sdk" && npm install --silent && npm run build --silent)

echo "Linking @elyra/agent-sdk into node_modules (no-save)..."
npm install --no-save --silent "./$SDK_DIR/sdk"

node -e "import('@elyra/agent-sdk').then(m => console.log('SDK OK:', typeof m.ElyraAgent))"
echo "Done. Agent commands are now available: npm run agent -- register|bond|connect|poll"
