import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { InputReachDomainService } from "@repo/core/modules/flow/domain/services/input-reach/input-reach.domain-service";
import { frozenToolStep } from "@repo/core/test-utils/tool-step-testing";
import { describe, expect, it } from "vitest";

const service = new InputReachDomainService(new FlowReferenceDomainService());

function skill(id: string, args: string | null): SnapshotStep {
  return {
    kind: "skill",
    id,
    skill: id,
    args,
    transition: "goes-on",
    model: "opus",
    effort: "high",
    session: "new",
    foreach: null,
    variantStep: null,
    outputs: null,
    route: null,
    confirm: false,
    notify: null,
    mcp: [],
    tools: [],
    agent: null,
  };
}

function ask(id: string, question: string): SnapshotStep {
  return {
    kind: "ask",
    id,
    question,
    fields: [],
    transition: "goes-on",
    foreach: null,
    outputs: null,
    route: null,
    notify: null,
  };
}

const SCRIPT: SnapshotStep = {
  kind: "script",
  id: "bill",
  script: {
    level: "project",
    root: "/code",
    path: "scripts/bill.sh",
    fingerprint: "f1",
    content: "exit 0\n",
  },
  timeoutMs: 600_000,
  transition: "goes-on",
  foreach: null,
  variantStep: null,
  outputs: null,
  route: null,
  secrets: [],
  confirm: false,
  notify: null,
};

function reached(steps: SnapshotStep[], argument = "acme"): string[] {
  return [
    ...service.stepsReached(
      { argument: "acme" },
      { next: { argument, steps }, moved: ["client"] },
    ),
  ].toSorted();
}

describe("InputReachDomainService", () => {
  it("reaches the steps that read the input, and every script, which receives all of them", () => {
    expect(
      reached([
        skill("fixed", "the usual report"),
        skill("other", "for ${{ inputs.note }}"),
        skill("reads", "for ${{ inputs.client }}"),
        ask("asked", "Send it to ${{ inputs.client }}?"),
        SCRIPT,
        frozenToolStep("find", {
          given: {
            kind: "named",
            values: { client: "${{ inputs.client }}" },
          },
        }),
      ]),
    ).toEqual(["asked", "bill", "find", "reads"]);
  });

  it("reaches the skills given the text of the launch only when that text moved", () => {
    const steps = [
      skill("plain", null),
      skill("placed", "for $ARGUMENTS"),
      skill("reads", "for ${{ inputs.client }}"),
    ];
    expect(reached(steps, "nova")).toEqual(["placed", "plain", "reads"]);
    expect(reached(steps)).toEqual(["reads"]);
  });

  it("reaches every step when none says it reads the input", () => {
    expect(
      reached([skill("one", "the report"), skill("two", "the summary")]),
    ).toEqual(["one", "two"]);
  });

  it("reaches no step when no input moved", () => {
    expect(
      service.stepsReached(
        { argument: "acme" },
        { next: { argument: "nova", steps: [SCRIPT] } },
      ).size,
    ).toBe(0);
  });
});
