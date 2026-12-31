import type { NestExpressApplication } from "@nestjs/platform-express";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { AccountsFixtures } from "./accounts-fixtures";
import { openServer } from "./in-process-server";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";

const SLOW_LANE = 3;

const INSIGHTS_TABLES =
  "skill_use, flow_step_start, friction, conversation_copy, comment, comment_thread";

const PAGES = [
  "overview",
  "comments",
  "conversations",
  "skills",
  "load",
  "frictions",
] as const;

const WAITING = { timeout: 10_000, interval: 20 };

describe("the connections the insights hold", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let logger: LoggingService;
  let owner: ServerClient;
  let ownerToken: string;
  let database: Client;
  let watcher: Client;

  async function stuck(): Promise<number[]> {
    const { rows } = await watcher.query<{ pid: number }>(
      "select pid from pg_stat_activity where wait_event_type = 'Lock' and backend_type = 'client backend'",
    );
    return rows.map(({ pid }) => pid);
  }

  async function blockInsights(): Promise<void> {
    await database.query("begin");
    await database.query(
      `lock table ${INSIGHTS_TABLES} in access exclusive mode`,
    );
  }

  function openPage(signal: AbortSignal | null = null): Promise<Response> {
    return fetch(`${baseUrl}/api/v1/insights/overview?period=30d`, {
      headers: { authorization: `Bearer ${ownerToken}` },
      signal,
    });
  }

  function answersEveryPage(): Promise<unknown[]> {
    return Promise.all([
      owner.insights.filters(),
      ...PAGES.map((page) => owner.insights[page]({ period: "30d" })),
    ]);
  }

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    const opened = await openServer();
    await opened.startUp();
    ({ app, baseUrl, logger } = opened);
    const { sessionToken } = await new AccountsFixtures(
      container.getConnectionUri(),
    ).signUpOwner(serverClient(baseUrl));
    ownerToken = sessionToken;
    owner = serverClient(baseUrl, sessionToken);
  });

  beforeEach(async () => {
    database = new Client({ connectionString: container.getConnectionUri() });
    await database.connect();
    watcher = new Client({ connectionString: container.getConnectionUri() });
    await watcher.connect();
  });

  afterEach(async () => {
    await database.end();
    await watcher.end();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("are few, so that the other members never wait for the pages being read", async () => {
    await blockInsights();
    const pages = Array.from({ length: 5 }, () => openPage());

    await vi.waitFor(async () => {
      expect(await stuck()).toHaveLength(SLOW_LANE);
    }, WAITING);
    await Promise.all(Array.from({ length: 20 }, () => owner.account.me()));
    expect(await stuck()).toHaveLength(SLOW_LANE);

    await database.query("rollback");
    const answers = await Promise.all(pages);
    expect(answers.map(({ status }) => status)).toEqual(pages.map(() => 200));
  });

  it("are asked no more once the readers left, and serve the next page", async () => {
    const errors = vi.spyOn(logger, "error");
    await blockInsights();
    const reader = new AbortController();
    const pages = Array.from({ length: 5 }, () => openPage(reader.signal));
    const left = Promise.allSettled(pages);
    await vi.waitFor(async () => {
      expect(await stuck()).toHaveLength(SLOW_LANE);
    }, WAITING);

    reader.abort();
    await left;
    await owner.account.me();
    const abandoned = await stuck();
    await watcher.query(
      "select pg_cancel_backend(pid) from unnest($1::int[]) pid",
      [abandoned],
    );

    await vi.waitFor(async () => {
      expect(await stuck()).toEqual([]);
    }, WAITING);
    await database.query("rollback");
    await expect(answersEveryPage()).resolves.toHaveLength(PAGES.length + 1);
    expect(errors).not.toHaveBeenCalled();
  });

  it("come back when the database cuts them in the middle of a page", async () => {
    await blockInsights();
    const page = openPage();
    await vi.waitFor(async () => {
      expect(await stuck()).toHaveLength(SLOW_LANE);
    }, WAITING);

    await watcher.query(
      "select pg_terminate_backend(pid) from unnest($1::int[]) pid",
      [await stuck()],
    );
    await database.query("rollback");

    expect((await page).status).toBe(500);
    await expect(answersEveryPage()).resolves.toHaveLength(PAGES.length + 1);
  });

  it("are never held by a page that waits for another one", async () => {
    const { DatabaseService } =
      await import("@repo/core/modules/database/database.service");
    const service = app.get(DatabaseService);
    const held = Promise.withResolvers<undefined>();
    const holders = Array.from({ length: SLOW_LANE - 1 }, () =>
      service.inSlowLane(null, () =>
        service
          .forTables()
          .connection()
          .execute(() => held.promise),
      ),
    );

    await expect(answersEveryPage()).resolves.toHaveLength(PAGES.length + 1);

    held.resolve(undefined);
    await Promise.all(holders);
  });
});
