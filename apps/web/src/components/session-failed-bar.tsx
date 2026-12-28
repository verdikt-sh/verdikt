import { RotateCw } from "lucide-react";

import { NewConversationLink } from "~/components/new-conversation-link";
import { StatusDot } from "~/components/status-glyph";
import { Banner } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { SESSION_STATUS_LOOK } from "~/lib/session-status";

type SessionFailedBarProps = {
  cause: string;
  taskId: string | null;
  action?: string;
  retry: string;
  disabledReason: string | null;
  newDisabledReason?: string | null;
  retrying: boolean;
  onRetry: () => void;
};

export function SessionFailedBar({
  cause,
  taskId,
  action = "Retry",
  retry,
  disabledReason,
  newDisabledReason = disabledReason,
  retrying,
  onRetry,
}: SessionFailedBarProps) {
  const blocked = disabledReason !== null || retrying;
  return (
    <Banner
      tone="destructive"
      role="alert"
      edge="bottom"
      fit="wrap"
      icon={
        <StatusDot aria-hidden="true" tone={SESSION_STATUS_LOOK.failed.role} />
      }
      title={cause}
      aside={
        <>
          {taskId !== null && (
            <NewConversationLink
              taskId={taskId}
              disabledReason={newDisabledReason}
            />
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                aria-disabled={blocked ? true : undefined}
                onClick={() => {
                  if (!blocked) {
                    onRetry();
                  }
                }}
              >
                <RotateCw aria-hidden="true" />
                {action}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{disabledReason ?? retry}</TooltipContent>
          </Tooltip>
        </>
      }
    />
  );
}
