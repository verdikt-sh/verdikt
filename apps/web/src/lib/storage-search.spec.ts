import { expect, it } from "vitest";

import {
  validateBrowseSearch,
  validateStorageSearch,
} from "~/lib/storage-search";

const INPUT = { __TSearchSchemaInput__: "TSearchSchemaInput" as const };

it("opens on the default scope when the address says nothing it knows", () => {
  expect(
    validateStorageSearch({
      __TSearchSchemaInput__: "TSearchSchemaInput" as const,
    }),
  ).toEqual({ scope: "default" });
  expect(
    validateStorageSearch({
      __TSearchSchemaInput__: "TSearchSchemaInput" as const,
      scope: "personal",
    }),
  ).toEqual({
    scope: "personal",
  });
});

it.each([
  { field: "where", typed: "nowhere", kept: "here" },
  { field: "group", typed: "colour", kept: "kind" },
  { field: "sort", typed: "colour", kept: "size" },
  { field: "select", typed: "some", kept: "none" },
  { field: "kind", typed: "photos", kept: null },
])("drops a $field it does not know", ({ field, typed, kept }) => {
  const address = Object.assign({}, INPUT, { [field]: typed });
  expect(validateBrowseSearch(address)).toMatchObject({ [field]: kept });
});

it("keeps what it knows of an address", () => {
  expect(
    validateBrowseSearch({
      ...INPUT,
      q: "logs",
      where: "server",
      group: "task",
      select: "all",
    }),
  ).toEqual({
    scope: "default",
    q: "logs",
    where: "server",
    group: "task",
    sort: "size",
    select: "all",
    kind: null,
  });
});
