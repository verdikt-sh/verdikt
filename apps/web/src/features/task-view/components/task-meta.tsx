import { FolderGit2, GitBranch, GitCommitHorizontal } from "lucide-react";

type TaskMetaProps = {
  repoName: string;
  branch: string | null;
  base?: { ref: string; commit: string } | null;
  children?: React.ReactNode;
};

const SHORT_SHA = 7;

export function TaskMeta({
  repoName,
  branch,
  base = null,
  children,
}: TaskMetaProps) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-row-muted">
      <span className="flex items-center gap-1.5">
        <FolderGit2 aria-hidden="true" className="size-3.5" />
        <span className="sr-only">Repository </span>
        {repoName}
      </span>
      {branch !== null && (
        <span className="flex min-w-0 items-center gap-1.5">
          <GitBranch aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="sr-only">Branch </span>
          <span className="truncate font-mono text-command">{branch}</span>
        </span>
      )}
      {base !== null && (
        <span className="flex min-w-0 items-center gap-1.5">
          <GitCommitHorizontal
            aria-hidden="true"
            className="size-3.5 shrink-0"
          />
          <span className="sr-only">Base </span>
          {"from "}
          <span className="truncate font-mono font-semibold text-command">
            {base.ref}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{base.commit.slice(0, SHORT_SHA)}</span>
        </span>
      )}
      {children}
    </div>
  );
}
