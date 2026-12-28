import { Link } from "@tanstack/react-router";
import { MessageSquareOff, Plus, RotateCw } from "lucide-react";

import { Button } from "~/components/ui/button";
import { EmptyIcon } from "~/components/ui/empty";
import { Stage } from "~/components/ui/stage";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { messageOf } from "~/lib/messages";

type ConversationNotFoundProps = {
  title: string;
  agent: string;
  taskId: string;
  disabledReason: string | null;
  retrying: boolean;
  onRetry: () => void;
};

const NEW_SESSION = "New session";

const RETRY_HINT = "Look for the conversation again and resume";

export function ConversationNotFound({
  title,
  agent,
  taskId,
  disabledReason,
  retrying,
  onRetry,
}: ConversationNotFoundProps) {
  const blocked = disabledReason !== null || retrying;
  const message = messageOf("SESSION.CONVERSATION_NOT_FOUND", { title, agent });
  return (
    <section
      role="alert"
      aria-label={message.text}
      className="flex min-h-0 flex-1 flex-col"
    >
      <Stage>
        <div className="mx-auto w-full max-w-140 px-8">
          <EmptyIcon>
            <MessageSquareOff aria-hidden="true" className="size-4.5" />
          </EmptyIcon>
          <p className="mt-4 text-title">{message.text}</p>
          <p className="mt-1.5 text-body-muted">{message.detail}</p>
          <div className="mt-5 flex items-center gap-3">
            <Tooltip>
              <TooltipTrigger asChild>
                {disabledReason === null ? (
                  <Button asChild size="sm">
                    <Link to="/tasks/$taskId/new-session" params={{ taskId }}>
                      <Plus aria-hidden="true" />
                      {NEW_SESSION}
                    </Link>
                  </Button>
                ) : (
                  <Button size="sm" aria-disabled={true}>
                    <Plus aria-hidden="true" />
                    {NEW_SESSION}
                  </Button>
                )}
              </TooltipTrigger>
              <TooltipContent>{disabledReason ?? NEW_SESSION}</TooltipContent>
            </Tooltip>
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
                  Retry
                </Button>
              </TooltipTrigger>
              <TooltipContent>{disabledReason ?? RETRY_HINT}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </Stage>
    </section>
  );
}
