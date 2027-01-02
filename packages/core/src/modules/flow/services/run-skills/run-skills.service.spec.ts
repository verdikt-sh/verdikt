import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { flowSnapshotJson } from "@repo/core/modules/flow/mappers/flow-snapshot.mapper";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { GetRunAgainQuery } from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import { RunSkillsService } from "@repo/core/modules/flow/services/run-skills/run-skills.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FAKE_HOME,
  type FakeTree,
  FLOW_BED_ROOT,
  type FlowBed,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import { keepPlugin } from "@repo/core/test-utils/skill-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const ADDED_ID = "0190a3c2-7b1e-7c00-9000-0000000000a2";
const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const PROJECT_SKILLS = `${FLOW_BED_ROOT}/.claude/skills`;
const PERSONAL_SKILLS = "/fake/home/.claude/skills";
const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const PAIR = "steps:\n  - skill: judge\n  - skill: judge\n";
const PLUGIN_DIR = /--plugin-dir (?<folder>\/fake\/run-skills\/\S+)/u;
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
const CHOICES = {
  agent: null,
  model: "opus",
  effort: "high",
  permissionMode: "ask",
  fastMode: false,
} as const;

function withoutVersions(snapshot: string): string {
  return snapshot.replaceAll(
    /"skillVersions":\[[^\]]*\]/gu,
    '"skillVersions":[]',
  );
}

function gone(skill: string): string {
  return `There is no skill /${skill} to run here: pick another one.`;
}

