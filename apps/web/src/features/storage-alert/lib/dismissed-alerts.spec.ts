import { beforeEach, expect, it } from "vitest";

import {
  isDismissed,
  readDismissedAlerts,
  writeDismissedAlerts,
} from "~/features/storage-alert/lib/dismissed-alerts";

const KEY = "verdikt:dismissed-storage-alerts";

beforeEach(() => {
  localStorage.clear();
});

it("keeps what was dismissed", () => {
  expect(readDismissedAlerts()).toEqual({});

  writeDismissedAlerts({ northwind: "2026-12-01T10:00:00.000Z" });

  expect(readDismissedAlerts()).toEqual({
    northwind: "2026-12-01T10:00:00.000Z",
  });
});

it.each(["not json", "3", '{"northwind":4}'])(
  "reads nothing dismissed from %s",
  (kept) => {
    localStorage.setItem(KEY, kept);

    expect(readDismissedAlerts()).toEqual({});
  },
);

it("shows an alert again only when a newer one opens", () => {
  const dismissed = "2026-12-02T10:00:00.000Z";

  expect(isDismissed("2026-12-02T10:00:00.000Z", dismissed)).toBe(true);
  expect(isDismissed("2026-12-01T10:00:00.000Z", dismissed)).toBe(true);
  expect(isDismissed("2026-12-03T10:00:00.000Z", dismissed)).toBe(false);
  expect(isDismissed("2026-12-03T10:00:00.000Z", undefined)).toBe(false);
});
