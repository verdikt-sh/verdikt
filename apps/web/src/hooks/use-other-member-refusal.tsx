import type { ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import {
  exceptionDataOf,
  type OtherMemberData,
} from "@repo/sdk/exception-codes";
import { type ReactNode, useState } from "react";

import { useDisconnect } from "~/api/sync.mutations";
import { DisconnectQuestion } from "~/components/app-shell/disconnect-question";
import { OtherMemberLine } from "~/components/other-member-line";
import { useOpenOrganisation } from "~/hooks/use-current-organisation";
import { capitalized } from "~/lib/capitalized";
import { failureCodeOf, messageOf } from "~/lib/messages";
import { notify, notifyFailure } from "~/lib/notify";
import { otherMemberValues } from "~/lib/other-member-messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type OtherMemberRefusalOptions = {
  error: unknown;
  connections: readonly ServerConnection[] | null;
  wording:
    | "SERVER.OTHER_MEMBER"
    | "OTHER_MEMBER.JOINED"
    | "OTHER_MEMBER.PASSWORD_SET";
  joining?: string;
  onLeaving?: () => void;
  onRemoved: () => void;
};

type RefusalLine = { field: "form"; text: ReactNode; offline: false };

type OtherMemberRefusal = {
  line: RefusalLine | null;
  holderKnown: boolean;
  dialog: ReactNode;
};

export function useOtherMemberRefusal({
  error,
  connections,
  wording,
  joining = "",
  onLeaving,
  onRemoved,
}: OtherMemberRefusalOptions): OtherMemberRefusal {
  const disconnect = useDisconnect();
  const openOrganisation = useOpenOrganisation();
  const [removing, setRemoving] = useState<OtherMemberData | null>(null);
  const held = exceptionDataOf(error, "SERVER.OTHER_MEMBER");
  const confirm = (leavesBehind: boolean): void => {
    if (removing === null) {
      return;
    }
    disconnect.mutateAsync({ orgId: removing.orgId, leavesBehind }).then(
      () => {
        setRemoving(null);
        notify("SYNC.DISCONNECTED");
        onRemoved();
      },
      (failure: unknown) => {
        setRemoving(null);
        notifyFailure(failure, "UNEXPECTED");
      },
    );
  };
  const dialog =
    removing === null ? null : (
      <DisconnectQuestion
        orgId={removing.orgId}
        organisation={removing.organisation}
        isReachable={false}
        busy={disconnect.isPending}
        onCancel={() => {
          setRemoving(null);
        }}
        onConfirm={confirm}
      />
    );

  if (held === null || connections === null) {
    const refused = exceptionCodeOf(error) === "SERVER.OTHER_MEMBER";
    return {
      line: refused
        ? {
            field: "form",
            text: messageOf(failureCodeOf(error)).text,
            offline: false,
          }
        : null,
      holderKnown: false,
      dialog,
    };
  }
  const connected = connections.some(({ orgId }) => orgId === held.orgId);
  const message = messageOf(connected ? "OTHER_MEMBER.CONNECTED" : wording, {
    ...otherMemberValues(held),
    device: THIS_DEVICE.device,
    Device: capitalized(THIS_DEVICE.device),
    joining,
  });
  return {
    line: {
      field: "form",
      text: (
        <OtherMemberLine
          text={message.text}
          action={message.action}
          onAction={() => {
            if (!connected) {
              setRemoving(held);
              return;
            }
            onLeaving?.();
            openOrganisation(held.orgId);
          }}
        />
      ),
      offline: false,
    },
    holderKnown: true,
    dialog,
  };
}
