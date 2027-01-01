import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import {
  replyInThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const LATER_THREAD = "0190a3c2-7b1e-7c00-8000-000000010002";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const LATER_COMMENT = "0190a3c2-7b1e-7c00-8000-000000020002";

interface Hold {
  reached: Promise<void>;
  release: () => void;
}

function paused(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 100);
  });
}

function holdOnce<Args extends unknown[], Result>(
  call: (...args: Args) => Promise<Result>,
): Hold & { held: (...args: Args) => Promise<Result> } {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  return {
    reached: reached.promise,
    release: released.resolve,
    held: async (...args) => {
      const result = await call(...args);
      reached.resolve();
      await released.promise;
      return result;
    },
  };
}

describe("SyncLeaveService while something else is being written", () => {
  let bed: SyncDeliveryBed;

  beforeEach(async () => {
    bed = await bootSyncDelivery({ restarts: true });
    await bed.connect();
    await bed.createTask(1, "Fix the login");
    bed.tick();
    await bed.settle();
  });

  afterEach(async () => {
    await bed.close();
  });

  function holdMemberNames(): Hold {
    const server = bed.core.module.get(ServerService);
    const hold = holdOnce(server.memberNames.bind(server));
    vi.spyOn(server, "memberNames").mockImplementationOnce(hold.held);
    return hold;
  }

  async function leaveDuring(
    { reached, release }: Hold,
    writing: Promise<unknown>,
  ): Promise<void> {
    await reached;
    const leaving = bed.core.commands.execute(
      new DisconnectCommand({ orgId: bed.orgId, leavesBehind: false }),
    );
    await Promise.race([leaving, paused()]);
    release();
    await Promise.all([writing, leaving]);
    bed.tick();
  }

  function writeThread(threadId: string, commentId: string): Promise<unknown> {
    return writeCommentThread(bed.core.commands, {
      threadId,
      taskId: documentTaskId(1),
      path: "plan.md",
      commentIds: [commentId],
    });
  }

  it("keeps the session of a sign-in the keychain was still writing when the held leave ran", async () => {
    const organisations = bed.core.module.get<
      symbol,
      SyncOrganisationRepositoryPort
    >(SYNC_ORGANISATION_REPOSITORY);
    const rows = await organisations.findOfOrganisation(bed.orgId);
    for (const row of rows) row.leave(bed.core.clock.now());
    await organisations.save(rows);
    bed.lockKeychain(true);
    await bed.restart();
    await bed.settle();
    bed.lockKeychain(false);

    const release = bed.holdKeychainWrites();
    const connecting = bed.connect();
    await paused();
    release();
    await connecting;
    await bed.settle();

    await expect(bed.server.connections()).resolves.toMatchObject([
      { orgId: bed.orgId },
    ]);
    bed.tick();
    await bed.createTask(2, "Written after");
    await bed.settle();
    expect(bed.titlesOn(bed.orgId)).toContain("Written after");
  });

  it("never sends what is written after the leave in a task created while its organisation was left", async () => {
    const sessions = bed.core.module.get(SessionService);
    const hold = holdOnce(sessions.create.bind(sessions));
    vi.spyOn(sessions, "create").mockImplementationOnce(hold.held);

    await leaveDuring(hold, bed.createTask(2, "Ship the export"));
    await bed.rename(2, "Private after the leave");
    bed.tick();
    await bed.connect();
    await bed.settle();

    await expect(bed.onDevice()).resolves.toEqual([]);
    expect(bed.titlesOn(bed.orgId)).toEqual(["Fix the login"]);
  });

  it("returns to Personal a task that was joining the organisation while it was left", async () => {
    await bed.core.commands.execute(
      new DisconnectCommand({ orgId: bed.orgId, leavesBehind: false }),
    );
    bed.tick();
    await bed.connect();
    const server = bed.core.module.get(ServerService);
    const hold = holdOnce(server.connection.bind(server));
    vi.spyOn(server, "connection").mockImplementationOnce(hold.held);

    await leaveDuring(
      hold,
      bed.core.commands.execute(
        new MoveTaskToOrganisationCommand({
          taskId: documentTaskId(1),
          orgId: bed.orgId,
        }),
      ),
    );
    await bed.rename(1, "Private after the leave");
    bed.tick();
    await bed.connect();
    await bed.settle();

    await expect(bed.onDevice()).resolves.toEqual([]);
    expect(bed.titlesOn(bed.orgId)).toEqual(["Fix the login"]);
  });

  it("never sends a reply written while the organisation of its thread was left", async () => {
    await writeThread(THREAD, COMMENT);
    await bed.settle();
    expect(bed.commentsOnServer()).toEqual([COMMENT]);
    bed.tick();
    const hold = holdMemberNames();

    await leaveDuring(
      hold,
      replyInThread(bed.core.commands, {
        threadId: THREAD,
        commentId: LATER_COMMENT,
      }),
    );
    await bed.connect();
    await bed.settle();

    expect(bed.commentsOnServer()).toEqual([COMMENT]);
  });

  it("never sends a comment thread opened while the organisation of its task was left", async () => {
    const hold = holdMemberNames();

    await leaveDuring(hold, writeThread(LATER_THREAD, LATER_COMMENT));
    await bed.connect();
    await bed.settle();

    expect(bed.threadsOnServer()).toEqual([]);
    expect(bed.commentsOnServer()).toEqual([]);
  });
});
