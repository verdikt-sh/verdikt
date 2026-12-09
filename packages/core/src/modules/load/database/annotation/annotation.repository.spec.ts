import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import {
  ANNOTATION_REPOSITORY,
  type AnnotationRepositoryPort,
} from "@repo/core/modules/load/database/annotation/annotation.repository.port";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import { AnnotationAggregate } from "@repo/core/modules/load/domain/annotation/annotation.aggregate";
import { loadRepositories } from "@repo/core/modules/load/load.module";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({ providers: loadRepositories() })
class AnnotationFixtureModule {}

const EARLY = new Date("2026-12-07T08:00:00.000Z");
const BEFORE = new Date("2026-12-07T09:30:00.000Z");
const START = new Date("2026-12-07T10:00:00.000Z");
const DURING = new Date("2026-12-07T10:20:00.000Z");
const END = new Date("2026-12-07T11:00:00.000Z");
const AFTER = new Date("2026-12-07T11:10:00.000Z");

const MACHINE = {
  chip: "Apple M3",
  cores: 8,
  memoryBytes: 17_179_869_184,
  os: "darwin",
  osVersion: "24.1.0",
};

function version(id: string, at: Date): AnnotationAggregate {
  return AnnotationAggregate.write({
    id,
    at,
    taskId: null,
    kind: "version",
    value: id,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "AnnotationRepository, on SQLite only: the load history lives in the host's database alone",
  () => {
    let module: TestingModule;
    let annotations: AnnotationRepositoryPort;
    let db: LoadDb;
    let logger: CoreTestingModule["logger"];

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module, logger } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [AnnotationFixtureModule],
      }));
      annotations = module.get<symbol, AnnotationRepositoryPort>(
        ANNOTATION_REPOSITORY,
      );
      db = module.get<symbol, LoadDb>(LOAD_DB);
    });

    afterEach(async () => {
      await module.close();
    });

    it("keeps the machine as versioned JSON and reads it back", async () => {
      const machine = AnnotationAggregate.writeMachine({
        id: "m",
        at: START,
        machine: MACHINE,
      });

      await annotations.save(machine);

      expect(await annotations.getById("m")).toEqual(machine);
      expect(
        await db.selectFrom("load_annotation").select("value").execute(),
      ).toEqual([{ value: JSON.stringify({ v: 1, value: MACHINE }) }]);
    });

    it("reads a machine written without a version as no machine, and says so in the log", async () => {
      await db
        .insertInto("load_annotation")
        .values({
          id: "old",
          at: START,
          task_id: null,
          kind: "machine",
          value: JSON.stringify(MACHINE),
        })
        .execute();

      expect((await annotations.getById("old"))?.machine).toBeNull();
      expect(logger.entries).toContainEqual(
        expect.objectContaining({
          level: "warn",
          message: "a machine annotation could not be read",
          fields: expect.objectContaining({ annotationId: "old" }),
        }),
      );
    });

    it("leaves out an annotation of a kind this app does not know", async () => {
      await db
        .insertInto("load_annotation")
        .values({
          id: "later",
          at: START,
          task_id: null,
          kind: "thermal",
          value: "hot",
        })
        .execute();

      expect(await annotations.getById("later")).toBeNull();
      expect(await annotations.findAll()).toEqual([]);
      expect(await annotations.findInEffect(START, END)).toEqual([]);
    });

    it("finds the annotations in effect over a span: the latest before it and those in it", async () => {
      await annotations.save([
        version("early", EARLY),
        version("before", BEFORE),
        version("during", DURING),
        version("after", AFTER),
      ]);

      const found = await annotations.findInEffect(START, END);

      expect(found.map(({ id }) => id).toSorted()).toEqual([
        "before",
        "during",
      ]);
    });

    it("trims the annotations before a time", async () => {
      await annotations.save([
        version("early", EARLY),
        version("during", DURING),
      ]);

      await annotations.deleteBefore(START);

      expect((await annotations.findAll()).map(({ id }) => id)).toEqual([
        "during",
      ]);
      expect(await annotations.delete(version("during", DURING))).toBe(true);
    });
  },
);
