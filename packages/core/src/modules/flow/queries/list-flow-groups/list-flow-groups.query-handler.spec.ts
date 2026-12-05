import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  PLUGIN_CLONE,
  PLUGIN_ORGANISATION,
} from "@repo/core/test-utils/organisation-plugin-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const OTHER_ROOT = "/code/billing";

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

  it("gives a group per registered repo that has flows, then Personal, and hides the empty ones, a project flow calling no personal skill", async () => {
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
    expect(groups[1]?.flows).toEqual([
      {
        id: `project:${FLOW_BED_ROOT}:ship`,
        token: "/ship",
        name: "ship",
        description: "Ship it",
        level: "project",
        repoPath: FLOW_BED_ROOT,
        stepCount: 2,
        chain: ["research", "open-pr"],
        launchable: false,
        problem: "Step 2 calls /open-pr, a skill this repo does not have.",
      },
    ]);
    expect(groups[0]?.flows[0]).toMatchObject({
      name: "bill",
      launchable: false,
      problem: "Step 1 calls /research, a skill this repo does not have.",
    });
    expect(groups[2]?.flows[0]).toMatchObject({
      id: "personal::rpi",
      chain: ["implement", "bash"],
      launchable: false,
      problem: 'Step 2 has an unknown type, "bash".',
    });
  });

  it("gives no group when no flow is anywhere", async () => {
    await expect(
      bed.queries.execute(new ListFlowGroupsQuery()),
    ).resolves.toEqual({ groups: [] });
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
        chain: ["northwind:review"],
        launchable: true,
        problem: null,
      },
    ]);
    expect(groups[1]?.flows[0]).toMatchObject({
      name: "rpi",
      launchable: true,
    });
  });

  it("hides the Organisation group while the plugin is not cloned", async () => {
    bed = await bootFlows();
    seed();

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(groups.map(({ kind }) => kind)).toEqual(["personal"]);
  });
});
