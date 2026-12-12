import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const EXECUTABLE = 0o755;

export const FAKE_ISSUE = {
  number: 288,
  url: "https://github.com/verdikt-sh/verdikt/issues/288",
};

export type FakeGhMode = "signed-out" | "signed-in" | "fails";

type FoundIssue = {
  number: number;
  title: string;
  url: string;
  body: string;
};

type GhCall = { args: string[]; stdin: string };

export type FakeGh = {
  bin: string;
  answer: (mode: FakeGhMode) => void;
  find: (issues: readonly FoundIssue[]) => void;
  issues: () => GhCall[];
  searches: () => string[];
};

const RECORDER = `const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
if (args[0] === "--version") process.exit(0);
const modeFile = join(__dirname, "mode");
const mode = existsSync(modeFile) ? readFileSync(modeFile, "utf8") : "signed-out";
const stdin = args.includes("--body-file") ? readFileSync(0, "utf8") : "";
appendFileSync(join(__dirname, "calls.ndjson"), JSON.stringify({ args, stdin }) + "\\n");
const command = args.slice(0, 2).join(" ");
if (command === "auth status") process.exit(mode === "signed-out" ? 1 : 0);
if (command === "issue list" || command === "pr list") {
  if (mode !== "signed-in") process.exit(1);
  const foundFile = join(__dirname, "found.json");
  const found = command === "issue list" && args.includes("--state=open") && existsSync(foundFile);
  process.stdout.write(found ? readFileSync(foundFile, "utf8") : "[]");
  process.exit(0);
}
if (command === "issue create" && mode === "signed-in") {
  process.stdout.write(${JSON.stringify(`${FAKE_ISSUE.url}\n`)});
  process.exit(0);
}
process.stderr.write("the fake gh refused\\n");
process.exit(mode === "signed-out" ? 4 : 1);
`;

function quoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function ghCall(line: string): GhCall {
  const parsed: unknown = JSON.parse(line);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("args" in parsed) ||
    !Array.isArray(parsed.args) ||
    !("stdin" in parsed)
  ) {
    throw new TypeError("the fake gh recorded a call it cannot read");
  }
  return { args: parsed.args.map(String), stdin: String(parsed.stdin) };
}

export function fakeGhOf(userData: string): FakeGh {
  const directory = join(dirname(userData), "fake-gh");
  const calls = join(directory, "calls.ndjson");
  const recorded = () =>
    existsSync(calls)
      ? readFileSync(calls, "utf8").split("\n").filter(Boolean).map(ghCall)
      : [];
  return {
    bin: join(directory, "bin"),
    answer: (mode) => {
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, "mode"), mode);
    },
    find: (issues) => {
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, "found.json"), JSON.stringify(issues));
    },
    issues: () =>
      recorded().filter(
        ({ args: [group, verb] }) => [group, verb].join(" ") === "issue create",
      ),
    searches: () =>
      recorded()
        .filter(({ args }) => args[1] === "list")
        .map(({ args }) =>
          [
            args[0],
            ...args.filter((arg) => /^--(?:state|search)=/u.test(arg)),
          ].join(" "),
        ),
  };
}

export function putFakeGhFirst(
  userData: string,
  env: Record<string, string>,
): void {
  const { bin } = fakeGhOf(userData);
  const recorder = join(dirname(bin), "gh.cjs");
  const script = join(bin, "gh");
  mkdirSync(bin, { recursive: true });
  writeFileSync(recorder, RECORDER);
  writeFileSync(
    script,
    `#!/bin/sh\nexec ${quoted(process.execPath)} ${quoted(recorder)} "$@"\n`,
  );
  chmodSync(script, EXECUTABLE);
  execFileSync(script, ["--version"], { stdio: "ignore" });
  env.PATH = `${bin}:${env.PATH ?? ""}`;
}
