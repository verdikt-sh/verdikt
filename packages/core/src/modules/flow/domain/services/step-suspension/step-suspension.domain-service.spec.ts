import type {
  SnapshotAskStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";
import { frozenToolStep } from "@repo/core/test-utils/tool-step-testing";
import { describe, expect, it } from "vitest";

const suspension = new StepSuspensionDomainService();

const ASK: SnapshotAskStep = {
  kind: "ask",
  notify: null,
  id: "ask",
  question: "Go on?",
  fields: [
    { name: "why", type: "text", label: "Why", required: false, options: [] },
  ],
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
};

function script(confirm: boolean): SnapshotStep {
  return {
    kind: "script",
    notify: null,
    confirm,
    foreach: null,
    variantStep: null,
    id: "deploy",
    script: {
      level: "project",
      root: "/code",
      path: "scripts/deploy.sh",
      fingerprint: "f",
      content: "",
    },
    timeoutMs: 600_000,
    transition: "goes-on",
    outputs: null,
    route: null,
    secrets: [],
  };
}

describe("StepSuspensionDomainService", () => {
  it("suspends on a question and on a step that waits for approval, never on another step", () => {
    expect(suspension.suspends(ASK)).toBe(true);
    expect(suspension.suspends(script(true))).toBe(true);
    expect(suspension.suspends(script(false))).toBe(false);
  });

  it("lets a tool step start: its confirm: is asked by the call of the tool, after the trust in it", () => {
    expect(suspension.suspends(frozenToolStep("add", { confirm: true }))).toBe(
      false,
    );
  });

  it("offers a single ok button to a question with no next: table", () => {
    expect(suspension.buttonsOf(ASK)).toEqual(["ok"]);
    expect(suspension.continues(ASK)).toBe(true);
  });

  it("records the answer under outcome and leaves out the fields left empty", () => {
    expect(suspension.outputsOf(ASK, { answer: "ok", fields: {} })).toEqual({
      outcome: "ok",
    });
    expect(
      suspension.outputsOf(ASK, { answer: "ok", fields: { why: "  late " } }),
    ).toEqual({ why: "late", outcome: "ok" });
  });

  it("takes no answer for a step that is not a question", () => {
    const answer = { answer: "ok", fields: {} };
    expect(suspension.outputsOf(script(true), answer)).toBeNull();
    expect(suspension.outputsOf(null, answer)).toBeNull();
  });
});
