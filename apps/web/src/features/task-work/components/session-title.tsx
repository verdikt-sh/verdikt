import type { Session } from "@repo/sdk";

import { useAgentLabel, useAgentMark } from "~/api/agent.queries";
import { AgentIcon } from "~/components/agent-icon";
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
  const agent = useAgentLabel(session.agent);
  const mark = useAgentMark(session.agent);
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
      {mark !== null && (
        <span className="flex shrink-0 items-center gap-1 text-row-muted">
          <AgentIcon path={mark.icon} className="size-3.5" />
          <span className="max-lg:sr-only">{mark.shortLabel}</span>
        </span>
      )}
      {(hooksOff || silent) && session.state === "on" && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="hint" tabIndex={0} className="app-no-drag">
              {NO_STATUS}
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
