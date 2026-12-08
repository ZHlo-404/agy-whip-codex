#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Inherit proxy environment variables from interactive shell when missing in non-interactive MCP env
if [ -z "${https_proxy:-}${HTTPS_PROXY:-}" ]; then
  while IFS='=' read -r k v; do
    case "$k" in
      http_proxy|https_proxy|HTTP_PROXY|HTTPS_PROXY|all_proxy|ALL_PROXY|no_proxy|NO_PROXY)
        if [ -z "${!k:-}" ] && [ -n "$v" ]; then
          export "$k=$v"
        fi
        ;;
    esac
  done < <(bash -ic 'env' 2>/dev/null || true)
fi

is_node_ge_20() {
  local bin="$1"
  [ -x "$bin" ] || return 1
  local major
  major="$("$bin" -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || echo 0)"
  [ "$major" -ge 20 ] 2>/dev/null
}

find_node() {
  if [ -n "${AGY_NODE_BIN:-}" ] && is_node_ge_20 "$AGY_NODE_BIN"; then
    echo "$AGY_NODE_BIN"
    return 0
  fi

  local path_node
  path_node="$(command -v node 2>/dev/null || true)"
  if [ -n "$path_node" ] && is_node_ge_20 "$path_node"; then
    echo "$path_node"
    return 0
  fi

  local candidate
  for candidate in \
    "$HOME/.local/bin/node" \
    "$HOME"/.nvm/versions/node/v2[0-9]*/bin/node \
    "$HOME"/.vscode-server/bin/*/node \
    "$HOME"/.antigravity-server/bin/*/node \
    "$HOME"/anaconda3/bin/node \
    "$HOME"/anaconda3/envs/*/bin/node \
    /usr/local/bin/node; do
    if is_node_ge_20 "$candidate"; then
      echo "$candidate"
      return 0
    fi
  done

  return 1
}

NODE_BIN="$(find_node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "codex-overseer: Node.js >= 20 is required but was not found." >&2
  exit 1
fi

export PATH="$(dirname "$NODE_BIN"):$HOME/.local/bin:/usr/local/bin:$PATH"
exec "$NODE_BIN" "$PLUGIN_ROOT/src/server.mjs" "$@"
