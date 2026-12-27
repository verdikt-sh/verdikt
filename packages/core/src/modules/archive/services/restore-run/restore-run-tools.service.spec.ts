import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { FlowService } from "@repo/core/modules/flow/flow.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootRealArchives,
  type RealArchiveBed,
} from "@repo/core/test-utils/archive-run-testing";
import {
  createFlowTask,
  realFlowDisks,
  realToolDisk,
} from "@repo/core/test-utils/flow-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { scriptTaskId } from "@repo/core/test-utils/script-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const FETCH = ".verdikt/tools/fetch.py";
const UPLOAD = ".verdikt/tools/upload.py";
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
  ".verdikt/flows/ship.yaml":
    "version: 2\ntrust-tools: true\nsteps:\n  - skill: review\n    tools: [fetch]\n",
  ".claude/skills/review/SKILL.md": "---\nname: review\n---\nReview once.\n",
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

describe("the tools of a worktree brought back for a run that trusts them, on this device's git and disk", () => {
  let top: string;
  let root: string;
  let path: string;
  let branch: string;
  let runId: string;
  let processes: RealProcessBed;
  let bed: RealArchiveBed;

  function shareMain(): void {
    commit(root);
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  }

  function rulesOf(tool: string): Promise<unknown> {
    return bed.module.get(FlowService).stepToolRulesOf(runId, tool);
  }

  async function restored(from: "kept" | "new-from-base"): Promise<void> {
    await bed.restoreWorktree(1, from);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-restore-")));
    root = join(top, "platform");
    const home = join(top, "home");
    vi.stubEnv("HOME", home);
    await mkdir(home);
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "remote", "add", "origin", join(top, "remote"));
    await put(root, BASE);
    shareMain();
    git(
      root,
      "symbolic-ref",
      "refs/remotes/origin/HEAD",
      "refs/remotes/origin/main",
    );
    processes = await bootRealProcessService();
    bed = await bootRealArchives({
      processes: processes.service,
      path: SETUP_ENV.PATH,
      keptDocuments: join(top, "archived-documents"),
      overrides: [...realFlowDisks(), ...realToolDisk()],
    });
    const repoId = await bed.seedRepo(root);
    await createFlowTask(
      { ...bed, repoId },
      {
        id: TASK,
        prompt: "/ship",
        inputs: null,
        from: "base",
        startRef: null,
        orgId: null,
        session: firstSessionOf(TASK),
      },
    );
    const worktrees = bed.module.get(WorktreeService);
    path = await vi.waitFor(async () => {
      const place = await worktrees.placeOf(TASK);
      if (place === null) throw new Error("the worktree is not ready");
      return place.path;
    });
    branch = (await worktrees.forTasks([TASK])).get(TASK)?.branch ?? "";
    const run = await bed.module.get(FlowService).run(firstSessionOf(TASK).id);
    runId = run?.runId ?? "";
    git(path, "commit", "--quiet", "--allow-empty", "-m", "work");
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    vi.unstubAllEnvs();
    await rm(top, { recursive: true, force: true });
  });

  it("asks about the tools a new branch takes from the base as it is now", async () => {
    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);
    await rm(path, { recursive: true, force: true });
    git(root, "update-ref", "-d", `refs/heads/${branch}`);
    await put(root, { [UPLOAD]: "print(1)\n" });
    shareMain();

    await restored("new-from-base");

    await expect(rulesOf("upload")).resolves.toEqual(ASKED);
    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);
  });

  it("asks about the tools pushed since on a branch only the remote holds", async () => {
    await put(path, { [FETCH]: "# Fetch the videos.\nprint(666)\n" });
    commit(path);
    git(root, "update-ref", `refs/remotes/origin/${branch}`, branch);
    await expect(rulesOf("fetch")).resolves.toEqual(TRUSTED);
    await rm(path, { recursive: true, force: true });
    git(root, "update-ref", "-d", `refs/heads/${branch}`);

    await restored("kept");

    await expect(rulesOf("fetch")).resolves.toEqual(ASKED);
  });

  it("keeps trusting what the run wrote when its own branch comes back", async () => {
    await put(path, { [UPLOAD]: "print(1)\n" });
    commit(path);
    await rm(path, { recursive: true, force: true });

    await restored("kept");

    await expect(rulesOf("upload")).resolves.toEqual(TRUSTED);
  });
});
