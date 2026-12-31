import type { Occurrence } from "@repo/sdk";
import {
  automationRunTitle,
  automationStampOf,
} from "@repo/sdk/automation-title";

type Named = Pick<Occurrence, "event" | "automationName" | "namedAt">;

type Stamped = { eventTitle: string | null; namedAt: string };

function shownTitleOf(eventTitle: string | null): string | null {
  const title = eventTitle?.trim() ?? "";
  return title === "" ? null : title;
}

export function runStamp({ eventTitle, namedAt }: Stamped): string {
  return shownTitleOf(eventTitle) ?? automationStampOf(new Date(namedAt));
}

export function occurrenceTitle(run: Named): string {
  return (
    shownTitleOf(run.event?.title ?? null) ??
    automationRunTitle(run.automationName, new Date(run.namedAt))
  );
}

export function occurrenceStamp({
  event,
  namedAt,
}: Pick<Named, "event" | "namedAt">): string {
  return runStamp({ eventTitle: event?.title ?? null, namedAt });
}
