import type { ScriptName } from "@repo/core/modules/script/script.config";

export interface TrustedRepoScriptResponseDto {
  script: ScriptName;
  file: string;
}

export interface TrustedRepoResponseDto {
  repoId: string;
  name: string;
  scripts: TrustedRepoScriptResponseDto[];
  flowScripts: string[];
  flows: string[];
  tools: string[];
  mcpServers: string[];
}

export interface TrustedReposResponseDto {
  repos: TrustedRepoResponseDto[];
  personalFlows: string[];
  personalTools: string[];
  personalMcpServers: string[];
  portRangeSize: number;
}
