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

import { EventBus, ofType } from "@nestjs/cqrs";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetRunAgainQuery } from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import type {
  FlowStartTarget,
  RunAgainView,
} from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const FLOW = ".verdikt/flows/ship.yaml";
const SKILL = ".claude/skills/review/SKILL.md";
const SERVERS = ".verdikt/mcp.yaml";
const SCRIPT = "scripts/check.sh";
const SERVER_CODE = "tools/tracker.mjs";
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

const SHIP = `steps:
  - run: ./scripts/check.sh
  - skill: review
    model: opus
    mcp: [tracker]
  - skill: polish
`;

const BASE: Readonly<Record<string, string>> = {
  [FLOW]: SHIP,
  [SKILL]: "---\nname: review\n---\nReview once.\n",
  ".claude/skills/polish/SKILL.md": "---\nname: polish\n---\nPolish.\n",
  [SCRIPT]: "#!/bin/sh\nexit 0\n",
  [SERVERS]:
    "servers:\n  tracker:\n    command: node\n    args: [tools/tracker.mjs]\n",
  [SERVER_CODE]: "export const tracker = 1;\n",
};

const CHANGES: Readonly<Record<string, string>> = {
  [FLOW]: SHIP.replace("model: opus", "model: sonnet"),
  [SKILL]: "---\nname: review\n---\nReview twice.\n",
  [SCRIPT]: "#!/bin/sh\necho twice\n",
  [SERVERS]:
    "servers:\n  tracker:\n    command: node\n    args: [tools/tracker.mjs, --all]\n",
  [SERVER_CODE]: "export const tracker = 2;\n",
};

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

