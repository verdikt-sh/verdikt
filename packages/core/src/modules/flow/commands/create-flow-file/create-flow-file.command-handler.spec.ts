import { CreateFlowFileCommand } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.command";
import {
  FlowNameRefusedException,
  FlowNameTakenException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { fakeOpenInOf } from "@repo/core/test-utils/open-in-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PERSONAL_FLOWS = `${FAKE_HOME}/.verdikt/flows`;
const PROJECT_FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;

describe("CreateFlowFileCommand", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "ship", text: "steps:\n  - skill: research\n" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function create(level: "project" | "personal", name: string) {
    return bed.commands.execute(
      new CreateFlowFileCommand({ repoId: bed.repoId, level, name }),
    );
  }

  async function newNames(): Promise<string[]> {
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());
    return groups.flatMap(({ flows }) =>
      flows.filter(({ isNew }) => isNew).map(({ name }) => name),
    );
  }

  it("writes an empty personal flow file, opens it in the editor and keeps it as a new flow", async () => {
    await expect(create("personal", "triage")).resolves.toEqual({
      id: "personal::triage",
      opened: expect.objectContaining({ name: "Finder" }),
    });

    await expect(
      bed.flowDisk.readScript({
        place: FAKE_HOME,
        path: ".verdikt/flows/triage.yaml",
      }),
    ).resolves.toEqual({ kind: "file", bytes: new Uint8Array() });
    expect(fakeOpenInOf(bed.module).launcher.plans[0]?.args).toEqual([
      `${PERSONAL_FLOWS}/triage.yaml`,
    ]);
    await expect(newNames()).resolves.toEqual(["triage"]);
  });

  it("writes an empty personal flow file with no repository", async () => {
    await expect(
      bed.commands.execute(
        new CreateFlowFileCommand({
          repoId: null,
          level: "personal",
          name: "triage",
        }),
      ),
    ).resolves.toMatchObject({ id: "personal::triage" });
  });

  it("writes an empty project flow file in the repo's flows folder", async () => {
    await expect(create("project", "release")).resolves.toMatchObject({
      id: `project:${FLOW_BED_ROOT}:release`,
    });

    expect(fakeOpenInOf(bed.module).launcher.plans[0]?.args).toEqual([
      `${PROJECT_FLOWS}/release.yaml`,
    ]);
  });

  it("refuses a name a flow file cannot carry, and writes nothing", async () => {
    await expect(create("personal", "../escape")).rejects.toThrow(
      FlowNameRefusedException,
    );
    await expect(create("personal", "two words")).rejects.toThrow(
      FlowNameRefusedException,
    );
    await expect(bed.flowDisk.files(PERSONAL_FLOWS)).resolves.toEqual([]);
    expect(fakeOpenInOf(bed.module).launcher.plans).toEqual([]);
  });

  it("refuses the name of a flow already in that folder, whatever its case, and keeps its file", async () => {
    for (const name of ["ship", "Ship"]) {
      await expect(create("project", name)).rejects.toThrow(
        FlowNameTakenException,
      );
    }
    await expect(bed.flowDisk.files(PROJECT_FLOWS)).resolves.toEqual([
      expect.objectContaining({ name: "ship", problem: null }),
    ]);
    await expect(newNames()).resolves.toEqual([]);
  });
});
