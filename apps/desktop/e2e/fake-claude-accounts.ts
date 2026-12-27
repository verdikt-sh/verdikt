import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { test } from "@playwright/test";

import { fakeClaude } from "./fake-claude.js";

const EXECUTABLE = 0o755;

export const TERMINAL_ACCOUNT = "robin@example.com";

export const SIGN_IN_PAGE = "https://example.com/oauth/authorize?browser=1";

export type AccountStart = {
  email: string;
  config: string;
  conversation: string;
  resumed: boolean;
};

export type AccountClaude = {
  env: Record<string, string>;
  starts: () => AccountStart[];
  emails: () => string[];
  signOut: (email: string) => void;
  finishInBrowser: (email: string) => void;
};

type SignIn = { email: string; config: string };

function quoted(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

function accountProgram(files: {
  starts: string;
  signIns: string;
  browser: string;
}): string {
  return `
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const files = ${JSON.stringify(files)};
const args = process.argv.slice(2);
const config = process.env.CLAUDE_CONFIG_DIR ?? "";
const signedIn = join(config, "signed-in-as");
const email = () =>
  config === ""
    ? ${JSON.stringify(TERMINAL_ACCOUNT)}
    : existsSync(signedIn) ? readFileSync(signedIn, "utf8") : "";
const valueOf = (flag) => {
  const at = args.indexOf(flag);
  return at === -1 ? null : args[at + 1];
};
const signIn = (as) => {
  writeFileSync(signedIn, as);
  appendFileSync(files.signIns, JSON.stringify({ email: as, config }) + "\\n");
  process.exit(0);
};

if (args[0] === "auth" && args[1] === "login") {
  spawnSync(process.env.BROWSER, [${JSON.stringify(SIGN_IN_PAGE)}]);
  process.stdout.write("visit https://example.com/oauth/authorize?manual=1\\n");
  let typed = "";
  process.stdin.on("data", (chunk) => {
    typed += String(chunk);
    if (typed.includes("\\n")) signIn(typed.trim());
  });
  setInterval(() => {
    if (existsSync(files.browser)) {
      const as = readFileSync(files.browser, "utf8");
      rmSync(files.browser);
      signIn(as);
    }
  }, 100);
} else if (args[0] === "auth" && args[1] === "logout") {
  rmSync(signedIn, { force: true });
} else if (args[0] === "auth") {
  const as = email();
  process.stdout.write(
    JSON.stringify(as === "" ? { loggedIn: false } : { loggedIn: true, email: as, subscriptionType: "max" }),
  );
  process.exitCode = as === "" ? 1 : 0;
} else {
  const resumed = valueOf("--resume");
  appendFileSync(
    files.starts,
    JSON.stringify({
      email: email(),
      config,
      conversation: resumed ?? valueOf("--session-id") ?? "",
      resumed: resumed !== null,
    }) + "\\n",
  );
}
`;
}

function entriesOf<Entry>(file: string): Entry[] {
  return existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line): Entry => JSON.parse(line) as Entry)
    : [];
}

export function fakeClaudeAccounts(): AccountClaude {
  const plain = fakeClaude();
  const env = { ...plain, FAKE_AGENT_CONVERSATION: "keep" };
  const [bin = ""] = (plain.PATH ?? "").split(":");
  const claude = join(bin, "claude");
  const session = join(bin, "claude-session");
  const program = join(bin, "accounts.mjs");
  const files = {
    starts: test.info().outputPath("account-starts.ndjson"),
    signIns: test.info().outputPath("account-sign-ins.ndjson"),
    browser: test.info().outputPath("signed-in-browser"),
  };
  renameSync(claude, session);
  writeFileSync(program, accountProgram(files));
  const account = `${quoted(process.execPath)} ${quoted(program)} "$@"`;
  writeFileSync(
    claude,
    [
      "#!/bin/sh",
      'if [ "$1" = "--settings" ]; then shift 2; fi',
      'case "$1" in',
      `  auth) exec ${account} ;;`,
      "  --version|-p) ;;",
      `  *) ${account} ;;`,
      "esac",
      `exec ${quoted(session)} "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(claude, EXECUTABLE);
  execFileSync(claude, ["--version"], { stdio: "ignore" });
  const starts = (): AccountStart[] => entriesOf<AccountStart>(files.starts);
  return {
    env,
    starts,
    emails: () => starts().map(({ email }) => email),
    signOut: (email) => {
      const signedIn = entriesOf<SignIn>(files.signIns).findLast(
        (one) => one.email === email,
      );
      if (signedIn === undefined) {
        throw new Error(`${email} never signed in`);
      }
      rmSync(join(signedIn.config, "signed-in-as"));
    },
    finishInBrowser: (email) => {
      writeFileSync(files.browser, email);
    },
  };
}
