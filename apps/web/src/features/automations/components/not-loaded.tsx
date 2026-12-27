import { ErrorLine } from "~/components/error-line";
import { Button } from "~/components/ui/button";
import type { AutomationCode } from "~/lib/automation-messages";
import { MESSAGES } from "~/lib/messages";

type NotLoadedProps = {
  code: Extract<AutomationCode, `${string}NOT_LOADED`>;
  onRetry: () => void;
};

export function NotLoaded({ code, onRetry }: NotLoadedProps) {
  const { text, action } = MESSAGES[code];
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <ErrorLine id="automations-error" text={text} />
      <Button variant="outline" size="xs" onClick={onRetry}>
        {action}
      </Button>
    </div>
  );
}
