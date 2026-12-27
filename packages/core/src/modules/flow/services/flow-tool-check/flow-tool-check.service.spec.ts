import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { RestartRunCommand } from "@repo/core/modules/flow/commands/restart-run/restart-run.command";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import type { FlowStartTarget } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  createFlowTask,
  realFlowDisks,
  realToolDisk,
  retryTaskWorktree,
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const FLOW = ".verdikt/flows/ship.yaml";
const FETCH = ".verdikt/tools/fetch.py";
const UPLOAD = ".verdikt/tools/upload.py";
const SKILL = ".claude/skills/review/SKILL.md";
const POLISH = ".claude/skills/polish/SKILL.md";
const FEATURE = "refs/heads/ada/videos";
const CHOICES = {
  model: "haiku",
  effort: "high",
  permissionMode: "ask",
  fastMode: false,
} as const;
const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

const BASE: Readonly<Record<string, string>> = {
  [FLOW]:
    "version: 2\ntrust-tools: true\nsteps:\n  - skill: review\n    tools: [fetch]\n",
  [SKILL]: "---\nname: review\n---\nReview once.\n",
  [FETCH]: "# Fetch the videos.\nprint(1)\n",
};

const TRUSTED = { flowTrusts: true, confirmAtStart: "none" };
const ASKED = { flowTrusts: false, confirmAtStart: "none" };

