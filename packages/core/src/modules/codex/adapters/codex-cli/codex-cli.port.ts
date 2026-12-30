import type { CodexOwnSandbox } from "@repo/core/modules/codex/domain/codex-agent/codex-sandbox.types";
import type { CodexShellEnvironment } from "@repo/core/modules/codex/domain/codex-agent/codex-shell-environment.types";
import type {
  CodexModelTiers,
  CodexOwnSpeed,
} from "@repo/core/modules/codex/domain/codex-speed/codex-speed.types";

export const CODEX_CLI_PORT = Symbol("CODEX_CLI_PORT");

export interface CodexListedModel extends CodexModelTiers {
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

export interface CodexSettings extends CodexOwnSpeed, CodexOwnSandbox {
  instructions: string | null;
  ownServer: boolean;
  credentialStore: string | null;
  shellEnvironment: CodexShellEnvironment;
  foldersKnown: readonly string[];
}

export interface CodexPrintRequest {
  model: string | null;
  system: string;
  prompt: string;
  credentialStore: string | null;
  timeoutMs: number;
  maxBytes: number;
  env: Readonly<Record<string, string>>;
  signal: AbortSignal | null;
}

export type CodexPrinted =
  | { kind: "answered"; text: string }
  | { kind: "refused" }
  | { kind: "stopped" };

export interface CodexSkill {
  name: string;
  description: string | null;
  scope: string;
  file: string;
}

export interface CodexCliPort {
  listedModels(executable: string): Promise<readonly CodexListedModel[] | null>;
  isSignedIn(executable: string): Promise<boolean | null>;
  trustOf(
    executable: string,
    hooks: readonly CodexHook[],
  ): Promise<readonly CodexHookTrust[] | null>;
  listedSkills(
    executable: string,
    folder: string,
  ): Promise<readonly CodexSkill[] | null>;
  ownSettings(executable: string): Promise<CodexSettings | null>;
  printed(
    executable: string,
    request: CodexPrintRequest,
  ): Promise<CodexPrinted>;
}
