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
const MINUTE_MS = 60_000;

describe("ListArchivedQueryHandler", () => {
  let bed: TaskCreationBed;

  afterEach(async () => {
    await bed.module.close();
  });

  async function createTask(id: string, prompt: string): Promise<void> {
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
        orgId: null,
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
      await createTask(LIVE, "Fix the login");
      await createTask(OLDER, "Export the rate card");
      await createTask(NEWER, "Rotate the webhook secret");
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
        new ListArchivedQuery(),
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
        },
      ]);
    });

    it("lists nothing while nothing is archived", async () => {
      bed = await bootTaskCreation();
      await createTask(LIVE, "Fix the login");

      await expect(
        bed.queries.execute(new ListArchivedQuery()),
      ).resolves.toEqual({
        tasks: [],
        flowConversations: [],
        toolConversations: [],
        sessions: [],
      });
    });
  });
});
