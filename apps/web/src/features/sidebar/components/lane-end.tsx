import { GitBranch } from "lucide-react";

type LaneEndProps = {
  worktree: string;
};

export function LaneEnd({ worktree }: LaneEndProps) {
  return (
    <span className="flex min-w-0 shrink-9999 items-center gap-1 text-label text-muted-foreground group-data-dim/row:opacity-65">
      <GitBranch aria-hidden="true" className="size-3 shrink-0" />
      <span className="truncate font-mono">{worktree}</span>
    </span>
  );
}
