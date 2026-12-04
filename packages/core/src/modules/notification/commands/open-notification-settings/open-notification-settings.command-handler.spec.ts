import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { OpenNotificationSettingsCommand } from "@repo/core/modules/notification/commands/open-notification-settings/open-notification-settings.command";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("OpenNotificationSettingsCommand", () => {
  let directory: string;
  let bed: NotificationBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-notification-settings-"));
    bed = await bootNotifications(directory);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("opens the system's notification settings", async () => {
    await bed.commands.execute(new OpenNotificationSettingsCommand());

    expect(bed.notifier.settingsOpened).toBe(1);
  });
});
