import { createDismissedNotices } from "~/lib/dismissed-notices";

const useDismissedAlertsStore = createDismissedNotices(
  "verdikt:dismissed-storage-alerts",
);

export const useDismissedAlerts = () =>
  useDismissedAlertsStore((state) => state.dismissed);

export const useDismissedAlertsActions = () =>
  useDismissedAlertsStore((state) => state.actions);
