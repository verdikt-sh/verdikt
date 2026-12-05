import type { Notification } from "@repo/sdk/notification";
import { create } from "zustand";

const MAX_BANNERS = 3;

type BannerActions = {
  show: (notification: Notification) => void;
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
      const others = get().banners.filter(({ id }) => id !== notification.id);
      set({ banners: [notification, ...others].slice(0, MAX_BANNERS) });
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

export function useNotificationBanners(): readonly Notification[] {
  return useNotificationBannerStore((state) => state.banners);
}

export function useNotificationBannerActions(): BannerActions {
  return useNotificationBannerStore((state) => state.actions);
}
