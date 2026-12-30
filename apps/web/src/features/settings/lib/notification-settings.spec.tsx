import { notificationEventNameSchema } from "@repo/sdk/notification";
import { expect, it } from "vitest";

import { eventGroups } from "~/features/settings/lib/notification-settings";

it("shows every notification event once", () => {
  const shown = eventGroups(true).flatMap(({ events }) =>
    events.map(({ name }) => name),
  );

  expect(shown.toSorted()).toEqual(
    notificationEventNameSchema.options.toSorted(),
  );
});
