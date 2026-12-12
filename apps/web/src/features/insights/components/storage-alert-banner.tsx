import type { InsightsStorageAlert } from "@repo/sdk";

import { Banner } from "~/components/ui/banner";
import { WarningDot } from "~/components/ui/warning-dot";
import { storageAlertText } from "~/features/insights/lib/storage-alert-text";

type StorageAlertBannerProps = {
  alert: InsightsStorageAlert;
  onOpenStorage: (() => void) | null;
};

export function StorageAlertBanner({
  alert,
  onOpenStorage,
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
        onOpenStorage === null
          ? []
          : [{ label: "Open Storage", onClick: onOpenStorage }]
      }
    />
  );
}
