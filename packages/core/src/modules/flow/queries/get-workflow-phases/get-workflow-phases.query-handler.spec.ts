import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { GetWorkflowPhasesQuery } from "@repo/core/modules/flow/queries/get-workflow-phases/get-workflow-phases.query";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const PROJECTS = "/home/fake/.claude/projects/-code-platform";
const TRANSCRIPT = `${PROJECTS}/${CONVERSATION}.jsonl`;
const RUN = "wf_9c1d2e3f";
const WORKFLOW = 'export const meta = { name: "ship-deep" };\n';
const WORKFLOW_PATH = ".verdikt/flows/ship-deep.js";
const JOURNAL = `${PROJECTS}/${CONVERSATION}/subagents/workflows/${RUN}/journal.jsonl`;

const SHIPPED = `steps:
  - workflow: ship-deep
`;

const LINES = [
  { type: "launched" },
  { type: "started", agentId: "a1", label: "auth", phase: "Explore" },
  { type: "started", agentId: "a2", label: "billing", phase: "Explore" },
  { type: "result", agentId: "a1", result: { found: 2 } },
  { type: "result", agentId: "a2", result: { found: 1 } },
  { type: "started", agentId: "a3", label: "tests", phase: "Verify" },
]
  .map((line) => JSON.stringify(line))
  .join("\n");

describe("GetWorkflowPhasesQueryHandler", () => {
  let bed: FlowBed;
  let token: string;
  let runId: string;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.shell.launchEnv = { ...bed.shell.launchEnv, HOME: "/home/fake" };
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: SHIPPED },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { [WORKFLOW_PATH]: WORKFLOW });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: WORKFLOW_PATH,
      content: WORKFLOW,
      fingerprint: trust.fingerprintOf(WORKFLOW),
    });
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/shipped add a button",
      session: firstSessionOf(TASK_ID),
    });
    runId = await vi.waitFor(async () => {
      const run = await runOf();
      if (run === null) throw new Error("the flow run has not started yet");
      return run.runId;
    });
    await bed.module
      .get(SessionService)
      .start({ sessionId: SESSION_ID }, (start) => {
        token = start.env.VERDIKT_HOOK_TOKEN ?? "";
        return Promise.resolve(null);
      });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function runOf() {
    return bed.queries.execute(new GetFlowRunQuery({ sessionId: SESSION_ID }));
  }

  function phasesOf() {
    return bed.queries.execute(new GetWorkflowPhasesQuery({ runId, seq: 0 }));
  }

  async function workflowStarted(): Promise<void> {
    bed.receiver.deliver({
      token,
      event: "PostToolUse",
      body: {
        session_id: CONVERSATION,
        transcript_path: TRANSCRIPT,
        tool_name: "Workflow",
        tool_input: { scriptPath: "/fake/verdikt/workflows/x/workflow.js" },
        tool_response: { status: "async_launched", runId: RUN },
      },
    });
    await vi.waitFor(async () => {
      await expect(phasesOf()).resolves.not.toEqual([]);
    });
  }

  it("has no phase while the step has not started a workflow run", async () => {
    bed.workflowRuns.write(JOURNAL, LINES);

    await expect(phasesOf()).resolves.toEqual([]);
  });

  it("reads the phases of the step's workflow run from its journal while the step runs", async () => {
    bed.workflowRuns.write(JOURNAL, LINES);

    await workflowStarted();

    await expect(phasesOf()).resolves.toEqual([
      {
        index: 0,
        title: "Explore",
        status: "done",
        agents: [
          { label: "auth", status: "done" },
          { label: "billing", status: "done" },
        ],
      },
      {
        index: 1,
        title: "Verify",
        status: "running",
        agents: [{ label: "tests", status: "running" }],
      },
    ]);
  });

  it("stops the agents without a result once the step has ended", async () => {
    bed.workflowRuns.write(JOURNAL, LINES);
    await workflowStarted();
    bed.workflowRuns.write(
      `${PROJECTS}/${CONVERSATION}/workflows/${RUN}.json`,
      JSON.stringify({ status: "failed" }),
    );

    bed.receiver.deliver({
      token,
      event: "Stop",
      body: { last_assistant_message: "Done.\n\n<verdikt-step-done/>" },
    });

    await vi.waitFor(async () => {
      await expect(phasesOf()).resolves.toMatchObject([
        { title: "Explore", status: "done" },
        {
          title: "Verify",
          status: "stopped",
          agents: [{ label: "tests", status: "stopped" }],
        },
      ]);
    });
  });

  it("has no phase for a step the run does not have", async () => {
    await expect(
      bed.queries.execute(new GetWorkflowPhasesQuery({ runId, seq: 7 })),
    ).resolves.toEqual([]);
  });
});
