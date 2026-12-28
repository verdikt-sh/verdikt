import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { LabelSetRepository } from "@repo/core/modules/label/database/label-set/label-set.repository";
import {
  LABEL_SET_REPOSITORY,
  type LabelSetRepositoryPort,
} from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import {
  LABEL_DB,
  type LabelDb,
} from "@repo/core/modules/label/database/label.tables";
import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { labelOf } from "@repo/core/test-utils/label-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { labelText } from "@repo/sdk/label";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  imports: [CqrsModule.forRoot()],
  providers: [
    CoreDatabaseModule.provideTables(LABEL_DB),
    { provide: LABEL_SET_REPOSITORY, useClass: LabelSetRepository },
  ],
})
class LabelSetFixtureModule {}

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";
const AT = new Date("2026-12-05T10:00:00.000Z");
const LATER = new Date("2026-12-05T11:00:00.000Z");

interface Change {
  set?: readonly string[];
  remove?: readonly string[];
  at?: Date;
}

function change(
  labels: LabelSetAggregate,
  { set = [], remove = [], at = AT }: Change,
): LabelSetAggregate {
  labels.change({
    author: { origin: "hand", name: null },
    set: set.map(labelOf),
    remove,
    by: "ada",
    at,
    names: LabelNamesAggregate.empty(labels.orgId),
  });
  return labels;
}

function labelsOf(
  { taskId = TASK, orgId = "north" }: { taskId?: string; orgId?: string },
  set: readonly string[],
): LabelSetAggregate {
  return change(LabelSetAggregate.empty({ taskId, orgId, at: AT }), { set });
}

function textsOf(sets: readonly LabelSetAggregate[]): Record<string, string[]> {
  return Object.fromEntries(
    sets.map((labels) => [
      `${labels.orgId} ${labels.taskId}`,
      labels.labels.map(labelText),
    ]),
  );
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "LabelSetRepository, on SQLite only: the host keeps the labels in its own database",
  () => {
    let module: TestingModule;
    let sets: LabelSetRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [LabelSetFixtureModule],
      }));
      sets = module.get<symbol, LabelSetRepositoryPort>(LABEL_SET_REPOSITORY);
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the labels of a task as they were written, by key", async () => {
      await sets.save(labelsOf({}, ["internal", "client=Acme"]));

      const found = await sets.getById(TASK);

      expect(found?.orgId).toBe("north");
      expect(found?.labels).toEqual(
        [
          { key: "client", value: "Acme" },
          { key: "internal", value: null },
        ].map((label) => ({
          ...label,
          origin: "hand",
          originName: null,
          setBy: "ada",
          setAt: AT,
        })),
      );
      await expect(sets.getById(OTHER_TASK)).resolves.toBeNull();
    });

    it("writes what a change set and deletes what it removed, on that task alone", async () => {
      await sets.save([
        labelsOf({}, ["client=Acme", "internal"]),
        labelsOf({ taskId: OTHER_TASK }, ["client=Acme", "internal"]),
      ]);
      const labels = await sets.getById(TASK);
      if (labels === null) throw new Error("the labels were not kept");

      await sets.save(
        change(labels, {
          set: ["client=Nova"],
          remove: ["internal"],
          at: LATER,
        }),
      );

      expect(textsOf(await sets.findAll())).toEqual({
        [`north ${TASK}`]: ["client=Nova"],
        [`north ${OTHER_TASK}`]: ["client=Acme", "internal"],
      });
    });

    it("keeps no row of a task whose last label left", async () => {
      await sets.save(labelsOf({}, ["internal"]));
      const labels = await sets.getById(TASK);
      if (labels === null) throw new Error("the labels were not kept");

      await sets.save(change(labels, { remove: ["internal"] }));

      await expect(sets.getById(TASK)).resolves.toBeNull();
    });

    it("finds the labels of a list of tasks longer than one read, and those of an organisation", async () => {
      const taskIds = Array.from({ length: 1201 }, (_, at) => String(at));
      await sets.save([
        ...taskIds.map((taskId) => labelsOf({ taskId }, ["client=Acme"])),
        labelsOf({ orgId: "south" }, ["client=Nova"]),
      ]);

      await expect(sets.findByIds(taskIds)).resolves.toHaveLength(1201);
      expect(textsOf(await sets.findByOrganisation("south"))).toEqual({
        [`south ${TASK}`]: ["client=Nova"],
      });
    });

    it("leaves an organisation with the labels kept, and none of the others", async () => {
      const mine = labelsOf({}, ["client=Acme"]);
      await sets.save([
        mine,
        labelsOf({ taskId: OTHER_TASK }, ["client=Nova"]),
      ]);
      mine.follow({
        orgId: "personal",
        owner: "me",
        left: LabelNamesAggregate.empty("north"),
        reached: LabelNamesAggregate.empty("personal"),
      });

      await sets.leaveOrganisation("north", [mine]);

      expect(textsOf(await sets.findAll())).toEqual({
        [`personal ${TASK}`]: ["client=Acme"],
      });
    });

    it("deletes the labels of one task, and says when there was none", async () => {
      const labels = labelsOf({}, ["client=Acme"]);
      await sets.save([
        labels,
        labelsOf({ taskId: OTHER_TASK }, ["client=Nova"]),
      ]);

      await expect(sets.delete(labels)).resolves.toBe(true);
      await expect(sets.delete(labels)).resolves.toBe(false);
      await expect(sets.findAll()).resolves.toHaveLength(1);
    });

    it("deletes the labels of the tasks an organisation forgets, and not those another one took in", async () => {
      const taskIds = Array.from({ length: 1201 }, (_, at) => String(at));
      await sets.save([
        ...taskIds.map((taskId) => labelsOf({ taskId }, ["client=Acme"])),
        labelsOf({}, ["client=Acme"]),
        labelsOf({ taskId: OTHER_TASK, orgId: "south" }, ["client=Nova"]),
      ]);

      await expect(
        sets.deleteOfTasks("north", [...taskIds, OTHER_TASK]),
      ).resolves.toBe(true);
      await expect(sets.deleteOfTasks("north", [OTHER_TASK])).resolves.toBe(
        false,
      );

      expect(textsOf(await sets.findAll())).toEqual({
        [`north ${TASK}`]: ["client=Acme"],
        [`south ${OTHER_TASK}`]: ["client=Nova"],
      });
    });

    it("reads an origin a newer version wrote as a label set by hand", async () => {
      await sets.save(labelsOf({}, ["client=Acme"]));
      await module
        .get<symbol, LabelDb>(LABEL_DB)
        .updateTable("task_label")
        .set({ origin_kind: "telepathy" })
        .execute();

      expect((await sets.getById(TASK))?.labels[0]?.origin).toBe("hand");
    });
  },
);
