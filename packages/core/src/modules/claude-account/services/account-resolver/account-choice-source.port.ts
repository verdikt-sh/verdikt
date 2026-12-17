import type {
  AccountChoice,
  AccountLevel,
  AccountStart,
} from "@repo/core/modules/claude-account/domain/claude-account.types";

export type { AccountChoice, AccountLevel, AccountStart };

export const ACCOUNT_CHOICE_SOURCES = Symbol("ACCOUNT_CHOICE_SOURCES");

export interface AccountChoiceSource {
  readonly level: AccountLevel;
  choose(start: AccountStart): Promise<AccountChoice | null>;
}

export const DEFAULT_CHOICE_SOURCE: AccountChoiceSource = {
  level: "default",
  choose: () => Promise.resolve({ kind: "default" }),
};
