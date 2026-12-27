import { FolderGit2 } from "lucide-react";

import { cn } from "~/lib/cn";
import type { Span } from "~/lib/match";

const GRID =
  "relative grid h-full grid-cols-[minmax(0,1fr)_auto_84px] items-center gap-3 border-b px-4 hover:bg-accent/50 @sm:grid-cols-[minmax(0,1fr)_80px_auto_84px] @2xl:grid-cols-[minmax(0,1fr)_112px_168px_84px_84px]";

const MARKS =
  "[&_mark]:bg-transparent [&_mark]:font-semibold [&_mark]:text-foreground";

export function Marked({
  text,
  marks,
}: {
  text: string;
  marks: readonly Span[];
}) {
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const [start, end] of marks) {
    if (start > from) {
      parts.push(text.slice(from, start));
    }
    parts.push(<mark key={start}>{text.slice(start, end)}</mark>);
    from = end;
  }
  parts.push(text.slice(from));
  return parts;
}

export function RowGrid({ children }: { children: React.ReactNode }) {
  return <div className={cn(GRID, MARKS, "text-item")}>{children}</div>;
}

export function RepoCell({ name }: { name: string }) {
  return (
    <span className="hidden min-w-0 items-center gap-1.5 text-note-muted @sm:flex">
      <FolderGit2 aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}
