import { ArchiveTaskCommand } from "@repo/core/modules/archive/commands/archive-task/archive-task.command";
import { RestoreTaskCommand } from "@repo/core/modules/archive/commands/restore-task/restore-task.command";
import { AwaitArchiveQuery } from "@repo/core/modules/archive/queries/await-archive/await-archive.query";
import { AwaitRestoreQuery } from "@repo/core/modules/archive/queries/await-restore/await-restore.query";
import { bootFlowArchives } from "@repo/core/test-utils/archive-run-testing";
import {
  archivedOf,
  changeFlow,
  deleteFlow,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
  flowConversationsOf,
  writeNewFlow,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WRITING = "0190a3c2-7b1e-7c00-8000-000000000001";
const CHANGING = "0190a3c2-7b1e-7c00-8000-000000000002";
const PERSONAL = "0190a3c2-7b1e-7c00-8000-000000000003";
const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;

describe("the conversations of a flow, once archived", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlowArchives();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function write(id: string, level: "project" | "personal") {
    return writeNewFlow(bed, {
      id,
      repoId: level === "personal" ? null : bed.repoId,
      level,
      name: "release",
      from: null,
      request: "Tag the release",
      session: firstSessionOf(id),
    });
  }

  async function listedIds(): Promise<string[]> {
    return (await flowConversationsOf(bed)).map(({ task }) => task.id);
  }

  async function archivedIds(): Promise<string[]> {
    const { tasks, flowConversations } = await archivedOf(bed);
    expect(tasks).toEqual([]);
    return flowConversations.map(({ id }) => id);
  }

  it("archives the conversation that wrote a deleted flow, and leaves the ones that changed it", async () => {
    const { flowId } = await write(WRITING, "project");
    bed.flowDisk.put(FLOWS, [{ name: "release", text: "steps: []\n" }]);
    await changeFlow(bed, {
      id: CHANGING,
      flowId,
      request: "Add notes",
      session: firstSessionOf(CHANGING),
    });

    await deleteFlow(bed, flowId);

    await vi.waitFor(async () => {
      await expect(archivedIds()).resolves.toEqual([WRITING]);
    });
    await expect(listedIds()).resolves.toEqual([CHANGING]);
  });

  it.each([
    { level: "project" as const, path: FLOW_BED_ROOT, place: "platform" },
    {
      level: "personal" as const,
      path: `${FAKE_HOME}/.verdikt`,
      place: "Personal",
    },
  ])(
    "archives a $level conversation and restores it where it worked, touching no folder",
    async ({ level, path, place }) => {
      const { flowId } = await write(PERSONAL, level);

      await bed.commands.execute(new ArchiveTaskCommand({ taskId: PERSONAL }));
      await expect(
        bed.queries.execute(new AwaitArchiveQuery({ taskId: PERSONAL })),
      ).resolves.toEqual({ outcome: "done" });

      await expect(listedIds()).resolves.toEqual([]);
      const { flowConversations } = await archivedOf(bed);
      expect(flowConversations).toEqual([
        {
          id: PERSONAL,
          flowId,
          flowName: "release",
          request: "Tag the release",
          place,
          orgId: null,
          archivedAt: expect.any(Date),
        },
      ]);

      await bed.commands.execute(new RestoreTaskCommand({ taskId: PERSONAL }));
      await expect(
        bed.queries.execute(new AwaitRestoreQuery({ taskId: PERSONAL })),
      ).resolves.toMatchObject({ outcome: "done", path });

      const [restored] = await flowConversationsOf(bed);
      expect(restored?.task).toMatchObject({
        id: PERSONAL,
        worktree: { kind: "checkout", status: "ready", path },
      });
      expect(bed.git.worktreesOf(FLOW_BED_ROOT)).toEqual([]);
    },
  );
});
