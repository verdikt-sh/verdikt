import type { DeviceFamily } from "@repo/sdk";

import { FAMILY_COLORS } from "~/features/settings/lib/device-kinds";
import { cn } from "~/lib/cn";

export function FamilyDot({ family }: { family: DeviceFamily }) {
  return (
    <span
      aria-hidden="true"
      className={cn("block size-2 shrink-0 rounded-xs", FAMILY_COLORS[family])}
    />
  );
}
