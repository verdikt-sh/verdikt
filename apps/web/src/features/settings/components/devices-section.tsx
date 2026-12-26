import type { Device } from "@repo/sdk";
import { useRef } from "react";

import type { ConfirmFocus } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import { ListState } from "~/features/settings/components/list-state";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { useFocusAfterRead } from "~/features/settings/hooks/use-focus-after-read";
import { useNeighbourFocus } from "~/features/settings/hooks/use-neighbour-focus";
import { formatAgo, formatDay } from "~/lib/date-format";
import { deviceName } from "~/lib/device-name";
import { MESSAGES } from "~/lib/messages";

type DevicesSectionProps = {
  devices: Device[] | undefined;
  failed: boolean;
  retrying: boolean;
  listedAt: number;
  onRetry: () => void;
  onSignOut: (device: Device, focus: ConfirmFocus) => void;
};

function detailOf(device: Device, listedAt: number): string {
  const signedIn = `signed in ${formatDay(Date.parse(device.signedInAt))}`;
  const active = device.current
    ? null
    : `last active ${formatAgo(listedAt - Date.parse(device.lastActiveAt))}`;
  const version =
    device.appVersion === null ? null : `Verdikt ${device.appVersion}`;
  return [version, active, signedIn]
    .filter((part) => part !== null)
    .join(" · ");
}

export function DevicesSection({
  devices,
  failed,
  retrying,
  listedAt,
  onRetry,
  onSignOut,
}: DevicesSectionProps) {
  const focus = useNeighbourFocus(devices ?? []);
  const title = useRef<HTMLHeadingElement>(null);
  const followFocus = useFocusAfterRead(listedAt, [title]);
  return (
    <SettingGroup
      title="Your devices"
      note="a sign-in lasts 90 days"
      titleRef={title}
    >
      {devices === undefined ? (
        <ListState
          text={
            MESSAGES[failed ? "DEVICES.NOT_LOADED" : "DEVICES.LOADING"].text
          }
          failed={failed}
          retrying={retrying}
          onRetry={() => {
            followFocus();
            onRetry();
          }}
        />
      ) : (
        <ul className="divide-y divide-border/60">
          {devices.map((device) => (
            <li key={device.id}>
              <SettingLine
                title={deviceName(device)}
                detail={detailOf(device, listedAt)}
              >
                {device.current ? (
                  <span className="text-item-detail-muted">This device</span>
                ) : (
                  <Button
                    ref={focus.keep(device)}
                    variant="outline"
                    size="sm"
                    aria-label={`Sign out ${deviceName(device)}`}
                    onClick={(event) => {
                      onSignOut(device, {
                        opener: event.currentTarget,
                        moveOn: () => {
                          focus.moveOn(device, title.current);
                        },
                      });
                    }}
                  >
                    Sign out
                  </Button>
                )}
              </SettingLine>
            </li>
          ))}
        </ul>
      )}
    </SettingGroup>
  );
}
