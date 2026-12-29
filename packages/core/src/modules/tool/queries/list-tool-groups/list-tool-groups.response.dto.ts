import type {
  ToolConfirm,
  ToolInput,
  ToolLanguage,
  ToolLevel,
  ToolOutput,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import type { TrustState } from "@repo/core/modules/trust/trust.service";

export interface ToolProblemResponseDto {
  reason: string;
  line: number | null;
  files: string[];
}

export interface ToolResponseDto {
  name: string;
  level: ToolLevel;
  repoName: string | null;
  file: string;
  script: string;
  language: ToolLanguage | null;
  runsWith: string;
  description: string | null;
  inputs: ToolInput[];
  outputs: ToolOutput[];
  secrets: string[];
  confirm: ToolConfirm;
  timeoutMs: number;
  notifier: boolean;
  trust: TrustState;
  helpers: string[];
  problem: ToolProblemResponseDto | null;
  hidesPersonal: boolean;
  hiddenIn: string[];
}

export interface ToolGroupResponseDto {
  repoId: string;
  repoName: string;
  tools: ToolResponseDto[];
}

export interface ListToolGroupsResponseDto {
  groups: ToolGroupResponseDto[];
  personal: ToolResponseDto[];
}
