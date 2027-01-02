import { describe, expect, it } from "vitest";

import { occurrence, triggerEvent } from "~/__tests__/automations";
import { occurrenceStamp, occurrenceTitle } from "~/lib/occurrence-title";

const RUN = occurrence({ namedAt: new Date(2026, 11, 25, 8).toISOString() });

describe("the title of a run", () => {
  it("is its event's, as its task is named", () => {
    const run = { ...RUN, event: triggerEvent() };
    expect(occurrenceTitle(run)).toBe("Refund sent twice on retry");
    expect(occurrenceStamp(run)).toBe("Refund sent twice on retry");
  });

  it("is the automation's and the date without an event", () => {
    expect(occurrenceTitle(RUN)).toBe("Client report · 2026-12-25 08h00m");
    expect(occurrenceStamp(RUN)).toBe("2026-12-25 08h00m");
  });

  it("is dated when the event has a blank title", () => {
    const run = { ...RUN, event: triggerEvent({ title: "  " }) };
    expect(occurrenceTitle(run)).toBe("Client report · 2026-12-25 08h00m");
  });
});
