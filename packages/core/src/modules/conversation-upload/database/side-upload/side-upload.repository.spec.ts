import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CONVERSATION_UPLOAD_DB } from "@repo/core/modules/conversation-upload/database/conversation-upload.tables";
import { ConversationUploadRepository } from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository";
import { SideUploadRepository } from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository";
import { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { SideUploadAggregate } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.aggregate";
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
    ConversationUploadRepository,
    SideUploadRepository,
  ],
})
class SideUploadFixtureModule {}

const AT = new Date("2026-12-28T10:00:00.000Z");
const LATER = new Date("2026-12-28T10:05:00.000Z");
const PATH = "subagents/agent-1.jsonl";

function idOf(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

const UPLOAD = ConversationUploadAggregate.follow({
  id: idOf(1),
  owner: { orgId: idOf(2), owner: idOf(3) },
  kept: {
    conversationId: "conversation-1",
    sessionId: idOf(4),
    taskId: idOf(5),
    file: "/conversations/1.jsonl",
  },
  copyId: idOf(6),
  at: AT,
});

function sideOf(index: number, path = PATH): SideUploadAggregate {
  return SideUploadAggregate.begin({
    id: idOf(index),
    uploadId: UPLOAD.id,
    copyId: UPLOAD.copyId,
    path,
    hash: "a".repeat(64),
    bytes: 12,
    at: AT,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "SideUploadRepository, on SQLite only: the conversation_side_upload table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let sides: SideUploadRepository;
    let uploads: ConversationUploadRepository;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [SideUploadFixtureModule],
      }));
      sides = module.get(SideUploadRepository);
      uploads = module.get(ConversationUploadRepository);
      await uploads.save(UPLOAD);
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps how far a file got", async () => {
      const side = sideOf(10);
      side.stored("b".repeat(64), LATER);
      await sides.save(side);

      await expect(sides.getById(side.id)).resolves.toMatchObject({
        uploadId: UPLOAD.id,
        copyId: UPLOAD.copyId,
        path: PATH,
        hash: "a".repeat(64),
        bytes: 12,
        nextSeq: 1,
        sentHash: "b".repeat(64),
        state: "sending",
        updatedAt: LATER,
      });
    });

    it("keeps one version of each file of a conversation, the last one", async () => {
      await sides.save([sideOf(10), sideOf(11, "tool-results/1.txt")]);
      await sides.save(sideOf(12));

      await expect(sides.findOfUpload(UPLOAD.id)).resolves.toMatchObject([
        { id: idOf(12), path: PATH },
        { id: idOf(11), path: "tool-results/1.txt" },
      ]);
      await expect(sides.getById(idOf(10))).resolves.toBeNull();
    });

    it("forgets a file, and all of them with their conversation", async () => {
      const side = sideOf(10);
      await sides.save([side, sideOf(11, "tool-results/1.txt")]);

      await expect(sides.delete(side)).resolves.toBe(true);
      await expect(sides.delete(side)).resolves.toBe(false);
      await uploads.delete(UPLOAD);

      await expect(sides.findAll()).resolves.toEqual([]);
    });
  },
);
