import type { ConversationHold } from "@repo/core/modules/cost/domain/conversation-hold/conversation-hold.types";
import { CostCountingDomainService } from "@repo/core/modules/cost/domain/services/cost-counting/cost-counting.domain-service";
import { describe, expect, it } from "vitest";

const NOW = new Date("2026-12-24T09:00:00.000Z");

function at(time: string): Date {
  return new Date(`2026-12-24T${time}:00.000Z`);
}

describe("CostCountingDomainService", () => {
  const counting = new CostCountingDomainService();

  function sessionAt(
    holds: readonly ConversationHold[],
    time: string,
  ): string | null {
    return counting.sessionOf(holds, { at: at(time), subagentSince: null });
  }

  it("gives a reply to the session that had the conversation at that time", () => {
    const holds = [
      { sessionId: "first", from: at("08:00"), to: null },
      { sessionId: "second", from: at("08:30"), to: null },
      { sessionId: "first", from: at("09:00"), to: null },
    ];

    expect(sessionAt(holds, "08:00")).toBe("first");
    expect(sessionAt(holds, "08:29")).toBe("first");
    expect(sessionAt(holds, "08:30")).toBe("second");
    expect(sessionAt(holds, "09:01")).toBe("first");
  });

  it("gives a reply older than every session to none of them", () => {
    expect(
      sessionAt([{ sessionId: "first", from: at("08:00"), to: null }], "07:59"),
    ).toBeNull();
    expect(sessionAt([], "08:00")).toBeNull();
  });

  it("gives a reply said once a session no longer had the conversation to none, but for a subagent begun before", () => {
    const holds = [
      { sessionId: "first", from: at("08:00"), to: at("08:10") },
      { sessionId: "first", from: at("09:00"), to: null },
    ];

    expect(sessionAt(holds, "08:10")).toBe("first");
    expect(sessionAt(holds, "08:11")).toBeNull();
    expect(sessionAt(holds, "09:00")).toBe("first");
    expect(
      ["08:09", "08:15"].map((since) =>
        counting.sessionOf(holds, {
          at: at("08:20"),
          subagentSince: at(since),
        }),
      ),
    ).toEqual(["first", null]);
  });

  it("leaves the conversation to a session still in it, once another that took it is gone", () => {
    const holds = [
      { sessionId: "first", from: at("08:00"), to: null },
      { sessionId: "second", from: at("08:30"), to: at("08:40") },
    ];

    expect(sessionAt(holds, "08:35")).toBe("second");
    expect(sessionAt(holds, "08:45")).toBe("first");
  });

  it("counts the first space from thirty days ago, and the next ones from the same day as the oldest", () => {
    const thirtyDaysAgo = new Date("2026-11-24T09:00:00.000Z");
    const spaces = [
      { orgId: "acme", countedSince: at("08:00") },
      { orgId: "personal", countedSince: thirtyDaysAgo },
    ];

    expect(counting.countedSince("personal", { spaces: [], now: NOW })).toEqual(
      thirtyDaysAgo,
    );
    expect(counting.countedSince("other", { spaces, now: NOW })).toEqual(
      thirtyDaysAgo,
    );
    expect(counting.countedSince("acme", { spaces, now: NOW })).toEqual(
      at("08:00"),
    );
  });
});
