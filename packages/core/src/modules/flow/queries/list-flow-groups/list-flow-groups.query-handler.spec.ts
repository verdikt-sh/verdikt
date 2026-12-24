import { CreateFlowFileCommand } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.command";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import {
  bootFlows,
  createFlowTask,
  disconnectBedRepo,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  PLUGIN_CLONE,
  PLUGIN_ORGANISATION,
} from "@repo/core/test-utils/organisation-plugin-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OTHER_ROOT = "/code/billing";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

describe("ListFlowGroupsQuery", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    await bed.addRepo({ root: OTHER_ROOT, userName: "Ada" });
    await bed.addRepo({ root: "/code/empty", userName: "Ada" });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
    ]);
    bed.skillDisk.put(`${FAKE_HOME}/.claude/skills`, [
      { folder: "open-pr", text: "" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("gives a group per connected repo, even without a flow, then Personal, a project flow calling no personal skill", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship",
        text: "description: Ship it\nsteps:\n  - skill: research\n  - skill: open-pr\n",
      },
    ]);
    bed.flowDisk.put(`${OTHER_ROOT}/.verdikt/flows`, [
      { name: "bill", text: "steps:\n  - skill: research\n" },
    ]);
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "rpi", text: "steps:\n  - skill: implement\n  - bash: ls\n" },
    ]);

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(
      groups.map(({ kind, label, path, repoPath }) => ({
        kind,
        label,
        path,
        repoPath,
      })),
    ).toEqual([
      {
        kind: "project",
        label: "billing",
        path: ".verdikt/flows/",
        repoPath: OTHER_ROOT,
      },
      {
        kind: "project",
        label: "empty",
        path: ".verdikt/flows/",
        repoPath: "/code/empty",
      },
      {
        kind: "project",
        label: "platform",
        path: ".verdikt/flows/",
        repoPath: FLOW_BED_ROOT,
      },
      {
        kind: "personal",
        label: "Personal",
        path: "~/.verdikt/flows/",
        repoPath: null,
      },
    ]);
    expect(groups[2]?.flows).toEqual([
      {
        id: `project:${FLOW_BED_ROOT}:ship`,
        token: "/ship",
        name: "ship",
        description: "Ship it",
        level: "project",
        repoPath: FLOW_BED_ROOT,
        stepCount: 2,
        inputCount: 0,
        chain: ["research", "open-pr"],
        extension: ".yaml",
        launchable: false,
        problem:
          "Line 4: step 2 calls /open-pr, a skill this repo does not have.",
        local: null,
        isNew: false,
      },
    ]);
    expect(groups[0]?.flows[0]).toMatchObject({
      name: "bill",
      launchable: false,
      problem:
        "Line 2: step 1 calls /research, a skill this repo does not have.",
    });
    expect(groups[3]?.flows[0]).toMatchObject({
      id: "personal::rpi",
      chain: ["implement", "bash"],
      launchable: false,
      problem: 'Line 3: step 2 has an unknown type, "bash".',
    });
  });

  it("lists a flow of a .yml file with its extension, and each flow that is not launchable with its flow problem and, for a problem of its file, no chain", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship",
        text: "steps:\n  - skill: research\n",
        extension: ".yml",
      },
      { name: "review", text: "steps: []\n" },
      { name: "review", text: "steps: []\n", extension: ".yml" },
      { name: "my flow", text: "steps:\n  - skill: research\n" },
      { name: "typo", text: "effort: high\nstpes:\n  - skill: research\n" },
    ]);

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(
      groups
        .find((group) => group.repoPath === FLOW_BED_ROOT)
        ?.flows.map(({ name, extension, chain, problem }) => ({
          name,
          extension,
          chain,
          problem,
        })),
    ).toEqual([
      {
        name: "my flow",
        extension: ".yaml",
        chain: [],
        problem:
          "The name has a space and cannot be typed after /. Rename the file, for instance my-flow.yaml.",
      },
      {
        name: "review",
        extension: ".yaml",
        chain: [],
        problem: "Both review.yaml and review.yml exist. Keep one.",
      },
      { name: "ship", extension: ".yml", chain: ["research"], problem: null },
      {
        name: "typo",
        extension: ".yaml",
        chain: [],
        problem: "Line 2: unknown key stpes. Did you mean steps?",
      },
    ]);
  });

  it("lists a flow whose flow: step calls a flow nobody wrote with that problem, and a personal flow calling a project flow of its repo without one", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "final", text: "steps:\n  - skill: research\n" },
      { name: "ship", text: "steps:\n  - flow: /final\n" },
    ]);
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "broken", text: "steps:\n  - flow: /missing\n" },
      { name: "deploy", text: "steps:\n  - flow: /final\n" },
    ]);

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(
      groups.flatMap(({ flows }) =>
        flows.map(({ name, problem }) => ({ name, problem })),
      ),
    ).toEqual([
      { name: "final", problem: null },
      { name: "ship", problem: null },
      {
        name: "broken",
        problem:
          "Line 2: step 1 runs /missing, a flow this repo does not have.",
      },
      { name: "deploy", problem: null },
    ]);
  });

  it("counts the inputs a flow asks at launch, and none for a flow whose file has a problem", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship",
        text: [
          "version: 2",
          "inputs:",
          "  goal: { type: prompt, required: true }",
          "  issue: { type: [url, text] }",
          "  base: { type: branch, default: main }",
          "steps:",
          "  - skill: research",
          "",
        ].join("\n"),
      },
      { name: "plain", text: "steps:\n  - skill: research\n" },
      { name: "typo", text: "stpes:\n  - skill: research\n" },
    ]);

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(
      groups
        .find((group) => group.repoPath === FLOW_BED_ROOT)
        ?.flows.map(({ name, inputCount }) => ({ name, inputCount })),
    ).toEqual([
      { name: "plain", inputCount: 0 },
      { name: "ship", inputCount: 3 },
      { name: "typo", inputCount: 0 },
    ]);
  });

  it("gives only the empty groups of the connected repos when no flow is anywhere", async () => {
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(groups.map(({ label, flows }) => ({ label, flows }))).toEqual([
      { label: "billing", flows: [] },
      { label: "empty", flows: [] },
      { label: "platform", flows: [] },
    ]);
  });

  it("drops the group of a repo once it is disconnected", async () => {
    await disconnectBedRepo(bed);

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(groups.map(({ label }) => label)).toEqual(["billing", "empty"]);
  });
});

