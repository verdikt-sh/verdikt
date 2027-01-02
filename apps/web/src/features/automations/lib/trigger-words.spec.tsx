import type { TriggerStop } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  automation,
  occurrence,
  triggeredAutomation,
  triggerEvent,
} from "~/__tests__/automations";
import {
  looksWords,
  runName,
  troubleOf,
} from "~/features/automations/lib/trigger-words";
import { stopOf } from "~/lib/automation-state";

const SINCE = "2026-12-26T08:00:00.000Z";

const STOPS: readonly [TriggerStop["reason"], string][] = [
  ["key-refused", "Stopped: key refused"],
  ["secret-missing", "Stopped: secret missing"],
  ["tool-missing", "Stopped: tool missing"],
  ["tool-changed", "Stopped: tool changed"],
  ["tool-untrusted", "Stopped: tool not trusted"],
  ["burst", "Stopped: 87 new events"],
  ["too-many-runs", "Stopped: too many runs"],
];

function stopped(reason: TriggerStop["reason"], asked = 0) {
  return triggeredAutomation({
    stop: { reason, since: SINCE, problem: null },
    asked,
  });
}

describe("what is wrong with an automation", () => {
  it.each(STOPS)("says %s in a few words", (reason, words) => {
    expect(troubleOf(stopped(reason, 87))).toBe(words);
  });

  it("says nothing of a stop once the automation is off", () => {
    const off = { ...stopped("key-refused"), enabled: false };
    expect(stopOf(off)).toBeNull();
    expect(troubleOf(off)).toBeNull();
  });

  it("says first what the automation itself needs", () => {
    const both = {
      ...stopped("key-refused"),
      pause: { reason: "flow-broken" as const, inputs: [], problem: null },
    };
    expect(troubleOf(both)).toBe("Flow is broken");
  });

  it("says nothing of one that goes on, whatever starts it", () => {
    expect(troubleOf(triggeredAutomation())).toBeNull();
    expect(troubleOf(automation())).toBeNull();
  });
});

describe("how often a tool looks", () => {
  it.each([
    [1, "Looks every minute"],
    [15, "Looks every 15 minutes"],
    [60, "Looks every hour"],
  ])("says %i as %s", (minutes, words) => {
    expect(looksWords(minutes)).toBe(words);
  });
});

describe("the name of a run in the history", () => {
  it("is the title of its event", () => {
    const run = occurrence({ trigger: "event", event: triggerEvent() });
    expect(runName(run)).toBe("Refund sent twice on retry");
  });

  it("stays readable once the event is forgotten, and for a run without one", () => {
    expect(runName(occurrence({ trigger: "event" }))).toBe(
      "An event no longer kept",
    );
    expect(runName(occurrence({ trigger: "manual" }))).toBe("Run now");
    expect(runName(occurrence({ trigger: "catch-up" }))).toBe("On schedule");
  });
});
