import type { AccountProgram } from "@repo/core/modules/account-folder/account-folder.service";

export type {
  AccountProgramInput,
  AccountStatus,
  SignInEnd,
  SignInLink,
  SignInListener,
  SignInRun,
  SignOutEnd,
} from "@repo/core/modules/account-folder/account-folder.service";

export const CLAUDE_ACCOUNT_PORT = Symbol("CLAUDE_ACCOUNT_PORT");

export type ClaudeAccountPort = AccountProgram;