describe("ListFlowGroupsQuery with the organisation plugin", () => {
  let bed: FlowBed;

  afterEach(async () => {
    await bed.module.close();
  });

  function seed(): void {
    bed.skillDisk.put(`${PLUGIN_CLONE}/skills`, [
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${PLUGIN_CLONE}/flows`, [
      { name: "ship", text: "steps:\n  - skill: northwind:review\n" },
    ]);
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "rpi", text: "steps:\n  - skill: northwind:review\n" },
    ]);
  }

  it("puts the Organisation group first, named after the organisation and its repository", async () => {
    bed = await bootFlows({ plugin: { namespace: "northwind" } });
    seed();

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(
      groups.map(({ kind, label, path, repoPath }) => ({
        kind,
        label,
        path,
        repoPath,
      })),
    ).toEqual([
      {
        kind: "organisation",
        label: PLUGIN_ORGANISATION,
        path: "northwind/agent-skills",
        repoPath: null,
      },
      {
        kind: "project",
        label: "platform",
        path: ".verdikt/flows/",
        repoPath: FLOW_BED_ROOT,
      },
      {
        kind: "personal",
        label: "Personal",
        path: "~/.verdikt/flows/",
        repoPath: null,
      },
    ]);
    expect(groups[0]?.flows).toEqual([
      {
        id: "organisation::northwind:ship",
        token: "/northwind:ship",
        name: "northwind:ship",
        description: null,
        level: "organisation",
        repoPath: null,
        stepCount: 1,
        inputCount: 0,
        chain: ["northwind:review"],
        extension: ".yaml",
        launchable: true,
        problem: null,
        local: null,
        isNew: false,
      },
    ]);
    expect(groups[2]?.flows[0]).toMatchObject({
      name: "rpi",
      launchable: true,
    });
  });

  it("hides the Organisation group while the plugin is not cloned", async () => {
    bed = await bootFlows();
    seed();

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(groups.map(({ kind }) => kind)).toEqual(["project", "personal"]);
  });
});

describe("a flow made in Verdikt", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function isNew(): Promise<boolean | undefined> {
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());
    return groups.find(({ kind }) => kind === "personal")?.flows[0]?.isNew;
  }

  it("is new from its creation until its first launch", async () => {
    await bed.commands.execute(
      new CreateFlowFileCommand({
        repoId: bed.repoId,
        level: "personal",
        name: "triage",
      }),
    );
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "triage", text: "steps:\n  - skill: open-pr\n" },
    ]);
    bed.skillDisk.put(`${FAKE_HOME}/.claude/skills`, [
      { folder: "open-pr", text: "" },
    ]);

    await expect(isNew()).resolves.toBe(true);

    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/triage",
      session: firstSessionOf(TASK_ID),
    });

    await vi.waitFor(async () => {
      await expect(isNew()).resolves.toBe(false);
    });
  });
});
