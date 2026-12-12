import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import { PLUGIN_CLONE } from "@repo/core/test-utils/organisation-plugin-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const ADDED_ID = "0190a3c2-7b1e-7c00-9000-0000000000a2";
const DONE_REPLY = "The research is in research.md.\n\n<verdikt-step-done/>";

const SHIP = `description: Research, implement, then review
steps:
  - skill: research
    model: haiku
    then: goes-on
  - skill: implement
    model: sonnet
    effort: max
    then: goes-on
  - skill: review
`;

const STEPS_WITH_ARGS = `steps:
  - skill: rpi
    args: "create-research-questions. $ARGUMENTS"
    then: goes-on
  - skill: rpi
    args: create-research
  - skill: review
`;

const PAIR = `steps:
  - skill: research
  - skill: implement
`;

function offeredAs({
  token,
  launchable,
  problem,
}: {
  token: string;
  launchable: boolean;
  problem: string | null;
}) {
  return { token, launchable, problem };
}

function doneAt(stepIndex: number, sessionId = SESSION_ID) {
  return {
    sessionId,
    lastAssistantMessage: DONE_REPLY,
    stepIndex,
  };
}

describe("FlowService", () => {
  let bed: FlowBed;
  let sessions: SessionService;
  let hookToken: string;

  beforeEach(async () => {
    bed = await bootFlows();
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
      { folder: "rpi", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "pair", text: PAIR },
      { name: "steps-with-args", text: STEPS_WITH_ARGS },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function createTask(prompt: string): Promise<void> {
    await createFlowTask(bed, {
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  async function launch(prompt: string): Promise<void> {
    await createTask(prompt);
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    await started();
  }

  async function started(sessionId = SESSION_ID): Promise<string[]> {
    let args: string[] = [];
    await sessions.start({ sessionId }, (start) => {
      hookToken = start.env.VERDIKT_HOOK_TOKEN ?? "";
      args = start.args;
      return Promise.resolve(null);
    });
    return args;
  }

  function runOf(sessionId = SESSION_ID) {
    return bed.queries.execute(new GetFlowRunQuery({ sessionId }));
  }

  async function nextSessionOf(sessionId = SESSION_ID): Promise<string> {
    const nextId = (await runOf(sessionId))?.nextSessionId ?? null;
    if (nextId === null) {
      throw new Error(`the step of ${sessionId} has no next session`);
    }
    return nextId;
  }

  async function sessionsOfTask() {
    return (await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? [];
  }

  function replyEnds(lastAssistantMessage: string): void {
    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: lastAssistantMessage },
    });
  }

  async function firstChanges(count: number) {
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchRuns({ signal: stop.signal });
    const seen = [];
    while (seen.length < count) {
      seen.push((await changes.next()).value);
    }
    stop.abort();
    await changes.return(undefined);
    return seen;
  }

  async function handedOver(): Promise<string> {
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({
        nextSessionId: expect.any(String),
      });
    });
    return nextSessionOf();
  }

  function next(fromStep: number, sessionId = SESSION_ID) {
    return bed.commands.execute(new NextStepCommand({ sessionId, fromStep }));
  }

  it("lists the flows of a repo with their steps, and sees the one that calls a skill the repo does not have", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "broken", text: "steps:\n  - skill: deploy\n" },
    ]);

    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ repoId: bed.repoId }),
    );

    expect(
      flows.map(({ token, stepCount, launchable, problem }) => ({
        token,
        stepCount,
        launchable,
        problem,
      })),
    ).toEqual([
      {
        token: "/broken",
        stepCount: 1,
        launchable: false,
        problem: "Step 1 calls /deploy, a skill this repo does not have.",
      },
      { token: "/ship", stepCount: 3, launchable: true, problem: null },
    ]);
  });

  it("creates a task from a flow token: records the run, names the task after the argument, and starts the first step, titled by its skill, with its own model", async () => {
    await createTask("/ship add a button");

    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toEqual({
        flowName: "ship",
        steps: [
          {
            skill: "research",
            args: null,
            prompt: "/research add a button",
            transition: "goes-on",
          },
          {
            skill: "implement",
            args: null,
            prompt: "/implement add a button",
            transition: "goes-on",
          },
          {
            skill: "review",
            args: null,
            prompt: "/review add a button",
            transition: "waits",
          },
        ],
        stepIndex: 0,
        done: false,
        nextSessionId: null,
      });
    });
    await expect(taskTitles(bed)).resolves.toEqual(["add a button"]);
    const [listed] = await sessionsOfTask();
    expect(listed?.title).toBe("/research add a button");
    const first = await started();
    expect(first.slice(2, 4)).toEqual(["--model", "haiku"]);
    expect(first.slice(-2)).toEqual(["--", "/research add a button"]);
    expect(first.join(" ")).toContain("<verdikt-step-done/>");
  });

  it("starts the next step in a new session of the same task, with a fresh conversation, its own model and effort, once the reply of a goes-on step ends with the marker", async () => {
    await launch("/ship add a button");

    replyEnds(DONE_REPLY);

    const nextId = await handedOver();
    expect(nextId).not.toBe(SESSION_ID);
    const listed = await sessionsOfTask();
    expect(listed.map(({ id, state }) => ({ id, state }))).toEqual(
      expect.arrayContaining([
        { id: SESSION_ID, state: "off" },
        { id: nextId, state: "on" },
      ]),
    );
    expect(listed).toHaveLength(2);
    await expect(runOf(nextId)).resolves.toMatchObject({
      stepIndex: 1,
      done: false,
      nextSessionId: null,
    });
    await expect(runOf()).resolves.toMatchObject({ stepIndex: 0 });
    const step = await started(nextId);
    expect(step[0]).toBe("--session-id");
    expect(step).not.toContain("--resume");
    expect(step.slice(2, 6)).toEqual(["--model", "sonnet", "--effort", "max"]);
    expect(step.slice(-2)).toEqual(["--", "/implement add a button"]);
  });

  it("goes on through every step, each in its own session, until the last one waits", async () => {
    await launch("/ship add a button");

    replyEnds(DONE_REPLY);
    const second = await handedOver();
    await started(second);
    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      await expect(runOf(second)).resolves.toMatchObject({
        nextSessionId: expect.any(String),
      });
    });
    const third = await nextSessionOf(second);

    expect(new Set([SESSION_ID, second, third]).size).toBe(3);
    await expect(runOf(third)).resolves.toMatchObject({
      stepIndex: 2,
      done: true,
    });
    const last = await started(third);
    expect(last[0]).toBe("--session-id");
    expect(last.slice(-2)).toEqual(["--", "/review add a button"]);
    await expect(sessionsOfTask()).resolves.toHaveLength(3);
  });

  it("starts each step with its own args, the flow's text only where $ARGUMENTS stands or where a step has no args", async () => {
    await createTask("/steps-with-args TECH-1234 add X");

    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({
        steps: [
          {
            skill: "rpi",
            args: "create-research-questions. $ARGUMENTS",
            prompt: "/rpi create-research-questions. TECH-1234 add X",
          },
          {
            skill: "rpi",
            args: "create-research",
            prompt: "/rpi create-research",
          },
          { skill: "review", args: null, prompt: "/review TECH-1234 add X" },
        ],
      });
    });
    const first = await started();
    expect(first.slice(-2)).toEqual([
      "--",
      "/rpi create-research-questions. TECH-1234 add X",
    ]);
    replyEnds(DONE_REPLY);
    const second = await handedOver();
    const step = await started(second);
    expect(step.slice(-2)).toEqual(["--", "/rpi create-research"]);
  });

  it("stays on a goes-on step whose reply ends without the marker", async () => {
    await launch("/ship add a button");
    const run = vi.spyOn(bed.module.get(FlowService), "replyEnded");

    replyEnds("I have a question before I go on.");

    await vi.waitFor(() => {
      expect(run).toHaveBeenCalled();
    });
    await expect(runOf()).resolves.toMatchObject({
      stepIndex: 0,
      nextSessionId: null,
    });
    await expect(sessionsOfTask()).resolves.toHaveLength(1);
  });

  it("starts the next step only once when the same marker comes twice", async () => {
    await launch("/ship add a button");
    const steps = vi.spyOn(sessions, "startStep");

    replyEnds(DONE_REPLY);
    replyEnds(DONE_REPLY);

    await handedOver();
    await vi.waitFor(() => {
      expect(steps).toHaveBeenCalledTimes(1);
    });
    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0)),
    ).resolves.toBe(false);
    expect(steps).toHaveBeenCalledTimes(1);
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("waits on a step that waits for you, whatever its reply says, until you start the next step", async () => {
    await launch("/pair add a button");

    replyEnds(DONE_REPLY);
    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0)),
    ).resolves.toBe(false);
    await expect(runOf()).resolves.toMatchObject({
      stepIndex: 0,
      nextSessionId: null,
    });

    const view = await next(0);
    expect(view).toMatchObject({
      stepIndex: 0,
      nextSessionId: expect.any(String),
    });
    const nextId = await nextSessionOf();
    await expect(runOf(nextId)).resolves.toMatchObject({
      stepIndex: 1,
      done: true,
    });
    const step = await started(nextId);
    expect(step.slice(-2)).toEqual(["--", "/implement add a button"]);
  });

  it("is done on its last step, where starting the next step changes nothing", async () => {
    await launch("/pair add a button");
    await next(0);
    const last = await nextSessionOf();
    await started(last);

    await expect(next(1, last)).resolves.toMatchObject({
      stepIndex: 1,
      done: true,
      nextSessionId: null,
    });
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("starts the next step only once when Next is clicked twice from the same step", async () => {
    await launch("/ship add a button");
    const steps = vi.spyOn(sessions, "startStep");

    const [first, second] = await Promise.all([next(0), next(0)]);

    expect(first.nextSessionId).not.toBeNull();
    expect(second.nextSessionId).toBe(first.nextSessionId);
    expect(steps).toHaveBeenCalledTimes(1);
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("does not skip a step when Next comes from the step the marker already ended", async () => {
    await launch("/ship add a button");
    replyEnds(DONE_REPLY);
    const nextId = await handedOver();
    const steps = vi.spyOn(sessions, "startStep");

    await expect(next(0)).resolves.toMatchObject({
      stepIndex: 0,
      nextSessionId: nextId,
    });
    expect(steps).not.toHaveBeenCalled();
    await expect(runOf(nextId)).resolves.toMatchObject({ stepIndex: 1 });
  });

  it("does not let a late marker of the step Next already ended advance the run again", async () => {
    await launch("/ship add a button");
    await next(0);
    const steps = vi.spyOn(sessions, "startStep");
    const run = vi.spyOn(bed.module.get(FlowService), "replyEnded");

    replyEnds(DONE_REPLY);

    await vi.waitFor(() => {
      expect(run).toHaveBeenCalled();
    });
    await expect(run.mock.results[0]?.value).resolves.toBe(false);
    expect(steps).not.toHaveBeenCalled();
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("stays on its step and reports the failure when the next step cannot start, so Next starts that step again", async () => {
    await launch("/ship add a button");
    vi.spyOn(sessions, "startStep").mockRejectedValueOnce(
      new Error("the step could not start"),
    );

    await expect(next(0)).rejects.toThrow("the step could not start");
    await expect(runOf()).resolves.toMatchObject({
      stepIndex: 0,
      nextSessionId: null,
    });
    await expect(
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY).findAll(),
    ).resolves.toHaveLength(1);

    await expect(next(0)).resolves.toMatchObject({
      nextSessionId: expect.any(String),
    });
    const step = await started(await nextSessionOf());
    expect(step.slice(-2)).toEqual(["--", "/implement add a button"]);
  });

  it("takes back at start-up a step whose session was never created, so Next starts that step again", async () => {
    await launch("/ship add a button");
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const [run] = await repository.findAll();
    const lost = run?.advance(0, { sessionId: "lost-session", at: new Date() });
    if (run === undefined || lost == null) {
      throw new Error("the first step could not be handed over");
    }
    await repository.save([run, lost]);

    await bed.module.get(FlowService).onApplicationBootstrap();

    await expect(runOf()).resolves.toMatchObject({ nextSessionId: null });
    await expect(runOf("lost-session")).resolves.toBeNull();
    await expect(next(0)).resolves.toMatchObject({
      nextSessionId: expect.any(String),
    });
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("counts a marker only for the step whose reply carried it, even once Next moved on", async () => {
    await launch("/ship add a button");
    await next(0);
    const nextId = await nextSessionOf();

    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0)),
    ).resolves.toBe(false);
    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0, nextId)),
    ).resolves.toBe(false);
    await expect(runOf(nextId)).resolves.toMatchObject({
      stepIndex: 1,
      nextSessionId: null,
    });
  });

  it("starts no step when the runs cannot be recorded, and a new Next starts it", async () => {
    await launch("/ship add a button");
    vi.spyOn(bed.module.get(FLOW_RUN_REPOSITORY), "save").mockRejectedValueOnce(
      new Error("the run could not be saved"),
    );

    await expect(next(0)).rejects.toThrow("the run could not be saved");
    await expect(sessionsOfTask()).resolves.toHaveLength(1);
    await expect(runOf()).resolves.toMatchObject({ nextSessionId: null });

    await expect(next(0)).resolves.toMatchObject({
      nextSessionId: expect.any(String),
    });
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("tells whoever starts watching of the step session still waiting for its claude, and of none once it started", async () => {
    await launch("/ship add a button");
    await next(0);
    const nextId = await nextSessionOf();

    await expect(firstChanges(2)).resolves.toEqual([
      { sessionId: SESSION_ID, stepStartWaiting: false },
      { sessionId: nextId, stepStartWaiting: true },
    ]);
    await started(nextId);
    await expect(firstChanges(2)).resolves.toEqual([
      { sessionId: SESSION_ID, stepStartWaiting: false },
      { sessionId: nextId, stepStartWaiting: false },
    ]);
  });

  it("leaves the first step of a new session to the session's own start", async () => {
    await createTask("/ship add a button");

    await expect(firstChanges(1)).resolves.toEqual([
      { sessionId: SESSION_ID, stepStartWaiting: false },
    ]);
  });

  it("tells no step start waiting for a step session turned off", async () => {
    await launch("/ship add a button");
    await next(0);
    const nextId = await nextSessionOf();

    await sessions.turn(nextId, "off");

    await expect(firstChanges(2)).resolves.toEqual([
      { sessionId: SESSION_ID, stepStartWaiting: false },
      { sessionId: nextId, stepStartWaiting: false },
    ]);
  });

  it("stays on its step when the marker's next step cannot start", async () => {
    await launch("/ship add a button");
    vi.spyOn(sessions, "startStep").mockRejectedValueOnce(
      new Error("the step could not start"),
    );

    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0)),
    ).rejects.toThrow("the step could not start");
    await expect(runOf()).resolves.toMatchObject({
      stepIndex: 0,
      nextSessionId: null,
    });
  });

  it("adds a session to a task from a flow token, titled by its first step, and records its run", async () => {
    await createTask("Fix the login");

    const added = await addFlowSession(bed, {
      id: ADDED_ID,
      taskId: TASK_ID,
      prompt: "/pair the logout",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });

    expect(added.title).toBe("/research the logout");
    await vi.waitFor(async () => {
      await expect(
        bed.queries.execute(new GetFlowRunQuery({ sessionId: ADDED_ID })),
      ).resolves.toMatchObject({ flowName: "pair", stepIndex: 0 });
    });
    const first = await sessions.startOf(ADDED_ID);
    expect(first.args.slice(-2)).toEqual(["--", "/research the logout"]);
  });

  it("records the run before it creates the session, so a run that cannot be recorded leaves no session", async () => {
    vi.spyOn(bed.module.get(FLOW_RUN_REPOSITORY), "save").mockRejectedValueOnce(
      new Error("the run could not be saved"),
    );

    await expect(createTask("/ship add a button")).rejects.toThrow(
      "the run could not be saved",
    );
    expect((await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? []).toEqual([]);
  });

  it("reports why the session could not be created even when its run cannot be removed", async () => {
    vi.spyOn(sessions, "create").mockRejectedValueOnce(
      new Error("the session could not be created"),
    );
    vi.spyOn(
      bed.module.get(FLOW_RUN_REPOSITORY),
      "delete",
    ).mockRejectedValueOnce(new Error("the run could not be removed"));

    await expect(createTask("/ship add a button")).rejects.toThrow(
      "the session could not be created",
    );
  });

  it("has the run of a flow session recorded once the session is created", async () => {
    await createTask("/ship add a button");

    await expect(runOf()).resolves.toMatchObject({ stepIndex: 0 });
  });

  it("names the flow, its level, its run and the skill of a step a session of the run is in", async () => {
    await createTask("/ship add a button");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    const flows = bed.module.get(FlowService);

    await expect(flows.stepOf(SESSION_ID, 1)).resolves.toEqual({
      flow: "ship",
      level: "project",
      run: SESSION_ID,
      step: 1,
      steps: 3,
      skill: "implement",
    });
    await expect(flows.stepOf(SESSION_ID, 3)).resolves.toBeNull();
    await expect(flows.stepOf(ADDED_ID, 0)).resolves.toBeNull();
  });

  it("creates a plain task when the prompt names no flow", async () => {
    await createTask("/research the login");

    await expect(runOf()).resolves.toBeNull();
    const first = await started();
    expect(first.slice(-2)).toEqual(["--", "/research the login"]);
  });
});

