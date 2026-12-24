import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { Client } from "pg";
import { expect, it, vi } from "vitest";

it("stops only once the connections still closing are gone", async () => {
  const container = await startPostgres();
  const client = new Client({ connectionString: container.getConnectionUri() });
  const cut = vi.fn<(error: Error) => void>();
  client.on("error", cut);
  await client.connect();

  const stopped = container.stop();
  await client.query("select pg_sleep(1)");
  await client.end();
  await stopped;

  expect(cut).not.toHaveBeenCalled();
});
