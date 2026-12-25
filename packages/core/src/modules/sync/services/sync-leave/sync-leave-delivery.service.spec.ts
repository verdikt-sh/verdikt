import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

  async function leaveDuring(
    { reached, release }: Hold,
    writing: Promise<unknown>,
  ): Promise<void> {
    await reached;
    const leaving = bed.core.commands.execute(
      new DisconnectCommand({ orgId: bed.orgId }),
    );
    await Promise.race([leaving, paused()]);
    release();
    await Promise.all([writing, leaving]);
    bed.tick();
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
      new DisconnectCommand({ orgId: bed.orgId }),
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
});
