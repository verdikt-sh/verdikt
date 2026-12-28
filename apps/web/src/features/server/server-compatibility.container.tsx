import { useEffect, useEffectEvent, useState } from "react";

import { useServerUpdate } from "~/api/server-update.queries";
import { BannerPortal } from "~/components/app-shell/banner-slot";
import { ServerUpdateQuestion } from "~/components/server-update-question";
import { useWindowFocus } from "~/features/server/hooks/use-window-focus";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useServerCheck } from "~/hooks/use-server-check";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { useUpdateServer } from "~/hooks/use-update-server";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { isUpdating } from "~/lib/server-update-state";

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
  const { orgId, connection } = useCurrentConnection();
  const connected = connection !== null;
  const pause = useSharingPause();
  const { update } = useServerUpdate(
    pause?.outdated === "server" ? orgId : null,
  );
  const start = useUpdateServer(update);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const isUpdatable =
    update !== null &&
    (isUpdating(update) ||
      (update.offered !== null && update.way !== "unknown"));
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
            updating={update !== null && isUpdating(update)}
            onUpdate={isUpdatable ? setOpener : null}
          />
        )}
      </div>
      {update !== null && (
        <ServerUpdateQuestion
          update={update}
          opener={opener}
          onClose={() => {
            setOpener(null);
          }}
          onUpdate={start}
        />
      )}
    </BannerPortal>
  );
}
