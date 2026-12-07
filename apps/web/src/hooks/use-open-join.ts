import type { OpenedAccessLink } from "@repo/sdk";
import type { AccessAppLink } from "@repo/sdk/electron-bridge";
import { useRouter } from "@tanstack/react-router";

import { useOpenAccessLink } from "~/api/server.mutations";

declare module "@tanstack/react-router" {
  interface HistoryState {
    accessLink?: OpenedAccessLink;
  }
}

export function useOpenJoin(): (link: AccessAppLink) => Promise<void> {
  const router = useRouter();
  const open = useOpenAccessLink();
  return async (link) => {
    const opened = await open(link);
    await router.navigate({
      to: "/join",
      state: (previous) => ({ ...previous, accessLink: opened }),
    });
  };
}
