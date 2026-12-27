import type { PrintRequest } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import { STRICT_MCP_FLAG } from "@repo/core/modules/claude-code/adapters/claude-code/claude-control.constants";
import { signInSettingsOf } from "@repo/core/modules/claude-code/domain/outside-sign-in/outside-sign-in.catalog";

export const PRINT_OWNER = { kind: "claude-code", id: "print" } as const;

export const PRINT_ENV: Readonly<Record<string, string>> = {
  CLAUDE_CODE_ENTRYPOINT: "sdk-cli",
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
};

export const PRINT_END_GRACE_MS = 2000;

export const UNKNOWN_OPTION = "unknown option";

const ISOLATED_ARGS = ["--safe-mode", "--setting-sources", "user"];

type PrintedAs = Pick<
  PrintRequest,
  "model" | "system" | "answerLanguage" | "isolated" | "env"
>;

export function printArgs({
  model,
  system,
  answerLanguage,
  isolated,
  env,
}: PrintedAs): string[] {
  return [
    "-p",
    "--model",
    model,
    "--output-format",
    "text",
    "--no-session-persistence",
    STRICT_MCP_FLAG,
    "--settings",
    JSON.stringify({
      disableAllHooks: true,
      language: answerLanguage,
      ...signInSettingsOf(env),
    }),
    "--tools",
    "",
    "--max-turns",
    "1",
    "--system-prompt",
    system,
    ...(isolated ? ISOLATED_ARGS : []),
  ];
}
