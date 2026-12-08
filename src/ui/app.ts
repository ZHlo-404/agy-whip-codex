import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import { z } from "zod";
import { DIFF_TRUNCATION_PREFIX, fileStatusClass, LIVE_DIFF_HEADER, renderDiff } from "./diff.ts";
import { escapeHtml } from "./html.ts";
import { setRichText } from "./markdown.ts";

declare const __APP_VERSION__: string;

type DragonSpeakLevel = "L0" | "L1" | "L2" | "L3";
type EngineBackend = "native" | "codex";

interface Settings {
  backend?: EngineBackend;
  model: string;
  reasoningEffort: string;
  sandbox: string;
  approvalPolicy: string;
  maxWaitSeconds: number;
  dragonSpeakLevel: DragonSpeakLevel;
  renderMarkdown: boolean;
  revision?: number;
}

type DragonSpeakSettings = Pick<Settings, "dragonSpeakLevel" | "revision">;

interface DragonContextAck {
  stale: boolean;
  level: DragonSpeakLevel;
  revision: number;
  contextText?: string;
}

interface ModelPreset {
  id: string;
  displayName: string;
  efforts: string[];
}

interface JobEvent {
  ts: string;
  type: string;
  text: string;
}

interface JobPrompt {
  whipCount: number;
  text: string;
  ts: string;
}

interface ChangedFile {
  status: string;
  path: string;
  fileUri?: string;
}

type JobStatus = "running" | "completed" | "failed" | "aborted";

interface JobResponse extends JobPrompt {
  status?: JobStatus;
  error?: string;
}

interface RenderedTurns {
  turns: JobResponse[];
  markdown: boolean;
}

interface JobWorkspace {
  kind: "direct" | "preparing" | "worktree" | "cleaned" | "unavailable";
  label?: string;
  shortPath?: string;
  copyPath?: string;
}

interface JobSummary {
  jobId: string;
  sessionId?: string;
  agentName: string;
  worktreePath?: string;
  workspace?: JobWorkspace;
  canDelete?: boolean;
  threadId?: string;
  title: string;
  cwd?: string;
  status: JobStatus;
  backend?: EngineBackend;
  quotaExhausted?: boolean;
  whipCount: number;
  model: string;
  reasoningEffort: string;
  sandbox: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  error?: string;
  eventCount: number;
  lastEventText?: string;
}

interface JobDetail extends JobSummary {
  events: JobEvent[];
  prompts?: JobPrompt[];
  responses?: JobResponse[];
  diffStat?: string;
  diffText?: string;
  changedFiles?: ChangedFile[];
  isLiveWorktreeDiff?: boolean;
}

type BoardMessageType = "note" | "contract" | "question" | "blocker" | "handoff" | "review";

interface BoardData {
  sessionId: string;
  seq: number;
  pins: Array<{ key: string; title: string; content: string; updatedBy: string }>;
  messages: Array<{ id: string; from: string; to: string; type: BoardMessageType; body: string; ts: string }>;
}

interface SessionSummary {
  sessionId: string;
  label: string;
  jobCount: number;
  pinCount: number;
  messageCount: number;
}

interface QuotaWindow {
  remainingPercent: number;
  usedPercent?: number;
  windowDurationMins?: number | null;
  resetsAt?: number | null;
  resetPassed: boolean;
}

interface UpdateView {
  status: "unknown" | "disabled" | "update_available" | "ahead" | "up_to_date";
  latestVersion: string | null;
  availableUpdate: { version: string; releaseUrl: string } | null;
}

interface Snapshot {
  version?: string;
  quota?: {
    status: "unknown" | "available" | "stale" | "unsupported";
    primary?: QuotaWindow | null;
    secondary?: QuotaWindow | null;
    planType?: string | null;
    resetCreditsCount?: number | null;
    updatedAtMs?: number | null;
  };
  update?: UpdateView;
  engine: {
    state: "idle" | "starting" | "ready" | "error";
    pid?: number;
    userAgent?: string;
    runningJobs: number;
    lastError?: string;
  };
  activeSessionId?: string;
  nextDispatchNewThread?: boolean;
  scope?: "session" | "all";
  counts?: {
    session: number;
    all: number;
  };
  models?: ModelPreset[];
  settings: Settings;
  dragonSpeakContextText?: string;
  jobs: JobSummary[];
  sessions: SessionSummary[];
  selectedJob?: JobDetail | null;
  board: BoardData | null;
  boardAgentNames: string[];
}

const DEFAULT_EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"];
const CUSTOM_MODEL_SENTINEL = "__custom__";
const ALL_EFFORTS = ["none", "persistent", "minimal", ...DEFAULT_EFFORTS];
const ALLOWED_STATUS_CLASS = new Set<JobStatus>(["running", "completed", "failed", "aborted"]);
const BOARD_TYPES = new Set<BoardMessageType>(["note", "contract", "question", "blocker", "handoff", "review"]);
const UNBOUND_JOBS_NOTICE = "当前面板尚未绑定到具体会话。可在上方下拉框选择会话，或在对话中派发新任务后自动绑定。";
const UNBOUND_BOARD_NOTICE = "可在上方下拉框选择会话，查看或留言到该会话的独立黑板。也可在对话中让代理派发任务或刷新监工来绑定。";

const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
const app = new App({ name: "codex-overseer-monitor", version: APP_VERSION }, {});

let currentHostTheme: "light" | "dark" | null = null;
const appliedHostStyleKeys = new Set<string>();

function clearHostStyleVariables() {
  for (const key of appliedHostStyleKeys) {
    document.documentElement.style.removeProperty(key);
  }
  appliedHostStyleKeys.clear();
}

function applyHostTheme(ctx?: {
  theme?: "light" | "dark";
  styles?: { variables?: Record<string, string | undefined> };
} | null) {
  const nextTheme = ctx?.theme === "light" || ctx?.theme === "dark" ? ctx.theme : null;
  if (nextTheme) {
    if (nextTheme !== currentHostTheme) {
      clearHostStyleVariables();
    }
    currentHostTheme = nextTheme;
    applyDocumentTheme(nextTheme);
  }
  const vars = ctx?.styles?.variables;
  if (vars && typeof vars === "object") {
    applyHostStyleVariables(vars as Parameters<typeof applyHostStyleVariables>[0]);
    for (const [key, value] of Object.entries(vars)) {
      if (value !== undefined) appliedHostStyleKeys.add(key);
    }
  }
}

let currentSnapshot: Snapshot | null = null;
let boundSessionId: string | null = null;
let hostSessionId: string | null = null;
let hostSessionChangeCount = 0;
let requestedSessionId: string | null = null;
let sessionDirectory: SessionSummary[] = [];
let renderedSessionOptions = "";
let viewScope: "session" | "all" = "session";
let selectedJobId: string | null = null;
let renderedJobId: string | null = null;
let renderedJobWhipCount: number | null = null;
let renderedWorkspace: JobWorkspace | undefined;
type DetailTab = "events" | "response" | "diff" | "prompts";
let activeTab: DetailTab = "events";
let renderedPrompts: RenderedTurns | null = null;
let renderedResponses: RenderedTurns | null = null;
let renderedDiff: { prefix: string; text?: string; stat?: string } | null = null;
let renderedBoardSignature: string | null = null;
let promptScrollTop = 0;
let responseScrollTop = 0;
let diffScrollTop = 0;
let diffScrollLeft = 0;
let codexCustomMode = false;
let togglingNewThread = false;
let settingsCollapsed = false;
let settingsRevision = 0;
let savedRevision = 0;
let settingsSaveQueue: Promise<void> = Promise.resolve();
let confirmedSettingsRevision = -1;
let confirmedMarkdownRevision = -1;
let confirmedMarkdown = true;
let markdownMutationInFlight: boolean | null = null;
let dragonMutationInFlight: DragonSpeakLevel | null = null;
let attachedPillLevel: DragonSpeakLevel | null = null;
let viewSeq = 0;
let fetchingSeq = 0;
let scopePending = true;
let pendingMutations = 0;
let pendingDetailRefresh = false;
let clearingHistory = false;
let pollTimer: number | null = null;
let canSendMessage = false;
let canUpdateModelContext = false;
let initialized = false;
let activeView: "jobs" | "board" = "jobs";
let boardMutation: symbol | null = null;
const whipDraftByJob = new Map<string, string>();
const buttonMarkup = new WeakMap<HTMLElement, string>();

let modelPresets: ModelPreset[] = [
  { id: "gpt-6.2-sol", displayName: "GPT-6.2-Sol", efforts: DEFAULT_EFFORTS },
  { id: "gpt-6.2-astra", displayName: "GPT-6.2-Astra", efforts: DEFAULT_EFFORTS },
  { id: "gpt-6.1-sol", displayName: "GPT-6.1-Sol", efforts: DEFAULT_EFFORTS },
  { id: "gpt-5.6-sol", displayName: "GPT-5.6-Sol", efforts: DEFAULT_EFFORTS },
];

const el = {
  engineDot: document.getElementById("engine-dot")!,
  engineText: document.getElementById("engine-text")!,
  engineError: document.getElementById("engine-error")!,
  btnRefresh: document.getElementById("btn-refresh") as HTMLButtonElement,
  btnEngine: document.getElementById("btn-engine") as HTMLButtonElement,
  quotaStatus: document.getElementById("quota-status")!,
  quotaSource: document.getElementById("quota-source")!,
  quotaUpdated: document.getElementById("quota-updated")!,
  kpiOverview: document.getElementById("kpi-overview")!,
  quotaStrip: document.getElementById("quota-strip") as HTMLButtonElement,
  versionText: document.getElementById("version-text")!,
  btnUpdateOpen: document.getElementById("btn-update-open") as HTMLButtonElement,
  btnUpdateDismiss: document.getElementById("btn-update-dismiss") as HTMLButtonElement,
  updateLink: document.getElementById("update-link") as HTMLInputElement,
  viewJobs: document.getElementById("view-jobs") as HTMLButtonElement,
  viewBoard: document.getElementById("view-board") as HTMLButtonElement,
  sessionSelect: document.getElementById("session-select") as HTMLSelectElement,
  jobsView: document.getElementById("jobs-view")!,
  boardView: document.getElementById("board-view")!,
  boardUnbound: document.getElementById("board-unbound")!,
  boardBound: document.getElementById("board-bound")!,
  boardPins: document.getElementById("board-pins")!,
  boardPinsHeading: document.getElementById("board-pins-heading")!,
  boardMessages: document.getElementById("board-messages")!,
  boardComposer: document.getElementById("board-composer") as HTMLFormElement,
  boardBody: document.getElementById("board-body") as HTMLTextAreaElement,
  boardTarget: document.getElementById("board-target") as HTMLSelectElement,
  boardType: document.getElementById("board-type") as HTMLSelectElement,
  boardClear: document.getElementById("btn-board-clear") as HTMLButtonElement,
  boardConfirmRow: document.getElementById("board-confirm")!,
  boardCancel: document.getElementById("btn-board-cancel") as HTMLButtonElement,
  boardConfirm: document.getElementById("btn-board-confirm") as HTMLButtonElement,
  boardToast: document.getElementById("board-toast")!,
  markdownStatus: document.getElementById("markdown-status")!,
  settingsToggle: document.getElementById("settings-toggle") as HTMLButtonElement,
  settingsSummary: document.getElementById("settings-summary")!,
  settingsBody: document.getElementById("settings-body")!,
  nativeHint: document.getElementById("native-hint")!,
  codexModelSelect: document.getElementById("codex-model-select") as HTMLSelectElement,
  codexEffortSlider: document.getElementById("codex-effort-slider") as HTMLInputElement,
  codexEffortValue: document.getElementById("codex-effort-value")!,
  codexEffortTicks: document.getElementById("codex-effort-ticks")!,
  codexCustomModelRow: document.getElementById("codex-custom-model-row")!,
  backendSeg: document.getElementById("backend-seg")!,
  inputModel: document.getElementById("input-model") as HTMLInputElement,
  modelChips: document.getElementById("model-chips")!,
  effortSeg: document.getElementById("effort-seg")!,
  sandboxSeg: document.getElementById("sandbox-seg")!,
  btnSaveSettings: document.getElementById("btn-save-settings") as HTMLButtonElement,
  saveToast: document.getElementById("save-toast")!,
  dragonSeg: document.getElementById("dragon-seg")!,
  dragonStatus: document.getElementById("dragon-status")!,
  btnNewThread: document.getElementById("btn-new-thread") as HTMLButtonElement,
  scopePills: document.getElementById("scope-pills")!,
  btnClearHistory: document.getElementById("btn-clear-history") as HTMLButtonElement,
  jobsList: document.getElementById("jobs-list")!,
  detailCard: document.getElementById("detail-card")!,
  detailTitle: document.getElementById("detail-title")!,
  detailMeta: document.getElementById("detail-meta")!,
  detailWorkspace: document.getElementById("detail-workspace") as HTMLButtonElement,
  workspaceMode: document.getElementById("workspace-mode")!,
  workspacePath: document.getElementById("workspace-path")!,
  detailThread: document.getElementById("detail-thread")!,
  btnRefreshDiff: document.getElementById("btn-refresh-diff") as HTMLButtonElement,
  detailMarkdown: document.getElementById("detail-markdown")!,
  tabEvents: document.getElementById("tab-events")!,
  btnTabResponse: document.getElementById("btn-tab-response") as HTMLButtonElement,
  tabResponse: document.getElementById("tab-response")!,
  tabPrompts: document.getElementById("tab-prompts")!,
  tabDiff: document.getElementById("tab-diff")!,
  diffFiles: document.getElementById("diff-files")!,
  diffNotice: document.getElementById("diff-notice")!,
  diffContent: document.getElementById("diff-content")!,
  btnAbortJob: document.getElementById("btn-abort-job") as HTMLButtonElement,
  btnDeleteJob: document.getElementById("btn-delete-job") as HTMLButtonElement,
  whipBox: document.getElementById("whip-box")!,
  whipNote: document.getElementById("whip-note") as HTMLTextAreaElement,
  whipToast: document.getElementById("whip-toast")!,
  btnSendWhip: document.getElementById("btn-send-whip") as HTMLButtonElement,
};

