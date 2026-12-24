import Database from "better-sqlite3";
import { vi } from "vitest";

export async function queriesOn(
  tables: string | readonly string[],
  work: () => Promise<unknown>,
): Promise<string[]> {
  const prepared = vi.spyOn(Database.prototype, "prepare");
  try {
    await work();
    return prepared.mock.calls
      .map(([text]) => text)
      .filter((text) =>
        [tables].flat().some((table) => text.includes(`"${table}"`)),
      );
  } finally {
    prepared.mockRestore();
  }
}
