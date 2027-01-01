import type { BroughtBack, NotBackReason } from "@repo/sdk";

import { formatCounted } from "~/lib/format";
import { notifyUntilDismissed } from "~/lib/notify";
import { namedFiles } from "~/lib/restore-steps";
import { THIS_DEVICE } from "~/lib/secret-place";

export type NotBack = Pick<BroughtBack, "missing" | "stayed">;

const ITEMS = { one: "item", other: "items" };

const WHY: Record<NotBackReason, string> = {
  gone: "No longer on the server",
  damaged: "The server's copy is damaged",
  open: `Still in use on ${THIS_DEVICE.device}. Stop it, then try again`,
  outdated: "Verdikt or the server must be updated first",
  unreachable:
    "The server cannot be reached. Check that it answers, then try again",
  "signed-out":
    "You are signed out of its organization. Sign in, then try again",
  failed: "Something went wrong. Try again",
};

export function notifyNotBack({ missing, stayed }: NotBack): void {
  const about = "device-storage";
  if (missing.length > 0) {
    notifyUntilDismissed("DEVICE_STORAGE.PART_LOST", {
      about,
      values: { files: namedFiles(missing) },
    });
  }
  if (stayed.length > 0) {
    const reasons = [...new Set(stayed.map(({ reason }) => WHY[reason]))];
    notifyUntilDismissed("DEVICE_STORAGE.NOT_BACK", {
      about,
      values: {
        items: formatCounted(stayed.length, ITEMS),
        why: `${reasons.join(". ")}.`,
      },
    });
  }
}
