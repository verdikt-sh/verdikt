import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import {
  POSTGRES_COLUMNS,
  type PostgresDatabase,
  type SyncSeqTables,
} from "@repo/db/postgres/postgres.database";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { ColumnConversionPlugin } from "@repo/db/table-columns/table-columns";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { LoadFiguresRepository } from "~/load/database/load-figures.repository";
import { LoadSharingRepository } from "~/load/database/load-sharing.repository";
import { MemberLoadHourRepository } from "~/load/database/member-load-hour.repository";
import type { MemberLoadHour } from "~/load/database/member-load-hour.repository.port";
import { LoadService } from "~/load/load.service";
import type { ChangeFeedLifecycle } from "~/sync/adapters/change-feed/change-feed.port";
import { SharedContentRepository } from "~/sync/database/shared-content.repository";
import type { PokeGateway } from "~/sync/poke/poke.gateway";
import type { SyncEpochService } from "~/sync/services/sync-epoch.service";
import { SyncService } from "~/sync/sync.service";

import {
  type GetLoadInsightsProps,
  GetLoadInsightsQuery,
} from "./get-load-insights.query";
import { GetLoadInsightsQueryHandler } from "./get-load-insights.query-handler";
import type { GetLoadInsightsResponseDto } from "./get-load-insights.response.dto";

const NOW = new Date("2026-12-10T15:42:00.000Z");
const ORGANIZATION = "org-1";
const ALEX = "member-alex";
const SAM = "member-sam";
const KIM = "member-kim";
const SIGNED_OUT = "device-signed-out";

type Database = PostgresDatabase & SyncSeqTables;

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;

beforeAll(async () => {
  container = await startPostgres();
  const plain = new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(plain, postgresMigrations).migrateToLatest();
  db = plain.withPlugin(
    new ColumnConversionPlugin("postgres", POSTGRES_COLUMNS),
  );
});

