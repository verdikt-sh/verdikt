import { ArgumentNotProvidedException } from "@repo/core/libs/exceptions/exception";
import { ClaudeAccountAggregate } from "@repo/core/modules/claude-account/domain/claude-account/claude-account.aggregate";
import { describe, expect, it } from "vitest";

const ID = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const ADDED = new Date("2026-12-16T10:00:00.000Z");
const LATER = new Date("2026-12-16T11:00:00.000Z");

describe("ClaudeAccountAggregate", () => {
  it("adds a Claude account under the name the user gives, trimmed, not yet signed in", () => {
    const account = ClaudeAccountAggregate.add({
      id: ID,
      name: "  Work  ",
      at: ADDED,
    });

    expect({
      id: account.id,
      name: account.name,
      email: account.email,
      plan: account.plan,
      addedAt: account.addedAt,
    }).toStrictEqual({
      id: ID,
      name: "Work",
      email: null,
      plan: null,
      addedAt: ADDED,
    });
  });

  it("refuses a blank name when added", () => {
    expect(() =>
      ClaudeAccountAggregate.add({ id: ID, name: "   ", at: ADDED }),
    ).toThrow(ArgumentNotProvidedException);
  });

  it("takes a new name and keeps when it was added", () => {
    const account = ClaudeAccountAggregate.add({
      id: ID,
      name: "Work",
      at: ADDED,
    });

    account.rename(" Personal ", LATER);

    expect([account.name, account.addedAt, account.updatedAt]).toStrictEqual([
      "Personal",
      ADDED,
      LATER,
    ]);
  });

  it("refuses a blank new name and keeps the old one", () => {
    const account = ClaudeAccountAggregate.add({
      id: ID,
      name: "Work",
      at: ADDED,
    });

    expect(() => account.rename("", LATER)).toThrow(
      ArgumentNotProvidedException,
    );
    expect(account.name).toBe("Work");
  });
});
