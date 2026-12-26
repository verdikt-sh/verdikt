import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { CoreCheckpointModule } from "@repo/core/modules/checkpoint/checkpoint.module";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import { DocumentsSetAsideEvent } from "@repo/core/modules/checkpoint/domain/checkpoint/documents-set-aside.event";
import { CheckpointRefDomainService } from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import { CodeRefusalDomainService } from "@repo/core/modules/checkpoint/domain/services/code-refusal/code-refusal.domain-service";
import { BranchChoiceService } from "@repo/core/modules/checkpoint/services/branch-choice/branch-choice.service";
import { CheckpointTakingService } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { CodeFileService } from "@repo/core/modules/checkpoint/services/code-file/code-file.service";
import { CodeMoveService } from "@repo/core/modules/checkpoint/services/code-move/code-move.service";
import { CodeSwitchJournalService } from "@repo/core/modules/checkpoint/services/code-switch-journal/code-switch-journal.service";
import { RunBranchesService } from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { RunCodeService } from "@repo/core/modules/checkpoint/services/run-code/run-code.service";
import { GitService } from "@repo/core/modules/git/git.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000018";
const RUN_ID = "0190a3c2-7b1e-7c00-8000-000000000182";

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

function run(cwd: string, args: readonly string[]) {
  return spawnSync("git", args, { cwd, env: ENV });
}

