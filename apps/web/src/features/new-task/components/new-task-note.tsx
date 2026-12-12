import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { TOO_LONG } from "~/features/new-task/lib/composer";

type NewTaskNoteProps = {
  notOffered: boolean;
  tooLong: boolean;
  firstName: string | null;
  localDraftName: string | null;
};

export function NewTaskNote({
  notOffered,
  tooLong,
  firstName,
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
  return (
    <p className="mt-3 text-center text-note-muted">
      A new worktree on{" "}
      <span className="font-mono">{firstName ?? "you"}/…</span>, then{" "}
      <span className="font-mono">.verdikt/launch.sh</span>, then Claude.
    </p>
  );
}
