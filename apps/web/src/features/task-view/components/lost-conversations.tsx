import { RotateCw } from "lucide-react";

import type { ConversationPlaces } from "~/api/archive.queries";
import { Button } from "~/components/ui/button";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { cn } from "~/lib/cn";
import { asksAgain, type ConversationLoss } from "~/lib/conversation-place";
import { messageText } from "~/lib/message-text";
import { type MessageCode, MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

export type TaskConversations = {
  places: ConversationPlaces;
  organisation: string;
};

const LOST: Record<Exclude<ConversationLoss, "not-here">, MessageCode> = {
  "signed-out": "ARCHIVED.CONVERSATIONS_SIGNED_OUT",
  "server-away": "ARCHIVED.CONVERSATIONS_UNREACHABLE",
  "app-outdated": "ARCHIVED.CONVERSATIONS_APP_OUTDATED",
  "server-outdated": "ARCHIVED.CONVERSATIONS_SERVER_OUTDATED",
  pruned: "ARCHIVED.CONVERSATIONS_PRUNED",
  "not-kept": "ARCHIVED.CONVERSATIONS_NOT_KEPT",
  "too-large": "ARCHIVED.CONVERSATIONS_TOO_LARGE",
  unchecked: "ARCHIVED.CONVERSATIONS_UNCHECKED",
};

const OWNERS = {
  run: {
    all: "ARCHIVED.ALL_OF_RUN",
    some: "ARCHIVED.SOME_OF_RUN",
    partly: "ARCHIVED.RUN_PARTLY_HERE",
  },
  task: {
    all: "ARCHIVED.ALL_OF_TASK",
    some: "ARCHIVED.SOME_OF_TASK",
    partly: "ARCHIVED.SESSIONS_PARTLY_HERE",
  },
} as const satisfies Record<string, Record<string, MessageCode>>;

export function LostConversations({
  of,
  losses,
  someOpen,
  conversations: { places, organisation },
  className,
}: {
  of: keyof typeof OWNERS;
  losses: readonly (ConversationLoss | null)[];
  someOpen: boolean;
  conversations: TaskConversations;
  className?: string;
}) {
  const { all, some, partly } = OWNERS[of];
  const reasons = new Set(losses.flatMap((loss) => loss ?? []));
  const several = reasons.size > 1 || someOpen;
  return [...reasons].map((reason) => (
    <div
      key={reason}
      className={cn("flex items-center gap-3 text-note-muted", className)}
    >
      <p className="min-w-0 flex-1">
        {messageText(reason === "not-here" ? partly : LOST[reason], {
          organisation,
          device: THIS_DEVICE.device,
          conversations: MESSAGES[several ? some : all].text,
        })}
      </p>
      {asksAgain(reason) && (
        <Button
          size="xs"
          variant="outline"
          aria-disabled={places.asking || undefined}
          aria-busy={places.asking || undefined}
          onClick={() => {
            if (!places.asking) places.askAgain();
          }}
        >
          {places.asking ? (
            <UploadingSpinner />
          ) : (
            <RotateCw aria-hidden="true" />
          )}
          Retry
        </Button>
      )}
    </div>
  ));
}
