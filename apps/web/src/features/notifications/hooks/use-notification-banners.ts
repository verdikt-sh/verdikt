import type { Notification, NotificationKind } from "@repo/sdk/notification";
import { create } from "zustand";

const MAX_BANNERS = 3;

const BANNER_RANK: Record<NotificationKind, number> = {
  "needs-you": 1,
  "step-failed": 1,
  "reply-finished": 0,
  comment: 0,
  storage: 0,
};

type Shown = "shown" | "held";

type BannerActions = {
  show: (notification: Notification) => Shown;
  dismiss: (id: string) => void;
  dismissWhere: (gone: (notification: Notification) => boolean) => void;
};

type BannerState = {
  banners: readonly Notification[];
  actions: BannerActions;
};

const useNotificationBannerStore = create<BannerState>()((set, get) => ({
  banners: [],
  actions: {
    show: (notification) => {
      const { banners } = get();
      const held = banners.find((banner) => sameSession(banner, notification));
      if (held !== undefined && outranks(held, notification)) {
        return "held";
      }
      const others = banners.filter(
        (banner) =>
          banner.id !== notification.id && !sameSession(banner, notification),
      );
      set({ banners: [notification, ...others].slice(0, MAX_BANNERS) });
      return "shown";
    },
    dismiss: (id) => {
      set({ banners: get().banners.filter((banner) => banner.id !== id) });
    },
    dismissWhere: (gone) => {
      const { banners } = get();
      const kept = banners.filter((banner) => !gone(banner));
      if (kept.length !== banners.length) set({ banners: kept });
    },
  },
}));

function sameSession(a: Notification, b: Notification): boolean {
  return (
    a.target.kind === "session" &&
    b.target.kind === "session" &&
    a.target.sessionId === b.target.sessionId
  );
}

function outranks(held: Notification, incoming: Notification): boolean {
  return BANNER_RANK[held.kind] > BANNER_RANK[incoming.kind];
}

export function useNotificationBanners(): readonly Notification[] {
  return useNotificationBannerStore((state) => state.banners);
}

export function useNotificationBannerActions(): BannerActions {
  return useNotificationBannerStore((state) => state.actions);
}