afterEach(async () => {
  await db.deleteFrom("task").execute();
  await db.deleteFrom("load_sharing").execute();
  await db.deleteFrom("member_load_hour").execute();
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

async function addTask(task: {
  id: string;
  title?: string;
  repoName?: string;
  visibility?: "private" | "organization";
}): Promise<void> {
  await db
    .insertInto("task")
    .values({
      id: task.id,
      org_id: ORGANIZATION,
      owner: ALEX,
      visibility: task.visibility ?? "organization",
      created_at: NOW,
      updated_at: NOW,
      deleted_at: null,
      title: task.title ?? "Fix the login",
      repo_name: task.repoName ?? "shop",
      repo_remote: null,
      branch: null,
      position: 1,
      archived_at: null,
      archived_documents: null,
      sync_seq: "1",
    })
    .execute();
}

function at(hour: string): Date {
  return new Date(`2026-12-${hour}:00:00.000Z`);
}

async function addHours(...hours: Partial<MemberLoadHour>[]): Promise<void> {
  await new MemberLoadHourRepository(db).insertMany(
    hours.map((hour) => {
      const subject = hour.subject ?? "task";
      const taskId = hour.taskId ?? "task-1";
      const repoName = hour.repoName ?? "shop";
      return {
        memberId: ALEX,
        deviceId: "device-alex",
        hour: at("10T11"),
        subjectKey: subject === "task" ? taskId : repoName,
        part: "all",
        repoRemote: null,
        cpuMedian: 10,
        cpuPeak: 80,
        memoryMedian: 1_000,
        memoryPeak: 2_000,
        minutes: 60,
        versions: ["0.5.0"],
        commits: ["abc123"],
        skills: [],
        flows: [],
        machine: {
          chip: "Apple M3",
          cores: 8,
          memoryBytes: 17_179_869_184,
          os: "darwin",
          osVersion: "24.1.0",
        },
        createdAt: NOW,
        ...hour,
        subject,
        taskId: subject === "task" ? taskId : null,
        repoName,
      };
    }),
  );
}

async function answered(
  deviceId: string,
  answer: { memberId: string; shares: boolean },
): Promise<void> {
  await new LoadSharingRepository(db).save({
    deviceId,
    ...answer,
    updatedAt: NOW,
  });
}

const accounts = {
  organizationId: () => ORGANIZATION,
  directory: () =>
    Promise.resolve([
      { id: ALEX, name: "Alex Martin" },
      { id: SAM, name: "Sam Reyes" },
      { id: KIM, name: "Kim Osei" },
    ]),
  signedInDevices: (ids: string[]) =>
    Promise.resolve(new Set(ids.filter((id) => id !== SIGNED_OUT))),
} as unknown as AccountsService;

function read(
  props: Partial<GetLoadInsightsProps> = {},
): Promise<GetLoadInsightsResponseDto> {
  return new GetLoadInsightsQueryHandler(
    new ClockService(new FakeClockAdapter(NOW)),
    accounts,
    new LoadService(
      new LoadSharingRepository(db),
      new LoadFiguresRepository(db),
    ),
    new SyncService(
      {} as PokeGateway,
      {} as ChangeFeedLifecycle,
      new SharedContentRepository(db),
      accounts,
      {} as SyncEpochService,
    ),
  ).execute(
    new GetLoadInsightsQuery({
      period: "30d",
      repo: null,
      member: null,
      ...props,
    }),
  );
}

const ALEX_UNKNOWN = {
  memberId: ALEX,
  name: "Alex Martin",
  state: "unknown",
  lastHour: null,
};
const SAM_UNKNOWN = {
  memberId: SAM,
  name: "Sam Reyes",
  state: "unknown",
  lastHour: null,
};
const KIM_UNKNOWN = {
  memberId: KIM,
  name: "Kim Osei",
  state: "unknown",
  lastHour: null,
};
const FIGURES = { cpuMedian: 10, cpuPeak: 80, memoryPeak: 2_000 };

describe("GetLoadInsightsQueryHandler", () => {
  it("knows nothing of the members before any device answered", async () => {
    await expect(read()).resolves.toEqual({
      sharing: [ALEX_UNKNOWN, SAM_UNKNOWN, KIM_UNKNOWN],
      tasks: [],
      repos: [],
      byVersion: [],
      byCommit: [],
    });
  });

  it("says who shares, who does not and who has not answered, with the last hour received of each", async () => {
    await answered("device-alex", { memberId: ALEX, shares: true });
    await answered("device-sam", { memberId: SAM, shares: false });
    await answered("device-gone", { memberId: "member-gone", shares: true });
    await addHours(
      {},
      { hour: at("10T12") },
      {
        memberId: SAM,
        deviceId: "device-sam",
        hour: new Date("2025-01-02T08:00:00.000Z"),
      },
    );

    await expect(read({ period: "7d" })).resolves.toMatchObject({
      sharing: [
        { ...ALEX_UNKNOWN, state: "shares", lastHour: at("10T12") },
        {
          ...SAM_UNKNOWN,
          state: "does-not-share",
          lastHour: new Date("2025-01-02T08:00:00.000Z"),
        },
        KIM_UNKNOWN,
      ],
    });
    await expect(read({ member: SAM })).resolves.toMatchObject({
      sharing: [{ memberId: SAM, state: "does-not-share" }],
    });
  });

  it("counts a member as sharing when one of two connected devices shares", async () => {
    await answered("device-1", { memberId: ALEX, shares: false });
    await answered("device-2", { memberId: ALEX, shares: true });

    await expect(read({ member: ALEX })).resolves.toMatchObject({
      sharing: [{ state: "shares" }],
    });
  });

  it("ignores the answer of a device that signed out", async () => {
    await answered(SIGNED_OUT, { memberId: ALEX, shares: true });
    await expect(read({ member: ALEX })).resolves.toMatchObject({
      sharing: [{ state: "unknown" }],
    });

    await answered("device-2", { memberId: ALEX, shares: false });
    await expect(read({ member: ALEX })).resolves.toMatchObject({
      sharing: [{ state: "does-not-share" }],
    });
  });

  it("weighs each hour by its minutes for the median, and keeps the highest peaks", async () => {
    await addTask({ id: "task-1" });
    await addHours(
      { hour: at("10T09"), cpuMedian: 100, minutes: 20, cpuPeak: 700 },
      {
        hour: at("10T10"),
        cpuMedian: 30,
        minutes: 60,
        memoryPeak: 9_000_000_000,
      },
      { hour: at("10T11"), cpuMedian: 5, minutes: 30, cpuPeak: 6 },
    );

    await expect(read()).resolves.toMatchObject({
      tasks: [
        {
          taskId: "task-1",
          title: "Fix the login",
          repo: "shop",
          cpuMedian: 30,
          cpuPeak: 700,
          memoryPeak: 9_000_000_000,
        },
      ],
    });
  });

  it("puts the heaviest tasks first", async () => {
    await addTask({ id: "task-1" });
    await addTask({ id: "task-2" });
    await addTask({ id: "task-3" });
    await addTask({ id: "task-4" });
    await addHours(
      { taskId: "task-1", cpuMedian: 20 },
      { taskId: "task-4", cpuMedian: 30 },
      { taskId: "task-3", cpuMedian: 30 },
      { taskId: "task-2", cpuMedian: 30, cpuPeak: 90 },
    );

    const { tasks } = await read();

    expect(tasks.map((task) => task.taskId)).toEqual([
      "task-2",
      "task-3",
      "task-4",
      "task-1",
    ]);
  });

  it("shows only the tasks and the repos of the organization, nothing their hours carry, and never a repo hour an older desktop sent", async () => {
    await addTask({ id: "task-1" });
    await addTask({
      id: "task-2",
      repoName: "diary",
      visibility: "private",
    });
    await addHours(
      {},
      { subject: "repo", cpuPeak: 999, versions: ["0.7.0"] },
      { taskId: "task-2", repoName: "diary", commits: ["secret"] },
      { subject: "repo", repoName: "diary", versions: ["0.9.0"] },
      { taskId: "unknown", commits: ["unknown"] },
      { subject: "app", repoName: "shop", versions: ["0.8.0"] },
    );

    await expect(read({ member: ALEX })).resolves.toEqual({
      sharing: [{ ...ALEX_UNKNOWN, lastHour: at("10T11") }],
      tasks: [
        { taskId: "task-1", title: "Fix the login", repo: "shop", ...FIGURES },
      ],
      repos: [{ repo: "shop", ...FIGURES }],
      byVersion: [{ version: "0.5.0", hours: 1, ...FIGURES }],
      byCommit: [
        { commit: "abc123", hours: 1, ...FIGURES, lastSeenAt: at("10T11") },
      ],
    });
  });

  it("adds up the organization's tasks of a repo hour by hour on each device, a repo's peak being the sum of its tasks' peaks", async () => {
    await addTask({ id: "task-1" });
    await addTask({ id: "task-2" });
    await addTask({ id: "task-3", visibility: "private" });
    await addHours(
      { taskId: "task-1", cpuMedian: 10, cpuPeak: 80, memoryPeak: 2_000 },
      { taskId: "task-2", cpuMedian: 5, cpuPeak: 30, memoryPeak: 500 },
      { taskId: "task-3", cpuMedian: 100, cpuPeak: 900, memoryPeak: 9_000 },
      {
        taskId: "task-1",
        hour: at("10T12"),
        minutes: 30,
        cpuMedian: 1,
        cpuPeak: 2,
        memoryPeak: 100,
      },
      {
        taskId: "task-2",
        memberId: SAM,
        deviceId: "device-sam",
        cpuMedian: 50,
        cpuPeak: 60,
        memoryPeak: 100,
      },
    );

    await expect(read()).resolves.toMatchObject({
      repos: [{ repo: "shop", cpuMedian: 15, cpuPeak: 110, memoryPeak: 2_500 }],
      byVersion: [
        {
          version: "0.5.0",
          hours: 3,
          cpuMedian: 15,
          cpuPeak: 110,
          memoryPeak: 2_500,
        },
      ],
    });
  });

  it("counts the whole of a task or repo, never one of its parts", async () => {
    await addTask({ id: "task-1" });
    await addHours({}, { part: "script", cpuPeak: 400 });

    await expect(read()).resolves.toMatchObject({
      tasks: [FIGURES],
      byCommit: [{ hours: 1 }],
    });
  });

  it("counts an hour once for each version and each commit it carries, the last seen first", async () => {
    await addTask({ id: "task-1" });
    await addHours(
      {
        hour: at("08T09"),
        commits: ["old", "both"],
        versions: ["0.4.0", "0.5.0"],
      },
      { hour: at("09T09"), commits: ["both", "new"], versions: ["0.5.0"] },
    );

    await expect(read()).resolves.toMatchObject({
      byVersion: [
        { version: "0.5.0", hours: 2 },
        { version: "0.4.0", hours: 1 },
      ],
      byCommit: [
        { commit: "both", hours: 2, lastSeenAt: at("09T09") },
        { commit: "new", hours: 1, lastSeenAt: at("09T09") },
        { commit: "old", hours: 1, lastSeenAt: at("08T09") },
      ],
    });
  });

  it("shows 50 tasks and 50 commits at most", async () => {
    const ids = Array.from(
      { length: 51 },
      (_, index) => `task-${String(index)}`,
    );
    for (const id of ids) {
      await addTask({ id });
    }
    await addHours(
      ...ids.map((id) => ({ taskId: id, commits: [`commit of ${id}`] })),
    );

    const { tasks, byCommit } = await read();

    expect(tasks).toHaveLength(50);
    expect(byCommit).toHaveLength(50);
  });

  it("keeps only the period, the repo and the member asked for", async () => {
    await addTask({ id: "task-1" });
    await addTask({ id: "task-2", repoName: "billing" });
    await addHours(
      { hour: at("04T00") },
      { hour: new Date("2026-12-03T23:00:00.000Z"), cpuPeak: 999 },
      {
        taskId: "task-2",
        repoName: "billing",
        memberId: SAM,
        deviceId: "device-sam",
      },
    );

    await expect(read({ period: "7d", repo: "shop" })).resolves.toMatchObject({
      tasks: [{ taskId: "task-1", cpuPeak: 80 }],
      repos: [{ repo: "shop" }],
      byVersion: [{ hours: 1 }],
      byCommit: [{ hours: 1 }],
    });
    await expect(read({ member: SAM })).resolves.toMatchObject({
      tasks: [{ taskId: "task-2" }],
      repos: [{ repo: "billing" }],
    });
  });
});
