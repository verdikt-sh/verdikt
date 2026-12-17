import type { ACCOUNT_LEVELS } from "@repo/core/modules/claude-account/domain/claude-account.catalog";

export type AccountState =
  | "signed-in"
  | "signed-out"
  | "signing-in"
  | "unknown"
  | "not-read";

export type AuthStatus =
  | {
      kind: "read";
      loggedIn: boolean;
      email: string | null;
      plan: string | null;
    }
  | { kind: "unreadable" };

export interface ClaudeAccountView {
  id: string;
  kind: "default" | "added";
  name: string | null;
  state: AccountState;
  email: string | null;
  plan: string | null;
}

export type SignInFailure = "exited" | "timed-out" | "not-signed-in";

export type SignInChange =
  | { kind: "started" }
  | { kind: "link"; url: string; manualUrl: string | null }
  | { kind: "signed-in"; email: string | null; plan: string | null }
  | { kind: "failed"; reason: SignInFailure }
  | { kind: "cancelled" };

export type AccountLevel = (typeof ACCOUNT_LEVELS)[number];

export type AccountChoice =
  | { kind: "default" }
  | { kind: "added"; accountId: string };

export interface AccountStart {
  sessionId: string;
  taskId: string;
}

export interface LevelAnswer {
  level: AccountLevel;
  choice: AccountChoice | null;
}

export interface ResolvedAccount {
  choice: AccountChoice;
  level: AccountLevel;
}

export interface StartingAccount extends ResolvedAccount {
  env: Readonly<Record<string, string>>;
}
