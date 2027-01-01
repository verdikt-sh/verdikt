import { BannerPortal } from "~/components/app-shell/banner-slot";
import { Banner, type BannerAction } from "~/components/ui/banner";
import { WarningDot } from "~/components/ui/warning-dot";
import { MESSAGES } from "~/lib/messages";

type StorageBannerProps = {
  title: string;
  detail: string | undefined;
  actions?: BannerAction[];
  onDismiss: () => void;
};

export function StorageBanner({
  title,
  detail,
  actions = [],
  onDismiss,
}: StorageBannerProps) {
  return (
    <BannerPortal>
      <div className="shrink-0 px-4 py-3">
        <Banner
          tone="warning"
          role="status"
          edge="around"
          icon={<WarningDot />}
          title={title}
          detail={detail}
          actions={[
            ...actions,
            {
              label: MESSAGES["STORAGE.RUNNING_OUT"].action,
              onClick: onDismiss,
            },
          ]}
        />
      </div>
    </BannerPortal>
  );
}
