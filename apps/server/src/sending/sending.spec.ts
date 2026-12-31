import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { Role } from "@repo/server-contract/access";
import {
  SEND_KINDS,
  SEND_RULE_DEFAULTS,
  type SendKind,
  type SendRule,
} from "@repo/server-contract/send-rule";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { ReportSendingCommand } from "~/sending/commands/report-sending/report-sending.command";
import { ReportSendingCommandHandler } from "~/sending/commands/report-sending/report-sending.command-handler";
import { SetSendRuleCommand } from "~/sending/commands/set-send-rule/set-send-rule.command";
import { SetSendRuleCommandHandler } from "~/sending/commands/set-send-rule/set-send-rule.command-handler";
import { SendReportRepository } from "~/sending/database/send-report.repository";
import { SendRuleRepository } from "~/sending/database/send-rule.repository";
import type { SendingTables } from "~/sending/database/sending.tables";
import { SendRulesChangedEvent } from "~/sending/domain/send-rules-changed.event";
import {
  SendRuleRefusedException,
  SendRulesChangedException,
} from "~/sending/domain/sending.exceptions";
import { GetSendCoverageQuery } from "~/sending/queries/get-send-coverage/get-send-coverage.query";
import { GetSendCoverageQueryHandler } from "~/sending/queries/get-send-coverage/get-send-coverage.query-handler";
import { GetSendRulesQuery } from "~/sending/queries/get-send-rules/get-send-rules.query";
import { GetSendRulesQueryHandler } from "~/sending/queries/get-send-rules/get-send-rules.query-handler";
import type { StorageFull } from "~/storage/storage.service";

const NOW = new Date("2026-12-10T15:42:00.000Z");

const DEFAULTS = SEND_KINDS.map((kind) => ({
  kind,
  rule: SEND_RULE_DEFAULTS[kind],
}));

let container: StartedPostgreSqlContainer;
let db: Kysely<SendingTables>;
let members: { id: string; name: string; role: Role }[];
let signedIn: Set<string>;
let full: StorageFull;
const publish = vi.fn();

const accounts = {
  organizationId: () => "org-1",
  directory: () => Promise.resolve(members),
  signedInDevices: (ids: string[]) =>
    Promise.resolve(new Set(ids.filter((id) => signedIn.has(id)))),
} as unknown as AccountsService;

const clock = new ClockService(new FakeClockAdapter(NOW));

beforeAll(async () => {
  container = await startPostgres();
  const plain = new Kysely<SendingTables>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(plain, postgresMigrations).migrateToLatest();
  db = plain.withPlugin(
    new ColumnConversionPlugin("postgres", POSTGRES_COLUMNS),
  );
});

