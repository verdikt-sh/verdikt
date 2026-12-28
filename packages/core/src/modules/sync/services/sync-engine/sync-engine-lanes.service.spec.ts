import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import { ServerTooManyAttemptsException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { RetryUnsentCommand } from "@repo/core/modules/sync/commands/retry-unsent/retry-unsent.command";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncPokeService } from "@repo/core/modules/sync/services/sync-poke/sync-poke.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { SyncWithdrawalOutboxService } from "@repo/core/modules/sync/services/sync-withdrawal-outbox/sync-withdrawal-outbox.service";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  type Carrier,
  failingOn,
  REFUSED_AS_INVALID,
  SERVER_ERROR,
} from "@repo/core/test-utils/sync-delivery-carriers";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const LONGEST_WAIT_MS = 6 * MINUTE_MS;
const PUSHES_OF_A_LOOP = 20;

const BUSY: Carrier = () =>
  Promise.reject(new ServerTooManyAttemptsException("busy"));

describe("SyncEngineService sends and receives side by side", () => {
  let bed: SyncDeliveryBed;
  let member: WriteIdentity;

  beforeEach(async () => {
    bed = await bootSyncDelivery({ restarts: true, keepsDisk: true });
    member = await bed.connect();
    await bed.createTask(1, "Task 1");
    await bed.settle();
    bed.tick();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await bed.close();
  });

  function unsent(): SyncUnsentService {
    return bed.core.module.get(SyncUnsentService);
  }

  function waiting(): Promise<number> {
    return bed.core.module.get(SyncOutboxesService).waitingInAll(member);
  }

  function pass(): Promise<void> {
    return bed.engine.handle({ orgId: bed.orgId, connected: true });
  }

  function titleHere(): Promise<string | undefined> {
    return bed.onDevice().then(([task]) => task?.text);
  }

  function onlyTimersOfTheEngine(): void {
    vi.spyOn(
      bed.core.module.get(SyncPokeService),
      "reconnecting",
    ).mockReturnValue(false);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  }

  async function waitItOut(): Promise<void> {
    bed.tick(LONGEST_WAIT_MS);
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    vi.useRealTimers();
    await vi.waitFor(async () => {
      await expect(waiting()).resolves.toBe(0);
    });
  }

  function addDocument(name: string): Promise<unknown> {
    bed.core.disk.writeFile({
      path: `${bed.core.taskFolderOf("task-1")}/${name}`,
      content: `# ${name}`,
      at: bed.core.clock.now(),
    });
    return bed.core.shareable.scan(documentTaskId(1));
  }

  it("keeps the edit made while the late answer to an older write of the same row is on its way", async () => {
    bed.pushThrough((batch, deliver) => {
      deliver(batch);
      return SERVER_ERROR(batch, deliver);
    });
    await bed.rename(1, "First edit");
    await pass();
    await expect(unsent().of(member)).resolves.toMatchObject([
      { reason: "server-error" },
    ]);

    const pushing = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    bed.pushThrough(async (batch, deliver) => {
      const answered = deliver(batch);
      pushing.resolve();
      await answer.promise;
      return answered;
    });
    bed.tick(MINUTE_MS);
    bed.core.module.get(SyncPokeService).announced(bed.orgId, 1_000);
    const passing = pass();
    await pushing.promise;
    await vi.waitFor(async () => {
      await expect(waiting()).resolves.toBe(0);
    });
    await bed.rename(1, "Second edit");
    bed.pushThrough(null);
    answer.resolve();
    await passing;
    await bed.settle();

    expect(bed.titlesOn(bed.orgId)).toEqual(["Second edit"]);
    await expect(titleHere()).resolves.toBe("Second edit");
  });

  it("tries again by itself what a busy server put off, when the wait ended during a slow pull", async () => {
    onlyTimersOfTheEngine();
    const pull = vi.mocked(bed.server.pullChanges).getMockImplementation();
    const pulling = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    vi.mocked(bed.server.pullChanges).mockImplementationOnce(async (input) => {
      pulling.resolve();
      await held.promise;
      const page = await pull?.(input);
      if (page === undefined) throw new Error("nothing was pulled");
      return page;
    });
    const pushed = Promise.withResolvers<void>();
    bed.pushThrough((batch, deliver) => {
      pushed.resolve();
      return BUSY(batch, deliver);
    });
    bed.renameOnAnotherDevice(1, "Elsewhere");
    await bed.rename(1, "Renamed");
    const passing = pass();
    await Promise.all([pulling.promise, pushed.promise]);
    await new Promise(setImmediate);
    bed.pushThrough(null);
    bed.tick(8 * SECOND_MS);
    held.resolve();
    await passing;

    await waitItOut();

    expect(bed.titlesOn(bed.orgId)).toEqual(["Renamed"]);
  });

  it("sends as soon as the server answers again, before the pull has read every page", async () => {
    await bed.rename(1, "Renamed");
    vi.spyOn(
      bed.core.module.get(SyncSessionService),
      "reachable",
    ).mockResolvedValueOnce(false);
    const pull = vi.mocked(bed.server.pullChanges).getMockImplementation();
    const held = Promise.withResolvers<void>();
    vi.mocked(bed.server.pullChanges)
      .mockImplementationOnce(async (input) => {
        const page = await pull?.(input);
        if (page === undefined) throw new Error("nothing was pulled");
        return { ...page, more: true };
      })
      .mockImplementationOnce(async (input) => {
        await held.promise;
        const page = await pull?.(input);
        if (page === undefined) throw new Error("nothing was pulled");
        return page;
      });

    const passing = pass();
    await vi.waitFor(() => {
      expect(bed.titlesOn(bed.orgId)).toEqual(["Renamed"]);
    });
    held.resolve();
    await passing;
  });

  it("goes on trying after a pass this device itself broke", async () => {
    bed.pushThrough(SERVER_ERROR);
    await bed.rename(1, "Renamed");
    await pass();
    onlyTimersOfTheEngine();
    const waits = vi
      .spyOn(bed.core.module.get(SyncOutboxesService), "follow")
      .mockRejectedValueOnce(new Error("disk I/O error"));
    await pass();
    expect(waits).toHaveBeenCalled();
    bed.pushThrough(null);

    await waitItOut();

    expect(bed.titlesOn(bed.orgId)).toEqual(["Renamed"]);
  });

  it("sends the other documents when one cannot be read, and says which", async () => {
    const documents = bed.core.module.get(ShareableDocumentService);
    const read = documents.read.bind(documents);
    vi.spyOn(documents, "read").mockImplementation((document) =>
      document.path.endsWith("aaa.md")
        ? Promise.reject(new Error("EIO: i/o error, read"))
        : read(document),
    );
    await addDocument("aaa.md");
    bed.tick();
    await addDocument("bbb.md");

    await pass();

    const sent = bed.documentsOnServer().map(({ name }) => name);
    expect(sent).toContain("bbb.md");
    expect(sent).not.toContain("aaa.md");
    await expect(unsent().of(member)).resolves.toMatchObject([
      { name: "document.save", reason: "unreadable" },
    ]);
  });

  it("asks once in a pass for each of two writes of one row the server refuses", async () => {
    let pushes = 0;
    bed.pushThrough((batch, deliver) => {
      pushes += 1;
      return pushes > PUSHES_OF_A_LOOP
        ? BUSY(batch, deliver)
        : REFUSED_AS_INVALID(batch, deliver);
    });
    await bed.core.module.get(SyncWithdrawalOutboxService).keep(member, {
      name: "task.save",
      rows: [
        {
          id: documentTaskId(1),
          updatedAt: bed.core.clock.now().toISOString(),
        },
      ],
      at: bed.core.clock.now(),
    });
    await bed.rename(1, "Renamed");

    await pass();

    expect(pushes).toBeLessThanOrEqual(2);
  });

  it("sends what waits for its next try as soon as the server saves something else", async () => {
    await bed.createTask(2, "Task 2");
    await bed.settle();
    bed.pushThrough(failingOn(documentTaskId(1)));
    await bed.rename(1, "Renamed 1");
    await pass();
    for (let tries = 0; tries < 6; tries += 1) {
      bed.tick(LONGEST_WAIT_MS);
      await pass();
    }
    bed.pushThrough(null);
    bed.tick(20 * SECOND_MS);
    await pass();
    expect(bed.titlesOn(bed.orgId)).toEqual(["Task 1", "Task 2"]);

    await bed.rename(2, "Renamed 2");
    await pass();

    expect(bed.titlesOn(bed.orgId)).toEqual(["Renamed 1", "Renamed 2"]);
  });

  it("sends what waits for its next try when the server is found up, a minute after the last one", async () => {
    bed.pushThrough(failingOn(documentTaskId(1)));
    await bed.rename(1, "Renamed");
    await bed.server.check(bed.orgId);
    await pass();
    for (let tries = 0; tries < 6; tries += 1) {
      bed.tick(LONGEST_WAIT_MS);
      await pass();
    }
    bed.pushThrough(null);

    bed.tick(20 * SECOND_MS);
    await bed.server.check(bed.orgId);
    await pass();
    expect(bed.titlesOn(bed.orgId)).toEqual(["Task 1"]);
    bed.tick(MINUTE_MS);
    await bed.server.check(bed.orgId);

    await vi.waitFor(() => {
      expect(bed.titlesOn(bed.orgId)).toEqual(["Renamed"]);
    });
  });

  async function kept() {
    const list = bed.core.module.get(SyncUnsentListService);
    const items = await list.list(bed.orgId);
    const id = items[0]?.id ?? "";
    return { items, text: await list.textOf({ orgId: bed.orgId, id }) };
  }

  describe("once another device wrote a newer version of a write the server refused", () => {
    beforeEach(async () => {
      bed.pushThrough(REFUSED_AS_INVALID);
      await bed.rename(1, "Refused");
      await pass();
      bed.tick(MINUTE_MS);
      bed.renameOnAnotherDevice(1, "Newer, from elsewhere");
      await pass();
    });

    it("shows the newer one, and keeps the refused text to copy until it is dismissed", async () => {
      await expect(titleHere()).resolves.toBe("Newer, from elsewhere");
      const { items, text } = await kept();
      expect(items).toMatchObject([
        { title: "Refused", reason: "overtaken", retryable: false },
      ]);
      expect(text).toBe("Refused");

      await unsent().dismiss(member, items[0]?.id ?? "");

      expect((await kept()).items).toEqual([]);
    });

    it("never sends the refused one again, at a launch nor at a retry", async () => {
      await unsent().retry(member, null);
      bed.pushThrough(null);
      await bed.restart();
      await bed.settle();

      expect(bed.titlesOn(bed.orgId)).toEqual(["Newer, from elsewhere"]);
      expect((await kept()).text).toBe("Refused");
    });

    it("keeps it through later edits of the same row", async () => {
      bed.pushThrough(null);
      await bed.rename(1, "Edited since");
      await bed.settle();

      expect(bed.titlesOn(bed.orgId)).toEqual(["Edited since"]);
      expect((await kept()).text).toBe("Refused");
    });
  });

  it("receives first at a retry the user asks for, even when no poke told of the newer version", async () => {
    bed.pushThrough(REFUSED_AS_INVALID);
    await bed.rename(1, "Refused");
    await pass();
    bed.tick(MINUTE_MS);
    bed.renameOnAnotherDevice(1, "Newer, from elsewhere");
    vi.spyOn(bed.core.module.get(SyncPokeService), "behind").mockReturnValue(
      false,
    );
    bed.pushThrough(null);

    await bed.core.commands.execute(
      new RetryUnsentCommand({ orgId: bed.orgId, ids: null }),
    );
    await vi.waitFor(async () => {
      await expect(titleHere()).resolves.toBe("Newer, from elsewhere");
    });
    await bed.settle();

    expect(bed.titlesOn(bed.orgId)).toEqual(["Newer, from elsewhere"]);
    expect((await kept()).text).toBe("Refused");
  });

  it("sends a refused write again at a retry, once it received", async () => {
    bed.pushThrough(REFUSED_AS_INVALID);
    await bed.rename(1, "Refused");
    await pass();
    bed.pushThrough(null);

    await bed.core.commands.execute(
      new RetryUnsentCommand({ orgId: bed.orgId, ids: null }),
    );

    await vi.waitFor(() => {
      expect(bed.titlesOn(bed.orgId)).toEqual(["Refused"]);
    });
    expect((await kept()).items).toEqual([]);
  });

  it("receives first at a launch, so a refused write does not cover a newer version it has not seen", async () => {
    bed.pushThrough(REFUSED_AS_INVALID);
    await bed.rename(1, "Refused");
    await pass();
    bed.tick(MINUTE_MS);
    bed.renameOnAnotherDevice(1, "Newer, from elsewhere");
    bed.pushThrough(null);

    await bed.restart();
    await vi.waitFor(async () => {
      await expect(titleHere()).resolves.toBe("Newer, from elsewhere");
    });
    await bed.settle();

    expect(bed.titlesOn(bed.orgId)).toEqual(["Newer, from elsewhere"]);
  });
});
