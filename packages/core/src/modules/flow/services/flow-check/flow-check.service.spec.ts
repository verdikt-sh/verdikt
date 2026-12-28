import { NOT_WRITING_A_FLOW } from "@repo/core/modules/flow/services/flow-check/flow-check.service";
import {
  askFlowCheckFrom,
  bootFlows,
  changeFlow,
  FAKE_HOME,
  FLOW_BED_ROOT,
  flowConversationsOf,
  type FlowBed,
  writeNewFlow,
} from "@repo/core/test-utils/flow-testing";
import { fakeMcpOf } from "@repo/core/test-utils/mcp-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const GOOD = "steps:\n  - run: ./scripts/build.sh\n";

function servers(name: string): string {
  return `servers:\n  ${name}:\n    url: https://${name}.example\n`;
}

describe("FlowCheckService", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: "abc1234def5678abc1234def5678abc1234def56",
      tree: { ".verdikt/flows/build.yaml": GOOD, "scripts/build.sh": "build" },
    });
    bed.flowDisk.put(FLOWS, [{ name: "build", text: GOOD }]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/build.sh": "build" });
    await changeFlow(bed, {
      id: TASK_ID,
      flowId: `project:${FLOW_BED_ROOT}:build`,
      request: "Lint first",
      session: firstSessionOf(TASK_ID),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function check(
    name: string,
    { taskId = TASK_ID, sessionId = firstSessionOf(taskId).id } = {},
  ) {
    return askFlowCheckFrom(bed, { taskId, sessionId, name });
  }

  it("passes a flow the session may launch, named with or without its slash", async () => {
    await expect(check("build")).resolves.toEqual({
      checked: true,
      passed: true,
      text: "/build passes the check: it can be launched.",
    });
    await expect(check("/build")).resolves.toMatchObject({ passed: true });
  });

  it("names the problem of the file as it is in the checkout, with its line", async () => {
    bed.flowDisk.put(FLOWS, [
      {
        name: "build",
        text: "version: 2\nstpes:\n  - run: ./scripts/build.sh\n",
      },
    ]);

    await expect(check("build")).resolves.toEqual({
      checked: true,
      passed: false,
      text: [
        "/build cannot be launched: Unknown key `stpes`. Did you mean `steps`?",
        ".verdikt/flows/build.yaml, line 2",
        "  1 | version: 2",
        "> 2 | stpes:",
        "  3 |   - run: ./scripts/build.sh",
        "This is the first problem found. Fix it, then check the flow again.",
      ].join("\n"),
    });
  });

  it("judges a personal flow in each repo apart, and names the repos it is not ready in", async () => {
    const personalTask = "0190a3c2-7b1e-7c00-8000-000000000002";
    await bed.addRepo({ root: "/code/billing", userName: "Ada" });
    bed.skillDisk.put(`${FAKE_HOME}/.claude/skills`, [
      { folder: "tidy", text: "" },
    ]);
    const write = (mcp: string) => {
      bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
        { name: "read", text: `steps:\n  - skill: tidy\n    mcp: [${mcp}]\n` },
      ]);
    };
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: "abc1234def5678abc1234def5678abc1234def57",
      tree: { ".verdikt/mcp.yaml": servers("notes") },
    });
    await fakeMcpOf(bed.module).disk.write(
      { root: "/code/billing", path: ".verdikt/mcp.yaml" },
      servers("jira"),
    );
    write("notes");
    await changeFlow(bed, {
      id: personalTask,
      flowId: "personal::read",
      request: "Read more",
      session: firstSessionOf(personalTask),
    });

    const inOne = await check("read", { taskId: personalTask });
    write("notes, jira");
    const inNone = await check("read", { taskId: personalTask });

    expect(inOne).toEqual({
      checked: true,
      passed: true,
      text: [
        "/read passes the check, but is not ready in every repo:",
        "billing: Line 2: step 1 gives the agent the MCP server notes, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares. Add it to .verdikt/mcp.yaml.",
      ].join("\n"),
    });
    expect(inNone).toMatchObject({
      passed: false,
      text: expect.stringContaining("/read cannot be launched: "),
    });
  });

  it("names a script the flow runs and nobody wrote", async () => {
    bed.flowDisk.put(FLOWS, [
      { name: "build", text: "steps:\n  - run: ./scripts/lint.sh\n" },
    ]);

    const verdict = await check("build");

    expect(verdict?.passed).toBe(false);
    expect(verdict?.text).toContain(
      "Step 1 runs ./scripts/lint.sh, which does not exist.",
    );
  });

  it("says a flow is not written yet", async () => {
    await expect(check("ship")).resolves.toEqual({
      checked: false,
      passed: false,
      text: "There is no flow /ship next to .verdikt/flows/build.yaml.",
    });
  });

  it("remembers that the flow it was asked to write reached its file", async () => {
    const newTask = "0190a3c2-7b1e-7c00-8000-000000000002";
    const written = async () =>
      (await flowConversationsOf(bed)).find(({ task }) => task.id === newTask)
        ?.written;
    await writeNewFlow(bed, {
      id: newTask,
      level: "project",
      from: null,
      repoId: bed.repoId,
      name: "release",
      request: "Tag the release",
      session: firstSessionOf(newTask),
    });
    await check("release", { taskId: newTask });
    await expect(written()).resolves.toBe(false);

    bed.flowDisk.put(FLOWS, [
      { name: "build", text: GOOD },
      { name: "release", text: "stpes: []\n" },
    ]);
    await check("release", { taskId: newTask });

    await expect(written()).resolves.toBe(true);
  });

  it("checks nothing for a session that writes no flow", async () => {
    await expect(
      check("build", { sessionId: "another-session" }),
    ).resolves.toEqual({
      checked: false,
      passed: false,
      text: NOT_WRITING_A_FLOW,
    });
  });
});
