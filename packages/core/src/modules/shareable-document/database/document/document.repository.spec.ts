import { Module } from "@nestjs/common";
import { CqrsModule, EventBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { DocumentRepository } from "@repo/core/modules/shareable-document/database/document/document.repository";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import { DocumentAggregate } from "@repo/core/modules/shareable-document/domain/document/document.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { countQueries } from "@repo/core/test-utils/count-queries";
import {
  type DatabaseUnderTest,
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

@Module({
  imports: [CqrsModule],
  providers: [
    CoreDatabaseModule.provideTables(SHAREABLE_DOCUMENT_DB),
    { provide: DOCUMENT_REPOSITORY, useClass: DocumentRepository },
  ],
})
class DocumentFixtureModule {}

const ORG_ID = "0193f5a0-7c1e-7a00-8000-000000000001";
const IDENTITY = {
  orgId: ORG_ID,
  owner: "0193f5a0-7c1e-7a00-8000-0000000000bb",
};
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000002";
const CREATED = new Date("2026-11-14T10:00:00.123Z");
const LATER = new Date("2026-11-14T10:05:00.456Z");

function document(index: number, taskId = TASK_ID): DocumentAggregate {
  return DocumentAggregate.create({
    id: `0190a3c2-7b1e-7c00-8000-00000000010${String(index)}`,
    taskId,
    path: `.verdikt/tasks/fix-login/doc-${String(index)}.md`,
    contentHash: "a".repeat(64),
    size: 7,
    identity: IDENTITY,
    at: CREATED,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "DocumentRepository, on SQLite only: the document outbox exists in the host's database alone",
  () => {
    let database: DatabaseUnderTest;
    let module: TestingModule;
    let documents: DocumentRepositoryPort;
    let db: ShareableDocumentDb;

    beforeAll(async () => {
      database = await startDatabaseUnderTest("sqlite");
    });

    afterAll(async () => {
      await database?.stop();
    });

    beforeEach(async () => {
      await database.reset();
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [DocumentFixtureModule],
      }));
      documents = module.get<symbol, DocumentRepositoryPort>(
        DOCUMENT_REPOSITORY,
      );
      db = module.get<symbol, ShareableDocumentDb>(SHAREABLE_DOCUMENT_DB);
      await db
        .insertInto("document_outbox_target")
        .values({ org_id: ORG_ID })
        .execute();
    });

    afterEach(async () => {
      await module.close();
    });

    async function entries(): Promise<unknown[]> {
      return db
        .selectFrom("document_outbox")
        .select(["org_id", "document_id", "revision"])
        .orderBy("document_id")
        .execute();
    }

    it("gives a left organisation's documents back to Personal, then has the documents of a moved task follow it, once", async () => {
      const local = {
        orgId: "0193f5a0-7c1e-7a00-8000-0000000000cc",
        owner: "0193f5a0-7c1e-7a00-8000-0000000000dd",
      };
      const moved = document(1);
      const stayed = document(2, OTHER_TASK_ID);
      await documents.save([moved, stayed]);

      await documents.leaveOrganisation(ORG_ID, local);

      await expect(entries()).resolves.toEqual([]);
      await expect(documents.getById(moved.id)).resolves.toMatchObject(local);

      await documents.followTasks([{ taskId: TASK_ID, ...IDENTITY }]);
      const queued = await entries();
      await documents.followTasks([{ taskId: TASK_ID, ...IDENTITY }]);

      await expect(documents.getById(moved.id)).resolves.toMatchObject(
        IDENTITY,
      );
      await expect(documents.getById(stayed.id)).resolves.toMatchObject(local);
      expect(queued).toEqual([
        { org_id: ORG_ID, document_id: moved.id, revision: expect.any(Number) },
      ]);
      await expect(entries()).resolves.toEqual(queued);
    });

    it("brings the documents left behind by a task back to Personal, a deleted one included, and queues nothing there", async () => {
      const personal = {
        orgId: "0193f5a0-7c1e-7a00-8000-0000000000cc",
        owner: "0193f5a0-7c1e-7a00-8000-0000000000dd",
      };
      await documents.save([document(1), document(2)]);
      await db
        .updateTable("document")
        .set({ deleted_at: LATER })
        .where("id", "=", document(2).id)
        .execute();
      await db.deleteFrom("document_outbox").execute();

      await documents.followTasks([{ taskId: TASK_ID, ...personal }]);

      await expect(
        db.selectFrom("document").select(["org_id", "owner"]).execute(),
      ).resolves.toEqual([
        { org_id: personal.orgId, owner: personal.owner },
        { org_id: personal.orgId, owner: personal.owner },
      ]);
      await expect(entries()).resolves.toEqual([]);
    });

    it("has a document of the right organisation under another owner follow the owner of its task", async () => {
      const kept = document(1);
      await documents.save([kept]);
      const owner = "0193f5a0-7c1e-7a00-8000-0000000000cc";

      await documents.followTasks([{ taskId: TASK_ID, orgId: ORG_ID, owner }]);

      await expect(documents.getById(kept.id)).resolves.toMatchObject({
        orgId: ORG_ID,
        owner,
      });
    });

    it("asks the database as often for two tasks already in their organisation as for one", async () => {
      await documents.save([document(1), document(2, OTHER_TASK_ID)]);
      const queries = countQueries();
      const counted = new DocumentRepository(
        db.withPlugin(queries.plugin),
        module.get(EventBus),
      );

      await counted.followTasks([{ taskId: TASK_ID, ...IDENTITY }]);
      const forOne = queries.taken();
      await counted.followTasks([
        { taskId: TASK_ID, ...IDENTITY },
        { taskId: OTHER_TASK_ID, ...IDENTITY },
      ]);

      expect(queries.taken()).toBe(forOne);
    });

    it("gives back a saved document with its synced columns, and queues it at a new revision each time", async () => {
      const saved = document(1);
      await documents.save(saved);
      saved.write(
        { contentHash: "b".repeat(64), size: 9 },
        { identity: IDENTITY, at: LATER },
      );
      await documents.save([saved]);

      const found = await documents.getById(saved.id);
      expect(found).toMatchObject({
        orgId: ORG_ID,
        owner: IDENTITY.owner,
        taskId: TASK_ID,
        path: saved.path,
        contentHash: "b".repeat(64),
        size: 9,
        deletedAt: null,
        createdAt: CREATED,
        updatedAt: LATER,
      });
      await expect(entries()).resolves.toEqual([
        { org_id: ORG_ID, document_id: saved.id, revision: 2 },
      ]);
    });

    it("stores a new document as shared with the organisation, and keeps the visibility a row already has", async () => {
      const shared = document(1);
      const kept = document(2);
      await documents.save([shared, kept]);
      await db
        .updateTable("document")
        .set({ visibility: "private" })
        .where("id", "=", kept.id)
        .execute();
      kept.write(
        { contentHash: "b".repeat(64), size: 9 },
        { identity: IDENTITY, at: LATER },
      );
      await documents.save(kept);

      await expect(
        db
          .selectFrom("document")
          .select(["id", "visibility"])
          .orderBy("id")
          .execute(),
      ).resolves.toEqual([
        { id: shared.id, visibility: "organization" },
        { id: kept.id, visibility: "private" },
      ]);
    });

    it("writes an inventoried document without queuing it", async () => {
      await documents.saveUnqueued([document(1)]);

      await expect(documents.findAll()).resolves.toHaveLength(1);
      await expect(entries()).resolves.toEqual([]);
    });

    it("finds the documents of a task, and the documents of some ids", async () => {
      await documents.save([
        document(1),
        document(2),
        document(3, OTHER_TASK_ID),
      ]);

      const ofTask = await documents.findByTask(TASK_ID);
      const byIds = await documents.findByIds([document(3).id]);
      expect(ofTask.map(({ id }) => id)).toEqual([
        document(1).id,
        document(2).id,
      ]);
      expect(byIds.map(({ taskId }) => taskId)).toEqual([OTHER_TASK_ID]);
      await expect(documents.findByIds([])).resolves.toEqual([]);
    });

    it("keeps a removed document as a deleted row, and deletes a row for good", async () => {
      const removed = document(1);
      await documents.save(removed);
      removed.remove({ identity: IDENTITY, at: LATER });
      await documents.save(removed);

      await expect(documents.getById(removed.id)).resolves.toMatchObject({
        deleted: true,
        deletedAt: LATER,
      });
      await expect(documents.delete(removed)).resolves.toBe(true);
      await expect(documents.getById(removed.id)).resolves.toBeNull();
    });
  },
);
