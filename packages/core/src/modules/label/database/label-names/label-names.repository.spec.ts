import { Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { LabelNamesRepository } from "@repo/core/modules/label/database/label-names/label-names.repository";
import {
  LABEL_NAMES_REPOSITORY,
  type LabelNamesRepositoryPort,
} from "@repo/core/modules/label/database/label-names/label-names.repository.port";
import {
  LABEL_DB,
  type LabelDb,
} from "@repo/core/modules/label/database/label.tables";
import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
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
    { provide: LABEL_NAMES_REPOSITORY, useClass: LabelNamesRepository },
  ],
})
class LabelNamesFixtureModule {}

const AT = new Date("2026-12-05T10:00:00.000Z");
const LATER = new Date("2026-12-05T11:00:00.000Z");

function renamed(
  names: LabelNamesAggregate,
  { from, to, at = AT }: { from: string; to: string; at?: Date },
): LabelNamesAggregate {
  names.rename({ from: labelOf(from), to: labelOf(to), by: "ada", at });
  return names;
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "LabelNamesRepository, on SQLite only: the host keeps the label names in its own database",
  () => {
    let module: TestingModule;
    let repository: LabelNamesRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [LabelNamesFixtureModule],
      }));
      repository = module.get<symbol, LabelNamesRepositoryPort>(
        LABEL_NAMES_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the names of an organisation as they were written", async () => {
      const names = LabelNamesAggregate.empty("north");
      renamed(names, { from: "client=Acme", to: "client=Corp" });
      names.hide({
        label: labelOf("urgent"),
        written: [],
        by: "grace",
        at: LATER,
      });

      await repository.save(names);

      const found = await repository.getById("north");
      expect(found?.names).toEqual(expect.arrayContaining([...names.names]));
      expect(found?.names).toHaveLength(2);
      expect(found?.changedNames).toEqual([]);
    });

    it("keeps one row for a label whatever the case it is named with, and an undone name as deleted", async () => {
      const names = LabelNamesAggregate.empty("north");
      renamed(names, { from: "client=Acme", to: "client=Corp" });
      await repository.save(names);
      const known = await repository.getById("north");
      if (known === null) throw new Error("the names were not kept");
      const { undo } = known.rename({
        from: labelOf("client=ACME"),
        to: labelOf("client=Orbit"),
        by: "ada",
        at: LATER,
      });
      await repository.save(known);
      expect(known.shownFor(labelOf("client=acme"))).toEqual(
        labelOf("client=Orbit"),
      );

      known.undo(undo, { by: "ada", at: LATER });
      await repository.save(known);

      const rows = await module
        .get<symbol, LabelDb>(LABEL_DB)
        .selectFrom("known_label_name")
        .selectAll()
        .execute();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ to_value: "Corp", deleted_at: null });
    });

    it("looks up several organisations, one without any name included", async () => {
      await repository.save([
        renamed(LabelNamesAggregate.empty("north"), {
          from: "client=Acme",
          to: "client=Corp",
        }),
        renamed(LabelNamesAggregate.empty("south"), {
          from: "client=Acme",
          to: "client=Nova",
        }),
      ]);

      const names = LabelNamesAggregate.lookup(
        await repository.findByIds(["north", "south", "west"]),
      );

      expect(
        ["north", "south", "west"].map((orgId) =>
          labelText(names(orgId).shownFor(labelOf("client=Acme"))),
        ),
      ).toEqual(["client=Corp", "client=Nova", "client=Acme"]);
      await expect(repository.findAll()).resolves.toHaveLength(2);
    });

    it("deletes the names of one organisation alone, and says when there was none", async () => {
      const north = renamed(LabelNamesAggregate.empty("north"), {
        from: "client=Acme",
        to: "client=Corp",
      });
      await repository.save([
        north,
        renamed(LabelNamesAggregate.empty("south"), {
          from: "client=Acme",
          to: "client=Nova",
        }),
      ]);

      await expect(repository.delete(north)).resolves.toBe(true);
      await expect(repository.delete(north)).resolves.toBe(false);
      await expect(repository.getById("south")).resolves.not.toBeNull();
    });
  },
);
