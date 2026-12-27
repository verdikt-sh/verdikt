import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { AutomationDraft } from "@repo/core/modules/automation/domain/automation/automation.types";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-25T07:00:00.000Z");
const LATER = new Date("2026-12-25T09:00:00.000Z");
const DRAFT: AutomationDraft = {
  name: " Client report ",
  flow: { level: "project", name: "report" },
  repo: { id: "repo", name: "platform", remote: null },
  launchText: null,
  inputs: { values: { client: "acme" }, secrets: [] },
  cron: " 0  8 * * * ",
};

function automation(): AutomationAggregate {
  return AutomationAggregate.create({
    id: "automation",
    owner: { orgId: "org", owner: "me" },
    draft: DRAFT,
    at: AT,
  });
}

describe("AutomationAggregate", () => {
  it("starts on, with a tidy name and schedule, and nothing of the past to run", () => {
    expect(automation()).toMatchObject({
      name: "Client report",
      cron: "0 8 * * *",
      enabled: true,
      checkedUntil: AT,
      pause: null,
    });
  });

  it("forgets the times before a new schedule, and keeps them for any other change", () => {
    const changed = automation();
    changed.change({ ...DRAFT, name: "Weekly" }, LATER);
    expect(changed.checkedUntil).toEqual(AT);

    changed.change({ ...DRAFT, cron: "0 9 * * *" }, LATER);
    expect(changed.checkedUntil).toEqual(LATER);
  });

  it("forgets the times it was off for once turned on again", () => {
    const turned = automation();
    expect(turned.turn(true, LATER)).toBe(false);
    turned.turn(false, AT);
    turned.turn(true, LATER);

    expect(turned.checkedUntil).toEqual(LATER);
  });

  it("tells whether a pause changed anything, and drops it once the user changes the automation", () => {
    const paused = automation();
    const pause = {
      reason: "repo-missing",
      inputs: [],
      problem: null,
    } as const;
    expect(paused.paused(pause, AT)).toBe(true);
    expect(paused.paused({ ...pause }, AT)).toBe(false);
    expect(paused.updatedAt).toEqual(AT);

    paused.change(DRAFT, LATER);
    expect(paused.pause).toBeNull();
  });

  it("forgets the times it was paused for, however the pause ends", () => {
    const pause = {
      reason: "repo-missing",
      inputs: [],
      problem: null,
    } as const;
    const rechecked = automation();
    rechecked.paused(pause, AT);
    expect(rechecked.checkedUntil).toEqual(AT);
    rechecked.paused(null, LATER);
    expect(rechecked.checkedUntil).toEqual(LATER);

    const changed = automation();
    changed.paused(pause, AT);
    changed.change(DRAFT, LATER);
    expect(changed.checkedUntil).toEqual(LATER);
  });

  it("keeps the name alone of an answer that is now secret", () => {
    const hidden = automation();
    hidden.hidden(["client"]);

    expect(hidden.inputs).toEqual({ values: {}, secrets: ["client"] });
  });
});
