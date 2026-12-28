export interface FindAgentResponseDto {
  installation: { path: string; version: string | null } | null;
}
