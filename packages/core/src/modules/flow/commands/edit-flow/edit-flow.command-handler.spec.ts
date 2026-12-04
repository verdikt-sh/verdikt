import { CreateFlowCommand } from "@repo/core/modules/flow/commands/create-flow/create-flow.command";
import { EditFlowCommand } from "@repo/core/modules/flow/commands/edit-flow/edit-flow.command";
import { FlowNameTakenException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FlowEdit } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { PLUGIN_CLONE } from "@repo/core/test-utils/organisation-plugin-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PROJECT_FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const PERSONAL_FLOWS = `${FAKE_HOME}/.verdikt/flows`;
const SHIP_ID = `project:${FLOW_BED_ROOT}:ship`;

const SHIP = `# how we ship
description: Ship it
model: opus
steps:
  - skill: research
    then: goes-on
  - skill: implement
    model: sonnet
    effort: medium
`;

describe("EditFlowCommand", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      {
        folder: "research",
        text: "---\ndescription: Map how the code works today.\n---\n",
      },
      { folder: "implement", text: "" },
      { folder: "open-pr", text: "" },
    ]);
    bed.skillDisk.put(`${FAKE_HOME}/.claude/skills`, [
      { folder: "polish", text: "" },
    ]);
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "ship", text: SHIP }]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function edit(id: string, change: FlowEdit) {
    return bed.commands.execute(new EditFlowCommand({ id, edit: change }));
  }

  it("gives the detail of a flow: defaults, steps with their skill's description, and the skills it may call", async () => {
    await expect(
      bed.queries.execute(new GetFlowQuery({ id: SHIP_ID })),
    ).resolves.toEqual({
      id: SHIP_ID,
      token: "/ship",
      name: "ship",
      description: "Ship it",
      level: "project",
      repoPath: FLOW_BED_ROOT,
      stepCount: 2,
      launchable: true,
      problem: null,
      editable: true,
      editUrl: null,
      label: "platform",
      path: ".verdikt/flows/ship.yaml",
      defaults: { model: "opus", effort: null, permissions: null },
      steps: [
        {
          skill: "research",
          description: "Map how the code works today.",
          transition: "goes-on",
          model: null,
          effort: null,
          problem: null,
        },
        {
          skill: "implement",
          description: null,
          transition: "waits",
          model: "sonnet",
          effort: "medium",
          problem: null,
        },
      ],
      allowedSkills: [
        { name: "implement", description: null },
        { name: "open-pr", description: null },
        { name: "research", description: "Map how the code works today." },
      ],
    });
  });

  it("gives no detail for an id no flow has", async () => {
    await expect(
      bed.queries.execute(new GetFlowQuery({ id: "project:/nowhere:ship" })),
    ).resolves.toBeNull();
    await expect(
      bed.queries.execute(new GetFlowQuery({ id: "odd" })),
    ).resolves.toBeNull();
  });

  it("renames a flow by renaming its file, and gives its new id", async () => {
    const renamed = await edit(SHIP_ID, { kind: "rename", name: "/release" });

    expect(renamed.id).toBe(`project:${FLOW_BED_ROOT}:release`);
    expect(renamed.token).toBe("/release");
    expect(bed.flowDisk.textOf(PROJECT_FLOWS, "release")).toBe(SHIP);
    expect(bed.flowDisk.textOf(PROJECT_FLOWS, "ship")).toBeNull();
  });

  it("refuses a name another flow of its folder has, and a name that is not a file name", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "ship", text: SHIP },
      { name: "release", text: "" },
    ]);

    await expect(
      edit(SHIP_ID, { kind: "rename", name: "release" }),
    ).rejects.toThrow(FlowNameTakenException);
    await expect(
      edit(SHIP_ID, { kind: "rename", name: "../escape" }),
    ).rejects.toThrow(/a flow name holds/u);
  });

  it("writes the description and the defaults", async () => {
    await edit(SHIP_ID, { kind: "describe", description: "Ship faster" });
    const edited = await edit(SHIP_ID, {
      kind: "setDefaults",
      defaults: { model: null, permissions: "auto" },
    });

    expect(edited.description).toBe("Ship faster");
    expect(edited.defaults).toEqual({
      model: null,
      effort: null,
      permissions: "auto",
    });
  });

  it("leaves a default the edit does not name as it was", async () => {
    const edited = await edit(SHIP_ID, {
      kind: "setDefaults",
      defaults: { model: undefined, effort: "high" },
    });

    expect(edited.defaults).toEqual({
      model: "opus",
      effort: "high",
      permissions: null,
    });
  });

  it("adds a step the flow may call, sets its own model and effort, and its transition", async () => {
    await edit(SHIP_ID, { kind: "addStep", skill: "open-pr" });
    await edit(SHIP_ID, {
      kind: "setStep",
      index: 2,
      model: "haiku",
      effort: "low",
    });
    const edited = await edit(SHIP_ID, {
      kind: "setTransition",
      index: 1,
      transition: "goes-on",
    });

    expect(
      edited.steps.map(({ skill, transition, model, effort }) => ({
        skill,
        transition,
        model,
        effort,
      })),
    ).toEqual([
      { skill: "research", transition: "goes-on", model: null, effort: null },
      {
        skill: "implement",
        transition: "goes-on",
        model: "sonnet",
        effort: "medium",
      },
      { skill: "open-pr", transition: "waits", model: "haiku", effort: "low" },
    ]);
  });

  it("refuses a skill outside the flow's level: another repo's, or a personal one", async () => {
    await bed.addRepo({ root: "/code/billing", userName: "Ada" });
    bed.skillDisk.put("/code/billing/.claude/skills", [
      { folder: "invoice", text: "" },
    ]);

    await expect(
      edit(SHIP_ID, { kind: "addStep", skill: "invoice" }),
    ).rejects.toThrow(/cannot call this skill/u);
    await expect(
      edit(SHIP_ID, { kind: "addStep", skill: "polish" }),
    ).rejects.toThrow(/cannot call this skill/u);
  });

  it("refuses a step that is not there", async () => {
    await expect(
      edit(SHIP_ID, { kind: "removeStep", index: 2 }),
    ).rejects.toThrow(/no step at this place/u);
  });

  it("removes the last step and leaves an empty flow that is still valid", async () => {
    await edit(SHIP_ID, { kind: "removeStep", index: 1 });
    const edited = await edit(SHIP_ID, { kind: "removeStep", index: 0 });

    expect(edited.steps).toEqual([]);
    expect(edited.problem).toBe("The flow has no step.");
    expect(bed.flowDisk.textOf(PROJECT_FLOWS, "ship")).toContain(
      "# how we ship",
    );
  });

  it("creates a personal new-flow, then new-flow-2, and tells who watches the catalog", async () => {
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchCatalog({ signal: stop.signal });
    const first = changes.next();

    const created = await bed.commands.execute(new CreateFlowCommand());
    const again = await bed.commands.execute(new CreateFlowCommand());

    expect(created).toEqual({ id: "personal::new-flow" });
    expect(again).toEqual({ id: "personal::new-flow-2" });
    await expect(first).resolves.toEqual({ done: false, value: {} });
    await expect(
      bed.queries.execute(new GetFlowQuery({ id: created.id })),
    ).resolves.toMatchObject({
      label: "Personal",
      path: "~/.verdikt/flows/new-flow.yaml",
      steps: [],
    });
    expect(bed.flowDisk.textOf(PERSONAL_FLOWS, "new-flow")).toBe("steps:\n");
    stop.abort();
    await changes.return({});
  });
});

