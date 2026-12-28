import type {
  ChooseStep,
  ScriptStep,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { MergeStep } from "@repo/core/modules/flow/domain/flow/merge.types";
import type { StepWorkspace } from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { describe, expect, it } from "vitest";

const joins = new FlowJoinDomainService();

const PLACE = {
  line: 4,
  column: null,
  excerpt: [{ number: 4, text: "  - run: ./x", mark: null }],
};

function parts(id: string, workspace: StepWorkspace): ScriptStep {
  return {
    kind: "script",
    notify: null,
    confirm: false,
    foreach: "api\nweb",
    keep: null,
    state: [],
    budget: null,
    workspace,
    id,
    path: "bump.sh",
    timeoutMs: 600_000,
    place: PLACE,
    outputs: null,
    route: null,
    secrets: [],
  };
}

function choose(variants: string): ChooseStep {
  return {
    kind: "choose",
    id: null,
    variants,
    question: "Which one goes on?",
    judge: null,
    decides: false,
    notify: null,
    place: PLACE,
    route: null,
  };
}

function merge(): MergeStep {
  return {
    kind: "merge",
    id: null,
    resolve: { agent: null, model: "sonnet", effort: "medium", always: false },
    place: PLACE,
    route: null,
  };
}

function problemOf(steps: Step[], ids: string[]) {
  return joins.problemOf(steps, ids);
}

describe("FlowJoinDomainService", () => {
  it("lets a choose: step join the lanes of the own step it names, and leaves a shared step unjoined", () => {
    expect(
      problemOf(
        [parts("parts", "own"), choose("parts"), parts("more", "shared")],
        ["parts", "choose", "more"],
      ),
    ).toBeNull();
  });

  it("refuses an own step no later step joins, at the own step", () => {
    expect(
      problemOf(
        [parts("plan", "shared"), parts("parts", "own")],
        ["plan", "parts"],
      ),
    ).toEqual({
      reason:
        "Step 2 has workspace: own, but no later step joins its lanes: add a merge: all step after it, or a choose: step that names it.",
      cause: null,
      place: PLACE,
      step: 1,
      files: null,
    });
  });

  it("refuses a second step that joins the lanes of the same own step, at the second one", () => {
    expect(
      problemOf(
        [parts("parts", "own"), choose("parts"), choose("parts")],
        ["parts", "choose", "choose-2"],
      ),
    ).toEqual(
      expect.objectContaining({
        reason:
          "Step 3 joins the lanes of parts, but step 2 already joins them.",
        step: 2,
      }),
    );
  });

  it("still refuses a choose: step that names no step before it", () => {
    expect(
      problemOf([choose("parts"), parts("parts", "own")], ["choose", "parts"]),
    ).toEqual(
      expect.objectContaining({
        reason:
          "Step 1 chooses among the variants of parts, but no step before it has that id.",
        step: 0,
      }),
    );
  });

  it("lets a merge: all step join the last own step no step joins yet, and names it", () => {
    const steps = [
      parts("api", "own"),
      parts("web", "own"),
      merge(),
      merge(),
      parts("more", "shared"),
    ];
    const ids = ["api", "web", "merge", "merge-2", "more"];

    expect(problemOf(steps, ids)).toBeNull();
    expect(joins.joinsOf(steps, ids)).toEqual([null, null, "web", "api", null]);
  });

  it("refuses a merge: all step with no own step before it left to join, at the merge step", () => {
    expect(
      problemOf(
        [parts("parts", "own"), choose("parts"), merge()],
        ["parts", "choose", "merge"],
      ),
    ).toEqual(
      expect.objectContaining({
        reason:
          "Step 3 merges the lanes of a workspace: own step, but no step before it with workspace: own is left to join.",
        step: 2,
      }),
    );
  });

  it("refuses a choose: step that names an own step a merge: all step already joins", () => {
    expect(
      problemOf(
        [parts("parts", "own"), merge(), choose("parts")],
        ["parts", "merge", "choose"],
      ),
    ).toEqual(
      expect.objectContaining({
        reason:
          "Step 3 joins the lanes of parts, but step 2 already joins them.",
        step: 2,
      }),
    );
  });
});
