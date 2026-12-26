import { spawnSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { EventBus, ofType } from "@nestjs/cqrs";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import { AnswerStepCommand } from "@repo/core/modules/flow/commands/answer-step/answer-step.command";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import type { FlowAgainFrom } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { CountRunCodesQuery } from "@repo/core/modules/flow/queries/count-run-codes/count-run-codes.query";
import { GetRunAgainQuery } from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { GetRunCodeFileQuery } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.query";
import { GetRunCodeQuery } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.query";
import { ListRunCodesQuery } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.query";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  addFlowSession,
  createFlowTask,
  realFlowDisks,
} from "@repo/core/test-utils/flow-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  firstSessionOf,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { realVariantDisk } from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GIT_WAIT = { timeout: 10_000 };
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000018";

const ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

const JUDGE = ".claude/skills/judge/SKILL.md";

const SHIP = ".verdikt/flows/ship.yaml";

const PLAN_AND_CODE = `steps:
  - run: ./scripts/plan.sh
  - run: ./scripts/code.sh
`;

const COMPARE = `steps:
  - run: ./scripts/code.sh
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one?
  - run: ./scripts/check.sh
`;

const FILES = {
  "app.ts": "start\n",
  "scripts/plan.sh": "#!/bin/sh\nexit 0\n",
  "scripts/code.sh": "#!/bin/sh\nexit 0\n",
  "scripts/check.sh": "#!/bin/sh\nexit 0\n",
  [SHIP]: PLAN_AND_CODE,
  ".verdikt/flows/compare.yaml": COMPARE,
};

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync("git", args, { cwd, env: ENV });
  if (ran.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(ran.stderr)}`);
  }
  return String(ran.stdout).trimEnd();
}

async function put(folder: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
    if (path.endsWith(".sh")) {
      await chmod(join(folder, path), 0o755);
    }
  }
}

describe("the code of a flow run, on this device's git and disk", () => {
  let top: string;
  let repo: string;
  let repoId: string;
  let root: string;
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let flows: FlowService;
  let started: FlowScriptStepStartedEvent[];

  function textOf(path: string): Promise<string | null> {
    return readFile(join(root, path), "utf8").catch(() => null);
  }

  function branchNow(): string {
    return git(root, "branch", "--show-current");
  }

  async function branchShown(): Promise<string | null | undefined> {
    const tasks = await bed.module.get(TaskService).summaries();
    return tasks.find(({ taskId }) => taskId === TASK_ID)?.branch;
  }

  function runsNow(): Promise<FlowRunAggregate[]> {
    return bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .ofTasks([TASK_ID]);
  }

  async function runOf(key: string): Promise<FlowRunAggregate> {
    return vi.waitUntil(
      async () => (await runsNow()).find((run) => run.key === key),
      GIT_WAIT,
    );
  }

  async function launched(prompt: string): Promise<void> {
    await createFlowTask(
      { commands: bed.commands, repoId },
      {
        startRef: null,
        inputs: null,
        from: "base",
        orgId: null,
        id: TASK_ID,
        prompt,
        session: firstSessionOf(TASK_ID),
      },
    );
    const place = await vi.waitUntil(
      () => bed.module.get(WorktreeService).placeOf(TASK_ID),
      GIT_WAIT,
    );
    root = place.path;
  }

  async function step(
    count: number,
    files: Record<string, string> = {},
  ): Promise<FlowScriptStepStartedEvent["props"]> {
    const { props } = await vi.waitUntil(() => started[count - 1], GIT_WAIT);
    await flows.codeKept(props);
    await put(root, files);
    await flows.scriptStepEnded({
      runId: props.runId,
      seq: props.seq,
      status: "success",
      outputs: {},
    });
    return props;
  }

  async function over(key: string): Promise<FlowRunAggregate> {
    return vi.waitUntil(async () => {
      const run = await runOf(key);
      return run.isOver() ? run : null;
    }, GIT_WAIT);
  }

  async function shipped(): Promise<FlowRunAggregate> {
    await launched("/ship");
    await step(1, { "plan.ts": "planned\n" });
    await step(2, { "code.ts": "coded\n", "app.ts": "coded\n" });
    return over("r1");
  }

  function again(run: FlowRunAggregate, from: FlowAgainFrom = "worktree") {
    return bed.commands.execute(
      new RunFlowAgainCommand({ runId: run.id, from, ab: null }),
    );
  }

  async function codeOf(run: FlowRunAggregate) {
    const view = await bed.queries.execute(
      new GetRunAgainQuery({ runId: run.id, from: "worktree" }),
    );
    return view.code;
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-run-code-")));
    repo = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", repo);
    await put(repo, FILES);
    git(repo, "add", "--all");
    git(repo, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      imports: [CoreVariantModule],
      overrides: [
        ...realGitAndDisk({
          processes: processes.service,
          path: ENV.PATH,
          keptDocuments: join(top, "archived-documents"),
          env: ENV,
        }),
        ...realFlowDisks(),
        realVariantDisk(processes.service),
      ],
    });
    repoId = await bed.seedRepo(repo);
    flows = bed.module.get(FlowService);
    started = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => started.push(event));
    const trust = bed.module.get(TrustService);
    for (const [script, content] of Object.entries(FILES)) {
      if (script.endsWith(".sh")) {
        await trust.approve({
          root: repo,
          script,
          content,
          fingerprint: trust.fingerprintOf(content),
        });
      }
    }
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  const CHANGED = PLAN_AND_CODE.replace("code.sh", "check.sh");

  it("starts a run that goes back on its own branch, from the files before the step, with the changed flow", async () => {
    const first = await shipped();
    const branch = branchNow();
    await put(root, { [SHIP]: CHANGED, "loose.ts": "by hand\n" });

    await expect(codeOf(first)).resolves.toEqual({
      current: branch,
      branch: `${branch}-run-2`,
      start: "before",
      checkpoints: ["plan", "code"],
      blocked: null,
    });
    await again(first);

    expect(branchNow()).toBe(`${branch}-run-2`);
    await expect.poll(branchShown, { timeout: 5_000 }).toBe(`${branch}-run-2`);
    expect(await textOf("plan.ts")).toBe("planned\n");
    expect(await textOf("code.ts")).toBeNull();
    expect(await textOf("app.ts")).toBe("start\n");
    expect(await textOf("loose.ts")).toBeNull();
    expect(await textOf(SHIP)).toBe(CHANGED);
    await expect(
      bed.module.get(CheckpointService).branchesOf([TASK_ID]),
    ).resolves.toEqual([
      { taskId: TASK_ID, runKey: "r1", branch },
      { taskId: TASK_ID, runKey: "r2", branch: `${branch}-run-2` },
    ]);
  });

  it("answers the code of each run by the id of the run, and the lines two runs do not share", async () => {
    const first = await shipped();
    const branch = branchNow();
    await put(root, { [SHIP]: CHANGED });
    await again(first);
    await put(root, { "app.ts": "coded otherwise\n" });
    const second = await runOf("r2");
    const { queries } = bed;

    await expect(
      queries.execute(new ListRunCodesQuery({ taskId: TASK_ID })),
    ).resolves.toEqual([
      { runId: first.id, branch, source: "checkpoint" },
      { runId: second.id, branch: `${branch}-run-2`, source: "worktree" },
    ]);
    await expect(
      queries.execute(new CountRunCodesQuery({ taskId: TASK_ID })),
    ).resolves.toEqual([
      expect.objectContaining({ runId: first.id, files: 4 }),
      expect.objectContaining({ runId: second.id, files: 3 }),
    ]);
    const asked = { taskId: TASK_ID, runId: second.id, against: first.id };
    const code = await queries.execute(new GetRunCodeQuery(asked));
    expect(code?.files.map(({ path }) => path)).toEqual(["app.ts", "code.ts"]);
    const { from = "", to = "" } = code ?? {};
    await expect(
      queries.execute(
        new GetRunCodeFileQuery({ taskId: TASK_ID, from, to, path: "app.ts" }),
      ),
    ).resolves.toEqual({
      kind: "lines",
      diff: {
        added: 1,
        removed: 1,
        lines: [
          { change: "removed", before: 1, after: null, text: "coded" },
          { change: "added", before: null, after: 1, text: "coded otherwise" },
        ],
      },
    });
    await expect(
      queries.execute(new GetRunCodeQuery({ ...asked, against: "gone" })),
    ).resolves.toBeNull();
  });

  it("takes a modified skill of the project along, not committed", async () => {
    await put(repo, {
      [SHIP]: `steps:
  - run: ./scripts/plan.sh
  - skill: judge
