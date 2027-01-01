import type { InsightsStorageStatus, ServerConnection } from "@repo/sdk";
import { useLocation } from "@tanstack/react-router";

import { useStorageStatus } from "~/api/storage-status.queries";
import { StorageBanner } from "~/components/app-shell/storage-banner";
import { isDismissed } from "~/features/storage-alert/lib/dismissed-alerts";
import {
  deletionText,
  firstToCome,
  movedKindsOf,
  type WaitingDeletion,
} from "~/features/storage-alert/lib/waiting-deletion";
import {
  useDismissedAlerts,
  useDismissedAlertsActions,
} from "~/features/storage-alert/stores/dismissed-alerts";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useServerOnly } from "~/hooks/use-server-only";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { messageOf } from "~/lib/messages";

type DeletionBannerProps = {
  connection: ServerConnection;
  deletion: WaitingDeletion;
};

type RunningOutBannerProps = {
  connection: ServerConnection;
  status: InsightsStorageStatus;
};

function deletionKey(orgId: string, { subject }: WaitingDeletion): string {
  return `${orgId}:${subject}`;
}

export function StorageBannerContainer() {
  const { connection } = useCurrentConnection();
  const status = useStorageStatus(connection?.orgId ?? null);
  const dismissed = useDismissedAlerts();
  if (connection === null || status === undefined) {
    return null;
  }
  const deletion = firstToCome(
    status.pending.filter(
      (waiting) =>
        !isDismissed(
          waiting.effectiveAt,
          dismissed[deletionKey(connection.orgId, waiting)],
        ),
    ),
  );
  return deletion === null ? (
    <RunningOutBanner connection={connection} status={status} />
  ) : (
    <DeletionBanner connection={connection} deletion={deletion} />
  );
}

function DeletionBanner({
  connection: { orgId, organisation, link },
  deletion,
}: DeletionBannerProps) {
  const { dismiss } = useDismissedAlertsActions();
  const pause = useSharingPause();
  const kinds = movedKindsOf(deletion);
  const own = useServerOnly({
    orgId,
    taskId: null,
    enabled: kinds.length > 0,
    kinds,
  });
  const canBringBack = own !== null && link !== "unreachable" && pause === null;
  return (
    <StorageBanner
      {...deletionText(deletion, { organisation: organisation.name, own })}
      actions={
        canBringBack
          ? [
              {
                label: "Bring mine back",
                busy: own.isComingBack,
                onClick: own.bringBack,
              },
            ]
          : []
      }
      onDismiss={() => {
        dismiss(deletionKey(orgId, deletion), deletion.effectiveAt);
      }}
    />
  );
}

function RunningOutBanner({
  connection: { orgId, organisation },
  status: { since, runningOut, detail },
}: RunningOutBannerProps) {
  const dismissed = useDismissedAlerts();
  const { dismiss } = useDismissedAlertsActions();
  const pause = useSharingPause();
  const onDetail = useLocation({
    select: ({ pathname, search }) =>
      pathname === "/settings/server-storage" ||
      (pathname === "/insights" && (search.tab ?? "costs") !== "costs"),
  });
  if (!runningOut || since === null || isDismissed(since, dismissed[orgId])) {
    return null;
  }
  const detailShown =
    onDetail && pause === null && detail !== null && detail.length > 0;
  if (detailShown) {
    return null;
  }
  const message = messageOf("STORAGE.RUNNING_OUT", {
    organisation: organisation.name,
  });
  return (
    <StorageBanner
      title={message.text}
      detail={message.detail}
      onDismiss={() => {
        dismiss(orgId, since);
      }}
    />
  );
}
