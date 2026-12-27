import Database from "better-sqlite3";
import { vi } from "vitest";

export async function queriesMade(
  work: () => Promise<unknown>,
): Promise<string[]> {
  const prepared = vi.spyOn(Database.prototype, "prepare");
  try {
    await work();
    return prepared.mock.calls.map(([text]) => text);
  } finally {
    prepared.mockRestore();
  }
}

export async function queriesOn(
  tables: string | readonly string[],
  work: () => Promise<unknown>,
): Promise<string[]> {
  const queries = await queriesMade(work);
  return queries.filter((text) =>
    [tables].flat().some((table) => text.includes(`"${table}"`)),
  );
}
