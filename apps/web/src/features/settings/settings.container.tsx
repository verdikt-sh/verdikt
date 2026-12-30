import { Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useAgentAccounts } from "~/api/agent-account.queries";
import { useServer } from "~/api/server.queries";
import { BannerSlot } from "~/components/app-shell/banner-slot";
import { SettingsNav } from "~/features/settings/components/settings-nav";
import { useAbsentSettings } from "~/features/settings/hooks/use-absent-settings";
import { FoundSettingContext } from "~/features/settings/hooks/use-found-setting";
import type { Setting } from "~/features/settings/lib/setting";
import { useClose } from "~/hooks/use-close";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { useWindowControlsInset } from "~/hooks/use-window-controls-inset";
import { severalAccountsByAgent } from "~/lib/agent-accounts";
import { lastAppScreen } from "~/lib/app-screen";
import {
  rememberSettingsPage,
  type SettingsOrganisation,
} from "~/lib/settings-section";

function useSettingsOrganisations(): readonly SettingsOrganisation[] {
  const connections = useServer().data?.connections ?? [];
  return connections.map(({ orgId, organisation }) => ({
    orgId,
    name: organisation.name,
  }));
}

export function SettingsContainer() {
  const navigate = useNavigate();
  const windowControlsInset = useWindowControlsInset();
  const paused = useSharingPause() !== null;
  const { orgId } = useCurrentConnection();
  const back = lastAppScreen(orgId);
  const organisations = useSettingsOrganisations();
  const severalAccounts =
    severalAccountsByAgent(useAgentAccounts().overview).length > 0;
  const absent = useAbsentSettings();
  const [found, setFound] = useState<Setting | null>(null);
  const pathname = useLocation({ select: (location) => location.pathname });

  useEffect(() => {
    rememberSettingsPage(pathname);
  }, [pathname]);

  useClose(() => {
    void navigate(back);
  });

  return (
    <div
      className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background sm:flex-row"
      style={{ "--window-controls-inset": windowControlsInset }}
    >
      <SettingsNav
        back={back}
        organisations={organisations}
        severalAccounts={severalAccounts}
        absent={absent}
        onFind={setFound}
      />
      <main
        role="region"
        aria-label="Settings"
        tabIndex={0}
        data-opens-at-top=""
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
      >
        <div className="app-drag h-4 shrink-0 sm:h-11" />
        <div className={paused ? "-my-2 mb-6" : undefined}>
          <BannerSlot />
        </div>
        <FoundSettingContext
          value={
            found === null
              ? null
              : {
                  setting: found,
                  onShown: () => {
                    setFound(null);
                  },
                }
          }
        >
          <Outlet />
        </FoundSettingContext>
      </main>
    </div>
  );
}
