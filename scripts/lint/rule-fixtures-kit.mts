import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";

export const TAG = "lint-fixtures:";

export type Sample = {
  guards: string;
  path: string;
  source: string;
  fires: string[];
  silent: string[];
};

export type Diagnostic = { code: string | null; filename: string | null };

export type Outcome = {
  sample: Sample;
  config: string;
  quiet: string[];
  loud: string[];
};

export function arrayMisuses(folder: string): Sample[] {
  return [
    {
      guards: "every slot of an array shares one object",
      path: `${folder}/lint-fixture-array-fill.ts`,
      source: `export const lintFixtureAgentSlots = Array.from({ length: 2 }).fill({ status: "idle" });\n`,
      fires: ["unicorn/no-array-fill-with-reference-type"],
      silent: [],
    },
    {
      guards: "an array is reversed in place",
      path: `${folder}/lint-fixture-array-reverse.ts`,
      source: `export const lintFixtureNewestComments = ["first", "second"].reverse();\n`,
      fires: ["unicorn/no-array-reverse"],
      silent: [],
    },
    {
      guards: "the Array constructor is called with a lone length",
      path: `${folder}/lint-fixture-new-array.ts`,
      source: `export const lintFixtureTaskLanes = new Array(3).fill(0);\n`,
      fires: ["unicorn/no-new-array"],
      silent: [],
    },
  ];
}

function fileOfLines(count: number): string {
  return `${Array.from({ length: count }, (_, index) => `export const lintFixtureLine${index} = ${index};`).join("\n")}\n`;
}

function branches(count: number): string {
  return Array.from(
    { length: count },
    (_, index) => `  if (agent === ${index}) return "${index}";`,
  ).join("\n");
}

export function qualityLimits(folder: string): Sample[] {
  return [
    {
      guards: "a file grows past 500 lines",
      path: `${folder}/lint-fixture-long.ts`,
      source: fileOfLines(501),
      fires: ["eslint/max-lines"],
      silent: [],
    },
    {
      guards: "a file of exactly 500 lines stays within the limit",
      path: `${folder}/lint-fixture-long-enough.ts`,
      source: fileOfLines(500),
      silent: ["eslint/max-lines"],
      fires: [],
    },
    {
      guards: "a spec has no line limit",
      path: `${folder}/lint-fixture-long.spec.ts`,
      source: fileOfLines(1001),
      silent: ["eslint/max-lines"],
      fires: [],
    },
    {
      guards: "a function takes more than 20 paths",
      path: `${folder}/lint-fixture-complex.ts`,
      source: `export function lintFixtureRoute(agent: number): string {\n${branches(20)}\n  return "none";\n}\n`,
      fires: ["eslint/complexity"],
      silent: [],
    },
    {
      guards: "a function of exactly 20 paths stays within the limit",
      path: `${folder}/lint-fixture-complex-enough.ts`,
      source: `export function lintFixtureRoute(agent: number): string {\n${branches(19)}\n  return "none";\n}\n`,
      silent: ["eslint/complexity"],
      fires: [],
    },
    {
      guards: "a promise is used where a boolean is expected",
      path: `${folder}/lint-fixture-misused-promise.ts`,
      source: `export async function lintFixtureIsReady(): Promise<boolean> {\n  return Promise.resolve(true);\n}\nexport const lintFixtureLabel = lintFixtureIsReady() ? "ready" : "waiting";\n`,
      fires: ["typescript/no-misused-promises"],
      silent: [],
    },
    {
      guards: "a promise hides in a union tested as a boolean",
      path: `${folder}/lint-fixture-promise-union.ts`,
      source: `export declare function lintFixtureMaybe(): boolean | Promise<boolean>;\nexport const lintFixtureOpen = lintFixtureMaybe() ? 1 : 0;\n`,
      fires: ["typescript/strict-boolean-expressions"],
      silent: [],
    },
    {
      guards: "an any from JSON.parse is annotated into a type",
      path: `${folder}/lint-fixture-unsafe-any.ts`,
      source: `export const lintFixtureManifest: { version: string } = JSON.parse("{}");\n`,
      fires: ["typescript/no-unsafe-assignment"],
      silent: [],
    },
    {
      guards: "a value read before an await is written back after it",
      path: `${folder}/lint-fixture-atomic.ts`,
      source: `export async function lintFixtureAdopt(record: { tree: number[] }, read: () => Promise<number[]>): Promise<void> {\n  const { tree } = record;\n  const rows = await read();\n  record.tree = [...tree, ...rows];\n}\n`,
      fires: ["eslint-core/require-atomic-updates"],
      silent: [],
    },
    {
      guards: "a type error is silenced with @ts-ignore",
      path: `${folder}/lint-fixture-ts-ignore.ts`,
      source: `// @ts-ignore\nexport const lintFixtureBranch: number = "main";\n`,
      fires: ["typescript/ban-ts-comment"],
      silent: [],
    },
    {
      guards: "a lint rule is silenced with no reason",
      path: `${folder}/lint-fixture-suppression.ts`,
      source: `// oxlint-disable-next-line no-var\nexport var lintFixtureBranch = "main";\n`,
      fires: ["verdikt-style/no-comments"],
      silent: [],
    },
  ];
}

