import type { TestingModule } from "@nestjs/testing";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";
import { TeamService } from "@repo/core/modules/team/team.service";
import { testDatabaseKind } from "@repo/core/test-utils/database-under-test";
import { bootDocuments } from "@repo/core/test-utils/document-testing";
import { soloServerModules } from "@repo/core/test-utils/server-testing";
import { mirroredTaskIds } from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const NOW = new Date("2026-11-25T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const CREATED = "2026-11-01T09:00:00.000Z";

function taskRow(
  id: string,
  change: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id,
    owner: "grace",
    visibility: "organization",
    createdAt: CREATED,
    updatedAt: "2026-11-02T09:00:00.000Z",
    deletedAt: null,
    title: `Task ${id}`,
    repoName: "verdikt",
    branch: "feat/x",
    position: 1,
    state: "doing",
    pinned: false,
    archivedAt: null,
    archivedDocuments: null,
    ...change,
  };
}

function documentRow(
  id: string,
  change: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id,
    owner: "grace",
    visibility: "organization",
    createdAt: CREATED,
    updatedAt: "2026-11-03T09:00:00.000Z",
    deletedAt: null,
    taskId: "task-1",
    path: `${id}.md`,
    contentHash: `hash-${id}`,
    size: 12,
    ...change,
  };
}

const LONG_AGO = new Date(NOW.getTime() - 40 * DAY).toISOString();

