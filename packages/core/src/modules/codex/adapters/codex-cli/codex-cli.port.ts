import type { CodexOwnSandbox } from "@repo/core/modules/codex/domain/codex-agent/codex-sandbox.types";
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
}

export interface CodexCliPort {
  listedModels(executable: string): Promise<readonly CodexListedModel[] | null>;
  isSignedIn(executable: string): Promise<boolean | null>;
  trustOf(
    executable: string,
    hooks: readonly CodexHook[],
  ): Promise<readonly CodexHookTrust[] | null>;
  ownSettings(executable: string): Promise<CodexSettings | null>;
}
