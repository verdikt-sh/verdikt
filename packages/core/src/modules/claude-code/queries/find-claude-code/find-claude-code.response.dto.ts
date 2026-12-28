export interface FindClaudeCodeResponseDto {
  installation: { agent: string; path: string; version: string | null } | null;
}
