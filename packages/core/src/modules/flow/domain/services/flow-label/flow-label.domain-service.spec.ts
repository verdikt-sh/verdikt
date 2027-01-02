import { FlowLabelDomainService } from "@repo/core/modules/flow/domain/services/flow-label/flow-label.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { describe, expect, it } from "vitest";

const STEP = {
  foreach: null,
  answers: null,
  anyOutput: false,
  outputs: [
    { key: "client", secret: false },
    { key: "token", secret: true },
  ],
};

const STEPS = [
  { ...STEP, id: "found" },
  { ...STEP, id: "many", foreach: "api web" },
  { ...STEP, id: "asked", outputs: null, answers: ["note"] },
  { ...STEP, id: "child", outputs: null, anyOutput: true },
];

describe("FlowLabelDomainService", () => {
  const service = new FlowLabelDomainService(new FlowReferenceDomainService());

  it.each([
    { from: "found", key: "client", reason: null },
    { from: "asked", key: "note", reason: null },
    { from: "child", key: "anything", reason: null },
    {
      from: "asked",
      key: "client",
      reason:
        'reads "client", but the answer of step "asked" has no such field.',
    },
    {
      from: "found",
      key: "owner",
      reason: 'reads "owner", but step "found" declares no such output.',
    },
    {
      from: "found",
      key: "token",
      reason:
        'reads "token" of step "found", but it is secret and a label is shown.',
    },
    {
      from: "gone",
      key: "client",
      reason: 'reads step "gone", but the flow has no such step.',
    },
    {
      from: "many",
      key: "client",
      reason:
        'reads step "many", which runs several times: a key has one value.',
    },
  ])("checks the label that reads $from.$key", ({ from, key, reason }) => {
    const place = { line: 3, column: 1, excerpt: [] };
    const problem = service.problem(
      [{ key: "client", value: { kind: "output", step: from, key }, place }],
      STEPS,
    );

    expect(problem?.reason ?? null).toBe(
      reason === null ? null : `The label client ${reason}`,
    );
    expect(problem?.place ?? place).toBe(place);
  });

  it("fills the labels of a start from its inputs, and leaves out an empty one and one a step finds", () => {
    expect(
      service.started({
        labels: [
          { key: "client", value: { kind: "input", name: "client" } },
          { key: "owner", value: { kind: "input", name: "owner" } },
          { key: "project", value: { kind: "text", text: "reports" } },
          {
            key: "found",
            value: { kind: "output", step: "identify", key: "client" },
          },
        ],
        inputs: [
          { name: "client", value: " acme ", type: "text", secret: false },
          { name: "owner", value: "", type: "text", secret: false },
        ],
        steps: [],
      }),
    ).toEqual({
      labels: [
        { key: "client", value: "acme" },
        { key: "project", value: "reports" },
      ],
      refused: null,
      refusedInput: null,
    });
  });
});
