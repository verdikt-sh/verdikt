import { ListToolUsesQuery } from "@repo/core/modules/flow/queries/list-tool-uses/list-tool-uses.query";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOOL = "print(1)\n";
const OTHER_ROOT = "/code/billing";

function running(...tools: string[]): string {
  return ["steps:", ...tools.map((tool) => `  - tool: ${tool}`), ""].join("\n");
}

function allowing(tools: string): string {
  return `steps:\n  - skill: review\n    tools: [${tools}]\n`;
}

describe("ListToolUsesQuery", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    for (const path of ["clients/find.py", "clients/add.py", "stats.py"]) {
      bed.toolDisk.put(`${FLOW_BED_ROOT}/.verdikt/tools/${path}`, TOOL);
    }
    bed.toolDisk.put(`${FAKE_HOME}/.verdikt/tools/mine.py`, TOOL);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function put(root: string, flows: Readonly<Record<string, string>>): void {
    bed.flowDisk.put(
      `${root}/.verdikt/flows`,
      Object.entries(flows).map(([name, text]) => ({ name, text })),
    );
  }

  async function uses() {
    const listed = await bed.queries.execute(new ListToolUsesQuery());
    return listed.uses.toSorted((a, b) => a.name.localeCompare(b.name));
  }

  it("names, for each tool, the flows that run it and those that let a skill step use it, by its name or its folder", async () => {
    put(FLOW_BED_ROOT, {
      ship: running("clients/find", "clients/find", "mine"),
      audit: running("clients/find"),
      review: allowing("clients, stats"),
    });

    await expect(uses()).resolves.toEqual([
      {
        repoId: bed.repoId,
        name: "clients/add",
        usedBy: [],
        allowedIn: ["review"],
      },
      {
        repoId: bed.repoId,
        name: "clients/find",
        usedBy: ["audit", "ship"],
        allowedIn: ["review"],
      },
      { repoId: null, name: "mine", usedBy: ["ship"], allowedIn: [] },
      {
        repoId: bed.repoId,
        name: "stats",
        usedBy: [],
        allowedIn: ["review"],
      },
    ]);
  });

  it("does not take a tool for a folder of tools, nor a name no tool has", async () => {
    put(FLOW_BED_ROOT, { ship: running("clients", "gone") });

    await expect(uses()).resolves.toEqual([]);
  });

  it("counts a personal flow for the tool of each repo it may run in", async () => {
    const other = await bed.addRepo({ root: OTHER_ROOT });
    bed.toolDisk.put(`${OTHER_ROOT}/.verdikt/tools/stats.py`, TOOL);
    put(FAKE_HOME, { report: running("stats") });

    const found = await uses();

    expect(new Set(found.map(({ repoId }) => repoId))).toEqual(
      new Set([bed.repoId, other.id]),
    );
    expect(found.every(({ usedBy }) => usedBy[0] === "report")).toBe(true);
  });

  it("reads the tools of a repo as often for many flows as for one", async () => {
    const read = vi.spyOn(bed.module.get(ToolService), "projectAt");
    put(FLOW_BED_ROOT, { one: running("stats") });
    await uses();
    const forOne = read.mock.calls.length;

    read.mockClear();
    put(FLOW_BED_ROOT, {
      one: running("stats"),
      two: running("stats", "clients/find"),
      three: allowing("clients"),
    });
    await uses();

    expect(read).toHaveBeenCalledTimes(forOne);
  });
});
