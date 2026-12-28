import { RunsWhere } from "~/components/runs-where";
import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { TOO_LONG } from "~/features/new-task/lib/composer";

type NewTaskNoteProps = {
  agentMissing: string | null;
  notOffered: boolean;
  tooLong: boolean;
  onCheckout: boolean;
  localDraftName: string | null;
};

export function NewTaskNote({
  agentMissing,
  notOffered,
  tooLong,
  onCheckout,
  localDraftName,
}: NewTaskNoteProps) {
  if (agentMissing !== null) {
    return (
      <p role="alert" className="text-note-muted">
        {agentMissing}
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
  return <RunsWhere onCheckout={onCheckout} />;
}
