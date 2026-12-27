import { spawnSync } from "node:child_process";

import { reachesNoTest } from "../ci/plan.mts";
import { gitWords, mergeBase, PUSH_BASE } from "../lib/pushed.mts";

const NAME = "test-pushed";
const DELETED = "D";
const CODE = /^(?:apps|packages)\/[^/]+\/(?:src|scripts|test|e2e)\/.+\.tsx?$/u;
const SPEC = /\.spec\.tsx?$/u;
const LOADED_WITHOUT_IMPORT = /^(?:apps|packages)\/[^/]+\/test\//u;

export type Change = { status: string; path: string };

export type TestPlan =
  | { run: "none"; because: string }
  | { run: "related" }
  | { run: "all"; because: string };

function reachIsKnown({ path }: Change): boolean {
  if (!CODE.test(path)) return false;
  return SPEC.test(path) || !LOADED_WITHOUT_IMPORT.test(path);
}

export function testPlan(changes: readonly Change[]): TestPlan {
  const reaching = changes.filter(({ path }) => !reachesNoTest([path]));
  if (reaching.length === 0) {
    return { run: "none", because: "nothing a unit test reads changed" };
  }
  const unknown = reaching.find((change) => !reachIsKnown(change));
  if (unknown !== undefined) {
    const what = unknown.status === DELETED ? "deleted" : "changed";
    return { run: "all", because: `${unknown.path} was ${what}` };
  }
  if (reaching.every(({ status }) => status === DELETED)) {
    return { run: "none", because: "the code changes are only deletions" };
  }
  return { run: "related" };
}

export function changesIn(words: readonly string[]): Change[] {
  return words.flatMap((status, index) => {
    const path = words[index + 1];
    return index % 2 === 0 && path !== undefined ? [{ status, path }] : [];
  });
}

function run(command: string, args: string[]): void {
  const { status } = spawnSync(command, args, { stdio: "inherit" });
  process.exitCode = status ?? 1;
}

function runAll(because: string): void {
  console.log(`${NAME}: ${because}: running every unit test`);
  run("pnpm", ["run", "test"]);
}

function main(): void {
  const base = mergeBase();
  if (base === null) {
    runAll(`no merge base with ${PUSH_BASE}`);
    return;
  }
  const plan = testPlan(
    changesIn(
      gitWords(["diff", "--name-status", "--no-renames", base, "HEAD"]),
    ),
  );
  if (plan.run === "all") {
    runAll(plan.because);
    return;
  }
  if (plan.run === "none") {
    console.log(`${NAME}: ${plan.because}: running no unit test`);
    return;
  }
  console.log(
    `${NAME}: running the unit tests that import a file changed since ${PUSH_BASE}`,
  );
  run("pnpm", [
    "exec",
    "turbo",
    "run",
    "test",
    "--continue",
    "--concurrency=2",
    `--filter=...[${base}]`,
    "--",
    `--changed=${base}`,
  ]);
}

if (process.argv[1] === import.meta.filename) main();
