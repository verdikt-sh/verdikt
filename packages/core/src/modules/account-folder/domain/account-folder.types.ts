import type { DataPathName } from "@repo/core/libs/paths/data-path";

export interface SignInLink {
  url: string;
  manualUrl: string | null;
  opened: boolean;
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

export type SignInRead =
  | {
      kind: "read";
      signedIn: boolean;
      email: string | null;
      plan: string | null;
    }
  | { kind: "unreadable" };

export type AccountStatus =
  | SignInRead
  | { kind: "outside-sign-in"; by: string };

export interface KeptAccount {
  id: string;
  own: boolean;
}

export interface AccountProgramInput {
  accountId: string;
  executable: string;
  folder: string;
  own: boolean;
}

export interface AccountProgram {
  status(input: AccountProgramInput): Promise<AccountStatus>;
  signIn(
    input: AccountProgramInput,
    listener: SignInListener,
  ): Promise<SignInRun>;
  signOut(input: AccountProgramInput): Promise<SignOutEnd>;
}

export interface AccountConversations {
  folder: string;
  seenAs: string;
}

export type AccountFolderPlace =
  | { kind: "usable"; folder: string }
  | { kind: "missing"; folder: string }
  | { kind: "refused" };

export interface OwnHome {
  folder: string;
  userHome: string;
  seedFile: string | null;
}

export interface KeptFolder {
  seen: string;
  kept: string;
}

export interface FileSources {
  own: string | null;
  here: string | null;
  ownFolder: string | null;
}

export interface WrittenFile {
  name: string;
  ownFolder: string | null;
  textOf(sources: FileSources): string | null;
}

type AgentDataFolder<Holding extends string> = Extract<
  DataPathName,
  `${string}-${Holding}`
>;

export interface AccountFolderLayout {
  provider: string;
  accounts: AgentDataFolder<"accounts">;
  conversations: AgentDataFolder<"conversations">;
  kept: readonly [KeptFolder, ...KeptFolder[]];
  links: readonly string[];
  copies: readonly string[];
  written: readonly WrittenFile[];
  seed: { name: string; textOf(own: string): string | null } | null;
}

export interface AccountHome {
  program: AccountProgram;
  locate(): Promise<string | null>;
  required(): Promise<string>;
  own(): Promise<OwnHome>;
  environmentIn(folder: string): Record<string, string>;
}
