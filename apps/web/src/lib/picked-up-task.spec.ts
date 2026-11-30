import { expect, it } from "vitest";

import { isPickedUp } from "~/lib/picked-up-task";

it("tells a task picked up from a member from one of the user's own", () => {
  expect(isPickedUp({ pickedUp: { memberName: "Ada Lovelace" } })).toBe(true);
  expect(isPickedUp({ pickedUp: null })).toBe(false);
});
