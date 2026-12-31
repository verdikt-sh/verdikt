import type { WhoseChanges } from "@repo/core/modules/automation/domain/automation/automation.types";
import {
  type JudgeInput,
  TriggerLookDomainService,
} from "@repo/core/modules/automation/domain/services/trigger-look/trigger-look.domain-service";
import type { FoundEvent } from "@repo/core/modules/tool/domain/tool/trigger-tool.types";
import { describe, expect, it } from "vitest";

const FOUND_AT = new Date("2027-01-04T06:00:00.000Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function event(id: string, given: Partial<FoundEvent> = {}): FoundEvent {
  return {
    id,
    title: `Ticket ${id}`,
    at: FOUND_AT,
    by: { id: "u1", name: "Ana" },
    fields: {},
    ...given,
  };
}

function ago(ms: number): Date {
  return new Date(FOUND_AT.getTime() - ms);
}

function many(count: number): FoundEvent[] {
  return Array.from({ length: count }, (_, index) =>
    event(String(index), { at: ago(index * MINUTE) }),
  );
}

describe("TriggerLookDomainService", () => {
  const looks = new TriggerLookDomainService();

  function judged(
    events: readonly FoundEvent[],
    given: Partial<JudgeInput> = {},
  ) {
    const { found, isBurst } = looks.judge({
      events,
      whose: { kind: "mine" },
      keyOwner: "u1",
      isFirst: false,
      hasGap: false,
      foundAt: FOUND_AT,
      ...given,
    });
    return {
      isBurst,
      states: Object.fromEntries(found.map((one) => [one.event.id, one.state])),
    };
  }

  describe("the first reading", () => {
    it("starts nothing, however many events there are and whoever acted", () => {
      const { states, isBurst } = judged(
        [...many(30), event("theirs", { by: { id: "u2", name: null } })],
        { isFirst: true },
      );

      expect(new Set(Object.values(states))).toEqual(new Set(["known"]));
      expect(isBurst).toBe(false);
    });
  });

  describe("whose changes count", () => {
    const events = [
      event("mine"),
      event("theirs", { by: { id: "u2", name: null } }),
      event("nobody", { by: null }),
    ];

    it.each<{ whose: WhoseChanges; counted: string[] }>([
      { whose: { kind: "mine" }, counted: ["mine"] },
      { whose: { kind: "chosen", people: ["u2"] }, counted: ["theirs"] },
      { whose: { kind: "everyone" }, counted: ["mine", "nobody", "theirs"] },
    ])("counts $counted under $whose.kind", ({ whose, counted }) => {
      const { states } = judged(events, { whose });

      expect(
        Object.keys(states)
          .filter((id) => states[id] === "counted")
          .toSorted(),
      ).toEqual(counted);
      expect(
        Object.values(states).filter((state) => state === "not-counted"),
      ).toHaveLength(events.length - counted.length);
    });

    it("cannot tell mine when the tool does not say whose key it is", () => {
      expect(looks.tellsWhoCounts({ kind: "mine" }, null)).toBe(false);
      expect(looks.tellsWhoCounts({ kind: "mine" }, "u1")).toBe(true);
      expect(looks.tellsWhoCounts({ kind: "everyone" }, null)).toBe(true);
      expect(
        looks.tellsWhoCounts({ kind: "chosen", people: ["u2"] }, null),
      ).toBe(true);
    });
  });

  describe("the age", () => {
    it("starts an event of the last 24 hours, one with no date and one dated ahead", () => {
      expect(
        judged([
          event("a day", { at: ago(DAY) }),
          event("older", { at: ago(DAY + 1) }),
          event("undated", { at: null }),
          event("ahead", { at: new Date("2030-01-01T00:00:00.000Z") }),
        ]).states,
      ).toEqual({
        "a day": "counted",
        older: "too-old",
        undated: "counted",
        ahead: "counted",
      });
    });

    it("dates an event with no date, or one ahead, when it was found", () => {
      const { found } = looks.judge({
        events: [
          event("undated", { at: null }),
          event("ahead", { at: new Date("2030-01-01T00:00:00.000Z") }),
        ],
        whose: { kind: "everyone" },
        keyOwner: null,
        isFirst: false,
        hasGap: false,
        foundAt: FOUND_AT,
      });

      expect(found.map(({ at }) => at)).toEqual([FOUND_AT, FOUND_AT]);
    });
  });

  describe("more than 20 at once", () => {
    it("starts 20", () => {
      const { states, isBurst } = judged(many(20));

      expect(new Set(Object.values(states))).toEqual(new Set(["counted"]));
      expect(isBurst).toBe(false);
    });

    it("asks for all of them when there was no gap", () => {
      const { states, isBurst } = judged(many(21));

      expect(new Set(Object.values(states))).toEqual(new Set(["asked"]));
      expect(isBurst).toBe(true);
    });

    it("starts the 20 newest after a gap, and lists the rest as too old", () => {
      const { states, isBurst } = judged(many(25).toReversed(), {
        hasGap: true,
      });

      expect(isBurst).toBe(false);
      expect(
        Object.keys(states).filter((id) => states[id] === "too-old"),
      ).toEqual(["20", "21", "22", "23", "24"]);
      expect(
        Object.values(states).filter((state) => state === "counted"),
      ).toHaveLength(20);
    });

    it("takes the events printed last for the newest ones when they have the same date", () => {
      const same = Array.from({ length: 22 }, (_, index) =>
        event(String(index)),
      );
      const { states } = judged(same, { hasGap: true });

      expect(
        Object.keys(states).filter((id) => states[id] === "too-old"),
      ).toEqual(["0", "1"]);
    });

    it("counts only the events that would start a run", () => {
      const { states, isBurst } = judged([
        ...many(20),
        event("theirs", { by: { id: "u2", name: null } }),
        event("older", { at: ago(2 * DAY) }),
      ]);

      expect(isBurst).toBe(false);
      expect(states).toMatchObject({
        "0": "counted",
        theirs: "not-counted",
        older: "too-old",
      });
    });
  });
});
