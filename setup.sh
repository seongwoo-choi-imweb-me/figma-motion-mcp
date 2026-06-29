#!/usr/bin/env bash
# Figma Motion MCP — one-shot setup for teammates.
# Hand someone this folder, they run `./setup.sh`. No hardcoded per-user paths.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER="$DIR/server/mcp-server.js"

echo "[figma-motion-mcp] folder: $DIR"

# 1. deps
if ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: npm not found. Install Node.js (>=18) first." >&2
  exit 1
fi
echo "[1/3] npm install…"
( cd "$DIR" && npm install --silent )

# 2. resolve absolute node path (nvm-safe: MCP subprocess won't have your shell PATH)
NODE_BIN="$(command -v node)"
echo "[2/3] node: $NODE_BIN"

# 3. register with Claude Code (local scope = this project only, not committed)
if command -v claude >/dev/null 2>&1; then
  echo "[3/3] registering MCP server 'figma-motion' (local scope)…"
  claude mcp remove figma-motion -s local >/dev/null 2>&1 || true
  claude mcp add figma-motion -- "$NODE_BIN" "$SERVER"
  echo
  claude mcp get figma-motion || true
else
  echo "[3/3] 'claude' CLI not found — register manually:" >&2
  echo "      claude mcp add figma-motion -- \"$NODE_BIN\" \"$SERVER\"" >&2
fi

cat <<EOF

✅ Server registered. Next (manual, can't be scripted):
  1. Figma desktop → Plugins → Development → Import plugin from manifest…
     → pick: $DIR/plugin/manifest.json
  2. Open a NEW Claude Code session in your project (it auto-starts the server +
     WS bridge on :3055; the plugin panel should turn green "Connected").
  3. Select a node in Figma, then prompt: "run probe"

Note: only ONE figma-motion server on port 3055 at a time
(don't run two Claude sessions with it at once).
EOF
