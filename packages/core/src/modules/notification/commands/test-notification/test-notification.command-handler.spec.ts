import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TestNotificationCommand } from "@repo/core/modules/notification/commands/test-notification/test-notification.command";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("TestNotificationCommand", () => {
  let directory: string;
  let bed: NotificationBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-test-notification-"));
    bed = await bootNotifications(directory);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it.each(["allowed", "blocked"] as const)(
    "answers %s when the system answers so",
    async (permission) => {
      bed.notifier.answerTestWith(permission);

      await expect(
        bed.commands.execute(new TestNotificationCommand()),
      ).resolves.toEqual({ permission });
    },
  );
});
