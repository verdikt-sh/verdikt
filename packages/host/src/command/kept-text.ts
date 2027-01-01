import { bytesText } from "@repo/host/command/amounts";
import type { InsightsPolicyRules } from "@repo/sdk";

type Kept = Omit<InsightsPolicyRules, "whenFull">;

export function keptText({
  keep,
  maxAgeDays,
  afterArchiveDays,
  maxBytes,
}: Kept): string {
  if (!keep) {
    return "nothing";
  }
  const limits = [
    ...(maxAgeDays === null ? [] : [`${String(maxAgeDays)} days`]),
    ...(afterArchiveDays === null
      ? []
      : [`${String(afterArchiveDays)} days after archive`]),
    ...(maxBytes === null ? [] : [`${bytesText(maxBytes)} at most`]),
  ];
  return limits.length === 0 ? "everything, forever" : limits.join(", ");
}
