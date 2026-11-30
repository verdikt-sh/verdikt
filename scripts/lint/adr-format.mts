import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const NAME = "adr-format";
const ADR_PATH = /(?:^|\/)docs\/adr\/[^/]+\.md$/;
const ROOT_ADR_PATH = /^docs\/adr\/[^/]+\.md$/;
const ADR_NAME = /^(\d{4})-[a-z0-9-]+\.md$/;
const REFERENCE = /ADR-(\d{4})/g;
const STATUSES = [
  "proposed",
  "accepted",
  "deprecated",
  "superseded by ADR-NNNN",
];
const VALID_STATUS =
  /^(?:proposed|accepted|deprecated|superseded by ADR-(\d{4}))$/;
const FRONT_MATTER = /^---\n((?:[^\n]*\n)+?)---\n/;
const TITLE_LINE = /^#[ \t](.*)$/m;

type Problem = { file: string; reason: string };
type Adr = { path: string; number: string };

function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
}

const nulList = (output: string) => output.split("\0").filter(Boolean);
const pad = (value: number) => String(value).padStart(4, "0");
const numberOf = (path: string): string | null =>
  ADR_NAME.exec(basename(path))?.[1] ?? null;

function exitStatus(error: unknown): unknown {
  return error instanceof Error && "status" in error ? error.status : null;
}

function trackedFiles(): string[] {
  return nulList(git(["ls-files", "-z"]));
}

function untrackedFiles(): string[] {
  return nulList(git(["ls-files", "-z", "--others", "--exclude-standard"]));
}

function statusOf(text: string): string | null {
  const block = FRONT_MATTER.exec(text)?.[1];
  if (block === undefined) return null;
  for (const line of block.split("\n")) {
    if (!line.startsWith("status:")) continue;
    const value = line.slice("status:".length).replace(/^[ \t]+|[ \t]+$/g, "");
    if (value) return value;
  }
  return null;
}

function checkAdr(
  path: string,
  number: string,
  problems: Problem[],
  references: Map<string, Set<string>>,
): void {
  const text = readFileSync(path, "utf8");
  const status = statusOf(text);
  if (status === null) {
    problems.push({
      file: path,
      reason: "front matter with a `status:` line is missing",
    });
  } else {
    const valid = VALID_STATUS.exec(status);
    if (!valid) {
      problems.push({
        file: path,
        reason: `status "${status}" is not one of: ${STATUSES.join(", ")}`,
      });
    } else if (valid[1]) {
      noteReference(references, valid[1], path);
    }
  }
  const title = TITLE_LINE.exec(text)?.[1];
  if (title === undefined) {
    problems.push({ file: path, reason: "no `# NNNN — title` heading" });
    return;
  }
  const titleNumber = /^\s*(\d{4})(?![A-Za-z0-9])/.exec(title)?.[1];
  if (titleNumber === undefined) {
    problems.push({
      file: path,
      reason: `title should open with its number, e.g. "# ${number} — ${title.trim()}"`,
    });
  } else if (titleNumber !== number) {
    problems.push({
      file: path,
      reason: `title says ${titleNumber} but the file name says ${number}`,
    });
  }
}

function noteReference(
  references: Map<string, Set<string>>,
  number: string,
  file: string,
): void {
  const files = references.get(number) ?? new Set<string>();
  files.add(file);
  references.set(number, files);
}

function grepReferences(references: Map<string, Set<string>>): void {
  let output = "";
  try {
    output = git([
      "grep",
      "-I",
      "-o",
      "-z",
      "-E",
      "ADR-[0-9]{4}",
      "--",
      ".",
      ":(exclude,glob)**/CHANGELOG.md",
    ]);
  } catch (error) {
    if (exitStatus(error) !== 1) throw error;
  }
  for (const line of output.split("\n")) {
    const split = line.indexOf("\0");
    if (split === -1) continue;
    const file = line.slice(0, split);
    for (const match of line.slice(split + 1).matchAll(REFERENCE))
      noteReference(references, match[1] ?? "", file);
  }
}

function check(): void {
  const untracked = untrackedFiles();
  const adrPaths = [...new Set([...trackedFiles(), ...untracked])]
    .filter((path) => ADR_PATH.test(path) && existsSync(path))
    .toSorted();
  const references = new Map<string, Set<string>>();
  grepReferences(references);
  const untrackedSet = new Set(untracked);
  for (const path of adrPaths.filter((candidate) =>
    untrackedSet.has(candidate),
  )) {
    for (const match of readFileSync(path, "utf8").matchAll(REFERENCE))
      noteReference(references, match[1] ?? "", path);
  }

  const problems: Problem[] = [];
  const claimants = new Map<string, string[]>();
  for (const path of adrPaths) {
    const number = numberOf(path);
    if (number === null) {
      problems.push({
        file: path,
        reason: "file name is not NNNN-kebab-case-slug.md",
      });
      continue;
    }
    claimants.set(number, [...(claimants.get(number) ?? []), path]);
    checkAdr(path, number, problems, references);
  }

  const highest = Math.max(0, ...[...claimants.keys()].map(Number));
  for (const [number, paths] of [...claimants].toSorted(([left], [right]) =>
    left.localeCompare(right),
  )) {
    if (paths.length < 2) continue;
    problems.push({
      file: paths.join("\n  "),
      reason: `${paths.length} ADRs share number ${number}; the next free number is ${pad(highest + 1)}`,
    });
  }
  if (adrPaths.length === 0 && references.size > 0) {
    console.log(
      `${NAME}: docs/adr/ holds no ADR yet, skipping the ${references.size} number(s) the code cites`,
    );
    references.clear();
  }
  for (const [number, files] of references) {
    if (claimants.has(number)) continue;
    for (const file of [...files].toSorted()) {
      problems.push({ file, reason: `ADR-${number} does not match any ADR` });
    }
  }

  console.log(`${NAME}: ${adrPaths.length} ADR file(s) checked`);
  for (const { file, reason } of problems) console.error(`${file}: ${reason}`);
  if (problems.length > 0) {
    console.error(
      `\n${NAME}: ${problems.length} problem(s). One number names one decision: give the newer ADR the next free number and point the references that meant it at that number.`,
    );
    process.exitCode = 1;
  }
}

