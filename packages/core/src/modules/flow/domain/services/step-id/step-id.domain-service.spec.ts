import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { describe, expect, it } from "vitest";

const ids = new StepIdDomainService();

function skills(...names: string[]) {
  return names.map((skill) => ({ id: null, skill }));
}

describe("StepIdDomainService", () => {
  it("names a step by its skill, and a repeated skill -2, -3 in the order of the flow", () => {
    expect(
      ids.idsOf(skills("research", "implement", "implement", "implement")),
    ).toEqual(["research", "implement", "implement-2", "implement-3"]);
  });

  it("keeps the ids written in the flow, and gives a step without one the next id still free", () => {
    expect(
      ids.idsOf([
        { id: null, skill: "implement" },
        { id: "implement", skill: "review" },
        { id: null, skill: "implement" },
      ]),
    ).toEqual(["implement-2", "implement", "implement-3"]);
  });

  it("skips a suffixed id another step already has as its skill", () => {
    expect(ids.idsOf(skills("implement", "implement-2", "implement"))).toEqual([
      "implement",
      "implement-2",
      "implement-3",
    ]);
  });

  it("finds no clash when every written id is its own", () => {
    expect(
      ids.clash([
        { id: "first", skill: "implement" },
        { id: null, skill: "implement" },
        { id: "second", skill: "implement" },
      ]),
    ).toBeNull();
  });

  it("tells the step that takes the id an earlier step already wrote", () => {
    const clash = ids.clash([
      { id: "build", skill: "implement" },
      { id: null, skill: "review" },
      { id: "build", skill: "review" },
    ]);

    expect(clash).toEqual({ step: 2, of: 0, id: "build" });
    expect(clash === null ? null : ids.clashReason(clash)).toBe(
      'Step 3 has the id "build" of step 1.',
    );
  });
});
