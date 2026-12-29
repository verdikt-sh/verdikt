import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { UnsentNotificationService } from "@repo/core/modules/notification/services/unsent-notification/unsent-notification.service";
import { WritesRefusedEvent } from "@repo/core/modules/sync/domain/unsent-write/writes-refused.event";
import { WritesSettledEvent } from "@repo/core/modules/sync/domain/unsent-write/writes-settled.event";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { TEAM_ORG } from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("UnsentNotificationService", () => {
  let directory: string;
  let bed: NotificationBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-notification-"));
    bed = await bootNotifications(directory);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("counts what the server of an organisation refused, and clears it once nothing is left", async () => {
    await bed.connect();
    const service = bed.module.get(UnsentNotificationService);

    await service.handle(new WritesRefusedEvent(TEAM_ORG, 1));
    await service.handle(new WritesRefusedEvent(TEAM_ORG, 3));

    expect(bed.notifier.notified).toEqual([
      {
        id: `work-unsent:${TEAM_ORG}`,
        kind: "needs-you",
        title: "1 change was not sent",
        subtitle: "Northwind",
        body: "The server refused it. It stays on this device.",
        target: { kind: "unsent", orgId: TEAM_ORG },
        sound: true,
      },
      expect.objectContaining({
        title: "3 changes were not sent",
        body: "The server refused them. They stay on this device.",
      }),
    ]);

    const before = bed.notifier.cleared.length;
    await service.handle(new WritesSettledEvent(TEAM_ORG));

    expect(bed.notifier.cleared.slice(before)).toEqual([
      { kind: "notification", id: `work-unsent:${TEAM_ORG}` },
    ]);
  });
});
