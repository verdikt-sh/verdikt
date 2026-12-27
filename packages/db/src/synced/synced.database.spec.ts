import { SQLITE_COLUMNS } from "@repo/db/sqlite/sqlite.database";
import { SYNCED_COLUMNS } from "@repo/db/synced/synced.database";
import { describe, expect, it } from "vitest";

describe("SyncedDatabase", () => {
  it("leaves the accounts of the device and their choices out of what reaches the server", () => {
    for (const table of [
      "agent_account",
      "space_account",
      "session_account_choice",
    ]) {
      expect(Object.keys(SYNCED_COLUMNS)).not.toContain(table);
      expect(Object.keys(SQLITE_COLUMNS)).toContain(table);
    }
  });
});
