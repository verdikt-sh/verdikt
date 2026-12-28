export interface AwaitSessionStartResponseDto {
  kind: "started" | "played-by-flow" | "off" | "worktree-failed" | "failed";
  code: string | null;
}
