import type {
  ChooseNotificationEventInput,
  NotificationEventName,
  NotificationPlaces,
} from "@repo/sdk/notification";
import { useId, useRef } from "react";

import { Checkbox } from "~/components/ui/checkbox";
import { Label } from "~/components/ui/label";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingSwitch } from "~/features/settings/components/setting-line";
import { useFoundSetting } from "~/features/settings/hooks/use-found-setting";
import {
  EVENT_SETTING,
  type EventGroup,
} from "~/features/settings/lib/notification-settings";
import { DEVICE_PLACE } from "~/features/settings/lib/notifier-tool";
import { cn } from "~/lib/cn";

type Place = {
  tool: string | null;
  label: string;
  events: ReadonlySet<NotificationEventName>;
};

type GridLook = {
  head: string;
  row: string;
  cells: string;
  label: string;
};

type OnChoose = (input: ChooseNotificationEventInput) => void;

const STACKED: GridLook = {
  head: "",
  row: "",
  cells: "",
  label: "",
};

const GRIDS: ReadonlyMap<number, GridLook> = new Map([
  [
    2,
    {
      head: "@md:grid @md:grid-cols-[repeat(2,6.75rem)]",
      row: "@md:flex-row @md:items-center",
      cells:
        "@md:grid @md:grid-cols-[repeat(2,6.75rem)] @md:gap-0 @md:*:min-h-9 @md:*:justify-center",
      label: "@md:sr-only",
    },
  ],
  [
    3,
    {
      head: "@lg:grid @lg:grid-cols-[repeat(3,5.75rem)]",
      row: "@lg:flex-row @lg:items-center",
      cells:
        "@lg:grid @lg:grid-cols-[repeat(3,5.75rem)] @lg:gap-0 @lg:*:min-h-9 @lg:*:justify-center",
      label: "@lg:sr-only",
    },
  ],
  [
    4,
    {
      head: "@xl:grid @xl:grid-cols-[repeat(4,5.75rem)]",
      row: "@xl:flex-row @xl:items-center",
      cells:
        "@xl:grid @xl:grid-cols-[repeat(4,5.75rem)] @xl:gap-0 @xl:*:min-h-9 @xl:*:justify-center",
      label: "@xl:sr-only",
    },
  ],
]);

function placesOf({ deviceEvents, tools }: NotificationPlaces): Place[] {
  return [
    { tool: null, label: DEVICE_PLACE, events: new Set(deviceEvents) },
    ...tools.map(({ name, events }) => ({
      tool: name,
      label: name,
      events: new Set(events),
    })),
  ];
}

function GridHead({
  places,
  look,
}: {
  places: readonly Place[];
  look: GridLook;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn("hidden items-baseline text-center", look.head)}
    >
      {places.map(({ tool, label }) => (
        <span
          key={label}
          title={label}
          className={cn(
            "truncate px-1",
            tool === null
              ? "text-item-detail-muted"
              : "font-mono text-detail-muted",
          )}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

function EventRow({
  name,
  detail,
  places,
  look,
  onChoose,
}: {
  name: NotificationEventName;
  detail: string;
  places: readonly Place[];
  look: GridLook;
  onChoose: OnChoose;
}) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const setting = EVENT_SETTING[name];
  useFoundSetting(row, setting.id);
  return (
    <div
      ref={row}
      role="group"
      aria-labelledby={`${id}-title`}
      data-setting={setting.id}
      className={cn("flex min-h-11 flex-col gap-x-3 gap-y-2 py-2", look.row)}
    >
      <div className="min-w-0 flex-1">
        <div id={`${id}-title`} className="text-item">
          {setting.title}
        </div>
        <div id={`${id}-detail`} className="mt-0.5 text-item-detail-muted">
          {detail}
        </div>
      </div>
      <div className={cn("flex flex-wrap gap-x-5 gap-y-2", look.cells)}>
        {places.map(({ tool, label, events }, at) => (
          <Label key={label} className="max-w-full min-w-0 cursor-pointer">
            <Checkbox
              tone="neutral"
              aria-labelledby={`${id}-title ${id}-${String(at)}`}
              aria-describedby={`${id}-detail`}
              checked={events.has(name)}
              onCheckedChange={(checked) => {
                onChoose({ tool, event: name, isOn: checked === true });
              }}
            />
            <span
              id={`${id}-${String(at)}`}
              className={cn(
                "truncate",
                tool === null
                  ? "text-item-detail-muted"
                  : "font-mono text-detail-muted",
                look.label,
              )}
            >
              {label}
            </span>
          </Label>
        ))}
      </div>
    </div>
  );
}

export function NotificationEventGroups({
  groups,
  places: shown,
  onChoose,
}: {
  groups: readonly EventGroup[];
  places: NotificationPlaces;
  onChoose: OnChoose;
}) {
  const places = placesOf(shown);
  const look = GRIDS.get(places.length) ?? STACKED;
  const isGrid = places.length > 1;
  const onDevice = new Set(shown.deviceEvents);
  return (
    <div className="@container">
      {groups.map(({ title, events }) => (
        <SettingGroup
          key={title}
          title={title}
          action={isGrid ? <GridHead places={places} look={look} /> : undefined}
        >
          {events.map(({ name, detail }) =>
            isGrid ? (
              <EventRow
                key={name}
                name={name}
                detail={detail}
                places={places}
                look={look}
                onChoose={onChoose}
              />
            ) : (
              <SettingSwitch
                key={name}
                setting={EVENT_SETTING[name]}
                detail={detail}
                checked={onDevice.has(name)}
                onCheckedChange={(isOn) => {
                  onChoose({ tool: null, event: name, isOn });
                }}
              />
            ),
          )}
        </SettingGroup>
      ))}
    </div>
  );
}
