import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const NUMERIC = /^[0-9]+$/;
const REPO_SLUG = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}$/;
const CACHE_TTL_MS = 6 * 3600_000;
const BACKOFF_BASE_MS = 15 * 60_000;

export function parseSemver(input, { allowLeadingV = false } = {}) {
  if (typeof input !== "string") return null;
  const canonical = allowLeadingV && input.startsWith("v") ? input.slice(1) : input;
  const match = SEMVER.exec(canonical);
  if (!match || match[0] !== canonical) return null;
  const prerelease = match[4]?.split(".") ?? [];
  if (prerelease.some((identifier) => identifier.length > 1 && identifier.startsWith("0") && NUMERIC.test(identifier))) {
    return null;
  }
  // Preserve precision for numeric components beyond JavaScript's safe integer range.
  const [major, minor, patch] = match.slice(1, 4).map((part) => {
    const number = Number(part);
    return Number.isSafeInteger(number) ? number : part;
  });
  return { major, minor, patch, prerelease, canonical };
}

function compareValue(a, b) {
  return a === b ? 0 : a < b ? -1 : 1;
}

function compareNumeric(a, b) {
  const left = String(a);
  const right = String(b);
  return compareValue(left.length, right.length) || compareValue(left, right);
}

export function compareSemver(a, b) {
  const left = typeof a === "string" ? parseSemver(a) : a;
  const right = typeof b === "string" ? parseSemver(b) : b;
  if (!left || !right) throw new TypeError("Expected two semantic versions.");

  for (const field of ["major", "minor", "patch"]) {
    const comparison = compareNumeric(left[field], right[field]);
    if (comparison) return comparison;
  }

  const first = left.prerelease;
  const second = right.prerelease;
  if (!first.length || !second.length) return compareValue(Boolean(second.length), Boolean(first.length));
  for (let i = 0; i < Math.min(first.length, second.length); i += 1) {
    const aNumeric = NUMERIC.test(first[i]);
    const bNumeric = NUMERIC.test(second[i]);
    const comparison = aNumeric && bNumeric ? compareNumeric(first[i], second[i]) :
      compareValue(bNumeric, aNumeric) || compareValue(first[i], second[i]);
    if (comparison) return comparison;
  }
  return compareValue(first.length, second.length);
}

export function isUpdateAvailable(currentVersion, latestTag) {
  const current = parseSemver(currentVersion);
  const latest = parseSemver(latestTag, { allowLeadingV: true });
  return Boolean(current && latest && !latest.prerelease.length && compareSemver(latest, current) > 0);
}

function validRepoSlug(slug) {
  return typeof slug === "string" && REPO_SLUG.exec(slug)?.[0] === slug && !/\/(?:\.|\.\.)$/.test(slug);
}

export function parseGithubRepoSlug(repositoryField, fallback = "kingrichsound/agy-whip-codex") {
  const value = typeof repositoryField === "string" ? repositoryField : repositoryField?.url;
  if (typeof value !== "string") return fallback;
  const source = value.trim();
  const hosted = /^(?:(?:git\+)?(?:https?|ssh|git):\/\/(?:git@)?github\.com\/|git@github\.com:|github:)(.*)$/i.exec(source);
  const slug = (hosted?.[1] ?? source).replace(/\/$/, "").replace(/\.git$/i, "");
  return validRepoSlug(slug) ? slug : fallback;
}

export function validateReleaseUrl(rawUrl, repoSlug, tagName) {
  if (typeof rawUrl !== "string" || !validRepoSlug(repoSlug) || typeof tagName !== "string" || !tagName) return null;
  try {
    const url = new URL(rawUrl);
    const rawOrigin = /^https:\/\/github\.com(?=\/)/i.exec(rawUrl)?.[0];
    if (!rawOrigin || url.origin !== "https://github.com" || rawUrl.slice(rawOrigin.length) !== url.pathname) return null;
    const tagPath = `/${repoSlug}/releases/tag/`;
    const rawPath = tagPath + tagName;
    const encodedPath = tagPath + encodeURIComponent(tagName);
    return url.pathname === rawPath || url.pathname === encodedPath ? url.href : null;
  } catch {
    return null;
  }
}

