import type { InsightsStorageAlert } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Banner } from "~/components/ui/banner";
import { WarningDot } from "~/components/ui/warning-dot";
import { storageAlertText } from "~/lib/storage-alert-text";

type StorageAlertBannerProps = {
  alert: InsightsStorageAlert;
  offersSettings: boolean;
};

const settingsLink = (label: ReactNode) => (
  <Link to="/settings/server-storage">{label}</Link>
);

export function StorageAlertBanner({
  alert,
  offersSettings,
}: StorageAlertBannerProps) {
  const { title, sizes, detail } = storageAlertText(alert);
  return (
    <Banner
      tone="warning"
      role="status"
      edge="around"
      icon={<WarningDot />}
      title={title}
      note={sizes}
      detail={detail}
      actions={
        offersSettings
          ? [
              {
                label: "Open Server storage",
                link: settingsLink,
              },
            ]
          : []
      }
    />
  );
}
