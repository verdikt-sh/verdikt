import type { OpenedAccessLink } from "@repo/sdk";
import type { AppLink } from "@repo/sdk/electron-bridge";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { useOpenAccessLink } from "~/api/server.mutations";
import { useOpenDocLink } from "~/hooks/use-open-doc-link";
import { useOpenNotificationTarget } from "~/hooks/use-open-notification-target";
import { onAppLink } from "~/lib/host";
import { notify } from "~/lib/notify";

declare module "@tanstack/react-router" {
  interface HistoryState {
    accessLink?: OpenedAccessLink;
  }
}

export function useAppLink(): void {
  const router = useRouter();
  const open = useOpenAccessLink();
  const openDoc = useOpenDocLink();
  const openNotification = useOpenNotificationTarget();
  const receive = useEffectEvent((link: AppLink) => {
    if (link.kind === "doc") {
      void openDoc(link);
      return;
    }
    if (link.kind === "notification") {
      void openNotification(link.target);
      return;
    }
    void open(link).then(
      (opened) =>
        router.navigate({
          to: "/join",
          state: (previous) => ({ ...previous, accessLink: opened }),
        }),
      (error: unknown) => {
        notify(exceptionCodeOf(error) ?? "UNEXPECTED");
      },
    );
  });
  useEffect(
    () =>
      onAppLink((link) => {
        receive(link);
      }),
    [],
  );
}
