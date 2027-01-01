import type { DeviceStorageOverview, FreeUpGroups } from "@repo/sdk";

import { Button } from "~/components/ui/button";
import { FamilyDot } from "~/features/settings/components/storage/family-dot";
import { StoredSizeText } from "~/features/settings/components/storage/stored-size-text";
import {
  FAMILIES,
  FAMILY_COLORS,
  FAMILY_NAMES,
} from "~/features/settings/lib/device-kinds";
import {
  isPartlyMeasured,
  isPartlyUnread,
  oldestMeasure,
  sizeOfFamily,
  type StorageView,
} from "~/features/settings/lib/storage-view";
import { bytesOf } from "~/features/settings/lib/stored-item-words";
import { useNow } from "~/hooks/use-now";
import { cn } from "~/lib/cn";
import { formatAgo } from "~/lib/date-format";
import { formatStoredBytes } from "~/lib/format";
import { THIS_DEVICE } from "~/lib/secret-place";

const STALE_MS = 2 * 60 * 1000;

type StorageTotalProps = {
  view: StorageView;
  overview: DeviceStorageOverview | null;
  groups: FreeUpGroups["groups"];
  isFreeing: boolean;
  onFreeUp: (opener: HTMLElement) => void;
};

function captionOf({ scope, isDefault, name, choices }: StorageView): string {
  if (scope === "personal") {
    return `of personal tasks on ${THIS_DEVICE.device}`;
  }
  if (!isDefault) {
    return `from ${name} on ${THIS_DEVICE.device}`;
  }
  return choices.maxBytes === null
    ? `on ${THIS_DEVICE.device}`
    : `on ${THIS_DEVICE.device} of ${formatStoredBytes(choices.maxBytes)}`;
}

function freeUpText(bytes: number, isFreeing: boolean): string {
  if (isFreeing) {
    return "Freeing up…";
  }
  return bytes === 0
    ? "Free up space…"
    : `Free up ${formatStoredBytes(bytes)}…`;
}

function sharesText(
  measured: readonly { family: keyof typeof FAMILY_NAMES; bytes: number }[],
): string {
  return measured.length === 0
    ? "No size to show"
    : measured
        .map(
          ({ family, bytes }) =>
            `${FAMILY_NAMES[family]} ${formatStoredBytes(bytes)}`,
        )
        .join(", ");
}

export function StorageTotal({
  view,
  overview,
  groups,
  isFreeing,
  onFreeUp,
}: StorageTotalProps) {
  const now = useNow().getTime();
  const { scope, isDefault } = view;
  const families = FAMILIES.filter(
    (family) => isDefault || family !== "app",
  ).map((family) => ({
    family,
    size: sizeOfFamily(overview, { family, scope }),
  }));
  const measured = families.flatMap(({ family, size }) =>
    typeof size === "number" ? [{ family, bytes: size }] : [],
  );
  const total = isDefault ? (overview?.totalBytes ?? 0) : bytesOf(measured);
  const measuredAt = oldestMeasure(overview);
  const age = measuredAt === null ? 0 : now - measuredAt;
  const isMeasuring = isPartlyMeasured(overview);
  const free = bytesOf(groups);
  const shown = isDefault
    ? families
    : families.filter(({ size }) => size !== 0);
  return (
    <section aria-label="Total" className="mb-9">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 basis-48">
          <span className="text-welcome-title tabular-nums">
            {measured.length === 0 ? "–" : formatStoredBytes(total)}
          </span>{" "}
          <span className="text-intro-muted">
            {captionOf(view)}
            {isMeasuring ? " · Measuring…" : null}
            {isMeasuring || age < STALE_MS
              ? null
              : ` · Measured ${formatAgo(age)}`}
            {isPartlyUnread(overview) ? " · Some sizes are not known" : null}
          </span>
        </p>
        {isDefault ? (
          <Button
            variant="outline"
            size="sm"
            disabled={free === 0 || isFreeing}
            onClick={(event) => {
              onFreeUp(event.currentTarget);
            }}
          >
            {freeUpText(free, isFreeing)}
          </Button>
        ) : null}
      </div>
      <div
        role="img"
        aria-label={sharesText(measured)}
        className={cn(
          "mt-3 mb-2.5 flex h-2.5 gap-0.5 overflow-hidden rounded-sm",
          total === 0 && "bg-muted",
        )}
      >
        {measured
          .filter(({ bytes }) => bytes > 0)
          .map(({ family, bytes }) => (
            <span
              key={family}
              title={`${FAMILY_NAMES[family]}: ${formatStoredBytes(bytes)}`}
              className={cn(
                "min-w-0.75 grow-(--share) basis-0",
                FAMILY_COLORS[family],
              )}
              style={{ "--share": bytes }}
            />
          ))}
      </div>
      <ul className="flex flex-wrap gap-x-4.5 gap-y-1.5 text-row">
        {shown.map(({ family, size }) => (
          <li key={family} className="flex items-center gap-1.5">
            <FamilyDot family={family} />
            {FAMILY_NAMES[family]}
            <span className="text-muted-foreground">
              <StoredSizeText size={size} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
