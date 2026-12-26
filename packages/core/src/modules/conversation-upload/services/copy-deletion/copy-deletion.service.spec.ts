import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootUploads,
  bytesOf,
  MIB,
  NORTHWIND_SERVER,
  UPLOAD_FILE,
  UPLOAD_TASK,
  type UploadBed,
  writeUploadScript,
} from "@repo/core/test-utils/conversation-upload-testing";
import {
  backUpDatabase,
  copyDeletionStates,
  leaveOrganisation,
  moveTask,
  returnTask,
  runSync,
} from "@repo/core/test-utils/copy-deletion-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  CONVERSATION_DELETION_FEATURE,
  CONVERSATIONS_FEATURE,
} from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NORTHWIND = CONNECTED_ORGANISATION_ID;
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";
const CONTOSO_SERVER = "https://verdikt.contoso.dev";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-0000000000d2";
const OTHER_FILE = "/conversations/5c2a7d2f.jsonl";
const DATABASE = "app.db";
const BACKUP = "app.db.bak";

const BOTH = {
  features: [CONVERSATIONS_FEATURE, CONVERSATION_DELETION_FEATURE],
};

describe("CopyDeletionService", () => {
  let directory: string;
  let bed: UploadBed;

  async function boot(previous: UploadBed | null = null): Promise<UploadBed> {
    return bootUploads({
      directory,
      ...(previous === null
        ? {}
        : { api: previous.api, files: previous.files }),
      imports: [
        CoreDocumentModule,
        CoreSyncModule.forRoot({ scriptFile: null }),
      ],
    });
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-copy-deletion-"));
    await writeUploadScript(directory, BOTH);
    bed = await boot();
    await bed.connect();
    await sync();
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function sync(): Promise<void> {
    return runSync(bed.module);
  }

  async function startAgain(): Promise<void> {
    const started = await boot(bed);
    use(started);
  }

  function use(started: UploadBed): void {
    bed = started;
  }

  async function restart(whileStopped = () => Promise.resolve()) {
    await bed.module.close();
    await whileStopped();
    await startAgain();
    await answersAgain();
  }

  async function conversation(
    bytes: Uint8Array,
    { taskId = UPLOAD_TASK, file = UPLOAD_FILE } = {},
  ): Promise<() => Promise<void>> {
    const conversationId = await bed.converse({ taskId, file });
    bed.files.write(file, bytes);
    return () => bed.keptOn({ taskId, file, conversationId });
  }

  async function uploaded(bytes = bytesOf(100)): Promise<() => Promise<void>> {
    const keep = await conversation(bytes);
    await keep();
    expect(copies()).toEqual([bytes]);
    return keep;
  }

  function copies(taskId = UPLOAD_TASK): Uint8Array[] {
    return bed.api.conversations
      .copiesOf(taskId)
      .map((bytes) => new Uint8Array(bytes));
  }

  function toPersonal(taskId = UPLOAD_TASK): Promise<void> {
    return returnTask(bed.module, taskId);
  }

  function toOrganisation(orgId = NORTHWIND): Promise<void> {
    return moveTask(bed.module, { taskId: UPLOAD_TASK, orgId });
  }

  async function serverIs(answers: "ok" | "unreachable"): Promise<void> {
    await bed.script({ ...BOTH, answers });
    await bed.server.check(NORTHWIND);
  }

  async function serverOffers(features: string[]): Promise<void> {
    await bed.script({ features });
    await bed.server.check(NORTHWIND);
  }

  async function answersAgain(): Promise<void> {
    await bed.server.check(NORTHWIND);
    await bed.settle();
  }

  function asked(): Promise<string[]> {
    return copyDeletionStates(bed.module);
  }

  async function deleted(): Promise<void> {
    await vi.waitFor(async () => {
      await expect(asked()).resolves.toEqual(["deleted"]);
    });
  }

  it("has the server delete its copies once the task is back in Personal, and forgets their uploads", async () => {
    await uploaded();

    await toPersonal();
    await deleted();

    expect(copies()).toEqual([]);
    await expect(bed.rows()).resolves.toEqual([]);
    await answersAgain();
    expect(bed.api.deletions).toEqual([UPLOAD_TASK]);
  });

  it("leaves one whole copy after a chunk in flight, the deletion, then a move to the organisation again", async () => {
    const whole = bytesOf(2.5 * MIB);
    const keep = await conversation(whole);
    const release = bed.api.holdChunk();
    const sending = keep();
    await vi.waitFor(() => {
      expect(bed.api.chunks).toHaveLength(1);
    });

    await toPersonal();
    expect(bed.api.deletions).toEqual([]);
    release();
    await sending;
    await deleted();
    expect(copies()).toEqual([]);
    await toOrganisation();

    await vi.waitFor(() => {
      expect(copies().map(({ length }) => length)).toEqual([whole.length]);
    });
    expect(copies()).toEqual([whole]);
    expect(bed.api.chunks).toHaveLength(4);
  });

  it("asks nothing for a task in the organisation again before the server could be reached, and goes on with its copy", async () => {
    const keep = await uploaded();
    await serverIs("unreachable");
    await toPersonal();
    await toOrganisation();
    bed.files.append(UPLOAD_FILE, bytesOf(50, 7));
    await keep();

    await serverIs("ok");
    await bed.settle();

    expect(bed.api.deletions).toEqual([]);
    expect(copies()).toEqual([
      new Uint8Array([...bytesOf(100), ...bytesOf(50, 7)]),
    ]);
    expect(bed.api.chunks).toHaveLength(2);
  });

  it("asks nothing for a task in the organisation again while the request waited to leave, and goes on with its copy", async () => {
    const keep = await uploaded();
    await serverIs("unreachable");
    await toPersonal();
    const syncs = bed.module.get(SyncService);
    const list = syncs.tasksWithCopiesToDelete.bind(syncs);
    vi.spyOn(syncs, "tasksWithCopiesToDelete").mockImplementationOnce(
      async (member) => {
        const listed = await list(member);
        await toOrganisation();
        return listed;
      },
    );

    await serverIs("ok");
    await bed.settle();
    bed.files.append(UPLOAD_FILE, bytesOf(50, 7));
    await keep();

    expect(bed.api.deletions).toEqual([]);
    expect(copies()).toEqual([
      new Uint8Array([...bytesOf(100), ...bytesOf(50, 7)]),
    ]);
  });

  it("deletes the copies when the task leaves again after that", async () => {
    await uploaded();
    await serverIs("unreachable");
    await toPersonal();
    await toOrganisation();
    await serverIs("ok");
    await bed.settle();

    await toPersonal();
    await deleted();

    expect(copies()).toEqual([]);
  });

  it("sends a new whole copy when the task goes to the organisation again while the server deletes", async () => {
    const whole = bytesOf(100);
    await uploaded(whole);
    const release = bed.api.holdDeletion();
    await toPersonal();
    await vi.waitFor(() => {
      expect(bed.api.deletions).toHaveLength(1);
    });

    await toOrganisation();
    release();

    await vi.waitFor(() => {
      expect(bed.api.chunks).toHaveLength(2);
    });
    await bed.settle();
    expect(copies()).toEqual([whole]);
  });

  it("sends a new whole copy when the answer to the deletion was lost before the task goes to the organisation again", async () => {
    const whole = bytesOf(100);
    await uploaded(whole);
    bed.api.cutAfterDeletion = () =>
      bed.script({ ...BOTH, answers: "unreachable" });
    await toPersonal();
    await vi.waitFor(() => {
      expect(copies()).toEqual([]);
      expect(bed.logger.messages("info")).toContain(
        "a deletion of conversation copies waits for the server",
      );
    });

    await toOrganisation();
    await serverIs("ok");
    await bed.settle();

    expect(bed.api.deletions).toHaveLength(1);
    expect(copies()).toEqual([whole]);
  });

  it("sends a new whole copy after a restart that lost the move to the organisation again", async () => {
    const whole = bytesOf(100);
    await uploaded(whole);
    await toPersonal();
    await deleted();
    await bed.uploads.beforeApplicationShutdown();
    await toOrganisation();
    expect(copies()).toEqual([]);

    await restart();

    expect(copies()).toEqual([whole]);
  });

  it("waits for the server to be reached, even through a restart", async () => {
    await uploaded();
    await serverIs("unreachable");
    await toPersonal();
    await bed.settle();
    expect(bed.api.deletions).toEqual([]);
    await expect(asked()).resolves.toEqual(["pending"]);

    await restart(() => bed.script(BOTH));
    await deleted();

    expect(copies()).toEqual([]);
    await expect(bed.rows()).resolves.toEqual([]);
  });

  it("asks again when the answer could not be written down", async () => {
    await uploaded();
    vi.spyOn(
      bed.module.get(SyncService),
      "markCopiesDeleted",
    ).mockRejectedValueOnce(new Error("the disk is full"));
    await toPersonal();
    await vi.waitFor(() => {
      expect(bed.logger.messages("warn")).toContain(
        "the conversation copies of a returned task could not be deleted",
      );
    });

    await bed.settle();

    await expect(asked()).resolves.toEqual(["deleted"]);
    expect(bed.api.deletions).toHaveLength(2);
  });

  it("still asks for the next task when one could not be written down", async () => {
    await bed.task(OTHER_TASK, NORTHWIND);
    await serverIs("unreachable");
    await toPersonal();
    await toPersonal(OTHER_TASK);
    vi.spyOn(
      bed.module.get(SyncService),
      "markCopiesDeleted",
    ).mockRejectedValueOnce(new Error("the disk is full"));

    await serverIs("ok");
    await bed.settle();

    expect(bed.api.deletions).toEqual([UPLOAD_TASK, OTHER_TASK, UPLOAD_TASK]);
    await expect(asked()).resolves.toEqual(["deleted", "deleted"]);
  });

  it("waits until a server too old to delete names the deletion", async () => {
    await uploaded();
    await serverOffers([CONVERSATIONS_FEATURE]);
    await toPersonal();
    await answersAgain();
    expect(bed.api.deletions).toEqual([]);
    await expect(asked()).resolves.toEqual(["pending"]);

    await serverOffers(BOTH.features);
    await deleted();

    expect(copies()).toEqual([]);
  });

  it("asks a server that keeps no conversations any more", async () => {
    await uploaded();
    await serverOffers([CONVERSATION_DELETION_FEATURE]);

    await toPersonal();
    await deleted();

    expect(copies()).toEqual([]);
  });

  it("asks before any upload, and holds back no upload when the server could not finish", async () => {
    await uploaded();
    await bed.task(OTHER_TASK, NORTHWIND);
    await serverIs("unreachable");
    await toPersonal();
    const keep = await conversation(bytesOf(200), {
      taskId: OTHER_TASK,
      file: OTHER_FILE,
    });
    await keep();
    bed.api.sent.splice(0);
    bed.api.deletionAnswers.push({
      ok: false,
      failure: "refused",
      reason: "unfinished",
    });

    await serverIs("ok");
    await vi.waitFor(() => {
      expect(bed.api.sent).toContain(`chunk ${OTHER_TASK}`);
    });
    expect(bed.api.sent[0]).toBe(`delete ${UPLOAD_TASK}`);
    await bed.settle();
    await deleted();

    expect(copies()).toEqual([]);
    expect(copies(OTHER_TASK)).toEqual([bytesOf(200)]);
  });

  it("asks the organisation the task left when it went to another one", async () => {
    await uploaded();
    await serverIs("unreachable");
    await toPersonal();
    await bed.script({
      ...BOTH,
      organisationId: CONTOSO,
      organisation: "Contoso",
    });
    await bed.connect("alex@northwind.dev", CONTOSO_SERVER);
    await sync();
    await toOrganisation(CONTOSO);
    await bed.server.check(NORTHWIND);
    await deleted();
    await vi.waitFor(() => {
      expect(bed.api.origins).toEqual([NORTHWIND_SERVER, CONTOSO_SERVER]);
    });

    expect(bed.api.deletionOrigins).toEqual([NORTHWIND_SERVER]);
    expect((await bed.rows()).map(({ orgId }) => orgId)).toEqual([CONTOSO]);
  });

  it("asks nothing once the organisation is left", async () => {
    await uploaded();
    await serverIs("unreachable");
    await toPersonal();
    await leaveOrganisation(bed.module, NORTHWIND);

    await bed.script(BOTH);
    await bed.connect();
    await sync();
    await bed.settle();

    expect(bed.api.deletions).toEqual([]);
    await expect(asked()).resolves.toEqual([]);
  });

  it("asks too from a copy of the database that learns of the return, since it may have sent more", async () => {
    await uploaded();
    const conversationId = bed.api.chunks[0]?.conversationId ?? "";
    await sync();
    await backUpDatabase(bed.module, join(directory, BACKUP));
    await toPersonal();
    await deleted();
    await sync();
    await bed.module.close();
    await copyFile(join(directory, BACKUP), join(directory, DATABASE));
    const pulls = vi.spyOn(bed.api, "pullChanges").mockResolvedValue({
      ok: false,
      failure: "refused",
      reason: "busy",
      retryAfterMs: null,
    });
    await startAgain();
    await bed.server.check(NORTHWIND);
    bed.files.append(UPLOAD_FILE, bytesOf(50, 7));
    await bed.keptOn({
      taskId: UPLOAD_TASK,
      file: UPLOAD_FILE,
      conversationId,
    });
    expect(copies().map(({ length }) => length)).toEqual([150]);
    pulls.mockRestore();

    await sync();
    await sync();
    await deleted();

    await expect(
      bed.module.get(TaskService).ownerOf(UPLOAD_TASK),
    ).resolves.not.toMatchObject({ orgId: NORTHWIND });
    expect(copies()).toEqual([]);
    expect(bed.api.deletions).toHaveLength(2);
  });
});
