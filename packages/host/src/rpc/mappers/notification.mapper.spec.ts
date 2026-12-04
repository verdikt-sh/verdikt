import type {
  Notification as CoreNotification,
  NotificationPermission as CoreNotificationPermission,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import {
  toNotificationDone,
  toNotificationPermission,
} from "@repo/host/rpc/mappers/notification.mapper";
import type {
  Notification,
  NotificationPermission,
} from "@repo/sdk/notification";
import { expect, expectTypeOf, it } from "vitest";

it("gives the main process the same notification core writes", () => {
  expectTypeOf<Notification>().toEqualTypeOf<CoreNotification>();
});

it("names the same notification permissions in the contract and in core", () => {
  expectTypeOf<NotificationPermission>().toEqualTypeOf<CoreNotificationPermission>();
});

it("answers the permission core gives and nothing for a done command", () => {
  expect(toNotificationPermission({ permission: "blocked" })).toEqual({
    permission: "blocked",
  });
  expect(toNotificationDone(undefined)).toBeNull();
});
