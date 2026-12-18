import type { Repo } from "@repo/sdk";

import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { TOO_LONG } from "~/features/new-task/lib/composer";

type NewTaskNoteProps = {
  notOffered: boolean;
  tooLong: boolean;
  repo: Pick<Repo, "firstName" | "startingRef"> | null;
  localDraftName: string | null;
};

export function NewTaskNote({
  notOffered,
  tooLong,
  repo,
  localDraftName,
}: NewTaskNoteProps) {
  if (notOffered) {
    return <ModelNotOffered />;
  }
  if (tooLong) {
    return (
      <p role="alert" className="mt-3 text-center text-note-muted">
        {TOO_LONG.text} {TOO_LONG.detail}
      </p>
    );
  }
  if (localDraftName !== null) {
    return (
      <p role="status" className="mt-3 text-center text-note-muted">
        <span className="font-mono">/{localDraftName}</span> is a local draft:
        the task&apos;s worktree may not have it or the skills it calls.
      </p>
    );
  }
  const starting = repo?.startingRef ?? null;
  if (starting !== null && !starting.isBaseRef) {
    return (
      <p role="note" className="mt-3 text-center text-note-muted">
        This repo has no remote default branch: the worktree starts from{" "}
        <span className="font-mono">{starting.ref}</span>, the branch checked
        out in the clone.
      </p>
    );
  }
  return (
    <p role="note" className="mt-3 text-center text-note-muted">
      A new worktree on{" "}
      <span className="font-mono">{repo?.firstName ?? "you"}/…</span>
      {starting === null ? null : (
        <>
          {" "}
          from <span className="font-mono">{starting.ref}</span>, fetched first
        </>
      )}
      , then <span className="font-mono">.verdikt/launch.sh</span>, then Claude.
    </p>
  );
}
