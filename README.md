<div align="center">

<img src="./assets/logo.png" alt="agy-whip-codex logo" width="112" />

# agy-whip-codex（Codex 监工）

**Antigravity 做大脑，Codex 来实现。**  
面向 **Google Antigravity + OpenAI Codex** 的双引擎调度台与侧边栏监工插件。

**简体中文** · [English](./README.en.md)

[![Release](https://img.shields.io/github/v/release/ZHlo-404/agy-whip-codex?style=flat-square&color=3274f6)](https://github.com/ZHlo-404/agy-whip-codex/releases/latest)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2020-10b981?style=flat-square)](https://nodejs.org/)
[![Protocol](https://img.shields.io/badge/Protocol-Official%20codex%20app--server-10b981?style=flat-square)](https://openai.com/codex/)
[![License: MIT](https://img.shields.io/badge/License-MIT-3274f6?style=flat-square)](./LICENSE)

</div>

> [!NOTE]
> - **纯官方协议直连**：仅调用本机官方 `codex app-server --stdio`，**不抓包、不碰 Cookie/OAuth、无第三方反代**；任务记录、配置与协作黑板仅保存在本机 `${PLUGIN_DATA}`。
> - **开箱零打扰，按需一键接管**：随插件附带遵循侧边栏开关的 `rules/AGENTS.md`，初始默认引擎为 **`Antigravity`**（由当前对话直接完成，绝不误派）；在侧边栏切到 **`Codex`** 后，编码、重构、修 Bug 与单测任务将自动交由 Codex 执行，Antigravity 专注架构规划、Diff 审查与独立验收。

---

## 界面预览

<table>
  <tr>
    <th width="50%">深色模式 · 额度圆环、胶囊滑块与任务监控</th>
    <th width="50%">浅色模式 · 单行弹出模型菜单与双引擎切换</th>
  </tr>
  <tr>
    <td align="center" valign="top">
      <img src="./assets/preview-dark-overview.png" alt="深色模式：72px 额度双圆环、Antigravity 与 Codex 引擎切换、粗胶囊思考强度滑块与任务监控" width="100%" />
    </td>
    <td align="center" valign="top">
      <img src="./assets/preview-light-popover.png" alt="浅色模式：单行自定义弹出式模型菜单展开态、自定义模型 ID 与浅色主题" width="100%" />
    </td>
  </tr>
  <tr>
    <th width="50%">深色模式 · 会话级协作黑板（置顶契约与多 Agent 留言）</th>
    <th width="50%">浅色模式 · 彩色 Git Diff、文件直开与抽鞭子返工</th>
  </tr>
  <tr>
    <td align="center" valign="top">
      <img src="./assets/preview-board.png" alt="深色模式：会话级协作黑板、置顶契约与多 Agent 异步留言流" width="100%" />
    </td>
    <td align="center" valign="top">
      <img src="./assets/preview-light-diff.png" alt="浅色模式：彩色 Git Diff、文件直开胶囊、抽鞭子返工输入框与龙语开关" width="100%" />
    </td>
  </tr>
</table>

---

## 核心特性

- **Antigravity ↔ Codex 一键切换**：默认停在 `Antigravity` 当前对话原生执行（含 `NATIVE_MODE_ACTIVE` 防误派门禁）；切到 `Codex` 后自动派发非平凡编码与测试任务，极小改动与纯问答仍留在当前对话直接响应。
- **72px 仪表盘额度圆环 & 重置券展示**：直连官方 `account/rateLimits/read`，居中展示 5 小时 / 7 天周剩余百分比、已用占比、重置倒计时、账号档位（如 `PLUS`）与官方免费重置券次数；零主模型 Token 消耗，额度耗尽时先暂停询问，不盲目报错。
- **单行弹出模型菜单 & 粗胶囊思考强度滑块**：点选与滑动即刻自动保存；模型菜单自动去重且支持视口底部自动向上展开（`open-up`）与自定义模型 ID；28px 触感胶囊滑块内置档位圆点与对齐刻度。
- **默认线程延续 & `+ 新建子会话`**：同对话、同工作目录下默认自动续接最近空闲线程以保持上下文连贯；点亮工具栏 `+ 新建子会话` 即可让下一单开启全新独立线程并自动复位。
- **抗热重载独立 Runner**：每轮任务由 Double-Fork 独立进程承载，触发宿主重载不误杀在途任务，空闲时 0 常驻守护进程。
- **彩色 Git Diff、并行 Worktree & 协作黑板**：支持多角色 detached Git worktree 并行施工、共享 `原文 / MD` 渲染（`marked` + `DOMPurify`）、Diff 文件胶囊直开编辑器、会话隔离黑板与事件流 SVG 轨迹。
- **跨平台 & Remote SSH 友好**：Windows 自动跳过受限 Store 沙箱并识别 VS Code 扩展内置 `codex`；内置 `scripts/launch-mcp.sh` 助力 Linux Remote SSH 自动定位 Node ≥ 20 并继承代理环境变量。
- **单向「龙语」彩蛋（L0–L3）**：底部可选开关，默认 `L0` 关闭；开启后仅作用于监工发给 Codex 的批示区与黑板，不污染主对话、代码、注释或 Commit。

---

## 快速安装

**前置要求**：Google Antigravity · Node.js ≥ 20 · 已登录的官方 Codex CLI / Desktop（可用 `CODEX_BINARY_PATH` 指定路径）· Git

### 方式一：直接让 Antigravity 帮你装（推荐）

直接在 Antigravity 对话框发一句即可：

> 「帮我安装一下这个 Antigravity 插件：https://github.com/ZHlo-404/agy-whip-codex （优先下载最新 Release 解压到 `~/.gemini/config/plugins/agy-whip-codex`，拉不到就 git clone 后 `npm ci && npm run build:ui`）」

### 方式二：下载 Release 开箱即用包（免构建）

前往 [GitHub Releases](https://github.com/ZHlo-404/agy-whip-codex/releases/latest) 下载压缩包，直接解压到 `~/.gemini/config/plugins/`（解压后路径为 `.../plugins/agy-whip-codex/plugin.json`）：

- **Windows**：下载 `agy-whip-codex-v*.zip`，解压到 `%USERPROFILE%\.gemini\config\plugins\`
- **macOS / Linux**：
  ```bash
  mkdir -p "$HOME/.gemini/config/plugins" && tar -xzf agy-whip-codex-v*.tar.gz -C "$HOME/.gemini/config/plugins"
  ```

### 方式三：Git 源码构建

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

安装完成后在 **Customizations** 启用，或在对话中说「打开 Codex 监工面板」即可唤出侧边栏。

<details>
<summary>Linux Remote SSH（系统默认 Node 低于 v20 或需继承终端代理）配置提示</summary>

如果远端服务器 `/usr/bin/node` 版本低于 20，或非交互式 MCP 环境读不到 `~/.bashrc` 里的 `http_proxy` / `https_proxy`，可将远端插件目录下的 `mcp_config.json` 改为调用内置启动脚本：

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

`scripts/launch-mcp.sh` 会自动探测 nvm / VS Code Server / Antigravity Server / Conda 中的 Node ≥ 20，并按需继承代理环境变量。

</details>

---

## 常用口令

- 「打开 Codex 监工面板」
- 切到 **`Codex`** 后直接提需求：「重构鉴权中间件并补齐单测，完成后你审一下 git diff 并跑测试验收」
- 「让 Codex 只读 review 一下刚才的改动，找潜在 bug 和边界条件」
- 「用 `xhigh` 强度让 Codex 排查这个问题」
- 「开 worktree 并行派两个 Codex 做前后端，先在黑板置顶接口契约」

> **提示**：如不希望开启自动跟随侧边栏开关的常驻规则，仅需删除或移走插件目录下的 `rules/AGENTS.md` 即可恢复为纯口头点名按需触发模式。

---

<details>
<summary>展开查看项目结构</summary>

```text
./
├── plugin.json / mcp_config.json / package.json / THIRD_PARTY_NOTICES.md
├── assets/                   # 纯净 Logo 与脱敏预览图
├── rules/AGENTS.md           # 跟随侧边栏 Antigravity | Codex 开关的派活规则
├── src/
│   ├── server.mjs            # 热重载安全 MCP Proxy、线程延续与侧边栏接口
│   ├── job-store.mjs         # 原子锁、任务/设置/模型/额度持久化
│   ├── codex-runtime.mjs     # 官方 codex app-server 客户端、跨平台探测与 Worktree
│   ├── rate-limits.mjs       # 剩余额度、重置券归一化与隐私过滤
│   ├── workspace.mjs         # 跨平台工作区状态与路径缩写
│   ├── update-check.mjs      # SemVer 2.0.0 与 GitHub Releases 静默检查
│   ├── board-store.mjs       # 会话级并发安全协作黑板
│   ├── dragon-speak.mjs      # 单向龙语（L0–L3）裁剪与去重
│   └── ui/                   # index.html / app.ts / diff.ts / markdown.ts / html.ts
├── scripts/                  # job-runner.mjs / build-ui.mjs / board-mcp.mjs / wait-job.mjs / launch-mcp.sh
└── skills/codex-overseer/    # 按需加载的 SKILL.md 与龙语参考语料
```

</details>

## 致谢与 License

- 本项目基于 [kingrichsound/agy-whip-codex](https://github.com/kingrichsound/agy-whip-codex)（MIT License）重构与增强；界面中性主题与视觉细节灵感参考 [Context Meter](https://github.com/elviscjn-cjn/antigravity-context-viewer)。
- 龙语规则与语料改编自 [gpt-dragon-speak](https://github.com/2909603024qwj-spec/gpt-dragon-speak)（MIT）；UI 构建期使用 [marked](https://github.com/markedjs/marked) 与 [DOMPurify](https://github.com/cure53/DOMPurify)（详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)）。
- 基于 [MIT License](./LICENSE) 开源。