`,
      [JUDGE]: "# Judge\n\nAs committed.\n",
    });
    git(repo, "add", "--all");
    git(repo, "commit", "--quiet", "-m", "judge");
    await launched("/ship");
    await step(1, { "plan.ts": "planned\n" });
    const first = await vi.waitUntil(async () => {
      const run = await runOf("r1");
      return run.steps.length > 1 ? run : null;
    }, GIT_WAIT);
    await vi.waitUntil(async () => {
      const taken = await bed.module
        .get(CheckpointService)
        .ofRun({ taskId: TASK_ID, runKey: "r1" });
      return taken.some(({ seq }) => seq === first.steps[1]?.seq);
    }, GIT_WAIT);
    await bed.commands.execute(new StopRunCommand({ runId: first.id }));
    await over("r1");
    const branch = branchNow();
    await put(root, { [JUDGE]: "# Judge\n\nModified.\n", "loose.ts": "x\n" });

    await again(first);

    expect(branchNow()).toBe(`${branch}-run-2`);
    expect(await textOf("loose.ts")).toBeNull();
    expect(await textOf(JUDGE)).toBe("# Judge\n\nModified.\n");
    expect(git(root, "status", "--porcelain", ".claude")).toBe(` M ${JUDGE}`);
    expect(git(root, "show", `HEAD:${JUDGE}`)).toContain("As committed.");
  });

  it("stays on the branch, with the files there, when steps are only added at the end", async () => {
    const first = await shipped();
    const branch = branchNow();
    await put(root, {
      [SHIP]: `${PLAN_AND_CODE}  - run: ./scripts/check.sh\n`,
      "loose.ts": "by hand\n",
    });

    await expect(codeOf(first)).resolves.toMatchObject({ start: "stays" });
    await again(first);

    await runOf("r2");
    expect(branchNow()).toBe(branch);
    expect(await textOf("code.ts")).toBe("coded\n");
    expect(await textOf("loose.ts")).toBe("by hand\n");
  });

  it("refuses to go back while a session of the task works, naming it, and changes nothing", async () => {
    const first = await shipped();
    const branch = branchNow();
    await put(root, { [SHIP]: CHANGED });
    await addFlowSession(bed, {
      ...firstSessionOf(TASK_ID),
      id: "0190a3c2-7b1e-7c00-8000-0000000000aa",
      taskId: TASK_ID,
      prompt: "Tidy up",
    });
    const sessions = bed.module.get(SessionService);
    const views = (await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? [];
    vi.spyOn(sessions, "forTasks").mockResolvedValue(
      new Map([
        [TASK_ID, views.map((view) => ({ ...view, status: "working" }))],
      ]),
    );

    await expect(again(first)).rejects.toThrow(
      "The session “Tidy up” is at work in this task: wait for its end or stop it first.",
    );

    expect(branchNow()).toBe(branch);
    expect(await textOf("code.ts")).toBe("coded\n");
    expect(await runsNow()).toHaveLength(1);
  });

  it("puts the files back at the next launch when Verdikt closed before the run was saved", async () => {
    const first = await shipped();
    const branch = branchNow();
    await put(root, { [SHIP]: CHANGED, "loose.ts": "by hand\n" });
    const runs = bed.module.get<symbol, FlowRunRepositoryPort>(
      FLOW_RUN_REPOSITORY,
    );
    const saving = Promise.withResolvers<void>();
    vi.spyOn(runs, "save").mockImplementationOnce(() => {
      saving.resolve();
      return new Promise(() => {});
    });
    void again(first);
    await saving.promise;
    expect(branchNow()).toBe(`${branch}-run-2`);
    await expect.poll(branchShown, { timeout: 5_000 }).toBe(`${branch}-run-2`);

    await flows.onApplicationBootstrap();

    expect(branchNow()).toBe(branch);
    await expect.poll(branchShown, { timeout: 5_000 }).toBe(branch);
    expect(await textOf("code.ts")).toBe("coded\n");
    expect(await textOf("loose.ts")).toBe("by hand\n");
    expect(git(root, "branch", "--list", "*-run-2")).toBe("");
    await expect(
      bed.module.get(CheckpointService).wasPutBack(TASK_ID),
    ).resolves.toBe(true);
  });

  async function chosen(run: FlowRunAggregate, answer: string): Promise<void> {
    const seq = await vi.waitUntil(async () => {
      const now = (await runsNow()).find(({ id }) => id === run.id);
      return now?.steps.find(
        (one) => one.stepId === "pick" && one.isIn("suspended"),
      )?.seq;
    }, GIT_WAIT);
    await bed.commands.execute(
      new AnswerStepCommand({ runId: run.id, seq, answer, fields: {} }),
    );
  }

  it("puts back the code of the variant a run 2 chooses instead of the first one", async () => {
    await launched("/compare");
    await step(1, { "app.ts": "careful\n", "careful.ts": "c\n" });
    await step(2, { "app.ts": "terse\n", "terse.ts": "t\n" });
    await chosen(await runOf("r1"), "careful");
    await step(3, { "checked.ts": "checked\n" });
    const first = await over("r1");
    expect(await textOf("app.ts")).toBe("careful\n");
    await put(root, {
      ".verdikt/flows/compare.yaml": COMPARE.replace(
        "Which one?",
        "Which one now?",
      ),
    });

    await again(first);
    await chosen(await runOf("r2"), "terse");
    await vi.waitUntil(() => started[3], GIT_WAIT);

    expect(await textOf("app.ts")).toBe("terse\n");
    expect(await textOf("terse.ts")).toBe("t\n");
    expect(await textOf("careful.ts")).toBeNull();
    expect(await textOf("checked.ts")).toBeNull();
  });
});
