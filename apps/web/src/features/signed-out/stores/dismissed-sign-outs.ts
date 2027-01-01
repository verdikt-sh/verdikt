import { createDismissedNotices } from "~/lib/dismissed-notices";

const useDismissedSignOutsStore = createDismissedNotices(
  "verdikt:dismissed-sign-outs",
);

export const useDismissedSignOuts = () =>
  useDismissedSignOutsStore((state) => state.dismissed);

export const useDismissedSignOutsActions = () =>
  useDismissedSignOutsStore((state) => state.actions);
