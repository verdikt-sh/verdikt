import { SQLITE_COLUMNS } from "@repo/db/sqlite/sqlite.database";
import { SYNCED_COLUMNS } from "@repo/db/synced/synced.database";
import { describe, expect, it } from "vitest";

describe("SyncedDatabase", () => {
  it("leaves the Claude accounts of the device out of what reaches the server", () => {
    expect(Object.keys(SYNCED_COLUMNS)).not.toContain("claude_account");
    expect(Object.keys(SQLITE_COLUMNS)).toContain("claude_account");
  });
});
