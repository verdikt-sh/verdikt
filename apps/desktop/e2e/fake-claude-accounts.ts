import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { test } from "@playwright/test";

import { fakeClaude } from "./fake-claude.js";

const EXECUTABLE = 0o755;

export const TERMINAL_ACCOUNT = "robin@example.com";

export type AccountClaude = {
  env: Record<string, string>;
  startedOn: () => string[];
};

function quoted(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

export function fakeClaudeAccounts(): AccountClaude {
  const env = fakeClaude();
  const [bin = ""] = (env.PATH ?? "").split(":");
  const session = join(bin, "claude");
  const starts = test.info().outputPath("account-starts.txt");
  writeFileSync(join(bin, "claude-session"), readFileSync(session, "utf8"));
  chmodSync(join(bin, "claude-session"), EXECUTABLE);
  writeFileSync(
    session,
    [
      "#!/bin/sh",
      'if [ "$1" = "--settings" ]; then shift 2; fi',
      'signed_in="$CLAUDE_CONFIG_DIR/signed-in-as"',
      `if [ -z "$CLAUDE_CONFIG_DIR" ]; then email=${quoted(TERMINAL_ACCOUNT)}`,
      'elif [ -f "$signed_in" ]; then email=$(cat "$signed_in")',
      "else email=; fi",
      'case "$1 $2" in',
      '  "auth login")',
      "    echo 'visit https://example.com/oauth/authorize?manual=1'",
      "    read -r code",
      `    printf '%s' "$code" > "$signed_in"; exit 0 ;;`,
      '  "auth logout") rm -f "$signed_in"; exit 0 ;;',
      '  "auth status")',
      `    if [ -z "$email" ]; then echo '{"loggedIn":false}'; exit 1; fi`,
      `    printf '{"loggedIn":true,"email":"%s","subscriptionType":"max"}\\n' "$email"; exit 0 ;;`,
      "esac",
      'case "$1" in',
      "  --version|-p) ;;",
      `  *) printf '%s\\n' "$email" >> ${quoted(starts)} ;;`,
      "esac",
      `exec ${quoted(join(bin, "claude-session"))} "$@"`,
      "",
    ].join("\n"),
  );
  return {
    env,
    startedOn: () =>
      existsSync(starts)
        ? readFileSync(starts, "utf8").split("\n").filter(Boolean)
        : [],
  };
}
