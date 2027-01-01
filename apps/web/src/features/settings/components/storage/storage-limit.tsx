import type { DeviceStorageChoices, DeviceStorageOverview } from "@repo/sdk";

import { Banner } from "~/components/ui/banner";
import { WarningDot } from "~/components/ui/warning-dot";
import { SettingGroup } from "~/features/settings/components/setting-group";
import {
  SettingChoice,
  SettingLine,
} from "~/features/settings/components/setting-line";
import { PlainSelect } from "~/features/settings/components/storage/plain-select";
import { STORAGE_SETTINGS } from "~/features/settings/lib/storage-settings";
import { formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

const GIGABYTE = 1_000_000_000;

const NO_LIMIT = "none";

const LIMITS = [5, 10, 20, 50].map((gigabytes) => gigabytes * GIGABYTE);

const NEAR = 0.9;

type AtLimit = DeviceStorageChoices["atLimit"];

const AT_LIMIT = [
  { value: "make-room", label: "Make room" },
  { value: "stop", label: "Stop and tell me" },
] as const satisfies readonly { value: AtLimit; label: string }[];

const AT_LIMIT_DETAIL: Record<AtLimit, string> = {
  "make-room": `Removes what can come back, unused the longest first. Never what exists only on ${THIS_DEVICE.device}.`,
  stop: "Stops keeping teammates' documents and tells you. Removes nothing.",
};

const NEAR_TEXT: Record<AtLimit, string> = {
  "make-room": MESSAGES["DEVICE_STORAGE.LIMIT_NEAR_MAKES_ROOM"].text,
  stop: MESSAGES["DEVICE_STORAGE.LIMIT_NEAR_STOPS"].text,
};

type StorageLimitProps = {
  choices: DeviceStorageChoices;
  onLimit: (maxBytes: number | null, opener: HTMLElement | null) => void;
  onAtLimit: (atLimit: AtLimit) => void;
};

type LimitBannerProps = {
  choices: DeviceStorageChoices;
  overview: DeviceStorageOverview;
  canFree: boolean;
  onFreeUp: (opener: HTMLElement) => void;
};

function optionOf(maxBytes: number | null) {
  return maxBytes === null
    ? { id: NO_LIMIT, label: "No limit", maxBytes }
    : { id: String(maxBytes), label: formatStoredBytes(maxBytes), maxBytes };
}

export function StorageLimit({
  choices: { maxBytes, atLimit },
  onLimit,
  onAtLimit,
}: StorageLimitProps) {
  const limits =
    maxBytes === null || LIMITS.includes(maxBytes)
      ? LIMITS
      : [...LIMITS, maxBytes].toSorted((one, other) => one - other);
  return (
    <SettingGroup setting={STORAGE_SETTINGS["storage-limit"]}>
      <SettingLine
        title="Most Verdikt may use"
        detail={`The whole ${THIS_DEVICE.noun}, all organizations together.`}
      >
        <PlainSelect
          label="Most Verdikt may use"
          value={optionOf(maxBytes).id}
          options={[null, ...limits].map(optionOf)}
          onChoose={({ maxBytes: chosen }, opener) => {
            onLimit(chosen, opener);
          }}
        />
      </SettingLine>
      <SettingChoice
        title="When it is reached"
        detail={AT_LIMIT_DETAIL[atLimit]}
        value={atLimit}
        options={AT_LIMIT}
        onValueChange={onAtLimit}
      />
    </SettingGroup>
  );
}

function reachedText(atLimit: AtLimit, isStuck: boolean): string {
  if (atLimit === "stop") {
    return MESSAGES["DEVICE_STORAGE.LIMIT_STOPPED"].text;
  }
  return MESSAGES[
    isStuck ? "DEVICE_STORAGE.LIMIT_STUCK" : "DEVICE_STORAGE.LIMIT_MAKES_ROOM"
  ].text;
}

export function LimitBanner({
  choices: { maxBytes, atLimit },
  overview: { totalBytes, isLimitReached, isLimitStuck },
  canFree,
  onFreeUp,
}: LimitBannerProps) {
  if (maxBytes === null) {
    return null;
  }
  const isReached = isLimitReached || totalBytes > maxBytes;
  if (!isReached && totalBytes < maxBytes * NEAR) {
    return null;
  }
  return (
    <div className="mb-6">
      <Banner
        tone="warning"
        edge="around"
        fit="wrap"
        role="status"
        icon={<WarningDot />}
        title={`Verdikt uses ${formatStoredBytes(totalBytes)} of the ${formatStoredBytes(maxBytes)} you allow`}
        detail={
          isReached ? reachedText(atLimit, isLimitStuck) : NEAR_TEXT[atLimit]
        }
        actions={[
          canFree
            ? {
                label: "Free up space…",
                onClick: (event) => {
                  onFreeUp(event.currentTarget);
                },
              }
            : { label: "Free up space…", disabled: true },
        ]}
      />
    </div>
  );
}