let draftSettings: Settings = {
  backend: "native",
  model: "gpt-6.2-sol",
  reasoningEffort: "high",
  sandbox: "workspace-write",
  approvalPolicy: "never",
  maxWaitSeconds: 25,
  dragonSpeakLevel: "L0",
  renderMarkdown: true,
};
const dragonButtons = el.dragonSeg.querySelectorAll<HTMLButtonElement>("button");
const markdownButtons = document.querySelectorAll<HTMLButtonElement>("button[data-markdown]");

function isSettingsDirty(): boolean {
  return settingsRevision !== savedRevision;
}

function fmtDuration(startIso: string, endIso?: string): string {
  const s = Date.parse(startIso);
  const e = endIso ? Date.parse(endIso) : Date.now();
  if (Number.isNaN(s) || Number.isNaN(e)) return "";
  const sec = Math.max(0, Math.round((e - s) / 1000));
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m${sec % 60}s`;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toTimeString().slice(0, 8);
}

function safeStatus(status: string): JobStatus {
  return ALLOWED_STATUS_CLASS.has(status as JobStatus) ? (status as JobStatus) : "failed";
}

function statusLabel(status: JobStatus): string {
  switch (status) {
    case "running":
      return "施工中";
    case "completed":
      return "已完成";
    case "failed":
      return "失败";
    case "aborted":
      return "已中止";
  }
}

function showToast(node: HTMLElement, msg: string, isErr = false) {
  node.textContent = msg;
  node.classList.toggle("err", isErr);
  if (msg) {
    window.setTimeout(() => {
      if (node.textContent === msg) node.textContent = "";
    }, 3200);
  }
}

function setDraftModel(model: string) {
  draftSettings.model = model;
  const supported = modelPresets.find((m) => m.id === model)?.efforts;
  if (supported?.length && !supported.includes(draftSettings.reasoningEffort)) {
    draftSettings.reasoningEffort = supported.includes("high") ? "high" : supported[0];
  }
}

function setButtonList(node: HTMLElement, html: string, key: string): boolean {
  if (buttonMarkup.get(node) === html) return false;
  const focused = document.activeElement;
  const focusKey = focused && node.contains(focused) ? focused.getAttribute(key) : null;
  node.innerHTML = html;
  buttonMarkup.set(node, html);
  if (focusKey !== null) {
    Array.from(node.querySelectorAll<HTMLButtonElement>(`button[${key}]`))
      .find((button) => button.getAttribute(key) === focusKey)?.focus({ preventScroll: true });
  }
  return true;
}

function getCodexEfforts(): string[] {
  const known = modelPresets.find((m) => m.id === draftSettings.model)?.efforts;
  if (known?.length) return known;
  return DEFAULT_EFFORTS.includes(draftSettings.reasoningEffort)
    ? DEFAULT_EFFORTS
    : [...DEFAULT_EFFORTS, draftSettings.reasoningEffort];
}

interface ModelMenuOption { id: string; title: string; subtitle: string; }
interface ModelMenu {
  root: HTMLElement;
  trigger: HTMLButtonElement;
  menu: HTMLElement;
  title: HTMLElement;
  subtitle: HTMLElement;
  select: HTMLSelectElement;
  signature: string;
}

const codexModelMenu: ModelMenu = {
  root: document.getElementById("codex-model-popover")!,
  trigger: document.getElementById("codex-model-trigger") as HTMLButtonElement,
  menu: document.getElementById("codex-model-menu")!,
  title: document.getElementById("codex-model-title")!,
  subtitle: document.getElementById("codex-model-subtitle")!,
  select: el.codexModelSelect,
  signature: "",
};
let openModelMenu: ModelMenu | null = null;

function closeModelMenu(restoreFocus = false) {
  const state = openModelMenu;
  if (!state) return;
  openModelMenu = null;
  state.root.dataset.open = "false";
  state.trigger.setAttribute("aria-expanded", "false");
  if (restoreFocus) state.trigger.focus({ preventScroll: true });
  state.menu.inert = true;
  state.menu.setAttribute("aria-hidden", "true");
}

function focusModelOption(state: ModelMenu, index: number) {
  const options = Array.from(state.menu.querySelectorAll<HTMLButtonElement>("[role=option]"));
  const option = options[(index + options.length) % options.length];
  option?.focus({ preventScroll: true });
  option?.scrollIntoView({ block: "nearest" });
}

function positionModelPopover(state: ModelMenu) {
  const bounds = state.trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const bottom = top + (viewport?.height ?? window.innerHeight);
  const below = Math.max(0, bottom - bounds.bottom - 14);
  const above = Math.max(0, bounds.top - top - 14);
  const desired = Math.min(260, state.menu.scrollHeight);
  const openUp = below < desired && above > below;
  state.root.classList.toggle("open-up", openUp);
  state.root.style.setProperty("--menu-room", `${Math.min(260, openUp ? above : below)}px`);
}

function openModelPopover(state: ModelMenu, last = false) {
  closeModelMenu();
  openModelMenu = state;
  state.root.dataset.open = "true";
  state.trigger.setAttribute("aria-expanded", "true");
  state.menu.inert = false;
  state.menu.setAttribute("aria-hidden", "false");
  positionModelPopover(state);
  const options = Array.from(state.menu.querySelectorAll<HTMLButtonElement>("[role=option]"));
  const selected = options.findIndex((option) => option.getAttribute("aria-selected") === "true");
  focusModelOption(state, last ? options.length - 1 : Math.max(0, selected));
}
window.addEventListener("resize", () => { if (openModelMenu) positionModelPopover(openModelMenu); });
window.addEventListener("scroll", () => { if (openModelMenu) positionModelPopover(openModelMenu); }, true);
window.visualViewport?.addEventListener("resize", () => { if (openModelMenu) positionModelPopover(openModelMenu); });

{
  const state = codexModelMenu;
  state.trigger.addEventListener("click", () => {
    if (openModelMenu === state) closeModelMenu(true);
    else openModelPopover(state);
  });
  state.trigger.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    openModelPopover(state, event.key === "ArrowUp");
  });
  state.menu.addEventListener("click", (event) => {
    const option = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-model-id]");
    if (!option) return;
    closeModelMenu(true);
    state.select.value = option.dataset.modelId!;
    state.select.dispatchEvent(new Event("change"));
  });
  state.menu.addEventListener("keydown", (event) => {
    const options = Array.from(state.menu.querySelectorAll<HTMLButtonElement>("[role=option]"));
    const index = options.findIndex((option) => option === document.activeElement);
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      focusModelOption(state, event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : index + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      options[index]?.click();
    } else if (event.key === "Tab") {
      closeModelMenu(true);
    }
  });
}
document.addEventListener("pointerdown", (event) => {
  if (openModelMenu && !openModelMenu.root.contains(event.target as Node)) closeModelMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && openModelMenu) {
    event.preventDefault();
    closeModelMenu(true);
  }
});
document.addEventListener("focusin", (event) => {
  if (openModelMenu && !openModelMenu.root.contains(event.target as Node)) closeModelMenu();
});

function renderModelMenu(state: ModelMenu, presets: ModelMenuOption[], current: string, custom: boolean) {
  const options = [...presets, { id: CUSTOM_MODEL_SENTINEL, title: "自定义模型 ID…", subtitle: "" }];
  const signature = JSON.stringify(options);
  if (state.signature !== signature) {
    state.select.replaceChildren(...options.map((option) => new Option(option.title, option.id)));
    const markup = options.map((option) => {
      const isCustom = option.id === CUSTOM_MODEL_SENTINEL;
      return `<button type="button" role="option" tabindex="-1" aria-selected="false" class="model-option${isCustom ? " custom-option" : ""}" data-model-id="${escapeHtml(option.id)}">
        ${isCustom ? '<svg class="model-custom-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke-linecap="round"/></svg>' : ""}
        <span class="model-copy"><span class="model-title">${escapeHtml(option.title)}</span>${option.subtitle ? `<span class="model-subtitle" title="${escapeHtml(option.subtitle)}">${escapeHtml(option.subtitle)}</span>` : ""}</span>
        <svg class="model-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m3.5 8 3 3 6-6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>`;
    }).join("");
    setButtonList(state.menu, markup, "data-model-id");
    state.signature = signature;
  }
  state.select.value = custom ? CUSTOM_MODEL_SENTINEL : current;
  state.menu.querySelectorAll<HTMLButtonElement>("[role=option]").forEach((option) => {
    option.setAttribute("aria-selected", String(option.dataset.modelId === state.select.value));
  });
  const selected = presets.find((option) => option.id === current);
  const title = custom ? current || "输入模型 ID" : selected?.title ?? current;
  const subtitle = custom ? "自定义" : selected?.subtitle ?? "";
  if (state.title.textContent !== title) state.title.textContent = title;
  if (state.subtitle.textContent !== subtitle) state.subtitle.textContent = subtitle;
  state.subtitle.hidden = !subtitle;
  state.trigger.title = subtitle ? `${title}\n${subtitle}` : title;
  if (openModelMenu === state) positionModelPopover(state);
}

