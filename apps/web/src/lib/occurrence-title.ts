import type { Occurrence } from "@repo/sdk";
import {
  automationRunTitle,
  automationStampOf,
} from "@repo/sdk/automation-title";

type Named = Pick<Occurrence, "event" | "automationName" | "namedAt">;

function eventTitleOf({ event }: Pick<Named, "event">): string | null {
  const title = event?.title.trim() ?? "";
  return title === "" ? null : title;
}

export function occurrenceTitle(run: Named): string {
  return (
    eventTitleOf(run) ??
    automationRunTitle(run.automationName, new Date(run.namedAt))
  );
}

export function occurrenceStamp(run: Pick<Named, "event" | "namedAt">): string {
  return eventTitleOf(run) ?? automationStampOf(new Date(run.namedAt));
}
