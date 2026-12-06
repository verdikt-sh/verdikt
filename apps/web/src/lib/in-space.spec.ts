import { expect, it } from "vitest";

import { inSpace, spaceOf } from "~/lib/in-space";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";

it("keeps the organisation chosen while it is connected", () => {
  expect(spaceOf(NORTHWIND, [{ orgId: CONTOSO }, { orgId: NORTHWIND }])).toBe(
    NORTHWIND,
  );
});

it("shows Personal when the organisation chosen is no longer connected, or none was chosen", () => {
  expect(spaceOf(NORTHWIND, [{ orgId: CONTOSO }])).toBeNull();
  expect(spaceOf(null, [{ orgId: CONTOSO }])).toBeNull();
  expect(spaceOf(NORTHWIND, undefined)).toBeNull();
});

it("keeps in a space only what belongs to it", () => {
  expect(inSpace({ orgId: NORTHWIND }, NORTHWIND)).toBe(true);
  expect(inSpace({ orgId: CONTOSO }, NORTHWIND)).toBe(false);
  expect(inSpace({ orgId: null }, NORTHWIND)).toBe(false);
  expect(inSpace({ orgId: null }, null)).toBe(true);
  expect(inSpace({ orgId: NORTHWIND }, null)).toBe(false);
});