describe.runIf(testDatabaseKind() === "sqlite")(
  "MemberTaskRepository and TeamService, on SQLite only: the member_* tables exist in the host's database alone",
  () => {
    let module: TestingModule;
    let team: TeamService;
    let memberTasks: MemberTaskRepositoryPort;
    let db: TeamDb;

    beforeEach(async () => {
      ({ module } = await bootDocuments({
        imports: [...soloServerModules(), CoreTeamModule],
      }));
      team = module.get(TeamService);
      memberTasks = module.get<symbol, MemberTaskRepositoryPort>(
        MEMBER_TASK_REPOSITORY,
      );
      db = module.get<symbol, TeamDb>(TEAM_DB);
      vi.spyOn(module.get(ClockService), "now").mockReturnValue(NOW);
    });

    afterEach(async () => {
      await module.close();
    });

    async function rows(): Promise<unknown> {
      return {
        tasks: await db
          .selectFrom("member_task")
          .select(["id", "title", "updated_at"])
          .orderBy("id")
          .execute(),
        documents: await db
          .selectFrom("member_document")
          .select(["id", "task_id", "updated_at"])
          .orderBy("id")
          .execute(),
        outside: await db
          .selectFrom("member_task_outside")
          .select(["org_id", "task_id"])
          .orderBy("task_id")
          .execute(),
      };
    }

    it("mirrors another member's task and its documents, and a replayed page changes nothing", async () => {
      const page = {
        orgId: ORG,
        tasks: [taskRow("task-1")],
        documents: [documentRow("doc-1"), documentRow("doc-2")],
      };

      const first = await team.applyRemote(page);
      const stored = await rows();
      const replayed = await team.applyRemote(page);

      expect(first).toEqual({
        touched: new Set(["task-1"]),
        dropped: new Set(),
        withdrawn: new Set(),
        replay: false,
      });
      expect(replayed).toEqual({
        touched: new Set(),
        dropped: new Set(),
        withdrawn: new Set(),
        replay: false,
      });
      await expect(rows()).resolves.toEqual(stored);
      const [task] = await memberTasks.findByIds(ORG, ["task-1"]);
      expect(task?.title).toBe("Task task-1");
      expect(task?.owner).toBe("grace");
      expect(task?.repoName).toBe("verdikt");
      expect(task?.branch).toBe("feat/x");
      expect(task?.archivedAt).toBeNull();
      expect(
        task?.documents.map((document) => ({
          path: document.path,
          hash: document.contentHash,
          size: document.size,
          owner: document.owner,
          orgId: document.orgId,
        })),
      ).toEqual([
        {
          path: "doc-1.md",
          hash: "hash-doc-1",
          size: 12,
          owner: "grace",
          orgId: ORG,
        },
        {
          path: "doc-2.md",
          hash: "hash-doc-2",
          size: 12,
          owner: "grace",
          orgId: ORG,
        },
      ]);
    });

    it("keeps whether its member turned the task on or off, and counts a state the pull never wrote as a change", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1", { state: "off" }), taskRow("task-2")],
        documents: [],
      });
      await db
        .updateTable("member_task")
        .set({ state: "off" })
        .where("id", "=", "task-2")
        .execute();

      const again = await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1", { state: "off" }), taskRow("task-2")],
        documents: [],
      });

      expect(again.touched).toEqual(new Set(["task-2"]));
      const tasks = await memberTasks.findByIds(ORG, ["task-1", "task-2"]);
      expect(tasks.map((task) => [task.id, task.state])).toEqual([
        ["task-1", "off"],
        ["task-2", "on"],
      ]);
    });

    it("keeps the remote of a task's repository, and none for a task an older app saved", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [
          taskRow("task-1", { repoRemote: "github.com/verdikt-sh/verdikt" }),
          taskRow("task-2"),
        ],
        documents: [],
      });

      const tasks = await memberTasks.findByIds(ORG, ["task-1", "task-2"]);

      expect(tasks.map(({ id, repoRemote }) => ({ id, repoRemote }))).toEqual([
        { id: "task-1", repoRemote: "github.com/verdikt-sh/verdikt" },
        { id: "task-2", repoRemote: null },
      ]);
    });

    it("takes a newer version of a task and a document, and removes a deleted document", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1")],
        documents: [documentRow("doc-1"), documentRow("doc-2")],
      });

      const applied = await team.applyRemote({
        orgId: ORG,
        tasks: [
          taskRow("task-1", {
            title: "Renamed",
            updatedAt: "2026-11-04T09:00:00.000Z",
          }),
        ],
        documents: [
          documentRow("doc-1", { updatedAt: "2026-11-05T09:00:00.000Z" }),
          documentRow("doc-2", { deletedAt: "2026-11-05T09:00:00.000Z" }),
          documentRow("doc-3", { deletedAt: "2026-11-05T09:00:00.000Z" }),
        ],
      });

      expect(applied.touched).toEqual(new Set(["task-1"]));
      await expect(rows()).resolves.toEqual({
        tasks: [
          {
            id: "task-1",
            title: "Renamed",
            updated_at: new Date("2026-11-04T09:00:00.000Z"),
          },
        ],
        documents: [
          {
            id: "doc-1",
            task_id: "task-1",
            updated_at: new Date("2026-11-05T09:00:00.000Z"),
          },
        ],
        outside: [],
      });
    });

    it("counts a task as touched when only one of its documents changed", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1")],
        documents: [documentRow("doc-1")],
      });

      const changed = await team.applyRemote({
        orgId: ORG,
        tasks: [],
        documents: [
          documentRow("doc-1", { updatedAt: "2026-11-06T09:00:00.000Z" }),
        ],
      });
      const removed = await team.applyRemote({
        orgId: ORG,
        tasks: [],
        documents: [
          documentRow("doc-1", { deletedAt: "2026-11-07T09:00:00.000Z" }),
        ],
      });

      expect(changed.touched).toEqual(new Set(["task-1"]));
      expect(removed.touched).toEqual(new Set(["task-1"]));
      await expect(memberTasks.getById("task-1")).resolves.toMatchObject({
        documents: [],
      });
    });

    it("skips a row it cannot read, and reads nothing from a page without member rows", async () => {
      const read = vi.spyOn(memberTasks, "findByIds");

      const empty = await team.applyRemote({
        orgId: ORG,
        tasks: [],
        documents: [],
      });
      const broken = await team.applyRemote({
        orgId: ORG,
        tasks: [{ id: "broken" }],
        documents: [{ id: "x" }],
      });

      expect(empty).toEqual({
        touched: new Set(),
        dropped: new Set(),
        withdrawn: new Set(),
        replay: false,
      });
      expect(broken).toEqual(empty);
      expect(read).toHaveBeenCalledTimes(1);
      await expect(rows()).resolves.toEqual({
        tasks: [],
        documents: [],
        outside: [],
      });
    });

    it("keeps a document pulled before its task, unread until the task lands in a later page", async () => {
      const early = await team.applyRemote({
        orgId: ORG,
        tasks: [],
        documents: [
          documentRow("doc-1", { taskId: "task-9" }),
          documentRow("doc-2", {
            taskId: "task-9",
            deletedAt: "2026-11-03T09:00:00.000Z",
          }),
        ],
      });
      await expect(memberTasks.findAll()).resolves.toEqual([]);
      await expect(team.placed(ORG, ["task-9"])).resolves.toEqual({
        mirrored: new Set(),
        outside: new Set(),
      });

      const landed = await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-9", { updatedAt: "2026-11-10T09:00:00.000Z" })],
        documents: [],
      });

      expect(early.touched).toEqual(new Set());
      expect(landed.touched).toEqual(new Set(["task-9"]));
      const [task] = await memberTasks.findByIds(ORG, ["task-9"]);
      expect(task?.documents.map(({ id }) => id)).toEqual(["doc-1"]);
      await expect(team.placed(ORG, ["task-9", "task-8"])).resolves.toEqual({
        mirrored: new Set(["task-9"]),
        outside: new Set(),
      });
    });

    it("skips a document whose task is out of the window, and lets go of one pulled before its task left", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [],
        documents: [documentRow("doc-1", { taskId: "task-9" })],
      });
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-9", { archivedAt: LONG_AGO })],
        documents: [],
      });

      await team.applyRemote({
        orgId: ORG,
        tasks: [],
        documents: [documentRow("doc-2", { taskId: "task-9" })],
      });

      await expect(rows()).resolves.toEqual({
        tasks: [],
        documents: [],
        outside: [{ org_id: ORG, task_id: "task-9" }],
      });
      await expect(team.placed(ORG, ["task-9"])).resolves.toEqual({
        mirrored: new Set(),
        outside: new Set(["task-9"]),
      });
    });

    it("keeps only the id of a task archived outside the window, and lets its documents go", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1")],
        documents: [documentRow("doc-1")],
      });

      const applied = await team.applyRemote({
        orgId: ORG,
        tasks: [
          taskRow("task-1", {
            archivedAt: LONG_AGO,
            updatedAt: "2026-11-08T09:00:00.000Z",
          }),
          taskRow("task-2", { archivedAt: LONG_AGO }),
        ],
        documents: [documentRow("doc-2", { taskId: "task-2" })],
      });

      expect(applied).toEqual({
        touched: new Set(),
        dropped: new Set(["task-1", "task-2"]),
        withdrawn: new Set(),
        replay: false,
      });
      await expect(rows()).resolves.toEqual({
        tasks: [],
        documents: [],
        outside: [
          { org_id: ORG, task_id: "task-1" },
          { org_id: ORG, task_id: "task-2" },
        ],
      });
    });

    it("asks for a replay when a task outside the window comes back", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1", { archivedAt: LONG_AGO })],
        documents: [],
      });

      const applied = await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1", { updatedAt: "2026-11-20T09:00:00.000Z" })],
        documents: [],
      });

      expect(applied.replay).toBe(true);
      await expect(mirroredTaskIds(module)).resolves.toEqual(["task-1"]);
      await expect(rows()).resolves.toMatchObject({ outside: [] });
    });

    it("removes a deleted task with its documents, and forgets it was outside", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1"), taskRow("task-2", { archivedAt: LONG_AGO })],
        documents: [documentRow("doc-1")],
      });

      const applied = await team.applyRemote({
        orgId: ORG,
        tasks: [
          taskRow("task-1", { deletedAt: "2026-11-21T09:00:00.000Z" }),
          taskRow("task-2", { deletedAt: "2026-11-21T09:00:00.000Z" }),
        ],
        documents: [],
      });

      expect(applied.dropped).toEqual(new Set(["task-1", "task-2"]));
      await expect(rows()).resolves.toEqual({
        tasks: [],
        documents: [],
        outside: [],
      });
    });

    it("keeps the last version of a task named twice in one page", async () => {
      const applied = await team.applyRemote({
        orgId: ORG,
        tasks: [
          taskRow("task-1", { archivedAt: LONG_AGO }),
          taskRow("task-1", { updatedAt: "2026-11-09T09:00:00.000Z" }),
        ],
        documents: [],
      });

      expect(applied.touched).toEqual(new Set(["task-1"]));
      await expect(rows()).resolves.toMatchObject({ outside: [] });
    });

    it("prunes the tasks that left the window, at most once a day", async () => {
      const clock = vi.spyOn(module.get(ClockService), "now");
      clock.mockReturnValue(new Date(NOW.getTime() - 20 * DAY));
      await team.applyRemote({
        orgId: ORG,
        tasks: [
          taskRow("task-1", {
            archivedAt: new Date(NOW.getTime() - 35 * DAY).toISOString(),
          }),
          taskRow("task-2"),
        ],
        documents: [documentRow("doc-1")],
      });
      clock.mockReturnValue(NOW);
      const lookups = vi.spyOn(memberTasks, "findArchived");

      await expect(team.passed(ORG)).resolves.toEqual(new Set(["task-1"]));
      await expect(rows()).resolves.toMatchObject({
        tasks: [{ id: "task-2" }],
        documents: [],
        outside: [{ org_id: ORG, task_id: "task-1" }],
      });
      clock.mockReturnValue(new Date(NOW.getTime() + DAY - 1));
      await expect(team.passed(ORG)).resolves.toEqual(new Set());
      clock.mockReturnValue(new Date(NOW.getTime() + DAY));
      await expect(team.passed(ORG)).resolves.toEqual(new Set());

      expect(lookups).toHaveBeenCalledTimes(2);
    });

    it("prunes again at the next pass when a prune failed", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1", { archivedAt: NOW.toISOString() })],
        documents: [],
      });
      vi.spyOn(memberTasks, "findArchived").mockRejectedValueOnce(
        new Error("the database is busy"),
      );
      vi.spyOn(module.get(ClockService), "now").mockReturnValue(
        new Date(NOW.getTime() + 31 * DAY),
      );

      await expect(team.passed(ORG)).rejects.toThrow("the database is busy");
      await expect(team.passed(ORG)).resolves.toEqual(new Set(["task-1"]));
    });

    it("finds the tasks that hold some documents, each once, and none for an unknown document", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1"), taskRow("task-2"), taskRow("task-3")],
        documents: [
          documentRow("doc-1"),
          documentRow("doc-2"),
          documentRow("doc-3", { taskId: "task-2" }),
          documentRow("doc-4", { taskId: "task-3" }),
        ],
      });

      const tasks = await memberTasks.findByDocumentIds([
        "doc-3",
        "doc-1",
        "doc-2",
        "doc-9",
      ]);

      expect(tasks.map(({ id }) => id)).toEqual(["task-1", "task-2"]);
      expect(tasks[0]?.documents.map(({ id }) => id)).toEqual([
        "doc-1",
        "doc-2",
      ]);
      await expect(memberTasks.findByDocumentIds([])).resolves.toEqual([]);
    });

    it("reads, saves and deletes a mirrored task as a whole", async () => {
      await team.applyRemote({
        orgId: ORG,
        tasks: [taskRow("task-1"), taskRow("task-2")],
        documents: [documentRow("doc-1")],
      });
      const first = await memberTasks.getById("task-1");
      const second = await memberTasks.getById("task-2");
      if (first === null || second === null) {
        throw new Error("the mirrored tasks were not found");
      }

      await memberTasks.save([]);
      await memberTasks.save(second);

      await expect(memberTasks.findAll()).resolves.toHaveLength(2);
      await expect(memberTasks.getById("task-9")).resolves.toBeNull();
      await expect(
        memberTasks.findByIds("another-org", ["task-1"]),
      ).resolves.toEqual([]);
      await expect(memberTasks.delete(first)).resolves.toBe(true);
      await expect(memberTasks.delete(first)).resolves.toBe(false);
      await expect(rows()).resolves.toMatchObject({
        tasks: [{ id: "task-2" }],
        documents: [],
      });
    });
  },
);