function timestamp(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function readRelease(raw, repoSlug) {
  const version = parseSemver(raw?.tagName, { allowLeadingV: true });
  if (!version || version.prerelease.length) return null;
  const releaseUrl = validateReleaseUrl(raw.releaseUrl, repoSlug, raw.tagName);
  return releaseUrl ? { tagName: raw.tagName, latestVersion: version.canonical, releaseUrl } : null;
}

function retryDeadline(headers, receiptMs) {
  const retryAfter = headers?.get?.("Retry-After");
  const retryAt = retryAfter && (NUMERIC.test(retryAfter) ? receiptMs + Number(retryAfter) * 1000 : Date.parse(retryAfter));
  const remaining = headers?.get?.("x-ratelimit-remaining");
  const reset = remaining === "0" ? headers?.get?.("x-ratelimit-reset") : null;
  const resetAt = reset && NUMERIC.test(reset) ? Number(reset) * 1000 : null;
  return Math.max(timestamp(retryAt) ?? 0, timestamp(resetAt) ?? 0);
}

export function createUpdateChecker({ dataDir, instanceId, currentVersion, repoSlug, env = process.env, fetchImpl = globalThis.fetch }) {
  const cacheFile = path.join(dataDir, "update-check.json");
  const current = parseSemver(currentVersion);
  let inFlight = false;
  let unsavedRecord;

  function isDisabled() {
    return env.CODEX_OVERSEER_DISABLE_UPDATE_CHECK === "1";
  }

  function readRecord() {
    if (unsavedRecord) return unsavedRecord;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    } catch {
      return null;
    }
    if (!raw || raw.repoSlug !== repoSlug) return null;
    const release = readRelease(raw, repoSlug);
    const negativeCache = raw.tagName === null && raw.releaseUrl === null;
    return {
      ...(release ?? { tagName: null, latestVersion: null, releaseUrl: null }),
      checkedAtMs: release || negativeCache ? timestamp(raw.checkedAtMs) : null,
      nextAttemptAtMs: timestamp(raw.nextAttemptAtMs),
      failureCount: Number.isSafeInteger(raw.failureCount) && raw.failureCount >= 0 ? raw.failureCount : 0,
    };
  }

  async function saveRecord(record) {
    unsavedRecord = record;
    const owner = typeof instanceId === "string" && /^[A-Za-z0-9_-]+$/.test(instanceId) ? instanceId : "tmp";
    const tmp = `${cacheFile}.${owner}.${crypto.randomBytes(8).toString("hex")}.tmp`;
    let created = false;
    try {
      await fs.promises.mkdir(path.dirname(cacheFile), { recursive: true });
      const file = await fs.promises.open(tmp, "wx");
      created = true;
      try {
        await file.writeFile(JSON.stringify({ repoSlug, ...record }));
      } finally {
        await file.close();
      }
      await fs.promises.rename(tmp, cacheFile);
      unsavedRecord = undefined;
    } catch {
      if (created) await fs.promises.rm(tmp, { force: true }).catch(() => {});
    }
  }

  function getUpdateView({ dismissedVersion = "" } = {}) {
    const disabled = isDisabled();
    const record = disabled ? null : readRecord();
    const { latestVersion = null, checkedAtMs = null, releaseUrl } = record ?? {};
    let status = disabled ? "disabled" : "unknown";
    if (current && latestVersion) {
      const comparison = compareSemver(latestVersion, current);
      status = comparison > 0 ? "update_available" : comparison < 0 ? "ahead" : "up_to_date";
    }
    const availableUpdate = status === "update_available" && dismissedVersion !== latestVersion
      ? { version: latestVersion, releaseUrl }
      : null;
    return { currentVersion, latestVersion, status, checkedAtMs, availableUpdate };
  }

  async function check(nowMs, previous) {
    let response;
    let release;
    try {
      response = await fetchImpl(`https://api.github.com/repos/${repoSlug}/releases/latest`, {
        signal: AbortSignal.timeout(5000),
        headers: { "User-Agent": "codex-overseer", Accept: "application/vnd.github+json" },
      });
      if (response.ok) {
        const payload = await response.json();
        if (!payload?.draft && !payload?.prerelease) {
          release = readRelease({ tagName: payload?.tag_name, releaseUrl: payload?.html_url }, repoSlug);
        }
      }
    } catch {
      // Network and response parsing failures share the same retry schedule.
    }
    const receiptMs = Date.now();
    const latestOnDisk = readRecord();
    if (release || response?.status === 404) {
      if (latestOnDisk?.checkedAtMs != null && latestOnDisk.checkedAtMs > nowMs) return;
      await saveRecord({
        ...(release ?? { tagName: null, latestVersion: null, releaseUrl: null }),
        checkedAtMs: nowMs,
        nextAttemptAtMs: null,
        failureCount: 0,
      });
      return;
    }
    if (latestOnDisk?.checkedAtMs != null && latestOnDisk.checkedAtMs >= nowMs) return;
    const base = latestOnDisk ?? previous;
    const failureCount = Math.min(Number.MAX_SAFE_INTEGER, (base?.failureCount ?? 0) + 1);
    const backoff = Math.min(CACHE_TTL_MS, BACKOFF_BASE_MS * 2 ** failureCount);
    await saveRecord({
      tagName: null, latestVersion: null, releaseUrl: null, checkedAtMs: null,
      ...base,
      failureCount,
      nextAttemptAtMs: Math.max(receiptMs + backoff, retryDeadline(response?.headers, receiptMs)),
    });
  }

  function maybeScheduleCheck(nowMs = Date.now()) {
    if (isDisabled() || inFlight || !validRepoSlug(repoSlug) || timestamp(nowMs) === null) return;
    const record = readRecord();
    if (record?.nextAttemptAtMs > nowMs || (record?.checkedAtMs != null && nowMs - record.checkedAtMs < CACHE_TTL_MS)) return;
    inFlight = true;
    void check(nowMs, record).catch(() => {}).finally(() => { inFlight = false; });
  }

  return { isDisabled, getUpdateView, maybeScheduleCheck };
}
