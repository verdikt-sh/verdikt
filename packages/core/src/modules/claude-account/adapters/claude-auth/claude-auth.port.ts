import type { AuthStatus } from "@repo/core/modules/claude-account/domain/claude-account.types";

export type { AuthStatus };

export const CLAUDE_AUTH_PORT = Symbol("CLAUDE_AUTH_PORT");

export interface ClaudeAuthInput {
  accountId: string;
  executable: string;
  folder: string;
}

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

export interface ClaudeAuthPort {
  status(input: ClaudeAuthInput): Promise<AuthStatus>;
  signIn(input: ClaudeAuthInput, listener: SignInListener): Promise<SignInRun>;
  signOut(input: ClaudeAuthInput): Promise<SignOutEnd>;
}
