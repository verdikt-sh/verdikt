import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import {
  bootFlows,
  FAKE_HOME,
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
    return bed.queries.execute(
      new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
    );
  }

  it.each([
    ["  - skill: research\n", [null]],
    ["  - run: ./scripts/a.sh\n", []],
    ["  - skill: research\n    agent: codex\n", ["codex"]],
    [
      "  - skill: research\n    agent: grok\n  - merge: all\n    resolve: { agent: codex }\n",
      ["grok", "codex"],
    ],
    [
      '  - skill: research\n    foreach: \'[{ "label": "a", "agent": "codex" }]\'\n',
      [null],
    ],
    ["  - flow: ship\n", [null, "codex"]],
  ])(
    "tells the agents the steps name, null for those that name none, in %j",
    async (steps, agents) => {
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        { name: "played", text: `version: 2\nsteps:\n${steps}` },
        {
          name: "ship",
          text: `${SHIP}  - skill: research\n    agent: codex\n`,
        },
      ]);

      const flow = await detailOf(`project:${FLOW_BED_ROOT}:played`);

      expect(flow?.agents).toEqual(agents);
    },
  );

  it.each([
    [
      "  - skill: research\n  - skill: plan\n    model: sonnet\n",
      ["opus", "sonnet"],
    ],
    ["  - skill: research\n    agent: claude\n    model: haiku\n", []],
    ["  - run: ./scripts/a.sh\n", []],
    [
      "  - skill: research\n    agent: codex\n  - merge: all\n    resolve: { model: haiku }\n",
      ["haiku"],
    ],
    [
      '  - skill: research\n    foreach: \'[{ "label": "a", "model": "sonnet" }, { "label": "b", "agent": "claude", "model": "haiku" }]\'\n',
      ["sonnet"],
    ],
    ["  - flow: ship\n", ["gpt-5.5"]],
  ])(
    "tells the models asked beside no agent, in %j",
    async (steps, modelsAsked) => {
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        {
          name: "played",
          text: `version: 2\nmodel: opus\nsteps:\n${steps}`,
        },
        {
          name: "ship",
          text: "version: 2\nmodel: gpt-5.5\nsteps:\n  - skill: research\n",
        },
      ]);

      const flow = await detailOf(`project:${FLOW_BED_ROOT}:played`);

      expect(flow?.modelsAsked).toEqual(modelsAsked);
    },
  );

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

  it("shows where a flow that is not valid lies, with no defaults of its own", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "typo", text: "effort: high\nstpes:\n  - skill: research\n" },
    ]);
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "solo", text: SHIP },
    ]);

    await expect(
      detailOf(`project:${FLOW_BED_ROOT}:typo`),
    ).resolves.toMatchObject({
      label: "platform",
      source: { kind: "working-tree" },
      description: null,
      defaults: {
        model: null,
        effort: null,
        permissions: null,
        trustTools: false,
      },
    });
    await expect(detailOf("personal::solo")).resolves.toMatchObject({
      label: "Personal",
      source: null,
    });
  });

  it.each([
    "",
    "ship",
    "project:ship",
    "team:/code/platform:ship",
    "project:/code/gone:ship",
    "project::ship",
    `project:${FLOW_BED_ROOT}:gone`,
    "personal::gone",
    "organisation::northwind:gone",
  ])("finds no flow under the id %j", async (id) => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
    ]);

    await expect(detailOf(id)).resolves.toBeNull();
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

  it.each([
    {
      what: "a skill the repo does not have",
      text: "steps:\n  - skill: nowhere\n",
      reason: "Step 1 calls /nowhere, a skill this repo does not have.",
      line: 2,
      marked: "nowhere",
    },
    {
      what: "a script that is not there",
      text: "steps:\n  - skill: review\n  - run: ./gone.sh\n",
      reason: expect.stringContaining("gone.sh") as string,
      line: 3,
      marked: "./gone.sh",
    },
    {
      what: "a type of step it does not know",
      text: "steps:\n  - bash: ls\n",
      reason: expect.stringContaining("bash") as string,
      line: 2,
      marked: "bash",
    },
    {
      what: "an output of a step it does not have",
      text: "steps:\n  - skill: review\n    args: |\n      Read this:\n      ${{ steps.nope.outputs.x }}\n",
      reason: expect.stringContaining('no step "nope"') as string,
      line: 5,
      marked: "${{ steps.nope.outputs.x }}",
    },
    {
      what: "a value of no earlier step, also written in a comment above it",
      text: "steps:\n  - skill: review\n    # reads ${{ steps.nope.outputs.x }}\n    args: |\n      Look at it.\n      ${{ steps.nope.outputs.x }}\n",
      reason: expect.any(String) as string,
      line: 6,
      marked: "${{ steps.nope.outputs.x }}",
    },
    {
      what: "an id two steps share",
      text: "steps:\n  - skill: review\n    id: a\n  - skill: rpi\n    id: a\n",
      reason: expect.any(String) as string,
      line: 5,
      marked: "a",
    },
  ])(
    "shows the line of a step that names $what, and keeps the steps",
    async ({ text, reason, line, marked }) => {
      bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
        { folder: "review", text: "" },
        { folder: "rpi", text: "" },
      ]);
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        { name: "ship", text },
      ]);

      const flow = await detailOf(`project:${FLOW_BED_ROOT}:ship`);

      expect(flow?.problemDetail).toMatchObject({
        reason,
        files: ["ship.yaml"],
        place: { line },
      });
      const faulty = flow?.problemDetail?.place?.excerpt.find(
        ({ number }) => number === line,
      );
      expect(faulty?.text.slice(faulty.mark?.start, faulty.mark?.end)).toBe(
        marked,
      );
      expect(flow?.stepCount).toBeGreaterThan(0);
      expect(flow?.steps).toHaveLength(flow?.stepCount ?? 0);
    },
  );

  it.each([
    {
      what: "a quote never closed",
      text: 'description: "oops\nsteps:\n  - skill: review\n',
      line: 1,
    },
    {
      what: "a list never closed",
      text: "description: a\nsteps: [review\n",
      line: 2,
    },
    {
      what: "a list of steps that is empty",
      text: "description: a\nsteps: []\n",
      line: 2,
    },
  ])("shows the line of $what", async ({ text, line }) => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:ship`);

    expect(flow?.problemDetail?.place?.line).toBe(line);
    expect(flow?.stepCount).toBe(0);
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

  it("names the agent a step names, with the model written on the step", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "agents",
        text: [
          "model: opus",
          "steps:",
          "  - skill: research",
          "  - skill: plan",
          "    agent: claude",
          "  - skill: review",
          "    agent: codex",
          "  - workflow: audit",
          "    model: haiku",
          "",
        ].join("\n"),
      },
    ]);

    const flow = await detailOf(`project:${FLOW_BED_ROOT}:agents`);

    expect(
      flow?.steps.map(({ skill, agent, model }) => [skill, agent, model]),
    ).toEqual([
      ["research", null, null],
      ["plan", "claude", null],
      ["review", "codex", null],
      ["audit", null, "haiku"],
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
