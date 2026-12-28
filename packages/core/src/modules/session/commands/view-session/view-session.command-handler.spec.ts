import { ofType } from "@nestjs/cqrs";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { CreateSessionCommand } from "@repo/core/modules/session/commands/create-session/create-session.command";
import { MarkSessionUnreadCommand } from "@repo/core/modules/session/commands/mark-session-unread/mark-session-unread.command";
import { ViewSessionCommand } from "@repo/core/modules/session/commands/view-session/view-session.command";
import { SessionViewedEvent } from "@repo/core/modules/session/domain/session/session-viewed.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";

describe("ViewSessionCommandHandler", () => {
  let bed: TaskCreationBed;
  let receiver: FakeHookReceiverAdapter;
  let token: string;

  beforeEach(async () => {
    receiver = new FakeHookReceiverAdapter();
    bed = await bootTaskCreation({
      overrides: [{ provide: HOOK_RECEIVER_PORT, useValue: receiver }],
    });
    await bed.commands.execute(
      new CreateSessionCommand({
        id: SESSION,
        taskId: TASK,
        prompt: "Write the tests",
        agent: null,
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      }),
    );
    await bed.module
      .get(SessionService)
      .start({ sessionId: SESSION }, (start) => {
        token = start.env.VERDIKT_HOOK_TOKEN ?? "";
        return Promise.resolve(null);
      });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function view(sessionId: string | null, opened = false): Promise<void> {
    return bed.commands.execute(new ViewSessionCommand({ sessionId, opened }));
  }

  async function statusOf(): Promise<string | undefined> {
    const found = await bed.module.get(SessionService).forTasks([TASK]);
    return found.get(TASK)?.[0]?.status;
  }

  async function markedUnread(): Promise<boolean | undefined> {
    const found = await bed.module.get(SessionService).forTasks([TASK]);
    return found.get(TASK)?.[0]?.markedUnread;
  }

  async function replyEnded(): Promise<void> {
    receiver.deliver({ token, event: "UserPromptSubmit", body: {} });
    await vi.waitFor(async () => {
      await expect(statusOf()).resolves.toBe("working");
    });
    receiver.deliver({ token, event: "Stop", body: {} });
    await vi.waitFor(async () => {
      await expect(statusOf()).resolves.not.toBe("working");
    });
  }

  it("reads an unread session the page shows", async () => {
    await replyEnded();
    await expect(statusOf()).resolves.toBe("unread");

    await view(SESSION);

    await expect(statusOf()).resolves.toBe("idle");
  });

  it("keeps the mark of a session the page shows, until the user opens it", async () => {
    await bed.commands.execute(
      new MarkSessionUnreadCommand({ sessionId: SESSION }),
    );

    await view(SESSION);

    await expect(markedUnread()).resolves.toBe(true);

    await view(SESSION, true);

    await expect(markedUnread()).resolves.toBe(false);
  });

  it("leaves a reply that ends unread once the page shows no session", async () => {
    await view(SESSION);
    await view(null);

    await replyEnded();

    await expect(statusOf()).resolves.toBe("unread");
  });

  it("announces the session the page shows, and nothing when it shows none", async () => {
    const viewed: string[] = [];
    const subscription = bed.events
      .pipe(ofType(SessionViewedEvent))
      .subscribe((event) => viewed.push(event.sessionId));

    await view(SESSION);
    await view(null);
    await view(SESSION, true);
    subscription.unsubscribe();

    expect(viewed).toEqual([SESSION, SESSION]);
  });
});
