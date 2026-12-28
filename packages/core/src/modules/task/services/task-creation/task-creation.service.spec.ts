import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  type CreateTaskOptions,
  type CreateTaskProps,
  TaskService,
} from "@repo/core/modules/task/task.service";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
  type FlowBedOptions,
  storedSession,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import {
  firstSessionIdOf,
  firstSessionOf,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FIRST = "0190a3c2-7b1e-7c00-8000-000000000001";
const SECOND = "0190a3c2-7b1e-7c00-8000-000000000002";
const THIRD = "0190a3c2-7b1e-7c00-8000-000000000003";
const GIVEN_TITLE = "Client report · 2026-12-25 08h00m";
const FLOW_TITLE = "Report for acme";

const TITLED = [
  "title: Report for ${{ inputs.client }}",
  "inputs:",
  "  client: { type: text, required: true }",
  "steps:",
  "  - skill: report",
  "",
].join("\n");

const UNTITLED = "steps:\n  - skill: report\n";

const MODELS = {
  models: [
    {
      value: "opus",
      displayName: "Opus",
      description: null,
      effortLevels: ["low", "medium", "high"],
      supportsFastMode: true,
      disabled: false,
      resolvedModel: null,
    },
  ],
  defaultModel: null,
  own: null,
} satisfies FlowBedOptions["models"];

describe("TaskCreationService, with no page", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows({ models: MODELS });
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      branches: ["main"],
      remotes: { origin: ["main"] },
      current: "main",
    });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: "a".repeat(40),
      tree: {
        ".claude/skills/report/SKILL.md": "",
        ".verdikt/flows/client-report.yaml": TITLED,
        ".verdikt/flows/weekly.yaml": UNTITLED,
      },
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function create(
    id: string,
    { title, ...props }: CreateTaskOptions & Partial<CreateTaskProps>,
  ) {
    return bed.module.get(TaskService).create(
      {
        id,
        prompt: "/client-report",
        inputs: { client: "acme" },
        repoId: bed.repoId,
        startRef: null,
        orgId: null,
        from: "base",
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        session: firstSessionOf(id),
        ...props,
      },
      title === undefined ? {} : { title },
    );
  }

  it("starts a flow with its inputs, a given title and the choices of the preferences", async () => {
    const preferences = bed.module.get(PreferenceService);
    await preferences.set("model", "opus");
    await preferences.set("effort", "max");
    await preferences.set("permissionMode", "accept-edits");
    await preferences.set("fastMode", true);
    await bed.module.get(ClaudeCodeService).models({ fresh: true });

    const { offered, ...choice } = await bed.module
      .get(TaskService)
      .startChoice(null);
    const created = await create(FIRST, {
      title: GIVEN_TITLE,
      session: { id: firstSessionIdOf(FIRST), agent: null, ...choice },
    });

    expect(offered).toBe(true);
    expect(created).toMatchObject({ id: FIRST, title: GIVEN_TITLE });
    await expect(
      storedSession(bed, firstSessionIdOf(FIRST)),
    ).resolves.toMatchObject({
      model: "opus",
      effort: "high",
      permissionMode: "accept-edits",
      fastMode: true,
    });
    const [run] = await bed.module.get(FlowService).taskRuns([FIRST]);
    expect(run).toMatchObject({ flowName: "client-report" });
    const note = [...bed.disk.files].find(([path]) =>
      path.endsWith("/task.md"),
    )?.[1];
    expect(note).toContain(`# ${GIVEN_TITLE}`);
    expect(note).toContain("| client | acme |");
  });

  it("puts the given title before the one of the flow, and numbers only the flow's", async () => {
    await create(FIRST, {});
    await create(SECOND, {});
    await create(THIRD, { title: FLOW_TITLE });

    await expect(taskTitles(bed)).resolves.toEqual([
      FLOW_TITLE,
      `${FLOW_TITLE} (2)`,
      FLOW_TITLE,
    ]);
  });

  it("keeps a given title of 120 characters whole, and cuts a longer one there", async () => {
    const whole = `${"a".repeat(117)} 0m`;
    await create(FIRST, { title: whole });
    await create(SECOND, { title: "b".repeat(121) });

    await expect(taskTitles(bed)).resolves.toEqual([
      `${"b".repeat(119)}…`,
      whole,
    ]);
  });

  it("takes the title of the flow when the given one is blank", async () => {
    await create(FIRST, { title: "  \n " });

    await expect(taskTitles(bed)).resolves.toEqual([FLOW_TITLE]);
  });

  it.each([
    { on: "a flow with no title", prompt: "/weekly acme", runs: 1 },
    { on: "a plain prompt", prompt: "Write the report", runs: 0 },
  ])(
    "asks Claude no short title for a task given one, on $on",
    async ({ prompt, runs }) => {
      const given = { prompt, inputs: null };
      bed.claudeCode.answerPrints({ kind: "answered", text: "Short title" });
      await create(FIRST, given);
      await vi.waitFor(async () => {
        await expect(taskTitles(bed)).resolves.toEqual(["Short title"]);
      });
      expect(bed.claudeCode.asked).toHaveLength(1);

      await create(SECOND, { title: prompt, ...given });
      await create(THIRD, given);
      await vi.waitFor(async () => {
        await expect(taskTitles(bed)).resolves.toEqual([
          "Short title",
          prompt,
          "Short title",
        ]);
      });
      expect(bed.claudeCode.asked).toHaveLength(2);
      await expect(
        bed.module.get(FlowService).taskRuns([SECOND]),
      ).resolves.toHaveLength(runs);
    },
  );
});
