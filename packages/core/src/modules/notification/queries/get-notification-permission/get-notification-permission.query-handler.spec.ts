import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TestNotificationCommand } from "@repo/core/modules/notification/commands/test-notification/test-notification.command";
import { GetNotificationPermissionQuery } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.query";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("GetNotificationPermissionQuery", () => {
  let directory: string;
  let bed: NotificationBed;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "verdikt-notification-permission-"),
    );
    bed = await bootNotifications(directory);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("answers unknown before the system was ever asked", async () => {
    await expect(
      bed.queries.execute(new GetNotificationPermissionQuery()),
    ).resolves.toEqual({ permission: "unknown" });
  });

  it("answers what the last test notification learnt", async () => {
    bed.notifier.answerTestWith("blocked");
    await bed.commands.execute(new TestNotificationCommand());

    await expect(
      bed.queries.execute(new GetNotificationPermissionQuery()),
    ).resolves.toEqual({ permission: "blocked" });
  });
});
