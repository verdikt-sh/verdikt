import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { delimiter, resolve } from "node:path";

import { gitWords, mergeBase, PUSH_BASE } from "../lib/pushed.mts";
import { runSideBySide } from "../lib/side-by-side.mts";
import { knipCommands, oxlintCommands } from "./lint-staged.config.mts";

const NAME = "lint-pushed";

const REPO_GUARDS = [
  "test:scripts",
  "lint:docs",
  "lint:personal-info",
  "lint:coverage",
  "lint:css-boundaries",
  "lint:single-consumer-lib",
  "lint:first-screen",
  "lint:server-calls",
  "lint:commands",
  "lint:node-versions",
  "lint:token-contrast",
  "lint:test-isolation",
  "lint:licenses",
];

const RULE_SOURCE =
  /^(?:oxlint-plugins\/|config\/oxlint\/|scripts\/lint\/rule-fixtures)|(?:^|\/)\.oxlintrc[^/]*\.json$|(?:^|\/)package\.json$/u;
const FORMAT_CONFIG = /^\.oxfmtrc\.json$|^package\.json$/u;

const HALF_THE_CORES = Math.max(1, Math.floor(availableParallelism() / 2));

export type PushedLintPlan = {
  together: string[];
  alone: string[];
};

export function pushedLintPlan(files: readonly string[]): PushedLintPlan {
  const guards = REPO_GUARDS.map((script) => `pnpm --silent run ${script}`);
  const rulesChanged = files.some((file) => RULE_SOURCE.test(file));
  const formatChanged = files.some((file) => FORMAT_CONFIG.test(file));
  const format = formatChanged
    ? ["pnpm --silent run format:check"]
    : files.length === 0
      ? []
      : [`oxfmt --check --no-error-on-unmatched-pattern ${files.join(" ")}`];
  const oxlint = rulesChanged ? [] : oxlintCommands(files);
  return {
    together: [...guards, ...knipCommands(files), ...format, ...oxlint],
    alone: rulesChanged
      ? [
          "pnpm --silent run test:plugins",
          "pnpm --silent run lint:rule-fixtures",
          "turbo run lint lint:root --output-logs=errors-only",
        ]
      : [],
  };
}

async function main(): Promise<void> {
  const env = {
    ...process.env,
    PATH: [resolve("node_modules", ".bin"), process.env.PATH].join(delimiter),
  };
  const base = mergeBase();
  if (base === null) {
    console.log(
      `${NAME}: no merge base with ${PUSH_BASE}, running the whole lint`,
    );
    const run = spawnSync("pnpm run lint", {
      shell: true,
      stdio: "inherit",
      env,
    });
    process.exitCode = run.status ?? 1;
    return;
  }
  const files = gitWords([
    "diff",
    "--name-only",
    "--diff-filter=ACMR",
    base,
    "HEAD",
  ])
    .filter((path) => existsSync(path))
    .toSorted();
  console.log(
    `${NAME}: the repo guards, then formatting and linting the ${files.length} file(s) changed since ${PUSH_BASE}`,
  );
  const { together, alone } = pushedLintPlan(files);
  const failed = await runSideBySide(together, {
    env,
    limit: HALF_THE_CORES,
    print: (output) => process.stdout.write(output),
  });
  for (const command of alone) {
    const run = spawnSync(command, { shell: true, stdio: "inherit", env });
    if (run.status !== 0) failed.push(command);
  }
  for (const command of failed) {
    console.error(`${NAME}: \`${command}\` failed`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === import.meta.filename) await main();
