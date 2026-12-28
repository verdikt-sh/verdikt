import { RunsWhere } from "~/components/runs-where";
import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { TOO_LONG } from "~/features/new-task/lib/composer";

type NewTaskNoteProps = {
  problem: string | null;
  flowNote: string | null;
  notOffered: boolean;
  tooLong: boolean;
  onCheckout: boolean;
  localDraftName: string | null;
};

export function NewTaskNote({
  problem,
  flowNote,
  notOffered,
  tooLong,
  onCheckout,
  localDraftName,
}: NewTaskNoteProps) {
  if (problem !== null) {
    return (
      <p role="alert" className="text-note-muted">
        {problem}
      </p>
    );
  }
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
  if (flowNote !== null) {
    return (
      <p role="status" className="text-note-muted">
        {flowNote}
      </p>
    );
  }
  return <RunsWhere onCheckout={onCheckout} />;
}
