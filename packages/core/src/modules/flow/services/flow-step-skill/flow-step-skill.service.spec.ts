import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import {
  type SessionStart,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { fakeCodexOf } from "@repo/core/test-utils/codex-testing";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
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
const DONE_REPLY = "The work is done.\n\n<verdikt-step-done/>";
const CLEAN = { code: 0, signal: null, error: null };

const REVIEWED = `steps:
  - skill: implement
    then: goes-on
  - skill: review
    id: review
    agent: codex
    then: goes-on
    outputs:
      verdict: { type: text, required: true }
  - skill: ship
    args: \${{ steps.review.outputs.verdict }}
`;

const COMPARED = `steps:
  - skill: implement
    then: goes-on
  - skill: implement
    id: try
    workspace: own
    foreach: |
      [{ "label": "claude" }, { "label": "codex", "agent": "codex", "skill": "review" }]
    then: goes-on
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
    merge: winner
`;

describe("FlowStepSkillService, through FlowService", () => {
  let bed: FlowBed;
  let sessions: SessionService;
  let hookToken: string;

  beforeEach(async () => {
    bed = await bootFlows();
    sessions = bed.module.get(SessionService);
    const shell = bed.module.get<symbol, unknown>(SHELL_ENVIRONMENT_PORT);
    if (!(shell instanceof FakeShellEnvironmentAdapter)) {
      throw new TypeError("the bed does not run the fake shell environment");
    }
    shell.runnables.add("/fake/bin/codex");
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
      { folder: "ship", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "reviewed", text: REVIEWED },
      { name: "compared", text: COMPARED },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function runOf(sessionId = SESSION_ID) {
    return bed.queries.execute(new GetFlowRunQuery({ sessionId }));
  }

  async function started(sessionId: string): Promise<SessionStart> {
    let seen: SessionStart | null = null;
    await sessions.start({ sessionId }, (start) => {
      seen = start;
      return Promise.resolve(null);
    });
    if (seen === null) {
      throw new Error("the session did not start");
    }
    return seen;
  }

  it("runs a Codex step between two Claude steps, its output handed to the step after it", async () => {
    const steps = vi.spyOn(sessions, "startStep");
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/reviewed the login",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    hookToken = (await started(SESSION_ID)).env.VERDIKT_HOOK_TOKEN ?? "";
    const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
    const workTree = place?.path ?? "";
    bed.skillDisk.put(`${workTree}/.claude/skills`, [
      { folder: "review", text: "" },
    ]);

    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: DONE_REPLY },
    });
    await vi.waitFor(() => {
      expect(steps).toHaveBeenCalledTimes(1);
    });
    const review = steps.mock.calls[0]?.[1].sessionId ?? "";
    const codex = await started(review);

    expect(codex.command).toBe("/fake/bin/codex");
    expect(codex.args.at(-1)).toContain(
      `its instructions are in ${workTree}/.claude/skills/review/SKILL.md.`,
    );
    fakeCodexOf(bed.module).closesWith(
      review,
      JSON.stringify({ reply: DONE_REPLY, outputs: { verdict: "approve" } }),
    );
    await sessions.ended(review, CLEAN);

    await vi.waitFor(() => {
      expect(steps).toHaveBeenCalledTimes(2);
    });
    const ship = steps.mock.calls[1]?.[1];
    expect(ship?.step.agent).toBe("claude");
    expect(ship?.step.prompt).toContain("approve");
    await expect(runOf(ship?.sessionId)).resolves.toMatchObject({
      stepIndex: 2,
    });
  });

  it("runs a variant whose item names Codex and a skill of its own, on the file of that skill in its lane, with its variant's folder in reach", async () => {
    const steps = vi.spyOn(sessions, "startStep");
    await createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/compared the login",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    hookToken = (await started(SESSION_ID)).env.VERDIKT_HOOK_TOKEN ?? "";

    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: DONE_REPLY },
    });
    await vi.waitFor(() => {
      expect(steps).toHaveBeenCalledTimes(2);
    });
    const variants = steps.mock.calls.map(([, start]) => start);
    expect(
      new Map(variants.map(({ step }) => [step.agent, step.model])),
    ).toEqual(
      new Map([
        ["claude", "opus"],
        ["codex", "default"],
      ]),
    );
    const other = variants.find(({ step }) => step.agent === "codex");
    const lanes = await bed.module.get(WorktreeService).lanesOfTask(TASK_ID);
    const lane = lanes.find(({ laneId }) => laneId === other?.laneId);
    bed.skillDisk.put(`${lane?.path ?? ""}/.claude/skills`, [
      { folder: "review", text: "" },
    ]);

    const codex = await started(other?.sessionId ?? "");

    expect(codex.command).toBe("/fake/bin/codex");
    expect(codex.args.at(-1)).toContain(
      `its instructions are in ${lane?.path ?? ""}/.claude/skills/review/SKILL.md.`,
    );
    expect(codex.env.VERDIKT_ARTIFACTS_DIR).toContain(lane?.path);
    expect(codex.env.VERDIKT_VARIANT).toBe("codex");
    await expect(runOf(other?.sessionId)).resolves.toMatchObject({
      status: "running",
    });
  });
});
