import type { InsightsStorageAlert } from "@repo/sdk";
import { storageAlertWords } from "@repo/sdk/storage-alert-words";

import { formatStoredBytes, formatPercent } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

export type StorageAlertText = { title: string; sizes: string; detail: string };

export function fullestOf(
  alerts: readonly InsightsStorageAlert[],
): InsightsStorageAlert | undefined {
  return alerts.toSorted((one, other) => other.percent - one.percent)[0];
}

export function storageAlertText(
  alert: InsightsStorageAlert,
): StorageAlertText {
  const { bytes, limit, perMonth } = alert;
  const { title, deadline, consequence } = storageAlertWords(
    alert,
    formatPercent,
  );
  return {
    title,
    sizes: `(${formatStoredBytes(bytes)} of ${formatStoredBytes(limit)}).`,
    detail: [
      ...(deadline === null || perMonth === null
        ? []
        : [`At about ${formatStoredBytes(perMonth)} a month, ${deadline}.`]),
      consequence,
      MESSAGES["STORAGE.EVERYONE_TOLD"].text,
    ].join(" "),
  };
}