describe("the flows a run again reads in its task's worktree, in a real repo", () => {
  let top: string;
  let root: string;
  let home: string;
  let repoId: string;
  let worktree: string;
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let scriptSteps: FlowScriptStepStartedEvent[];

  function shareMain(): void {
    commit(root);
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  }

  async function trusted(start: FlowStartTarget): Promise<void> {
    const { questions } = await bed.queries.execute(
      new PrepareFlowQuery(start),
    );
    await bed.commands.execute(
      new TrustFlowScriptsCommand({
        flowTrusts: [],
        tools: [],
        start,
        questions,
      }),
    );
  }

  async function ended(count: number): Promise<string> {
    await vi.waitFor(() => {
      expect(scriptSteps).toHaveLength(count);
    });
    const runId = scriptSteps[count - 1]?.props.runId ?? "";
    await bed.module.get(FlowService).scriptStepEnded({
      runId,
      seq: 0,
      status: "success",
      outputs: {},
    });
    await bed.commands.execute(new StopRunCommand({ runId }));
    return runId;
  }

  async function launched({
    from = "base",
    prompt = "/ship",
  }: { from?: "base" | "local"; prompt?: string } = {}): Promise<string> {
    await trusted({
      repoId,
      prompt,
      choices: {
        model: "haiku",
        effort: "high",
        permissionMode: "ask",
        fastMode: false,
      },
      inputs: null,
      from,
      startRef: null,
      taskId: null,
    });
    await createFlowTask(
      { ...bed, repoId },
      {
        id: TASK_ID,
        prompt,
        inputs: null,
        from,
        startRef: null,
        orgId: null,
        session: firstSessionOf(TASK_ID, { model: "haiku", effort: "high" }),
      },
    );
    const runId = await ended(1);
    worktree =
      (await bed.module.get(WorktreeService).placeOf(TASK_ID))?.path ?? "";
    return runId;
  }

  function viewed(runId: string): Promise<RunAgainView> {
    return bed.queries.execute(
      new GetRunAgainQuery({ runId, from: "worktree" }),
    );
  }

  async function changed(runId: string): Promise<boolean> {
    return (await viewed(runId)).changed;
  }

  async function again(runId: string): Promise<string> {
    const start = { runId, from: "worktree", ab: null } as const;
    await trusted(start);
    await bed.commands.execute(
      new RunFlowAgainCommand({ ...start, withoutTools: [], askToolsOf: [] }),
    );
    return ended(2);
  }

  function pushedDuringLaunch(files: Readonly<Record<string, string>>): void {
    const origin = join(top, "origin");
    git(top, "clone", "--quiet", root, origin);
    git(root, "remote", "add", "origin", origin);
    const worktrees = bed.module.get(WorktreeService);
    const create = worktrees.create.bind(worktrees);
    vi.spyOn(worktrees, "create").mockImplementationOnce(async (...asked) => {
      await put(origin, files);
      commit(origin);
      return create(...asked);
    });
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-again-")));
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
      ],
    });
    scriptSteps = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scriptSteps.push(event));
    ({ id: repoId } = await bed.addRepo({ root }));
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    vi.unstubAllEnvs();
    await rm(top, { recursive: true, force: true });
  });

  it("sees no change in a task nobody touched, nor one made on main or in the local folder", async () => {
    const runId = await launched();
    await expect(changed(runId)).resolves.toBe(false);

    await put(root, CHANGES);
    await expect(changed(runId)).resolves.toBe(false);

    shareMain();
    await expect(changed(runId)).resolves.toBe(false);
  });

  it.each([FLOW, SKILL, SCRIPT, SERVERS, SERVER_CODE])(
    "sees a change of %s in the worktree, committed or not, until it is put back",
    async (path) => {
      const runId = await launched();

      await put(worktree, { [path]: CHANGES[path] ?? "" });
      await expect(viewed(runId)).resolves.toMatchObject({
        changed: true,
        refused: null,
        source: { kind: "worktree" },
      });
      commit(worktree);
      await expect(changed(runId)).resolves.toBe(true);

      await put(worktree, { [path]: BASE[path] ?? "" });
      await expect(changed(runId)).resolves.toBe(false);
    },
  );

  it("sees what main changed once the task's branch has it", async () => {
    const runId = await launched();
    await put(root, { [FLOW]: CHANGES[FLOW] ?? "" });
    shareMain();
    await expect(changed(runId)).resolves.toBe(false);

    git(worktree, "merge", "--quiet", "origin/main");

    await expect(changed(runId)).resolves.toBe(true);
  });

  it("sees no change when the repo moved while the task started, but not its flow", async () => {
    pushedDuringLaunch({ "README.md": "newer\n" });

    const runId = await launched();

    await expect(readFile(join(worktree, "README.md"), "utf8")).resolves.toBe(
      "newer\n",
    );
    await expect(changed(runId)).resolves.toBe(false);
  });

  it("offers to run again with what was pushed to the flow while the task started", async () => {
    pushedDuringLaunch({ [SCRIPT]: CHANGES[SCRIPT] ?? "" });
    const runId = await launched();
    await expect(changed(runId)).resolves.toBe(true);

    const next = await again(runId);

    await expect(changed(next)).resolves.toBe(false);
  });

  it("sees no change in a run whose flow is newer than its task's branch, until the task changes it", async () => {
    const first = await launched();
    await expect(changed(first)).resolves.toBe(false);
    const newer = {
      [FLOW]: `${SHIP}    model: sonnet\n`,
      [SKILL]: CHANGES[SKILL] ?? "",
      [SCRIPT]: CHANGES[SCRIPT] ?? "",
    };
    await put(root, newer);
    shareMain();
    const start = { runId: first, from: "base", ab: null } as const;
    await trusted(start);
    await bed.commands.execute(
      new RunFlowAgainCommand({ ...start, withoutTools: [], askToolsOf: [] }),
    );
    const runId = await ended(2);

    await expect(viewed(runId)).resolves.toMatchObject({
      changed: false,
      refused: null,
    });
    await put(root, { [FLOW]: CHANGES[FLOW] ?? "" });
    shareMain();
    await expect(changed(runId)).resolves.toBe(false);

    await put(worktree, {
      [SKILL]: "---\nname: review\n---\nReview it all.\n",
    });
    await expect(changed(runId)).resolves.toBe(true);
  });

  it("reads a flow launched from the local folder there, and what the task changed in its worktree", async () => {
    await put(root, {
      ".verdikt/flows/mine.yaml": SHIP.replace("skill: polish", "skill: own"),
      ".claude/skills/own/SKILL.md": "---\nname: own\n---\nOnly here.\n",
    });
    const runId = await launched({ from: "local", prompt: "/mine" });
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: false,
      refused: null,
      source: { kind: "working-tree" },
    });

    await put(worktree, { [SKILL]: CHANGES[SKILL] ?? "" });
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: true,
      source: { kind: "worktree" },
    });
    await put(worktree, { [SKILL]: BASE[SKILL] ?? "" });
    await expect(changed(runId)).resolves.toBe(false);

    await put(worktree, { [SCRIPT]: CHANGES[SCRIPT] ?? "" });
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: true,
      source: { kind: "worktree" },
    });
    await put(worktree, { [SCRIPT]: BASE[SCRIPT] ?? "" });

    await put(root, {
      ".claude/skills/own/SKILL.md": "---\nname: own\n---\nChanged.\n",
    });
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: true,
      source: { kind: "working-tree" },
    });
  });

  it("reads a personal flow at home, and the repo's skills it calls in the worktree", async () => {
    const mine = SHIP.replace(
      "  - run: ./scripts/check.sh\n",
      "  - run: ./mine.sh\n",
    );
    await put(home, {
      ".verdikt/flows/mine.yaml": mine,
      ".verdikt/mine.sh": "#!/bin/sh\nexit 0\n",
    });
    const runId = await launched({ prompt: "/mine" });
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: false,
      source: null,
      level: "personal",
    });

    await put(root, { [SKILL]: "---\nname: review\n---\nLocal only.\n" });
    await expect(changed(runId)).resolves.toBe(false);
    await put(worktree, { [SKILL]: CHANGES[SKILL] ?? "" });
    await expect(changed(runId)).resolves.toBe(true);
    await put(worktree, { [SKILL]: BASE[SKILL] ?? "" });
    await expect(changed(runId)).resolves.toBe(false);

    await put(home, {
      ".verdikt/flows/mine.yaml": mine.replace("model: opus", "model: sonnet"),
    });
    await expect(changed(runId)).resolves.toBe(true);
  });

  it("says a flow, a skill or a script the task deleted is gone, rather than that nothing changed", async () => {
    const runId = await launched();

    await rm(join(worktree, dirname(SKILL)), { recursive: true });
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: true,
      refused: expect.stringContaining("review"),
    });
    await put(worktree, { [SKILL]: BASE[SKILL] ?? "" });
    await rm(join(worktree, SCRIPT));
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: true,
      refused: expect.stringContaining(SCRIPT),
    });
    await put(worktree, { [SCRIPT]: BASE[SCRIPT] ?? "" });
    await rm(join(worktree, FLOW));
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: true,
      flowGone: true,
    });
  });

  it("reads again at the start of the task what a local launch took there, a sub-flow the local folder is late on", async () => {
    await put(root, {
      ".verdikt/flows/sub.yaml": "steps:\n  - run: ./scripts/check.sh\n",
    });
    shareMain();
    git(root, "checkout", "--quiet", "--detach");
    await put(root, {
      ".verdikt/flows/sub.yaml":
        "steps:\n  - run: ./scripts/check.sh\n    id: newer\n",
    });
    shareMain();
    git(root, "checkout", "--quiet", "main");
    await put(root, {
      [FLOW]: `${SHIP}  - flow: /sub\n    id: child\n`,
    });
    const runId = await launched({ from: "local" });

    await expect(viewed(runId)).resolves.toMatchObject({
      changed: false,
      refused: null,
    });
    await put(worktree, {
      ".verdikt/flows/sub.yaml": "steps:\n  - run: ./scripts/check.sh\n",
    });
    await expect(changed(runId)).resolves.toBe(true);
  });

  it("sees that the task deleted a skill or a server a local launch runs", async () => {
    await put(root, {
      ".verdikt/flows/mine.yaml": SHIP,
    });
    const runId = await launched({ from: "local", prompt: "/mine" });
    await expect(changed(runId)).resolves.toBe(false);

    await rm(join(worktree, dirname(SKILL)), { recursive: true });
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: true,
      refused: expect.stringContaining("review"),
    });
    await put(worktree, { [SKILL]: BASE[SKILL] ?? "" });
    await rm(join(worktree, SERVERS));
    await expect(viewed(runId)).resolves.toMatchObject({
      changed: true,
      refused: expect.stringContaining("tracker"),
    });
    await put(worktree, { [SERVERS]: BASE[SERVERS] ?? "" });
    await expect(changed(runId)).resolves.toBe(false);
  });

  it("does not take the script a second run brought for a change", async () => {
    await put(root, {
      ".verdikt/flows/mine.yaml": SHIP.replace("check.sh", "mine.sh"),
      "scripts/mine.sh": "#!/bin/sh\nexit 0\n",
    });
    const first = await launched({ from: "local", prompt: "/mine" });
    await put(root, { "scripts/mine.sh": "#!/bin/sh\necho two\n" });
    await expect(changed(first)).resolves.toBe(true);

    const second = await again(first);

    await expect(changed(second)).resolves.toBe(false);
  });

  it("runs the worktree's version again, and compares the next one with it", async () => {
    const first = await launched();
    await put(worktree, {
      [FLOW]: CHANGES[FLOW] ?? "",
      [SCRIPT]: CHANGES[SCRIPT] ?? "",
    });

    const second = await again(first);

    expect(scriptSteps[1]?.props.script.content).toBe(CHANGES[SCRIPT]);
    await expect(changed(second)).resolves.toBe(false);
    await put(worktree, { [FLOW]: SHIP });
    await expect(changed(second)).resolves.toBe(true);
  });
});