function git(cwd: string, ...args: string[]): string {
  const result = run(cwd, args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trimEnd();
}

function lockPath(cwd: string): string {
  return git(
    cwd,
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "index.lock",
  );
}

const cutReached = vi.fn<() => void>();

function never<T>(): Promise<T> {
  cutReached();
  return new Promise<T>(() => {});
}

describe("CheckpointService, on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  let repo: string;
  let root: string;
  let folder: string;
  let branch: string;
  let checkpoints: CheckpointService;

  async function write(files: Record<string, string>): Promise<void> {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
  }

  async function filesNow(): Promise<Record<string, string>> {
    const entries = await readdir(root, {
      recursive: true,
      withFileTypes: true,
    });
    const files = entries
      .filter((entry) => entry.isFile() && entry.name !== ".git")
      .map((entry) => join(entry.parentPath, entry.name))
      .toSorted();
    return Object.fromEntries(
      await Promise.all(
        files.map(async (path) => [
          path.slice(root.length + 1),
          await readFile(path, "utf8"),
        ]),
      ),
    );
  }

  async function everything() {
    return {
      files: await filesNow(),
      head: git(root, "symbolic-ref", "HEAD"),
      commit: git(root, "rev-parse", "HEAD"),
      index: git(root, "ls-files", "--stage"),
      status: git(root, "status", "--porcelain=v1", "--untracked-files=all"),
      branches: git(root, "for-each-ref", "refs/heads"),
      shown: (await bed.module.get(WorktreeService).forTasks([TASK_ID])).get(
        TASK_ID,
      )?.branch,
    };
  }

  function reopened(): CheckpointService {
    const { module } = bed;
    return new CheckpointService(
      module.get(GitService),
      module.get(CheckpointRefDomainService),
      module.get(CodeRefusalDomainService),
      module.get(CheckpointTakingService),
      module.get(RunBranchesService),
      module.get(BranchChoiceService),
      module.get(CodeSwitchJournalService),
      module.get(CodeMoveService),
      module.get(RunCodeService),
      module.get(CodeFileService),
      module.get(LoggingService),
    );
  }

  function before(runKey: string, seq: number) {
    return checkpoints.takeBefore({ taskId: TASK_ID, runKey, seq });
  }

  function goBack(input: Partial<Parameters<CheckpointService["goBack"]>[0]>) {
    return checkpoints.goBack({
      taskId: TASK_ID,
      runId: RUN_ID,
      runKey: "r2",
      number: 2,
      earlier: ["r1"],
      at: { taskId: TASK_ID, runKey: "r1", seq: 1 },
      carried: [],
      ...input,
    });
  }

  async function firstRun(): Promise<void> {
    await before("r1", 0);
    await write({
      "plan.ts": "planned\n",
      "app.ts": "after plan\n",
      [`${folder}/plan.md`]: "the plan\n",
    });
    git(root, "add", "plan.ts");
    git(root, "commit", "--quiet", "-m", "plan");
    await write({ "draft.ts": "a draft\n" });
    await before("r1", 1);
    await write({
      "code.ts": "coded\n",
      "app.ts": "after code\n",
      [`${folder}/plan.md`]: "the plan, changed\n",
      [`${folder}/report.md`]: "the report\n",
      ".verdikt/flows/ship.yml": "a new flow\n",
    });
    git(root, "add", "code.ts");
    git(root, "commit", "--quiet", "-m", "code");
    await rm(join(root, "draft.ts"));
    await write({ "app.ts": "by hand\n", "loose.ts": "loose\n" });
    git(root, "add", "app.ts");
    await write({ "app.ts": "by hand, after the index\n" });
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-checkpoint-")));
    repo = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", repo);
    await writeFile(join(repo, "app.ts"), "start\n");
    await writeFile(join(repo, ".gitignore"), ".env\nnode_modules/\n");
    await mkdir(join(repo, ".verdikt/flows"), { recursive: true });
    await writeFile(join(repo, ".verdikt/flows/ship.yml"), "the flow\n");
    git(repo, "add", "--all");
    git(repo, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      imports: [CoreCheckpointModule],
      overrides: realGitAndDisk({
        processes: processes.service,
        path: ENV.PATH,
        keptDocuments: join(top, "archived-documents"),
        env: ENV,
      }),
    });
    const repoId = await bed.seedRepo(repo);
    const worktrees = bed.module.get(WorktreeService);
    const view = await worktrees.create(
      {
        taskId: TASK_ID,
        repoId,
        repoRoot: repo,
        repoName: "platform",
        title: "Ship",
        prompt: "Ship",
      },
      () => Promise.resolve(),
    );
    root = view.path ?? "";
    folder = (await worktrees.taskFolderOf(TASK_ID)) ?? "";
    branch = git(root, "symbolic-ref", "--short", "HEAD");
    checkpoints = bed.module.get(CheckpointService);
    await write({ ".env": "SECRET=1\n", "node_modules/a.js": "a\n" });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("puts run 2 on its own branch, from the files before the step, and keeps everything run 1 did", async () => {
    await firstRun();
    const left = await everything();
    const event = vi.spyOn(bed.module.get(EventBus), "publish");

    await expect(
      goBack({ carried: [".verdikt/flows/ship.yml"] }),
    ).resolves.toBe(`${branch}-run-2`);
    await checkpoints.settle(TASK_ID);

    const now = await everything();
    expect(now.head).toBe(`refs/heads/${branch}-run-2`);
    expect(now.shown).toBe(`${branch}-run-2`);
    expect(now.files).toEqual({
      ...left.files,
      "plan.ts": "planned\n",
      "app.ts": "after plan\n",
      "draft.ts": "a draft\n",
      [`${folder}/plan.md`]: "the plan\n",
      [`${folder}/variants/_run@r1/plan.md`]: "the plan, changed\n",
      [`${folder}/variants/_run@r1/report.md`]: "the report\n",
      [`${folder}/report.md`]: undefined,
      "code.ts": undefined,
      "loose.ts": undefined,
    });
    expect(git(root, "log", "--format=%s")).toBe("plan\nfirst");
    expect(git(root, "log", "--format=%s", branch)).toBe("code\nplan\nfirst");
    expect(
      git(root, "status", "--porcelain=v1", "app.ts", ".verdikt/flows"),
    ).toBe(" M .verdikt/flows/ship.yml\n M app.ts");
    const [last] = (
      await checkpoints.ofRun({ taskId: TASK_ID, runKey: "r1" })
    ).slice(-1);
    expect(last?.seq).toBeNull();
    expect(git(root, "show", `${last?.commit ?? ""}:app.ts`)).toBe(
      "by hand, after the index",
    );
    expect(git(root, "show", `${last?.commit ?? ""}^2:app.ts`)).toBe("by hand");
    expect(git(root, "show", `${last?.commit ?? ""}:loose.ts`)).toBe("loose");
    expect(
      git(root, "ls-tree", "-r", "--name-only", last?.commit ?? ""),
    ).not.toMatch(/\.env|node_modules/u);
    expect(event.mock.calls.flat()).toContainEqual(
      new DocumentsSetAsideEvent({
        taskId: TASK_ID,
        moves: ["plan.md", "report.md"].map((name) => ({
          from: `${folder}/${name}`,
          to: `${folder}/variants/_run@r1/${name}`,
        })),
      }),
    );
    await expect(checkpoints.branchesOf([TASK_ID])).resolves.toEqual(
      expect.arrayContaining([
        { taskId: TASK_ID, runKey: "r1", branch },
        { taskId: TASK_ID, runKey: "r2", branch: `${branch}-run-2` },
      ]),
    );
  });

  it("takes the first checkpoint of a step only, moving neither the branch, the commits nor the index", async () => {
    await write({ "app.ts": "one\n" });
    git(root, "add", "app.ts");
    const start = await everything();

    await Promise.all([before("r1", 0), before("r1", 0)]);
    expect(await everything()).toEqual(start);
    await write({ "app.ts": "two\n" });
    await before("r1", 0);

    const taken = await checkpoints.ofRun({ taskId: TASK_ID, runKey: "r1" });
    expect(taken.map(({ seq }) => seq)).toEqual([0]);
    expect(git(root, "show", `${taken[0]?.commit ?? ""}:app.ts`)).toBe("one");
  });

  it("never stops a step whose code git could not keep", async () => {
    vi.spyOn(bed.module.get(GitService), "checkpoint").mockResolvedValue(null);

    await expect(before("r1", 0)).resolves.toBeUndefined();

    expect(bed.logger.entries.map(({ message }) => message)).toContain(
      "the code before a step was not kept",
    );
  });

  it("takes the next number when a branch has the name already", async () => {
    await firstRun();
    git(root, "branch", `${branch}-run-2`);

    await expect(
      checkpoints.outlook({
        taskId: TASK_ID,
        number: 2,
      }),
    ).resolves.toEqual({
      current: branch,
      branch: `${branch}-run-3`,
      blocked: null,
    });
    await expect(goBack({})).resolves.toBe(`${branch}-run-3`);
  });

  it("lets run 3 start from a step of run 1 that run 2 kept", async () => {
    await firstRun();
    await goBack({});
    await checkpoints.carry({
      taskId: TASK_ID,
      from: "r1",
      to: "r2",
      seqs: [0],
    });
    await checkpoints.settle(TASK_ID);
    await before("r2", 1);
    await write({ "second.ts": "second\n" });

    await expect(
      goBack({
        runKey: "r3",
        number: 3,
        earlier: ["r1", "r2"],
        at: { taskId: TASK_ID, runKey: "r2", seq: 0 },
      }),
    ).resolves.toBe(`${branch}-run-3`);

    const { files } = await everything();
    expect(files["app.ts"]).toBe("start\n");
    expect(files).not.toHaveProperty("plan.ts");
    expect(files).not.toHaveProperty("second.ts");
    expect(files[`${folder}/variants/_run@r2/plan.md`]).toBe("the plan\n");
    expect(files[`${folder}/variants/_run@r1/plan.md`]).toBe(
      "the plan, changed\n",
    );
  });

  it("works on a run again as it was left, on its branch when nothing else moved it", async () => {
    await firstRun();
    const left = await everything();
    await goBack({});
    await checkpoints.settle(TASK_ID);
    await write({ "second.ts": "second\n" });

    await expect(
      checkpoints.workOn({
        taskId: TASK_ID,
        runKey: "r1",
        number: 3,
        runs: ["r1", "r2"],
      }),
    ).resolves.toBe(branch);

    const back = await everything();
    expect(back.head).toBe(left.head);
    expect(back.index).toBe(left.index);
    expect(back.files).toMatchObject(left.files);
    expect(back.files).not.toHaveProperty("second.ts");
    await expect(checkpoints.cutShort()).resolves.toEqual([]);

    await expect(
      checkpoints.workOn({
        taskId: TASK_ID,
        runKey: "r2",
        number: 3,
        runs: ["r1", "r2"],
      }),
    ).resolves.toBe(`${branch}-run-2`);
    expect((await everything()).files["second.ts"]).toBe("second\n");
  });

  it("works on a run whose branch moved on a new branch, and leaves the moved one", async () => {
    await firstRun();
    await goBack({});
    await checkpoints.settle(TASK_ID);
    git(root, "branch", "--force", branch, "main");

    await expect(
      checkpoints.workOn({
        taskId: TASK_ID,
        runKey: "r1",
        number: 3,
        runs: ["r1", "r2"],
      }),
    ).resolves.toBe(`${branch}-run-3`);

    expect(git(root, "rev-parse", branch)).toBe(git(root, "rev-parse", "main"));
  });

  it("starts from the files there when the step has no checkpoint", async () => {
    await write({ "app.ts": "now\n" });

    await expect(goBack({ at: null })).resolves.toBe(`${branch}-run-2`);

    expect((await everything()).files["app.ts"]).toBe("now\n");
  });

  it("follows a branch the user changed by hand", async () => {
    await firstRun();
    git(root, "commit", "--quiet", "-am", "by hand");
    git(root, "checkout", "--quiet", "-b", "mine");

    await expect(goBack({})).resolves.toBe("mine-run-2");

    expect(git(root, "log", "-1", "--format=%s", "mine")).toBe("by hand");
  });

  function everFile(path: string): string[] {
    return git(root, "for-each-ref", "--format=%(refname)", "refs/verdikt")
      .split("\n")
      .map((ref) => run(root, ["show", `${ref}:${path}`]))
      .filter(({ status }) => status === 0)
      .map(({ stdout }) => String(stdout));
  }

  it("keeps what run 1 left when the user goes back to its branch by hand and runs again from there", async () => {
    await firstRun();
    await goBack({});
    await checkpoints.settle(TASK_ID);
    git(root, "checkout", "--quiet", "--force", branch);
    git(root, "clean", "--quiet", "--force", "-d");

    await goBack({ runKey: "r3", number: 3, earlier: ["r1", "r2"] });
    await checkpoints.settle(TASK_ID);

    expect(everFile("app.ts")).toContain("by hand, after the index\n");
    expect(everFile("loose.ts")).toContain("loose\n");
  });

  it("keeps the files there when no run is known to have written them", async () => {
    await write({ "loose.ts": "loose\n" });

    await goBack({ earlier: [], at: null });
    await checkpoints.settle(TASK_ID);

    expect(everFile("loose.ts")).toContain("loose\n");
  });

  it("leaves on the disk the files the earlier code ignores, even when the later code does not", async () => {
    await before("r1", 1);
    await write({ ".gitignore": "", "code.ts": "coded\n" });
    expect(git(root, "status", "--porcelain")).toContain("?? .env");

    await goBack({});

    const { files, status } = await everything();
    expect(files[".env"]).toBe("SECRET=1\n");
    expect(files["node_modules/a.js"]).toBe("a\n");
    expect(files).not.toHaveProperty("code.ts");
    expect(status).not.toMatch(/\.env|node_modules/u);
  });

  it("removes a file a run committed, even when the earlier code ignores its name", async () => {
    await before("r1", 1);
    await write({ ".gitignore": "", "node_modules/b.js": "b\n" });
    git(root, "add", "--force", "node_modules/b.js");
    git(root, "commit", "--quiet", "-m", "b");

    await goBack({});

    const { files } = await everything();
    expect(files).not.toHaveProperty("node_modules/b.js");
    expect(files["node_modules/a.js"]).toBe("a\n");
  });

  it("takes the next number when a remote has a branch of the name", async () => {
    await firstRun();
    git(root, "remote", "add", "origin", join(top, "origin.git"));
    git(root, "update-ref", `refs/remotes/origin/${branch}-run-2`, "HEAD");

    await expect(goBack({})).resolves.toBe(`${branch}-run-3`);
  });

  it("settles, instead of undoing, the switch of a run that was saved", async () => {
    await firstRun();
    checkpoints.tellsSavedRunsWith((runId) =>
      Promise.resolve(runId === RUN_ID),
    );
    await goBack({});
    await write({ "second.ts": "second\n" });

    await goBack({
      runId: "0190a3c2-7b1e-7c00-8000-000000000183",
      runKey: "r3",
      number: 3,
      earlier: ["r1", "r2"],
    });

    const last = (
      await checkpoints.ofRun({ taskId: TASK_ID, runKey: "r2" })
    ).at(-1);
    expect(git(root, "show", `${last?.commit ?? ""}:second.ts`)).toBe("second");
    expect(git(root, "branch", "--list", `${branch}-run-2`)).not.toBe("");
  });

  it("keeps the switch to settle when git cannot tell which documents moved", async () => {
    await firstRun();
    await goBack({});
    vi.spyOn(
      bed.module.get(GitService),
      "changesBetween",
    ).mockResolvedValueOnce(null);

    await expect(checkpoints.settle(TASK_ID)).rejects.toThrow(
      "which documents a switch moved",
    );

    await expect(checkpoints.cutShort()).resolves.toHaveLength(1);
  });

  describe("refuses, and writes nothing", () => {
    it("when git cannot read the checkpoint it was told to start from", async () => {
      await write({ "app.ts": "now\n" });
      const start = await everything();

      await expect(goBack({})).rejects.toThrow("could not read the files");

      expect(await everything()).toEqual(start);
    });

    it("when a file changes while Verdikt prepares the switch", async () => {
      await firstRun();
      const service = bed.module.get(GitService);
      const real = service.obstacleBetween.bind(service);
      vi.spyOn(service, "obstacleBetween").mockImplementationOnce(
        async (input) => {
          const found = await real(input);
          await write({ "app.ts": "typed just now\n" });
          return found;
        },
      );
      const branches = git(root, "for-each-ref", "refs/heads");

      await expect(goBack({})).rejects.toThrow("changed while");

      expect((await filesNow())["app.ts"]).toBe("typed just now\n");
      expect(git(root, "for-each-ref", "refs/heads")).toBe(branches);
      await expect(checkpoints.cutShort()).resolves.toEqual([]);
    });

    it("while git holds the index", async () => {
      await firstRun();
      const start = await everything();
      const lock = git(root, "rev-parse", "--git-path", "index.lock");
      await writeFile(lock, "");

      await expect(goBack({})).rejects.toThrow("index.lock");

      await rm(lock);
      expect(await everything()).toEqual(start);
    });

    it.each(["merge", "rebase"])("while a %s is under way", async (command) => {
      await firstRun();
      git(root, "commit", "--quiet", "-am", "mine");
      git(root, "branch", "other", "main");
      git(repo, "checkout", "--quiet", "other");
      await writeFile(join(repo, "app.ts"), "theirs\n");
      git(repo, "commit", "--quiet", "-am", "theirs");
      expect(run(root, [command, "other"]).status).not.toBe(0);
      const start = {
        files: await filesNow(),
        status: git(root, "status"),
        branches: git(root, "for-each-ref", "refs/heads"),
      };

      await expect(goBack({})).rejects.toThrow(
        `A ${command} is under way in this worktree. Finish it or abort it, then start.`,
      );

      expect({
        files: await filesNow(),
        status: git(root, "status"),
        branches: git(root, "for-each-ref", "refs/heads"),
      }).toEqual(start);
      await expect(
        checkpoints.outlook({
          taskId: TASK_ID,
          number: 2,
        }),
      ).resolves.toMatchObject({
        blocked: expect.stringContaining(`A ${command} is under way`),
      });
    });

    it("when an ignored file stands where an earlier one comes back", async () => {
      await write({ "notes.txt": "kept once\n" });
      await before("r1", 1);
      await rm(join(root, "notes.txt"));
      await write({ ".gitignore": ".env\nnode_modules/\nnotes.txt\n" });
      await write({ "notes.txt": "private\n" });
      const start = await everything();

      await expect(goBack({})).rejects.toThrow("Git ignores ./notes.txt");

      expect(await everything()).toEqual(start);
    });

    it("when a submodule was moved since", async () => {
      const library = join(top, "library");
      git(top, "init", "--quiet", "--initial-branch=main", library);
      git(library, "commit", "--quiet", "--allow-empty", "-m", "one");
      git(
        root,
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "--quiet",
        "add",
        library,
        "lib",
      );
      git(root, "commit", "--quiet", "-m", "lib");
      await before("r1", 1);
      git(join(root, "lib"), "commit", "--quiet", "--allow-empty", "-m", "two");
      const start = git(root, "status");

      await expect(goBack({})).rejects.toThrow(
        "The repository nested in ./lib",
      );

      expect(git(root, "status")).toBe(start);
      expect(git(join(root, "lib"), "log", "-1", "--format=%s")).toBe("two");
    });
  });

  describe("the app closed in the middle of a switch", () => {
    type Cut = [string, () => void];

    type Named = "createBranch" | "writeTree" | "checkOut";

    interface Held<Input> {
      real: (input: Input) => Promise<boolean>;
      after: boolean;
    }

    function held<Input>({ real, after }: Held<Input>) {
      return async (input: Input): Promise<boolean> => {
        if (after) {
          await real(input);
        }
        return never();
      };
    }

    function cutsAt(name: Named, after: boolean): void {
      const service = bed.module.get(GitService);
      if (name === "createBranch") {
        const real = service.createBranch.bind(service);
        vi.spyOn(service, name).mockImplementationOnce(held({ real, after }));
      } else if (name === "writeTree") {
        const real = service.writeTree.bind(service);
        vi.spyOn(service, name).mockImplementationOnce(held({ real, after }));
      } else {
        const real = service.checkOut.bind(service);
        vi.spyOn(service, name).mockImplementationOnce(held({ real, after }));
      }
    }

    const cuts: Cut[] = [
      ["before the branch is made", () => cutsAt("createBranch", false)],
      ["once the branch is made", () => cutsAt("createBranch", true)],
      ["before the files are written", () => cutsAt("writeTree", false)],
      [
        "with half of the files written",
        () => {
          vi.spyOn(
            bed.module.get(GitService),
            "writeTree",
          ).mockImplementationOnce(async () => {
            await rm(join(root, "loose.ts"));
            await rm(join(root, `${folder}/report.md`));
            await write({ "app.ts": "after plan\n" });
            return never();
          });
        },
      ],
      ["once the files are written", () => cutsAt("writeTree", true)],
      [
        "with the branch changed and not the index",
        () => {
          vi.spyOn(
            bed.module.get(GitService),
            "checkOut",
          ).mockImplementationOnce(async ({ branch: to }) => {
            git(root, "symbolic-ref", "HEAD", `refs/heads/${to ?? ""}`);
            return never();
          });
        },
      ],
      [
        "with the index and the branch locked by a git that was killed",
        () => {
          vi.spyOn(
            bed.module.get(GitService),
            "checkOut",
          ).mockImplementationOnce(async ({ branch: to }) => {
            git(root, "symbolic-ref", "HEAD", `refs/heads/${to ?? ""}`);
            for (const name of ["index.lock", "HEAD.lock"]) {
              await writeFile(git(root, "rev-parse", "--git-path", name), "");
            }
            return never();
          });
        },
      ],
      ["once the branch is changed", () => cutsAt("checkOut", true)],
      [
        "before the app remembers the branch",
        () => {
          vi.spyOn(
            bed.module.get(WorktreeService),
            "leavesOn",
          ).mockImplementationOnce(() => never());
        },
      ],
    ];

    it.each(cuts)(
      "puts every file, the branch and the index back: %s",
      async (_name, cut) => {
        await firstRun();
        const start = await everything();
        cutReached.mockClear();
        cut();
        const ended = vi.fn<() => void>();
        void goBack({}).then(ended, ended);
        await vi.waitFor(
          async () => {
            expect(cutReached).toHaveBeenCalledOnce();
            const [found] = await checkpoints.cutShort();
            expect(found?.runId).toBe(RUN_ID);
          },
          { timeout: 10_000 },
        );
        expect(ended).not.toHaveBeenCalled();

        const restarted = reopened();
        await restarted.recover(TASK_ID);

        expect(await everything()).toEqual(start);
        await expect(restarted.cutShort()).resolves.toEqual([]);
        await expect(restarted.wasPutBack(TASK_ID)).resolves.toBe(true);
        await restarted.readPutBack(TASK_ID);
        await expect(restarted.wasPutBack(TASK_ID)).resolves.toBe(false);
        checkpoints = restarted;
        await expect(goBack({})).resolves.toBe(`${branch}-run-2`);
      },
    );

    async function cutOnceWritten(): Promise<void> {
      cutsAt("writeTree", true);
      void goBack({});
      await vi.waitFor(async () => {
        const files = await filesNow();
        expect(files["app.ts"]).toBe("after plan\n");
        expect(files["draft.ts"]).toBe("a draft\n");
        expect(files).not.toHaveProperty("loose.ts");
      });
    }

    it("touches nothing once the user moved on to another branch, the lock of their git included", async () => {
      await firstRun();
      await cutOnceWritten();
      git(root, "checkout", "--quiet", "-b", "mine");
      git(root, "commit", "--quiet", "-am", "mine");
      await write({ "after.ts": "after\n" });
      const start = await everything();
      await writeFile(lockPath(root), "theirs");
      const restarted = reopened();

      await restarted.recover(TASK_ID);

      expect(await readFile(lockPath(root), "utf8")).toBe("theirs");
      await rm(lockPath(root));
      expect(await everything()).toEqual(start);
      await expect(restarted.cutShort()).resolves.toEqual([]);
      const last = (
        await restarted.ofRun({ taskId: TASK_ID, runKey: "r1" })
      ).at(-1);
      expect(git(root, "show", `${last?.commit ?? ""}:app.ts`)).toBe(
        "by hand, after the index",
      );
      expect(git(root, "show", `${last?.commit ?? ""}:loose.ts`)).toBe("loose");
    });

    it("leaves the lock of a commit the user is still writing, says so, and tries again later", async () => {
      await firstRun();
      const start = await everything();
      await cutOnceWritten();
      const half = await filesNow();
      const editor = join(top, "editor.sh");
      await writeFile(
        editor,
        `#!/bin/sh\nwhile [ ! -e '${join(top, "written")}' ]; do sleep 0.1; done\nexit 1\n`,
      );
      await chmod(editor, 0o755);
      const commit = spawn("git", ["commit", "--all"], {
        cwd: root,
        env: { ...ENV, GIT_EDITOR: editor },
        stdio: "ignore",
      });
      const over = once(commit, "exit");
      await vi.waitFor(() => access(lockPath(root)));
      const restarted = reopened();

      await expect(restarted.recover(TASK_ID)).rejects.toThrow(
        "could not put them all back yet",
      );

      await expect(access(lockPath(root))).resolves.toBeUndefined();
      expect(await filesNow()).toEqual(half);
      await expect(restarted.cutShort()).resolves.toHaveLength(1);
      await writeFile(join(top, "written"), "");
      await over;
      await restarted.recover(TASK_ID);
      expect(await everything()).toEqual(start);
    });

    it("leaves a lock older than the switch", async () => {
      await firstRun();
      await cutOnceWritten();
      await writeFile(lockPath(root), "");
      await utimes(lockPath(root), 1, 1);

      await expect(reopened().recover(TASK_ID)).rejects.toThrow(
        "could not put them all back yet",
      );

      await expect(access(lockPath(root))).resolves.toBeUndefined();
    });

    it("keeps what was written meanwhile in a file the switch had touched", async () => {
      await firstRun();
      cutsAt("writeTree", true);
      void goBack({});
      await vi.waitFor(async () => {
        expect((await filesNow())["app.ts"]).toBe("after plan\n");
      });
      await vi.waitFor(() => {
        expect(git(root, "ls-files", "--others")).not.toContain("loose.ts");
      });
      await write({ "app.ts": "written meanwhile\n" });

      await reopened().recover(TASK_ID);

      expect((await filesNow())["app.ts"]).toBe("by hand, after the index\n");
      const [ref = ""] = git(
        root,
        "for-each-ref",
        "--format=%(refname)",
        "refs/verdikt/replaced",
      ).split("\n");
      expect(git(root, "show", `${ref}:app.ts`)).toBe("written meanwhile");
    });

    it("tries the undo again after one that failed, and starts nothing before", async () => {
      await firstRun();
      const start = await everything();
      cutsAt("checkOut", true);
      void goBack({});
      await vi.waitFor(() => {
        expect(git(root, "symbolic-ref", "HEAD")).toContain("-run-2");
      });
      const restarted = reopened();
      const writes = vi
        .spyOn(bed.module.get(GitService), "writeTree")
        .mockResolvedValue(false);

      await expect(restarted.recover(TASK_ID)).rejects.toThrow(
        "could not put them all back yet",
      );
      await expect(restarted.cutShort()).resolves.toHaveLength(1);
      writes.mockRestore();

      await restarted.recover(TASK_ID);
      expect(await everything()).toEqual(start);
    });

    it("puts everything back at once when git stops midway", async () => {
      await firstRun();
      const start = await everything();
      vi.spyOn(bed.module.get(GitService), "checkOut").mockResolvedValueOnce(
        false,
      );

      await expect(goBack({})).rejects.toThrow("Verdikt put them all back");

      expect(await everything()).toEqual(start);
      await expect(checkpoints.wasPutBack(TASK_ID)).resolves.toBe(false);
    });
  });
});
