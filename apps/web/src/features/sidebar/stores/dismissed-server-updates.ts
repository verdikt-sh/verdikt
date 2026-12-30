import { createDismissedNotices } from "~/lib/dismissed-notices";

const useDismissedServerUpdatesStore = createDismissedNotices(
  "verdikt:dismissed-server-updates",
);

export const useDismissedServerUpdates = () =>
  useDismissedServerUpdatesStore((state) => state.dismissed);

export const useDismissedServerUpdatesActions = () =>
  useDismissedServerUpdatesStore((state) => state.actions);
