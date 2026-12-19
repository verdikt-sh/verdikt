export interface AgentFileResponse {
  path: string;
  lines: number;
}

export interface ListAgentFilesResponseDto {
  files: AgentFileResponse[];
}
