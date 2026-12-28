import { useLocation } from "@tanstack/react-router";

import { useStorageStatus } from "~/api/storage-status.queries";
import { StorageBanner } from "~/components/app-shell/storage-banner";
import { isDismissed } from "~/features/storage-alert/lib/dismissed-alerts";
import {
  useDismissedAlerts,
  useDismissedAlertsActions,
} from "~/features/storage-alert/stores/dismissed-alerts";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useSharingPause } from "~/hooks/use-sharing-pause";

export function StorageBannerContainer() {
  const { connection } = useCurrentConnection();
  const status = useStorageStatus(connection?.orgId ?? null);
  const dismissed = useDismissedAlerts();
  const onServerInsights = useLocation({
    select: ({ pathname, search }) =>
      pathname === "/insights" && (search.tab ?? "costs") !== "costs",
  });
  const pause = useSharingPause();
  const { dismiss } = useDismissedAlertsActions();

  if (connection === null || typeof status?.since !== "string") {
    return null;
  }
  const { orgId, since, runningOut, detail } = status;
  if (!runningOut || isDismissed(since, dismissed[orgId])) {
    return null;
  }
  const detailShown =
    onServerInsights && pause === null && detail !== null && detail.length > 0;
  if (detailShown) {
    return null;
  }
  return (
    <StorageBanner
      organisation={connection.organisation.name}
      onDismiss={() => {
        dismiss(orgId, since);
      }}
    />
  );
}
