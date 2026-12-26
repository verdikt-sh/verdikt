import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { fakeMcpOf } from "@repo/core/test-utils/mcp-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BILLING = "/code/billing";
const PERSONAL_FLOWS = `${FAKE_HOME}/.verdikt/flows`;
const READ = "steps:\n  - skill: tidy\n    mcp: [notes]\n";
const NOTES = "servers:\n  notes:\n    url: https://notes.example\n";
const NO_NOTES =
  "Line 2: step 1 gives the agent the MCP server notes, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares. Add it to .verdikt/mcp.yaml.";

describe("whether a personal flow is ready in each repo", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    await bed.addRepo({ root: BILLING, userName: "Ada" });
    bed.skillDisk.put(`${FAKE_HOME}/.claude/skills`, [
      { folder: "tidy", text: "" },
    ]);
    bed.flowDisk.put(PERSONAL_FLOWS, [{ name: "read", text: READ }]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function declareIn(root: string): Promise<void> {
    await fakeMcpOf(bed.module).disk.write(
      { root, path: ".verdikt/mcp.yaml" },
      NOTES,
    );
  }

  async function personal(name: string) {
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());
    return groups
      .find(({ kind }) => kind === "personal")
      ?.flows.find((flow) => flow.name === name);
  }

  function detail(name: string) {
    return bed.queries.execute(
      new GetFlowQuery({
        id: `personal::${name}`,
        from: "base",
        startRef: null,
        taskId: null,
      }),
    );
  }

  it("names the repos that do not declare the MCP server a step needs, in the list and on the page of the flow", async () => {
    await declareIn(FLOW_BED_ROOT);

    const notReadyIn = [
      { repo: "billing", repoPath: BILLING, problem: NO_NOTES },
    ];

    await expect(personal("read")).resolves.toMatchObject({
      launchable: true,
      problem: null,
      notReadyIn,
    });
    await expect(detail("read")).resolves.toMatchObject({
      problem: null,
      notReadyIn,
    });
  });

  it("is a flow problem once no repo declares it", async () => {
    await expect(personal("read")).resolves.toMatchObject({
      launchable: false,
      problem: NO_NOTES,
      notReadyIn: [],
    });
    await expect(detail("read")).resolves.toMatchObject({
      problem: NO_NOTES,
      notReadyIn: [],
    });
  });

  it("is ready everywhere when the user's own file declares it", async () => {
    await declareIn(FAKE_HOME);

    await expect(personal("read")).resolves.toMatchObject({
      launchable: true,
      problem: null,
      notReadyIn: [],
    });
  });

  it("cannot start when each repo lacks another server it needs", async () => {
    bed.flowDisk.put(PERSONAL_FLOWS, [
      {
        name: "read",
        text: "steps:\n  - skill: tidy\n    mcp: [notes, jira]\n",
      },
    ]);
    await declareIn(FLOW_BED_ROOT);
    await fakeMcpOf(bed.module).disk.write(
      { root: BILLING, path: ".verdikt/mcp.yaml" },
      "servers:\n  jira:\n    url: https://jira.example\n",
    );

    await expect(personal("read")).resolves.toMatchObject({
      launchable: false,
      notReadyIn: [],
    });
  });

  it("follows a flow it calls, and a skill only one repo has", async () => {
    bed.flowDisk.put(PERSONAL_FLOWS, [
      { name: "read", text: READ },
      { name: "all", text: "steps:\n  - flow: /read\n" },
      { name: "check", text: "steps:\n  - skill: research\n" },
    ]);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);
    await declareIn(FLOW_BED_ROOT);

    await expect(personal("all")).resolves.toMatchObject({
      problem: null,
      notReadyIn: [{ repo: "billing" }],
    });
    await expect(personal("check")).resolves.toMatchObject({
      problem: null,
      notReadyIn: [
        {
          repo: "billing",
          problem:
            "Line 2: step 1 calls /research, a skill this repo does not have.",
        },
      ],
    });
  });

  it("reads the user's flow files once, however many repos are connected", async () => {
    await bed.addRepo({ root: "/code/api", userName: "Ada" });
    const files = vi.spyOn(bed.flowDisk, "files");

    await personal("read");

    expect(
      files.mock.calls.filter(([folder]) => folder === PERSONAL_FLOWS),
    ).toHaveLength(1);
  });
});
