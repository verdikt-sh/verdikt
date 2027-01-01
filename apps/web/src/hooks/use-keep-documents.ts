import type { MemberDocument } from "@repo/sdk";

import { useAlwaysKeepDocuments } from "~/api/member-document-keeping.mutations";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShownOffline } from "~/hooks/use-shown-offline";
import { anyAway, type Pinning, pinningOf } from "~/lib/document-stay";
import { messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";

export type DocumentsKeeping = {
  change: "keep" | "stop" | null;
  unreachable: string | null;
  onChange: () => void;
};

function sayNotSaved(error: Error): void {
  notifyFailure(error, "CHANGE.NOT_SAVED");
}

function changeOf(
  pinning: Pinning,
  archived: boolean,
): DocumentsKeeping["change"] {
  if (archived) {
    return pinning === "none" ? null : "stop";
  }
  return pinning === "all" ? "stop" : "keep";
}

export function useKeepDocuments({
  taskId,
  documents,
  archived,
}: {
  taskId: string;
  documents: readonly MemberDocument[];
  archived: boolean;
}): DocumentsKeeping | null {
  const keep = useAlwaysKeepDocuments({ taskId, onError: sayNotSaved });
  const { connection } = useCurrentConnection();
  const { offline } = useShownOffline();
  const pinning = pinningOf(documents);
  if (pinning === null) {
    return null;
  }
  const change = changeOf(pinning, archived);
  const { text, detail } = messageOf("MEMBER_DOCUMENTS.UNREACHABLE", {
    organisation: connection?.organisation.name ?? "",
    device: THIS_DEVICE.device,
  });
  return {
    change,
    unreachable:
      offline && connection !== null && anyAway(documents)
        ? `${text} ${detail}`
        : null,
    onChange: () => {
      keep.mutate({
        documentIds: documents.map(({ id }) => id),
        isPinned: change === "keep",
      });
    },
  };
}
