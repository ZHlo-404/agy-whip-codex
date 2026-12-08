<div align="center">

<img src="./assets/logo.png" alt="agy-whip-codex logo" width="112" />

# agy-whip-codex (Codex Overseer)

**Antigravity as Brain, Codex as Builder.**  
A dual-engine orchestrator & sidebar monitor plugin for **Google Antigravity + OpenAI Codex**.

[简体中文](./README.md) · **English**

[![Release](https://img.shields.io/github/v/release/ZHlo-404/agy-whip-codex?style=flat-square&color=3274f6)](https://github.com/ZHlo-404/agy-whip-codex/releases/latest)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2020-10b981?style=flat-square)](https://nodejs.org/)
[![Protocol](https://img.shields.io/badge/Protocol-Official%20codex%20app--server-10b981?style=flat-square)](https://openai.com/codex/)
[![License: MIT](https://img.shields.io/badge/License-MIT-3274f6?style=flat-square)](./LICENSE)

</div>

> [!NOTE]
> - **Official Protocol Only**: Connects exclusively to the local official `codex app-server --stdio` — **no scraping, no cookie/OAuth tampering, no third-party proxy**. All job history, settings, and blackboard state stay locally inside `${PLUGIN_DATA}`.
> - **Zero Unwanted Dispatch by Default**: Ships with a sidebar-driven `rules/AGENTS.md` and defaults to **`Antigravity`** (handled natively in the current chat). Flip the sidebar engine switch to **`Codex`** whenever you want Antigravity to plan, dispatch coding/refactoring/testing jobs to Codex, review `git diff`, and independently verify the results.

---

## Preview

<table>
  <tr>
    <th width="50%">Dark Mode · Quota Rings, Capsule Slider & Job Monitor</th>
    <th width="50%">Light Mode · Model Popover Menu & Dual-Engine Switch</th>
  </tr>
  <tr>
    <td align="center" valign="top">
      <img src="./assets/preview-dark-overview.png" alt="Dark mode: 72px quota donut rings, Antigravity/Codex switch, chunky capsule effort slider, and job monitor" width="100%" />
    </td>
    <td align="center" valign="top">
      <img src="./assets/preview-light-popover.png" alt="Light mode: single-line custom model popover menu, custom model ID entry, and light theme" width="100%" />
    </td>
  </tr>
  <tr>
    <th width="50%">Dark Mode · Conversation Blackboard (Contracts & Feed)</th>
    <th width="50%">Light Mode · Colored Git Diff & Rework Review</th>
  </tr>
  <tr>
    <td align="center" valign="top">
      <img src="./assets/preview-board.png" alt="Dark mode: conversation blackboard with pinned contracts and async multi-agent messages" width="100%" />
    </td>
    <td align="center" valign="top">
      <img src="./assets/preview-light-diff.png" alt="Light mode: colored Git Diff, clickable file pills, rework whip composer, and Dragon-Speak dock" width="100%" />
    </td>
  </tr>
</table>

---

## Key Features

- **One-Click `Antigravity` ↔ `Codex` Switch**: Defaults to native execution inside the active Antigravity conversation (guarded by `NATIVE_MODE_ACTIVE`). Switching to `Codex` automatically delegates non-trivial implementation, refactoring, debugging, and unit tests while keeping tiny edits and Q&A in Antigravity.
- **72px Donut Quota Gauges & Reset Credits**: Reads official `account/rateLimits/read` with zero primary-model tokens, displaying plan tier (e.g., `PLUS`), 5h / 7-day remaining rings, reset countdowns, and free reset credits. Pauses and asks before dispatching when quota is exhausted.
- **Single-Line Model Popover & Tactile Capsule Slider**: Instant auto-save on every selection or slide. Deduplicated single-line model menu with viewport-aware upward positioning (`open-up`) and custom model ID input; 28px stepped capsule effort slider with embedded detent dots and aligned tick labels.
- **Default Thread Continuity & `+ New Sub-Session`**: Automatically continues the latest idle matching Codex thread in the same conversation + working directory to preserve context. Click `+ 新建子会话` (or pass `new_thread: true`) whenever you want the next dispatch to start a fresh thread.
- **Hot-Reload-Resistant Runner**: Double-fork detached runner isolates in-flight turns from host reloads with zero idle background daemons.
- **Colored Git Diff, Parallel Worktrees & Blackboard**: Multi-agent detached Git worktrees, shared `Raw / MD` rendering (`marked` + `DOMPurify`), click-to-open file pills, SVG event timeline, and conversation-scoped blackboard contracts.
- **Cross-Platform & Remote SSH Ready**: Skips ACL-blocked Windows Store shims in favor of VS Code extension / CLI `codex` binaries, and bundles `scripts/launch-mcp.sh` for Linux Remote SSH hosts with older system Node or shell-scoped proxy env vars.
- **Optional One-Way Dragon-Speak Easter Egg (L0–L3)**: Off (`L0`) by default; when enabled, applies only to Overseer → Codex prompts and blackboard notes without touching main chat, source code, comments, or commit messages.

---

## Quick Install

**Prerequisites**: Google Antigravity · Node.js ≥ 20 · Logged-in official Codex CLI / Desktop (override path via `CODEX_BINARY_PATH`) · Git

### Option 1: Ask Antigravity to Install It (Recommended)

Paste this directly into Antigravity chat:

> "Install this Antigravity plugin for me: https://github.com/ZHlo-404/agy-whip-codex (prefer downloading the latest Release archive into `~/.gemini/config/plugins/agy-whip-codex`; otherwise `git clone`, run `npm ci && npm run build:ui`)."

### Option 2: Prebuilt Release Archive (No Build Step)

Download the archive from [GitHub Releases](https://github.com/ZHlo-404/agy-whip-codex/releases/latest) and extract into `~/.gemini/config/plugins/` (so `.../plugins/agy-whip-codex/plugin.json` exists):

- **Windows**: Download `agy-whip-codex-v*.zip` and extract to `%USERPROFILE%\.gemini\config\plugins\`
- **macOS / Linux**:
  ```bash
  mkdir -p "$HOME/.gemini/config/plugins" && tar -xzf agy-whip-codex-v*.tar.gz -C "$HOME/.gemini/config/plugins"
  ```

### Option 3: Build from Source

```powershell
# Windows (PowerShell)
$p = Join-Path $HOME '.gemini\config\plugins\agy-whip-codex'
git clone https://github.com/ZHlo-404/agy-whip-codex.git "$p"; Set-Location "$p"; npm.cmd ci --no-audit --no-fund; npm.cmd run build:ui
```

```bash
# macOS / Linux
p="$HOME/.gemini/config/plugins/agy-whip-codex"
git clone https://github.com/ZHlo-404/agy-whip-codex.git "$p" && cd "$p" && npm ci --no-audit --no-fund && npm run build:ui
```

Enable **Codex 监工** in **Customizations**, then ask Antigravity to open the Codex Overseer monitor panel.

<details>
<summary>Linux Remote SSH tip (old system Node &lt; 20 or proxy in ~/.bashrc)</summary>

If your Linux host's `/usr/bin/node` is older than Node 20 or your proxy env vars live in `~/.bashrc`, update `mcp_config.json` on the remote host to use the bundled launcher:

```json
{
  "mcpServers": {
    "overseer": {
      "command": "/bin/bash",
      "args": ["${PLUGIN_ROOT}/scripts/launch-mcp.sh", "--data-dir", "${PLUGIN_DATA}"]
    }
  }
}
```

`scripts/launch-mcp.sh` automatically discovers Node ≥ 20 (nvm, VS Code Server, Antigravity Server, Conda) and inherits proxy environment variables when needed.

</details>

---

## Common Prompts

- "Open the Codex Overseer monitor panel"
- With sidebar set to **`Codex`**: "Refactor the auth middleware and add unit tests, then review `git diff` and verify."
- "Have Codex run a read-only code review on my recent changes for concurrency edge cases."
- "Use `xhigh` reasoning effort to have Codex diagnose this failure."
- "Dispatch two parallel Codex workers in detached worktrees for frontend and backend, pinning the API contract on the blackboard first."

> **Tip**: Prefer pure on-demand triggering without always-on sidebar rules? Simply delete `rules/AGENTS.md` from your installed plugin directory.

---

<details>
<summary>Project Structure</summary>

```text
./
├── plugin.json / mcp_config.json / package.json / THIRD_PARTY_NOTICES.md
├── assets/                   # Minimalist Logo and sanitized preview screenshots
├── rules/AGENTS.md           # Sidebar-driven Antigravity | Codex dispatch policy
├── src/
│   ├── server.mjs            # Reload-safe MCP proxy, thread continuity & sidebar API
│   ├── job-store.mjs         # Atomic locks, job/settings/model/quota persistence
│   ├── codex-runtime.mjs     # Official codex app-server client, binary discovery & worktrees
│   ├── rate-limits.mjs       # Quota & reset-credit normalization with privacy filtering
│   ├── workspace.mjs         # Cross-platform workspace state & path shortening
│   ├── update-check.mjs      # SemVer 2.0.0 & silent GitHub Releases check
│   ├── board-store.mjs       # Conversation-scoped concurrency-safe blackboard
│   ├── dragon-speak.mjs      # One-way Dragon-Speak (L0–L3) directives & dedup
│   └── ui/                   # index.html / app.ts / diff.ts / markdown.ts / html.ts
├── scripts/                  # job-runner.mjs / build-ui.mjs / board-mcp.mjs / wait-job.mjs / launch-mcp.sh
└── skills/codex-overseer/    # On-demand SKILL.md and Dragon-Speak reference corpus
```

</details>

## Acknowledgements & License

- Built upon and extensively redesigned from [kingrichsound/agy-whip-codex](https://github.com/kingrichsound/agy-whip-codex) (MIT License); neutral visual styling and typography inspired by [Context Meter](https://github.com/elviscjn-cjn/antigravity-context-viewer).
- Dragon-Speak rules and corpus adapted from [gpt-dragon-speak](https://github.com/2909603024qwj-spec/gpt-dragon-speak) (MIT); UI build bundles [marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify) (see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)).
- Released under the [MIT License](./LICENSE).
