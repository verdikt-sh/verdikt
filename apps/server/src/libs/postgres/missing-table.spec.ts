import { describe, expect, it } from "vitest";

import { MissingTableException } from "~/libs/database/missing-table.exception";
import { namingMissingTable } from "~/libs/postgres/missing-table";

function refusedWith(code: string): Error {
  return Object.assign(new Error("refused by Postgres"), { code });
}

describe("namingMissingTable", () => {
  it("gives back what the read found", async () => {
    await expect(namingMissingTable(Promise.resolve("kept"))).resolves.toBe(
      "kept",
    );
  });

  it("names a table the migrations have not created yet", async () => {
    const undefinedTable = refusedWith("42P01");

    const read = namingMissingTable(Promise.reject(undefinedTable));

    await expect(read).rejects.toBeInstanceOf(MissingTableException);
    await expect(read).rejects.toHaveProperty("cause", undefinedTable);
  });

  it("leaves any other failure as it is", async () => {
    const connectionLost = refusedWith("08006");

    await expect(
      namingMissingTable(Promise.reject(connectionLost)),
    ).rejects.toBe(connectionLost);
  });
});