export type Move = Adr & { to: string; toNumber: string };

export function planMoves(
  added: readonly string[],
  baseNumbers: ReadonlySet<string>,
  taken: readonly number[],
): Move[] {
  let next = Math.max(0, ...taken) + 1;
  const kept = new Set<string>();
  const moves: Move[] = [];
  for (const path of added) {
    const number = numberOf(path);
    if (number === null) continue;
    if (!baseNumbers.has(number) && !kept.has(number)) {
      kept.add(number);
      continue;
    }
    const toNumber = pad(next);
    next += 1;
    moves.push({
      path,
      number,
      toNumber,
      to: join(dirname(path), basename(path).replace(number, toNumber)),
    });
  }
  return moves;
}

export function addedLineNumbers(diff: string): Set<number> {
  const lines = new Set<number>();
  for (const hunk of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    for (let line = start; line < start + count; line += 1) lines.add(line);
  }
  return lines;
}

export function rewriteAddedLines(
  text: string,
  added: ReadonlySet<number>,
  moves: readonly Move[],
): string {
  const renumber = new Map(moves.map((move) => [move.number, move.toNumber]));
  const rename = moves.map(
    (move) => [basename(move.path), basename(move.to)] as const,
  );
  return text
    .split("\n")
    .map((line, index) => {
      if (!added.has(index + 1)) return line;
      let result = line.replace(REFERENCE, (whole, number: string) =>
        renumber.has(number) ? `ADR-${renumber.get(number)}` : whole,
      );
      for (const [from, to] of rename) result = result.split(from).join(to);
      return result;
    })
    .join("\n");
}

export function renumberTitle(text: string, move: Move): string {
  const title = TITLE_LINE.exec(text);
  if (!title) return text;
  const heading = title[0].replace(
    /^(#[ \t]\s*)(\d{4})/,
    (whole, prefix: string, number: string) =>
      number === move.number ? prefix + move.toNumber : whole,
  );
  return (
    text.slice(0, title.index) +
    heading +
    text.slice(title.index + title[0].length)
  );
}

function rebaseInProgress(): boolean {
  return ["rebase-merge", "rebase-apply"].some((state) =>
    existsSync(git(["rev-parse", "--git-path", state]).trim()),
  );
}

function fix(base: string): void {
  if (rebaseInProgress()) {
    console.error(
      `${NAME}: a rebase is in progress. Renumbering one replayed commit leaves the later commits citing the old numbers, so finish the rebase first, then run --fix once: it renumbers over the whole branch since ${base}.`,
    );
    process.exitCode = 1;
    return;
  }
  const fork = git(["merge-base", base, "HEAD"]).trim();
  const baseNumbers = new Set(
    git(["ls-tree", "--name-only", base, "docs/adr/"])
      .split("\n")
      .map((path) => numberOf(path))
      .filter((number): number is string => number !== null),
  );
  const added = git([
    "diff",
    "--name-only",
    "--no-renames",
    "--diff-filter=A",
    fork,
  ])
    .split("\n")
    .filter((path) => ROOT_ADR_PATH.test(path))
    .toSorted();
  const taken = [
    ...baseNumbers,
    ...trackedFiles()
      .filter((path) => ADR_PATH.test(path))
      .map(numberOf),
  ]
    .filter((number): number is string => number !== null)
    .map(Number);
  const moves = planMoves(added, baseNumbers, taken);
  if (moves.length === 0) return;

  for (const file of git(["diff", "--name-only", "--no-renames", fork])
    .split("\n")
    .filter(Boolean)) {
    if (!existsSync(file)) continue;
    const lines = addedLineNumbers(
      git(["diff", "-U0", "--no-renames", fork, "--", file]),
    );
    if (lines.size === 0) continue;
    const original = readFileSync(file, "utf8");
    const rewritten = rewriteAddedLines(original, lines, moves);
    if (rewritten !== original) writeFileSync(file, rewritten);
  }

  for (const move of moves) {
    writeFileSync(
      move.path,
      renumberTitle(readFileSync(move.path, "utf8"), move),
    );
    git(["mv", move.path, move.to]);
    console.log(`${move.path} -> ${move.to}`);
  }
}

if (process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2);
  const fixAt = args.indexOf("--fix");
  if (fixAt === -1) check();
  else fix(args[fixAt + 1] ?? "origin/main");
}
