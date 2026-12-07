import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import { describe, expect, it } from "vitest";

const PLACE = { line: 3, column: 11, excerpt: [] };

describe("FlowProblemVO", () => {
  it("sums a problem up for the list by its line, without code marks", () => {
    expect(
      new FlowProblemVO({
        reason: "Unknown key `stpes`. Did you mean `steps`?",
        cause: null,
        place: PLACE,
        step: null,
        files: null,
      }).summary(),
    ).toBe("Line 3: unknown key stpes. Did you mean steps?");
    expect(
      new FlowProblemVO(FlowProblemVO.twoFiles(["a.yaml", "a.yml"])).summary(),
    ).toBe("Both a.yaml and a.yml exist. Keep one.");
  });

  it("adds the parser's words to the reason in full", () => {
    expect(
      new FlowProblemVO({
        reason: "The YAML is not valid.",
        cause: "nested mappings are not allowed in compact mappings",
        place: PLACE,
        step: null,
        files: null,
      }).fullReason(),
    ).toBe(
      "The YAML is not valid: nested mappings are not allowed in compact mappings.",
    );
  });

  it("tells a problem of the file from a problem of a step", () => {
    expect(
      new FlowProblemVO(
        FlowProblemVO.ofReason("The flow has no step."),
      ).isOfFile(),
    ).toBe(true);
    expect(
      new FlowProblemVO(
        FlowProblemVO.ofStep('Step 2 has an unknown type, "bash".', 1),
      ).isOfFile(),
    ).toBe(false);
  });
});
