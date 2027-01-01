import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import { SMALL_DOCUMENT_BYTES } from "@repo/core/modules/team/domain/services/document-keeping/document-keeping.domain-service";
import {
  DueMemberDocumentsService,
  type MissingMemberDocument,
} from "@repo/core/modules/team/services/member-document-copy/due-member-documents.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { startDatabaseUnderTest } from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(TEAM_DB),
    DueMemberDocumentsService,
  ],
})
class DueMemberDocumentsFixtureModule {}

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";

const AT = new Date("2026-11-20T10:00:00.000Z");

const MAX_SIZE = 1024;

function taskIdOf(index: number): string {
  return `0193f5a0-7c1e-7a00-8000-${String(index).padStart(12, "0")}`;
}

function documentIdOf(index: number): string {
  return `0193f5a0-7c1e-7d00-8000-${String(index).padStart(12, "0")}`;
}

function minutesAfter(minutes: number): Date {
  return new Date(AT.getTime() + minutes * 60_000);
}

function upTo(most: number) {
  return ({ size }: MissingMemberDocument): boolean => size <= most;
}

interface Held {
  task: number;
  path?: string;
  contentHash?: string;
  size?: number;
  updatedAt?: Date;
}

describe("DueMemberDocumentsService, on SQLite", () => {
  let module: TestingModule;
  let due: DueMemberDocumentsService;
  let db: TeamDb;
  let documents = 0;

  beforeEach(async () => {
    const database = await startDatabaseUnderTest("sqlite");
    ({ module } = await createCoreTestingModule({
      dialect: database.dialect(),
      migrations: sqliteMigrations,
      imports: [DueMemberDocumentsFixtureModule],
    }));
    due = module.get(DueMemberDocumentsService);
    db = module.get<symbol, TeamDb>(TEAM_DB);
    documents = 0;
  });

  afterEach(async () => {
    await module.close();
  });

  async function mirror(index: number, { archived = false } = {}) {
    await db
      .insertInto("member_task")
      .values({
        id: taskIdOf(index),
        org_id: ORG,
        owner: "member-grace",
        title: `Their task ${String(index)}`,
        repo_name: "verdikt",
        branch: null,
        state: "on",
        archived_at: archived ? AT : null,
        created_at: AT,
        updated_at: AT,
      })
      .execute();
  }

  async function hold({
    task,
    path = "plan.md",
    contentHash = "a".repeat(64),
    size = 12,
    updatedAt = AT,
  }: Held): Promise<string> {
    documents += 1;
    const id = documentIdOf(documents);
    await db
      .insertInto("member_document")
      .values({
        id,
        org_id: ORG,
        owner: "member-grace",
        task_id: taskIdOf(task),
        path,
        content_hash: contentHash,
        size,
        created_at: AT,
        updated_at: updatedAt,
      })
      .execute();
    return id;
  }

  async function copied({
    task,
    path,
    contentHash,
  }: {
    task: number;
    path: string;
    contentHash: string;
  }) {
    await db
      .insertInto("member_document_copy")
      .values({
        task_id: taskIdOf(task),
        path,
        org_id: ORG,
        content_hash: contentHash,
        copied_at: AT,
      })
      .execute();
  }

  async function dueIds(): Promise<string[]> {
    return (await due.findDue({ taskId: null, isWanted: upTo(MAX_SIZE) })).map(
      ({ document }) => document.id,
    );
  }

  it("finds a document with no copy and one whose copy holds another hash, with the facts to fetch it", async () => {
    await mirror(1);
    const fresh = await hold({ task: 1, path: "plan.md" });
    const changed = await hold({
      task: 1,
      path: "notes.md",
      contentHash: "b".repeat(64),
      updatedAt: minutesAfter(1),
    });
    await copied({ task: 1, path: "notes.md", contentHash: "a".repeat(64) });

    const found = await due.findDue({
      taskId: null,
      isWanted: upTo(MAX_SIZE),
    });

    expect(found).toEqual([
      {
        orgId: ORG,
        taskId: taskIdOf(1),
        document: {
          id: changed,
          path: "notes.md",
          kind: "markdown",
          size: 12,
          updatedAt: minutesAfter(1),
          openComments: 0,
          contentHash: "b".repeat(64),
          title: null,
          excerpt: null,
        },
      },
      expect.objectContaining({
        document: expect.objectContaining({ id: fresh, path: "plan.md" }),
      }),
    ]);
  });

  it("leaves out a copy up to date, a document above the size cap and a document of an archived task", async () => {
    await mirror(1);
    await mirror(2, { archived: true });
    await hold({ task: 1, path: "plan.md" });
    await copied({ task: 1, path: "plan.md", contentHash: "a".repeat(64) });
    await hold({ task: 1, path: "big.html", size: MAX_SIZE + 1 });
    const atTheCap = await hold({ task: 1, path: "cap.md", size: MAX_SIZE });
    await hold({ task: 2, path: "plan.md" });

    await expect(dueIds()).resolves.toEqual([atTheCap]);
  });

  it("copies an image of 800 KiB in the background, and leaves a PDF of 2 MiB to be read when opened", async () => {
    await mirror(1);
    const image = await hold({ task: 1, path: "shot.png", size: 800 * 1024 });
    await hold({ task: 1, path: "spec.pdf", size: 2 * 1024 * 1024 });

    const found = await due.findDue({
      taskId: null,
      isWanted: upTo(SMALL_DOCUMENT_BYTES),
    });

    expect(found.map(({ document }) => document)).toEqual([
      expect.objectContaining({ id: image, path: "shot.png", kind: "image" }),
    ]);
  });

  it("leaves out a document whose task is not in the mirror", async () => {
    await hold({ task: 9 });

    await expect(dueIds()).resolves.toEqual([]);
  });

  it("gives the documents changed most recently first", async () => {
    await mirror(1);
    await mirror(2);
    const oldest = await hold({ task: 1, path: "a.md" });
    const newest = await hold({
      task: 2,
      path: "b.md",
      updatedAt: minutesAfter(10),
    });
    const middle = await hold({
      task: 1,
      path: "c.md",
      updatedAt: minutesAfter(5),
    });

    await expect(dueIds()).resolves.toEqual([newest, middle, oldest]);
  });
});
