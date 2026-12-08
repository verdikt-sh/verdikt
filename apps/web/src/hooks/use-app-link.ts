import type { AppLink } from "@repo/sdk/electron-bridge";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useEffect, useEffectEvent } from "react";

import { useOpenDocLink } from "~/hooks/use-open-doc-link";
import { useOpenJoin } from "~/hooks/use-open-join";
import { useOpenNotificationTarget } from "~/hooks/use-open-notification-target";
import { onAppLink } from "~/lib/host";
import { notify } from "~/lib/notify";

export function useAppLink(): void {
  const openJoin = useOpenJoin();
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
    openJoin(link).catch((error: unknown) => {
      notify(exceptionCodeOf(error) ?? "UNEXPECTED");
    });
  });
  useEffect(
    () =>
      onAppLink((link) => {
        receive(link);
      }),
    [],
  );
}
