import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";

type AskAgentButtonProps = {
  agentName: string;
  ready: boolean;
  blocked: string | null;
};

export function AskAgentButton({
  agentName,
  ready,
  blocked,
}: AskAgentButtonProps) {
  return (
    <Button
      type="submit"
      size="sm"
      disabled={!ready}
      title={blocked ?? undefined}
    >
      Ask {agentName}
      <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
    </Button>
  );
}
