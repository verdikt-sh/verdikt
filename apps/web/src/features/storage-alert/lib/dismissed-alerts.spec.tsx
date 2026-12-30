import { expect, it } from "vitest";

import { isDismissed } from "~/features/storage-alert/lib/dismissed-alerts";

it("shows an alert again only when a newer one opens", () => {
  const dismissed = "2026-12-02T10:00:00.000Z";

  expect(isDismissed("2026-12-02T10:00:00.000Z", dismissed)).toBe(true);
  expect(isDismissed("2026-12-01T10:00:00.000Z", dismissed)).toBe(true);
  expect(isDismissed("2026-12-03T10:00:00.000Z", dismissed)).toBe(false);
  expect(isDismissed("2026-12-03T10:00:00.000Z", undefined)).toBe(false);
});
