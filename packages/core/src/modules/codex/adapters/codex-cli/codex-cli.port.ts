export const CODEX_CLI_PORT = Symbol("CODEX_CLI_PORT");

export interface CodexListedModel {
  slug: string;
  displayName: string;
  description: string | null;
  efforts: readonly string[];
}

export interface CodexHookTrust {
  key: string;
  hash: string;
}

export interface CodexHook {
  event: string;
  matcher: string | null;
  command: string;
  timeoutSeconds: number;
}

export interface CodexInstructions {
  text: string | null;
}

export interface CodexCliPort {
  listedModels(executable: string): Promise<readonly CodexListedModel[] | null>;
  isSignedIn(executable: string): Promise<boolean | null>;
  trustOf(
    executable: string,
    hooks: readonly CodexHook[],
  ): Promise<readonly CodexHookTrust[] | null>;
  ownInstructions(executable: string): Promise<CodexInstructions | null>;
}
