export interface ToolUseResponseDto {
  repoId: string | null;
  name: string;
  usedBy: string[];
  allowedIn: string[];
}

export interface ToolUsesResponseDto {
  uses: ToolUseResponseDto[];
}
