import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { ToolTrust } from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const BRANCH_COMMIT = "b".repeat(40);
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const BRANCH = "refs/remotes/origin/ada/videos";
const TOOLS = ".verdikt/tools";
const TRUSTING =
  "trust-tools: true\nversion: 2\nsteps:\n  - skill: implement\n    tools: [fetch]\n";
const BROKEN = "# Upload.\n# confirm: perhaps\nprint(1)\n";
const CHOICES = {
  model: "opus",
  effort: "high" as const,
  permissionMode: "accept-edits" as const,
  fastMode: false,
};

function treeOf(more: Readonly<Record<string, string>> = {}) {
  return {
    ".verdikt/flows/videos.yaml": TRUSTING,
    [`${TOOLS}/fetch.py`]: "print(1)\n",
    ".claude/skills/implement/SKILL.md": "",
    ...more,
  };
}

describe("the question about the tools of a flow that trusts them", () => {
  let bed: FlowBed;
  let flows: FlowService;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      branches: ["main"],
      remotes: { origin: ["main", "ada/videos"] },
      current: "main",
    });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT,
      tree: treeOf(),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function onBranch(more: Readonly<Record<string, string>>): void {
    bed.git.commitBranch({
      root: FLOW_BED_ROOT,
      ref: BRANCH,
      commit: BRANCH_COMMIT,
      tree: treeOf(more),
    });
  }

  function asking() {
    return {
      startRef: BRANCH,
      inputs: null,
      from: "base" as const,
      taskId: null,
      repoId: bed.repoId,
      prompt: "/videos",
      choices: CHOICES,
    };
  }

  async function trust(): Promise<void> {
    const { flowTrusts } = await flows.prepare(asking());
    await flows.trust({ ...asking(), questions: [], flowTrusts });
  }

  async function start(withoutTools: string[] = []): Promise<void> {
    await createFlowTask(bed, {
      startRef: BRANCH,
      orgId: null,
      id: TASK_ID,
      prompt: "/videos",
      inputs: null,
      from: "base",
      withoutTools,
      session: firstSessionOf(TASK_ID),
    });
  }

  async function toolTrust(): Promise<ToolTrust | null> {
    const [run] = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .ofTasks([TASK_ID]);
    return run?.snapshot.toolTrust ?? null;
  }

  it("shows a tool of the branch whose header does not read, and asks each time for it", async () => {
    onBranch({ [`${TOOLS}/upload.py`]: BROKEN });

    const { flowTrusts, tools } = await flows.prepare(asking());

    expect(flowTrusts).toMatchObject([
      { reason: "tools", tools: ["fetch", "upload"] },
    ]);
    expect(tools?.questions).toMatchObject([
      { name: "upload", content: expect.stringContaining("confirm: perhaps") },
      { name: "fetch" },
    ]);

    await trust();
    await start();
    await expect(toolTrust()).resolves.toMatchObject({
      confirms: { fetch: "none", upload: "always" },
    });
  });

  it("drops the trust when git cannot read the commit the run starts from, whatever the checkout has", async () => {
    onBranch({});
    bed.toolDisk.put(`${FLOW_BED_ROOT}/${TOOLS}/fetch.py`, "print(1)\n");
    const read = bed.git.treeFiles.bind(bed.git);
    vi.spyOn(bed.git, "treeFiles").mockImplementation((input) =>
      input.commit === BRANCH_COMMIT && input.folder === TOOLS
        ? Promise.reject(new Error("no object"))
        : read(input),
    );

    const { flowTrusts, tools } = await flows.prepare(asking());

    expect(flowTrusts).toEqual([]);
    expect(tools?.questions).toMatchObject([{ name: "fetch" }]);
  });

  it("brings back a tool left out earlier that no step names, once the question that lists it had a yes", async () => {
    onBranch({ [`${TOOLS}/upload.py`]: "print(1)\n" });
    await trust();
    await start(["upload"]);
    const tools = bed.module.get(ToolService);
    await expect(tools.leftOutOf(TASK_ID)).resolves.toEqual(["upload"]);
    const place = await vi.waitFor(async () => {
      const ready = await bed.module.get(WorktreeService).placeOf(TASK_ID);
      if (ready === null) throw new Error("the worktree is not ready");
      return ready;
    });
    bed.toolDisk.put(`${place.path}/${TOOLS}/upload.py`, "print(1)\n");
    bed.toolDisk.put(`${place.path}/${TOOLS}/fetch.py`, "print(1)\n");

    await addFlowSession(bed, {
      ...firstSessionOf(TASK_ID),
      id: "0190a3c2-7b1e-7c00-8000-0000000000aa",
      taskId: TASK_ID,
      prompt: "/videos",
    });

    await expect(tools.leftOutOf(TASK_ID)).resolves.toEqual([]);
  });

  it("does not wait long for who changed the file", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT,
      tree: { ...treeOf(), ".verdikt/flows/videos.yaml": "steps: []\n" },
    });
    onBranch({});
    vi.spyOn(bed.module.get(RepoService), "lastChangeOf").mockReturnValue(
      new Promise(() => undefined),
    );

    const { flowTrusts } = await flows.prepare(asking());

    expect(flowTrusts).toMatchObject([{ reason: "branch", changedBy: null }]);
  });

  it("keeps the yes for the file and its tools in one write", async () => {
    onBranch({
      [`${TOOLS}/upload.py`]: "print(1)\n",
      [`${TOOLS}/fetch.py`]: "print(2)\n",
    });
    const kept = bed.module.get(TrustService, { strict: false });
    const all = vi.spyOn(kept, "approveAll");
    const one = vi.spyOn(kept, "approve");

    await trust();

    expect(all).toHaveBeenCalledOnce();
    expect(one).not.toHaveBeenCalled();
  });
});
