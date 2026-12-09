import { expect, it } from "vitest";

import { inSpace } from "~/lib/in-space";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";

it("keeps in a space only what belongs to it", () => {
  expect(inSpace({ orgId: NORTHWIND }, NORTHWIND)).toBe(true);
  expect(inSpace({ orgId: CONTOSO }, NORTHWIND)).toBe(false);
  expect(inSpace({ orgId: null }, NORTHWIND)).toBe(false);
  expect(inSpace({ orgId: null }, null)).toBe(true);
  expect(inSpace({ orgId: NORTHWIND }, null)).toBe(false);
});
