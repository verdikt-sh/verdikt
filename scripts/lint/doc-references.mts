import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";

import {
  isJsonObject,
  objectField,
  parseJsonObject,
  stringField,
} from "../lib/json.mts";
import { checkMembers } from "./doc-members.mts";

const NAME = "doc-references";
export const DOCS = [
  "AGENTS.md",
  "README.md",
  "CODING_STANDARDS.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "CODE_OF_CONDUCT.md",
  ".github/*.md",
  "docs/*.md",
  "docs/agents/*.md",
  "docs/adr/*.md",
  ".claude/agents/*.md",
];
const WORKSPACE_ROOTS = new Set(["apps", "packages"]);
const BUILT_IN_AGENTS = new Set(["general-purpose"]);
export const LINT_DOC = "docs/agents/lint.md";
const PNPM_COMMANDS = new Set([
  "add",
  "exec",
  "install",
  "remove",
  "update",
  "why",
]);

export type World = {
  scripts: ReadonlySet<string>;
  packageNames: ReadonlySet<string>;
  rules: ReadonlyMap<string, ReadonlySet<string>>;
  topLevel: ReadonlySet<string>;
  agents: ReadonlySet<string>;
  exists: (path: string) => boolean;
};

export type Problem = { file: string; line: number; reason: string };

const CODE_SPAN = /`([^`\n]+)`/g;
const LINK = /\]\(([^)\s]+)\)/g;
const RULE = /(?<![@\w/-])((?:verdikt-[a-z-]+|eslint-core)\/[a-z0-9-]+)/g;
const PLACEHOLDER = /[*<>{}$|]|NNNN/;
const NAMED = /`\/?([a-z][a-z0-9-]*)` (skill|sub-agent|agent)\b/g;

function scriptOf(
  command: string,
  world: World,
): { script: string | null; filterAbsent: boolean } {
  const words = command.split(/\s+/);
  let index = 0;
  let filterAbsent = false;
  while (words[index]?.startsWith("-") === true || words[index] === "run") {
    if (words[index] === "--filter") {
      const filter = words[index + 1] ?? "";
      if (/^[@\w/-]+$/.test(filter) && !world.packageNames.has(filter))
        filterAbsent = true;
      index += 2;
    } else index += 1;
  }
  const word = words[index] ?? "";
  return {
    script:
      /^[a-z][\w:-]*$/.test(word) && !PNPM_COMMANDS.has(word) ? word : null,
    filterAbsent,
  };
}

function isRepoPath(token: string, world: World): boolean {
  const path = token.replace(/^\.\//, "");
  const [first, second] = path.split("/");
  return (
    path.includes("/") &&
    !PLACEHOLDER.test(path) &&
    first !== undefined &&
    world.topLevel.has(first) &&
    (!WORKSPACE_ROOTS.has(first) || world.topLevel.has(`${first}/${second}`))
  );
}

function nameReasons(content: string, world: World): string[] {
  return [...content.matchAll(NAMED)].flatMap(([, name = "", kind = ""]) => {
    if (kind === "skill")
      return [
        `\`${name}\` skill: skills live in your agent config, not in this repo`,
      ];
    return world.agents.has(name) || BUILT_IN_AGENTS.has(name)
      ? []
      : [`\`${name}\` ${kind}: no such agent in .claude/agents`];
  });
}

