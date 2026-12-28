import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { SessionSkillCalledEvent } from "@repo/core/modules/session/domain/session/session-skill-called.event";
import { SessionStepStartedEvent } from "@repo/core/modules/session/domain/session/session-step-started.event";
import type { SkillCaller } from "@repo/core/modules/session/session.service";
import { InMemorySkillUseFileAdapter } from "@repo/core/modules/skill-use/adapters/skill-use-file/in-memory-skill-use-file.adapter";
import { SKILL_USE_FILE_PORT } from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";
import { SkillUseRecordedEvent } from "@repo/core/modules/skill-use/domain/skill-use/skill-use-recorded.event";
import { CoreSkillUseModule } from "@repo/core/modules/skill-use/skill-use.module";
import type { SkillLevel } from "@repo/core/modules/skill/skill.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  enableClaudePlugins,
  installClaudePlugins,
} from "@repo/core/test-utils/skill-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const CONVERSATION_ID = "0b6f2f3e-4a8c-4f7e-9a51-2f9d3c1e7a10";
const AT = new Date("2026-12-06T10:00:00.000Z");
const UUID_V7 =
  /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

const SHIP = `steps:
  - skill: research
    then: goes-on
  - skill: implement
`;

describe("SkillUseService", () => {
  let bed: FlowBed;
  let file: InMemorySkillUseFileAdapter;

  async function boot(): Promise<void> {
    bed = await bootFlows({
      imports: [
        CoreSkillUseModule,
        CoreSyncModule.forRoot({ scriptFile: null }),
      ],
    });
    const port = bed.module.get<symbol, unknown>(SKILL_USE_FILE_PORT, {
      strict: false,
    });
    if (!(port instanceof InMemorySkillUseFileAdapter)) {
      throw new TypeError("the bed does not run the in-memory skill use file");
    }
    file = port;
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
    ]);
  }

  beforeEach(async () => {
    await boot();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function createTask(prompt: string): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      id: TASK_ID,
      orgId: null,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).placeOf(TASK_ID),
      ).resolves.not.toBeNull();
    });
  }

  function called(props: {
    skill: string;
    level?: SkillLevel;
    caller: SkillCaller;
    stepIndex: number | null;
  }): void {
    bed.events.publish(
      new SessionSkillCalledEvent({
        taskId: TASK_ID,
        sessionId: SESSION_ID,
        conversationId: CONVERSATION_ID,
        model: "opus",
        effort: "high",
        at: AT,
        level: null,
        ...props,
      }),
    );
  }

  function stepStarted(stepIndex: number): void {
    bed.events.publish(
      new SessionStepStartedEvent({
        taskId: TASK_ID,
        sessionId: SESSION_ID,
        conversationId: CONVERSATION_ID,
        model: "opus",
        effort: "high",
        at: AT,
        stepIndex,
      }),
    );
  }

  async function written(
    count: number,
    kind: "skill use" | "flow step start" = "skill use",
  ): Promise<unknown[]> {
    let lines: unknown[] = [];
    await vi.waitFor(async () => {
      const read = (await file.readFrom(0, 100))
        .map(
          (line) =>
            JSON.parse(line.text) as { v: number; value: { kind: string } },
        )
        .filter(({ value }) => value.kind === kind);
      expect(read).toHaveLength(count);
      lines = read.map(({ v, value }): unknown => ({ v, ...value }));
    });
    return lines;
  }

  async function member(): Promise<{ member: string; org: string }> {
    const identity = await bed.module
      .get(PreferenceService)
      .writeIdentity(AT, null);
    return { member: identity.owner, org: identity.orgId };
  }

  const outsideAFlow = {
    flow: null,
    flowLevel: null,
    flowRun: null,
    flowStep: null,
    flowSteps: null,
  };

  it("writes one line for a skill a person calls outside a flow", async () => {
    await createTask("Fix the login");

    called({ skill: "research", caller: "person", stepIndex: null });

    await expect(written(1)).resolves.toEqual([
      {
        v: 2,
        kind: "skill use",
        id: expect.stringMatching(UUID_V7),
        at: "2026-12-06T10:00:00.000Z",
        ...(await member()),
        skill: "research",
        level: "project",
        caller: "person",
        ...outsideAFlow,
        repo: "platform",
        task: TASK_ID,
        session: SESSION_ID,
        conversation: CONVERSATION_ID,
        model: "opus",
        effort: "high",
      },
    ]);
  });

  it("writes the skill of a step from the flow, once, whether the agent reports it or not", async () => {
    await createTask("/ship the login");

    stepStarted(0);
    called({ skill: "research", caller: "flow", stepIndex: 0 });
    called({ skill: "research", caller: "person", stepIndex: 0 });
    const step = await bed.module.get(FlowService).stepOf(SESSION_ID, 0);

    expect(step?.run).not.toBe(SESSION_ID);
    const inTheFlow = {
      skill: "research",
      level: "project",
      flow: "ship",
      flowLevel: "project",
      flowRun: step?.run,
      flowStep: 0,
      flowSteps: 2,
    };
    await expect(written(2)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ...inTheFlow, caller: "flow" }),
        expect.objectContaining({ ...inTheFlow, caller: "person" }),
      ]),
    );
  });

  it("writes one flow step start line for each step a flow starts, with its flow, level, run and task, and its repo once the worktree is ready", async () => {
    await createTask("/ship the login");
    const flows = bed.module.get(FlowService);
    const step = await flows.stepOf(SESSION_ID, 0);
    await flows.next({ sessionId: SESSION_ID, fromStep: 0 });

    await expect(written(2, "flow step start")).resolves.toEqual([
      {
        v: 2,
        kind: "flow step start",
        id: expect.stringMatching(UUID_V7),
        at: bed.clock.now().toISOString(),
        ...(await member()),
        flow: "ship",
        flowLevel: "project",
        run: step?.run,
        task: TASK_ID,
        step: 0,
        steps: 2,
        repo: null,
      },
      expect.objectContaining({
        v: 2,
        kind: "flow step start",
        step: 1,
        repo: "platform",
      }),
    ]);
  });

  it("keeps an agent as the caller inside a flow step, with the step filled", async () => {
    await createTask("/ship the login");
    await bed.module
      .get(FlowService)
      .next({ sessionId: SESSION_ID, fromStep: 0 });

    called({ skill: "personal-notes", caller: "agent", stepIndex: 1 });

    await expect(written(1)).resolves.toMatchObject([
      {
        skill: "personal-notes",
        level: "personal",
        caller: "agent",
        flow: "ship",
        flowStep: 1,
        flowSteps: 2,
      },
    ]);
  });

  it("calls a person the caller when the skill typed in a step is not the step's own", async () => {
    await createTask("/ship the login");

    called({ skill: "implement", caller: "flow", stepIndex: 0 });

    await expect(written(1)).resolves.toMatchObject([
      { skill: "implement", caller: "person", flow: "ship", flowStep: 0 },
    ]);
  });

  it("leaves the flow out, and calls a person the caller, for a step no flow run knows", async () => {
    await createTask("Fix the login");

    called({ skill: "research", caller: "flow", stepIndex: 4 });

    await expect(written(1)).resolves.toMatchObject([
      { caller: "person", ...outsideAFlow },
    ]);
  });

  it("keeps the level the agent gives a skill", async () => {
    await createTask("Fix the login");

    called({
      skill: "of-codex",
      level: "project",
      caller: "person",
      stepIndex: null,
    });

    await expect(written(1)).resolves.toMatchObject([
      { skill: "of-codex", level: "project" },
    ]);
  });

  it("writes the level of an installed plugin's skill: project when the repo enables it, personal otherwise", async () => {
    installClaudePlugins(bed.claudePlugins, {
      plugins: [
        {
          key: "nw-tools@northwind",
          name: "northwind-tools",
          skills: ["release"],
        },
        {
          key: "lab@local",
          name: "lab",
          skills: ["probe"],
        },
      ],
    });
    enableClaudePlugins(bed.claudePlugins, {
      repoRoot: FLOW_BED_ROOT,
      keys: ["lab@local"],
    });
    await createTask("Fix the login");

    called({
      skill: "northwind-tools:release",
      caller: "agent",
      stepIndex: null,
    });
    called({ skill: "lab:probe", caller: "person", stepIndex: null });

    await expect(written(2)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          skill: "northwind-tools:release",
          level: "personal",
        }),
        expect.objectContaining({ skill: "lab:probe", level: "project" }),
      ]),
    );
  });

  it("writes no repo, and no project level, for a task whose worktree is not ready", async () => {
    bed.git.removeRepository(FLOW_BED_ROOT);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      id: TASK_ID,
      orgId: null,
      prompt: "Fix the login",
      session: firstSessionOf(TASK_ID),
    });

    called({ skill: "research", caller: "person", stepIndex: null });

    await expect(written(1)).resolves.toMatchObject([
      { skill: "research", level: "personal", repo: null, task: TASK_ID },
    ]);
  });

  it("writes the member's own organisation for a task it no longer finds", async () => {
    called({ skill: "research", caller: "person", stepIndex: null });

    await expect(written(1)).resolves.toMatchObject([
      { ...(await member()), task: TASK_ID, repo: null },
    ]);
  });

  it("logs a line it cannot write and keeps going, and says only the written one was recorded", async () => {
    await createTask("Fix the login");
    const recorded: unknown[] = [];
    bed.events.subscribe((event: unknown) => {
      if (event instanceof SkillUseRecordedEvent) {
        recorded.push(event);
      }
    });
    const append = vi
      .spyOn(file, "append")
      .mockRejectedValueOnce(new Error("disk full"));

    called({ skill: "research", caller: "person", stepIndex: null });
    called({ skill: "implement", caller: "person", stepIndex: null });

    await expect(written(1)).resolves.toMatchObject([{ skill: "implement" }]);
    expect(append).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => {
      expect(recorded).toHaveLength(1);
    });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({ level: "error" }),
    );
  });
});
