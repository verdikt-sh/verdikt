import { expect, it, vi } from "vitest";

import {
  comeBackTo,
  leaveAt,
  positionToOpenAt,
} from "~/features/reader/stores/reading-positions";

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

const PLACE = {
  key: "task\nplan.md",
  view: "source",
  fingerprint: "a",
} as const;
const POSITION = { offset: 1200, measured: [] };

it("opens a reader at the top until its tab is reopened", () => {
  leaveAt(PLACE, POSITION);
  expect(positionToOpenAt(PLACE)).toBeNull();

  comeBackTo(PLACE);
  expect(positionToOpenAt(PLACE)).toBe(POSITION);
});

it("goes back to a position once: leaving the reader again ends it", () => {
  leaveAt(PLACE, POSITION);
  comeBackTo(PLACE);
  leaveAt(PLACE, { offset: 40, measured: [] });

  expect(positionToOpenAt(PLACE)).toBeNull();
});

it("leaves out the position of another content or another view", () => {
  leaveAt(PLACE, POSITION);
  comeBackTo(PLACE);

  expect(positionToOpenAt({ ...PLACE, fingerprint: "b" })).toBeNull();
  expect(positionToOpenAt({ ...PLACE, view: "rendered" })).toBeNull();
});

it("forgets the reopening of a tab closed on a view that keeps no position", () => {
  leaveAt(PLACE, POSITION);
  comeBackTo({ key: PLACE.key, view: "rendered" });

  expect(positionToOpenAt(PLACE)).toBeNull();
});
