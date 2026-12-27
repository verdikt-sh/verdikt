import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { gitWords, mergeBase, PUSH_BASE } from "../lib/pushed.mts";
import type { Reach } from "./e2e-reach-names.mts";
import {
  LISTS,
  type Rule,
  SHARED,
  SHARED_UNLESS_LISTED,
  UNREACHED,
} from "./e2e-reach-rules.mts";
import { CORE, NAMED_AFTER, REACHES, TIMED_ONLY } from "./e2e-reach.mts";

const NAME = "test-e2e-changed";
const LIST = "--list";
const ROOT = resolve(import.meta.dirname, "../..");
const DESKTOP = "apps/desktop/e2e/";
const WEB = "apps/web/e2e/";
const SPEC = /\.spec\.ts$/u;
const PERF = /(?:-budget|\/perf)\.spec\.ts$/u;
const CODE = /\.m?ts$/u;
const LOCAL_FILE = /["'`]\.{1,2}\/([^"'`]+)\.(?:js|m?ts)["'`]/gu;
const MOST_SPECS_OF_A_HELPER = 25;

export type E2eFiles = ReadonlyMap<string, string>;

export type Selection = { because: string; files: string[]; specs: string[] };

export type Plan = {
  selections: Selection[];
  core: { file: string; because: string }[];
  unreached: { file: string; because: string }[];
};

export type Run = { command: string; args: string[] };

export function readE2eFiles(root: string = ROOT): E2eFiles {
  const files = new Map<string, string>();
  for (const dir of [DESKTOP, WEB]) {
    for (const path of readdirSync(join(root, dir), {
      recursive: true,
      encoding: "utf8",
    })) {
      if (CODE.test(path)) {
        files.set(`${dir}${path}`, readFileSync(join(root, dir, path), "utf8"));
      }
    }
  }
  return files;
}

function isPerf(path: string): boolean {
  return (
    PERF.test(path) ||
    TIMED_ONLY.some((name) => path === `${DESKTOP}${name}.spec.ts`)
  );
}

export function behaviourSpecs(files: E2eFiles): string[] {
  return [...files.keys()]
    .filter((path) => SPEC.test(path) && !isPerf(path))
    .toSorted();
}

export function specsNamed(
  pattern: string,
  specs: readonly string[],
): string[] {
  const web = pattern.startsWith("web:");
  const name = web ? pattern.slice("web:".length) : pattern;
  const [start = "", ...rest] = `${web ? WEB : DESKTOP}${name}`.split("*");
  return specs.filter((spec) => {
    const path = spec.replace(SPEC, "");
    return rest.length === 0
      ? path === start
      : path.startsWith(start) && path.endsWith(rest.join("*"));
  });
}

export function hasWord(file: string, word: string): boolean {
  return (
    NAMED_AFTER.some((folder) => file.startsWith(folder)) &&
    `-${basename(file)}`.includes(`-${word}`)
  );
}

function isIn({ paths, words }: Reach, file: string): boolean {
  return (
    paths.some((path) => file.startsWith(path)) ||
    words.some((word) => hasWord(file, word))
  );
}

function ruleFor(rules: readonly Rule[], file: string): string | null {
  return (
    rules.find(({ paths }) => paths.some((path) => path.test(file)))?.why ??
    null
  );
}

function importsOf(file: string, files: E2eFiles): string[] {
  const dir = file.startsWith(WEB) ? WEB : DESKTOP;
  return [...(files.get(file) ?? "").matchAll(LOCAL_FILE)].flatMap(
    ([, path = ""]) =>
      [`${dir}${path}.ts`, `${dir}${path}.mts`].filter((to) => files.has(to)),
  );
}

export function specsImporting(helper: string, files: E2eFiles): string[] {
  const importers = new Map<string, string[]>();
  for (const file of files.keys()) {
    for (const to of importsOf(file, files)) {
      importers.set(to, [...(importers.get(to) ?? []), file]);
    }
  }
  const seen = new Set([helper]);
  for (const file of seen) {
    for (const importer of importers.get(file) ?? []) seen.add(importer);
  }
  return behaviourSpecs(files).filter((spec) => seen.has(spec));
}

class PlanBuilder {
  readonly #files: E2eFiles;
  readonly #specs: string[];
  readonly #selections = new Map<string, Selection>();
  readonly #core: Plan["core"] = [];
  readonly #unreached: Plan["unreached"] = [];
  readonly #lists: string[] = [];
  #selectsArea = false;

  public constructor(files: E2eFiles) {
    this.#files = files;
    this.#specs = behaviourSpecs(files);
  }

  public add(file: string): void {
    if (file.startsWith(DESKTOP) || file.startsWith(WEB)) {
      this.#addE2e(file);
      return;
    }
    const unreached = ruleFor(UNREACHED, file);
    if (unreached !== null) {
      this.#unreached.push({ file, because: unreached });
      return;
    }
    if (LISTS.some((path) => path.test(file))) {
      this.#lists.push(file);
      return;
    }
    const reaches = REACHES.filter((reach) => isIn(reach, file));
    for (const { area, specs } of reaches) {
      this.#selectsArea = true;
      this.#select(
        area,
        file,
        specs.flatMap((pattern) => specsNamed(pattern, this.#specs)),
      );
    }
    const shared = ruleFor(SHARED, file);
    if (shared !== null) this.#core.push({ file, because: shared });
    else if (reaches.length === 0) {
      this.#core.push({
        file,
        because:
          ruleFor(SHARED_UNLESS_LISTED, file) ??
          "not in the table, scripts/dev/e2e-reach-*.mts",
      });
    }
  }

  public plan(): Plan {
    const lists = this.#lists.map((file) => ({
      file,
      because: this.#selectsArea
        ? "lists each feature adds to, tested by the areas below"
        : "a list every feature adds to, and no other file selects an area",
    }));
    return {
      selections: [...this.#selections.values()],
      core: this.#selectsArea ? this.#core : [...this.#core, ...lists],
      unreached: this.#selectsArea
        ? [...this.#unreached, ...lists]
        : this.#unreached,
    };
  }

  #addE2e(file: string): void {
    if (isPerf(file)) {
      this.#unreached.push({
        file,
        because: "perf specs, which `pnpm perf` runs",
      });
    } else if (SPEC.test(file)) {
      if (this.#files.has(file)) this.#select("changed specs", file, [file]);
      else this.#unreached.push({ file, because: "deleted specs" });
    } else {
      this.#addHelper(file);
    }
  }

  #addHelper(file: string): void {
    const specs = specsImporting(file, this.#files);
    if (specs.length === 0) {
      this.#core.push({ file, because: "an e2e file no spec imports" });
    } else if (specs.length > MOST_SPECS_OF_A_HELPER) {
      this.#core.push({
        file,
        because: `an e2e helper ${specs.length} specs share`,
      });
    } else {
      this.#select(`helper ${basename(file)}`, file, specs);
    }
  }

  #select(because: string, file: string, specs: readonly string[]): void {
    const selection = this.#selections.get(because) ?? {
      because,
      files: [],
      specs: [],
    };
    selection.files.push(file);
    selection.specs = [...new Set([...selection.specs, ...specs])].toSorted();
    this.#selections.set(because, selection);
  }
}

export function planFor(changed: readonly string[], files: E2eFiles): Plan {
  const builder = new PlanBuilder(files);
  for (const file of changed) builder.add(file);
  return builder.plan();
}

const CORE_PATHS = new Set(CORE.map((name) => `${DESKTOP}${name}.spec.ts`));

export function namedSpecs({ selections, core }: Plan): string[] {
  const selected = new Set(selections.flatMap(({ specs }) => specs));
  return [...selected]
    .filter(
      (spec) =>
        core.length === 0 || !(CORE_PATHS.has(spec) || spec.startsWith(WEB)),
    )
    .toSorted();
}

export function runsOf(plan: Plan): Run[] {
  const named = namedSpecs(plan);
  const runs = [
    { app: "desktop", dir: DESKTOP },
    { app: "web", dir: WEB },
  ].flatMap(({ app, dir }) => {
    const specs = named
      .filter((spec) => spec.startsWith(dir))
      .map((spec) => spec.slice(`apps/${app}/`.length));
    return specs.length === 0
      ? []
      : [
          {
            command: "pnpm",
            args: ["test:e2e:all", `--filter=${app}`, "--", ...specs],
          },
        ];
  });
  return plan.core.length === 0
    ? runs
    : [...runs, { command: "pnpm", args: ["test:e2e"] }];
}

function shortName(spec: string): string {
  const name = basename(spec, ".spec.ts");
  return spec.startsWith(WEB) ? `web:${name}` : name;
}

export function describe(plan: Plan): string[] {
  const unreached = Map.groupBy(plan.unreached, ({ because }) => because);
  const runs = runsOf(plan);
  return [
    ...[...unreached].map(
      ([because, files]) =>
        `${files.length} file(s) select nothing: ${because}`,
    ),
    ...plan.selections.flatMap(({ because, files, specs }) => [
      `${because}: ${files.join(", ")}`,
      `  -> ${specs.map(shortName).join(", ")}`,
    ]),
    ...plan.core.map(
      ({ file, because }) => `core journeys: ${file}: ${because}`,
    ),
    ...(runs.length === 0 ? ["no e2e spec to run"] : []),
    ...runs.map(({ command, args }) => `run: ${command} ${args.join(" ")}`),
  ];
}

function changedFiles(base: string): string[] {
  return [
    ...new Set([
      ...gitWords(["-C", ROOT, "diff", "--name-only", "--no-renames", base]),
      ...gitWords(["-C", ROOT, "ls-files", "--others", "--exclude-standard"]),
    ]),
  ].toSorted();
}

function main(): void {
  const base = mergeBase();
  const plan: Plan =
    base === null
      ? {
          selections: [],
          core: [
            { file: "every file", because: `no merge base with ${PUSH_BASE}` },
          ],
          unreached: [],
        }
      : planFor(changedFiles(base), readE2eFiles());
  for (const line of describe(plan)) console.log(`${NAME}: ${line}`);
  if (process.argv.includes(LIST)) return;
  for (const { command, args } of runsOf(plan)) {
    const { status } = spawnSync(command, args, {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (status !== 0) process.exitCode = 1;
  }
}

if (process.argv[1] === import.meta.filename) main();