describe("FlowService with the organisation plugin", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows({ plugin: { namespace: "northwind" } });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);
    bed.skillDisk.put(`${PLUGIN_CLONE}/skills`, [
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${PLUGIN_CLONE}/flows`, [
      {
        name: "ship",
        text: "steps:\n  - skill: northwind:review\n    then: goes-on\n  - skill: research\n",
      },
      { name: "check", text: "steps:\n  - skill: northwind:review\n" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "pair",
        text: "steps:\n  - skill: research\n  - skill: northwind:review\n",
      },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("lists the organisation's flows, which may call only the organisation's skills, beside the repo's", async () => {
    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ repoId: bed.repoId }),
    );

    expect(
      flows.map(({ token, launchable, problem }) => ({
        token,
        launchable,
        problem,
      })),
    ).toEqual([
      { token: "/northwind:check", launchable: true, problem: null },
      {
        token: "/northwind:ship",
        launchable: false,
        problem:
          "Step 2 calls /research, a skill the organisation plugin does not have.",
      },
      { token: "/pair", launchable: true, problem: null },
    ]);
  });

  it("lets a project flow call the repo's and the organisation's skills, and a personal flow any skill, the same in the Flows tab as at launch", async () => {
    bed.skillDisk.put(`${FAKE_HOME}/.claude/skills`, [
      { folder: "polish", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "pair",
        text: "steps:\n  - skill: research\n  - skill: northwind:review\n",
      },
      {
        name: "shine",
        text: "steps:\n  - skill: research\n  - skill: polish\n",
      },
    ]);
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      {
        name: "tidy",
        text: "steps:\n  - skill: polish\n  - skill: research\n  - skill: northwind:review\n",
      },
    ]);
    const offered = [
      { token: "/pair", launchable: true, problem: null },
      {
        token: "/shine",
        launchable: false,
        problem: "Step 2 calls /polish, a skill this repo does not have.",
      },
      { token: "/tidy", launchable: true, problem: null },
    ];

    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ repoId: bed.repoId }),
    );
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(
      flows.filter((flow) => flow.level !== "organisation").map(offeredAs),
    ).toEqual(offered);
    expect(
      groups
        .flatMap((group) => group.flows)
        .filter((flow) => flow.level !== "organisation")
        .map(offeredAs)
        .toSorted((a, b) => a.token.localeCompare(b.token, "en")),
    ).toEqual(offered);
  });

  it("names an organisation flow by its namespace and name in the step a session is in", async () => {
    await createFlowTask(bed, {
      id: TASK_ID,
      orgId: null,
      prompt: "/northwind:check the login",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });

    await vi.waitFor(async () => {
      await expect(
        bed.module.get(FlowService).stepOf(SESSION_ID, 0),
      ).resolves.toEqual({
        flow: "northwind:check",
        level: "organisation",
        run: SESSION_ID,
        step: 0,
        steps: 1,
        skill: "northwind:review",
      });
    });
  });

  it("starts an organisation flow's first step with the plugin folder", async () => {
    const sessions = bed.module.get(SessionService);
    await createFlowTask(bed, {
      orgId: null,
      id: TASK_ID,
      prompt: "/northwind:check the login",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(
        bed.queries.execute(new GetFlowRunQuery({ sessionId: SESSION_ID })),
      ).resolves.toMatchObject({ flowName: "northwind:check" });
    });

    let args: string[] = [];
    await sessions.start({ sessionId: SESSION_ID }, (start) => {
      args = start.args;
      return Promise.resolve(null);
    });

    expect(args.join(" ")).toContain(`--plugin-dir ${PLUGIN_CLONE}`);
    expect(args.slice(-2)).toEqual(["--", "/northwind:review the login"]);
  });
});
