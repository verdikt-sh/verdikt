import { createHash } from "node:crypto";

import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  ServerOtherMemberException,
  ServerSessionEndedException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { writeCommentThread } from "@repo/core/test-utils/comment-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  ANSWER_LOST,
  NOTHING_REACHES,
  REFUSED,
  outlivingItsClient,
} from "@repo/core/test-utils/sync-delivery-carriers";
import {
  CONTOSO_ID,
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import {
  seedArchivedTasks,
  writtenIn,
} from "@repo/core/test-utils/sync-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const THREAD = "0190a3c2-7b1e-7c00-8000-000000010001";
const COMMENT = "0190a3c2-7b1e-7c00-8000-000000020001";
const COMMENTS: [string, ...string[]] = [
  COMMENT,
  "0190a3c2-7b1e-7c00-8000-000000020002",
  "0190a3c2-7b1e-7c00-8000-000000020003",
];

function hashOf(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function paused(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 50);
  });
}

describe("SyncEngineService delivers every write as it last was", () => {
  let bed: SyncDeliveryBed;

  beforeEach(async () => {
    bed = await bootSyncDelivery({ restarts: true });
  });

  afterEach(async () => {
    await bed.close();
  });

  async function connectedWithTwoTasks(): Promise<void> {
    await bed.connect();
    await bed.createTask(1, "Fix the login");
    bed.tick();
    await bed.createTask(2, "Ship the export");
    bed.tick();
    await bed.settle();
  }

  async function cutShortThenRenamed(): Promise<void> {
    await connectedWithTwoTasks();
    const cut = vi
      .spyOn(bed.core.module.get(PreferenceService), "detachOrganisation")
      .mockRejectedValue(new Error("database is locked"));
    await bed.endSession();
    cut.mockRestore();
    bed.tick();
    await bed.rename(1, "After the cut");
    bed.tick(1000);
  }

  it("sends a write made after a push whose answer was lost", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(ANSWER_LOST);
    await bed.rename(1, "First");
    await bed.settle();
    bed.pushThrough(NOTHING_REACHES);
    bed.tick();
    await bed.rename(1, "Second");
    await bed.settle();

    bed.pushThrough(null);
    await bed.settle();

    expect((await bed.onDevice())[0]?.text).toBe("Second");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends a write that takes the number of another one whose answer was lost", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(ANSWER_LOST);
    await bed.rename(1, "First");
    await bed.settle();
    bed.pushThrough(NOTHING_REACHES);
    bed.tick();
    await bed.rename(2, "Other");
    bed.tick();
    await bed.rename(1, "Second");
    await bed.settle();

    bed.pushThrough(null);
    await bed.settle();

    expect((await bed.onDevice()).map(({ text }) => text)).toEqual([
      "Second",
      "Other",
    ]);
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends a write that takes the number of a refused one whose answer was lost", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(async (batch, deliver) => {
      await REFUSED(batch, deliver);
      return NOTHING_REACHES(batch, deliver);
    });
    await bed.rename(1, "Refused");
    await bed.settle();
    bed.pushThrough(NOTHING_REACHES);
    bed.tick();
    await bed.rename(1, "Accepted");
    await bed.settle();

    bed.pushThrough(null);
    await bed.settle();

    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends a write made after a lost answer once the host restarted", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(ANSWER_LOST);
    await bed.rename(1, "First");
    await bed.settle();
    bed.pushThrough(NOTHING_REACHES);
    bed.tick();
    await bed.rename(1, "Second");
    await bed.settle();

    await bed.restart();
    bed.pushThrough(null);
    await bed.settle();

    expect((await bed.onDevice())[0]?.text).toBe("Second");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("uploads every row of a page whose numbers were already used by a lost answer", async () => {
    const { orgId, owner } = await bed.connect();
    await bed.endSession();
    const start = bed.core.clock.now().getTime() + 1;
    await seedArchivedTasks(
      bed.core.module,
      Array.from({ length: 101 }, (_row, index) => ({
        id: documentTaskId(index + 1),
        orgId,
        owner,
        title: `Task ${String(index + 1)}`,
        at: new Date(start + index),
      })),
    );
    bed.tick(1000);
    bed.pushThrough((batch, deliver) =>
      bed.pushes.length === 1
        ? ANSWER_LOST(batch, deliver)
        : NOTHING_REACHES(batch, deliver),
    );
    bed.pushes.splice(0);
    await bed.connect();
    await bed.rename(1, "Renamed");
    await bed.settle();

    bed.pushThrough(null);
    await bed.settle();

    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends a write made while the server was refusing the one before it", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(REFUSED);
    bed.duringNextPush(async () => {
      bed.pushThrough(null);
      bed.tick();
      await bed.rename(1, "Accepted");
    });
    await bed.rename(1, "Refused");
    await bed.settle();

    expect((await bed.onDevice())[0]?.text).toBe("Accepted");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends a write made while the server was refusing the first upload of its row", async () => {
    const member = await bed.connect();
    await bed.core.commands.execute(
      new DisconnectCommand({ orgId: member.orgId, leavesBehind: false }),
    );
    await bed.core.createTask({ index: 1, title: "Fix the login" });
    await writtenIn(bed.core.module, member);
    bed.tick();
    bed.pushThrough(REFUSED);
    bed.duringNextPush(async () => {
      bed.pushThrough(null);
      await bed.rename(1, "Accepted");
    });
    await bed.connect();
    await bed.settle();

    expect((await bed.onDevice())[0]?.text).toBe("Accepted");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends a write made at the very instant the session ended, once connected again", async () => {
    await connectedWithTwoTasks();
    await bed.endSession();
    await bed.rename(1, "Same instant");

    bed.tick(1000);
    await bed.connect();

    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends a write made while the outboxes were closing, once connected again", async () => {
    await connectedWithTwoTasks();
    const preferences = bed.core.module.get(PreferenceService);
    const detach = preferences.detachOrganisation.bind(preferences);
    vi.spyOn(preferences, "detachOrganisation").mockImplementationOnce(
      async (orgId) => {
        bed.tick();
        await bed.rename(1, "While closing");
        bed.tick();
        await detach(orgId);
      },
    );
    await bed.endSession();

    bed.tick(1000);
    await bed.connect();

    expect((await bed.onDevice())[0]?.text).toBe("While closing");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("finishes a detach that was cut short once the host restarted, and sends the write made in between", async () => {
    await cutShortThenRenamed();

    await bed.restart();
    await bed.settle();

    await expect(
      bed.core.module.get(PreferenceService).attachedOrganisations(),
    ).resolves.toEqual(new Set());
    await bed.connect();
    await bed.settle();
    expect((await bed.onDevice())[0]?.text).toBe("After the cut");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends a write made after a detach that was cut short, once the member signs in again", async () => {
    await cutShortThenRenamed();

    await bed.connect();
    await bed.settle();

    expect((await bed.onDevice())[0]?.text).toBe("After the cut");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("deletes on the server a document whose file went away between two connections of an unfinished first upload", async () => {
    const member = await bed.connect();
    await bed.core.commands.execute(
      new DisconnectCommand({ orgId: member.orgId, leavesBehind: false }),
    );
    await bed.core.createTask({ index: 1, title: "Fix the login" });
    const folder = bed.core.taskFolderOf("fix-the-login");
    bed.core.disk.writeFile({ path: `${folder}/notes.md`, content: "Notes" });
    bed.core.disk.writeFile({ path: `${folder}/page.html`, content: "<p>" });
    await writtenIn(bed.core.module, member);
    bed.pushThrough((batch, deliver) =>
      batch.mutations.some(({ args }) => String(args.path).endsWith(".html"))
        ? NOTHING_REACHES(batch, deliver)
        : Promise.resolve(deliver(batch)),
    );
    await bed.connect();
    expect(bed.documentsOnServer()).toContainEqual({
      name: "notes.md",
      deleted: false,
    });
    await bed.endSession();
    bed.tick(1000);
    bed.core.disk.files.delete(`${folder}/notes.md`);

    bed.pushThrough(null);
    bed.tick(1000);
    await bed.connect();

    expect(bed.documentsOnServer()).toContainEqual({
      name: "notes.md",
      deleted: true,
    });
  });

  it("sends a write made after the session came back while a push was still in flight", async () => {
    await connectedWithTwoTasks();
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const holding = bed.pushes.length;
    bed.pushThrough(async (batch, deliver) => {
      const answer = deliver(batch);
      if (bed.pushes.length === holding + 1) {
        await held;
      }
      return answer;
    });
    await bed.rename(1, "First");
    await vi.waitFor(() => {
      expect(bed.pushes).toHaveLength(holding + 1);
    }, 20_000);
    await bed.server.disconnect(bed.orgId);
    const connecting = bed.connect();
    await paused();
    bed.tick();
    await bed.rename(1, "Second");
    release();
    await connecting;
    await paused();
    await expect(
      bed.core.module.get(SyncService).isAttached(bed.orgId),
    ).resolves.toBe(true);
    await bed.settle();

    expect(bed.mostInFlight).toBe(1);
    expect((await bed.onDevice())[0]?.text).toBe("Second");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends what was written after the server refused the session in the middle of a push, once signed in again", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(async () => {
      bed.pushThrough(null);
      await bed.server.disconnect(bed.orgId);
      throw new ServerSessionEndedException("ended");
    });
    await bed.rename(1, "Unauthorized");
    await bed.settle();
    bed.tick();
    await bed.rename(2, "Signed out");

    bed.tick(1000);
    await bed.connect();

    expect((await bed.onDevice()).map(({ text }) => text)).toEqual([
      "Unauthorized",
      "Signed out",
    ]);
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("finishes a first upload the host stopped in the middle of, whose last answer was lost", async () => {
    const { orgId, owner } = await bed.connect();
    await bed.endSession();
    const start = bed.core.clock.now().getTime() + 1;
    await seedArchivedTasks(
      bed.core.module,
      Array.from({ length: 220 }, (_row, index) => ({
        id: documentTaskId(index + 1),
        orgId,
        owner,
        title: `Task ${String(index + 1)}`,
        at: new Date(start + index),
      })),
    );
    bed.tick(1000);
    bed.pushes.splice(0);
    bed.pushThrough((batch, deliver) => {
      if (bed.pushes.length === 1) return Promise.resolve(deliver(batch));
      return bed.pushes.length === 2
        ? ANSWER_LOST(batch, deliver)
        : NOTHING_REACHES(batch, deliver);
    });
    await bed.connect();
    await bed.rename(150, "Renamed");
    await bed.settle();

    await bed.restart();
    bed.pushThrough(null);
    await bed.settle();

    expect(bed.onServer()).toHaveLength(220);
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("goes on with a pull from the page it reached when the network went away between two pages", async () => {
    await connectedWithTwoTasks();
    await bed.endSession();
    bed.pulls.splice(0);
    bed.pullThrough({ page: 1, reaches: (after) => after === bed.pulls[0] });
    await bed.rename(1, "First");
    await bed.rename(2, "Other");
    bed.tick(1000);
    await bed.connect();
    const [first = 0] = bed.pulls;
    const stopped = bed.pulls.at(-1);
    bed.pulls.splice(0);

    bed.pullThrough(null);
    await bed.settle();

    expect(stopped).toBeGreaterThan(first);
    expect(bed.pulls[0]).toBe(stopped);
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("goes on sending to one organisation while the server of another is out of reach, and catches the other up later", async () => {
    await connectedWithTwoTasks();
    await bed.connectToContoso();
    await bed.core.createTask({
      index: 3,
      title: "Contoso plan",
      orgId: CONTOSO_ID,
    });
    await bed.settle();
    bed.outOfReach.add(bed.orgId);

    await bed.rename(1, "Northwind waits");
    await bed.rename(3, "Contoso goes on");
    await bed.settle();

    expect(bed.titlesOn(CONTOSO_ID)).toEqual(["Contoso goes on"]);
    expect(bed.titlesOn(bed.orgId)).toEqual([
      "Fix the login",
      "Ship the export",
    ]);

    bed.outOfReach.clear();
    await bed.settle();

    expect(bed.titlesOn(CONTOSO_ID)).toEqual(["Contoso goes on"]);
    expect(bed.titlesOn(bed.orgId)).toEqual([
      "Northwind waits",
      "Ship the export",
    ]);
  });

  it("sends no comment thread past a task that did not go through, so the server finds its parent later", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(NOTHING_REACHES);
    await bed.createTask(3, "Write the plan");
    await writeCommentThread(bed.core.commands, {
      threadId: THREAD,
      taskId: documentTaskId(3),
      path: "plan.md",
      commentIds: [COMMENT],
    });
    await bed.settle();
    bed.pushThrough((batch, deliver) => {
      bed.pushThrough(null);
      return NOTHING_REACHES(batch, deliver);
    });

    await bed.engine.wake(null);
    await bed.settle();

    expect(bed.threadsOnServer()).toEqual([THREAD]);
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  function organisationsOfDevice(): SyncOrganisationRepositoryPort {
    return bed.core.module.get<symbol, SyncOrganisationRepositoryPort>(
      SYNC_ORGANISATION_REPOSITORY,
    );
  }

  async function writeThread(commentIds: [string, ...string[]]): Promise<void> {
    await writeCommentThread(bed.core.commands, {
      threadId: THREAD,
      taskId: documentTaskId(1),
      path: "plan.md",
      commentIds,
    });
  }

  it.each([
    ["the same launch", false],
    ["another launch", true],
  ])(
    "sends a write whose numbers a push the client gave up on takes one after the other, from %s",
    async (_name, restarts) => {
      await connectedWithTwoTasks();
      const { carrier, goOn } = outlivingItsClient(1);
      let given = 0;
      bed.pushThrough((batch, deliver) => {
        if (batch.mutations[0]?.name !== "comment.save") {
          return Promise.resolve(deliver(batch));
        }
        given += 1;
        return given === 1
          ? carrier(batch, deliver)
          : NOTHING_REACHES(batch, deliver);
      });
      await writeThread(COMMENTS);
      await bed.settle();
      if (restarts) await bed.restart();
      bed.pushThrough((batch, deliver) => {
        const answer = deliver(batch);
        goOn();
        return Promise.resolve(answer);
      });

      bed.tick();
      await bed.rename(1, "Renamed");
      await bed.settle();

      expect(given).toBeGreaterThan(0);
      expect((await bed.onDevice())[0]?.text).toBe("Renamed");
      expect(bed.onServer()).toEqual(await bed.onDevice());
      expect(bed.commentsOnServer()).toEqual(COMMENTS);
    },
  );

  it("sends the write that follows a push whose number could not be saved", async () => {
    await connectedWithTwoTasks();
    bed.failSaveAfterNextPush(true);
    await bed.rename(1, "First");
    await bed.settle();
    bed.tick();
    await bed.rename(2, "Second");
    await bed.settle();

    expect((await bed.onDevice()).map(({ text }) => text)).toEqual([
      "First",
      "Second",
    ]);
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("keeps the resolution a colleague gave a thread whose own push lost its answer before a restart", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough((batch, deliver) =>
      batch.mutations[0]?.name === "commentThread.save"
        ? ANSWER_LOST(batch, deliver)
        : Promise.resolve(deliver(batch)),
    );
    await writeThread([COMMENT]);
    await bed.settle();
    bed.tick();
    bed.resolveAsAColleague(THREAD);

    await bed.restart();
    bed.pushThrough(null);
    await bed.settle();

    expect(bed.commentsOnServer()).toEqual([COMMENT]);
    expect(bed.resolvedOnServer()).toEqual([THREAD]);
  });

  it("sends nothing while it cannot keep what each number carries", async () => {
    await connectedWithTwoTasks();
    const organisations = organisationsOfDevice();
    const pushed = bed.pushes.length;
    const saving = vi
      .spyOn(organisations, "save")
      .mockRejectedValue(new Error("the disk is full"));
    await bed.rename(1, "First");
    await bed.settle();

    expect(bed.pushes).toHaveLength(pushed);

    saving.mockRestore();
    await bed.settle();

    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  async function titlesOnBothSides(): Promise<string[]> {
    const onDevice = await bed.onDevice();
    expect(bed.onServer()).toEqual(onDevice);
    return onDevice.map(({ text }) => text);
  }

  async function renamedSinceTheBackup(titles: string[]): Promise<void> {
    for (const title of titles) {
      bed.tick();
      await bed.rename(1, title);
      await bed.settle();
    }
  }

  describe("once the device's database came back from a backup", () => {
    it("sends the write that waited in the backup, which the server had already applied, without changing it", async () => {
      await connectedWithTwoTasks();
      await bed.endSession();
      bed.tick(1000);
      await bed.rename(1, "Waiting");
      await bed.backUp();
      bed.tick(1000);
      await bed.connect();
      await bed.settle();

      await bed.restoreBackup();
      await bed.settle();

      await expect(titlesOnBothSides()).resolves.toEqual([
        "Waiting",
        "Ship the export",
      ]);
      expect(bed.onServer()).toHaveLength(2);
    });

    it.each([
      ["one number", ["Lost 1"]],
      ["several numbers", ["Lost 1", "Lost 2", "Lost 3"]],
    ])("sends a new write, %s behind the server", async (_name, lost) => {
      await connectedWithTwoTasks();
      await bed.backUp();
      await renamedSinceTheBackup(lost);

      await bed.restoreBackup();
      await bed.rename(2, "Written since");
      await bed.settle();

      await expect(titlesOnBothSides()).resolves.toEqual([
        lost.at(-1),
        "Written since",
      ]);
    });

    it("leaves alone a newer write of the row when the one waiting in the backup had never been pushed", async () => {
      await connectedWithTwoTasks();
      await bed.endSession();
      bed.tick(1000);
      await bed.rename(1, "Waiting");
      await bed.backUp();
      bed.tick(1000);
      await bed.connect();
      await bed.settle();
      await renamedSinceTheBackup(["Newer"]);
      await bed.restoreBackup();
      await bed.settle();

      await expect(titlesOnBothSides()).resolves.toEqual([
        "Newer",
        "Ship the export",
      ]);
    });

    it("sends new writes the network did not carry at first, though the server had seen the number of the first", async () => {
      await connectedWithTwoTasks();
      await bed.backUp();
      await renamedSinceTheBackup(["Lost"]);

      await bed.restoreBackup();
      bed.pushThrough(NOTHING_REACHES);
      await bed.rename(1, "Since 1");
      bed.tick();
      await bed.rename(2, "Since 2");
      await bed.settle();
      await bed.restart();
      bed.pushThrough(null);
      await bed.settle();

      await expect(titlesOnBothSides()).resolves.toEqual([
        "Since 1",
        "Since 2",
      ]);
    });

    it("sends a new write whose number the server had refused another one under", async () => {
      await connectedWithTwoTasks();
      await bed.backUp();
      bed.pushThrough(REFUSED);
      await bed.rename(1, "Refused");
      await bed.settle();
      bed.pushThrough(null);
      await renamedSinceTheBackup(["Lost"]);

      await bed.restoreBackup();
      await bed.rename(2, "Written since");
      await bed.settle();

      expect(bed.onServer().map(({ text }) => text)).toContain("Written since");
    });

    it("keeps what another device of the same member wrote, and sends the new write", async () => {
      await connectedWithTwoTasks();
      await bed.backUp();
      await renamedSinceTheBackup(["Lost"]);
      bed.tick();
      bed.renameOnAnotherDevice(1, "From the other device");

      await bed.restoreBackup();
      await bed.rename(2, "Written since");
      await bed.settle();

      await expect(titlesOnBothSides()).resolves.toEqual([
        "From the other device",
        "Written since",
      ]);
    });

    it("leaves alone a newer write when the one waiting in the backup had already been pushed", async () => {
      await connectedWithTwoTasks();
      bed.pushThrough(ANSWER_LOST);
      await bed.rename(1, "Answer lost");
      await bed.backUp();
      bed.pushThrough(null);
      await bed.settle();
      await renamedSinceTheBackup(["Newer"]);

      await bed.restoreBackup();
      await bed.settle();

      await expect(titlesOnBothSides()).resolves.toEqual([
        "Newer",
        "Ship the export",
      ]);
    });
  });

  it("applies once a write whose answer was lost, and keeps what another device of the same member wrote since", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(ANSWER_LOST);
    await bed.rename(1, "Answer lost");
    await bed.settle();
    bed.tick();
    bed.renameOnAnotherDevice(1, "From the other device");

    bed.pushThrough(null);
    await bed.settle();

    expect(bed.onServer()[0]?.text).toBe("From the other device");
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it("sends the version of a document scanned while the server was refusing the one before it", async () => {
    await connectedWithTwoTasks();
    const path = `${bed.core.taskFolderOf("fix-the-login")}/notes.md`;
    const documents = bed.core.module.get(ShareableDocumentService);
    await documents.scan(documentTaskId(1));
    await bed.settle();
    bed.tick();
    bed.core.disk.writeFile({ path, content: "First" });
    bed.pushThrough(async (batch, deliver) => {
      const answer = await REFUSED(batch, deliver);
      bed.pushThrough(null);
      bed.tick();
      bed.core.disk.writeFile({ path, content: "Second version" });
      await documents.scan(documentTaskId(1));
      return answer;
    });
    await documents.scan(documentTaskId(1));
    await bed.settle();

    expect(bed.contentHashOnServer("notes.md")).toBe(hashOf("Second version"));
  });

  it("keeps what a member wrote for their own next session when another one is refused the same organisation meanwhile", async () => {
    await connectedWithTwoTasks();
    bed.pushThrough(NOTHING_REACHES);
    bed.tick();
    await bed.rename(1, "Renamed offline");
    await bed.createTask(3, "Created offline");
    await writeThread([COMMENT]);
    await bed.settle();
    await bed.endSession();
    bed.pushThrough(null);
    bed.tick(1000);

    await expect(bed.signInAsAnotherMember()).rejects.toThrow(
      ServerOtherMemberException,
    );
    await bed.settle();
    expect(bed.threadsOnServer()).toEqual([]);

    const member = await bed.connect();
    await bed.settle();

    expect(bed.onServer()).toEqual(await bed.onDevice());
    expect(new Set(Object.values(bed.ownersOnServer("task")))).toEqual(
      new Set([member.owner]),
    );
    expect(bed.ownersOnServer("comment_thread")).toEqual({
      [THREAD]: member.owner,
    });
    expect(bed.ownersOnServer("comment")).toEqual({ [COMMENT]: member.owner });
    await expect(
      bed.core.module.get(SyncOutboxesService).waitingInAll(member),
    ).resolves.toBe(0);
  });

  it("finishes a leave cut short only once the keychain can be read, and keeps the sessions of the other organisations", async () => {
    await connectedWithTwoTasks();
    await bed.connectToContoso();
    await bed.settle();
    const rows = await organisationsOfDevice().findOfOrganisation(CONTOSO_ID);
    for (const row of rows) row.leave(bed.core.clock.now());
    await organisationsOfDevice().save(rows);

    bed.lockKeychain(true);
    await bed.restart();
    await bed.settle();
    await expect(
      organisationsOfDevice().findOfOrganisation(CONTOSO_ID),
    ).resolves.toHaveLength(1);

    bed.lockKeychain(false);
    await bed.rename(1, "After the keychain came back");
    await bed.settle();

    await expect(bed.server.connections()).resolves.toMatchObject([
      { orgId: bed.orgId },
    ]);
    await expect(
      organisationsOfDevice().findOfOrganisation(CONTOSO_ID),
    ).resolves.toEqual([]);
    expect(bed.onServer()).toEqual(await bed.onDevice());
  });

  it.each([
    ["as soon as it unlocks", false],
    ["when the leave had already forgotten the old one", true],
  ])(
    "keeps the session of an organisation signed in to again while its leave waited for the keychain, %s",
    async (_name, forgotten) => {
      await connectedWithTwoTasks();
      await bed.connectToContoso();
      await bed.core.createTask({
        index: 3,
        title: "Left behind",
        orgId: CONTOSO_ID,
      });
      await bed.settle();
      const rows = await organisationsOfDevice().findOfOrganisation(CONTOSO_ID);
      const former = rows.map(({ clientId }) => clientId);
      for (const row of rows) row.leave(bed.core.clock.now());
      await organisationsOfDevice().save(rows);
      if (forgotten) await bed.server.disconnect(CONTOSO_ID);
      bed.lockKeychain(true);
      await bed.restart();
      await bed.settle();
      bed.lockKeychain(false);

      await bed.connectToContoso();
      await bed.settle();

      await expect(bed.server.connection(CONTOSO_ID)).resolves.not.toBeNull();
      await expect(bed.server.shownOrganisation()).resolves.toBe(CONTOSO_ID);
      const [row, ...others] =
        await organisationsOfDevice().findOfOrganisation(CONTOSO_ID);
      expect(others).toEqual([]);
      expect(row).toMatchObject({ attached: true, stage: "live" });
      expect(former).not.toContain(row?.clientId);
      bed.tick();
      await bed.core.createTask({
        index: 4,
        title: "Written after",
        orgId: CONTOSO_ID,
      });
      await bed.settle();
      expect(bed.titlesOn(CONTOSO_ID)).toContain("Written after");
    },
  );

  it("leaves an organisation whose old session a check found reachable before the held leave ran", async () => {
    await connectedWithTwoTasks();
    await bed.connectToContoso();
    await bed.settle();
    const rows = await organisationsOfDevice().findOfOrganisation(CONTOSO_ID);
    for (const row of rows) row.leave(bed.core.clock.now());
    await organisationsOfDevice().save(rows);
    bed.lockKeychain(true);
    await bed.restart();
    await bed.settle();
    bed.lockKeychain(false);
    const organisations = organisationsOfDevice();
    const findLeaving = organisations.findLeaving.bind(organisations);
    const checked = Promise.withResolvers<void>();
    vi.spyOn(organisations, "findLeaving").mockImplementation(async () => {
      await checked.promise;
      return findLeaving();
    });

    await bed.server.checkAll();
    checked.resolve();
    await bed.settle();

    await expect(bed.server.connections()).resolves.toMatchObject([
      { orgId: bed.orgId },
    ]);
    await expect(findLeaving()).resolves.toEqual([]);
  });

  function holdReadingOfNotes(): {
    reading: Promise<void>;
    release: () => void;
  } {
    const { disk } = bed.core;
    const read = disk.readFile.bind(disk);
    const held = Promise.withResolvers<void>();
    const reading = Promise.withResolvers<void>();
    vi.spyOn(disk, "readFile").mockImplementation(async (input) => {
      const bytes = await read(input);
      if (input.path.endsWith("notes.md") && input.maxBytes > 0) {
        reading.resolve();
        await held.promise;
      }
      return bytes;
    });
    return { reading: reading.promise, release: held.resolve };
  }

  it.each([
    ["a file it had already shared", true],
    ["a file it had never shared", false],
  ])(
    "never sends the text a scan read of %s while its task left the organisation",
    async (_name, shared) => {
      await connectedWithTwoTasks();
      const path = `${bed.core.taskFolderOf("fix-the-login")}/notes.md`;
      const documents = bed.core.module.get(ShareableDocumentService);
      if (shared) {
        bed.core.disk.writeFile({ path, content: "Shared" });
      }
      await documents.scan(documentTaskId(1));
      await bed.settle();
      bed.tick(5000);
      bed.core.disk.writeFile({ path, content: "Written once Personal" });
      const { reading, release } = holdReadingOfNotes();
      const scanned = documents.scan(documentTaskId(1));
      await reading;
      await bed.core.commands.execute(
        new DisconnectCommand({ orgId: bed.orgId, leavesBehind: false }),
      );
      release();
      await scanned;

      bed.tick(1000);
      await bed.connect();
      await bed.settle();

      expect(bed.contentHashOnServer("notes.md")).toBe(
        shared ? hashOf("Shared") : null,
      );
    },
  );

  it.each([
    ["the organisation being attached", false],
    ["another one, already attached", true],
  ])(
    "sends the text an inventory read while its task joined %s",
    async (_name, elsewhere) => {
      const path = `${bed.core.taskFolderOf("fix-the-login")}/notes.md`;
      await bed.core.createTask({ index: 1, title: "Fix the login" });
      if (elsewhere) await bed.connect();
      bed.tick();
      bed.core.disk.writeFile({ path, content: "Read before the move" });
      const { reading, release } = holdReadingOfNotes();
      const connecting = elsewhere ? bed.connectToContoso() : bed.connect();
      await reading;
      const moving = bed.core.commands.execute(
        new MoveTaskToOrganisationCommand({
          taskId: documentTaskId(1),
          orgId: bed.orgId,
        }),
      );
      await paused();
      release();
      await Promise.all([connecting, moving]);
      await bed.settle();

      expect(bed.contentHashOnServer("notes.md")).toBe(
        hashOf("Read before the move"),
      );
    },
  );

  it("sends a file found in a member's task while they were signed out, once they are back", async () => {
    await connectedWithTwoTasks();
    const path = `${bed.core.taskFolderOf("fix-the-login")}/notes.md`;
    const documents = bed.core.module.get(ShareableDocumentService);
    await bed.endSession();
    bed.tick(1000);
    bed.core.disk.writeFile({ path, content: "First" });
    await documents.scan(documentTaskId(1));
    await bed.settle();
    expect(bed.contentHashOnServer("notes.md")).toBeNull();
    bed.tick(1000);

    const first = await bed.connect();
    await bed.settle();

    expect(bed.contentHashOnServer("notes.md")).toBe(hashOf("First"));
    bed.tick();
    bed.core.disk.writeFile({ path, content: "Second version" });
    await documents.scan(documentTaskId(1));
    await bed.settle();

    expect(bed.contentHashOnServer("notes.md")).toBe(hashOf("Second version"));
    expect(new Set(Object.values(bed.ownersOnServer("document")))).toEqual(
      new Set([first.owner]),
    );
  });

  it("sends a document an older version stored under the wrong member, once the step each start runs has put it right", async () => {
    await connectedWithTwoTasks();
    const path = `${bed.core.taskFolderOf("fix-the-login")}/notes.md`;
    bed.pushThrough(NOTHING_REACHES);
    bed.core.disk.writeFile({ path, content: "First" });
    await bed.core.module.get(ShareableDocumentService).scan(documentTaskId(1));
    await bed.settle();
    await bed.storeDocumentsUnder("someone-else");

    bed.pushThrough(null);
    await bed.settle();
    expect(bed.contentHashOnServer("notes.md")).toBeNull();

    await bed.core.module.get(SyncLeaveService).resume();
    await bed.settle();

    expect(bed.contentHashOnServer("notes.md")).not.toBeNull();
  });

  describe.each([
    { backup: "that holds the last write", older: false },
    { backup: "older than the last writes", older: true },
  ])("once the server came back from a backup $backup", ({ older }) => {
    beforeEach(async () => {
      await connectedWithTwoTasks();
      const restoreOlder = bed.backUpServer();
      await bed.rename(1, "Renamed since");
      bed.tick();
      await bed.createTask(3, "Created since");
      bed.tick();
      await bed.settle();
      const restoreLast = bed.backUpServer();
      (older ? restoreOlder : restoreLast)();
      bed.tick(1000);
    });

    it("holds again every write of this device", async () => {
      await bed.restart();
      await bed.settle();

      expect(bed.onServer()).toEqual(await bed.onDevice());
    });

    it("takes a comment written since on a task of this device", async () => {
      await bed.restart();
      await writeCommentThread(bed.core.commands, {
        threadId: THREAD,
        taskId: documentTaskId(3),
        path: ".verdikt/tasks/created-since/plan.md",
        commentIds: [COMMENT],
      });
      await bed.settle();

      expect(bed.commentsOnServer()).toEqual([COMMENT]);
    });

    it("gives this device what another one wrote before it was back", async () => {
      bed.renameOnAnotherDevice(2, "From the other device");
      await bed.restart();
      await bed.settle();

      expect((await bed.onDevice()).map(({ text }) => text)).toContain(
        "From the other device",
      );
    });
  });
});