export function namedAgent(folder: string): Sample {
  return {
    guards: "a coding agent is told apart by its name",
    path: `${folder}/lint-fixture-named-agent.ts`,
    source: `export const lintFixtureShown = (agent: string) => agent === "codex";\n`,
    fires: [
      "verdikt-style/agent-is-not-named",
      "verdikt-style/agent-is-read-by-capability",
    ],
    silent: [],
  };
}

export function blockingCalls(folder: string): Sample[] {
  return [
    {
      guards: "production code blocks the event loop on the file system",
      path: `${folder}/lint-fixture-blocking.ts`,
      source: `import { existsSync } from "node:fs";\n\nexport const lintFixtureHasRepo = existsSync("/repo");\n`,
      fires: ["node/no-sync"],
      silent: [],
    },
    {
      guards: "a spec may block, since nothing else is waiting",
      path: `${folder}/lint-fixture-blocking.spec.ts`,
      source: `import { existsSync } from "node:fs";\n\nexport const lintFixtureHasRepo = existsSync("/repo");\n`,
      silent: ["node/no-sync"],
      fires: [],
    },
  ];
}

export function strayComment(folder: string): Sample {
  return {
    guards: "a comment slips into source",
    path: `${folder}/lint-fixture-comment.ts`,
    source: `// the default branch of a new worktree\nexport const lintFixtureDefaultBranch = "main";\n`,
    fires: ["verdikt-style/no-comments"],
    silent: [],
  };
}

const LEFTOVER_NAME = /lint-?fixture/i;

export const isLeftover = (name: string): boolean => LEFTOVER_NAME.test(name);

export function ruleIdOf(code: string): string {
  const bracketed = /^([^()]+)\(([^()]+)\)$/.exec(code);
  return bracketed ? `${bracketed[1]}/${bracketed[2]}` : code;
}

export function rulesByFile(
  diagnostics: Diagnostic[],
): Map<string, Set<string>> {
  const byFile = new Map<string, Set<string>>();
  for (const { code, filename } of diagnostics) {
    if (code === null || code === "" || filename === null || filename === "")
      continue;
    const seen = byFile.get(filename) ?? new Set<string>();
    seen.add(ruleIdOf(code));
    byFile.set(filename, seen);
  }
  return byFile;
}

export function judge(
  sample: Sample,
  config: string,
  fired: ReadonlySet<string>,
): Outcome {
  return {
    sample,
    config,
    quiet: sample.fires.filter((rule) => !fired.has(rule)),
    loud: sample.silent.filter((rule) => fired.has(rule)),
  };
}

export const broken = (outcome: Outcome): boolean =>
  outcome.quiet.length > 0 || outcome.loud.length > 0;

export const isVacuous = (sample: Sample): boolean =>
  sample.fires.length === 0 && sample.silent.length === 0;

export function topmostMissingFolder(file: string): string | null {
  let missing: string | null = null;
  for (
    let folder = dirname(file);
    folder !== "." && folder !== sep && !existsSync(folder);
    folder = dirname(folder)
  ) {
    missing = folder;
  }
  return missing;
}

function holdsFiles(folder: string): boolean {
  return readdirSync(folder, { withFileTypes: true }).some((entry) =>
    entry.isDirectory() ? holdsFiles(join(folder, entry.name)) : true,
  );
}

function sweepFolder(folder: string, insideLeftover = false): boolean {
  let removed = false;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      const emptied = sweepFolder(
        path,
        insideLeftover || isLeftover(entry.name),
      );
      removed ||= emptied;
      if (isLeftover(entry.name) && !holdsFiles(path))
        rmSync(path, { recursive: true, force: true });
      else if (emptied && readdirSync(path).length === 0) rmdirSync(path);
    } else if (insideLeftover || isLeftover(entry.name)) {
      rmSync(path, { force: true });
      removed = true;
    }
  }
  return removed;
}

export function sweep(roots: string[]): void {
  for (const root of roots) {
    if (existsSync(root)) sweepFolder(root);
  }
}

export class FolderLedger {
  readonly #path: string;

  public constructor(path: string) {
    this.#path = path;
  }

  public folders(): string[] {
    if (!existsSync(this.#path)) return [];
    const parsed: unknown = JSON.parse(readFileSync(this.#path, "utf8"));
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  }

  public write(file: string, content: string): void {
    const created = topmostMissingFolder(file);
    if (created !== null) this.#record(created);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }

  public release(): void {
    for (const folder of this.folders().toReversed()) {
      if (existsSync(folder) && !holdsFiles(folder))
        rmSync(folder, { recursive: true, force: true });
    }
    rmSync(this.#path, { force: true });
  }

  #record(folder: string): void {
    const known = this.folders();
    if (known.includes(folder)) return;
    mkdirSync(dirname(this.#path), { recursive: true });
    writeFileSync(this.#path, JSON.stringify([...known, folder], null, 2));
  }
}
