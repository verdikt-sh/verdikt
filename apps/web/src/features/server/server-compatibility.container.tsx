import { useEffect, useEffectEvent } from "react";

import { BannerPortal } from "~/components/app-shell/banner-slot";
import { useWindowFocus } from "~/features/server/hooks/use-window-focus";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useServerCheck } from "~/hooks/use-server-check";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";

const CompatibilityBanner = loadedComponent(
  loadedCode(
    () =>
      import("~/features/server/components/compatibility-banner").then(
        (module) => module.CompatibilityBanner,
      ),
    "server banner",
  ),
);

export function ServerCompatibilityContainer() {
  const { connection } = useCurrentConnection();
  const connected = connection !== null;
  const pause = useSharingPause();
  const { check, checking } = useServerCheck(pause !== null);

  const checkOnceConnected = useEffectEvent(() => {
    if (connection?.link === "unchecked") {
      check();
    }
  });

  useWindowFocus(check);

  useEffect(() => {
    if (connected) {
      checkOnceConnected();
    }
  }, [connected]);

  return (
    <BannerPortal>
      <div className="contents">
        {pause !== null && (
          <CompatibilityBanner
            pause={pause}
            checking={checking}
            onCheck={check}
          />
        )}
      </div>
    </BannerPortal>
  );
}
