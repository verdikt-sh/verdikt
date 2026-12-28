import { AgentPicker } from "~/components/agent-menus/agent-picker";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import type { WritingAgent } from "~/hooks/use-writing-agent";

type AskAgentButtonProps = {
  writing: WritingAgent;
  ready: boolean;
};

export function AskAgentButton({
  writing: { agent, offered, pick },
  ready,
}: AskAgentButtonProps) {
  if (agent === null) {
    return null;
  }
  return (
    <div className="flex items-center gap-1">
      {offered.length > 0 && (
        <AgentPicker
          agent={agent}
          chosen={agent.id}
          offered={offered}
          placeholder={agent.label}
          onPick={pick}
        />
      )}
      <Button type="submit" size="sm" disabled={!ready}>
        Ask {agent.shortLabel}
        <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
      </Button>
    </div>
  );
}
