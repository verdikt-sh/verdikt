import { relative } from "node:path";

import type { Configuration } from "lint-staged";

import { touchesFirstScreen } from "./first-screen.mts";
import {
  type LintTarget,
  lintTargetOf,
  lintTargets,
  SOURCE,
  workspaceScripts,
} from "./lint-targets.mts";
import { touchesServerCalls } from "./server-calls.mts";

export function oxlintCommands(files: readonly string[]): string[] {
  const targets = lintTargets(workspaceScripts());
  const byTarget = new Map<LintTarget, string[]>();
  for (const file of files.map((path) => relative(process.cwd(), path))) {
    const target = SOURCE.test(file) ? lintTargetOf(file, targets) : null;
    if (target === null) continue;
    byTarget.set(target, [...(byTarget.get(target) ?? []), file]);
  }
  return [...byTarget].map(([target, paths]) =>
    ["oxlint", ...target.flags, "-c", target.config, ...paths].join(" "),
  );
}

const KNIP_INPUT = /(?:^|\/)package\.json$|\.[cm]?[jt]sx?$/u;

export function knipCommands(files: readonly string[]): string[] {
  return files.some((file) => KNIP_INPUT.test(file))
    ? ["pnpm --loglevel silent lint:knip"]
    : [];
}

function firstScreenCommands(files: readonly string[]): string[] {
  return files.some((path) => touchesFirstScreen(relative(process.cwd(), path)))
    ? ["pnpm --loglevel silent lint:first-screen"]
    : [];
}

function serverCallsCommands(files: readonly string[]): string[] {
  return files.some((path) => touchesServerCalls(relative(process.cwd(), path)))
    ? ["pnpm --loglevel silent lint:server-calls"]
    : [];
}

export function checksFor(files: readonly string[]): string[] {
  return [
    `oxfmt --no-error-on-unmatched-pattern ${files.join(" ")}`,
    ...oxlintCommands(files),
    `tsx scripts/lint/personal-info.mts ${files.join(" ")}`,
    ...firstScreenCommands(files),
    ...serverCallsCommands(files),
    ...knipCommands(files),
  ];
}

const config: Configuration = {
  "*": (files) => checksFor(files),
};

export default config;
