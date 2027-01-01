import type { ItemWithPins } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import {
  ItemListingDomainService,
  type ItemOrder,
} from "@repo/core/modules/device-storage/domain/services/item-listing/item-listing.domain-service";
import { describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";

const ALL: ItemOrder = {
  kinds: [],
  scope: "default",
  where: null,
  search: "",
  searchKinds: [],
  sort: "size",
  groupBy: "none",
};

function item(changes: Partial<ItemWithPins>): ItemWithPins {
  return {
    kind: "worktrees",
    id: "a",
    name: "login",
    bytes: 10,
    taskId: "t1",
    taskTitle: "Fix the login",
    person: null,
    repository: "billing",
    organisationId: ORG,
    isPersonal: false,
    archivedAt: null,
    lastOpenedAt: null,
    where: "device",
    comesBack: "no",
    writtenAt: null,
    isWaiting: false,
    isHeldOpen: false,
    isKept: false,
    pins: [],
    lastUsedAt: 30,
    leavesAt: null,
    ...changes,
  };
}

const LOGIN = item({});
const REPORT = item({
  id: "b",
  name: "report",
  bytes: 30,
  taskId: "t2",
  taskTitle: "Write the report",
  repository: "api",
  lastUsedAt: 20,
});
const MINE = item({
  id: "c",
  name: "notes",
  bytes: 25,
  taskId: null,
  taskTitle: null,
  organisationId: null,
  isPersonal: true,
  where: "both",
  lastUsedAt: 10,
});

const BACKUP = item({
  kind: "backups",
  id: "d",
  name: "backup",
  organisationId: null,
  isPersonal: false,
});

const listing = new ItemListingDomainService();

function names(order: Partial<ItemOrder>): string[] {
  return listing
    .listed([LOGIN, REPORT, MINE], { ...ALL, ...order })
    .items.map(({ name }) => name);
}

function namesUnder(scope: string): string[] {
  return listing
    .listed([MINE, BACKUP], { ...ALL, scope })
    .items.map(({ name }) => name);
}

describe("ItemListingDomainService", () => {
  it("lists the largest first, with what they weigh in all", () => {
    expect(names({})).toEqual(["report", "notes", "login"]);
    expect(listing.listed([LOGIN, REPORT], ALL).total).toEqual({
      bytes: 40,
      count: 2,
    });
  });

  it("keeps what belongs to the whole app out of every scope but the default", () => {
    expect(["default", "personal", ORG].map(namesUnder)).toEqual([
      ["notes", "backup"],
      ["notes"],
      [],
    ]);
  });

  it.each([
    { order: { scope: ORG }, found: ["report", "login"] },
    { order: { scope: "personal" }, found: ["notes"] },
    { order: { where: "both" }, found: ["notes"] },
    { order: { where: "here" }, found: ["report", "notes", "login"] },
    {
      order: { search: "report", searchKinds: ["worktrees"] },
      found: ["report", "notes", "login"],
    },
    { order: { search: " THE REPORT" }, found: ["report"] },
    { order: { sort: "used" }, found: ["notes", "report", "login"] },
    { order: { search: "billing", sort: "name" }, found: ["login", "notes"] },
  ] satisfies { order: Partial<ItemOrder>; found: string[] }[])(
    "keeps the items of $order",
    ({ order, found }) => {
      expect(names(order)).toEqual(found);
    },
  );

  it("leaves what is only on the server out of what is here", () => {
    const moved = item({ id: "e", name: "moved", where: "server" });

    expect(
      listing
        .listed([LOGIN, MINE, moved], { ...ALL, where: "here" })
        .items.map(({ name }) => name),
    ).toEqual(["notes", "login"]);
  });

  it("groups by organization, Personal tasks and the app apart", () => {
    const { groups } = listing.listed([LOGIN, REPORT, MINE, BACKUP], {
      ...ALL,
      groupBy: "organisation",
    });

    expect(groups.map(({ key, name }) => [key, name])).toEqual([
      [ORG, null],
      ["personal", null],
      ["", null],
    ]);
  });

  it("groups by person what is the user's own apart from a member without a name", () => {
    const { groups } = listing.listed(
      [
        LOGIN,
        BACKUP,
        item({ kind: "member-documents", id: "e", person: "Lea" }),
        item({ kind: "member-rows", id: "f", person: null }),
      ],
      { ...ALL, groupBy: "person" },
    );

    expect(groups.map(({ key, name, count }) => [key, name, count])).toEqual([
      ["", null, 2],
      ["Lea", "Lea", 1],
      ["unnamed-member", null, 1],
    ]);
  });

  it("puts the items of a group together, the heaviest group first", () => {
    const { items, groups } = listing.listed([LOGIN, REPORT, MINE], {
      ...ALL,
      groupBy: "repository",
    });

    expect(groups).toEqual([
      { key: "billing", name: "billing", bytes: 35, count: 2 },
      { key: "api", name: "api", bytes: 30, count: 1 },
    ]);
    expect(items.map(({ name }) => name)).toEqual(["notes", "login", "report"]);
  });
});