function renderEffortSlider(
  slider: HTMLInputElement,
  valueEl: HTMLElement,
  ticksEl: HTMLElement,
  efforts: string[],
  current: string,
  onPick: (effort: string) => void,
) {
  const maxIdx = Math.max(0, efforts.length - 1);
  const idx = Math.max(0, efforts.indexOf(current));
  const activeEffort = efforts[idx] ?? efforts[0] ?? current;
  slider.min = "0";
  slider.max = String(maxIdx);
  slider.step = "1";
  slider.value = String(idx);
  const wrap = slider.closest<HTMLElement>(".slider-wrap")!;
  const dots = wrap.querySelector<HTMLElement>(".effort-dots")!;
  wrap.style.setProperty("--slider-ratio", String(maxIdx > 0 ? idx / maxIdx : 0));
  wrap.style.setProperty("--tick-count", String(Math.max(1, efforts.length)));
  wrap.style.setProperty("--tick-spans", String(Math.max(1, maxIdx)));
  wrap.style.setProperty("--tick-font", efforts.length >= 5 ? "clamp(6px, 4.4cqi, 9.5px)" : "9.5px");
  slider.setAttribute("aria-valuetext", activeEffort);
  slider.disabled = efforts.length < 2;
  const effortLabels: Record<string, string> = { low: "低", medium: "中", high: "高", xhigh: "极高", max: "最高", ultra: "极限" };
  const label = effortLabels[activeEffort];
  const valueMarkup = `<span class="effort-zh">${escapeHtml(label ?? activeEffort)}</span>${label ? ` <span class="effort-en">${escapeHtml(activeEffort)}</span>` : ""}`;
  if (valueEl.innerHTML !== valueMarkup) valueEl.innerHTML = valueMarkup;
  valueEl.dataset.level = activeEffort;
  const ticksHtml = efforts
    .map((ef, i) => `<button type="button" data-effort-idx="${i}" title="${escapeHtml(ef)}" aria-label="${escapeHtml(ef)}">${escapeHtml(ef === "medium" && efforts.length >= 5 ? "med" : ef)}</button>`)
    .join("");
  if (setButtonList(ticksEl, ticksHtml, "data-effort-idx")) {
    ticksEl.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const picked = efforts[Number(btn.dataset.effortIdx)];
        if (picked) onPick(picked);
      });
    });
  }
  ticksEl.querySelectorAll<HTMLButtonElement>("button").forEach((button, i) => {
    button.classList.toggle("active", i === idx);
    button.setAttribute("aria-pressed", String(i === idx));
  });
  const dotsHtml = efforts.map((_, i) => `<span class="effort-dot" style="--dot-ratio: ${maxIdx > 0 ? i / maxIdx : 0}"></span>`).join("");
  if (dots.dataset.signature !== dotsHtml) {
    dots.innerHTML = dotsHtml;
    dots.dataset.signature = dotsHtml;
  }
  dots.querySelectorAll<HTMLElement>(".effort-dot").forEach((dot, i) => {
    dot.classList.toggle("passed", i <= idx);
    dot.classList.toggle("active", i === idx);
  });
}

function renderEffortButtons() {
  const efforts = getCodexEfforts();
  renderEffortSlider(
    el.codexEffortSlider,
    el.codexEffortValue,
    el.codexEffortTicks,
    efforts,
    draftSettings.reasoningEffort,
    (picked) => {
      draftSettings.reasoningEffort = picked;
      settingsRevision += 1;
      void persistSettingsNow();
    },
  );

}

function renderModelChips() {
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  const inPresets = modelPresets.some((m) => m.id === draftSettings.model);
  const showCustom = codexCustomMode || !inPresets;
  renderModelMenu(codexModelMenu, modelPresets.map((model) => ({
    id: model.id,
    title: model.displayName || model.id,
    subtitle: model.displayName && norm(model.displayName) !== norm(model.id) ? model.id : "",
  })), draftSettings.model, showCustom);
  el.codexCustomModelRow.hidden = !showCustom;
}

function syncSettingsUi() {
  renderKpis(currentSnapshot);
  if (document.activeElement !== el.inputModel) {
    el.inputModel.value = draftSettings.model;
  }
  const backend = draftSettings.backend ?? "native";
  if (openModelMenu && backend === "native") closeModelMenu();
  const summary = backend === "native" ? "Antigravity · 直接执行"
    : `Codex · ${draftSettings.model} · ${draftSettings.reasoningEffort}`;
  el.settingsSummary.textContent = el.settingsSummary.title = summary;
  el.settingsBody.dataset.backend = backend;
  el.nativeHint.hidden = backend !== "native";
  el.settingsBody.querySelectorAll<HTMLElement>(".codex-fields").forEach((node) => { node.hidden = backend !== "codex"; });
  el.settingsBody.querySelectorAll<HTMLElement>(".sandbox-field").forEach((node) => { node.hidden = backend === "native"; });
  renderModelChips();
  renderEffortButtons();
  const customVisible = backend === "codex" && !el.codexCustomModelRow.hidden;
  el.btnSaveSettings.hidden = !customVisible;
  el.backendSeg.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
    const active = b.dataset.backend === backend;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", String(active));
  });
  el.sandboxSeg.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
    const active = b.dataset.sandbox === draftSettings.sandbox;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", String(active));
  });
}

function parseDragonSpeakLevel(value: unknown): DragonSpeakLevel {
  return value === "L0" || value === "L1" || value === "L2" || value === "L3" ? value : "L0";
}

function applyDragonSpeakSettings(settings: DragonSpeakSettings) {
  const revision = settings.revision ?? 0;
  if (revision >= confirmedSettingsRevision) {
    confirmedSettingsRevision = revision;
    draftSettings.dragonSpeakLevel = parseDragonSpeakLevel(settings.dragonSpeakLevel);
  }
}

function syncDragonSpeakUi() {
  const level = dragonMutationInFlight ?? draftSettings.dragonSpeakLevel;
  for (const button of dragonButtons) {
    const active = button.dataset.dragonLevel === level;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.setAttribute("aria-disabled", String(dragonMutationInFlight !== null));
  }
}

function markdownEnabled(): boolean {
  return markdownMutationInFlight ?? confirmedMarkdown;
}

function applyMarkdownSettings(settings: Settings) {
  const revision = settings.revision ?? 0;
  if (revision >= confirmedMarkdownRevision) {
    confirmedMarkdownRevision = revision;
    confirmedMarkdown = settings.renderMarkdown !== false;
  }
}

function syncMarkdownUi() {
  const markdown = markdownEnabled();
  for (const button of markdownButtons) {
    const active = (button.dataset.markdown === "true") === markdown;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.setAttribute("aria-disabled", String(markdownMutationInFlight !== null));
  }
}

function refreshMarkdownDisplay() {
  syncMarkdownUi();
  renderBoard(currentSnapshot);
  if (renderedPrompts) renderTurnList("prompts", renderedPrompts.turns);
  if (renderedResponses) renderTurnList("response", renderedResponses.turns);
}

function updateSessionPickerVisibility() {
  // Hide the top conversation-filter dropdown during normal bound current-session view;
  // show it only when browsing All History or when the panel is unbound.
  const shouldShow = viewScope === "all" || !boundSessionId;
  el.sessionSelect.hidden = !shouldShow;
}

function updateNewThreadButton(snap?: Snapshot | null) {
  const armed = Boolean(snap?.nextDispatchNewThread);
  el.btnNewThread.hidden = !boundSessionId || viewScope !== "session";
  el.btnNewThread.disabled = togglingNewThread || !boundSessionId;
  el.btnNewThread.classList.toggle("armed", armed);
  el.btnNewThread.setAttribute("aria-pressed", String(armed));
  el.btnNewThread.textContent = armed ? "✓ 下单新建线程" : "+ 新建子会话";
}

function updateScopeUi(counts?: { session: number; all: number }) {
  el.scopePills.querySelectorAll<HTMLButtonElement>(".scope-btn").forEach((btn) => {
    const sc = btn.dataset.scope as "session" | "all";
    const active = sc === viewScope;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
    if (sc === "session") {
      btn.textContent = !boundSessionId ? "当前会话 (未绑定)" : counts ? `当前会话 (${counts.session})` : "当前会话";
    } else {
      btn.textContent = counts ? `全部历史 (${counts.all})` : "全部历史";
    }
  });
  updateSessionPickerVisibility();
  updateNewThreadButton(currentSnapshot);
}

function renderSessionPicker() {
  const options = sessionDirectory.map(({ sessionId, label, jobCount, pinCount, messageCount }) => ({
    id: sessionId,
    text: `${label} · ${jobCount}任务 / ${pinCount + messageCount}黑板`,
  }));
  if (!boundSessionId) {
    options.unshift({ id: "", text: "选择历史会话（未绑定）..." });
  } else if (!options.some(({ id }) => id === boundSessionId)) {
    options.unshift({ id: boundSessionId, text: boundSessionId.slice(0, 12) });
  }
  const signature = JSON.stringify(options);
  if (renderedSessionOptions !== signature) {
    el.sessionSelect.replaceChildren(...options.map(({ id, text }) => {
      const option = new Option(text, id);
      option.disabled = id === "";
      return option;
    }));
    renderedSessionOptions = signature;
  }
  el.sessionSelect.value = boundSessionId ?? "";
  updateSessionPickerVisibility();
}

function scopeArgs(): Record<string, string> {
  return {
    scope: viewScope,
    ...(boundSessionId ? { session_id: boundSessionId } : {}),
  };
}

function jobActionArgs(jobId: string): Record<string, string> {
  const unscopedHistoryJob = viewScope === "all" && !currentSnapshot?.selectedJob?.sessionId;
  return unscopedHistoryJob ? { scope: "all", job_id: jobId } : { ...scopeArgs(), job_id: jobId };
}

function updateClearHistoryButton() {
  el.btnClearHistory.disabled = clearingHistory || scopePending ||
    !currentSnapshot?.jobs.some((j) =>
      j.canDelete ?? (j.status !== "running" && !j.worktreePath && j.workspace?.kind !== "worktree")
    );
}

