import { expect, it } from "vitest";

import {
  isPickedUp,
  pickedUpEndingOf,
  pickedUpEndOf,
  takesNewSessions,
} from "~/lib/picked-up-task";

function pickedUp(memberTaskState: "on" | "off" | "archived" | "gone") {
  return { pickedUp: { memberName: "Ada Lovelace", memberTaskState } };
}

it("tells a task picked up from a member from one of the user's own", () => {
  expect(
    isPickedUp({
      pickedUp: { memberName: "Ada Lovelace", memberTaskState: "on" },
    }),
  ).toBe(true);
  expect(isPickedUp({ pickedUp: null })).toBe(false);
});

it("tells a picked-up task its member archived or removed from one still going", () => {
  expect(pickedUpEndOf(pickedUp("archived"))).toBe("archived");
  expect(pickedUpEndOf(pickedUp("gone"))).toBe("gone");
  expect(pickedUpEndOf(pickedUp("off"))).toBeNull();
  expect(pickedUpEndOf(pickedUp("on"))).toBeNull();
  expect(pickedUpEndOf({ pickedUp: null })).toBeNull();
});

it("names who ended a picked-up task", () => {
  expect(
    pickedUpEndingOf({
      pickedUp: { memberName: "Ada Lovelace", memberTaskState: "gone" },
    }),
  ).toEqual({ state: "gone", memberName: "Ada Lovelace" });
  expect(
    pickedUpEndingOf({
      pickedUp: { memberName: "Ada Lovelace", memberTaskState: "off" },
    }),
  ).toBeNull();
});

it("takes new sessions on a task of the user's own or one picked up still going, never on one its member ended", () => {
  expect(takesNewSessions({ pickedUp: null })).toBe(true);
  expect(takesNewSessions(pickedUp("on"))).toBe(true);
  expect(takesNewSessions(pickedUp("off"))).toBe(true);
  expect(takesNewSessions(pickedUp("archived"))).toBe(false);
  expect(takesNewSessions(pickedUp("gone"))).toBe(false);
});
