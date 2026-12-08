import os from "node:os";
import path from "node:path";

const GENERIC_LEAVES = new Set([
  "src", "app", "apps", "packages", "pkg", "lib", "dist", "build", "server", "client", "web", "ui", "docs", "test", "tests",
]);

export function formatJobWorkspace(job, { includePaths = true, homeDir = os.homedir(), platform = process.platform } = {}) {
  let kind = "unavailable";
  let labelPath;
  let copyPath;
  if (job?.worktreePreparing) {
    if (job.status === "running") {
      kind = "preparing";
      labelPath = copyPath = job.originRepoRoot || job.cwd;
    }
  } else if (!job?.worktreeCleanupOwner) {
    if (job?.originRepoRoot && job.worktreePath && job.cwd === job.worktreePath) {
      kind = "worktree";
      labelPath = job.originRepoRoot;
      copyPath = job.worktreePath;
    } else if (job?.originRepoRoot && !job.worktreePath) {
      kind = "cleaned";
      labelPath = copyPath = job.originRepoRoot;
    } else if (job?.cwd && (!job.worktreePath || job.cwd === job.worktreePath)) {
      kind = "direct";
      labelPath = copyPath = job.cwd;
    }
  }

  if (!includePaths || kind === "unavailable" || typeof copyPath !== "string" || !copyPath) return { kind };

  const windows = platform === "win32";
  const paths = windows ? path.win32 : path.posix;
  function trimSeparators(value) {
    const root = paths.parse(value).root;
    return root + value.slice(root.length).replace(windows ? /[\\/]+$/ : /\/+$/, "");
  }

  const labelSource = trimSeparators(typeof labelPath === "string" ? labelPath : copyPath);
  const { root, dir, base } = paths.parse(labelSource);
  const parent = dir === root ? "" : paths.basename(dir);
  const hasMeaningfulParent = parent && parent !== "." && parent !== "..";
  const label = hasMeaningfulParent && GENERIC_LEAVES.has(base.toLowerCase()) ? `${parent}/${base}` : base || labelSource;

  const pathForMatch = windows ? copyPath.replaceAll("/", "\\") : copyPath;
  const homeForMatch = typeof homeDir === "string" ? trimSeparators(windows ? homeDir.replaceAll("/", "\\") : homeDir) : "";
  const windowsCaseFold = windows &&
    ((/^[A-Za-z]:\\/.test(pathForMatch) && /^[A-Za-z]:\\/.test(homeForMatch)) ||
      (/^\\\\[^\\]+\\[^\\]+/.test(pathForMatch) && /^\\\\[^\\]+\\[^\\]+/.test(homeForMatch)));
  const candidate = windowsCaseFold ? pathForMatch.toLowerCase() : pathForMatch;
  const home = windowsCaseFold ? homeForMatch.toLowerCase() : homeForMatch;
  let shortPath = copyPath;
  const hasRelativeComponents = candidate.split(paths.sep).some((part) => part === "." || part === "..");
  if (home && paths.isAbsolute(homeForMatch) && !hasRelativeComponents && trimSeparators(pathForMatch) !== paths.parse(pathForMatch).root) {
    if (trimSeparators(candidate) === home) shortPath = "~";
    else if (candidate.startsWith(home.endsWith(paths.sep) ? home : home + paths.sep)) {
      const suffix = copyPath.slice(homeForMatch.length);
      shortPath = "~" + (home.endsWith(paths.sep) ? paths.sep : "") + suffix;
    }
  }
  return { kind, label, shortPath, copyPath };
}