function spanReasons(content: string, world: World): string[] {
  return [...content.matchAll(CODE_SPAN)].flatMap(([, span = ""]) => {
    const reasons: string[] = [];
    if (span.startsWith("pnpm ")) {
      const { script, filterAbsent } = scriptOf(span.slice(5), world);
      if (script !== null && !filterAbsent && !world.scripts.has(script))
        reasons.push(`\`pnpm ${script}\`: no package.json defines this script`);
    } else if (isRepoPath(span, world)) {
      const path = span
        .replace(/^\.\//, "")
        .replace(/(?:#.*|:\d+(?:-\d+)?|\/)$/, "");
      if (!world.exists(path))
        reasons.push(`\`${span}\`: no such file or folder`);
    }
    return reasons;
  });
}

function linkReasons(file: string, content: string, world: World): string[] {
  return [...content.replaceAll(CODE_SPAN, "").matchAll(LINK)].flatMap(
    ([, target = ""]) => {
      if (/^(?:[a-z]+:|#)/.test(target) || PLACEHOLDER.test(target)) return [];
      const path = normalize(join(dirname(file), target.replace(/#.*$/, "")));
      return world.exists(path) ? [] : [`link to ${target}: no such file`];
    },
  );
}

function ruleReasons(content: string, world: World): string[] {
  return [...content.matchAll(RULE)].flatMap(([, rule = ""]) => {
    const [plugin = "", name = ""] = rule.split("/");
    const known = world.rules.get(plugin);
    if (known === undefined) return [`${rule}: no plugin is named ${plugin}`];
    return known.has(name) ? [] : [`${rule}: ${plugin} has no such rule`];
  });
}

function lineProblems(file: string, text: string, world: World): Problem[] {
  let fenced = false;
  return text.split("\n").flatMap((content, index) => {
    if (content.trimStart().startsWith("```")) fenced = !fenced;
    if (fenced) return [];
    return [
      ...nameReasons(content, world),
      ...spanReasons(content, world),
      ...linkReasons(file, content, world),
      ...ruleReasons(content, world),
    ].map((reason) => ({ file, line: index + 1, reason }));
  });
}

export function pluginTableProblems(
  text: string,
  pluginFolders: readonly string[],
): Problem[] {
  return pluginFolders
    .filter((folder) => !text.includes(`\`${folder}\``))
    .map((folder) => ({
      file: LINT_DOC,
      line: 0,
      reason: `oxlint-plugins/${folder} is missing from the table under "## Custom plugins"`,
    }));
}

export function referenceProblems(
  docs: readonly { file: string; text: string }[],
  world: World,
  pluginFolders: readonly string[],
): Problem[] {
  const lintDoc = docs.find(({ file }) => file === LINT_DOC);
  return [
    ...docs.flatMap(({ file, text }) => lineProblems(file, text, world)),
    ...(lintDoc ? pluginTableProblems(lintDoc.text, pluginFolders) : []),
  ];
}

function git(args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" });
}

function isIgnored(path: string): boolean {
  try {
    git(["check-ignore", "-q", "--no-index", path]);
    return true;
  } catch {
    return false;
  }
}

async function loadWorld(): Promise<{ world: World; pluginFolders: string[] }> {
  const tracked = git(["ls-files", "-z"]).split("\0").filter(Boolean);
  const scripts = new Set<string>();
  const packageNames = new Set<string>();
  for (const manifest of tracked.filter((path) =>
    path.endsWith("package.json"),
  )) {
    const parsed = parseJsonObject(readFileSync(manifest, "utf8"), manifest);
    for (const script of Object.keys(objectField(parsed, "scripts")))
      scripts.add(script);
    const name = stringField(parsed, "name");
    if (name !== null) packageNames.add(name);
  }
  const indexes = globSync("oxlint-plugins/*/*/index.js").toSorted();
  const rules = new Map<string, Set<string>>();
  for (const index of indexes) {
    const loaded: unknown = await import(
      pathToFileURL(realpathSync(index)).href
    );
    const plugin = isJsonObject(loaded) ? objectField(loaded, "default") : {};
    const name = stringField(objectField(plugin, "meta"), "name");
    if (name === null) throw new Error(`${index} names no plugin`);
    rules.set(name, new Set(Object.keys(objectField(plugin, "rules"))));
  }
  return {
    world: {
      scripts,
      packageNames,
      rules,
      topLevel: new Set(
        tracked.flatMap((path) => {
          const [first = "", second] = path.split("/");
          return WORKSPACE_ROOTS.has(first)
            ? [first, `${first}/${second}`]
            : [first];
        }),
      ),
      agents: new Set(
        globSync(".claude/agents/*.md").map((path) => basename(path, ".md")),
      ),
      exists: (path) => existsSync(path) || isIgnored(path),
    },
    pluginFolders: indexes.map((index) =>
      dirname(index).replace(/^oxlint-plugins\//, ""),
    ),
  };
}

function filesOf(
  patterns: readonly string[],
): { file: string; text: string }[] {
  return git([
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    ...patterns,
  ])
    .split("\0")
    .filter((path) => path !== "" && existsSync(path))
    .map((file) => ({ file, text: readFileSync(file, "utf8") }));
}

function membersNamedInGlossaries(): ReturnType<typeof checkMembers> {
  const code = filesOf(["apps/**/*.ts", "apps/**/*.tsx", "packages/**/*.ts"]);
  return checkMembers(
    filesOf(["GLOSSARY-MAP.md", "*GLOSSARY.md"]),
    code
      .filter(({ file }) => !/\.(?:spec|gen)\.tsx?$/.test(file))
      .map(({ text }) => text),
  );
}

async function main(): Promise<void> {
  const files = DOCS.flatMap((pattern) => globSync(pattern)).toSorted();
  const docs = files.map((file) => ({
    file,
    text: readFileSync(file, "utf8"),
  }));
  const { world, pluginFolders } = await loadWorld();
  const members = membersNamedInGlossaries();
  const problems = [
    ...referenceProblems(docs, world, pluginFolders),
    ...members.problems,
  ];
  console.log(
    `${NAME}: ${files.length} doc(s) and ${members.checked} \`Class.member\` name(s) of the glossaries checked`,
  );
  for (const { file, line, reason } of problems)
    console.error(`${file}:${line}: ${reason}`);
  if (problems.length > 0) {
    console.error(
      `\n${NAME}: ${problems.length} problem(s). These docs name scripts, files, agents, lint rules and members of classes that must exist, and no skill: update the doc to say what the code does now, or drop the mention. To add a rule, follow "Adding a rule" in ${LINT_DOC}.`,
    );
    process.exitCode = 1;
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  existsSync(entry) &&
  import.meta.url === pathToFileURL(realpathSync(entry)).href
)
  await main();
