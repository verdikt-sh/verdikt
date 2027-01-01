import { Module } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { DEVICE_STORAGE_DB } from "@repo/core/modules/device-storage/database/device-storage.tables";
import { SendingStateRepository } from "@repo/core/modules/device-storage/database/sending-state/sending-state.repository";
import {
  SENDING_STATE_REPOSITORY,
  type SendingStateRepositoryPort,
} from "@repo/core/modules/device-storage/database/sending-state/sending-state.repository.port";
import {
  type KindAnswer,
  SendingStateAggregate,
} from "@repo/core/modules/device-storage/domain/sending-state/sending-state.aggregate";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  startDatabaseUnderTest,
  testDatabaseKind,
} from "@repo/core/test-utils/database-under-test";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(DEVICE_STORAGE_DB),
    { provide: SENDING_STATE_REPOSITORY, useClass: SendingStateRepository },
  ],
})
class SendingStateFixtureModule {}

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER_ORG = "0193f5a0-7c1e-7a00-8000-000000000002";
const MEMBER = "0193f5a0-7c1e-7a00-8000-00000000b001";
const FIRST = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-02T10:00:00.000Z");

function answersWith(sends: boolean): KindAnswer[] {
  return [
    { kind: "conversations", sends, rule: "choice", isFull: false },
    { kind: "load", sends: false, rule: "choice", isFull: false },
  ];
}

function stateOf(orgId: string): SendingStateAggregate {
  return SendingStateAggregate.of({
    orgId,
    memberId: MEMBER,
    answers: answersWith(false),
    at: FIRST,
  });
}

describe.runIf(testDatabaseKind() === "sqlite")(
  "SendingStateRepository, on SQLite only: the sending_state table exists in the host's database alone",
  () => {
    let module: TestingModule;
    let kept: SendingStateRepositoryPort;

    beforeEach(async () => {
      const database = await startDatabaseUnderTest("sqlite");
      ({ module } = await createCoreTestingModule({
        dialect: database.dialect(),
        migrations: sqliteMigrations,
        imports: [SendingStateFixtureModule],
      }));
      kept = module.get<symbol, SendingStateRepositoryPort>(
        SENDING_STATE_REPOSITORY,
      );
    });

    afterEach(async () => {
      await module.close();
    });

    it("gives back the state of each organisation as it was kept", async () => {
      await kept.save([stateOf(OTHER_ORG), stateOf(ORG)]);

      await expect(kept.getById(ORG)).resolves.toEqual(stateOf(ORG));
      await expect(kept.findAll()).resolves.toEqual([
        stateOf(ORG),
        stateOf(OTHER_ORG),
      ]);
    });

    it("keeps the last state alone, with when a kind was turned on and the past it owes", async () => {
      await kept.save(stateOf(ORG));
      const next = stateOf(ORG).followed({
        memberId: MEMBER,
        answers: answersWith(true),
        at: LATER,
      });
      if (next === null) throw new Error("the state did not change");
      await kept.save(next);

      await expect(kept.findAll()).resolves.toEqual([next]);
      const read = await kept.getById(ORG);
      expect(read?.since("conversations")).toEqual(LATER);
      expect(read?.pastOwed("conversations")).toBe(1);
    });

    it("deletes the state of an organisation once", async () => {
      await kept.save(stateOf(ORG));

      await expect(kept.delete(stateOf(ORG))).resolves.toBe(true);
      await expect(kept.delete(stateOf(ORG))).resolves.toBe(false);
      await expect(kept.getById(ORG)).resolves.toBeNull();
    });

    it("keeps nothing of an empty list", async () => {
      await kept.save([]);

      await expect(kept.findAll()).resolves.toEqual([]);
    });
  },
);
