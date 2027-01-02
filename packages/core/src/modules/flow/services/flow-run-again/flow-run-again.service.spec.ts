import { CommandBus, EventBus, ofType, QueryBus } from "@nestjs/cqrs";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import {
  FlowScriptUnreadableException,
  FlowScriptsNotTrustedException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetRunAgainQuery } from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";
import type { AgentName } from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  putOnBranch,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const CHECK = "#!/bin/sh\nexit 0\n";
const SHIP = "#!/bin/sh\necho ship\n";
const SHIP_FIXED = "#!/bin/sh\necho ship --fixed\n";

function skillStep(
  id: string,
  { agent, model }: { agent: AgentName | null; model: string },
): SnapshotStep {
  return {
    kind: "skill",
    id,
    skill: "implement",
    args: null,
    transition: "goes-on",
    model,
    effort: "low",
    session: "new",
    foreach: null,
    variantStep: null,
    outputs: null,
    route: null,
    confirm: false,
    notify: null,
    mcp: [],
    tools: [],
    agent,
  };
}

const SHIPPED = `steps:
  - run: ./scripts/check.sh
  - run: ./scripts/ship.sh
`;

function lanes(items: string): string {
  return `steps:
  - run: ./scripts/ship.sh
    id: try
    workspace: own
    foreach: |
${items}  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one?
    merge: winner
`;
}

interface ShippedOptions {
  end?: "success" | "failed";
  from?: "base" | "local";
  stepsAgent?: string | null;
}

