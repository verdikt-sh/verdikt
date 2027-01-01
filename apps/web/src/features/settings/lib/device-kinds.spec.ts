import { expect, it } from "vitest";

import { kindsNamed } from "~/features/settings/lib/device-kinds";

it.each([
  ["", []],
  ["conversations", ["conversations"]],
  ["Files git ignores", ["ignored-files"]],
  ["documents", ["archived-documents", "member-documents"]],
  ["teammates' documents", ["member-documents"]],
  ["node_modules", []],
])("finds the kinds named by %j", (search, kinds) => {
  expect(kindsNamed(search)).toEqual(kinds);
});
