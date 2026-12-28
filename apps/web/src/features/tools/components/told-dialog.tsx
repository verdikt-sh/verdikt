import { useTaskAgentName } from "~/api/agent.queries";
import { useToolGuide } from "~/api/tool.queries";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { MESSAGES } from "~/lib/messages";

function Guide() {
  const agentName = useTaskAgentName();
  const { text, failed } = useToolGuide();
  if (failed) {
    return (
      <ErrorLine
        id="tool-guide-error"
        text={MESSAGES["TOOL.GUIDE_NOT_READ"].text}
      />
    );
  }
  if (text === null) {
    return <LoadingIndicator />;
  }
  return (
    <Card tone="code" size="snippet">
      <pre
        role="region"
        aria-label={`What ${agentName} is told`}
        tabIndex={0}
        className="max-h-[60dvh] overflow-auto px-3 py-2.5 font-mono text-command whitespace-pre-wrap text-code-foreground"
      >
        {text}
      </pre>
    </Card>
  );
}

export function ToldDialog() {
  const agentName = useTaskAgentName();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost-muted" size="sm">
          What {agentName} is told
        </Button>
      </DialogTrigger>
      <DialogContent
        layout="flush"
        showCloseButton={false}
        className="sm:max-w-160"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">What {agentName} is told</DialogTitle>
          <DialogDescription scale="dialog">
            The same text here, in a session and in a flow. Read only when a
            tool is to be written.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Guide />
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" size="sm">
              Close
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
