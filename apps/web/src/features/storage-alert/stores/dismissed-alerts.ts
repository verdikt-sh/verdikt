import { create } from "zustand";

import {
  type DismissedAlerts,
  readDismissedAlerts,
  writeDismissedAlerts,
} from "~/features/storage-alert/lib/dismissed-alerts";

type DismissedAlertsState = {
  dismissed: DismissedAlerts;
  actions: { dismiss: (orgId: string, since: string) => void };
};

const useDismissedAlertsStore = create<DismissedAlertsState>()((set, get) => ({
  dismissed: readDismissedAlerts(),
  actions: {
    dismiss: (orgId, since) => {
      const dismissed = { ...get().dismissed, [orgId]: since };
      set({ dismissed });
      writeDismissedAlerts(dismissed);
    },
  },
}));

export const useDismissedAlerts = () =>
  useDismissedAlertsStore((state) => state.dismissed);

export const useDismissedAlertsActions = () =>
  useDismissedAlertsStore((state) => state.actions);
