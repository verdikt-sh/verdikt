import type { AccountProgram } from "@repo/core/modules/account-folder/account-folder.service";

export type {
  AccountProgramInput,
  AccountStatus,
  SignInListener,
  SignInRun,
  SignOutEnd,
} from "@repo/core/modules/account-folder/account-folder.service";

export const GROK_ACCOUNT_PORT = Symbol("GROK_ACCOUNT_PORT");

export type GrokAccountPort = AccountProgram;
