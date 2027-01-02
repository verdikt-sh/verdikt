import { setImmediate } from "node:timers/promises";

import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  endFetch,
  REPORT,
  runAutomation,
  runOnceLaunched,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { FAKE_CODEX, fakeShellOf } from "@repo/core/test-utils/codex-testing";
import {
  answerStepOf,
  storedRunOf,
} from "@repo/core/test-utils/flow-run-testing";
import { FLOW_BED_ROOT } from "@repo/core/test-utils/flow-testing";
import {
  chooseStartBranch,
  cutBeforeTheTask,
  reopenTasks,
  retryWorktree,
} from "@repo/core/test-utils/task-creation-testing";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

const SECRET = "s3cret-value";

function remotesOf(
  fetch: MockInstance<AutomationBed["git"]["fetch"]>,
): (string | undefined)[] {
  return fetch.mock.calls.map(([input]) => input.remote);
}

describe("OccurrenceLaunchService", () => {
  let bed: AutomationBed;
  let occurrences: OccurrenceRepositoryPort;
  let tasks: TaskService;

  beforeEach(async () => {
    bed = await bootAutomations();
    occurrences = bed.module.get<symbol, OccurrenceRepositoryPort>(
      OCCURRENCE_REPOSITORY,
    );
    tasks = bed.module.get(TaskService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function stopWritingAfterTheReservation(): void {
    const save = occurrences.save.bind(occurrences);
    vi.spyOn(occurrences, "save")
      .mockRejectedValue(new Error("the app stopped here"))
      .mockImplementationOnce(save);
  }

  async function reopened(): Promise<void> {
    vi.restoreAllMocks();
    await reopenTasks(bed.module);
    await bed.module.get(FlowService).onApplicationBootstrap();
    await bed.automations.recovered();
  }

  async function playedBy(taskId = "") {
    const [run] = await bed.flows.taskRuns([taskId]);
    return (await storedRunOf(bed.module, run?.runId ?? "")).snapshot;
  }

  function fetched(): MockInstance<(typeof bed.git)["fetch"]> {
    return vi.spyOn(bed.git, "fetch");
  }

  async function worktreeMade(taskId = ""): Promise<void> {
    await vi.waitFor(async () => {
      expect(await bed.worktreeRows.getById(taskId)).not.toBeNull();
    });
  }

  const crashes: [string, () => void][] = [
    [
      "after the run was written",
      () => {
        vi.spyOn(bed.module.get(RepoService), "freshStart").mockRejectedValue(
          new Error("the app stopped here"),
        );
      },
    ],
    [
      "after its session and its flow run, before its task",
      () => {
        cutBeforeTheTask(bed.module);
      },
    ],
    ["after its task, before the run was noted as started", () => undefined],
  ];

  it.each(crashes)(
    "takes a launch cut %s up again with the same task, once",
    async (_point, crash) => {
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      stopWritingAfterTheReservation();
      crash();
      const written = await bed.automations.runNow(id);
      await vi.waitFor(() => {
        expect(bed.logger.entries).toContainEqual(
          expect.objectContaining({
            message: "a run of an automation could not be launched",
          }),
        );
      });
      const reserved = await occurrences.getById(written?.id ?? "");
      expect(reserved?.state).toBe("starting");

      await reopened();
      await bed.automations.recovered();

      expect(await tasks.liveIds()).toEqual([reserved?.taskId]);
      expect(await bed.flows.taskRuns([reserved?.taskId ?? ""])).toHaveLength(
        1,
      );
      expect(await occurrences.findAll()).toMatchObject([{ state: "started" }]);
    },
  );

  it("writes at the next start the result of a run that ended unseen", async () => {
    const { id } = await createAutomation(bed);
    await trustScripts(bed);
    const run = await runAutomation(bed, id);
    vi.spyOn(occurrences, "findOfTasks").mockResolvedValue([]);
    await endFetch(bed, { taskId: run.task?.id ?? "", status: "failed" });
    expect(await occurrences.getById(run.id)).toMatchObject({ result: null });

    await reopened();

    expect(await occurrences.getById(run.id)).toMatchObject({
      result: "failed",
      failedStep: { number: 1, name: "fetch" },
    });
  });

  it("calls a run failed when the folder of its task could not be made, and takes it back once it is made", async () => {
    const { id } = await createAutomation(bed);
    await trustScripts(bed);
    vi.spyOn(bed.git, "addWorktree").mockResolvedValueOnce("timed-out");
    const run = await runAutomation(bed, id);

    await vi.waitFor(async () => {
      expect(await occurrences.getById(run.id)).toMatchObject({
        result: "failed",
        failedStep: null,
      });
    });

    await retryWorktree(bed, run.task?.id ?? "");

    await vi.waitFor(async () => {
      expect(await occurrences.getById(run.id)).toMatchObject({
        result: null,
      });
    });

    const taskId = run.task?.id ?? "";
    await endFetch(bed, { taskId, status: "success" });
    const [asking] = await vi.waitFor(async () => {
      const runs = await bed.flows.taskRuns([taskId]);
      expect(await bed.automations.getOccurrence(run.id)).toMatchObject({
        status: "waiting",
        question: "Send the report?",
      });
      return runs;
    });
    await answerStepOf(bed.module, {
      runId: asking?.runId ?? "",
      seq: asking?.currentSeq ?? 0,
      answer: "ok",
      fields: {},
    });
    await vi.waitFor(async () => {
      expect(await bed.automations.getOccurrence(run.id)).toMatchObject({
        status: "done",
        failedStep: null,
        endedAt: expect.any(Date),
      });
    });
  });

  it("holds the run on a command that is not there", async () => {
    bed.putFlow("report", `requires: [pandoc]\n${REPORT}`);
    const { id } = await createAutomation(bed);
    await trustScripts(bed);

    expect(await runAutomation(bed, id)).toMatchObject({
      status: "held",
      hold: { reason: "command", commands: ["pandoc"] },
    });
  });

  it("holds the run on an agent of a step that is not there", async () => {
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "review", text: "" },
    ]);
    bed.putFlow(
      "report",
      `${REPORT}\n  - id: check\n    skill: review\n    agent: codex\n`,
    );
    const { id } = await createAutomation(bed);
    await trustScripts(bed);

    expect(await runAutomation(bed, id)).toMatchObject({
      status: "held",
      hold: { reason: "command", commands: ["Codex"] },
    });
  });

  describe("with an agent of its own", () => {
    const CODEX = {
      id: "codex",
      model: "gpt-5",
      effort: "low",
      permissionMode: "ask",
      fastMode: false,
    } as const;

    beforeEach(() => {
      bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
        { folder: "review", text: "" },
      ]);
      bed.putFlow(
        "report",
        `${REPORT}\n  - id: check\n    skill: review\n  - id: own\n    skill: review\n    agent: claude\n`,
      );
    });

    it("plays with it the steps that name none, and keeps it when it is changed without one", async () => {
      fakeShellOf(bed.module).runnables.add(FAKE_CODEX);
      const { id } = await createAutomation(bed, { agent: CODEX });
      await trustScripts(bed);

      const run = await runAutomation(bed, id);

      const snapshot = await playedBy(run.task?.id);
      expect(snapshot.steps.slice(2)).toMatchObject([
        { agent: "codex", model: "gpt-5", effort: "low" },
        { agent: "claude" },
      ]);
      expect(snapshot.launch).toMatchObject({
        agent: "codex",
        permissionMode: "ask",
      });

      const { automation } = await bed.automations.update({
        id,
        name: "Weekly report",
        flow: { level: "project", name: "report" },
        repoId: bed.repoId,
        launchText: null,
        inputs: { client: "acme" },
        agent: null,
        cron: "0 8 * * *",
      });
      expect(automation).toMatchObject({ name: "Weekly report", agent: CODEX });
    });

    it("runs with the default agent of the device when it keeps none", async () => {
      const { id, agent } = await createAutomation(bed);
      await trustScripts(bed);

      const run = await runAutomation(bed, id);

      const snapshot = await playedBy(run.task?.id);
      expect(agent).toBeNull();
      expect(snapshot.steps[2]).toMatchObject({ agent: "claude" });
      expect(snapshot.launch).toMatchObject({ agent: "claude" });
    });

    it("follows the default agent chosen since it was written", async () => {
      fakeShellOf(bed.module).runnables.add(FAKE_CODEX);
      const { id } = await createAutomation(bed);
      await trustScripts(bed);
      await bed.module
        .get(PreferenceService, { strict: false })
        .set("defaultAgent", "codex");

      const run = await runAutomation(bed, id);

      const snapshot = await playedBy(run.task?.id);
      expect(snapshot.steps.slice(2)).toMatchObject([
        { agent: "codex", model: "default" },
        { agent: "claude" },
      ]);
      expect(snapshot.launch).toMatchObject({ agent: "codex" });
    });

    it.each([
      ["codex", "Codex"],
      ["later", "later"],
    ])(
      "holds the run and names %s when it is not there",
      async (agent, label) => {
        const { id } = await createAutomation(bed, {
          agent: { ...CODEX, id: agent },
        });
        await trustScripts(bed);

        expect(await runAutomation(bed, id)).toMatchObject({
          status: "held",
          hold: { reason: "command", commands: [label] },
        });
        expect(await tasks.liveIds()).toEqual([]);
      },
    );

    it("pauses, and says why, on a step its agent cannot play", async () => {
      fakeShellOf(bed.module).runnables.add(FAKE_CODEX);
      bed.putFlow("report", `${REPORT}\n  - id: check\n    workflow: check\n`);
      bed.flowDisk.putScripts(FLOW_BED_ROOT, {
        "scripts/fetch.sh": "#!/bin/sh\necho fetch\n",
        ".verdikt/flows/check.js": "export const meta = {};\n",
      });
      const { id } = await createAutomation(bed, { agent: CODEX });
      await trustScripts(bed);

      await runAutomation(bed, id);

      expect((await bed.automations.get(id))?.pause).toMatchObject({
        reason: "flow-broken",
        problem: expect.stringContaining("but Codex can't run a workflow"),
      });
    });
  });

  it("holds the run when the keychain cannot be read, and pauses once the secret answer is gone", async () => {
    const { id } = await createAutomation(bed, {
      inputs: { client: "acme", token: SECRET },
    });
    await trustScripts(bed);
    const secrets = bed.module.get(FlowSecretService);
    const read = vi
      .spyOn(secrets, "keptInputs")
      .mockResolvedValue({ state: "unreadable" });

    expect(await runAutomation(bed, id)).toMatchObject({
      status: "held",
      hold: { reason: "secret", secrets: ["token"] },
    });

    read.mockRestore();
    await secrets.forgetKeptInputs(id);
    await runAutomation(bed, id);
    expect(await bed.automations.get(id)).toMatchObject({
      pause: { reason: "input-missing", inputs: [{ name: "token" }] },
      secretInputs: [{ name: "token", kept: false }],
    });
  });

  it("moves an answer the flow now calls secret out of the database", async () => {
    const { id } = await createAutomation(bed);
    bed.putFlow(
      "report",
      REPORT.replace("required: true,", "required: true, secret: true,"),
    );
    await trustScripts(bed);

    expect(await runAutomation(bed, id)).toMatchObject({ status: "working" });
    expect(await bed.automations.get(id)).toMatchObject({
      inputs: {},
      secretInputs: [{ name: "client", kept: true }],
    });
  });

  it("starts an approved run a stop cut, even while the one before it works", async () => {
    const { id } = await createAutomation(bed);
    const held = await runAutomation(bed, id);
    await trustScripts(bed);
    vi.spyOn(bed.module.get(RepoService), "freshStart").mockRejectedValue(
      new Error("the app stopped here"),
    );
    stopWritingAfterTheReservation();
    await bed.automations.approve({
      id: held.id,
      shown: [],
      shownTools: [],
      shownFlowTrusts: [],
    });
    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          message: "a run of an automation could not be launched",
        }),
      );
    });

    expect(await occurrences.getById(held.id)).toMatchObject({
      state: "starting",
      isApproved: true,
    });
    await reopened();
    expect(await occurrences.getById(held.id)).toMatchObject({
      state: "started",
    });
  });

  it("leaves the newest run held when an older one is tried again and held too", async () => {
    const { id } = await createAutomation(bed);
    const older = await runAutomation(bed, id);
    const repos = bed.module.get(RepoService);
    const release = Promise.withResolvers<boolean>();
    vi.spyOn(repos, "freshStart").mockReturnValueOnce(release.promise);
    bed.clock.advance(1000);
    const newer = await bed.automations.runNow(id);
    await bed.automations.approve({
      id: older.id,
      shown: [],
      shownTools: [],
      shownFlowTrusts: [],
    });
    release.resolve(true);

    await vi.waitFor(async () => {
      expect(await occurrences.getById(older.id)).toMatchObject({
        state: "skipped",
        reason: "replaced",
      });
    });
    expect(await occurrences.getById(newer?.id ?? "")).toMatchObject({
      state: "held",
    });
  });

  it("starts with the answer corrected while the base was fetched", async () => {
    const { id } = await createAutomation(bed);
    await trustScripts(bed);
    const release = Promise.withResolvers<boolean>();
    vi.spyOn(bed.module.get(RepoService), "freshStart").mockReturnValueOnce(
      release.promise,
    );
    const create = vi.spyOn(tasks, "create");
    const run = await bed.automations.runNow(id);
    bed.clock.advance(1000);
    await bed.automations.update({
      id,
      name: "Client report",
      flow: { level: "project", name: "report" },
      repoId: bed.repoId,
      launchText: null,
      inputs: { client: "contoso" },
      agent: null,
      cron: "0 8 * * *",
    });
    release.resolve(true);
    await runOnceLaunched(bed, run?.id ?? "");

    expect(create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ inputs: { client: "contoso" } }),
      expect.anything(),
    );
  });

  describe("with a remote", () => {
    const UPSTREAM = "refs/remotes/upstream/main";
    let id: string;

    beforeEach(async () => {
      bed.git.addRepository({
        root: FLOW_BED_ROOT,
        userName: "Ada",
        branches: ["main"],
        remotes: { origin: ["main"], upstream: ["main"] },
      });
      bed.git.commitBranch({
        root: FLOW_BED_ROOT,
        ref: UPSTREAM,
        commit: "b".repeat(40),
        tree: {
          ".verdikt/flows/report.yaml": REPORT,
          "scripts/fetch.sh": "#!/bin/sh\necho fetch\n",
        },
      });
      ({ id } = await createAutomation(bed));
    });

    it("fetches its repo once, for the flow it reads and the worktree it makes", async () => {
      await trustScripts(bed);
      const fetch = fetched();

      const run = await runAutomation(bed, id);

      await worktreeMade(run.task?.id);
      expect(remotesOf(fetch)).toEqual(["origin"]);
    });

    it("fetches the remote of the start branch the user chose once, and origin only behind its worktree", async () => {
      await trustScripts(bed);
      await chooseStartBranch(bed, { repoId: bed.repoId, ref: UPSTREAM });
      const fetch = fetched();

      const run = await runAutomation(bed, id);

      await worktreeMade(run.task?.id);
      expect(remotesOf(fetch)).toEqual(["upstream", "origin"]);
    });

    it("fetches again a remote that failed, and starts even when it fails twice", async () => {
      await trustScripts(bed);
      const fetch = fetched().mockResolvedValue(false);

      const run = await runAutomation(bed, id);

      await worktreeMade(run.task?.id);
      expect(run).toMatchObject({ status: "working" });
      expect(remotesOf(fetch)).toEqual(["origin", "origin"]);
    });

    it("fetches again when it is approved later", async () => {
      const held = await runAutomation(bed, id);
      expect(held).toMatchObject({ status: "held" });
      await trustScripts(bed);
      const fetch = fetched();
      bed.clock.advance(5 * 60 * 60 * 1000);

      await bed.automations.approve({
        id: held.id,
        shown: [],
        shownTools: [],
        shownFlowTrusts: [],
      });

      const run = await runOnceLaunched(bed, held.id);
      await worktreeMade(run.task?.id);
      expect(remotesOf(fetch)).toEqual(["origin"]);
    });

    it("joins the fetch of its repo already under way", async () => {
      await trustScripts(bed);
      const release = Promise.withResolvers<boolean>();
      const fetch = fetched().mockReturnValueOnce(release.promise);
      const repos = bed.module.get(RepoService);
      const repo = await repos.get(bed.repoId);
      const fresh = vi.spyOn(repos, "freshStart");
      const other = repos.freshStart(repo, null);
      const run = await bed.automations.runNow(id);
      await vi.waitFor(() => {
        expect(fresh).toHaveBeenCalledTimes(2);
      });
      await setImmediate();
      release.resolve(true);
      await other;

      const launched = await runOnceLaunched(bed, run?.id ?? "");

      await worktreeMade(launched.task?.id);
      expect(remotesOf(fetch)).toEqual(["origin"]);
    });
  });

  it("starts nothing for an automation removed while its run was starting", async () => {
    const { id } = await createAutomation(bed);
    await trustScripts(bed);
    const repos = bed.module.get(RepoService);
    const release = Promise.withResolvers<boolean>();
    vi.spyOn(repos, "freshStart").mockReturnValue(release.promise);
    const run = await bed.automations.runNow(id);

    await bed.automations.remove(id);
    release.resolve(true);

    await vi.waitFor(async () => {
      expect(await occurrences.getById(run?.id ?? "")).toMatchObject({
        state: "skipped",
        reason: "by-you",
      });
    });
    expect(await tasks.liveIds()).toEqual([]);
  });
});
