import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";

import ts from "@typescript/typescript6";

import {
  isJsonObject,
  objectField,
  stringField,
  stringsField,
} from "../lib/json.mts";

export interface OxlintRun {
  config: string;
  flags: string[];
  paths: string[];
}

export interface LintTarget extends OxlintRun {
  ignores: string[];
}

export const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const LINT_SCRIPTS = new Set(["lint", "lint:root"]);
export const TYPECHECK_SCRIPTS = new Set([
  "typecheck",
  "typecheck:oracles",
  "typecheck:root",
]);

function steps(command: string): string[][] {
  return command
    .split("&&")
    .map((step) => step.trim().split(/\s+/).filter(Boolean));
}

function eachStep(
  folder: string,
  command: string,
  visit: (cwd: string, words: string[]) => void,
): void {
  let cwd = folder;
  for (const words of steps(command)) {
    if (words[0] === "cd" && words[1] !== undefined) {
      cwd = posix.join(cwd, words[1]);
      continue;
    }
    visit(cwd, words);
  }
}

export function oxlintRuns(folder: string, command: string): OxlintRun[] {
  const runs: OxlintRun[] = [];
  eachStep(folder, command, (cwd, words) => {
    if (words[0] !== "oxlint") return;
    let config: string | null = null;
    const flags: string[] = [];
    const paths: string[] = [];
    for (let index = 1; index < words.length; index += 1) {
      const word = words[index] ?? "";
      if (word === "-c" || word === "--config") {
        index += 1;
        config = posix.join(cwd, words[index] ?? "");
      } else if (word.startsWith("-")) {
        flags.push(word);
      } else {
        paths.push(posix.join(cwd, word));
      }
    }
    if (config === null) {
      throw new Error(
        `The oxlint run \`${words.join(" ")}\` in ${folder} names no config: give it -c <config>.`,
      );
    }
    runs.push({ config, flags, paths });
  });
  return runs;
}

export function tscProjects(folder: string, command: string): string[] {
  const projects: string[] = [];
  eachStep(folder, command, (cwd, words) => {
    if (words[0] !== "tsc") return;
    const flag = words.findIndex(
      (word) => word === "-p" || word === "--project",
    );
    const project = flag === -1 ? "tsconfig.json" : (words[flag + 1] ?? "");
    projects.push(posix.join(cwd, project));
  });
  return projects;
}

function contains(path: string, file: string): boolean {
  return file === path || file.startsWith(`${path}/`);
}

function ignored(target: LintTarget, file: string): boolean {
  const local = posix.relative(posix.dirname(target.config), file);
  return target.ignores.some((pattern) => posix.matchesGlob(local, pattern));
}

export function lintTargetOf(
  file: string,
  targets: LintTarget[],
): LintTarget | null {
  return (
    targets.find(
      (target) =>
        target.paths.some((path) => contains(path, file)) &&
        !ignored(target, file),
    ) ?? null
  );
}

export function coverageProblems({
  files,
  runs,
  typed,
  generated,
  existing,
}: {
  files: string[];
  runs: LintTarget[];
  typed: Set<string>;
  generated: Set<string>;
  existing: (path: string) => boolean;
}): string[] {
  const problems = runs.flatMap((run) =>
    run.paths
      .filter((path) => !existing(path))
      .map(
        (path) =>
          `${run.config}: its lint run names ${path}, which does not exist`,
      ),
  );
  for (const file of files) {
    if (!generated.has(file) && lintTargetOf(file, runs) === null) {
      problems.push(`${file}: no oxlint run of a lint script covers it`);
    }
    if (!typed.has(file)) {
      problems.push(
        `${file}: no tsconfig that a typecheck script runs includes it`,
      );
    }
  }
  return problems;
}

export function parseJsonc(path: string, text: string): unknown {
  const result: { config?: unknown; error?: ts.Diagnostic } =
    ts.parseConfigFileTextToJson(path, text);
  const { error } = result;
  if (error !== undefined) {
    throw new SyntaxError(
      `${path}: ${ts.flattenDiagnosticMessageText(error.messageText, "\n")}`,
    );
  }
  return result.config ?? null;
}

function readJsonc(path: string): unknown {
  return parseJsonc(path, readFileSync(path, "utf8"));
}

function ignoresOf(config: string): string[] {
  const parsed = readJsonc(config);
  return isJsonObject(parsed) ? stringsField(parsed, "ignorePatterns") : [];
}

export function trackedFiles(): string[] {
  return execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter((file) => file !== "" && existsSync(file));
}

export interface PackageScripts {
  folder: string;
  scripts: Record<string, string>;
}

export function workspaceScripts(): PackageScripts[] {
  return trackedFiles()
    .filter((file) => posix.basename(file) === "package.json")
    .map((file) => {
      const parsed = readJsonc(file);
      const scripts = isJsonObject(parsed)
        ? objectField(parsed, "scripts")
        : {};
      return {
        folder: posix.dirname(file),
        scripts: Object.fromEntries(
          Object.keys(scripts).flatMap((name) => {
            const command = stringField(scripts, name);
            return command === null ? [] : [[name, command]];
          }),
        ),
      };
    });
}

export function lintTargets(packages: PackageScripts[]): LintTarget[] {
  return packages.flatMap(({ folder, scripts }) =>
    Object.entries(scripts)
      .filter(([name]) => LINT_SCRIPTS.has(name))
      .flatMap(([, command]) => oxlintRuns(folder, command))
      .map((run) => ({ ...run, ignores: ignoresOf(run.config) })),
  );
}

const DECLARATION = /\.d\.([cm]?)ts$/;

export function withDeclarations(
  typed: Set<string>,
  files: string[],
): Set<string> {
  const declarations = files.filter((file) => {
    const described = file.replace(DECLARATION, ".$1js");
    return described !== file && typed.has(described);
  });
  return new Set([...typed, ...declarations]);
}
