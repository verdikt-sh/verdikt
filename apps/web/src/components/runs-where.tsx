import { MESSAGES } from "~/lib/messages";

export function RunsWhere({ onCheckout }: { onCheckout: boolean }) {
  return (
    <p className="text-note-muted leading-tight">
      {MESSAGES[onCheckout ? "RUN_PLACE.CHECKOUT" : "RUN_PLACE.WORKTREE"].text}
    </p>
  );
}
