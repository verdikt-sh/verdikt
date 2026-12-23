import { MemberDirectoryAggregate } from "@repo/core/modules/server/domain/member-directory/member-directory.aggregate";
import { describe, expect, it } from "vitest";

const OPENED = new Date("2026-11-20T09:00:00.000Z");
const REFRESHED = new Date("2026-11-21T09:00:00.000Z");
const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";

describe("MemberDirectoryAggregate", () => {
  it("knows no one before the first refresh", () => {
    const directory = MemberDirectoryAggregate.empty(ORG, OPENED);

    expect(directory.orgId).toBe(ORG);
    expect(directory.knows("ada")).toBe(false);
    expect(directory.nameOf("ada")).toBeNull();
    expect(directory.members).toEqual([]);
    expect(directory.names.size).toBe(0);
  });

  it("lists the members a refresh returned, under their latest name", () => {
    const directory = MemberDirectoryAggregate.empty(ORG, OPENED);

    directory.refreshed([{ id: "ada", name: "Ada" }], OPENED);
    directory.refreshed(
      [
        { id: "ada", name: "Ada Lovelace" },
        { id: "alan", name: "Alan" },
      ],
      REFRESHED,
    );

    expect(directory.members).toEqual([
      { id: "ada", name: "Ada Lovelace" },
      { id: "alan", name: "Alan" },
    ]);
    expect(directory.nameOf("ada")).toBe("Ada Lovelace");
    expect(directory.updatedAt).toEqual(REFRESHED);
  });

  it("says whether a refresh changed the directory", () => {
    const directory = MemberDirectoryAggregate.empty(ORG, OPENED);

    expect(directory.refreshed([{ id: "ada", name: "Ada" }], OPENED)).toBe(
      true,
    );
    expect(directory.refreshed([{ id: "ada", name: "Ada" }], REFRESHED)).toBe(
      false,
    );
    expect(
      directory.refreshed([{ id: "ada", name: "Ada Lovelace" }], REFRESHED),
    ).toBe(true);
    expect(directory.refreshed([], REFRESHED)).toBe(true);
  });

  it("sees no change when a refresh gives the same members in another order", () => {
    const directory = MemberDirectoryAggregate.empty(ORG, OPENED);
    const ada = { id: "ada", name: "Zoe" };
    const alan = { id: "alan", name: "Ada" };
    directory.refreshed([ada, alan], OPENED);

    expect(directory.refreshed([alan, ada], REFRESHED)).toBe(false);
  });

  it("keeps the name of a member the last refresh no longer returned, out of the listed members", () => {
    const directory = MemberDirectoryAggregate.empty(ORG, OPENED);
    directory.refreshed(
      [
        { id: "ada", name: "Ada" },
        { id: "alan", name: "Alan" },
      ],
      OPENED,
    );

    directory.refreshed([{ id: "alan", name: "Alan" }], REFRESHED);

    expect(directory.members).toEqual([{ id: "alan", name: "Alan" }]);
    expect(directory.knows("ada")).toBe(true);
    expect(directory.nameOf("ada")).toBe("Ada");
    expect(directory.names).toEqual(
      new Map([
        ["alan", "Alan"],
        ["ada", "Ada"],
      ]),
    );
    expect(directory.entries).toContainEqual({
      id: "ada",
      name: "Ada",
      listed: false,
      email: null,
    });
  });

  it("keeps the email of the member of the session, and of every member it already knew", () => {
    const directory = MemberDirectoryAggregate.empty(ORG, OPENED);
    directory.refreshed([{ id: "ada", name: "Ada" }], OPENED);
    directory.rememberEmail({ id: "ada", email: "ada@northwind.dev" });

    directory.refreshed(
      [
        { id: "ada", name: "Ada Lovelace" },
        { id: "alan", name: "Alan" },
      ],
      REFRESHED,
    );
    directory.rememberEmail({ id: "alan", email: "alan@northwind.dev" });

    expect(directory.memberOf("ada")).toEqual({
      name: "Ada Lovelace",
      email: "ada@northwind.dev",
    });
    expect(directory.memberOf("alan")).toEqual({
      name: "Alan",
      email: "alan@northwind.dev",
    });
  });

  it("keeps the email of a member the last refresh no longer returned", () => {
    const directory = MemberDirectoryAggregate.empty(ORG, OPENED);
    directory.refreshed([{ id: "ada", name: "Ada" }], OPENED);
    directory.rememberEmail({ id: "ada", email: "ada@northwind.dev" });

    directory.refreshed([], REFRESHED);

    expect(directory.memberOf("ada")).toEqual({
      name: "Ada",
      email: "ada@northwind.dev",
    });
  });

  it("knows no email of a member it has not heard from, and nothing of a member it does not know", () => {
    const directory = MemberDirectoryAggregate.empty(ORG, OPENED);
    directory.refreshed([{ id: "ada", name: "Ada" }], OPENED);

    directory.rememberEmail({ id: "alan", email: "alan@northwind.dev" });

    expect(directory.memberOf("ada")).toEqual({ name: "Ada", email: null });
    expect(directory.memberOf("alan")).toBeNull();
  });
});
