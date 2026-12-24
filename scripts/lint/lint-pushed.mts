import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, resolve } from "node:path";

import { knipCommands, oxlintCommands } from "./lint-staged.config.mts";

const NAME = "lint-pushed";
const BASE = "origin/main";

const REPO_GUARDS = [
  "lint:docs",
  "lint:personal-info",
  "lint:coverage",
  "lint:css-boundaries",
  "lint:single-consumer-lib",
  "lint:first-screen",
  "lint:node-versions",
  "lint:token-contrast",
  "lint:test-isolation",
  "lint:licenses",
  "test:scripts",
];

const RULE_SOURCE =
  /^(?:oxlint-plugins\/|config\/oxlint\/|scripts\/lint\/rule-fixtures)|(?:^|\/)\.oxlintrc[^/]*\.json$|(?:^|\/)package\.json$/u;
const FORMAT_CONFIG = /^\.oxfmtrc\.json$|^package\.json$/u;

export function pushedLintPlan(files: readonly string[]): string[] {
  const guards = REPO_GUARDS.map((script) => `pnpm --silent run ${script}`);
  const rulesChanged = files.some((file) => RULE_SOURCE.test(file));
  const formatChanged = files.some((file) => FORMAT_CONFIG.test(file));
  const format = formatChanged
    ? ["pnpm --silent run format:check"]
    : files.length === 0
      ? []
      : [`oxfmt --check --no-error-on-unmatched-pattern ${files.join(" ")}`];
  const oxlint = rulesChanged
    ? [
        "pnpm --silent run test:plugins",
        "pnpm --silent run lint:rule-fixtures",
        "turbo run lint lint:root --output-logs=errors-only",
      ]
    : oxlintCommands(files);
  return [...guards, ...format, ...oxlint, ...knipCommands(files)];
}

function gitFiles(args: string[]): string[] {
  return execFileSync("git", [...args, "-z"], { encoding: "utf8" })
    .split("\0")
    .filter((path) => path !== "");
}

function mergeBase(): string | null {
  const run = spawnSync("git", ["merge-base", "HEAD", BASE], {
    encoding: "utf8",
  });
  return run.status === 0 ? run.stdout.trim() : null;
}

function main(): void {
  const env = {
    ...process.env,
    PATH: [resolve("node_modules", ".bin"), process.env.PATH].join(delimiter),
  };
  const base = mergeBase();
  if (base === null) {
    console.log(`${NAME}: no merge base with ${BASE}, running the whole lint`);
    const run = spawnSync("pnpm run lint", {
      shell: true,
      stdio: "inherit",
      env,
    });
    process.exitCode = run.status ?? 1;
    return;
  }
  const files = gitFiles([
    "diff",
    "--name-only",
    "--diff-filter=ACMR",
    base,
    "HEAD",
  ])
    .filter((path) => existsSync(path))
    .toSorted();
  console.log(
    `${NAME}: the repo guards, then formatting and linting the ${files.length} file(s) changed since ${BASE}`,
  );
  for (const command of pushedLintPlan(files)) {
    const run = spawnSync(command, { shell: true, stdio: "inherit", env });
    if (run.status !== 0) {
      console.error(`${NAME}: \`${command}\` failed`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] === import.meta.filename) main();
