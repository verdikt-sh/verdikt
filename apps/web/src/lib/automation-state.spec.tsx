import type { Automation, AutomationPause } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  automation,
  occurrence,
  triggeredAutomation,
} from "~/__tests__/automations";
import {
  needOf,
  needsUser,
  pauseNeed,
  pauseWords,
} from "~/lib/automation-state";

const WEEK = { name: "week", label: "Week", kind: "missing" as const };

function paused(
  pause: Partial<AutomationPause>,
  changes: Partial<Automation> = {},
) {
  return {
    ...automation(changes),
    pause: {
      reason: "input-missing" as const,
      inputs: [],
      problem: null,
      ...pause,
    },
  };
}

describe("what a paused automation needs", () => {
  it("names the input the flow now asks for", () => {
    const one = paused({ inputs: [WEEK] });
    expect(pauseNeed(one)).toBe("Needs Week");
    expect(pauseWords(one)).toEqual({
      text: "/client-report now asks for Week. Runs are paused until you fill it in.",
      action: "Fill in Week",
    });
  });

  it("names several inputs, and one without a label by its name", () => {
    const two = paused({
      inputs: [WEEK, { name: "day", label: null, kind: "missing" }],
    });
    expect(pauseNeed(two)).toBe("Needs Week and day");
    expect(pauseWords(two).action).toBe("Fill them in");
  });

  it("tells a refused value and a dropped input apart", () => {
    expect(
      pauseWords(paused({ inputs: [{ ...WEEK, kind: "invalid" }] })).action,
    ).toBe("Change Week");
    expect(
      pauseWords(paused({ inputs: [{ ...WEEK, kind: "unknown" }] })).text,
    ).toContain("no longer asks for Week");
  });

  it("asks for a missing repository, with what to do next when it is off", () => {
    const missing = { reason: "repo-missing" } as const;
    expect(pauseNeed(paused(missing))).toBe("Needs client-reports");
    expect(pauseWords(paused(missing, { enabled: false })).text).toBe(
      "The repository client-reports is not on this computer. Add it, then turn this automation on.",
    );
    expect(pauseWords(paused(missing)).text).toContain(
      "Runs are paused until you add it.",
    );
  });

  it("says why a flow cannot run", () => {
    expect(
      pauseWords(paused({ reason: "flow-broken", problem: "Step 2 is odd." }))
        .text,
    ).toBe(
      "/client-report cannot run: Step 2 is odd. Runs are paused until it is fixed.",
    );
  });
});

describe("what an automation needs before it can run", () => {
  it.each<[string, Partial<Automation>, string | null]>([
    ["nothing", {}, null],
    ["its repository", { repoMissing: true }, "Needs client-reports"],
    [
      "its repository before its secrets",
      { enabled: false, repoMissing: true, missingSecrets: ["token"] },
      "Needs client-reports",
    ],
    ["a secret", { enabled: false, missingSecrets: ["a"] }, "Needs a secret"],
    [
      "secrets",
      { enabled: false, missingSecrets: ["a", "b"] },
      "Needs 2 secrets",
    ],
  ])("%s", (_name, changes, need) => {
    expect(needOf(automation(changes))).toBe(need);
  });

  it("nothing for a pause of an automation that is off", () => {
    expect(needOf(paused({ inputs: [WEEK] }, { enabled: false }))).toBeNull();
    expect(needOf(paused({ inputs: [WEEK] }))).toBe("Needs Week");
  });
});

describe("whether an automation needs the user", () => {
  it.each<[string, Partial<Automation>, boolean]>([
    ["a run waits", { runs: [occurrence({ status: "waiting" })] }, true],
    ["a run failed", { runs: [occurrence({ status: "failed" })] }, true],
    ["a run works", { runs: [occurrence({ status: "working" })] }, false],
    ["nothing happened", {}, false],
  ])("%s", (_name, changes, needs) => {
    expect(needsUser(automation(changes))).toBe(needs);
  });

  it("counts a pause only while the automation is on", () => {
    const { pause } = paused({ inputs: [WEEK] });
    expect(needsUser(automation({ pause }))).toBe(true);
    expect(needsUser(automation({ pause, enabled: false }))).toBe(false);
  });

  it("counts a trigger that stopped only while the automation is on", () => {
    const stopped = triggeredAutomation({
      stop: {
        reason: "key-refused",
        since: "2026-12-26T08:00:00.000Z",
        problem: null,
      },
    });
    expect(needsUser(stopped)).toBe(true);
    expect(needsUser({ ...stopped, enabled: false })).toBe(false);
    expect(needsUser(triggeredAutomation())).toBe(false);
  });
});
