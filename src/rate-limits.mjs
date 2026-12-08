const STALE_AFTER_MS = 15 * 60_000;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function positiveNumber(value) {
  return Number.isFinite(value) && value > 0 ? value : null;
}

function timestamp(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function order(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function normalizeWindow(raw, observedAtMs) {
  if (!isRecord(raw) || !Number.isFinite(raw.usedPercent)) return null;
  const usedPercent = Math.max(0, Math.min(100, raw.usedPercent));
  return {
    remainingPercent: Math.round(100 - usedPercent),
    windowDurationMins: positiveNumber(raw.windowDurationMins),
    resetsAt: positiveNumber(raw.resetsAt),
    observedAtMs,
  };
}

export function normalizeRateLimitsPayload(raw, { observedAtMs = Date.now(), isPartial = false } = {}) {
  const selected = raw?.rateLimitsByLimitId?.codex ?? raw?.rateLimits;
  if (!isRecord(selected) || (selected.limitId != null && selected.limitId !== "codex")) {
    return { status: "invalid" };
  }

  const primary = normalizeWindow(selected.primary, observedAtMs);
  const secondary = normalizeWindow(selected.secondary, observedAtMs);
  const credits = isRecord(selected.credits)
    ? { hasCredits: Boolean(selected.credits.hasCredits), unlimited: Boolean(selected.credits.unlimited) }
    : null;
  const planType = typeof selected.planType === "string" && selected.planType.trim()
    ? selected.planType.trim().toUpperCase().slice(0, 32)
    : null;
  const rawResetCount = raw?.rateLimitResetCredits?.availableCount;
  const resetCreditsCount = Number.isSafeInteger(rawResetCount) && rawResetCount >= 0 ? rawResetCount : null;
  const meta = planType !== null || resetCreditsCount !== null ? { planType, resetCreditsCount } : null;
  const emptyFullRead = !isPartial && selected.primary == null && selected.secondary == null;
  if (!primary && !secondary && !credits && !meta && !emptyFullRead) return { status: "invalid" };

  const bucket = {};
  if (!isPartial || primary !== null) bucket.primary = primary;
  if (!isPartial || secondary !== null) bucket.secondary = secondary;
  if (!isPartial || credits !== null) bucket.credits = credits;
  if (!isPartial || meta !== null) bucket.meta = meta;
  return { status: "ok", bucket, partial: Boolean(isPartial) };
}

function sanitizeWindow(raw) {
  if (!isRecord(raw) || !Number.isInteger(raw.remainingPercent) || raw.remainingPercent < 0 ||
      raw.remainingPercent > 100 || timestamp(raw.observedAtMs) === null || order(raw.order) === null) return null;
  return {
    remainingPercent: raw.remainingPercent,
    windowDurationMins: positiveNumber(raw.windowDurationMins),
    resetsAt: positiveNumber(raw.resetsAt),
    observedAtMs: raw.observedAtMs,
    order: raw.order,
  };
}

function sanitizeCredits(raw) {
  if (!isRecord(raw) || typeof raw.hasCredits !== "boolean" || typeof raw.unlimited !== "boolean" ||
      order(raw.order) === null) return null;
  return { hasCredits: raw.hasCredits, unlimited: raw.unlimited, order: raw.order };
}

function sanitizeMeta(raw) {
  if (!isRecord(raw) || order(raw.order) === null) return null;
  const planType = typeof raw.planType === "string" && raw.planType.trim()
    ? raw.planType.trim().toUpperCase().slice(0, 32)
    : null;
  const resetCreditsCount = Number.isSafeInteger(raw.resetCreditsCount) && raw.resetCreditsCount >= 0
    ? raw.resetCreditsCount
    : null;
  if (planType === null && resetCreditsCount === null) return null;
  return { planType, resetCreditsCount, order: raw.order };
}

export function sanitizeRateLimitsRecord(raw) {
  const samples = raw?.samples;
  const refresh = raw?.refresh;
  const primary = sanitizeWindow(samples?.primary);
  const secondary = sanitizeWindow(samples?.secondary);
  const credits = sanitizeCredits(samples?.credits);
  const meta = sanitizeMeta(samples?.meta);
  const status = ["available", "unsupported"].includes(samples?.status) ? samples.status : "unknown";
  return {
    schemaVersion: 1,
    nextOrder: Math.max(order(raw?.nextOrder) ?? 0, order(refresh?.order) ?? 0, primary?.order ?? 0, secondary?.order ?? 0, credits?.order ?? 0, meta?.order ?? 0),
    samples: { status, primary, secondary, credits, meta },
    refresh: {
      order: order(refresh?.order) ?? 0,
      lastAttemptAtMs: timestamp(refresh?.lastAttemptAtMs),
      lastSuccessAtMs: timestamp(refresh?.lastSuccessAtMs),
      nextAttemptAtMs: timestamp(refresh?.nextAttemptAtMs),
      failureCount: order(refresh?.failureCount) ?? 0,
    },
  };
}

export function buildQuotaView(record, nowMs = Date.now()) {
  const { samples, refresh } = sanitizeRateLimitsRecord(record);
  function windowView(sample) {
    if (!sample) return null;
    const { remainingPercent, windowDurationMins, resetsAt, observedAtMs } = sample;
    return {
      remainingPercent,
      usedPercent: Math.max(0, Math.min(100, 100 - remainingPercent)),
      windowDurationMins,
      resetsAt,
      observedAtMs,
      resetPassed: resetsAt != null && nowMs / 1000 >= resetsAt,
    };
  }

  const primary = windowView(samples.primary);
  const secondary = windowView(samples.secondary);
  const credits = samples.credits && { hasCredits: samples.credits.hasCredits, unlimited: samples.credits.unlimited };
  const planType = samples.meta?.planType ?? null;
  const resetCreditsCount = samples.meta?.resetCreditsCount ?? null;
  const observedTimes = [primary, secondary].filter(Boolean).map((window) => window.observedAtMs);
  const updatedAtMs = observedTimes.length ? Math.max(...observedTimes) : refresh.lastSuccessAtMs;

  let status = samples.status;
  if (status !== "unsupported") {
    const anyWindowStale = [primary, secondary].some((win) => win && (win.resetPassed || nowMs - win.observedAtMs > STALE_AFTER_MS));
    if (!primary && !secondary) status = "unknown";
    else if (anyWindowStale) {
      status = "stale";
    } else status = "available";
  }
  return { status, primary, secondary, credits, planType, resetCreditsCount, updatedAtMs };
}

const QUOTA_ERROR_PATTERNS = [
  /usage[_\s-]?limit/i,
  /rate[_\s-]?limit/i,
  /quota.*(?:exceed|exhaust|limit|reach|zero)/i,
  /insufficient[_\s-]?quota/i,
  /out of (?:credits|usage|quota)/i,
  /weekly.*limit/i,
  /5[\s-]?hour.*limit/i,
  /too many requests/i,
  /\b429\b/,
];

export function isQuotaExhaustedError(error) {
  const msg = typeof error === "string" ? error : String(error?.message ?? error ?? "");
  return Boolean(msg) && QUOTA_ERROR_PATTERNS.some((re) => re.test(msg));
}