beforeEach(async () => {
  vi.clearAllMocks();
  await db.deleteFrom("send_rule").execute();
  await db.deleteFrom("send_report").execute();
  members = [{ id: "alex", name: "Alex", role: "member" }];
  signedIn = new Set(["mac", "linux"]);
  full = { isEverything: false, kinds: [] };
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function rules() {
  return new GetSendRulesQueryHandler(new SendRuleRepository(db), accounts, {
    full: () => Promise.resolve(full),
  }).execute(new GetSendRulesQuery());
}

function setRule({
  kind,
  rule,
  revision,
}: {
  kind: SendKind;
  rule: SendRule;
  revision: number;
}) {
  return new SetSendRuleCommandHandler(
    new SendRuleRepository(db),
    accounts,
    clock,
    { publish },
  ).execute(
    new SetSendRuleCommand({ memberId: "owner", kind, rule, revision }),
  );
}

function report(
  deviceId: string,
  {
    memberId = "alex",
    ...sends
  }: { memberId?: string; [kind: string]: unknown },
) {
  return new ReportSendingCommandHandler(
    new SendReportRepository(db),
    accounts,
    clock,
  ).execute(
    new ReportSendingCommand({
      memberId,
      deviceId,
      sends: Object.entries(sends).map(([kind, isSent]) => ({
        kind,
        sends: isSent === true,
      })),
    }),
  );
}

async function coverage() {
  const { members: covered } = await new GetSendCoverageQueryHandler(
    new SendReportRepository(db),
    accounts,
  ).execute(new GetSendCoverageQuery());
  return covered.map(({ memberId, kinds }) => ({
    memberId,
    ...Object.fromEntries(kinds.map((one) => [one.kind, one.coverage])),
  }));
}

describe("the send rules", () => {
  it("are those of today on a server nobody configured", async () => {
    await expect(rules()).resolves.toEqual({
      rules: DEFAULTS,
      full: [],
      revision: 0,
    });
  });

  it("change one kind at a time, under one revision for all of them", async () => {
    await expect(
      setRule({ kind: "costs", rule: "never", revision: 0 }),
    ).resolves.toEqual({
      revision: 1,
    });
    await expect(
      setRule({ kind: "side", rule: "required", revision: 1 }),
    ).resolves.toEqual({
      revision: 2,
    });

    const read = await rules();
    expect(read.revision).toBe(2);
    expect(read.rules).toEqual(
      DEFAULTS.map(({ kind, rule }) => ({
        kind,
        rule: kind === "costs" ? "never" : kind === "side" ? "required" : rule,
      })),
    );
    expect(publish).toHaveBeenLastCalledWith(
      new SendRulesChangedEvent("org-1"),
    );
  });

  it("refuse a change read before another one, even of another kind", async () => {
    await setRule({ kind: "costs", rule: "never", revision: 0 });
    publish.mockClear();

    await expect(
      setRule({ kind: "side", rule: "never", revision: 0 }),
    ).rejects.toThrow(SendRulesChangedException);
    expect(publish).not.toHaveBeenCalled();
  });

  it("refuse the second of two changes made at once", async () => {
    const results = await Promise.allSettled([
      setRule({ kind: "costs", rule: "never", revision: 0 }),
      setRule({ kind: "side", rule: "never", revision: 0 }),
    ]);

    expect(results.map(({ status }) => status).toSorted()).toEqual([
      "fulfilled",
      "rejected",
    ]);
  });

  it("never require the load of a computer, but can forbid it", async () => {
    await expect(
      setRule({ kind: "load", rule: "required", revision: 0 }),
    ).rejects.toThrow(SendRuleRefusedException);
    await expect(
      setRule({ kind: "load", rule: "never", revision: 0 }),
    ).resolves.toEqual({ revision: 1 });
  });

  it("say what the apps stop sending because it is full", async () => {
    full = { isEverything: false, kinds: ["conversations"] };

    await expect(rules()).resolves.toMatchObject({
      full: ["conversations", "side"],
    });
  });
});

describe("the coverage", () => {
  it("does not know what a member who reported nothing sends", async () => {
    await expect(coverage()).resolves.toMatchObject([
      { memberId: "alex", documents: "not-known", load: "not-known" },
    ]);
  });

  it("tells who sends from who does not, over every device of a member", async () => {
    await report("mac", { documents: true, load: true });
    await report("linux", { documents: true, load: false });

    await expect(coverage()).resolves.toMatchObject([
      { documents: "sends", load: "does-not", costs: "not-known" },
    ]);
  });

  it("follows the last report of a device, whole", async () => {
    await report("mac", { documents: false, load: true });
    await report("mac", { documents: true });

    await expect(coverage()).resolves.toMatchObject([
      { documents: "sends", load: "not-known" },
    ]);
  });

  it("forgets a device that signed out", async () => {
    await report("linux", { load: false });
    signedIn = new Set(["mac"]);
    await expect(coverage()).resolves.toMatchObject([{ load: "not-known" }]);

    await report("mac", { load: true });

    await expect(coverage()).resolves.toMatchObject([{ load: "sends" }]);
    await expect(
      db.selectFrom("send_report").select("device_id").execute(),
    ).resolves.toEqual([{ device_id: "mac" }]);
  });

  it("leaves out the members who left, and the kinds it does not know", async () => {
    await report("mac", { hologram: true });
    await report("linux", { load: true, memberId: "gone" });

    const covered = await coverage();

    expect(covered.map(({ memberId }) => memberId)).toEqual(["alex"]);
    expect(covered[0]).not.toHaveProperty("hologram");
  });
});
