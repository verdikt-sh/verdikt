import type { AccountProgram } from "@repo/core/modules/account-folder/account-folder.service";

export type {
  AccountProgramInput,
  AccountStatus,
  SignInListener,
  SignInRun,
  SignOutEnd,
} from "@repo/core/modules/account-folder/account-folder.service";

export const CODEX_ACCOUNT_PORT = Symbol("CODEX_ACCOUNT_PORT");

export type CodexAccountPort = AccountProgram;
