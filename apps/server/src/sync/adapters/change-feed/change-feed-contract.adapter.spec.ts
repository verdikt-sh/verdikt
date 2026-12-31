import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { notifyReached, SYNC_CHANNEL } from "~/libs/postgres/sync-sequence";

import type {
  ChangeFeedLifecycle,
  ChangeFeedPort,
  ReachedChange,
} from "./change-feed.port";
import { InMemoryChangeFeedAdapter } from "./in-memory-change-feed.adapter";
import {
  CHANGE_FEED_APPLICATION_NAME,
  PostgresChangeFeedAdapter,
  type PostgresChangeFeedOptions,
} from "./postgres-change-feed.adapter";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";

const WAIT_MS = 10_000;

const FROZEN_CONNECTION_HEARTBEAT_MS = 50;

type Feed = ChangeFeedPort & ChangeFeedLifecycle;

interface FeedUnderTest {
  feed: Feed;
  announce: (reached: ReachedChange) => Promise<void>;
}

class Heard {
  public readonly changes: ReachedChange[] = [];

  public constructor(feed: ChangeFeedPort) {
    feed.onReached((reached) => {
      this.changes.push(reached);
    });
  }

  public async until(
    found: (changes: ReachedChange[]) => boolean,
  ): Promise<void> {
    const deadline = Date.now() + WAIT_MS;
    while (!found(this.changes)) {
      if (Date.now() > deadline) {
        throw new Error(
          `the feed heard only ${JSON.stringify(this.changes)} in time`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  public seqs(): number[] {
    return this.changes.map((change) => change.seq);
  }
}

let container: StartedPostgreSqlContainer;
let db: Kysely<unknown>;
const opened: Feed[] = [];

beforeAll(async () => {
  container = await startPostgres();
  db = new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: container.getConnectionUri() }),
    }),
  });
  await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((feed) => feed.stop()));
  await sql`delete from sync_counter`.execute(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

function notify(payload: string): Promise<unknown> {
  return sql`select pg_notify(${SYNC_CHANNEL}, ${payload})`.execute(db);
}

async function listenerPid(): Promise<string> {
  const { rows } = await sql<{ pid: number }>`
    select pid from pg_stat_activity
    where application_name = ${CHANGE_FEED_APPLICATION_NAME}
  `.execute(db);
  if (rows.length !== 1 || rows[0] === undefined) {
    throw new Error(`expected one listener, found ${String(rows.length)}`);
  }
  return String(rows[0].pid);
}

async function signal(pid: string, name: "STOP" | "CONT"): Promise<void> {
  const { exitCode, output } = await container.exec(["kill", `-${name}`, pid]);
  if (exitCode !== 0) {
    throw new Error(`kill -${name} ${pid} failed: ${output}`);
  }
}

async function reach(seq: number): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await sql`
      insert into sync_counter (org_id, sync_seq) values (${ORGANIZATION}, ${seq})
      on conflict (org_id) do update set sync_seq = excluded.sync_seq
    `.execute(trx);
    await notifyReached(trx, { organizationId: ORGANIZATION, seq });
  });
}

function postgresFeed(
  options: Pick<PostgresChangeFeedOptions, "heartbeatIntervalMs"> = {},
): {
  feed: PostgresChangeFeedAdapter;
  logger: FakeLoggerAdapter;
} {
  const logger = new FakeLoggerAdapter();
  const feed = new PostgresChangeFeedAdapter(
    {
      connectionString: container.getConnectionUri(),
      reconnectDelayMs: 20,
      ...options,
    },
    logger,
  );
  opened.push(feed);
  return { feed, logger };
}

function inMemoryFeed(): FeedUnderTest {
  const feed = new InMemoryChangeFeedAdapter();
  opened.push(feed);
  return {
    feed,
    announce: (reached) => {
      feed.emit(reached);
      return Promise.resolve();
    },
  };
}

function postgresFeedUnderTest(): FeedUnderTest {
  const { feed } = postgresFeed();
  return {
    feed,
    announce: async (reached) => {
      await notify(JSON.stringify(reached));
    },
  };
}

async function listeners(): Promise<number> {
  const { rows } = await sql<{ count: string }>`
    select count(*) from pg_stat_activity
    where application_name = ${CHANGE_FEED_APPLICATION_NAME}
  `.execute(db);
  return Number(rows[0]?.count);
}

async function listenersOnceSettledAt(count: number): Promise<number> {
  const deadline = Date.now() + WAIT_MS;
  let seen = await listeners();
  while (seen !== count && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    seen = await listeners();
  }
  return seen;
}

async function cutListener(): Promise<void> {
  await sql`
    select pg_terminate_backend(pid) from pg_stat_activity
    where application_name = ${CHANGE_FEED_APPLICATION_NAME}
  `.execute(db);
}

async function catchUpWaitingOnLock(): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const { rows } = await sql<{ count: string }>`
      select count(*) from pg_stat_activity
      where application_name = ${CHANGE_FEED_APPLICATION_NAME}
        and wait_event_type = 'Lock'
    `.execute(db);
    if (Number(rows[0]?.count) > 0) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error("the catch-up never waited on the counter");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe.each([
  { name: "InMemoryChangeFeedAdapter", create: inMemoryFeed },
  { name: "PostgresChangeFeedAdapter", create: postgresFeedUnderTest },
])("$name", ({ create }) => {
  it("tells its listeners each change reached once it is started", async () => {
    const { feed, announce } = create();
    const heard = new Heard(feed);
    await feed.start();

    await announce({ organizationId: ORGANIZATION, seq: 3 });
    await announce({ organizationId: ORGANIZATION, seq: 4 });

    await heard.until((changes) => changes.length === 2);
    expect(heard.changes).toEqual([
      { organizationId: ORGANIZATION, seq: 3 },
      { organizationId: ORGANIZATION, seq: 4 },
    ]);
  });

  it("tells nothing reached before it starts or after it stops", async () => {
    const { feed, announce } = create();
    const heard = new Heard(feed);

    await announce({ organizationId: ORGANIZATION, seq: 1 });
    await feed.start();
    await feed.start();
    await feed.stop();
    await announce({ organizationId: ORGANIZATION, seq: 2 });
    await feed.start();
    await announce({ organizationId: ORGANIZATION, seq: 3 });

    await heard.until((changes) => changes.length >= 1);
    expect(heard.seqs()).toEqual([3]);
  });
});

