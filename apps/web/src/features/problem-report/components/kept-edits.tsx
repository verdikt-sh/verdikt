import { Button } from "~/components/ui/button";
import { messageOf } from "~/lib/messages";

export function KeptEdits({ onDiscard }: { onDiscard: () => void }) {
  const { text, action } = messageOf("REPORT.EDITS_KEPT");
  return (
    <p className="text-note-muted">
      {text}{" "}
      <Button variant="brand-link" size="inline" onClick={onDiscard}>
        {action}
      </Button>
    </p>
  );
}
