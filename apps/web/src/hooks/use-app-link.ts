import type { AppLink } from "@repo/sdk/electron-bridge";
import { useEffect, useEffectEvent } from "react";

import { useOpenDocLink } from "~/hooks/use-open-doc-link";
import { useOpenJoin } from "~/hooks/use-open-join";
import { useOpenNotificationTarget } from "~/hooks/use-open-notification-target";
import { useOpenPlace } from "~/hooks/use-open-place";
import { onAppLink } from "~/lib/host";
import { notifyFailure } from "~/lib/notify";

export function useAppLink(): void {
  const openJoin = useOpenJoin();
  const openDoc = useOpenDocLink();
  const openNotification = useOpenNotificationTarget();
  const openPlace = useOpenPlace();
  const receive = useEffectEvent((link: AppLink) => {
    if (link.kind === "doc") {
      void openDoc(link);
      return;
    }
    if (link.kind === "notification") {
      void openNotification(link.target);
      return;
    }
    if (link.kind === "place") {
      void openPlace(link);
      return;
    }
    openJoin(link).catch((error: unknown) => {
      notifyFailure(error, "UNEXPECTED");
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
