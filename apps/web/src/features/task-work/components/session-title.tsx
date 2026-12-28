import type { Session } from "@repo/sdk";
import { CircleSlash } from "lucide-react";

import { useAgentLabel, useAgentMark } from "~/api/agent.queries";
import { AgentMark } from "~/components/agent-mark";
import { StatusGlyph } from "~/components/status-glyph";
import { Badge } from "~/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { WorkHere, WorkTitle } from "~/components/work-title";
import {
  useSessionSilent,
  useSessionStatus,
} from "~/hooks/use-session-statuses";
import { MESSAGES, messageOf } from "~/lib/messages";

type SessionTitleProps = {
  taskId: string;
  taskTitle: string;
  session: Session;
  hooksOff: boolean;
};

const NO_STATUS = MESSAGES["SESSION.NO_STATUS"].text;

export function SessionTitle({
  taskId,
  taskTitle,
  session,
  hooksOff,
}: SessionTitleProps) {
  const status = useSessionStatus(session);
  const mark = useAgentMark(session.agent);
  const agent = useAgentLabel(session.agent);
  const silent = useSessionSilent(session);
  const unheard = messageOf(hooksOff ? "SESSION.HOOKS_OFF" : "SESSION.SILENT", {
    agent,
  });
  return (
    <span className="flex min-w-0 items-center gap-2">
      <WorkTitle taskId={taskId} title={taskTitle} />
      <span
        aria-hidden="true"
        className="shrink-0 text-intro-muted text-muted-foreground/50"
      >
        /
      </span>
      <WorkHere taskId={taskId}>{session.title}</WorkHere>
      <StatusGlyph status={status} />
      <AgentMark mark={mark} name="wide-only" className="text-row-muted" />
      {(hooksOff || silent) && session.state === "on" && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="hint" tabIndex={0} className="app-no-drag">
              <CircleSlash
                aria-hidden="true"
                className="hidden @max-md/header:block"
              />
              <span className="@max-md/header:sr-only">{NO_STATUS}</span>
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            {unheard.text} {unheard.detail}
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}
