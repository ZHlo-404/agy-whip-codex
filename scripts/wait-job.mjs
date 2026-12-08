import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { boardKey, readBoard } from "../src/board-store.mjs";

const terminalStatuses = new Set(["completed", "failed", "aborted"]);
const transientErrors = new Set(["ENOENT", "EBUSY", "EPERM", "EACCES"]);

function parseCounter(value) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error("Expected a nonnegative integer counter.");
  }
  return Number(value);
}

function jobSpec(jobId, whip) {
  if (!/^[a-zA-Z0-9_-]+$/.test(jobId ?? "")) throw new Error("Invalid job ID.");
  const whipCount = parseCounter(whip);
  return { jobId, whipCount, name: `${jobId}.w${whipCount}.json` };
}

function readOptions() {
  const { values } = parseArgs({
    options: {
      "data-dir": { type: "string" },
      job: { type: "string" },
      whip: { type: "string" },
      jobs: { type: "string" },
      mode: { type: "string", default: "all" },
      "board-session": { type: "string" },
      "board-since": { type: "string" },
      timeout: { type: "string", default: "900" },
    },
  });
  const { "data-dir": dataDir, job, jobs, whip, mode, timeout, "board-session": sessionId } = values;
  const timeoutMs = Number(timeout) * 1000;
  if (!dataDir?.trim() || (job === undefined) === (jobs === undefined) ||
      (jobs !== undefined && whip !== undefined) || !["any", "all"].includes(mode) ||
      (sessionId === undefined && values["board-since"] !== undefined) ||
      !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
    throw new Error("Invalid waiter arguments.");
  }
  const specs = job !== undefined ? [jobSpec(job, whip ?? "0")] : jobs.split(",").map((entry) => {
    const [id, count, ...extra] = entry.split(":");
    if (count === undefined || extra.length) throw new Error("Expected jobId:whip entries.");
    return jobSpec(id, count);
  });
  if (new Set(specs.map(({ name }) => name)).size !== specs.length) {
    throw new Error("Duplicate job and whip entry.");
  }
  const board = sessionId === undefined ? null : {
    sessionId,
    sinceSeq: parseCounter(values["board-since"] ?? "0"),
    name: `board.${boardKey(sessionId)}.json`,
  };
  return { dataDir, specs, single: job !== undefined, mode, board, timeoutMs };
}

function readSignal(dir, name) {
  const file = path.join(dir, name);
  try {
    if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (!(error instanceof SyntaxError) && !transientErrors.has(error.code)) throw error;
  }
}

function readBoardAlert(dataDir, dir, board) {
  const signal = readSignal(dir, board.name);
  if (signal?.sessionId !== board.sessionId || !(signal.seq > board.sinceSeq)) return;
  // A newer note can replace the signal before the watcher handles an alert.
  const { messages } = readBoard(dataDir, board.sessionId, { sinceSeq: board.sinceSeq });
  const message = messages.find(({ to, type }) => to === "overseer" || type === "blocker" || type === "question");
  if (message) return { trigger: "board_alert", sessionId: board.sessionId, seq: message.seq, lastMessage: message };
}

async function waitForSignal({ dataDir, specs, single, mode, board, timeoutMs }) {
  const dir = path.join(dataDir, "signals");
  const names = new Set(specs.map(({ name }) => name));
  if (board) names.add(board.name);

  function readResult() {
    const completed = [];
    const pending = [];
    for (const { jobId, whipCount, name } of specs) {
      const signal = readSignal(dir, name);
      if (signal?.jobId === jobId && signal.whipCount === whipCount && terminalStatuses.has(signal.status)) {
        completed.push(signal);
      } else {
        pending.push({ jobId, whipCount });
      }
    }
    if (single && completed.length) return completed[0];
    if (!single && mode === "all" && !pending.length) return { mode, completed };
    if (!single && mode === "any" && completed.length) return { mode, completed, pending };
    if (board) return readBoardAlert(dataDir, dir, board);
  }

  const existing = readResult();
  if (existing) return existing;

  fs.mkdirSync(dir, { recursive: true });
  return new Promise((resolve, reject) => {
    let watcher;
    let fallback;
    let timeout;

    function finish(signal, error) {
      watcher?.close();
      clearInterval(fallback);
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve(signal);
    }

    function check(deadline = false) {
      try {
        const signal = readResult();
        if (signal || deadline) finish(signal);
      } catch (error) {
        finish(undefined, error);
      }
    }

    try {
      watcher = fs.watch(dir, (_event, changedFile) => {
        if (!changedFile || names.has(changedFile)) check();
      });
      watcher.on("error", () => watcher.close());
    } catch {
      // The periodic read also works when the filesystem cannot be watched.
    }
    fallback = setInterval(check, 5000);
    timeout = setTimeout(() => check(true), timeoutMs);
    check();
  });
}

try {
  const options = readOptions();
  const signal = await waitForSignal(options);
  if (signal) {
    console.log(JSON.stringify(signal));
  } else {
    const jobs = options.specs.map(({ jobId, whipCount }) => `${jobId} (whip ${whipCount})`).join(", ");
    console.error(`Timed out waiting for ${jobs} after ${options.timeoutMs / 1000}s.`);
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error.message);
  console.error("Usage: node scripts/wait-job.mjs --data-dir <dir> (--job <id> [--whip <n>] | --jobs <id:n,...> [--mode any|all]) [--board-session <id> --board-since <seq>] [--timeout <sec>]");
  process.exitCode = 1;
}
