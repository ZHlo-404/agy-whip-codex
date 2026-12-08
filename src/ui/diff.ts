import { escapeHtml } from "./html.ts";

export const LIVE_DIFF_HEADER = "[当前工作区实时 Diff]";
export const DIFF_TRUNCATION_PREFIX = "... [diff 已截断";

const FILE_HEADER = /^(?:index |--- |\+\+\+ |new file mode |deleted file mode |old mode |new mode |(?:rename|copy) (?:from|to) |(?:dis)?similarity index |Binary files |GIT binary patch$)/;
const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
const STAT_LINE = /^(.*\|[ \t]+\d+[ \t]+)([+-]+)([ \t]*)$/;

export function renderDiff(text: string): string {
  const lines = text.split(/\r?\n/);
  const isUnified = lines.some((line) => line.startsWith("diff --git ") || line.startsWith("@@ "));
  let inHunk = false;
  let oldRemaining = 0;
  let newRemaining = 0;

  return lines.map((line) => {
    let style = "diff-ctx";
    let content = escapeHtml(line);
    if (line === LIVE_DIFF_HEADER || line.startsWith(DIFF_TRUNCATION_PREFIX) ||
        line === "\\ No newline at end of file") {
      style = "diff-meta";
    } else if (isUnified) {
      if (line.startsWith("diff --git ")) {
        inHunk = false;
        style = "diff-file";
      } else if (line.startsWith("@@ ")) {
        const counts = HUNK_HEADER.exec(line);
        // Keep coloring unrecognized hunks until the next hunk or git file header.
        oldRemaining = counts ? Number(counts[1] ?? 1) : Infinity;
        newRemaining = counts ? Number(counts[2] ?? 1) : Infinity;
        inHunk = oldRemaining > 0 || newRemaining > 0;
        style = "diff-hunk";
      } else if (inHunk) {
        if (line.startsWith("+")) {
          style = "diff-add";
          newRemaining = Math.max(0, newRemaining - 1);
        } else if (line.startsWith("-")) {
          style = "diff-del";
          oldRemaining = Math.max(0, oldRemaining - 1);
        } else if (line === "" || line.startsWith(" ")) {
          oldRemaining = Math.max(0, oldRemaining - 1);
          newRemaining = Math.max(0, newRemaining - 1);
        }
        inHunk = oldRemaining > 0 || newRemaining > 0;
      } else if (FILE_HEADER.test(line)) {
        style = "diff-header";
      } else if (line.startsWith("+") && !line.startsWith("+++")) {
        style = "diff-add";
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        style = "diff-del";
      }
    } else {
      const stat = STAT_LINE.exec(line);
      if (stat) {
        const [, label, bars, trailingSpace] = stat;
        content = escapeHtml(label) + bars.replace(/\++|-+/g, (bar) =>
          `<span class="diff-stat-${bar[0] === "+" ? "add" : "del"}">${bar}</span>`) + trailingSpace;
      }
    }
    return `<div class="diff-line ${style}">${content}</div>`;
  }).join("");
}

export function fileStatusClass(status: string): string {
  if (/[RC]/.test(status)) return "file-renamed";
  if (status.includes("D")) return "file-deleted";
  if (status === "??" || status.includes("A")) return "file-added";
  return "";
}