describe("EditFlowCommand on an organisation flow", () => {
  const ORGANISATION_ID = "organisation::northwind:ship";
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows({ plugin: { namespace: "northwind" } });
    bed.skillDisk.put(`${PLUGIN_CLONE}/skills`, [
      { folder: "review", text: "---\ndescription: Review a change.\n---\n" },
    ]);
    bed.flowDisk.put(`${PLUGIN_CLONE}/flows`, [
      { name: "ship", text: "steps:\n  - skill: northwind:review\n" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("gives a read-only detail that links to the file on GitHub", async () => {
    await expect(
      bed.queries.execute(new GetFlowQuery({ id: ORGANISATION_ID })),
    ).resolves.toMatchObject({
      name: "northwind:ship",
      level: "organisation",
      editable: false,
      editUrl:
        "https://github.com/northwind/agent-skills/blob/HEAD/flows/ship.yaml",
      label: "northwind/agent-skills",
      path: "flows/ship.yaml",
      steps: [
        expect.objectContaining({
          skill: "northwind:review",
          description: "Review a change.",
          problem: null,
        }),
      ],
      allowedSkills: [
        { name: "northwind:review", description: "Review a change." },
      ],
    });
  });

  it("refuses to edit it", async () => {
    await expect(
      bed.commands.execute(
        new EditFlowCommand({
          id: ORGANISATION_ID,
          edit: { kind: "describe", description: "Ship faster" },
        }),
      ),
    ).rejects.toThrow("an organisation flow is edited on GitHub");
    expect(bed.flowDisk.textOf(`${PLUGIN_CLONE}/flows`, "ship")).toBe(
      "steps:\n  - skill: northwind:review\n",
    );
  });
});