function git(cwd: string, ...args: string[]): void {
  const ran = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (ran.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(ran.stderr)}`);
  }
}

async function put(place: string, files: Readonly<Record<string, string>>) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(place, path)), { recursive: true });
    await writeFile(join(place, path), text);
  }
}

function commit(place: string): void {
  git(place, "add", "--all");
  git(place, "commit", "--quiet", "-m", "work");
}

describe("the tools a run that trusts its tools finds in its worktree, in a real repo", () => {
  let top: string;
  let root: string;
  let home: string;
  let repoId: string;
  let processes: RealProcessBed;
  let bed: TaskCreationBed;

  function shareMain(): void {
    commit(root);
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  }

  async function trusted(start: FlowStartTarget): Promise<void> {
    const { questions, flowTrusts } = await bed.queries.execute(
      new PrepareFlowQuery(start),
    );
    await bed.commands.execute(
      new TrustFlowScriptsCommand({ flowTrusts, tools: [], start, questions }),
    );
  }

  async function launched({
    startRef = null,
    askToolsOf = [],
    withoutTools = [],
  }: {
    startRef?: string | null;
    askToolsOf?: string[];
    withoutTools?: string[];
  } = {}): Promise<void> {
    await createFlowTask(
      { ...bed, repoId },
      {
        id: TASK_ID,
        prompt: "/ship",
        inputs: null,
        from: "base",
        startRef,
        orgId: null,
        askToolsOf,
        withoutTools,
        session: firstSessionOf(TASK_ID, { model: "haiku", effort: "high" }),
      },
    );
  }

  async function worktree(): Promise<string> {
    return vi.waitFor(async () => {
      const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
      if (place === null) throw new Error("the worktree is not ready");
      return place.path;
    });
  }

  async function lastRun(): Promise<{ id: string; sessionId: string }> {
    const runs = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .ofTasks([TASK_ID]);
    const run = runs.toSorted((a, b) => (a.id < b.id ? 1 : -1))[0];
    return { id: run?.id ?? "", sessionId: run?.steps.at(-1)?.sessionId ?? "" };
  }

  async function playsBoth(files: Readonly<Record<string, string>>) {
    const flows = bed.module.get(FlowService);
    const path = await worktree();
    const { id, sessionId } = await lastRun();
    await flows.codeKept({ runId: id, seq: 0 });
    await put(path, files);
    await flows.next({ sessionId, fromStep: 0 });
    await flows.codeKept({ runId: id, seq: 1 });
    return { id, path };
  }

  async function restarted(runId: string, index: number): Promise<void> {
    await bed.commands.execute(new StopRunCommand({ runId }));
    await expect(
      bed.commands.execute(new RestartRunCommand({ runId, index, args: null })),
    ).resolves.not.toBeNull();
  }

  async function rulesOf(tool: string): Promise<unknown> {
    const { sessionId } = await lastRun();
    return bed.module.get(FlowService).toolRulesOf(sessionId, tool);
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-tool-check-")));
    root = join(top, "platform");
    home = join(top, "home");
    vi.stubEnv("HOME", home);
    await mkdir(root);
    await mkdir(home);
    git(root, "init", "--quiet", "--initial-branch=main");
    await put(root, BASE);
    shareMain();
    git(
      root,
      "symbolic-ref",
      "refs/remotes/origin/HEAD",
      "refs/remotes/origin/main",
    );
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      imports: [CoreVariantModule],
      overrides: [
        ...realGitAndDisk({
          processes: processes.service,
          path: SETUP_ENV.PATH,
          keptDocuments: join(top, "archived-documents"),
        }),
        ...realFlowDisks(),
        ...realToolDisk(),
      ],
    });
    ({ id: repoId } = await bed.addRepo({ root }));
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    vi.unstubAllEnvs();
    await rm(top, { recursive: true, force: true });
  });

  it("trusts the tools checked at launch, and what the run writes after", async () => {
    await launched();
    const path = await worktree();
    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);

    await put(path, { [FETCH]: "print(2)\n", [UPLOAD]: "print(1)\n" });

    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);
    await expect(rulesOf("upload")).resolves.toEqual(TRUSTED);
  });

  it("asks about the tools a worktree cut later brings, which the launch never saw", async () => {
    const blocked = join(home, "Verdikt");
    await writeFile(blocked, "");
    await launched();
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).failureOf(TASK_ID),
      ).resolves.not.toBeNull();
    });
    await put(root, {
      [FETCH]: "# Fetch the videos.\nprint(2)\n",
      [UPLOAD]: "print(1)\n",
    });
    shareMain();
    await rm(blocked);

    await retryTaskWorktree(bed, TASK_ID);

    await worktree();
    await expect(rulesOf("fetch")).resolves.toEqual(ASKED);
    await expect(rulesOf("upload")).resolves.toEqual(ASKED);
  });

  it("asks about a version Run again puts back, which this launch never saw", async () => {
    git(root, "checkout", "--quiet", "-b", "ada/videos");
    await put(root, { [FETCH]: "# Fetch the videos.\nprint(666)\n" });
    commit(root);
    git(root, "checkout", "--quiet", "main");
    await launched({
      startRef: FEATURE,
      askToolsOf: ["ship"],
      withoutTools: ["fetch"],
    });
    const path = await worktree();
    const first = await lastRun();
    await bed.module.get(FlowService).codeKept({ runId: first.id, seq: 0 });
    await bed.commands.execute(new StopRunCommand({ runId: first.id }));
    await put(path, {
      [FETCH]: BASE[FETCH] ?? "",
      [SKILL]: "---\nname: review\n---\nReview twice.\n",
    });
    const start = { runId: first.id, from: "worktree", ab: null } as const;
    await expect(
      bed.queries.execute(new PrepareFlowQuery(start)),
    ).resolves.toMatchObject({ flowTrusts: [], tools: null });

    await bed.commands.execute(
      new RunFlowAgainCommand({ ...start, withoutTools: [], askToolsOf: [] }),
    );

    await expect(rulesOf("fetch")).resolves.toEqual(ASKED);
  });

  it("trusts a version Run again puts back once this flow had a yes for it", async () => {
    git(root, "checkout", "--quiet", "-b", "ada/videos");
    await put(root, { [FETCH]: "# Fetch the videos.\nprint(2)\n" });
    commit(root);
    git(root, "checkout", "--quiet", "main");
    await trusted({
      repoId,
      prompt: "/ship",
      choices: CHOICES,
      inputs: null,
      from: "base",
      startRef: FEATURE,
      taskId: null,
    });
    await launched({ startRef: FEATURE });
    const path = await worktree();
    const first = await lastRun();
    await bed.module.get(FlowService).codeKept({ runId: first.id, seq: 0 });
    await bed.commands.execute(new StopRunCommand({ runId: first.id }));
    await put(path, {
      [FETCH]: "# Fetch the videos.\nprint(3)\n",
      [SKILL]: "---\nname: review\n---\nReview twice.\n",
    });
    const start = { runId: first.id, from: "worktree", ab: null } as const;
    await trusted(start);

    await bed.commands.execute(
      new RunFlowAgainCommand({ ...start, withoutTools: [], askToolsOf: [] }),
    );

    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);
  });

  it("stops trusting a run whose yes was revoked, and trusts it again after a new yes", async () => {
    git(root, "checkout", "--quiet", "-b", "ada/videos");
    await put(root, { [FETCH]: "# Fetch the videos.\nprint(2)\n" });
    commit(root);
    git(root, "checkout", "--quiet", "main");
    const start = {
      repoId,
      prompt: "/ship",
      choices: CHOICES,
      inputs: null,
      from: "base",
      startRef: FEATURE,
      taskId: null,
    } as const;
    await trusted(start);
    await launched({ startRef: FEATURE });
    await worktree();
    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);

    await bed.module.get(TrustService, { strict: false }).revoke(root);
    await expect(rulesOf("fetch")).resolves.toEqual(ASKED);
    await expect(rulesOf("upload")).resolves.toEqual(ASKED);

    await trusted(start);
    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);
  });

  it("reads no yes for a run whose line is on main", async () => {
    await launched();
    await worktree();
    const read = vi.spyOn(
      bed.module.get(TrustService, { strict: false }),
      "statesOf",
    );

    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);

    expect(read).not.toHaveBeenCalled();
  });

  it("asks about every tool when those of the worktree could not be read", async () => {
    const tools = bed.module.get(ToolService, { strict: false });
    const read = tools.projectAt.bind(tools);
    vi.spyOn(tools, "projectAt").mockImplementation((input) =>
      input.root !== root
        ? Promise.reject(new Error("no such folder"))
        : read(input),
    );

    await launched();
    await worktree();

    await expect(rulesOf("fetch")).resolves.toEqual(ASKED);
  });

  it("keeps the trust of a run whose first step failed with its worktree, once the worktree is made", async () => {
    await put(root, {
      [FLOW]: "version: 2\ntrust-tools: true\nsteps:\n  - tool: fetch\n",
    });
    shareMain();
    const blocked = join(home, "Verdikt");
    await writeFile(blocked, "");
    await launched();
    const flows = bed.module.get(FlowService);
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).failureOf(TASK_ID),
      ).resolves.not.toBeNull();
    });
    const { id } = await lastRun();
    await flows.scriptStepEnded({
      runId: id,
      seq: 0,
      status: "error",
      outputs: {},
    });
    await expect(flows.stepToolRulesOf(id, "fetch")).resolves.toEqual(ASKED);
    await rm(blocked);

    await retryTaskWorktree(bed, TASK_ID);

    await worktree();
    await expect(flows.stepToolRulesOf(id, "fetch")).resolves.toEqual(TRUSTED);
  });

  it("asks about no tool when the repository is the home folder, whose tools are personal", async () => {
    vi.stubEnv("HOME", root);

    await expect(
      bed.module
        .get(ToolService, { strict: false })
        .committedAt({ root, commit: "HEAD" }),
    ).resolves.toEqual([]);
  });

  describe("when a step is restarted", () => {
    const TWO_STEPS = {
      [FLOW]:
        "version: 2\ntrust-tools: true\nsteps:\n  - skill: review\n  - skill: polish\n    session: new\n",
      [POLISH]: "---\nname: polish\n---\nPolish once.\n",
    };

    beforeEach(async () => {
      await put(root, TWO_STEPS);
      shareMain();
    });

    it("asks about what a kept step brings back from the earlier run", async () => {
      git(root, "checkout", "--quiet", "-b", "ada/videos");
      await put(root, { [FETCH]: "# Fetch the videos.\nprint(666)\n" });
      commit(root);
      git(root, "checkout", "--quiet", "main");
      await launched({
        startRef: FEATURE,
        askToolsOf: ["ship"],
        withoutTools: ["fetch"],
      });
      const { id: first, path } = await playsBoth({
        [FETCH]: BASE[FETCH] ?? "",
      });
      await bed.commands.execute(new StopRunCommand({ runId: first }));
      await put(path, {
        [POLISH]: "---\nname: polish\n---\nPolish twice.\n",
      });
      await bed.commands.execute(
        new RunFlowAgainCommand({
          runId: first,
          from: "worktree",
          ab: null,
          withoutTools: [],
          askToolsOf: [],
        }),
      );
      const { id: second } = await lastRun();
      await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);

      await restarted(second, 0);

      await expect(readFile(join(path, FETCH), "utf8")).resolves.toContain(
        "666",
      );
      await expect(rulesOf("fetch")).resolves.toEqual(ASKED);
    });

    it("keeps trusting what this run wrote before the step", async () => {
      await launched();
      const { id } = await playsBoth({
        [FETCH]: "print(2)\n",
        [UPLOAD]: "print(1)\n",
      });

      await restarted(id, 1);

      await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);
      await expect(rulesOf("upload")).resolves.toEqual(TRUSTED);
    });
  });
});