describe("PostgresChangeFeedAdapter against Postgres", () => {
  it("catches up on a change it missed while its connection was cut, by reading the counter", async () => {
    const { feed, logger } = postgresFeed();
    const heard = new Heard(feed);
    await feed.start();

    await cutListener();
    await sql`insert into sync_counter (org_id, sync_seq) values (${ORGANIZATION}, 9)`.execute(
      db,
    );
    await notify(JSON.stringify({ organizationId: ORGANIZATION, seq: 9 }));

    await heard.until((changes) => changes.some((change) => change.seq === 9));
    expect(logger.messages("warn")).toContain(
      "the change feed lost its database connection",
    );
    await notify(JSON.stringify({ organizationId: ORGANIZATION, seq: 10 }));
    await heard.until((changes) => changes.some((change) => change.seq === 10));
  });

  it("drops a connection whose backend froze, listens again and catches up", async () => {
    const { feed, logger } = postgresFeed({
      heartbeatIntervalMs: FROZEN_CONNECTION_HEARTBEAT_MS,
    });
    const heard = new Heard(feed);
    await feed.start();
    const frozen = await listenerPid();

    await signal(frozen, "STOP");
    try {
      await reach(11);

      await heard.until((changes) =>
        changes.some((change) => change.seq === 11),
      );
      expect(logger.messages("warn")).toContain(
        "the change feed lost its database connection",
      );
      await reach(12);
      await heard.until((changes) =>
        changes.some((change) => change.seq === 12),
      );
    } finally {
      await signal(frozen, "CONT");
    }
    expect(await listenersOnceSettledAt(1)).toBe(1);
  });

  it("tries again when the catch-up fails, until it succeeds", async () => {
    const { feed, logger } = postgresFeed();
    const heard = new Heard(feed);
    await feed.start();
    await sql`insert into sync_counter (org_id, sync_seq) values (${ORGANIZATION}, 5)`.execute(
      db,
    );
    await sql`alter table sync_counter rename to sync_counter_away`.execute(db);

    try {
      await cutListener();
      const deadline = Date.now() + WAIT_MS;
      while (
        !logger.messages("warn").includes("the change feed could not reconnect")
      ) {
        if (Date.now() > deadline) {
          throw new Error("the feed never tried to reconnect");
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } finally {
      await sql`alter table sync_counter_away rename to sync_counter`.execute(
        db,
      );
    }

    await heard.until((changes) => changes.some((change) => change.seq === 5));
    expect(heard.changes).toContainEqual({
      organizationId: ORGANIZATION,
      seq: 5,
    });
  });

  it("keeps a single connection when its connection drops during the catch-up", async () => {
    const { feed } = postgresFeed();
    const heard = new Heard(feed);
    await feed.start();
    await sql`insert into sync_counter (org_id, sync_seq) values (${ORGANIZATION}, 7)`.execute(
      db,
    );

    await db.transaction().execute(async (trx) => {
      await sql`lock table sync_counter in access exclusive mode`.execute(trx);
      await cutListener();
      await catchUpWaitingOnLock();
      await cutListener();
      await catchUpWaitingOnLock();
      await new Promise((resolve) => setTimeout(resolve, 200));
    });

    await heard.until((changes) => changes.some((change) => change.seq === 7));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await listeners()).toBe(1);
    await notify(JSON.stringify({ organizationId: ORGANIZATION, seq: 8 }));
    await heard.until((changes) => changes.some((change) => change.seq === 8));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(heard.seqs().filter((seq) => seq === 8)).toEqual([8]);
  });

  it("ignores a notification it cannot read, and says so", async () => {
    const { feed, logger } = postgresFeed();
    const heard = new Heard(feed);
    await feed.start();

    await notify("not json");
    await notify(JSON.stringify({ organizationId: ORGANIZATION }));
    await notify(JSON.stringify({ organizationId: ORGANIZATION, seq: 2 }));

    await heard.until((changes) => changes.length === 1);
    expect(heard.seqs()).toEqual([2]);
    expect(
      logger
        .messages("warn")
        .filter(
          (message) =>
            message === "the change feed ignored an unreadable notification",
        ),
    ).toHaveLength(2);
  });

  it("refuses to start while it cannot reach the database, and can be started again", async () => {
    const feed = new PostgresChangeFeedAdapter(
      { connectionString: "postgres://nobody:nothing@127.0.0.1:1/none" },
      new FakeLoggerAdapter(),
    );

    await expect(feed.start()).rejects.toThrow(/ECONNREFUSED/u);
    await expect(feed.start()).rejects.toThrow(/ECONNREFUSED/u);
  });

  it("leaves no connection behind when it stops while it starts, or once stopped", async () => {
    const { feed } = postgresFeed();

    const starting = feed.start();
    await feed.stop();
    await starting;
    expect(await listenersOnceSettledAt(0)).toBe(0);

    await feed.start();
    expect(await listenersOnceSettledAt(1)).toBe(1);
    await feed.stop();
    expect(await listenersOnceSettledAt(0)).toBe(0);
  });
});
