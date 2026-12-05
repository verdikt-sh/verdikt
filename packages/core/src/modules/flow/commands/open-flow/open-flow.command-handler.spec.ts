import { OpenFlowCommand } from "@repo/core/modules/flow/commands/open-flow/open-flow.command";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  fakeOpenInOf,
  saveOpenInList,
} from "@repo/core/test-utils/open-in-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PERSONAL_FLOWS = `${FAKE_HOME}/.verdikt/flows`;
const NVIM = {
  id: "8b0f6e8e-1d1a-4c51-9f6e-2b1d8a1f0c11",
  kind: "command" as const,
  name: "nvim",
  command: "nvim {path}",
};

describe("OpenFlowCommand", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.flowDisk.put(PERSONAL_FLOWS, [
      { name: "solo", text: "steps:\n  - skill: deploy\n" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: "steps:\n  - skill: research\n" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function open(id: string) {
    return bed.commands.execute(new OpenFlowCommand({ id }));
  }

  it("opens the file of a personal flow in the default editor, from the folder of the file", async () => {
    await saveOpenInList(bed.module, [NVIM]);

    await expect(open("personal::solo")).resolves.toEqual({
      name: "nvim",
      shown: "nvim ~/.verdikt/flows/solo.yaml",
    });
    expect(fakeOpenInOf(bed.module).launcher.plans).toEqual([
      expect.objectContaining({
        program: "shell",
        cwd: PERSONAL_FLOWS,
        env: { VERDIKT_OPEN_PATH: `${PERSONAL_FLOWS}/solo.yaml` },
      }),
    ]);
  });

  it("opens the file of a project flow with Finder when the list has no visible editor", async () => {
    await expect(open(`project:${FLOW_BED_ROOT}:ship`)).resolves.toMatchObject({
      name: "Finder",
    });
    expect(fakeOpenInOf(bed.module).launcher.plans[0]?.args).toEqual([
      `${FLOW_BED_ROOT}/.verdikt/flows/ship.yaml`,
    ]);
  });

  it("refuses a flow the catalog does not know, and opens nothing", async () => {
    await expect(open("personal::gone")).rejects.toThrow(FlowNotFoundException);
    await expect(open("../../etc/hosts")).rejects.toThrow(
      FlowNotFoundException,
    );
    expect(fakeOpenInOf(bed.module).launcher.plans).toEqual([]);
  });
});