describe("the skills a flow run freezes", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.flowDisk.put(FLOWS, [{ name: "pair", text: PAIR }]);
    skillIs(PROJECT_SKILLS, "launched");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function skillIs(folder: string, text: string): void {
    bed.skillDisk.put(folder, [{ folder: "judge", text }]);
  }

  function onBase(tree: FakeTree): void {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({ root: FLOW_BED_ROOT, commit: COMMIT, tree });
  }

  async function launched(
    prompt = "/pair the login",
    {
      from = "base",
      inputs = null,
    }: {
      from?: "base" | "local";
      inputs?: Record<string, string> | null;
    } = {},
  ): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      id: TASK_ID,
      orgId: null,
      prompt,
      from,
      inputs,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(runOf(SESSION_ID)).resolves.not.toBeNull();
    });
  }

  async function picks(
    skill: string,
    prompt = "/pick",
  ): Promise<string | null> {
    const { refused } = await bed.queries.execute(
      new PrepareFlowQuery({
        startRef: null,
        repoId: bed.repoId,
        prompt,
        choices: CHOICES,
        inputs: { skill },
        from: "base",
        taskId: null,
      }),
    );
    return refused;
  }

  async function againReasons(runId: string): Promise<string[]> {
    const view = await bed.queries.execute(
      new GetRunAgainQuery({ runId, from: null }),
    );
    return view.rows.map(({ reason }) => reason);
  }

  async function endedRun(): Promise<string> {
    const runId = (await runOf(SESSION_ID))?.id ?? "";
    await secondStep();
    await bed.commands.execute(new StopRunCommand({ runId }));
    return runId;
  }

  function runOf(sessionId: string): Promise<FlowRunAggregate | null> {
    return bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(sessionId);
  }

  async function argsOf(sessionId: string): Promise<string[]> {
    let args: string[] = [];
    await bed.module.get(SessionService).start({ sessionId }, (start) => {
      args = start.args;
      return Promise.resolve(null);
    });
    return args;
  }

  async function startOf(
    sessionId: string,
  ): Promise<{ prompt: string; skill: string | null; folder: string }> {
    const args = await argsOf(sessionId);
    const folder = PLUGIN_DIR.exec(args.join(" "))?.groups?.folder ?? "";
    return {
      prompt: args.at(-1) ?? "",
      skill: bed.skillStore.fileIn(folder, "skills/judge/SKILL.md"),
      folder,
    };
  }

  async function launchedBefore(
    skillVersions: (text: string) => string,
  ): Promise<void> {
    await launched();
    const db = bed.module.get<symbol, FlowDb>(FLOW_DB);
    const { flow_snapshot: snapshot } = await db
      .selectFrom("flow_run")
      .select("flow_snapshot")
      .executeTakeFirstOrThrow();
    await db
      .updateTable("flow_run")
      .set({
        flow_name: "northwind:pair",
        flow_level: "organisation",
        flow_source: null,
        flow_snapshot: skillVersions(
          snapshot
            .replaceAll('"skill":"judge"', '"skill":"northwind:judge"')
            .replaceAll('"name":"pair"', '"name":"northwind:pair"'),
        ),
      })
      .execute();
  }

  function allRuns(): FlowRunRepositoryPort {
    return bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
  }

  function forgetUnused(): Promise<void> {
    return bed.module.get(RunSkillsService).forgetUnused();
  }

  function daysGoBy(): void {
    vi.setSystemTime(Date.now() + TWO_DAYS_MS);
    bed.clock.set(new Date());
  }

  async function addedRun(): Promise<void> {
    await addFlowSession(bed, {
      ...CHOICES,
      id: ADDED_ID,
      taskId: TASK_ID,
      prompt: "/pair the logout",
    });
    await vi.waitFor(async () => {
      await expect(runOf(ADDED_ID)).resolves.not.toBeNull();
    });
  }

  async function secondStep(): Promise<string> {
    await bed.commands.execute(
      new NextStepCommand({ sessionId: SESSION_ID, fromStep: 0 }),
    );
    return (await runOf(SESSION_ID))?.stepAt(1)?.sessionId ?? "";
  }

  it("runs every step with the skill of the launch, though it is edited meanwhile, and takes its plugin away at the end", async () => {
    await launched();
    const first = await startOf(SESSION_ID);
    skillIs(PROJECT_SKILLS, "edited");

    const second = await startOf(await secondStep());

    expect(first).toMatchObject({
      prompt: "/verdikt-flow:judge the login",
      skill: "launched",
    });
    expect(second).toEqual(first);
    const run = await runOf(SESSION_ID);
    expect(run?.snapshot.skillVersions).toEqual([
      {
        skill: "judge",
        level: "project",
        digest: expect.stringMatching(/^[0-9a-f]{64}$/u),
      },
    ]);
    await bed.commands.execute(new StopRunCommand({ runId: run?.id ?? "" }));
    await vi.waitFor(() => {
      expect(bed.skillStore.openPlugins()).toEqual([]);
    });
  });

  it("gives a flow of the repo the skill of the repo, though a personal one has its name", async () => {
    skillIs(PERSONAL_SKILLS, "personal");

    await launched();

    await expect(startOf(SESSION_ID)).resolves.toMatchObject({
      skill: "launched",
    });
  });

  it("gives a personal flow the personal skill, though the repo has one of its name", async () => {
    skillIs(PERSONAL_SKILLS, "personal");
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "mine", text: PAIR },
    ]);

    await launched("/mine the login");

    await expect(startOf(SESSION_ID)).resolves.toMatchObject({
      skill: "personal",
    });
  });

  it.each([
    { from: "base", skill: "of the base" },
    { from: "local", skill: "launched" },
  ] as const)(
    "gives the $from version of a flow the skill beside it",
    async ({ from, skill }) => {
      onBase({
        ".verdikt/flows/pair.yaml": `${PAIR}# base\n`,
        ".claude/skills/judge/SKILL.md": "of the base",
      });

      await launched("/pair the login", { from });

      await expect(startOf(SESSION_ID)).resolves.toMatchObject({ skill });
    },
  );

  it.each([
    { from: "base", skill: "of the base" },
    { from: "local", skill: "launched" },
  ] as const)(
    "gives a flow added to a task from its $from version the skill beside it",
    async ({ from, skill }) => {
      onBase({
        ".verdikt/flows/pair.yaml": PAIR,
        ".claude/skills/judge/SKILL.md": "of the base",
      });
      await launched();

      await addFlowSession(bed, {
        ...CHOICES,
        id: ADDED_ID,
        taskId: TASK_ID,
        prompt: "/pair the logout",
        from,
      });

      await vi.waitFor(async () => {
        await expect(startOf(ADDED_ID)).resolves.toMatchObject({ skill });
      });
    },
  );

  it("gives a sub-flow the skills its parent froze for it", async () => {
    bed.flowDisk.put(FLOWS, [
      { name: "pair", text: PAIR },
      { name: "both", text: "steps:\n  - skill: judge\n  - flow: pair\n" },
    ]);
    await launched("/both the login");
    skillIs(PROJECT_SKILLS, "edited");
    await secondStep();

    await vi.waitFor(async () => {
      const parent = await runOf(SESSION_ID);
      const [child] = await bed.module
        .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
        .childrenOf([parent?.id ?? ""]);
      await expect(
        startOf(child?.currentStep()?.sessionId ?? ""),
      ).resolves.toMatchObject({ skill: "launched" });
    });
  });

  it("keeps one copy of a version two runs share, until no run needs it", async () => {
    await launched();
    await addFlowSession(bed, {
      ...CHOICES,
      id: ADDED_ID,
      taskId: TASK_ID,
      prompt: "/pair the logout",
    });
    await vi.waitFor(async () => {
      await expect(runOf(ADDED_ID)).resolves.not.toBeNull();
    });
    const cleaned = async () => {
      bed.clock.set(new Date(Date.now() + TWO_DAYS_MS));
      await bed.module.get(RunSkillsService).forgetUnused();
      return bed.skillStore.digests();
    };
    expect(bed.skillStore.digests()).toHaveLength(1);
    await expect(cleaned()).resolves.toHaveLength(1);

    const runs = bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    for (const sessionId of [SESSION_ID, ADDED_ID]) {
      const run = await runOf(sessionId);
      if (run !== null) {
        await runs.delete(run);
      }
    }

    await expect(cleaned()).resolves.toEqual([]);
  });

  async function leftUnused(): Promise<void> {
    await launched();
    const run = await runOf(SESSION_ID);
    if (run !== null) {
      await allRuns().delete(run);
    }
    daysGoBy();
  }

  describe("when the versions no run needs are forgotten", () => {
    const EMPTY_SNAPSHOT = flowSnapshotJson(
      new StepIdDomainService(),
    ).stringify({
      name: "ship",
      argument: "",
      argumentSecret: false,
      labels: [],
      inputs: [],
      steps: [],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      toolTrust: null,
      outside: null,
    });

    async function haveRuns(
      count: number,
      snapshotOf: (index: number) => string = () => EMPTY_SNAPSHOT,
    ): Promise<void> {
      const at = new Date();
      await bed.module
        .get<symbol, FlowDb>(FLOW_DB)
        .insertInto("flow_run")
        .values(
          Array.from({ length: count }, (_, index) => ({
            id: `0190a3c2-7b1e-7c00-a000-${String(index).padStart(12, "0")}`,
            task_id: TASK_ID,
            flow_name: "ship",
            flow_level: "project" as const,
            flow_repo_path: FLOW_BED_ROOT,
            flow_snapshot: snapshotOf(index),
            status: "success" as const,
            started_at: at,
            updated_at: at,
          })),
        )
        .execute();
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("keeps the one a run starts to use once every run was read, though the computer slept before the end", async () => {
      await leftUnused();
      const read = allRuns().recordedAfter.bind(allRuns());
      let started = false;
      vi.spyOn(allRuns(), "recordedAfter").mockImplementation(async (page) => {
        const found = await read(page);
        if (found.length === 0 && !started) {
          started = true;
          await addedRun();
          daysGoBy();
        }
        return found;
      });

      await forgetUnused();

      expect(started).toBe(true);
      expect(bed.skillStore.digests()).toHaveLength(1);
      await expect(startOf(ADDED_ID)).resolves.toMatchObject({
        skill: "launched",
      });
    });

    it("lets the host answer other calls while it reads the runs", async () => {
      await leftUnused();
      await haveRuns(120);
      const seen = { done: false, answeredBefore: false };
      const read = allRuns().recordedAfter.bind(allRuns());
      vi.spyOn(allRuns(), "recordedAfter").mockImplementation(async (page) => {
        const found = await read(page);
        seen.done = found.length === 0;
        return found;
      });
      setImmediate(() => {
        seen.answeredBefore = !seen.done;
      });

      await forgetUnused();
      await eventLoopTurn();

      expect(seen).toEqual({ done: true, answeredBefore: true });
      expect(bed.skillStore.digests()).toEqual([]);
    });

    it("forgets nothing while a run cannot be read, wherever it is in the list", async () => {
      await leftUnused();
      await haveRuns(120, (index) =>
        index === 110 ? "{not json" : EMPTY_SNAPSHOT,
      );

      await forgetUnused();

      expect(bed.skillStore.digests()).toHaveLength(1);
    });

    it("forgets nothing when the host stops before every run was read", async () => {
      await leftUnused();
      await haveRuns(120);

      const forgetting = forgetUnused();
      await bed.module.get(RunSkillsService).beforeApplicationShutdown();
      await forgetting;

      expect(bed.skillStore.digests()).toHaveLength(1);
    });
  });

  it("runs a step again when its skill changed since the earlier run", async () => {
    await launched();
    const runId = (await runOf(SESSION_ID))?.id ?? "";
    const second = await secondStep();
    await bed.commands.execute(
      new NextStepCommand({ sessionId: second, fromStep: 1 }),
    );
    await bed.commands.execute(new StopRunCommand({ runId }));
    const reasons = async () => {
      const view = await bed.queries.execute(
        new GetRunAgainQuery({ runId, from: null }),
      );
      return view.rows.map(({ reason }) => reason);
    };

    await expect(reasons()).resolves.toEqual(["unchanged", "unfinished"]);
    skillIs(PROJECT_SKILLS, "edited");

    await expect(reasons()).resolves.toEqual(["changed", "changed"]);
  });

  describe("with a skill picked at launch", () => {
    const PICK = [
      "inputs:",
      "  skill: { type: skill, required: true }",
      "steps:",
      "  - skill: ${{ inputs.skill }}",
      "    id: work",
      "    args: Go with ${{ inputs.skill }}.",
      "",
    ].join("\n");
    const TWICE = `${PICK}  - skill: \${{ inputs.skill }}\n    id: again\n`;
    const GO = "/verdikt-flow:judge Go with judge.";

    beforeEach(() => {
      bed.flowDisk.put(FLOWS, [
        { name: "pick", text: PICK },
        { name: "twice", text: TWICE },
        {
          name: "both",
          text: `${PICK}  - skill: judge\n`,
        },
        {
          name: "items",
          text: `${PICK}  - skill: other\n    foreach:\n      - { label: one, skill: judge }\n`,
        },
      ]);
      skillIs(PERSONAL_SKILLS, "personal");
    });

    it.each([
      { picked: "project/judge", level: "project", skill: "launched" },
      { picked: "personal/judge", level: "personal", skill: "personal" },
      { picked: "judge", level: "project", skill: "launched" },
      { picked: "/judge", level: "project", skill: "launched" },
    ])(
      "runs $picked as it was at the launch, though it is edited before the step starts",
      async ({ picked, level, skill }) => {
        await launched("/pick", { inputs: { skill: picked } });
        skillIs(PROJECT_SKILLS, "edited");
        skillIs(PERSONAL_SKILLS, "edited");

        await expect(startOf(SESSION_ID)).resolves.toMatchObject({
          prompt: GO,
          skill,
        });
        const run = await runOf(SESSION_ID);
        expect(run?.snapshot).toMatchObject({
          inputs: [{ name: "skill", type: "skill", value: "judge" }],
          steps: [{ id: "work", skill: "judge" }],
          skillVersions: [{ skill: "judge", level }],
        });
      },
    );

    it("takes the skill typed after the flow's name", async () => {
      await launched("/pick judge");

      await expect(startOf(SESSION_ID)).resolves.toMatchObject({ prompt: GO });
    });

    it("refuses a skill that is nowhere, or not at the level picked", async () => {
      bed.skillDisk.put(PERSONAL_SKILLS, [{ folder: "mine", text: "" }]);

      await expect(picks("nowhere")).resolves.toBe(gone("nowhere"));
      await expect(picks("project/mine")).resolves.toBe(gone("mine"));
      await expect(picks("personal/mine")).resolves.toBeNull();
      await expect(picks("mine")).resolves.toBeNull();
      await expect(picks("two words")).resolves.toBe(
        '/pick takes skill for skill, and "two words" is not one.',
      );
    });

    it.each(["/both", "/items"])(
      "refuses a pick whose name %s runs too, with another text",
      async (prompt) => {
        bed.skillDisk.put(PROJECT_SKILLS, [
          { folder: "judge", text: "launched" },
          { folder: "other", text: "launched" },
        ]);
        await expect(picks("personal/judge", prompt)).resolves.toBe(
          "/judge is two different skills in this run, one of this repo and one of yours: pick the other one, or rename one.",
        );
        await expect(picks("project/judge", prompt)).resolves.toBeNull();
      },
    );

    it.each(["project", "personal"])(
      "runs the step again once the %s skill picked was edited, and not when the other of its name was",
      async (level) => {
        await launched("/twice", { inputs: { skill: `${level}/judge` } });
        const runId = await endedRun();
        const [own, other] =
          level === "project"
            ? [PROJECT_SKILLS, PERSONAL_SKILLS]
            : [PERSONAL_SKILLS, PROJECT_SKILLS];
        skillIs(other, "edited");
        await expect(againReasons(runId)).resolves.toEqual([
          "unchanged",
          "unfinished",
        ]);

        skillIs(own, "edited");

        await expect(againReasons(runId)).resolves.toEqual([
          "changed",
          "changed",
        ]);
      },
    );

    it("counts the skills edited in the checkout as local changes of the flow, which may run any of them", async () => {
      onBase({
        ".verdikt/flows/twice.yaml": TWICE,
        ".claude/skills/judge/SKILL.md": "of the base",
      });
      await launched("/twice", { inputs: { skill: "project/judge" } });
      await expect(startOf(SESSION_ID)).resolves.toMatchObject({
        skill: "of the base",
      });
      const runId = await endedRun();
      const viewed = async (from: "base" | "local") => {
        const { rows } = await bed.queries.execute(
          new GetRunAgainQuery({ runId, from }),
        );
        return rows.map(({ reason }) => reason);
      };

      await expect(viewed("base")).resolves.toEqual([
        "unchanged",
        "unfinished",
      ]);
      await expect(viewed("local")).resolves.toEqual(["changed", "changed"]);
    });
  });

  it("refuses a launch whose skill it cannot keep, saying why", async () => {
    vi.spyOn(bed.module.get(SkillService), "frozen").mockResolvedValue({
      skills: [],
      unread: [{ skill: "judge", reason: "too-big" }],
    });

    const check = await bed.queries.execute(
      new PrepareFlowQuery({
        startRef: null,
        repoId: bed.repoId,
        prompt: "/pair the login",
        choices: CHOICES,
        inputs: null,
        from: "base",
        taskId: null,
      }),
    );

    expect(check.refused).toBe(
      "Verdikt cannot keep the skill /judge for this run: its folder is over 64 MB or 5,000 files.",
    );
  });

  it("offers no variant a skill it could not keep", async () => {
    bed.flowDisk.put(FLOWS, [
      {
        name: "try",
        text: "steps:\n  - skill: judge\n    foreach: |\n      one\n",
      },
    ]);
    bed.skillDisk.put(PROJECT_SKILLS, [
      { folder: "judge", text: "launched" },
      { folder: "huge", text: "launched" },
    ]);
    const frozen = vi
      .spyOn(bed.module.get(SkillService), "frozen")
      .mockResolvedValue({
        skills: [],
        unread: [{ skill: "huge", reason: "too-big" }],
      });

    const launch = await bed.module.get(FlowService).expand({
      startRef: null,
      repoId: bed.repoId,
      prompt: "/try",
      choices: CHOICES,
      inputs: null,
      from: "base",
      taskId: null,
    });

    expect(frozen.mock.lastCall?.[0].names).toContain("huge");
    expect(launch?.refused).toBeNull();
    expect(launch?.flow.skills).toEqual(["judge"]);
  });

  describe("a run an earlier Verdikt launched with an organisation skill", () => {
    const CLONE =
      "/data/organisation-plugins/0193f5a0-7c1e-7a00-8000-000000000001/northwind/agent-skills";

    function keptOnDisk(): void {
      keepPlugin(bed.module, { namespace: "northwind", folder: CLONE });
      skillIs(`${CLONE}/skills`, "of the organisation");
    }

    it("goes on with the version the run froze, with nothing of the plugin left on the device", async () => {
      await launchedBefore((snapshot) => snapshot);

      const next = await secondStep();

      expect((await runOf(SESSION_ID))?.stepAt(1)?.status).toBe("running");
      const args = await argsOf(next);
      const folder = PLUGIN_DIR.exec(args.join(" "))?.groups?.folder ?? "";
      expect(
        bed.skillStore.fileIn(folder, "skills/northwind__judge/SKILL.md"),
      ).toBe("launched");
    });

    it("goes on from the copy of the plugin left on the device when the run froze no skill, and no other session gets it", async () => {
      await launchedBefore(withoutVersions);
      keptOnDisk();

      const next = await secondStep();

      const args = await argsOf(next);
      expect(args.join(" ")).toContain(`--plugin-dir ${CLONE}`);
      expect(args.at(-1)).toMatch(/^\/northwind:judge/u);
      await bed.commands.execute(
        new StopRunCommand({ runId: (await runOf(SESSION_ID))?.id ?? "" }),
      );
      await addFlowSession(bed, {
        ...CHOICES,
        id: ADDED_ID,
        taskId: TASK_ID,
        prompt: "/pair the logout",
      });
      expect((await argsOf(ADDED_ID)).join(" ")).not.toContain(CLONE);
    });

    it("still shows its run under the organisation flow's name, which Run again no longer finds", async () => {
      await launchedBefore((snapshot) => snapshot);
      const run = await runOf(SESSION_ID);

      await expect(
        bed.queries.execute(new GetFlowRunQuery({ sessionId: SESSION_ID })),
      ).resolves.toMatchObject({ flowName: "northwind:pair" });
      await expect(
        bed.module.get(FlowService).stepOf(SESSION_ID, 0),
      ).resolves.toMatchObject({
        flow: "northwind:pair",
        level: "organisation",
        skill: "northwind:judge",
      });
      await bed.commands.execute(new StopRunCommand({ runId: run?.id ?? "" }));
      await expect(
        bed.queries.execute(
          new GetRunAgainQuery({ runId: run?.id ?? "", from: null }),
        ),
      ).resolves.toMatchObject({ level: "organisation", flowGone: true });
      await expect(taskTitles(bed)).resolves.toHaveLength(1);
    });

    it("says why the step cannot go on when neither is left, and starts it on Retry once it is back", async () => {
      await launchedBefore(withoutVersions);

      await secondStep();

      const run = await runOf(SESSION_ID);
      expect(run?.stepAt(1)).toMatchObject({
        status: "failed",
        failure:
          "This step calls /northwind:judge, a skill this device no longer has. Start the flow again with a skill of the repo or your own.",
      });
      keptOnDisk();
      await expect(
        bed.module.get(FlowService).rerunStep({ runId: run?.id ?? "", seq: 1 }),
      ).resolves.toMatchObject({ kind: "session" });
    });
  });
});
