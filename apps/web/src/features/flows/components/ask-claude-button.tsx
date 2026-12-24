import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";

type AskClaudeButtonProps = { ready: boolean; blocked: string | null };

export function AskClaudeButton({ ready, blocked }: AskClaudeButtonProps) {
  return (
    <Button
      type="submit"
      size="sm"
      disabled={!ready}
      title={blocked ?? undefined}
    >
      Ask Claude
      <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
    </Button>
  );
}
