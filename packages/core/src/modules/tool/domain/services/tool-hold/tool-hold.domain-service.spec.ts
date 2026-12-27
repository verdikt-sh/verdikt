import { ToolHoldDomainService } from "@repo/core/modules/tool/domain/services/tool-hold/tool-hold.domain-service";
import type { ToolConfirm } from "@repo/core/modules/tool/domain/tool/tool.types";
import { describe, expect, it } from "vitest";

const holds = new ToolHoldDomainService();

describe("ToolHoldDomainService", () => {
  it.each<{ held: ToolConfirm; now: ToolConfirm; covered: boolean }>([
    { held: "none", now: "none", covered: true },
    { held: "none", now: "always", covered: true },
    { held: "once", now: "always", covered: true },
    { held: "once", now: "none", covered: false },
    { held: "always", now: "once", covered: false },
    { held: "always", now: "none", covered: false },
  ])(
    "covers a tool held at confirm $held that is now $now: $covered",
    ({ held, now, covered }) => {
      expect(
        holds.covers(
          { secrets: [], confirm: held },
          { secrets: [], confirm: now },
        ),
      ).toBe(covered);
    },
  );

  it("covers a tool that gets fewer secrets, never one more", () => {
    const one = { secrets: ["A_KEY"], confirm: "none" as const };
    const two = { secrets: ["A_KEY", "B_KEY"], confirm: "none" as const };

    expect(holds.covers(two, one)).toBe(true);
    expect(holds.covers(one, two)).toBe(false);
  });

  it.each<{ one: ToolConfirm; other: ToolConfirm; strongest: ToolConfirm }>([
    { one: "none", other: "once", strongest: "once" },
    { one: "always", other: "once", strongest: "always" },
    { one: "none", other: "none", strongest: "none" },
  ])("takes $strongest of $one and $other", ({ one, other, strongest }) => {
    expect(holds.strongest(one, other)).toBe(strongest);
    expect(holds.strongest(other, one)).toBe(strongest);
  });
});
