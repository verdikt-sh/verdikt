import type { ServerConnection } from "@repo/sdk";
import { Cloud, MessageSquare, Users } from "lucide-react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { type DialogPoint, DialogPoints } from "~/components/dialog-points";
import { OnlyOnServerNote } from "~/components/only-on-server-note";
import type { OnlyOnServer } from "~/lib/only-on-server";
import { type SharingHold, sharingHoldOf } from "~/lib/sharing-hold";

type LeftConnection = Pick<
  ServerConnection,
  "link" | "incompatibility" | "copiesConversations" | "deletesConversations"
>;

type MoveToPersonalDialogProps = {
  organisation: string;
  connection: LeftConnection | null;
  membersCommented: boolean | null;
  accountPoints?: readonly DialogPoint[];
  onlyOnServer?: OnlyOnServer | null;
  opener: HTMLElement | null;
  onClose: () => void;
  onConfirm: () => void;
};

const TEAM_SEES = {
  none: "Your team no longer sees it, its documents or your comments.",
  unchecked: "Your team no longer sees it once the server is reached.",
  unreachable:
    "The server can't be reached: your team still sees the task until it can.",
  paused: "Sharing is paused: your team still sees the task until it resumes.",
} as const satisfies Record<SharingHold, string>;

const COPIES_MAY_BE_DELETED =
  "If the server has copies of its conversations, they are deleted once it can do it.";

const COPIES_DELETED = {
  none: "The server's copies of its conversations are deleted.",
  unchecked: COPIES_MAY_BE_DELETED,
  unreachable:
    "The server's copies of its conversations are deleted once it can be reached.",
  paused: COPIES_MAY_BE_DELETED,
} as const satisfies Record<SharingHold, string>;

const PICKED_UP: DialogPoint = {
  icon: Users,
  text: "If a teammate picked up this task, their agent stops and they can't continue it. Their code stays on their computer.",
};

function commentsPoint(membersCommented: boolean | null): DialogPoint[] {
  if (membersCommented === false) {
    return [];
  }
  return [
    {
      icon: MessageSquare,
      text:
        membersCommented === null
          ? "If your teammates commented, their comments, and your replies in their threads, don't come with it."
          : "Your teammates' comments, and your replies in their threads, don't come with it.",
    },
  ];
}

function conversationsText(connection: LeftConnection | null): string | null {
  const copies = connection?.copiesConversations ?? null;
  const deletes = connection?.deletesConversations ?? null;
  if (copies === false) {
    return null;
  }
  if (copies === null || deletes === null) {
    return COPIES_MAY_BE_DELETED;
  }
  return deletes
    ? COPIES_DELETED[sharingHoldOf(connection)]
    : "The server's copies of its conversations stay until the server is updated.";
}

function conversationsPoint(connection: LeftConnection | null): DialogPoint[] {
  const text = conversationsText(connection);
  return text === null ? [] : [{ icon: Cloud, text }];
}

export function MoveToPersonalDialog({
  organisation,
  connection,
  membersCommented,
  accountPoints = [],
  onlyOnServer = null,
  opener,
  onClose,
  onConfirm,
}: MoveToPersonalDialogProps) {
  return (
    <ConfirmDialog
      title="Move to Personal?"
      description={`The task leaves ${organisation}, and you keep working on it as before. ${TEAM_SEES[sharingHoldOf(connection)]}`}
      confirmLabel={onlyOnServer === null ? "Move" : "Move without them"}
      ready={onlyOnServer?.isComingBack !== true}
      variant="default"
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {onlyOnServer === null ? null : (
        <OnlyOnServerNote
          organisation={organisation}
          only={onlyOnServer}
          isReachable={connection?.link !== "unreachable"}
          otherwise="If you move the task now, the server deletes it all and nothing brings it back."
        />
      )}
      <DialogPoints
        points={[
          ...accountPoints,
          PICKED_UP,
          ...commentsPoint(membersCommented),
          ...conversationsPoint(connection),
        ]}
      />
    </ConfirmDialog>
  );
}
