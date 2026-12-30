import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NotificationService } from "@repo/core/modules/notification/notification.service";
import {
  ServerNotificationService,
  UNREACHABLE_TOLD_AFTER_MS,
} from "@repo/core/modules/notification/services/server-notification/server-notification.service";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import type { ServerConnection } from "@repo/core/modules/server/server.service";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { TEAM_ORG } from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MINUTE_MS = 60_000;

describe("ServerNotificationService", () => {
  let directory: string;
  let bed: NotificationBed;
  let clock: NotificationBed["clock"];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-notification-"));
    bed = await bootNotifications(directory);
    await bed.connect();
    await bed.module.get(NotificationService).choose({
      tool: null,
      event: "server-unreachable",
      isOn: true,
    });
    clock = bed.clock;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function becomes(link: ServerConnection["link"]): Promise<void> {
    const connection = await bed.server.connection(TEAM_ORG);
    vi.spyOn(bed.server, "connection").mockResolvedValue(
      connection && { ...connection, link },
    );
    await looks();
  }

  function looks(): Promise<void> {
    return bed.module
      .get(ServerNotificationService)
      .handle(new ServerStateChangedEvent(TEAM_ORG, true));
  }

  it("says a server is out of reach after an hour, once", async () => {
    await becomes("unreachable");
    clock.advance(UNREACHABLE_TOLD_AFTER_MS - 1);
    await looks();
    expect(bed.notifier.notified).toEqual([]);

    clock.advance(1);
    await looks();
    clock.advance(UNREACHABLE_TOLD_AFTER_MS);
    await looks();

    expect(bed.notifier.notified).toEqual([
      {
        id: `server-unreachable:${TEAM_ORG}`,
        kind: "needs-you",
        title: "The server cannot be reached",
        subtitle: "Northwind",
        body: "For more than an hour. Your work stays on this device until it is back.",
        target: { kind: "organisation", orgId: TEAM_ORG },
        sound: true,
      },
    ]);
  });

  it("says nothing when it is back within the hour, and counts a new hour after", async () => {
    await becomes("unreachable");
    clock.advance(59 * MINUTE_MS);
    await becomes("reachable");
    await becomes("unreachable");
    clock.advance(59 * MINUTE_MS);
    await looks();
    expect(bed.notifier.notified).toEqual([]);

    clock.advance(MINUTE_MS);
    await looks();
    expect(bed.notifier.notified).toHaveLength(1);
  });

  it("clears it once the server is back", async () => {
    await becomes("unreachable");
    clock.advance(UNREACHABLE_TOLD_AFTER_MS);
    await looks();

    await becomes("reachable");

    expect(bed.notifier.cleared).toContainEqual({
      kind: "notification",
      id: `server-unreachable:${TEAM_ORG}`,
    });
  });

  it("starts the hour again when the device slept through it", async () => {
    await becomes("unreachable");
    clock.advance(8 * UNREACHABLE_TOLD_AFTER_MS);
    await looks();
    expect(bed.notifier.notified).toEqual([]);

    clock.advance(UNREACHABLE_TOLD_AFTER_MS);
    await looks();
    expect(bed.notifier.notified).toHaveLength(1);
  });
});
