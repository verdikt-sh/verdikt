import { EVERY_SPACE, oneSpace } from "@repo/core/libs/space/space-read";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import {
  archiveSession,
  archiveTask,
} from "@repo/core/test-utils/archive-testing";
import {
  bootTaskCreation,
  firstSessionIdOf,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = "/code/platform";
const LIVE = "0190a3c2-7b1e-7c00-8000-000000000001";
const OLDER = "0190a3c2-7b1e-7c00-8000-000000000002";
const NEWER = "0190a3c2-7b1e-7c00-8000-000000000003";
const SECOND_OF_LIVE = "0190a3c2-7b1e-7c00-9000-0000000000a1";
const SECOND_OF_NEWER = "0190a3c2-7b1e-7c00-9000-0000000000a3";
const ORG_TASK = "0190a3c2-7b1e-7c00-8000-000000000004";
const ORG_LIVE = "0190a3c2-7b1e-7c00-8000-000000000005";
const SECOND_OF_ORG_LIVE = "0190a3c2-7b1e-7c00-9000-0000000000a5";
const NORTHWIND = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000bb",
};
const MINUTE_MS = 60_000;

describe("ListArchivedQueryHandler", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function createTask({
    id,
    prompt,
    orgId = null,
  }: {
    id: string;
    prompt: string;
    orgId?: string | null;
  }): Promise<void> {
    const repo = await bed.addRepo({ root: ROOT });
    await bed.commands.execute(
      new CreateTaskCommand({
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: null,
        startRef: null,
        inputs: null,
        from: "base",
        orgId,
        id,
        prompt,
        repoId: repo.id,
        session: firstSessionOf(id),
      }),
    );
  }

  async function addSession(session: {
    id: string;
    taskId: string;
    prompt: string;
  }): Promise<void> {
    await bed.module.get(SessionService).create({
      ...session,
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  }

  async function archiveTaskNow(taskId: string): Promise<Date> {
    const at = bed.clock.now();
    await archiveTask(bed.module, { taskId, at });
    bed.clock.advance(MINUTE_MS);
    return at;
  }

  async function archiveSessionNow(sessionId: string): Promise<Date> {
    const at = bed.clock.now();
    await archiveSession(bed.module, { sessionId, at });
    bed.clock.advance(MINUTE_MS);
    return at;
  }

  describe("when the tasks are stored", () => {
    it("lists the archived tasks and the archived sessions of live tasks, the latest archived first", async () => {
      bed = await bootTaskCreation();
      await createTask({ id: LIVE, prompt: "Fix the login" });
      await createTask({ id: OLDER, prompt: "Export the rate card" });
      await createTask({ id: NEWER, prompt: "Rotate the webhook secret" });
      await addSession({
        id: SECOND_OF_LIVE,
        taskId: LIVE,
        prompt: "Try a CSS-only toggle",
      });
      await addSession({
        id: SECOND_OF_NEWER,
        taskId: NEWER,
        prompt: "Benchmark against staging",
      });

      const olderAt = await archiveTaskNow(OLDER);
      await archiveSessionNow(firstSessionIdOf(OLDER));
      await archiveSessionNow(SECOND_OF_NEWER);
      const liveSessionAt = await archiveSessionNow(SECOND_OF_LIVE);
      const newerAt = await archiveTaskNow(NEWER);

      const { tasks, sessions } = await bed.queries.execute(
        new ListArchivedQuery({ space: oneSpace(null) }),
      );

      expect(tasks).toEqual([
        {
          id: NEWER,
          title: "Rotate the webhook secret",
          flowName: null,
          repoName: "platform",
          sessionCount: 2,
          documentCount: null,
          onCheckout: false,
          archivedAt: newerAt,
          orgId: null,
        },
        {
          id: OLDER,
          title: "Export the rate card",
          flowName: null,
          repoName: "platform",
          sessionCount: 1,
          documentCount: null,
          onCheckout: false,
          archivedAt: olderAt,
          orgId: null,
        },
      ]);
      expect(sessions).toEqual([
        {
          id: SECOND_OF_LIVE,
          title: "Try a CSS-only toggle",
          taskId: LIVE,
          taskTitle: "Fix the login",
          repoName: "platform",
          archivedAt: liveSessionAt,
          orgId: null,
        },
      ]);
    });

    it("lists nothing while nothing is archived", async () => {
      bed = await bootTaskCreation();
      await createTask({ id: LIVE, prompt: "Fix the login" });

      await expect(
        bed.queries.execute(new ListArchivedQuery({ space: oneSpace(null) })),
      ).resolves.toEqual({
        tasks: [],
        flowConversations: [],
        toolConversations: [],
        sessions: [],
      });
    });
  });

  describe("when two organisations share one repository", () => {
    it("lists only the archives of the space asked for, or of every space each marked with its own", async () => {
      bed = await bootTaskCreation();
      await bed.module.get(PreferenceService).attachOrganisation(NORTHWIND);
      await createTask({ id: LIVE, prompt: "Fix the login" });
      await createTask({ id: OLDER, prompt: "Export the rate card" });
      await createTask({
        id: ORG_LIVE,
        prompt: "Ship the invoices",
        orgId: NORTHWIND.orgId,
      });
      await createTask({
        id: ORG_TASK,
        prompt: "Rotate the webhook secret",
        orgId: NORTHWIND.orgId,
      });
      await addSession({
        id: SECOND_OF_LIVE,
        taskId: LIVE,
        prompt: "Try a CSS-only toggle",
      });
      await addSession({
        id: SECOND_OF_ORG_LIVE,
        taskId: ORG_LIVE,
        prompt: "Benchmark against staging",
      });
      await archiveTaskNow(OLDER);
      await archiveTaskNow(ORG_TASK);
      await archiveSessionNow(SECOND_OF_LIVE);
      await archiveSessionNow(SECOND_OF_ORG_LIVE);

      const personal = await bed.queries.execute(
        new ListArchivedQuery({ space: oneSpace(null) }),
      );
      const northwind = await bed.queries.execute(
        new ListArchivedQuery({ space: oneSpace(NORTHWIND.orgId) }),
      );

      expect(personal.tasks.map(({ id }) => id)).toEqual([OLDER]);
      expect(personal.sessions.map(({ id }) => id)).toEqual([SECOND_OF_LIVE]);
      expect(northwind.tasks.map(({ id }) => id)).toEqual([ORG_TASK]);
      expect(northwind.sessions.map(({ id }) => id)).toEqual([
        SECOND_OF_ORG_LIVE,
      ]);
      const every = await bed.queries.execute(
        new ListArchivedQuery({ space: EVERY_SPACE }),
      );
      expect(every.tasks.map(({ id, orgId }) => [id, orgId])).toEqual(
        expect.arrayContaining([
          [OLDER, null],
          [ORG_TASK, NORTHWIND.orgId],
        ]),
      );
      expect(every.tasks).toHaveLength(2);
      expect(every.sessions.map(({ id, orgId }) => [id, orgId])).toEqual(
        expect.arrayContaining([
          [SECOND_OF_LIVE, null],
          [SECOND_OF_ORG_LIVE, NORTHWIND.orgId],
        ]),
      );
      expect(every.sessions).toHaveLength(2);
    });
  });
});
