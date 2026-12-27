import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { stopRunOf } from "@repo/core/test-utils/flow-run-testing";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  type FakeTree,
  FLOW_BED_ROOT,
  type FlowBed,
  putOnBranch,
} from "@repo/core/test-utils/flow-testing";
import {
  firstSessionOf,
  retryWorktree,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const OLD = "#!/bin/sh\necho old\n";
const NEW = "#!/bin/sh\necho new\n";
const SHIP = "steps:\n  - run: ./scripts/ship.sh\n";
const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "ask",
  fastMode: false,
} as const;

describe("the scripts a flow brings into its task's worktree", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    onBase({
      ".verdikt/flows/ship.yaml": SHIP,
      "scripts/ship.sh": OLD,
    });
    bed.flowDisk.put(FLOWS, [{ name: "ship", text: SHIP }]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/ship.sh": NEW });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function onBase(tree: FakeTree, commit = COMMIT): void {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({ root: FLOW_BED_ROOT, commit, tree });
  }

  async function started(prompt: string, from: "base" | "local") {
    const start = {
      repoId: bed.repoId,
      prompt,
      from,
      inputs: null,
      choices: CHOICES,
      startRef: null,
      taskId: null,
    };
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
    return createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from,
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID),
    });
  }

  async function inWorktree(path: string): Promise<string | null> {
    const worktree = await vi.waitFor(async () => {
      const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
      if (place === null) {
        throw new Error("the worktree is not ready");
      }
      return place.path;
    });
    const file = await bed.disk.readFile({
      worktree,
      path,
      maxBytes: 4096,
      sniffBytes: 0,
    });
    return file === null ? null : new TextDecoder().decode(file.bytes);
  }

  it("brings the scripts of the local copy as they are on this computer", async () => {
    await started("/ship", "local");

    await expect(inWorktree("scripts/ship.sh")).resolves.toBe(NEW);
  });

  it.each(["base", "local"] as const)(
    "writes no script into the checkout a flow that says task: false runs in, from its %s version",
    async (from) => {
      const text = `task: false\n${SHIP}`;
      onBase({ ".verdikt/flows/ship.yaml": text, "scripts/ship.sh": OLD });
      bed.flowDisk.put(FLOWS, [{ name: "ship", text }]);

      await started("/ship", from);

      await expect(
        bed.module.get(WorktreeService).placeOf(TASK_ID),
      ).resolves.toMatchObject({ path: FLOW_BED_ROOT });
      await expect(inWorktree("scripts/ship.sh")).resolves.toBeNull();
    },
  );

  it("brings the scripts of a flow only this computer has, with those of the flow it runs", async () => {
    bed.flowDisk.put(FLOWS, [
      { name: "ship", text: SHIP },
      { name: "tag", text: "steps:\n  - run: ./scripts/tag.sh\n" },
      {
        name: "release",
        text: "steps:\n  - run: ./scripts/check.sh\n  - flow: tag\n",
      },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/tag.sh": NEW,
      "scripts/check.sh": OLD,
    });

    await started("/release", "base");

    await expect(inWorktree("scripts/check.sh")).resolves.toBe(OLD);
    await expect(inWorktree("scripts/tag.sh")).resolves.toBe(NEW);
  });

  it("brings nothing for the flow of the base ref, whose worktree has its scripts", async () => {
    await started("/ship", "base");

    await expect(inWorktree("scripts/ship.sh")).resolves.toBeNull();
  });

  it("brings them again when the worktree that failed is made again", async () => {
    bed.disk.failWrites = true;
    await started("/ship", "local");
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).failureOf(TASK_ID),
      ).resolves.not.toBeNull();
    });
    bed.disk.failWrites = false;

    await retryWorktree(bed, TASK_ID);

    await expect(inWorktree("scripts/ship.sh")).resolves.toBe(NEW);
  });

  it("updates a script the task left as its branch started, once the base ref moved on, and keeps the one it changed", async () => {
    await started("/ship", "base");
    await inWorktree("scripts/ship.sh");
    const moved = { ".verdikt/flows/ship.yaml": SHIP, "scripts/ship.sh": NEW };
    bed.git.forkAt({
      root: FLOW_BED_ROOT,
      commit: COMMIT,
      tree: { "scripts/ship.sh": OLD },
    });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: "d".repeat(40),
      tree: moved,
    });
    const frozen = async (content: string) => {
      await putOnBranch(bed, {
        taskId: TASK_ID,
        scripts: { "scripts/ship.sh": content },
      });
      const launch = await bed.module.get(FlowService).expand({
        startRef: null,
        repoId: bed.repoId,
        prompt: "/ship",
        choices: CHOICES,
        inputs: null,
        from: "base",
        taskId: TASK_ID,
      });
      return launch?.flow.steps[0];
    };

    await stopped();
    await expect(frozen(OLD)).resolves.toMatchObject({
      script: { content: NEW },
    });
    const changed = "#!/bin/sh\necho mine\n";
    await expect(frozen(changed)).resolves.toMatchObject({
      script: { content: changed },
    });
  });

  it("leaves alone a script a run of the task still going on uses", async () => {
    await started("/ship", "local");
    await inWorktree("scripts/ship.sh");
    await putOnBranch(bed, {
      taskId: TASK_ID,
      scripts: { "scripts/ship.sh": NEW },
    });

    await addFlowSession(bed, {
      ...firstSessionOf(TASK_ID),
      id: "0190a3c2-7b1e-7c00-8000-0000000000aa",
      taskId: TASK_ID,
      prompt: "/ship",
    });

    await expect(inWorktree("scripts/ship.sh")).resolves.toBe(NEW);
  });

  async function stopped(): Promise<void> {
    const runs = await bed.module.get(FlowService).taskRuns([TASK_ID]);
    for (const { runId } of runs) {
      await stopRunOf(bed.module, runId);
    }
  }
});