function switchView(view: "jobs" | "board") {
  const switchedView = view !== activeView;
  if (switchedView && activeView === "jobs" && renderedJobId) {
    if (activeTab === "response") responseScrollTop = el.tabResponse.scrollTop;
    if (activeTab === "prompts") promptScrollTop = el.tabPrompts.scrollTop;
    if (activeTab === "diff") {
      diffScrollTop = el.diffContent.scrollTop;
      diffScrollLeft = el.diffContent.scrollLeft;
    }
  }
  activeView = view;
  el.jobsView.hidden = view !== "jobs";
  el.boardView.hidden = view !== "board";
  if (switchedView && view === "jobs") {
    if (activeTab === "response") el.tabResponse.scrollTop = responseScrollTop;
    if (activeTab === "prompts") el.tabPrompts.scrollTop = promptScrollTop;
    if (activeTab === "diff") el.diffContent.scrollTo(diffScrollLeft, diffScrollTop);
  }
  for (const [button, active] of [[el.viewJobs, view === "jobs"], [el.viewBoard, view === "board"]] as const) {
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  const needsSnapshot = view === "board"
    ? Boolean(boundSessionId)
    : switchedView && (activeTab === "prompts" || activeTab === "response");
  if (needsSnapshot && initialized) {
    if (!pendingMutations) {
      void fetchSnapshot(false);
    } else if (view === "jobs") {
      pendingDetailRefresh = true;
    }
  }
}

function renderBoard(snap: Snapshot | null) {
  const board = boundSessionId && snap?.board?.sessionId === boundSessionId ? snap.board : null;
  el.viewBoard.textContent = board ? `协作黑板 (${board.messages.length})` : "协作黑板";
  el.boardUnbound.hidden = Boolean(board);
  el.boardBound.hidden = !board;
  if (!board) {
    el.boardUnbound.textContent = boundSessionId
      ? "正在加载当前会话的黑板…"
      : UNBOUND_BOARD_NOTICE;
    return;
  }

  const targets = [...new Set(["all", "overseer", ...(snap?.boardAgentNames ?? [])])];
  const selectedTarget = el.boardTarget.value;
  if (selectedTarget && !targets.includes(selectedTarget) && document.activeElement === el.boardTarget) {
    targets.push(selectedTarget);
  }
  const options = targets.map((target) => `<option value="${escapeHtml(target)}">@${escapeHtml(target)}</option>`).join("");
  if (buttonMarkup.get(el.boardTarget) !== options) {
    el.boardTarget.innerHTML = options;
    el.boardTarget.value = targets.includes(selectedTarget) ? selectedTarget : "all";
    buttonMarkup.set(el.boardTarget, options);
  }

  const markdown = markdownEnabled();
  const signature = JSON.stringify([board.sessionId, markdown, board.pins, board.messages]);
  if (signature === renderedBoardSignature) return;
  renderedBoardSignature = signature;

  const focusedUnpin = el.boardPins.contains(document.activeElement);
  setButtonList(el.boardPins, board.pins.map((pin) => `
    <article class="board-entry">
      <div class="board-entry-head">
        <strong>${escapeHtml(pin.title)}</strong>
        <code class="board-meta">${escapeHtml(pin.key)}</code>
        <span class="board-meta">· ${escapeHtml(pin.updatedBy)}</span>
        <button type="button" class="soft" data-pin-key="${escapeHtml(pin.key)}" aria-label="取消置顶 ${escapeHtml(pin.title)}">取消置顶</button>
      </div>
      <div class="board-text"></div>
    </article>`).join("") || '<p class="empty">暂无置顶契约</p>', "data-pin-key");
  if (focusedUnpin && !el.boardPins.contains(document.activeElement)) el.boardPinsHeading.focus({ preventScroll: true });
  el.boardPins.querySelectorAll<HTMLElement>(".board-text").forEach((node, index) => {
    setRichText(node, board.pins[index].content, markdown);
  });

  const messages = board.messages.map((message) => {
    const type = BOARD_TYPES.has(message.type) ? message.type : "note";
    const time = new Date(message.ts);
    return `<article class="board-entry">
      <div class="board-entry-head">
        <span class="badge board-role">${escapeHtml(message.from)}</span>
        <span class="board-meta">→ @${escapeHtml(message.to)}</span>
        <span class="badge board-type ${type}">${type}</span>
        <time class="board-meta" datetime="${escapeHtml(message.ts)}">${escapeHtml(time.toLocaleString())}</time>
      </div>
      <div class="board-text"></div>
    </article>`;
  }).join("") || '<p class="empty">暂无留言</p>';
  if (buttonMarkup.get(el.boardMessages) !== messages) {
    el.boardMessages.innerHTML = messages;
    buttonMarkup.set(el.boardMessages, messages);
  }
  el.boardMessages.querySelectorAll<HTMLElement>(".board-text").forEach((node, index) => {
    setRichText(node, board.messages[index].body, markdown);
  });
}

function quotaResetLabel(resetTime: Date | null, resetPassed: boolean, now: number) {
  if (resetPassed) return "已过重置点 · 点击刷新";
  if (!resetTime) return "重置时间未知";
  const remainingMs = resetTime.getTime() - now;
  if (remainingMs < 24 * 60 * 60_000) {
    const minutes = Math.max(1, Math.floor(remainingMs / 60_000));
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${minutes % 60}m 后重置` : `${minutes}m 后重置`;
  }
  const month = String(resetTime.getMonth() + 1).padStart(2, "0");
  const day = String(resetTime.getDate()).padStart(2, "0");
  return `${month}-${day} ${resetTime.toTimeString().slice(0, 5)} 重置`;
}

function renderQuota(quota?: Snapshot["quota"]) {
  const now = Date.now();
  const status = quota?.status ?? "unknown";
  el.quotaStatus.className = `quota-status ${status}`;
  el.quotaStatus.textContent = status === "available"
    ? `✓ ${quota?.planType ? quota.planType + " · " : ""}官方 RPC 实时同步`
    : status === "stale" ? `${quota?.planType ? quota.planType + " · " : ""}待刷新`
    : status === "unsupported" ? "当前模式暂不支持" : "等待同步";
  const credits = quota?.resetCreditsCount;
  const creditMarkup = credits != null && Number.isFinite(credits) && credits > 0
    ? `<span class="quota-credit">含 ${escapeHtml(String(credits))} 次免费重置券</span>` : "";
  const sourceMarkup = `<span>codex app-server</span>${creditMarkup}`;
  if (el.quotaSource.innerHTML !== sourceMarkup) el.quotaSource.innerHTML = sourceMarkup;
  const updated = quota?.updatedAtMs != null ? new Date(quota.updatedAtMs) : null;
  el.quotaUpdated.textContent = `点击卡片刷新${updated && Number.isFinite(updated.getTime())
    ? ` · ${updated.toTimeString().slice(0, 5)} 更新` : ""}`;
  const windows = [[quota?.primary, "5 小时额度"], [quota?.secondary, "周额度 (7 天)"]] as const;
  const cards = windows.map(([sample, label]) => {
    if (!sample || status === "unknown" || status === "unsupported" ||
        !Number.isFinite(sample.remainingPercent)) return "";
    const remaining = Math.max(0, Math.min(100, sample.remainingPercent));
    const used = Math.max(0, Math.min(100, Number.isFinite(sample.usedPercent) ? sample.usedPercent! : 100 - remaining));
    const tone = remaining <= 10 ? "critical" : remaining <= 30 ? "low" : "normal";
    const resetDate = sample.resetsAt == null ? null : new Date(sample.resetsAt * 1000);
    const resetTime = resetDate && Number.isFinite(resetDate.getTime()) ? resetDate : null;
    const resetPassed = sample.resetPassed || (resetTime !== null && resetTime.getTime() <= now);
    return `<span class="quota-window ${tone}">
      <span class="quota-gauge">
        <svg class="quota-ring" viewBox="0 0 84 84" aria-hidden="true">
          <circle class="ring-track" cx="42" cy="42" r="33" fill="none" stroke-width="7.5"/>
          <circle class="ring-remaining" cx="42" cy="42" r="33" fill="none" stroke-width="7.5" pathLength="100" stroke-dasharray="${remaining} 100" stroke-linecap="round" transform="rotate(-90 42 42)"${remaining === 0 ? ' visibility="hidden"' : ""}/>
          <circle cx="42" cy="42" r="25" fill="none" stroke="var(--hairline)" stroke-width="1"/>
        </svg>
        <span class="quota-gauge-center"><strong class="quota-percent">${escapeHtml(String(Math.round(remaining)))}%</strong><span class="quota-caption">剩余</span></span>
      </span>
      <span class="quota-content">
        <span class="quota-window-title">${escapeHtml(label)}</span>
        <span class="quota-usage">已用 ${escapeHtml(String(Math.round(used)))}%</span>
        <span class="quota-reset">${escapeHtml(quotaResetLabel(resetTime, resetPassed, now))}</span>
      </span>
    </span>`;
  }).join("");
  const empty = status === "unsupported" ? "当前模式 · 无可用额度窗口" : "点击刷新 Codex 额度";
  const html = cards || `<span class="quota-empty">${escapeHtml(empty)}</span>`;
  if (buttonMarkup.get(el.quotaStrip) !== html) {
    el.quotaStrip.innerHTML = html;
    buttonMarkup.set(el.quotaStrip, html);
  }
  el.quotaStrip.title = "点击刷新 Codex 剩余额度 · 零主模型 Token";
}

function renderKpis(snap: Snapshot | null) {
  const jobs = snap?.jobs ?? [];
  const running = jobs.filter((job) => job.status === "running").length;
  const completed = jobs.filter((job) => job.status === "completed").length;
  const failed = jobs.filter((job) => job.status === "failed").length;
  const durations = jobs.filter((job) => job.status !== "running").map((job) =>
    Date.parse(job.finishedAt ?? job.updatedAt) - Date.parse(job.startedAt)).filter((ms) => Number.isFinite(ms) && ms >= 0);
  const average = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length / 1000) : null;
  const duration = average === null ? "--" : average < 60 ? `${average}s` : `${Math.floor(average / 60)}m ${average % 60}s`;
  const settings = isSettingsDirty() ? draftSettings : snap?.settings ?? draftSettings;
  const cells = [
    ["会话 / 累计任务", `${snap?.counts?.session ?? jobs.length} / ${snap?.counts?.all ?? jobs.length}`, `已完成 ${completed} · 失败 ${failed}`],
    ["当前施工中", String(running), running ? "任务执行中" : "待命中"],
    ["平均耗时", duration, "当前视图 · 已结束任务"],
    ["生效执行引擎",
      settings.backend === "native" ? "Antigravity" : settings.model,
      settings.backend === "native" ? "当前对话直接执行" : `Codex · ${settings.reasoningEffort} · ${settings.sandbox}`],
  ];
  const markup = cells.map(([label, value, hint], index) => `<div class="kpi-cell">
    <span class="kpi-label">${escapeHtml(label)}</span><strong class="kpi-value" title="${escapeHtml(value)}">${index === 1 ? `<span class="dot ${running ? "busy" : "ready"}" aria-hidden="true"></span>` : ""}${escapeHtml(value)}</strong>
    <span class="kpi-hint" title="${escapeHtml(hint)}">${escapeHtml(hint)}</span></div>`).join("");
  if (buttonMarkup.get(el.kpiOverview) !== markup) {
    el.kpiOverview.innerHTML = markup;
    buttonMarkup.set(el.kpiOverview, markup);
  }
}

function engineBadge(backend?: EngineBackend) {
  return backend === "native" ? '<span class="badge engine-native">Antigravity</span>'
    : '<span class="badge engine-codex">Codex</span>';
}

function renderEvent(ev: JobEvent) {
  const type = ev.type.toLowerCase();
  const kind = /error|fail/.test(type) ? "error" : /done|complete|finish/.test(type) ? "done"
    : /patch|edit|file/.test(type) ? "patch" : /think|reason/.test(type) ? "think"
    : /search|web/.test(type) ? "search" : /dispatch|start|spawn/.test(type) ? "dispatch"
    : /cmd|command|exec/.test(type) ? "cmd" : "info";
  const paths = {
    done: '<path d="m3 8 3 3 7-7"/>',
    cmd: '<path d="m3 4 4 4-4 4m6 0h4"/>',
    patch: '<path d="m10 3 3 3-7 7H3v-3Z"/>',
    think: '<path d="m8 2 1.8 4.2L14 8l-4.2 1.8L8 14l-1.8-4.2L2 8l4.2-1.8Z"/>',
    search: '<circle cx="7" cy="7" r="4"/><path d="m10 10 3 3"/>',
    error: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5v4m0 3h.01"/>',
    dispatch: '<path d="M3 8h10m-4-4 4 4-4 4"/>',
    info: '<circle cx="8" cy="8" r="2"/>',
  };
  return `<div class="event-line ${kind}"><span class="event-icon" title="${escapeHtml(ev.type)}" aria-label="${escapeHtml(ev.type)}"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind]}</svg></span><span class="event-msg">${escapeHtml(ev.text)}</span><time class="event-time" datetime="${escapeHtml(ev.ts)}">${escapeHtml(fmtTime(ev.ts))}</time></div>`;
}

function versionLabel(version: string) {
  return version.startsWith("v") ? version : `v${version}`;
}

function renderUpdate(snap: Snapshot | null) {
  const current = versionLabel(snap?.version || APP_VERSION);
  const update = snap?.update;
  const available = update?.availableUpdate;
  const latest = update?.latestVersion ? versionLabel(update.latestVersion) : null;
  let title = `当前 ${current}`;
  if (update?.status === "ahead" && latest) title += ` · 领先公开版 ${latest}`;
  if (update?.status === "up_to_date") title += " · 已是最新";
  if (update?.status === "update_available" && !available && latest) title += ` · 已忽略 ${latest}`;
  if (update?.status === "disabled") title += " · 更新检查已关闭";
  if (update?.status === "unknown") title += " · 暂无更新信息";

  el.versionText.textContent = current;
  el.versionText.title = title;
  el.versionText.hidden = Boolean(available);
  el.btnUpdateOpen.hidden = el.btnUpdateDismiss.hidden = !available;
  if (available) {
    el.btnUpdateOpen.textContent = `↑ 新版 ${versionLabel(available.version)} ↗`;
    el.btnUpdateOpen.title = `${title} · 打开发布页面`;
  }
  if (el.updateLink.value !== available?.releaseUrl) {
    el.updateLink.hidden = true;
    el.updateLink.value = "";
  }
}

function workspaceBadge(workspace?: JobWorkspace) {
  if (!workspace?.label) return "";
  const { kind, label, copyPath, shortPath } = workspace;
  if (kind === "unavailable") return "";
  const prefix = {
    direct: "",
    worktree: "wt · ",
    preparing: "wt 准备中 · ",
    cleaned: "wt(已清理) · ",
  }[kind];
  const cssClass = kind === "direct" || kind === "cleaned" ? " badge-ws" : " badge-wt";
  return `<span class="badge meta${cssClass}" title="${escapeHtml(copyPath || shortPath || label)}">${prefix}${escapeHtml(label)}</span>`;
}

function renderDetailWorkspace(workspace?: JobWorkspace, switchedJob = false) {
  if (!switchedJob && renderedWorkspace?.kind === workspace?.kind &&
      renderedWorkspace?.shortPath === workspace?.shortPath && renderedWorkspace?.copyPath === workspace?.copyPath) return;
  renderedWorkspace = workspace;
  el.detailWorkspace.hidden = !workspace;
  if (!workspace) return;

  const mode = {
    direct: "工作区",
    worktree: "Worktree",
    preparing: "Worktree (准备中)",
    cleaned: "Worktree (已清理)",
    unavailable: "工作区不可用",
  }[workspace.kind];
  el.workspaceMode.textContent = workspace.shortPath ? `${mode} · ` : mode;
  el.workspacePath.textContent = workspace.shortPath || "";
  el.detailWorkspace.disabled = !workspace.copyPath;
  el.detailWorkspace.title = workspace.copyPath ? `${workspace.copyPath}\n点击复制路径` : "";
}

function renderSnapshot(snap: Snapshot) {
  if (viewScope === "all" && boundSessionId && !snap.activeSessionId && snap.counts && currentSnapshot?.counts) {
    snap = {
      ...snap,
      counts: { ...snap.counts, session: currentSnapshot.counts.session },
      board: currentSnapshot.board,
      boardAgentNames: currentSnapshot.boardAgentNames,
    };
  }
  currentSnapshot = snap;
  renderQuota(snap.quota);
  renderUpdate(snap);
  applyMarkdownSettings(snap.settings);
  syncMarkdownUi();
  sessionDirectory = snap.sessions;
  renderSessionPicker();
  renderBoard(snap);
  if (Array.isArray(snap.models) && snap.models.length > 0) {
    modelPresets = snap.models;
  }

  el.engineDot.className = "dot";
  if (snap.engine.runningJobs > 0) {
    el.engineDot.classList.add("busy");
    el.engineText.textContent = `施工中 · ${snap.engine.runningJobs}`;
  } else if (snap.engine.state === "starting") {
    el.engineDot.classList.add("busy");
    el.engineText.textContent = "刷新中";
  } else if (snap.engine.state === "error") {
    el.engineDot.classList.add("error");
    el.engineText.textContent = "异常";
  } else {
    if (snap.engine.state === "ready") el.engineDot.classList.add("ready");
    el.engineText.textContent = "待命";
  }

  if (snap.engine.lastError) {
    el.engineError.style.display = "block";
    el.engineError.textContent = snap.engine.lastError;
  } else {
    el.engineError.style.display = "none";
    el.engineError.textContent = "";
  }

  applyDragonSpeakSettings(snap.settings);
  if (!isSettingsDirty()) {
    draftSettings = { ...snap.settings, dragonSpeakLevel: draftSettings.dragonSpeakLevel };
    syncSettingsUi();
  } else {
      renderModelChips();
    renderEffortButtons();
  }
  syncDragonSpeakUi();

  renderKpis(snap);
  updateScopeUi(snap.counts);
  updateNewThreadButton(snap);
  updateClearHistoryButton();

  if (!selectedJobId || (snap.selectedJob?.jobId !== selectedJobId && !snap.jobs.some((j) => j.jobId === selectedJobId))) {
    selectedJobId = snap.selectedJob?.jobId ?? null;
  }

  if (snap.jobs.length === 0) {
    renderedJobId = null;
    renderedJobWhipCount = null;
    const emptyMsg =
      viewScope === "session"
        ? boundSessionId
          ? "当前会话暂无派活记录。在对话里说「让 codex 做 xxx」即可派发，或切到「全部历史」查看以往任务。"
          : UNBOUND_JOBS_NOTICE
        : "暂无派活记录。在对话里说「让 codex 做 xxx」即可派发。";
    setButtonList(el.jobsList, `<div class="empty">${emptyMsg}</div>`, "data-job-id");
    el.detailCard.style.display = "none";
    return;
  }

  const jobsHtml = snap.jobs
    .map((j) => {
      const st = safeStatus(j.status);
      const sel = j.jobId === selectedJobId ? "selected" : "";
      const whipBadge =
        j.whipCount > 0 ? `<span class="badge whip">第 ${j.whipCount} 鞭</span>` : "";
      const backendBadge =
        engineBadge(j.backend);
      const modelLabel = j.reasoningEffort
        ? `${escapeHtml(j.model)} · ${escapeHtml(j.reasoningEffort)}`
        : escapeHtml(j.model);
      const dur = fmtDuration(j.startedAt, j.finishedAt);
      return `
        <button type="button" class="job-item ${sel}${st === "running" ? " is-running" : ""}" data-job-id="${escapeHtml(j.jobId)}" aria-current="${j.jobId === selectedJobId ? "true" : "false"}">
          <div class="job-top">
            <span class="job-title">${escapeHtml(j.title)}</span>
            <span class="badge ${st}">${statusLabel(st)}</span>
          </div>
          <div class="badges">
            ${backendBadge}
            <span class="badge board-role">${escapeHtml(j.agentName)}</span>
            <span class="badge meta">${modelLabel}</span>
            <span class="badge meta">${escapeHtml(j.sandbox)}</span>
            ${workspaceBadge(j.workspace)}
            ${whipBadge}
            <span class="badge meta">${escapeHtml(dur)}</span>
          </div>
        </button>`;
    })
    .join("");

  if (setButtonList(el.jobsList, jobsHtml, "data-job-id")) {
    el.jobsList.querySelectorAll<HTMLButtonElement>(".job-item").forEach((item) => {
      item.addEventListener("click", () => {
        const id = item.dataset.jobId;
        if (id && id !== selectedJobId) {
          selectJob(id, currentSnapshot?.jobs.find((job) => job.jobId === id)?.sessionId);
        }
      });
    });
  }

  const detail = snap.selectedJob;
  if (!detail || (selectedJobId && detail.jobId !== selectedJobId)) {
    el.detailCard.style.display = "none";
    if (renderedJobId) resetDetailContent();
    renderedJobId = null;
    renderedJobWhipCount = null;
    return;
  }

  const switchedJob = renderedJobId !== detail.jobId;
  renderedJobId = detail.jobId;
  renderedJobWhipCount = detail.whipCount ?? null;
  el.btnAbortJob.disabled = false;
  el.btnDeleteJob.disabled = false;

  const detailStatus = safeStatus(detail.status);
  el.detailCard.style.display = "flex";
  el.detailTitle.textContent = detail.title;
  el.detailCard.classList.toggle("is-running", detailStatus === "running");
  el.detailMeta.innerHTML = `${engineBadge(detail.backend)} <span>${escapeHtml(`${detail.agentName} · ${statusLabel(detailStatus)} · ${fmtDuration(detail.startedAt, detail.finishedAt)}`)}</span>`;
  el.btnTabResponse.textContent = detail.backend === "native" ? "Antigravity 回复" : "Codex 回复";
  el.detailThread.textContent = detail.threadId ? detail.threadId.slice(0, 14) : detail.jobId;
  renderDetailWorkspace(detail.workspace, switchedJob);

  if (switchedJob) {
    resetDetailContent();
    el.whipNote.value = whipDraftByJob.get(detail.jobId) || "";
    el.btnSendWhip.disabled = false;
  }

  if (detail.events.length === 0) {
    el.tabEvents.innerHTML = '<div style="color:var(--ink-3)">等待实时事件流...</div>';
    buttonMarkup.delete(el.tabEvents);
  } else {
    const nearBottom =
      el.tabEvents.scrollHeight - el.tabEvents.scrollTop - el.tabEvents.clientHeight < 40;
    const eventsHtml = detail.events.map(renderEvent).join("");
    if (buttonMarkup.get(el.tabEvents) !== eventsHtml) {
      el.tabEvents.innerHTML = eventsHtml;
      buttonMarkup.set(el.tabEvents, eventsHtml);
    }
    if (nearBottom) {
      el.tabEvents.scrollTop = el.tabEvents.scrollHeight;
    }
  }

  const prompts = detail.prompts ?? renderedPrompts?.turns;
  const responses = detail.responses ?? renderedResponses?.turns;
  if (prompts) renderTurnList("prompts", prompts);
  if (responses) renderTurnList("response", responses);

  const files = detail.changedFiles || [];
  const filesHtml = files.map((f) =>
    `<button type="button" class="file-pill ${fileStatusClass(f.status)}" data-uri="${escapeHtml(f.fileUri || "")}" title="点击打开文件">${escapeHtml(f.status)} ${escapeHtml(f.path)}</button>`
  ).join("");
  if (setButtonList(el.diffFiles, filesHtml, "data-uri")) {
    el.diffFiles.querySelectorAll<HTMLButtonElement>(".file-pill").forEach((pill) => {
      pill.addEventListener("click", async () => {
        const uri = pill.dataset.uri;
        if (!uri) return;
        try {
          const res = await app.request(
            {
              // Antigravity extends the standard MCP App request union.
              // @ts-expect-error Host-specific request supported by Antigravity.
              method: "com.google.antigravity/toggle-aux-pane",
              params: { tabType: "fileView", uri },
            },
            z.object({ isError: z.boolean().optional() }).passthrough()
          );
          if (res?.isError) {
            showToast(el.whipToast, "当前视图不支持直接打开文件标签页", true);
          }
        } catch {
          showToast(el.whipToast, "当前视图不支持直接打开文件标签页", true);
        }
      });
    });
  }
  renderJobDiff(detail);

  el.btnAbortJob.style.display = detailStatus === "running" ? "inline-block" : "none";
  el.btnDeleteJob.style.display = detailStatus === "running" || detail.worktreePath ? "none" : "inline-block";
  el.whipBox.style.display = canSendMessage && detail.threadId ? "flex" : "none";
}

function resetDetailContent() {
  renderedPrompts = renderedResponses = renderedDiff = null;
  el.diffNotice.hidden = true;
  promptScrollTop = responseScrollTop = diffScrollTop = diffScrollLeft = 0;
  for (const node of [el.tabPrompts, el.tabResponse, el.diffContent]) {
    node.replaceChildren();
    node.scrollTop = 0;
  }
  el.diffContent.scrollLeft = 0;
}

function renderJobDiff(detail: JobDetail) {
  const prefix = detail.isLiveWorktreeDiff ? `${LIVE_DIFF_HEADER}\n` : "";
  const { diffText: text, diffStat: stat } = detail;
  if (renderedDiff?.prefix === prefix && renderedDiff.text === text && renderedDiff.stat === stat) return;
  renderedDiff = { prefix, text, stat };
  const visible = activeView === "jobs" && !el.tabDiff.hidden;
  if (visible) {
    diffScrollTop = el.diffContent.scrollTop;
    diffScrollLeft = el.diffContent.scrollLeft;
  }
  const diff = text || stat;
  el.diffNotice.hidden = !(diff?.startsWith(DIFF_TRUNCATION_PREFIX) || diff?.includes(`\n${DIFF_TRUNCATION_PREFIX}`));
  el.diffContent.innerHTML = diff
    ? `<div class="diff-lines">${renderDiff(prefix + diff)}</div>`
    : '<div class="diff-empty">（当前工作目录暂无 git diff 改动，或非 git 仓库）</div>';
  if (visible) el.diffContent.scrollTo(diffScrollLeft, diffScrollTop);
}

function renderTurnList(tab: "prompts" | "response", turns: JobResponse[]) {
  const response = tab === "response";
  const node = response ? el.tabResponse : el.tabPrompts;
  const previous = response ? renderedResponses : renderedPrompts;
  const markdown = markdownEnabled();
  if (previous?.markdown === markdown && previous.turns.length === turns.length && turns.every((turn, index) => {
    const prev = previous.turns[index];
    return turn.whipCount === prev.whipCount && turn.text === prev.text && turn.ts === prev.ts &&
      turn.status === prev.status && turn.error === prev.error;
  })) return;

  const visible = activeView === "jobs" && !node.hidden;
  const scrollTop = visible ? node.scrollTop : response ? responseScrollTop : promptScrollTop;
  const latest = turns.at(-1);
  const previousLatest = previous?.turns.at(-1);
  const followStream = visible && response && previousLatest && latest?.status === "running" &&
    Boolean(latest.text) && (latest.whipCount !== previousLatest.whipCount || latest.text !== previousLatest.text) &&
    node.scrollHeight - scrollTop - node.clientHeight < 40;
  const content = document.createDocumentFragment();
  if (!turns.length) {
    const hint = document.createElement("p");
    hint.className = "empty";
    hint.textContent = response ? "（Codex 尚未返回回复）" : "（该历史任务早于派活指令记录功能，暂无已保存的派活内容）";
    content.append(hint);
  }
  for (const turn of turns) {
    const entry = document.createElement("article");
    entry.className = "prompt-entry";
    const header = document.createElement("header");
    header.className = "prompt-header";
    const label = document.createElement("strong");
    label.textContent = turn.whipCount === 0
      ? (response ? "初始回复" : "初始派活")
      : `第 ${turn.whipCount} 鞭${response ? "回复" : "返工"}`;
    header.append(label);
    const { status } = turn;
    if (status === "running" || status === "failed" || status === "aborted") {
      const badge = document.createElement("span");
      badge.className = `badge ${status}`;
      badge.textContent = statusLabel(status);
      header.append(badge);
    }
    const time = document.createElement("time");
    time.dateTime = turn.ts;
    time.textContent = new Date(turn.ts).toLocaleString();
    header.append(time);
    entry.append(header);
    if (turn.error) {
      const error = document.createElement("div");
      error.className = "response-error";
      error.textContent = `错误：${turn.error}`;
      entry.append(error);
    }
    const body = document.createElement("div");
    body.className = "prompt-text";
    setRichText(body, turn.text, markdown);
    entry.append(body);
    content.append(entry);
  }
  node.replaceChildren(content);
  if (visible) node.scrollTop = followStream ? node.scrollHeight : scrollTop;
  const state = { turns, markdown };
  if (response) {
    renderedResponses = state;
    responseScrollTop = visible ? node.scrollTop : scrollTop;
  } else {
    renderedPrompts = state;
    promptScrollTop = visible ? node.scrollTop : scrollTop;
  }
}

function updateActiveTab() {
  document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((b) => {
    const active = b.dataset.tab === activeTab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  el.tabEvents.style.display = activeTab === "events" ? "block" : "none";
  const responseHidden = activeTab !== "response";
  if (el.tabResponse.hidden !== responseHidden) {
    if (responseHidden && renderedJobId) responseScrollTop = el.tabResponse.scrollTop;
    el.tabResponse.hidden = responseHidden;
    if (!responseHidden) el.tabResponse.scrollTop = responseScrollTop;
  }
  const promptsHidden = activeTab !== "prompts";
  if (el.tabPrompts.hidden !== promptsHidden) {
    if (promptsHidden && renderedJobId) promptScrollTop = el.tabPrompts.scrollTop;
    el.tabPrompts.hidden = promptsHidden;
    if (!promptsHidden) el.tabPrompts.scrollTop = promptScrollTop;
  }
  const diffHidden = activeTab !== "diff";
  if (el.tabDiff.hidden !== diffHidden) {
    if (diffHidden && renderedJobId) {
      diffScrollTop = el.diffContent.scrollTop;
      diffScrollLeft = el.diffContent.scrollLeft;
    }
    el.tabDiff.hidden = diffHidden;
    if (!diffHidden) el.diffContent.scrollTo(diffScrollLeft, diffScrollTop);
  }
  el.btnRefreshDiff.hidden = diffHidden;
  el.detailMarkdown.hidden = responseHidden && promptsHidden;
}

function scheduleNextPoll(ms: number) {
  if (pollTimer !== null) window.clearTimeout(pollTimer);
  pollTimer = window.setTimeout(() => {
    pollTimer = null;
    if (!pendingMutations) void fetchSnapshot(false);
  }, ms);
}

function beginViewRequest(): number {
  if (pollTimer !== null) window.clearTimeout(pollTimer);
  pollTimer = null;
  return ++viewSeq;
}

type SnapshotResult = {
  isError?: boolean;
  structuredContent?: Snapshot;
  content?: Array<{ text?: string }>;
};

function applySnapshot(seq: number, snap?: Snapshot) {
  if (seq !== viewSeq || !snap || snap.scope !== viewScope) return;
  if (snap.activeSessionId && snap.activeSessionId !== boundSessionId) return;
  if (viewScope === "session" && (snap.activeSessionId ?? null) !== boundSessionId) return;
  if (snap.board && snap.board.sessionId !== boundSessionId) return;
  scopePending = false;
  renderSnapshot(snap);
}

function resetScopeView() {
  scopePending = true;
  pendingDetailRefresh = false;
  selectedJobId = null;
  renderedJobId = null;
  renderedJobWhipCount = null;
  resetDetailContent();
  el.detailCard.style.display = "none";
  const notice = viewScope === "session" && !boundSessionId ? UNBOUND_JOBS_NOTICE : "";
  setButtonList(el.jobsList, notice ? `<div class="empty">${notice}</div>` : "", "data-job-id");
  updateClearHistoryButton();
  updateScopeUi();
}

function setHostSessionId(sessionId: string) {
  if (hostSessionId === sessionId) return;
  hostSessionId = sessionId;
  hostSessionChangeCount += 1;
}

function resetSessionBinding(sessionId: string | null, jobId: string | null = null, scope: "session" | "all" = "session") {
  beginViewRequest();
  boundSessionId = sessionId;
  currentSnapshot = null;
  viewScope = scope;
  resetScopeView();
  selectedJobId = jobId;
  activeTab = "events";
  updateActiveTab();
  el.tabEvents.replaceChildren();
  buttonMarkup.delete(el.tabEvents);
  setButtonList(el.diffFiles, "", "data-uri");
  el.whipNote.value = "";
  el.whipToast.textContent = "";
  el.btnSendWhip.disabled = false;
  boardMutation = null;
  el.boardComposer.removeAttribute("aria-busy");
  el.boardBody.value = "";
  el.boardType.value = "note";
  el.boardTarget.value = "all";
  el.boardConfirmRow.hidden = true;
  el.boardClear.setAttribute("aria-expanded", "false");
  el.boardToast.textContent = "";
  setButtonList(el.boardPins, "", "data-pin-key");
  el.boardMessages.replaceChildren();
  renderedBoardSignature = null;
  buttonMarkup.delete(el.boardMessages);
  renderSessionPicker();
  renderBoard(null);
}

function selectJob(jobId: string, jobSessionId?: string) {
  if (viewScope === "all" && jobSessionId && jobSessionId !== boundSessionId) {
    resetSessionBinding(jobSessionId, jobId, "all");
  } else if (jobId !== selectedJobId) {
    selectedJobId = jobId;
    renderedJobId = null;
    renderedJobWhipCount = null;
    resetDetailContent();
    el.detailCard.style.display = "none";
  }
  if (initialized) void fetchSnapshot(false);
}

async function mutateSnapshot(
  name: string,
  args: Record<string, unknown>,
  onResult?: (res: SnapshotResult, current: boolean) => void
) {
  const seq = beginViewRequest();
  pendingMutations += 1;
  try {
    const res = await app.callServerTool({ name, arguments: args }) as SnapshotResult;
    onResult?.(res, seq === viewSeq);
    applySnapshot(seq, res.structuredContent);
    return seq === viewSeq ? res : undefined;
  } catch (error) {
    if (seq === viewSeq) throw error;
  } finally {
    pendingMutations -= 1;
    if (!pendingMutations && fetchingSeq !== viewSeq) {
      const nextMs = pendingDetailRefresh || seq !== viewSeq ? 0 : 1500;
      pendingDetailRefresh = false;
      scheduleNextPoll(nextMs);
    }
  }
}

async function fetchSnapshot(refreshGit = false) {
  const reqSeq = beginViewRequest();
  pendingDetailRefresh = false;
  fetchingSeq = reqSeq;
  const requestedJobId = selectedJobId;
  let nextMs = 4500;
  try {
    const res = (await app.callServerTool({
      name: "app_get_snapshot",
      arguments: {
        ...scopeArgs(),
        ...(requestedJobId ? { job_id: requestedJobId } : {}),
        ...(refreshGit ? { refresh_git: true } : {}),
        ...(activeView === "jobs" && activeTab === "prompts" ? { include_prompts: true } : {}),
        ...(activeView === "jobs" && activeTab === "response" ? { include_responses: true } : {}),
      },
    })) as SnapshotResult;

    // Discard stale responses from earlier polls or old selections
    if (reqSeq !== viewSeq) return;

    if (res?.isError || !res?.structuredContent) {
      if (currentSnapshot) currentSnapshot = { ...currentSnapshot, board: null, boardAgentNames: [] };
      renderBoard(null);
      el.engineDot.className = "dot error";
      el.engineText.textContent = "拉取失败";
      return;
    }

    const snap = res.structuredContent;
    // An unbound request can resolve to a session when the host supplies conversation metadata.
    if (!boundSessionId && snap.activeSessionId &&
        (!requestedSessionId || snap.activeSessionId === requestedSessionId)) {
      setHostSessionId(snap.activeSessionId);
      resetSessionBinding(snap.activeSessionId);
      void fetchSnapshot(false);
      return;
    }
    applySnapshot(reqSeq, snap);
    nextMs = snap.engine.runningJobs > 0 || (activeView === "board" && boundSessionId) ? 1500 : 4500;
  } catch {
    if (reqSeq !== viewSeq) return;
    el.engineDot.className = "dot error";
    el.engineText.textContent = "连接断开";
  } finally {
    if (fetchingSeq === reqSeq) fetchingSeq = 0;
    if (reqSeq === viewSeq) {
      scheduleNextPoll(nextMs);
    }
  }
}

async function changeBoard(name: string, args: Record<string, string>, onSuccess?: () => void) {
  const sessionId = boundSessionId;
  if (!sessionId || boardMutation) return;
  const mutation = Symbol();
  boardMutation = mutation;
  el.boardComposer.setAttribute("aria-busy", "true");
  try {
    await mutateSnapshot(name, { ...args, session_id: sessionId }, (result) => {
      if (boardMutation !== mutation) return;
      if (result.isError) {
        showToast(el.boardToast, result.content?.[0]?.text || "黑板操作失败", true);
      } else {
        onSuccess?.();
        showToast(el.boardToast, "黑板已更新");
      }
    });
  } catch (error) {
    if (boardMutation === mutation) showToast(el.boardToast, String(error), true);
  } finally {
    if (boardMutation === mutation) {
      boardMutation = null;
      el.boardComposer.removeAttribute("aria-busy");
      if (!pendingMutations) void fetchSnapshot(false);
    }
  }
}

function setBoardClearConfirmation(open: boolean) {
  el.boardConfirmRow.hidden = !open;
  el.boardClear.setAttribute("aria-expanded", String(open));
  (open ? el.boardCancel : el.boardClear).focus();
}

el.viewJobs.addEventListener("click", () => switchView("jobs"));
el.viewBoard.addEventListener("click", () => switchView("board"));
el.sessionSelect.addEventListener("change", () => {
  const sessionId = el.sessionSelect.value;
  if (!sessionId || sessionId === boundSessionId) return;
  resetSessionBinding(sessionId);
  void fetchSnapshot(false);
});
el.boardComposer.addEventListener("submit", (event) => {
  event.preventDefault();
  const draft = el.boardBody.value;
  if (!draft.trim()) {
    showToast(el.boardToast, "请输入留言", true);
    el.boardBody.focus();
    return;
  }
  void changeBoard("app_board_post", {
    body: draft,
    to: el.boardTarget.value,
    type: el.boardType.value,
  }, () => {
    if (el.boardBody.value === draft) el.boardBody.value = "";
  });
});
el.boardPins.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-pin-key]");
  if (button?.dataset.pinKey) void changeBoard("app_board_unpin", { key: button.dataset.pinKey });
});
el.boardClear.addEventListener("click", () => setBoardClearConfirmation(Boolean(el.boardConfirmRow.hidden)));
el.boardCancel.addEventListener("click", () => setBoardClearConfirmation(false));
el.boardConfirm.addEventListener("click", () => {
  setBoardClearConfirmation(false);
  void changeBoard("app_board_clear", {});
});

el.settingsToggle.addEventListener("click", () => {
  settingsCollapsed = !settingsCollapsed;
  if (settingsCollapsed) closeModelMenu();
  el.settingsBody.classList.toggle("collapsed", settingsCollapsed);
  el.settingsToggle.setAttribute("aria-expanded", String(!settingsCollapsed));
});

el.inputModel.addEventListener("input", () => {
  setDraftModel(el.inputModel.value.trim());
  settingsRevision += 1;
  syncSettingsUi();
});

el.codexModelSelect.addEventListener("change", () => {
  const val = el.codexModelSelect.value;
  if (val === CUSTOM_MODEL_SENTINEL) {
    codexCustomMode = true;
    syncSettingsUi();
    el.inputModel.focus();
    el.inputModel.select();
    return;
  }
  codexCustomMode = false;
  setDraftModel(val);
  settingsRevision += 1;
  void persistSettingsNow();
});

el.codexEffortSlider.addEventListener("input", () => {
  const efforts = getCodexEfforts();
  const picked = efforts[Number(el.codexEffortSlider.value)];
  if (!picked) return;
  draftSettings.reasoningEffort = picked;
  settingsRevision += 1;
  renderEffortButtons();
});
el.codexEffortSlider.addEventListener("change", () => {
  const efforts = getCodexEfforts();
  const picked = efforts[Number(el.codexEffortSlider.value)];
  if (!picked) return;
  draftSettings.reasoningEffort = picked;
  settingsRevision += 1;
  void persistSettingsNow();
});

el.btnNewThread.addEventListener("click", async () => {
  if (togglingNewThread || !boundSessionId) return;
  togglingNewThread = true;
  updateNewThreadButton(currentSnapshot);
  try {
    const res = await mutateSnapshot("app_toggle_new_thread", {
      ...scopeArgs(),
      ...(selectedJobId ? { selected_job_id: selectedJobId } : {}),
    });
    if (res?.isError) {
      showToast(el.markdownStatus, res.content?.[0]?.text || "切换新建线程失败", true);
    } else if (res?.structuredContent?.nextDispatchNewThread) {
      showToast(el.markdownStatus, "已就绪：下一单将开启全新独立子会话");
    } else {
      showToast(el.markdownStatus, "已恢复默认延续当前线程");
    }
  } catch (err) {
    showToast(el.markdownStatus, `切换失败: ${String(err)}`, true);
  } finally {
    togglingNewThread = false;
    updateNewThreadButton(currentSnapshot);
  }
});

el.backendSeg.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
  btn.addEventListener("click", () => {
    draftSettings.backend = btn.dataset.backend === "native" ? "native" : "codex";
    settingsRevision += 1;
    void persistSettingsNow();
  });
});

el.sandboxSeg.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
  btn.addEventListener("click", () => {
    draftSettings.sandbox = btn.dataset.sandbox || "workspace-write";
    settingsRevision += 1;
    void persistSettingsNow();
  });
});

for (const button of dragonButtons) {
  button.addEventListener("click", async () => {
    const level = parseDragonSpeakLevel(button.dataset.dragonLevel);
    const retryClear = level === "L0" && draftSettings.dragonSpeakLevel === "L0" &&
      attachedPillLevel !== null && attachedPillLevel !== "L0";
    if (dragonMutationInFlight || (level === draftSettings.dragonSpeakLevel && !retryClear)) return;

    const hostSessionChangesBeforeSave = hostSessionChangeCount;
    dragonMutationInFlight = level;
    syncDragonSpeakUi();
    el.dragonStatus.textContent = retryClear ? "清除中..." : "保存中...";
    el.dragonStatus.classList.remove("err");
    let savedSettings: DragonSpeakSettings | undefined;
    let contextText: string | undefined;
    let pillClearFailed = false;

    async function clearStalePill() {
      if (!attachedPillLevel || attachedPillLevel === "L0") return;
      try {
        await app.updateModelContext({ content: [] });
        attachedPillLevel = null;
      } catch {
        pillClearFailed = true;
      }
    }

    async function attachPill(settings: DragonSpeakSettings, text?: string) {
      const revision = settings.revision ?? 0;
      if (revision < confirmedSettingsRevision) {
        if (draftSettings.dragonSpeakLevel === "L0") await clearStalePill();
        return false;
      }
      const sessionBeforeAttach = hostSessionId;
      try {
        await app.updateModelContext({ content: text ? [{ type: "text", text }] : [] });
        attachedPillLevel = text ? settings.dragonSpeakLevel : null;
      } catch {
        if (settings.dragonSpeakLevel === "L0") await clearStalePill();
        return false;
      }

      if (revision < confirmedSettingsRevision) {
        if (draftSettings.dragonSpeakLevel === "L0") await clearStalePill();
        return false;
      }
      return { settings, sessionBeforeAttach };
    }

    async function acknowledgePill(
      { dragonSpeakLevel, revision }: DragonSpeakSettings,
      sessionBeforeAttach: string | null,
    ) {
      if (hostSessionChangeCount !== hostSessionChangesBeforeSave || hostSessionId !== sessionBeforeAttach) return;
      const result = await app.callServerTool({
        name: "app_ack_dragon_context",
        arguments: {
          ...(hostSessionId ? { session_id: hostSessionId } : {}),
          level: dragonSpeakLevel,
          ...(revision !== undefined ? { revision } : {}),
        },
      });
      return result?.structuredContent as DragonContextAck | undefined;
    }

    async function reconcilePill(ack: DragonContextAck | undefined) {
      if (!ack?.stale) return;
      const settings = { dragonSpeakLevel: ack.level, revision: ack.revision };
      savedSettings = settings;
      return attachPill(settings, ack.contextText);
    }

    try {
      if (retryClear) {
        await clearStalePill();
        return;
      }

      await mutateSnapshot("app_update_settings", {
        ...scopeArgs(),
        dragon_speak_level: level,
        ...(selectedJobId ? { selected_job_id: selectedJobId } : {}),
      }, (result) => {
        if (!result.isError) {
          savedSettings = result.structuredContent?.settings;
          contextText = result.structuredContent?.dragonSpeakContextText;
        }
      });

      if (!savedSettings || !canUpdateModelContext || !contextText) return;
      const attachment = await attachPill(savedSettings, contextText);
      if (!attachment) return;

      const reconciled = await reconcilePill(await acknowledgePill(attachment.settings, attachment.sessionBeforeAttach));
      if (reconciled && reconciled.sessionBeforeAttach) {
        await reconcilePill(await acknowledgePill(reconciled.settings, reconciled.sessionBeforeAttach));
      }
    } catch {
      // A failed acknowledgment leaves synchronization to the drift gate.
    } finally {
      dragonMutationInFlight = null;
      if (savedSettings) applyDragonSpeakSettings(savedSettings);
      syncDragonSpeakUi();
      const status = pillClearFailed ? "已保存，请关闭旧药丸"
        : retryClear ? "已清除旧药丸"
        : savedSettings ? "已保存" : "保存失败";
      showToast(el.dragonStatus, status, pillClearFailed || (!retryClear && !savedSettings));
    }
  });
}

// Serialize writes so an older server request can never finish after a newer one.
// Capture each click's payload; revision checks keep its response from replacing newer drafts.
function persistSettingsNow(toastMsg?: string): Promise<void> {
  const errorMessage = (raw: string) => /-32602/.test(raw) && /native/i.test(raw)
    ? "后端 MCP 进程尚未重启，请按 Ctrl+Shift+P 执行 Reload Window 后生效"
    : raw;
  const savingRevision = settingsRevision;
  const settings = { ...draftSettings };
  syncSettingsUi();
  if ((settings.backend ?? "codex") === "codex" && !settings.model.trim()) {
    showToast(el.saveToast, "模型名不能为空", true);
    return Promise.resolve();
  }
  const args = {
    ...scopeArgs(),
    backend: settings.backend ?? "native",
    model: settings.model.trim() || currentSnapshot?.settings.model || "gpt-6.1-sol",
    reasoning_effort: settings.reasoningEffort,
    sandbox: settings.sandbox,
    ...(selectedJobId ? { selected_job_id: selectedJobId } : {}),
  };
  showToast(el.saveToast, "正在保存…");
  const save = async () => {
    try {
      await mutateSnapshot("app_update_settings", args, (result) => {
        if (settingsRevision !== savingRevision) return;
        if (result.isError) {
          showToast(el.saveToast, errorMessage(result.content?.[0]?.text || "保存失败，请重试"), true);
        } else {
          savedRevision = savingRevision;
          if (currentSnapshot && result.structuredContent?.settings) {
            currentSnapshot = { ...currentSnapshot, settings: result.structuredContent.settings };
          }
          syncSettingsUi();
          showToast(el.saveToast, toastMsg ?? `✓ 已生效：${settings.backend === "native" ? "Antigravity" : `Codex · ${settings.model} · ${settings.reasoningEffort}`}`);
        }
      });
    } catch (error) {
      if (settingsRevision === savingRevision) showToast(el.saveToast, errorMessage(`保存失败: ${String(error)}`), true);
    }
  };
  const result = settingsSaveQueue.then(save);
  settingsSaveQueue = result;
  return result;
}

function saveCustomModel() {
  if ((draftSettings.backend ?? "codex") === "codex") {
    codexCustomMode = false;
    setDraftModel(el.inputModel.value.trim());
  }
  settingsRevision += 1;
  void persistSettingsNow();
}

el.btnSaveSettings.addEventListener("click", saveCustomModel);
el.inputModel.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    saveCustomModel();
  }
});

for (const button of markdownButtons) {
  button.addEventListener("click", async () => {
    const markdown = button.dataset.markdown === "true";
    if (markdownMutationInFlight !== null || markdown === confirmedMarkdown) return;

    let error = "";
    try {
      markdownMutationInFlight = markdown;
      showToast(el.markdownStatus, "");
      refreshMarkdownDisplay();
      const result = (await app.callServerTool({
        name: "app_update_settings",
        arguments: { scope: "session", render_markdown: markdown },
      })) as SnapshotResult;
      const settings = result.structuredContent?.settings;
      if (result.isError || typeof settings?.renderMarkdown !== "boolean") {
        error = result.content?.[0]?.text || "保存显示方式失败";
      } else {
        applyMarkdownSettings(settings);
      }
    } catch (reason) {
      error = String(reason);
    } finally {
      markdownMutationInFlight = null;
      try {
        refreshMarkdownDisplay();
      } catch (reason) {
        error ||= String(reason);
      }
      if (error) showToast(el.markdownStatus, error, true);
    }
  });
}

el.btnRefresh.addEventListener("click", () => void fetchSnapshot(false));
el.btnRefreshDiff.addEventListener("click", () => void fetchSnapshot(true));

el.quotaStrip.addEventListener("click", async () => {
  el.quotaStrip.disabled = true;
  el.quotaStrip.setAttribute("aria-busy", "true");
  try {
    const res = await mutateSnapshot("app_refresh_quota", {
      ...scopeArgs(),
      selected_job_id: selectedJobId ?? undefined,
    });
    if (res?.isError) {
      showToast(el.markdownStatus, res.content?.[0]?.text || "刷新 Codex 额度失败", true);
    }
  } catch {
    showToast(el.markdownStatus, "刷新 Codex 额度失败", true);
  } finally {
    el.quotaStrip.removeAttribute("aria-busy");
    el.quotaStrip.disabled = false;
  }
});

el.btnUpdateOpen.addEventListener("click", async () => {
  const url = currentSnapshot?.update?.availableUpdate?.releaseUrl;
  if (!url) return;
  try {
    if (typeof app.openLink === "function" && app.getHostCapabilities()?.openLinks) {
      const res = await app.openLink({ url });
      if (!res?.isError) {
        el.updateLink.hidden = true;
        return;
      }
    }
  } catch {
    // Hosts may reject external links from the sidebar.
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast(el.markdownStatus, "已复制新版链接");
  } catch {
    if (currentSnapshot?.update?.availableUpdate?.releaseUrl !== url) return;
    el.updateLink.value = url;
    el.updateLink.hidden = false;
    el.updateLink.focus();
    el.updateLink.select();
    showToast(el.markdownStatus, "请按 Ctrl+C 复制新版链接");
  }
});

el.btnUpdateDismiss.addEventListener("click", async () => {
  const version = currentSnapshot?.update?.availableUpdate?.version;
  if (!version) return;
  el.btnUpdateDismiss.disabled = true;
  try {
    const res = await mutateSnapshot("app_dismiss_update", {
      ...scopeArgs(),
      selected_job_id: selectedJobId ?? undefined,
      version,
    });
    if (res?.isError) {
      showToast(el.markdownStatus, res.content?.[0]?.text || "忽略新版失败", true);
    }
  } catch {
    showToast(el.markdownStatus, "忽略新版失败", true);
  } finally {
    el.btnUpdateDismiss.disabled = false;
  }
});

el.detailWorkspace.addEventListener("click", async () => {
  const copyPath = renderedWorkspace?.copyPath;
  const jobId = renderedJobId;
  if (!copyPath || !jobId) return;
  try {
    await navigator.clipboard.writeText(copyPath);
    showToast(el.markdownStatus, "已复制工作区路径");
  } catch {
    if (renderedJobId !== jobId || renderedWorkspace?.copyPath !== copyPath) return;
    let copied = false;
    const ta = document.createElement("textarea");
    ta.value = copyPath;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    try {
      ta.focus();
      ta.select();
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    } finally {
      ta.remove();
    }
    if (copied) {
      showToast(el.markdownStatus, "已复制工作区路径");
    } else {
      el.workspacePath.textContent = copyPath;
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el.workspacePath);
      selection?.removeAllRanges();
      selection?.addRange(range);
      showToast(el.markdownStatus, "请按 Ctrl+C 复制路径");
    }
  }
});

el.btnEngine.addEventListener("click", async () => {
  const showModelToast = (message: string, isError = false) => {
    const saveToastVisible = activeView === "jobs" && !settingsCollapsed;
    showToast(saveToastVisible ? el.saveToast : el.markdownStatus, message, isError);
  };
  el.btnEngine.disabled = true;
  el.btnEngine.textContent = "刷新中...";
  try {
    const res = await mutateSnapshot("app_control_engine", {
      ...scopeArgs(),
      action: "refresh_models",
      ...(selectedJobId ? { selected_job_id: selectedJobId } : {}),
    });
    if (!res) return;
    if (res.isError) {
      showModelToast(res.content?.[0]?.text || "刷新模型失败", true);
    } else {
      showModelToast("模型目录已更新");
    }
  } catch (error) {
    showModelToast(String(error), true);
  } finally {
    el.btnEngine.textContent = "刷新模型";
    el.btnEngine.disabled = false;
  }
});

el.scopePills.querySelectorAll<HTMLButtonElement>(".scope-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const next = (btn.dataset.scope as "session" | "all") || "session";
    if (next !== viewScope) {
      viewScope = next;
      resetScopeView();
      void fetchSnapshot(false);
    }
  });
});

el.btnClearHistory.addEventListener("click", async () => {
  if (scopePending || clearingHistory) return;
  clearingHistory = true;
  updateClearHistoryButton();
  try {
    const res = await mutateSnapshot("app_clear_history", scopeArgs(), (result, current) => {
      if (current && !result.isError) {
        selectedJobId = null;
        renderedJobId = null;
        renderedJobWhipCount = null;
      }
    });
    if (res?.isError) showToast(el.saveToast, res.content?.[0]?.text || "清除历史失败", true);
  } catch (error) {
    showToast(el.saveToast, String(error), true);
  } finally {
    clearingHistory = false;
    updateClearHistoryButton();
  }
});

document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeTab = (btn.dataset.tab as DetailTab) || "events";
    updateActiveTab();
    if ((activeTab === "prompts" || activeTab === "response") && initialized && !pendingMutations) {
      void fetchSnapshot(false);
    }
  });
});

el.btnAbortJob.addEventListener("click", async () => {
  const targetId = renderedJobId;
  if (!targetId) return;
  const showAbortToast = (message: string, isError: boolean) => {
    const whipToastVisible = renderedJobId === targetId && !el.jobsView.hidden &&
      el.detailCard.style.display !== "none" && el.whipBox.style.display !== "none";
    showToast(whipToastVisible ? el.whipToast : el.markdownStatus, message, isError);
  };
  el.btnAbortJob.disabled = true;
  try {
    const res = await mutateSnapshot("app_abort_job", {
      ...jobActionArgs(targetId),
      ...(renderedJobWhipCount !== null ? { whip_count: renderedJobWhipCount } : {}),
    });
    if (!res) return;
    const isError = Boolean(res.isError);
    showAbortToast(res.content?.[0]?.text || (isError ? "急停失败" : "已发送急停请求"), isError);
  } catch (error) {
    showAbortToast(String(error), true);
  } finally {
    if (renderedJobId === targetId) el.btnAbortJob.disabled = false;
  }
});

el.btnDeleteJob.addEventListener("click", async () => {
  const targetId = renderedJobId;
  if (!targetId) return;
  el.btnDeleteJob.disabled = true;
  try {
    const res = await mutateSnapshot("app_delete_job", jobActionArgs(targetId), (result, current) => {
      if (result.isError) return;
      whipDraftByJob.delete(targetId);
      if (current && selectedJobId === targetId) selectedJobId = null;
    });
    if (res?.isError) {
      showToast(el.whipToast, res.content?.[0]?.text || "无法删除", true);
      return;
    }
  } catch (error) {
    showToast(el.whipToast, String(error), true);
  } finally {
    if (renderedJobId === targetId) el.btnDeleteJob.disabled = false;
  }
});

el.whipNote.addEventListener("input", () => {
  if (renderedJobId) whipDraftByJob.set(renderedJobId, el.whipNote.value);
});

el.btnSendWhip.addEventListener("click", async () => {
  const note = el.whipNote.value.trim();
  const targetId = renderedJobId;
  if (!note || !targetId) {
    showToast(el.whipToast, "请先输入整改意见", true);
    return;
  }
  el.btnSendWhip.disabled = true;
  try {
    const res = (await app.sendMessage({
      role: "user",
      content: [
        {
          type: "text",
          text: `请调用 Codex 监工的 codex_whip 工具对任务 ${targetId} 抽鞭子返工，具体要求：${note}`,
        },
      ],
    })) as { isError?: boolean } | undefined;
    if (renderedJobId !== targetId) return;
    if (res?.isError) {
      showToast(el.whipToast, "发送被宿主拒绝，内容已保留", true);
      return;
    }
    el.whipNote.value = "";
    whipDraftByJob.delete(targetId);
    showToast(el.whipToast, "已发回对话");
  } catch (e) {
    if (renderedJobId === targetId) showToast(el.whipToast, `发送失败: ${String(e)}`, true);
  } finally {
    if (renderedJobId === targetId) el.btnSendWhip.disabled = false;
  }
});

app.ontoolinput = ({ arguments: args }) => {
  const sid = typeof args?.session_id === "string" && args.session_id.trim() ? args.session_id : null;
  requestedSessionId = sid;
  if (sid) setHostSessionId(sid);
  if (sid && sid !== boundSessionId) {
    resetSessionBinding(null);
  }
  if (sid && sid === boundSessionId && typeof args?.job_id === "string") {
    selectJob(args.job_id);
  }
};

app.ontoolresult = (result) => {
  const sc = result.structuredContent as Pick<Snapshot, "engine" | "settings" | "activeSessionId" | "selectedJob"> | undefined;
  if (result.isError || !sc?.engine || !sc.settings) return;

  const sid = sc.activeSessionId;
  if (requestedSessionId && sid !== requestedSessionId) return;
  if (sid) setHostSessionId(sid);
  const bindsSession = sid && sid !== boundSessionId;
  if (bindsSession) {
    resetSessionBinding(sid, sc.selectedJob?.jobId);
  }
  applyDragonSpeakSettings(sc.settings);
  syncDragonSpeakUi();
  applyMarkdownSettings(sc.settings);
  refreshMarkdownDisplay();
  // Fetch job and board details for the current view.
  if (initialized && (!pendingMutations || bindsSession)) void fetchSnapshot(false);
};

app.onhostcontextchanged = (ctx) => {
  applyHostTheme(ctx);
};

async function init() {
  renderUpdate(null);
  await app.connect();
  applyHostTheme(app.getHostContext());
  const caps = app.getHostCapabilities() as Record<string, unknown> | undefined;
  canSendMessage = Boolean(caps && (caps.message || caps.sendMessage));
  canUpdateModelContext = Boolean(caps && caps.updateModelContext);
  updateActiveTab();
  renderSessionPicker();
  renderBoard(currentSnapshot);
  updateScopeUi();
  syncSettingsUi();
  syncMarkdownUi();
  updateClearHistoryButton();
  initialized = true;
  el.quotaStrip.disabled = false;
  await fetchSnapshot(false);
}

void init();
