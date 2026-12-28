import { create } from "zustand";

import {
  type DismissedServerUpdates,
  readDismissedServerUpdates,
  writeDismissedServerUpdates,
} from "~/features/sidebar/lib/dismissed-server-updates";

type DismissedServerUpdatesState = {
  dismissed: DismissedServerUpdates;
  actions: { dismiss: (orgId: string, version: string) => void };
};

const useDismissedServerUpdatesStore = create<DismissedServerUpdatesState>()(
  (set, get) => ({
    dismissed: readDismissedServerUpdates(),
    actions: {
      dismiss: (orgId, version) => {
        const dismissed = { ...get().dismissed, [orgId]: version };
        set({ dismissed });
        writeDismissedServerUpdates(dismissed);
      },
    },
  }),
);

export const useDismissedServerUpdates = () =>
  useDismissedServerUpdatesStore((state) => state.dismissed);

export const useDismissedServerUpdatesActions = () =>
  useDismissedServerUpdatesStore((state) => state.actions);
