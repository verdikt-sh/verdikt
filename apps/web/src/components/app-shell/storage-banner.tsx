import { BannerPortal } from "~/components/app-shell/banner-slot";
import { Banner } from "~/components/ui/banner";
import { WarningDot } from "~/components/ui/warning-dot";
import { MESSAGES, messageOf } from "~/lib/messages";

type StorageBannerProps = { organisation: string; onDismiss: () => void };

export function StorageBanner({ organisation, onDismiss }: StorageBannerProps) {
  const message = messageOf("STORAGE.RUNNING_OUT", { organisation });
  return (
    <BannerPortal>
      <div className="shrink-0 px-4 py-3">
        <Banner
          tone="warning"
          role="status"
          edge="around"
          icon={<WarningDot />}
          title={message.text}
          detail={message.detail}
          actions={[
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
