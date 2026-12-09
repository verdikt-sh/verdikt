import { describe, expect, it } from "vitest";

import { connectServerInputSchema } from "./server.contract.js";

const CONNECT = {
  server: "verdikt.northwind.dev",
  email: "alex@northwind.dev",
  password: "correct-horse",
};

describe("connectServerInputSchema", () => {
  it("takes an email pasted with spaces around it, without the spaces", () => {
    expect(
      connectServerInputSchema.parse({
        ...CONNECT,
        email: " alex@northwind.dev ",
      }),
    ).toEqual(CONNECT);
  });

  it.each(["", "alex", "alex@northwind"])("refuses the email %j", (email) => {
    expect(
      connectServerInputSchema.safeParse({ ...CONNECT, email }).success,
    ).toBe(false);
  });
});
