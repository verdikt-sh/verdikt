import { Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { BannerSlot } from "~/components/app-shell/banner-slot";
import { SettingsNav } from "~/features/settings/components/settings-nav";
import { useClose } from "~/hooks/use-close";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { lastAppScreen } from "~/lib/app-screen";
import {
  rememberSettingsSection,
  settingsSectionAt,
} from "~/lib/settings-section";

export function SettingsContainer() {
  const navigate = useNavigate();
  const paused = useSharingPause() !== null;
  const inOrganisation = useShownSpace().current !== null;
  const back = lastAppScreen({ inOrganisation });
  const section = useLocation({
    select: (location) => settingsSectionAt(location.pathname),
  });

  useEffect(() => {
    if (section !== null) {
      rememberSettingsSection(section);
    }
  }, [section]);

  useClose(() => {
    void navigate(back);
  });

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background sm:flex-row">
      <SettingsNav back={back} />
      <main
        role="region"
        aria-label="Settings"
        tabIndex={0}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
      >
        <div className="app-drag h-4 shrink-0 sm:h-11" />
        <div className={paused ? "-my-2 mb-6" : undefined}>
          <BannerSlot />
        </div>
        <Outlet />
      </main>
    </div>
  );
}
