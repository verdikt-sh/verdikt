import { SquareTerminal } from "lucide-react";

import { Button } from "~/components/ui/button";
import type { TerminalEnding } from "~/features/terminal/stores/terminal";
import { formatCount } from "~/lib/format";
import { messageText } from "~/lib/message-text";
import { type Message, type MessageCode, MESSAGES } from "~/lib/messages";

type ShellEndedProps = {
  label: string;
  ending: TerminalEnding;
  opening: boolean;
  onOpen: () => void;
};

type RefusalCode = Extract<TerminalEnding, { kind: "refused" }>["code"];

const REFUSAL_MESSAGES: Readonly<Record<RefusalCode, MessageCode>> = {
  "TERMINAL.LIMIT_REACHED": "TERMINAL.LIMIT_REACHED",
  "SCRIPT.LAUNCH_NOT_PASSED": "SCRIPT.LAUNCH_NOT_PASSED",
  "TASK.OFF": "TASK.OFF",
  "SESSION.OFF": "SESSION.OFF",
  "SESSION.ALREADY_RUNNING": "SESSION.ALREADY_RUNNING",
  "SESSION.CONVERSATION_NOT_FOUND": "SESSION.CONVERSATION_NOT_FOUND",
  "SESSION.CANNOT_RESUME": "SESSION.CANNOT_RESUME",
  "AGENT.MISSING": "AGENT.MISSING",
  "AGENT.MODEL_NOT_LISTED": "AGENT.MODEL_NOT_LISTED",
  "AGENT.NOT_SET_UP": "AGENT.NOT_SET_UP",
  "FLOW_START.NOT_TRUSTED": "FLOW_STEP.NOT_TRUSTED",
  unexpected: "TERMINAL.NOT_OPENED",
};

export function endingText(ending: TerminalEnding): string {
  switch (ending.kind) {
    case "lost": {
      return MESSAGES["TERMINAL.LOST"].text;
    }
    case "refused": {
      const { text, detail = "" }: Message =
        MESSAGES[REFUSAL_MESSAGES[ending.code]];
      return `${text} ${detail}`.trimEnd();
    }
    case "exited": {
      const { code, signal } = ending.exit;
      if (signal !== null) {
        return messageText("SHELL.SIGNALED");
      }
      return code !== null && code !== 0
        ? messageText("SHELL.EXITED", { code: formatCount(code) })
        : messageText("SHELL.ENDED");
    }
  }
}

export function ShellEnded({
  label,
  ending,
  opening,
  onOpen,
}: ShellEndedProps) {
  return (
    <main
      aria-label={label}
      className="flex flex-1 flex-col items-center justify-center gap-3 p-6"
    >
      <Button size="lg" disabled={opening} onClick={onOpen}>
        <SquareTerminal aria-hidden="true" data-icon="inline-start" />
        Open a shell
      </Button>
      <p role="status" className="text-body-muted">
        {endingText(ending)}
      </p>
    </main>
  );
}
