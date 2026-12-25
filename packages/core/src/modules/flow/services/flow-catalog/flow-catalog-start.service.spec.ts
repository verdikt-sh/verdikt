import { join } from "node:path";

import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { BranchGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import {
  chooseStartBranch,
  firstSessionOf,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FLOWS = join(FLOW_BED_ROOT, ".verdikt/flows");
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const REMOTE = "refs/remotes/origin/feat/ship";
const LOCAL = "refs/heads/fix/typo";
const CHECKED_OUT = "refs/heads/wip";
const REMOTE_COMMIT = "a".repeat(40);
const LOCAL_COMMIT = "b".repeat(40);
const CHECKED_OUT_COMMIT = "c".repeat(40);
const BASE_COMMIT = "d".repeat(40);
const RUN = "steps:\n  - run: ./scripts/run.sh\n";
const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "ask",
  fastMode: false,
} as const;

function branchOf(name: string) {
  return {
    [`.verdikt/flows/${name}.yaml`]: RUN,
    ".verdikt/flows/both.yaml": `description: From ${name}\n${RUN}`,
    "scripts/run.sh": `#!/bin/sh\necho ${name}\n`,
    [`.claude/skills/${name}-skill/SKILL.md`]: `---\ndescription: ${name}\n---\n`,
  };
}

describe("the project flows of a repo read at the branch its tasks start from", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    const root = FLOW_BED_ROOT;
    bed.git.addRepository({
      root,
      current: "wip",
      branches: ["wip", "fix/typo"],
      remotes: { origin: ["main", "feat/ship"] },
    });
    bed.git.commitBase({ root, commit: BASE_COMMIT, tree: branchOf("main") });
    for (const { ref, commit, name } of [
      { ref: REMOTE, commit: REMOTE_COMMIT, name: "ship" },
      { ref: LOCAL, commit: LOCAL_COMMIT, name: "typo" },
      { ref: CHECKED_OUT, commit: CHECKED_OUT_COMMIT, name: "wip" },
    ]) {
      bed.git.commitBranch({ root, ref, commit, tree: branchOf(name) });
    }
    bed.flowDisk.put(FLOWS, [
      { name: "both", text: `description: Edited\n${RUN}` },
      { name: "draft", text: RUN },
    ]);
    bed.flowDisk.putScripts(root, { "scripts/run.sh": "#!/bin/sh\n" });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function offeredAt(startRef: string | null, taskId?: string) {
    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({
        repoId: bed.repoId,
        startRef,
        taskId: taskId ?? null,
      }),
    );
    return flows.map(({ name, local }) => ({ name, local: local !== null }));
  }

  function expand(startRef: string | null, taskId: string | null = null) {
    return bed.module.get(FlowService).expand({
      repoId: bed.repoId,
      prompt: "/both",
      choices: CHOICES,
      inputs: null,
      from: "base",
      startRef,
      taskId,
    });
  }

  function flowAt(name: string) {
    return bed.queries.execute(
      new GetFlowQuery({
        id: `project:${FLOW_BED_ROOT}:${name}`,
        from: "base",
        startRef: REMOTE,
        taskId: null,
      }),
    );
  }

  function createAt(startRef: string) {
    return createFlowTask(bed, {
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "Fix the login",
      startRef,
      session: firstSessionOf(TASK_ID),
    });
  }

  it.each([
    { why: "a branch of the remote", ref: REMOTE, own: "ship" },
    { why: "a branch of this device", ref: LOCAL, own: "typo" },
  ])(
    "offers the flows of $why and only its own, without those of the folder",
    async ({ ref, own }) => {
      await expect(offeredAt(ref)).resolves.toEqual([
        { name: "both", local: false },
        { name: own, local: false },
      ]);
    },
  );

  it.each([
    { why: "the default branch", ref: null, own: "main" },
    {
      why: "the default branch, named",
      ref: "refs/remotes/origin/main",
      own: "main",
    },
    { why: "the branch checked out", ref: CHECKED_OUT, own: "wip" },
  ])(
    "offers the uncommitted flows of the folder beside those of $why",
    async ({ ref, own }) => {
      await expect(offeredAt(ref)).resolves.toEqual([
        { name: "both", local: true },
        { name: "draft", local: true },
        { name: own, local: false },
      ]);
    },
  );

  it("shows a flow as the branch has it, and none it lacks", async () => {
    await expect(flowAt("both")).resolves.toMatchObject({
      description: "From ship",
      local: null,
      source: { kind: "base", ref: "origin/feat/ship", commit: REMOTE_COMMIT },
    });
    await expect(flowAt("main")).resolves.toBeNull();
  });

  it("runs the scripts the branch has", async () => {
    const launch = await expand(REMOTE);

    expect(launch?.source).toEqual({
      kind: "base",
      ref: "origin/feat/ship",
      commit: REMOTE_COMMIT,
    });
    expect(launch?.flow.steps[0]).toMatchObject({
      script: { content: "#!/bin/sh\necho ship\n" },
    });
  });

  it("lists the skills the branch has", async () => {
    const skills = await bed.module.get(SkillService).list(bed.repoId, {
      startRef: REMOTE,
      taskId: null,
    });

    expect(skills.map(({ name }) => name)).toEqual(["ship-skill"]);
  });

  it("says a branch that is gone is gone, rather than showing the flows of another", async () => {
    const gone = "refs/remotes/origin/feat/gone";

    await expect(offeredAt(gone)).rejects.toBeInstanceOf(BranchGoneException);
    await expect(expand(gone)).rejects.toBeInstanceOf(BranchGoneException);
    await expect(createAt(gone)).rejects.toBeInstanceOf(BranchGoneException);
    await expect(taskTitles(bed)).resolves.toEqual([]);
  });

  it("keeps the flows and scripts of the branch a task started from, then takes the default branch's once it is gone", async () => {
    await createAt(LOCAL);
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).placeOf(TASK_ID),
      ).resolves.not.toBeNull();
    });

    await expect(offeredAt(null, TASK_ID)).resolves.toEqual([
      { name: "both", local: false },
      { name: "typo", local: false },
    ]);
    await expect(expand(null, TASK_ID)).resolves.toMatchObject({
      source: { ref: "fix/typo" },
    });

    bed.git.dropBranch(FLOW_BED_ROOT, "fix/typo");
    await expect(expand(null, TASK_ID)).resolves.toMatchObject({
      source: { ref: "origin/main" },
    });
  });

  it("refuses the inputs of a flow the branch does not have", async () => {
    await expect(
      bed.module.get(FlowService).expand({
        repoId: bed.repoId,
        prompt: "/main",
        choices: CHOICES,
        inputs: {},
        from: "base",
        startRef: REMOTE,
        taskId: null,
      }),
    ).rejects.toBeInstanceOf(FlowNotFoundException);
  });

  it("leaves the groups of the Flows page on the default branch", async () => {
    await chooseStartBranch(bed, { repoId: bed.repoId, ref: REMOTE });

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(
      groups.flatMap(({ flows }) => flows.map(({ name }) => name)),
    ).toEqual(["both", "draft", "main"]);
  });

  it("tells who watches the catalogue when a branch is chosen, and when the one chosen moves", async () => {
    const told = vi.fn<(change: object) => void>();
    const stop = new AbortController();
    const watching = (async () => {
      const changes = bed.module
        .get(FlowService)
        .watchCatalog({ signal: stop.signal });
      for await (const change of changes) {
        told(change);
      }
    })();

    await chooseStartBranch(bed, { repoId: bed.repoId, ref: LOCAL });
    await vi.waitFor(() => {
      expect(told).toHaveBeenCalledTimes(1);
      expect(bed.watcher.watched).toContain(
        join(FLOW_BED_ROOT, ".git/refs/heads/fix"),
      );
    });
    bed.watcher.write(join(FLOW_BED_ROOT, ".git/refs/heads/fix/typo"));

    await vi.waitFor(() => {
      expect(told).toHaveBeenCalledTimes(2);
    });
    stop.abort();
    await watching;
  });
});
