import { setTimeout as delay } from "node:timers/promises";

import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import { Client } from "pg";

const POSTGRES_IMAGE = "postgres:18-alpine";

const CONNECTIONS_CLOSE_WITHIN_MS = 5_000;

const CONNECTIONS_READ_EVERY_MS = 10;

const OPEN_CONNECTIONS =
  "select 1 from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid()";

async function connectionsClosed(connectionString: string): Promise<void> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const deadline = Date.now() + CONNECTIONS_CLOSE_WITHIN_MS;
    while (
      (await client.query(OPEN_CONNECTIONS)).rows.length > 0 &&
      Date.now() < deadline
    ) {
      await delay(CONNECTIONS_READ_EVERY_MS);
    }
  } finally {
    await client.end();
  }
}

function stoppedOnceUnused(
  container: StartedPostgreSqlContainer,
): StartedPostgreSqlContainer {
  const stop = container.stop.bind(container);
  container.stop = async (options) => {
    await connectionsClosed(container.getConnectionUri());
    return stop(options);
  };
  return container;
}

export async function startPostgres(): Promise<StartedPostgreSqlContainer> {
  try {
    return stoppedOnceUnused(
      await new PostgreSqlContainer(POSTGRES_IMAGE).start(),
    );
  } catch (error) {
    throw new Error(
      "The Postgres tests start a container through Testcontainers, so they need a running Docker daemon, such as Docker Desktop, Colima or OrbStack. The test environment finds the Docker Desktop and Colima sockets on its own; for another runtime, export DOCKER_HOST and, when the daemon runs in a VM, TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock.",
      { cause: error },
    );
  }
}
