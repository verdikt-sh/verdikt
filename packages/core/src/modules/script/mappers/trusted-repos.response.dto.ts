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
  mcpServers: string[];
}

export interface TrustedReposResponseDto {
  repos: TrustedRepoResponseDto[];
  personalMcpServers: string[];
  portRangeSize: number;
}
