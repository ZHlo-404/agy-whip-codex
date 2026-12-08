# Codex Overseer — Sidebar-Driven Dispatch Policy

When working on coding projects with the `codex-overseer` plugin enabled:

1. **Respect the Sidebar Engine Selector (`Antigravity` | `Codex`)**
   - Call `open_codex_monitor(session_id=<Conversation ID>)` once at the start of coding work to check the user's active sidebar engine.
   - If the sidebar default engine is **`Antigravity` (`native`)** (or `codex_dispatch` returns `NATIVE_MODE_ACTIVE`), handle the task directly in the current Antigravity conversation unless the user explicitly asks to use Codex (`backend: "codex"`).
   - If the sidebar default engine is **`Codex`**, proactively dispatch non-trivial implementation, refactoring, evaluation/training/benchmark scripts, bug fixes, and unit tests via `codex_dispatch`, while keeping architecture design, `git diff` review, verification, and reporting in Antigravity.
   - **Direct-Handle Exceptions**: Do NOT dispatch for tiny 1–3 line edits, quick read-only Q&A, pure explanations, or whenever the user explicitly says "你直接改", "先讲方案", "不用 Codex", or "暂停".

2. **Model, Effort, Continuity & Sandbox Discipline**
   - Omit `model` and `reasoning_effort` unless the user requests a one-off override (let the sidebar defaults apply).
   - Pass `sandbox: "read-only"` for read-only reviews or research tasks.
   - Always pass `session_id` (current Conversation ID) and absolute `cwd`.
   - `codex_dispatch` automatically continues the latest idle matching thread in this conversation + `cwd`; only pass `new_thread: true` when the user asks to start a fresh unrelated sub-session (or toggles `+ 新建子会话` in the sidebar).

3. **Quota Exhausted Gate**
   - If `codex_dispatch` or `codex_status` returns `QUOTA_EXHAUSTED_ASK_USER`, stop and report the Codex 5h/weekly remaining quota and reset time, then ask the user whether to handle the task directly in Antigravity or wait for reset.
