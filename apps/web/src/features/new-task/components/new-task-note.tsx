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
      <p role="alert" className="text-note-muted">
        {TOO_LONG.text} {TOO_LONG.detail}
      </p>
    );
  }
  if (localDraftName !== null) {
    return (
      <p role="status" className="text-note-muted">
        <span className="font-mono">/{localDraftName}</span> is a local draft:
        it runs as it is on this computer, with its scripts and skills.
      </p>
    );
  }
  return (
    <p className="text-note-muted">
      A new worktree on{" "}
      <span className="font-mono">{firstName ?? "you"}/…</span>, then{" "}
      <span className="font-mono">.verdikt/launch.sh</span>, then Claude.
    </p>
  );
}
