import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AgentAccountSignOutSettledEvent } from "@repo/core/modules/agent-account/domain/agent-account-sign-out-settled.event";
import { AgentAccountSignedOutEvent } from "@repo/core/modules/agent-account/domain/agent-account-signed-out.event";
import { AccountNotificationService } from "@repo/core/modules/notification/services/account-notification/account-notification.service";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ACCOUNT = "0190a3c2-7b1e-7c00-8000-0000000000aa";

describe("AccountNotificationService", () => {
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

  it("names the agent and the account that are signed out, and clears it once settled", async () => {
    const service = bed.module.get(AccountNotificationService);

    await service.handle(
      new AgentAccountSignedOutEvent({
        accountId: ACCOUNT,
        provider: "claude",
        email: "work@example.com",
      }),
    );

    expect(bed.notifier.notified).toEqual([
      {
        id: `agent-signed-out:${ACCOUNT}`,
        kind: "needs-you",
        title: "Claude is signed out",
        subtitle: "work@example.com",
        body: "No session can start with this account until you sign in again.",
        target: { kind: "agents" },
        sound: true,
      },
    ]);

    await service.handle(new AgentAccountSignOutSettledEvent(ACCOUNT));

    expect(bed.notifier.cleared).toEqual([
      { kind: "notification", id: `agent-signed-out:${ACCOUNT}` },
    ]);
  });
});
