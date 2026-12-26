export type FlowLaunchFrom = "base" | "local";

export type FlowAgainFrom = FlowLaunchFrom | "worktree";

export interface FlowTaskRead {
  kind: "worktree";
  launched: FlowSource | null;
}

export type FlowRepoSource =
  | { kind: "base"; ref: string; commit: string }
  | { kind: "working-tree" };

export type FlowSource =
  | FlowRepoSource
  | { kind: "worktree"; launched: FlowRepoSource | null };
