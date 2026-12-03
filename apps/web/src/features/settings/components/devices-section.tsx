import type { Device } from "@repo/sdk";
import { Laptop } from "lucide-react";
import { useRef } from "react";

import { PageSection } from "~/components/app-shell/page";
import type { ConfirmFocus } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { neighboursOf } from "~/features/settings/lib/neighbours";
import { formatAgo, formatDay } from "~/lib/date-format";
import { deviceName } from "~/lib/device-name";

type DevicesSectionProps = {
  devices: Device[];
  listedAt: number;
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
  listedAt,
  onSignOut,
}: DevicesSectionProps) {
  const signOuts = useRef(new Map<string, HTMLButtonElement>());
  const title = useRef<HTMLHeadingElement>(null);

  const focusAfterSigningOut = (device: Device): void => {
    const next = neighboursOf(devices, device)
      .map(({ id }) => signOuts.current.get(id))
      .find((button) => button !== undefined);
    (next ?? title.current)?.focus();
  };

  return (
    <div className="mt-8">
      <PageSection
        title="Your signed-in devices"
        titleRole="group"
        titleRef={title}
      >
        <Card size="list">
          <ul className="divide-y">
            {devices.map((device) => (
              <li key={device.id} className="flex h-13 items-center gap-3 px-4">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md border text-muted-foreground">
                  <Laptop aria-hidden="true" className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-item-title">
                    {deviceName(device)}
                  </div>
                  <div className="truncate text-note-muted">
                    {detailOf(device, listedAt)}
                  </div>
                </div>
                {device.current ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-row text-success">
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full bg-success"
                    />
                    This device
                  </span>
                ) : (
                  <Button
                    ref={(button) => {
                      if (button === null) {
                        signOuts.current.delete(device.id);
                      } else {
                        signOuts.current.set(device.id, button);
                      }
                    }}
                    variant="ghost"
                    size="list-action"
                    aria-label={`Sign out ${deviceName(device)}`}
                    onClick={(event) => {
                      onSignOut(device, {
                        opener: event.currentTarget,
                        moveOn: () => {
                          focusAfterSigningOut(device);
                        },
                      });
                    }}
                  >
                    Sign out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <p className="mt-2 text-note-muted">
          A sign-in lasts 90 days and is kept in the system keychain or keyring.
        </p>
      </PageSection>
    </div>
  );
}
