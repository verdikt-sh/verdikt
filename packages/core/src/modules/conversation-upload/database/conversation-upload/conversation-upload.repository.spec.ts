import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CONVERSATION_UPLOAD_DB } from "@repo/core/modules/conversation-upload/database/conversation-upload.tables";
import { ConversationUploadRepository } from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(CONVERSATION_UPLOAD_DB),
    {
      provide: CONVERSATION_UPLOAD_REPOSITORY,
      useClass: ConversationUploadRepository,
    },
  ],
})
class ConversationUploadFixtureModule {}

const AT = new Date("2026-11-15T10:00:00.000Z");
const LATER = new Date("2026-11-15T10:05:00.000Z");

const OWNER = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000e1",
};

function idOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

function uploadOf(
  index: number,
  { owner = OWNER, at = AT } = {},
): ConversationUploadAggregate {
  return ConversationUploadAggregate.follow({
    id: idOf(index),
    owner,
    kept: {
      conversationId: `conversation-${index}`,
      sessionId: idOf(100 + index),
      taskId: idOf(200 + index),
      file: `/conversations/${index}.jsonl`,
    },
    copyId: idOf(300 + index),
    at,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "ConversationUploadRepository, on SQLite only: the conversation_upload table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let uploads: ConversationUploadRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [ConversationUploadFixtureModule],
      }));
      uploads = module.get<symbol, ConversationUploadRepositoryPort>(
        CONVERSATION_UPLOAD_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps an upload as it moves, with its pending range and its tail", async () => {
      const upload = uploadOf(1);
      await uploads.save(upload);
      upload.pending(100, AT);
      await uploads.save(upload);
      expect(await uploads.getById(upload.id)).toMatchObject({
        offset: 0,
        pendingEnd: 100,
        tail: null,
      });

      upload.stored(
        { end: 100, tail: { start: 0, hash: "a".repeat(64) } },
        LATER,
      );
      await uploads.save(upload);

      expect(await uploads.getById(upload.id)).toMatchObject({
        id: upload.id,
        ...OWNER,
        conversationId: "conversation-1",
        copyId: idOf(301),
        offset: 100,
        nextSeq: 1,
        pendingEnd: null,
        tail: { start: 0, hash: "a".repeat(64) },
        state: "following",
        refusal: null,
        updatedAt: LATER,
      });
    });

    it("keeps a refusal and a file found too large", async () => {
      const refused = uploadOf(1);
      refused.refuse("hash-mismatch", LATER);
      const tooLarge = uploadOf(2);
      tooLarge.tooLarge(LATER);

      await uploads.save([refused, tooLarge]);

      expect(await uploads.findAll()).toMatchObject([
        { state: "refused", refusal: "hash-mismatch" },
        { state: "too-large", refusal: null },
      ]);
    });

    it("finds a conversation's upload for its owner only", async () => {
      const other = { ...OWNER, owner: "0190a3c2-7b1e-7c00-8000-0000000000e2" };
      await uploads.save([uploadOf(1), uploadOf(2, { owner: other })]);

      expect(
        (await uploads.findOfConversation(OWNER, "conversation-1"))?.id,
      ).toBe(idOf(1));
      expect(
        await uploads.findOfConversation(OWNER, "conversation-2"),
      ).toBeNull();
    });

    it("refuses a second upload of the same conversation for the same owner", async () => {
      await uploads.save(uploadOf(1));
      const twin = ConversationUploadAggregate.follow({
        id: idOf(9),
        owner: OWNER,
        kept: {
          conversationId: "conversation-1",
          sessionId: idOf(109),
          taskId: idOf(209),
          file: "/conversations/9.jsonl",
        },
        copyId: idOf(309),
        at: AT,
      });

      await expect(uploads.save(twin)).rejects.toThrow(/UNIQUE/);
    });

    it("finds the owner's uploads still followed and touched since a date", async () => {
      const old = uploadOf(1, { at: new Date("2026-10-01T10:00:00.000Z") });
      const refused = uploadOf(2);
      refused.refuse("conflict", AT);
      const theirs = uploadOf(3, {
        owner: { ...OWNER, orgId: "0193f5a0-7c1e-7a00-8000-0000000000ff" },
      });
      await uploads.save([old, refused, theirs, uploadOf(4), uploadOf(5)]);

      const followed = await uploads.findFollowedSince(OWNER, AT);

      expect(followed.map(({ id }) => id)).toEqual([idOf(4), idOf(5)]);
    });

    it("finds the uploads of the sessions asked, whoever owns them", async () => {
      const other = { ...OWNER, owner: idOf(900) };
      await uploads.save([
        uploadOf(1),
        uploadOf(2, { owner: other }),
        uploadOf(3),
      ]);

      const found = await uploads.findOfSessions([idOf(101), idOf(102)]);

      expect(found.map(({ id }) => id)).toEqual([idOf(1), idOf(2)]);
      await expect(uploads.findOfSessions([])).resolves.toEqual([]);
    });

    it("deletes an upload", async () => {
      const upload = uploadOf(1);
      await uploads.save(upload);

      expect(await uploads.delete(upload)).toBe(true);

      expect(await uploads.findAll()).toEqual([]);
    });

    it("deletes the uploads of one organisation, or of every organisation but some", async () => {
      const orgOf = (index: number) => ({
        ...OWNER,
        orgId: `0193f5a0-7c1e-7a00-8000-00000000000${index}`,
      });
      await uploads.save([
        uploadOf(1),
        uploadOf(2, { owner: orgOf(2) }),
        uploadOf(3, { owner: orgOf(3) }),
      ]);
      const left = async () =>
        (await uploads.findAll()).map(({ id }) => id).toSorted();

      await uploads.deleteOfOrganisation(orgOf(2).orgId);
      expect(await left()).toEqual([idOf(1), idOf(3)]);

      await uploads.deleteOutside([OWNER.orgId]);
      expect(await left()).toEqual([idOf(1)]);

      await uploads.deleteOutside([]);
      expect(await left()).toEqual([]);
    });
  },
);
