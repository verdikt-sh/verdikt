import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const TOOLS = ".verdikt/tools";
const NAMES = ["add", "find", "list"];

function flowOf(name: string): string {
  return `version: 2\nsteps:\n  - tool: clients/${name}\n`;
}

describe("the flows of a repo that run tools", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT,
      tree: Object.fromEntries([
        [`${TOOLS}/clients/_api.py`, "KEY = 1\n"],
        ...NAMES.flatMap((name) => [
          [`.verdikt/flows/${name}.yaml`, flowOf(name)],
          [`${TOOLS}/clients/${name}.py`, `print("${name}")\n`],
        ]),
      ]),
    });
    bed.flowDisk.put(
      `${FLOW_BED_ROOT}/.verdikt/flows`,
      NAMES.map((name) => ({ name, text: flowOf(name) })),
    );
    here("_api", "KEY = 1\n");
    for (const name of NAMES) {
      here(name, `print("${name}")\n`);
    }
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function here(name: string, content: string): void {
    const path = `${TOOLS}/clients/${name}.py`;
    bed.toolDisk.put(`${FLOW_BED_ROOT}/${path}`, content);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { [path]: content });
  }

  async function changed() {
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());
    return groups.flatMap(({ flows }) =>
      flows.filter(({ local }) => local !== null).map(({ name }) => name),
    );
  }

  it("reads no tool one by one when the folder has those of the commit", async () => {
    const reads = vi.spyOn(
      bed.module.get(RepoService, { strict: false }),
      "baseFile",
    );

    await expect(changed()).resolves.toEqual([]);

    expect(
      reads.mock.calls.filter(([{ path }]) => path.startsWith(TOOLS)),
    ).toEqual([]);
  });

  it("has a local copy of the flow whose tool changed, was added a helper or is gone", async () => {
    here("find", "print(2)\n");
    await expect(changed()).resolves.toEqual(["find"]);

    here("find", 'print("find")\n');
    await expect(changed()).resolves.toEqual([]);

    here("_api", "KEY = 2\n");
    await expect(changed()).resolves.toEqual(NAMES);

    here("_api", "KEY = 1\n");
    bed.toolDisk.delete(`${FLOW_BED_ROOT}/${TOOLS}/clients/list.py`);
    await bed.flowDisk.removeFile({
      place: FLOW_BED_ROOT,
      path: `${TOOLS}/clients/list.py`,
    });
    await expect(changed()).resolves.toEqual(["list"]);
  });

  it("has a local copy of the flow whose tool got a second file of its name", async () => {
    const path = `${TOOLS}/clients/find.sh`;
    bed.toolDisk.put(`${FLOW_BED_ROOT}/${path}`, "echo 1\n");
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { [path]: "echo 1\n" });

    await expect(changed()).resolves.toEqual(["find"]);
  });

  it("has a local copy of the flow whose tool is new in the project, even the same as a personal one", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT.replace("abc", "def"),
      tree: { ".verdikt/flows/find.yaml": flowOf("find") },
    });
    bed.toolDisk.put(`${FAKE_HOME}/${TOOLS}/clients/_api.py`, "KEY = 1\n");
    bed.toolDisk.put(
      `${FAKE_HOME}/${TOOLS}/clients/find.py`,
      'print("find")\n',
    );

    await expect(changed()).resolves.toContain("find");
  });
});
