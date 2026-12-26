import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const NAME = "plan";
const PULL_REQUEST = "pull_request";
const RELEASE_BRANCH = "release-please--";

export const HEAVY_JOBS = ["unit", "integration", "e2e"];
export const MACOS_JOB = "e2e-macos";

const REACHES_NO_TEST = [
  /^docs\//u,
  /^[^/]+\.md$/u,
  /(?:^|\/)GLOSSARY\.md$/u,
  /^\.github\/(?!ISSUE_TEMPLATE\/|actions\/|workflows\/ci\.yml$)/u,
  /^oxlint-plugins\//u,
  /^config\/oxlint\//u,
  /^scripts\/(?:lint|github|perf)\//u,
];
const REACHES_NO_CONTAINER_TEST = [/^apps\/(?:web|desktop)\//u];

export type Run = {
  event: string;
  headBranch: string;
  files: readonly string[];
};

function allMatch(
  files: readonly string[],
  patterns: readonly RegExp[],
): boolean {
  return files.every((file) => patterns.some((pattern) => pattern.test(file)));
}

export function reachesNoTest(files: readonly string[]): boolean {
  return files.length > 0 && allMatch(files, REACHES_NO_TEST);
}

export function skippedJobs({ event, headBranch, files }: Run): string[] {
  if (event !== PULL_REQUEST) return [];
  if (headBranch.startsWith(RELEASE_BRANCH)) return [MACOS_JOB];
  if (reachesNoTest(files)) return [...HEAVY_JOBS, MACOS_JOB];
  const noContainer =
    files.length > 0 &&
    allMatch(files, [...REACHES_NO_TEST, ...REACHES_NO_CONTAINER_TEST]);
  return noContainer ? ["integration", MACOS_JOB] : [MACOS_JOB];
}

function changedFiles(): string[] {
  return execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD"],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter((path) => path !== "");
}

if (process.argv[1] === import.meta.filename) {
  const event = process.env.EVENT ?? "";
  const files = event === PULL_REQUEST ? changedFiles() : [];
  const skipped = skippedJobs({
    event,
    headBranch: process.env.HEAD_BRANCH ?? "",
    files,
  });
  console.log(`${NAME}: ${files.length} file(s) changed by this pull request`);
  console.log(`${NAME}: skipped: ${skipped.join(", ") || "nothing"}`);
  const output = process.env.GITHUB_OUTPUT;
  if (output !== undefined) {
    appendFileSync(output, `skip=${JSON.stringify(skipped)}\n`);
  }
}