describe("FlowRunAgainService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let trust: TrustService;
  let scriptSteps: FlowScriptStepStartedEvent[];

  async function approved(script: string, content: string): Promise<void> {
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { [script]: content });
    await trust.approve({
      root: FLOW_BED_ROOT,
      script,
      content,
      fingerprint: trust.fingerprintOf(content),
    });
  }

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    trust = bed.module.get(TrustService);
    scriptSteps = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scriptSteps.push(event));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: SHIPPED },
    ]);
    await approved("scripts/check.sh", CHECK);
    await approved("scripts/ship.sh", SHIP);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function shipped({
    end = "success",
    from = "base",
    stepsAgent = null,
  }: ShippedOptions = {}): Promise<string> {
    await createFlowTask(bed, {
      stepsAgent,
      startRef: null,
      inputs: null,
      from,
      orgId: null,
      id: TASK_ID,
      prompt: "/shipped",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(1);
    });
    const runId = scriptSteps[0]?.props.runId ?? "";
    await flows.scriptStepEnded({
      runId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(2);
    });
    await flows.scriptStepEnded({
      runId,
      seq: 1,
      status: end,
      outputs: {},
    });
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: {
        "scripts/check.sh": CHECK,
        "scripts/ship.sh": SHIP,
      },
    });
    return runId;
  }

  it("keeps the steps' agent of the earlier run, here and in a new task", async () => {
    const runId = await shipped({ stepsAgent: "codex" });
    const again = bed.module.get(FlowRunAgainService);

    expect(
      await again.startOf({ runId, from: "base", ab: null }),
    ).toMatchObject({
      stepsAgent: "codex",
    });
    const view = await bed.module
      .get(QueryBus)
      .execute(new GetRunAgainQuery({ runId, from: "base" }));
    expect(view.newTask).toMatchObject({
      stepsAgent: "codex",
      agents: [],
    });
  });

  it("refuses a run again while nothing changed", async () => {
    const runId = await shipped();

    const view = await bed.module
      .get(QueryBus)
      .execute(new GetRunAgainQuery({ runId, from: "base" }));

    expect(view.rows.map((row) => [row.stepId, row.kept, row.reason])).toEqual([
      [view.rows[0]?.stepId, true, "unchanged"],
      [view.rows[1]?.stepId, true, "unchanged"],
    ]);
    expect(view.unchanged).toBe(true);
    await expect(
      bed.module.get(CommandBus).execute(
        new RunFlowAgainCommand({
          withoutTools: [],
          askToolsOf: [],
          runId,
          from: "base",
          ab: null,
        }),
      ),
    ).rejects.toThrow("nothing changed since the earlier run");
  });

  it("keeps the unchanged check and runs again the changed ship script", async () => {
    const runId = await shipped();
    await approved("scripts/ship.sh", SHIP_FIXED);
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: { "scripts/ship.sh": SHIP_FIXED },
    });

    const view = await bed.module
      .get(QueryBus)
      .execute(new GetRunAgainQuery({ runId, from: "base" }));
    const started = await bed.module.get(CommandBus).execute(
      new RunFlowAgainCommand({
        withoutTools: [],
        askToolsOf: [],
        runId,
        from: "base",
        ab: null,
      }),
    );

    expect(view.number).toBe(2);
    expect(view.rows.map((row) => [row.kept, row.reason])).toEqual([
      [true, "unchanged"],
      [false, "changed"],
    ]);
    expect(view.unchanged).toBe(false);
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(3);
    });
    expect(scriptSteps[2]?.props.runId).not.toBe(runId);
    expect(scriptSteps[2]?.props.seq).toBe(1);
    expect(started).not.toBeNull();
  });

  it("turns the task on before its first step starts", async () => {
    const runId = await shipped();
    await approved("scripts/ship.sh", SHIP_FIXED);
    const turned: { taskId: string; started: number }[] = [];
    flows.turnTasksWith({
      turnOn: (taskId) => {
        turned.push({ taskId, started: scriptSteps.length });
        return Promise.resolve();
      },
      isOn: () => Promise.resolve(true),
      isArchived: () => Promise.resolve(false),
    });

    await bed.module.get(CommandBus).execute(
      new RunFlowAgainCommand({
        withoutTools: [],
        askToolsOf: [],
        runId,
        from: "base",
        ab: null,
      }),
    );

    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(3);
    });
    expect(turned).toEqual([{ taskId: TASK_ID, started: 2 }]);
  });

  it("starts no run in a task that cannot turn on", async () => {
    const runId = await shipped();
    await approved("scripts/ship.sh", SHIP_FIXED);
    flows.turnTasksWith({
      turnOn: () => Promise.reject(new Error("the task is archived")),
      isOn: () => Promise.resolve(false),
      isArchived: () => Promise.resolve(true),
    });

    await expect(
      bed.module.get(CommandBus).execute(
        new RunFlowAgainCommand({
          withoutTools: [],
          askToolsOf: [],
          runId,
          from: "base",
          ab: null,
        }),
      ),
    ).rejects.toThrow("the task is archived");
    expect(scriptSteps).toHaveLength(2);
  });

  it("asks before a run again about the script the task's branch changed, with its diff, and starts once it is trusted", async () => {
    const runId = await shipped();
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: { "scripts/ship.sh": SHIP_FIXED },
    });
    const again = { runId, from: "base", ab: null } as const;

    const check = await bed.queries.execute(new PrepareFlowQuery(again));

    expect(check.questions).toMatchObject([
      {
        root: FLOW_BED_ROOT,
        script: "scripts/ship.sh",
        reason: "changed",
        content: SHIP_FIXED,
        diff: { added: 1, removed: 1 },
      },
    ]);
    await expect(
      bed.commands.execute(
        new RunFlowAgainCommand({ ...again, withoutTools: [], askToolsOf: [] }),
      ),
    ).rejects.toBeInstanceOf(FlowScriptsNotTrustedException);

    await expect(
      bed.commands.execute(
        new TrustFlowScriptsCommand({
          flowTrusts: [],
          tools: [],
          start: again,
          questions: check.questions,
        }),
      ),
    ).resolves.toBe(1);
    await expect(
      bed.commands.execute(
        new RunFlowAgainCommand({ ...again, withoutTools: [], askToolsOf: [] }),
      ),
    ).resolves.not.toBeNull();
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(3);
    });
    expect(scriptSteps[2]?.props.script.content).toBe(SHIP_FIXED);
  });

  async function inWorktree(path: string): Promise<string | null> {
    const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
    const file = await bed.disk.readFile({
      worktree: place?.path ?? "",
      path,
      maxBytes: 4096,
      sniffBytes: 0,
    });
    return file === null ? null : new TextDecoder().decode(file.bytes);
  }

  it("brings the version of a script the flow now runs into the worktree, when the task did not change it", async () => {
    const runId = await shipped();
    await expect(inWorktree("scripts/ship.sh")).resolves.toBe(SHIP);
    await approved("scripts/ship.sh", SHIP_FIXED);

    const view = await bed.queries.execute(
      new GetRunAgainQuery({ runId, from: "base" }),
    );
    await bed.commands.execute(
      new RunFlowAgainCommand({
        withoutTools: [],
        askToolsOf: [],
        runId,
        from: "base",
        ab: null,
      }),
    );

    expect(view.rows).toMatchObject([
      { stepId: "check", kept: true },
      { stepId: "ship", kept: false, reason: "changed" },
    ]);
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(3);
    });
    expect(scriptSteps[2]?.props.script.content).toBe(SHIP_FIXED);
    await expect(inWorktree("scripts/ship.sh")).resolves.toBe(SHIP_FIXED);
  });

  it("keeps the script the task changed, whatever the flow now runs", async () => {
    const runId = await shipped({ end: "failed" });
    await bed.commands.execute(new StopRunCommand({ runId }));
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: { "scripts/ship.sh": SHIP_FIXED },
    });
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/ship.sh",
      content: SHIP_FIXED,
      fingerprint: trust.fingerprintOf(SHIP_FIXED),
    });
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/ship.sh": "#!/bin/sh\necho other\n",
    });

    await bed.commands.execute(
      new RunFlowAgainCommand({
        withoutTools: [],
        askToolsOf: [],
        runId,
        from: "base",
        ab: null,
      }),
    );

    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(3);
    });
    expect(scriptSteps[2]?.props.script.content).toBe(SHIP_FIXED);
  });

  it("says what is wrong with the local copy it compares with, rather than that the flow is gone", async () => {
    const runId = await shipped({ from: "local" });
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: "name: shipped\n" },
    ]);

    const view = await bed.queries.execute(
      new GetRunAgainQuery({ runId, from: null }),
    );

    expect(view).toMatchObject({
      from: "local",
      source: { kind: "working-tree" },
      flowGone: false,
      unchanged: false,
      rows: [],
    });
    expect(view.refused).toMatch(/^\/shipped cannot run: Line 1: unknown key/u);
  });

  it("starts a step whose items run each in its own lane by asking for the lanes, not by running the step once", async () => {
    const asked: FlowVariantsStartingEvent[] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowVariantsStartingEvent))
      .subscribe((event) => asked.push(event));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: lanes("      api\n      ui\n") },
    ]);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/shipped",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    const { runId } = asked[0]?.props ?? { runId: "" };
    await bed.commands.execute(new StopRunCommand({ runId }));
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: lanes("      api\n      ui\n      docs\n") },
    ]);

    await bed.commands.execute(
      new RunFlowAgainCommand({
        withoutTools: [],
        askToolsOf: [],
        runId,
        from: "base",
        ab: null,
      }),
    );

    await vi.waitFor(() => {
      expect(asked).toHaveLength(2);
    });
    expect(asked[1]?.props.places).toHaveLength(3);
    expect(scriptSteps).toEqual([]);
  });

  it("never writes over a script the task changed since the run again was asked", async () => {
    const runId = await shipped();
    await approved("scripts/ship.sh", SHIP_FIXED);
    const again = bed.module.get(FlowRunAgainService);
    const run = await again.earlier(runId);
    const launch = await flows.expand(
      await again.expandOf(run, { from: "base", goal: null }),
    );
    const edited = "#!/bin/sh\necho edited since\n";
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: { "scripts/ship.sh": edited },
    });

    await expect(
      again.started(run, {
        withoutTools: [],
        askToolsOf: [],
        launch,
        ab: null,
      }),
    ).rejects.toThrow("./scripts/ship.sh changed in this task meanwhile");

    await expect(inWorktree("scripts/ship.sh")).resolves.toBe(SHIP);
    expect(scriptSteps).toHaveLength(2);
  });

  it("freezes the branch's version of a script for a flow added to a task too", async () => {
    await shipped();
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: { "scripts/check.sh": SHIP_FIXED },
    });
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/check.sh",
      content: SHIP_FIXED,
      fingerprint: trust.fingerprintOf(SHIP_FIXED),
    });

    await addFlowSession(bed, {
      ...firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
      id: "0190a3c2-7b1e-7c00-8000-0000000000aa",
      taskId: TASK_ID,
      prompt: "/shipped",
    });

    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(3);
    });
    expect(scriptSteps[2]?.props.script.content).toBe(SHIP_FIXED);
  });

  it("lists a step added since with a script the task does not have, brings the script and runs it", async () => {
    const runId = await shipped();
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: `${SHIPPED}  - run: ./scripts/tag.sh\n` },
    ]);
    await approved("scripts/tag.sh", SHIP_FIXED);
    const again = { runId, from: "base" } as const;

    const view = await bed.queries.execute(new GetRunAgainQuery(again));

    expect(view.refused).toBeNull();
    expect(view.rows).toMatchObject([
      { stepId: "check", kept: true },
      { stepId: "ship", kept: true },
      { stepId: "tag", kept: false, reason: "new" },
    ]);
    await expect(inWorktree("scripts/tag.sh")).resolves.toBeNull();

    await bed.commands.execute(
      new RunFlowAgainCommand({
        withoutTools: [],
        askToolsOf: [],
        ...again,
        ab: null,
      }),
    );

    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(3);
    });
    expect(scriptSteps[2]?.props.script.path).toBe("scripts/tag.sh");
    await expect(inWorktree("scripts/tag.sh")).resolves.toBe(SHIP_FIXED);
  });

  it("compares with the version the earlier run came from until another is asked", async () => {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT,
      tree: {
        ".verdikt/flows/shipped.yaml": SHIPPED,
        "scripts/check.sh": CHECK,
        "scripts/ship.sh": SHIP,
      },
    });
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "shipped", text: `${SHIPPED}# mine\n` },
    ]);
    const local = await shipped({ from: "local" });

    const compared = async (from: "base" | "local" | null) => {
      const view = await bed.queries.execute(
        new GetRunAgainQuery({ runId: local, from }),
      );
      return [view.from, view.source?.kind];
    };

    await expect(compared(null)).resolves.toEqual(["local", "working-tree"]);
    await expect(compared("base")).resolves.toEqual(["base", "base"]);
  });

  it("refuses a run again whose script the task's branch holds as a link, saying why", async () => {
    const runId = await shipped();
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: { "scripts/ship.sh": { link: "/opt/ship.sh" } },
    });
    const again = { runId, from: "base" } as const;

    const view = await bed.queries.execute(new GetRunAgainQuery(again));

    expect(view.refused).toBe(
      "Verdikt cannot read ./scripts/ship.sh: a script is a regular UTF-8 file of at most 256 KiB, and a file an MCP server runs one of at most 128 MiB.",
    );
    await expect(
      bed.commands.execute(
        new RunFlowAgainCommand({
          withoutTools: [],
          askToolsOf: [],
          ...again,
          ab: null,
        }),
      ),
    ).rejects.toBeInstanceOf(FlowScriptUnreadableException);
  });

  it("takes the toolbar's choices of a run again from its first step run by the task's agent", async () => {
    await shipped();
    const run = FlowRunAggregate.start({
      id: "run-agents",
      taskId: TASK_ID,
      parent: null,
      sessionId: null,
      ref: { level: "project", repoPath: FLOW_BED_ROOT, name: "shipped" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "shipped",
        argument: "",
        argumentSecret: false,
        labels: [],
        inputs: [],
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        steps: [
          skillStep("draft", { agent: "codex", model: "default" }),
          skillStep("build", { agent: null, model: "sonnet" }),
        ],
        launch: null,
        outside: null,
      },
      at: new Date("2026-12-01T10:00:00.000Z"),
    });

    const expand = await bed.module
      .get(FlowRunAgainService)
      .expandOf(run, { from: "base", goal: null });

    expect([expand.choices.model, expand.choices.effort]).toEqual([
      "sonnet",
      "low",
    ]);
  });
});
