import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SHIP = "steps:\n  - skill: research\n";

describe("GetFlowQuery", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function detailOf(id: string) {
    return bed.queries.execute(new GetFlowQuery({ id }));
  }

  it("shows the problem of a flow whose file is not valid, with its line and the lines around it, in place of its steps", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "typo", text: "effort: high\nstpes:\n  - skill: research\n" },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:typo`);

    expect(flow).toMatchObject({
      launchable: false,
      problem: "Line 2: unknown key stpes. Did you mean steps?",
      steps: [],
      problemDetail: {
        reason: "Unknown key `stpes`. Did you mean `steps`?",
        files: ["typo.yaml"],
        place: {
          line: 2,
          column: null,
          excerpt: [
            { number: 1, text: "effort: high", mark: null },
            { number: 2, text: "stpes:", mark: { start: 0, end: 5 } },
            { number: 3, text: "  - skill: research", mark: null },
          ],
        },
      },
    });
  });

  it("shows the parser's words for a YAML that is not valid, and only the line in the list", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "broken",
        text: "steps:\n  - skill: research\n    then: waits: true\n",
      },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:broken`);

    expect(flow?.problem).toBe("Line 3: the YAML is not valid.");
    expect(flow?.problemDetail).toMatchObject({
      reason:
        "The YAML is not valid: nested mappings are not allowed in compact mappings.",
      place: { line: 3, column: 11 },
    });
  });

  it("shows the problem of a flow whose name has a space, though its steps can be read", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "my flow", text: SHIP },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:my flow`);

    expect(flow?.problemDetail).toEqual({
      reason:
        "The name has a space and cannot be typed after /. Rename the file, for instance `my-flow.yaml`.",
      files: ["my flow.yaml"],
      place: null,
    });
  });

  it("names both files of a flow that has a .yaml and a .yml file", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "review", text: SHIP },
      { name: "review", text: SHIP, extension: ".yml" },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:review`);

    expect(flow?.problemDetail).toEqual({
      reason: "Both `review.yaml` and `review.yml` exist. Keep one.",
      files: ["review.yaml", "review.yml"],
      place: null,
    });
  });

  it("leaves the problem of a missing skill to its step, with no problem shown in place of the steps", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: "steps:\n  - skill: nowhere\n" },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:ship`);

    expect(flow?.problemDetail).toBeNull();
    expect(flow?.steps.map((step) => step.problem)).toEqual([
      "Step 1 calls /nowhere, a skill this repo does not have.",
    ]);
  });

  it("gives each step its args as written, and none to a step that has no args", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "steps-with-args",
        text: "steps:\n  - skill: rpi\n    args: scope $ARGUMENTS\n  - skill: review\n",
      },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:steps-with-args`);

    expect(flow?.steps.map(({ skill, args }) => [skill, args])).toEqual([
      ["rpi", "scope $ARGUMENTS"],
      ["review", null],
    ]);
  });

  it("shows an ask step whose description is its question", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "asks",
        text: [
          "steps:",
          "  - skill: research",
          "  - ask: Open the PR as a draft?",
          "    id: decide",
          "",
        ].join("\n"),
      },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:asks`);

    expect(
      flow?.steps.map(({ kind, description }) => ({ kind, description })),
    ).toEqual([
      { kind: "skill", description: null },
      { kind: "ask", description: "Open the PR as a draft?" },
    ]);
  });

  it("reads a flow from its .yml file and shows that file", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP, extension: ".yml" },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:ship`);

    expect(flow?.path).toBe(".verdikt/flows/ship.yml");
  });

  it("gives the inputs a flow declares, and each step's id, kind and the steps it goes to", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "loop",
        text: [
          "version: 2",
          "inputs:",
          "  goal: { type: prompt, required: true, label: Goal }",
          "  issue: { type: [url, text], suggest: ./issues.sh }",
          "  base: { type: branch, default: origin/main }",
          "steps:",
          "  - skill: implement",
          "  - run: ./check.sh",
          "    id: check",
          "    on_fail: { goto: implement, max: 2 }",
          "",
        ].join("\n"),
      },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:loop`);

    expect(
      flow?.inputs.map(
        ({ name, types, required, default: given, label, suggests }) => ({
          name,
          types,
          required,
          given,
          label,
          suggests,
        }),
      ),
    ).toEqual([
      {
        name: "goal",
        types: ["prompt"],
        required: true,
        given: null,
        label: "Goal",
        suggests: false,
      },
      {
        name: "issue",
        types: ["url", "text"],
        required: false,
        given: null,
        label: null,
        suggests: true,
      },
      {
        name: "base",
        types: ["branch"],
        required: false,
        given: "origin/main",
        label: null,
        suggests: false,
      },
    ]);
    expect(
      flow?.steps.map(({ id, kind, next }) => ({ id, kind, next })),
    ).toEqual([
      { id: "implement", kind: "skill", next: [{ answer: null, to: "check" }] },
      {
        id: "check",
        kind: "script",
        next: [
          { answer: "ok", to: null },
          { answer: "failed", to: "implement" },
        ],
      },
    ]);
  });

  it("gives the variants a list input starts with, and marks the step that runs each of them from the same start", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ab",
        text: [
          "version: 2",
          "inputs:",
          "  variants:",
          "    type: list",
          '    default: \'[{"label":"careful"},{"label":"terse","skill":"terse-plan","budget":{"minutes":5}}]\'',
          '  notes: { type: list, default: "a\\nb" }',
          "  goal: { type: prompt }",
          "steps:",
          "  - skill: implement",
          "    id: try",
          "    foreach: ${{ inputs.variants }}",
          "    budget: { minutes: 30, tokens: 400000 }",
          "  - choose: ${{ steps.try.outputs }}",
          "    id: pick",
          "    ask: Which one goes on?",
          "  - skill: review",
          "    foreach: ${{ inputs.notes }}",
          "",
        ].join("\n"),
      },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:ab`);

    const each = { minutes: 30, tokens: 400_000 };
    expect(
      flow?.inputs.map(({ name, items, budget }) => ({ name, items, budget })),
    ).toEqual([
      {
        name: "variants",
        items: [
          { value: { label: "careful" }, label: "careful", budget: each },
          {
            value: {
              label: "terse",
              skill: "terse-plan",
              budget: { minutes: 5 },
            },
            label: "terse",
            budget: { minutes: 5, tokens: null },
          },
        ],
        budget: each,
      },
      {
        name: "notes",
        items: [
          { value: "a", label: "a", budget: null },
          { value: "b", label: "b", budget: null },
        ],
        budget: null,
      },
      { name: "goal", items: null, budget: null },
    ]);
    expect(
      flow?.steps.map(({ id, variantStep, listInput }) => ({
        id,
        variantStep,
        listInput,
      })),
    ).toEqual([
      { id: "try", variantStep: true, listInput: "variants" },
      { id: "pick", variantStep: false, listInput: null },
      { id: "review", variantStep: false, listInput: "notes" },
    ]);
  });

  it("tells which steps take the text the flow is launched with", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship",
        text: [
          "version: 2",
          "steps:",
          "  - skill: research",
          "  - skill: plan",
          "    args: Plan $ARGUMENTS",
          "  - skill: build",
          "    args: Follow the plan",
          "  - workflow: review",
          "    args: Check $ARGUMENTS",
          "  - workflow: polish",
          "  - flow: /release",
          "  - flow: /notes today",
          "  - run: ./check.sh",
          "  - ask: Ship it?",
          "",
        ].join("\n"),
      },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:ship`);

    expect(
      flow?.steps
        .filter(({ takesLaunchText }) => takesLaunchText)
        .map(({ id }) => id),
    ).toEqual(["research", "plan", "review", "release"]);
  });

  it("tells a flow that runs in the checkout from one that has its own worktree", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "here", text: `task: false\n${SHIP}` },
      { name: "ship", text: SHIP },
    ]);

    await expect(
      detailOf(`project:${FLOW_BED_ROOT}:here`),
    ).resolves.toMatchObject({ onCheckout: true });
    await expect(
      detailOf(`project:${FLOW_BED_ROOT}:ship`),
    ).resolves.toMatchObject({ onCheckout: false });
  });
});
