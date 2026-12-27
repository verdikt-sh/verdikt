import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { toolStep } from "@repo/core/test-utils/tool-step-testing";
import { describe, expect, it } from "vitest";

const ids = new StepIdDomainService();

function skills(...names: string[]) {
  return names.map((skill) => ({ id: null, skill }));
}

function script(path: string) {
  return {
    kind: "script" as const,
    notify: null,
    confirm: false,
    foreach: null,
    keep: null,
    state: [],
    budget: null,
    workspace: "shared" as const,
    id: null,
    path,
    timeoutMs: 1000,
    place: null,
    outputs: null,
    route: null,
    secrets: [],
  };
}

describe("StepIdDomainService", () => {
  it("names a step by its skill, and a repeated skill -2, -3 in the order of the flow", () => {
    expect(
      ids.idsOf(skills("research", "implement", "implement", "implement")),
    ).toEqual(["research", "implement", "implement-2", "implement-3"]);
  });

  it("names a tool step by its tool, the folders left out", () => {
    expect(
      ids.idsOf(
        [toolStep("clients/find"), toolStep("find"), toolStep("stats")].map(
          (step) => ids.sourceOf(step),
        ),
      ),
    ).toEqual(["find", "find-2", "stats"]);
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

  it("names a script step by its file name without its extension, and a repeated one -2", () => {
    expect(
      ids.idsOf(
        [
          script("scripts/check.sh"),
          script("tools/check.py"),
          script("scripts/deploy"),
          script("scripts/.env.sh"),
        ].map((step) => ids.sourceOf(step)),
      ),
    ).toEqual(["check", "check-2", "deploy", ".env"]);
    expect(
      ids.sourceOf({ kind: "unknown", type: "bash", place: null }),
    ).toEqual({
      id: null,
      skill: "bash",
    });
  });
});
