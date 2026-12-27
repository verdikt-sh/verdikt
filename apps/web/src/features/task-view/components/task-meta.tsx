import { Link } from "@tanstack/react-router";
import { Clock, FolderGit2, GitBranch } from "lucide-react";

type StartedBy = { id: string | null; name: string };

type TaskMetaProps = {
  repoName: string;
  branch: string | null;
  startedBy?: StartedBy | null;
  children?: React.ReactNode;
};

function Origin({ startedBy: { id, name } }: { startedBy: StartedBy }) {
  const text = (
    <>
      <Clock aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">Started by the {name} automation</span>
    </>
  );
  return id === null ? (
    <span className="flex min-w-0 items-center gap-1.5">{text}</span>
  ) : (
    <Link
      to="/automations/$automationId"
      params={{ automationId: id }}
      className="flex min-w-0 items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {text}
    </Link>
  );
}

export function TaskMeta({
  repoName,
  branch,
  startedBy = null,
  children,
}: TaskMetaProps) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-row-muted">
      {startedBy !== null && <Origin startedBy={startedBy} />}
      <span className="flex items-center gap-1.5">
        <FolderGit2 aria-hidden="true" className="size-3.5" />
        <span className="sr-only">Repository </span>
        {repoName}
      </span>
      {branch !== null && startedBy === null && (
        <span className="flex min-w-0 items-center gap-1.5">
          <GitBranch aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="sr-only">Branch </span>
          <span className="truncate font-mono text-command">{branch}</span>
        </span>
      )}
      {children}
    </div>
  );
}
