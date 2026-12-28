import type { AgentEffort } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";

export type ClaudeEffort = "low" | "medium" | "high" | "xhigh" | "max";

export interface ClaudeModel {
  value: string;
  displayName: string;
  description: string | null;
  effortLevels: readonly ClaudeEffort[];
  supportsFastMode: boolean;
  isDefault: boolean;
  disabled: boolean;
  version: string | null;
  older: boolean;
  resolvedModel: string | null;
}

export interface ClaudeChoice {
  model: string;
  effort: AgentEffort;
  fastMode: boolean;
}

export interface AcceptedOptions {
  command: string;
  version: string | null;
  effort: ClaudeEffort | null;
  fastMode: boolean;
  theme: string | null;
  hookEvents: readonly ClaudeVersionedHookEvent[];
}

export type ClaudeVersionedHookEvent =
  | "UserPromptExpansion"
  | "PostModelSwitch";

export interface OwnSettings {
  theme: string | null;
  hooksOff: boolean;
}

export interface ListedModel {
  value: string;
  displayName: string;
  description: string | null;
  effortLevels: readonly ClaudeEffort[];
  supportsFastMode: boolean;
  disabled: boolean;
  resolvedModel: string | null;
}

export interface ModelListing {
  models: readonly ListedModel[];
  defaultModel: string | null;
  own: OwnSettings | null;
}

export type ProbeAnswer = ModelListing | "unsupported" | null;

export interface PrintRequest {
  model: string;
  system: string;
  answerLanguage: string;
  prompt: string;
  timeoutMs: number;
  queue: string;
  env: Readonly<Record<string, string>>;
  maxBytes: number;
  isolated: boolean;
  signal: AbortSignal | null;
}

export type PrintAnswer =
  | { kind: "answered"; text: string }
  | { kind: "unsupported" }
  | null;

export interface ClaudeCodeInstallation {
  path: string;
  version: string | null;
}

export interface FoundInstallation {
  path: string;
  version: string;
}

export interface MergedModels {
  models: readonly ClaudeModel[];
  complete: boolean;
  hooksOff: boolean;
}
