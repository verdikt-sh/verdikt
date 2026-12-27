export const CLAUDE_ACCOUNT_PORT = Symbol("CLAUDE_ACCOUNT_PORT");

export interface ClaudeAccountInput {
  accountId: string;
  executable: string;
  folder: string;
  own: boolean;
}

export type AuthStatus =
  | {
      kind: "read";
      loggedIn: boolean;
      email: string | null;
      plan: string | null;
    }
  | { kind: "overridden"; by: string }
  | { kind: "unreadable" };

export interface SignInLink {
  url: string;
  manualUrl: string | null;
}

export interface SignInListener {
  onLink(link: SignInLink): void;
}

export interface SignInEnd {
  exitCode: number | null;
  timedOut: boolean;
}

export interface SignInRun {
  write(code: string): void;
  cancel(): Promise<void>;
  ended: Promise<SignInEnd>;
}

export interface SignOutEnd {
  exitCode: number | null;
}

export interface ClaudeAccountPort {
  status(input: ClaudeAccountInput): Promise<AuthStatus>;
  signIn(
    input: ClaudeAccountInput,
    listener: SignInListener,
  ): Promise<SignInRun>;
  signOut(input: ClaudeAccountInput): Promise<SignOutEnd>;
}
