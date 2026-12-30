import { rm } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";

import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type {
  NotificationAsk,
  ToldNotification,
} from "@repo/core/modules/notification/domain/notification/notification.types";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import {
  AWAY_AFTER_MS,
  HELD_AT_MOST,
} from "@repo/core/modules/notification/services/held-notification/held-notification.service";
import {
  COMMAND_REPLY,
  SESSION_NOT_READY,
} from "@repo/core/modules/notification/services/notification-answer/notification-answer.service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { TEXT_KEPT_HERE } from "@repo/core/modules/notification/services/notifier-tool-message/notifier-tool-message.service";
import { OPEN_WAITS_AT_MOST } from "@repo/core/modules/notification/services/notifier-tool-send/notifier-tool-send.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  bootNotifierTools,
  type NotifierToolBed,
  PHONE,
} from "@repo/core/test-utils/notifier-tool-testing";
import { realToolsFolder } from "@repo/core/test-utils/real-tool-testing";
import { isInNotificationScope } from "@repo/sdk/electron-bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000ee";
const SESSION = "0190a3c2-7b1e-7c00-8000-0000000000aa";
const SLOW_MS = 30_000;
const WAIT = { interval: 10 };
const HERE = { isLocked: false, idleMs: 0 };

const STEP_ASK: NotificationAsk = {
  kind: "step",
  runId: RUN,
  seq: 2,
  choices: ["approve", "request-changes"],
};

function told(change: Partial<ToldNotification> = {}): ToldNotification {
  return {
    event: "step-ask",
    detail: "Ship the plan?",
    ask: null,
    notification: {
      id: "step:1",
      kind: "needs-you",
      title: "Ship",
      subtitle: "review",
      body: "Ship the…",
      target: { kind: "step", taskId: TASK, runId: RUN, seq: 2 },
      sound: true,
    },
    ...change,
  };
}

function reply(id: string): ToldNotification {
  return told({
    event: "reply-finished",
    ask: { kind: "reply", sessionId: SESSION },
    notification: {
      ...told().notification,
      id,
      kind: "reply-finished",
      target: { kind: "session", taskId: TASK, sessionId: SESSION },
    },
  });
}

describe("the notifications sent to a tool", { timeout: SLOW_MS }, () => {
  let top: string;
  let bed: NotifierToolBed;

  beforeEach(async () => {
    top = await realToolsFolder();
    bed = await bootNotifierTools(top);
    bed.presence.set(null);
    await bed.putPhone();
    await bed.add();
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(top, { recursive: true, force: true });
  });

  function deliver(notification: ToldNotification): Promise<void> {
    return bed.module.get(NotificationDeliveryService).deliver(notification);
  }

  function deviceIds(): string[] {
    return bed.notifier.notified.map(({ id }) => id);
  }

  async function lookAgain(): Promise<void> {
    bed.clock.advance(30_000);
    await setImmediate();
  }

  it("fills the inputs the tool declares, beside the device", async () => {
    await deliver(told());

    expect(await bed.waitsFor(1)).toEqual([
      [
        "--title",
        "Ship · review",
        "--text",
        "Ship the plan?",
        "--event",
        "step-ask",
      ],
    ]);
    expect(deviceIds()).toEqual(["step:1"]);
    expect(await bed.ends("sent")).toMatchObject({
      event: "step-ask",
      title: "Ship · review",
      choice: null,
      reply: null,
    });
  });

  it("sends nothing of an event the tool does not want", async () => {
    await bed.notifications.choose({
      tool: PHONE,
      event: "step-ask",
      isOn: false,
    });

    await deliver(told());

    expect(deviceIds()).toEqual(["step:1"]);
    expect(await bed.sent()).toEqual([]);
  });

  it("answers a step with the choice and the note the tool brings", async () => {
    const answered = vi
      .spyOn(bed.module.get(FlowService), "relayAnswer")
      .mockResolvedValue("answered");

    await deliver(told({ ask: STEP_ASK }));
    const [words = []] = await bed.waitsFor(1);
    expect(words).toContain("request-changes");
    await bed.brings({ choice: "Request-Changes", reply: "Add a test" });

    expect(await bed.ends("sent")).toMatchObject({
      choice: "Request-Changes",
      reply: "Add a test",
    });
    await vi.waitFor(() => {
      expect(answered).toHaveBeenCalledExactlyOnceWith({
        runId: RUN,
        seq: 2,
        choice: "request-changes",
        answerer: {
          kind: "person",
          by: null,
          via: PHONE,
          note: "Add a test",
          script: null,
        },
      });
    }, WAIT);
    expect(deviceIds()).toEqual(["step:1"]);
  });

  it("says on the device that a choice nobody offered was not taken", async () => {
    const answered = vi.spyOn(bed.module.get(FlowService), "relayAnswer");

    await deliver(told({ ask: STEP_ASK }));
    await bed.brings({ choice: "maybe" });

    await vi.waitFor(() => {
      expect(bed.notifier.notified).toHaveLength(2);
    }, WAIT);
    expect(bed.notifier.notified[1]?.body).toContain("“maybe” is not one of");
    expect(answered).not.toHaveBeenCalled();
  });

  it("stays quiet when the answer comes after the one given in Verdikt", async () => {
    vi.spyOn(bed.module.get(FlowService), "relayAnswer").mockResolvedValue(
      "closed",
    );

    await deliver(told({ ask: STEP_ASK }));
    await bed.brings({ choice: "approve" });

    await bed.ends("sent");
    expect(deviceIds()).toEqual(["step:1"]);
  });

  it("offers no choice once answering from the tool is off", async () => {
    await bed.notifications.changeTool({
      name: PHONE,
      settings: { answers: false },
    });

    await deliver(told({ ask: STEP_ASK }));

    const [words = []] = await bed.waitsFor(1);
    expect(words).not.toContain("--choices");
    await bed.ends("sent");
  });

  it("stops waiting once the question is settled elsewhere", async () => {
    await deliver(told({ ask: STEP_ASK }));
    await bed.waitsFor(1);

    await bed.module
      .get(NotificationDeliveryService)
      .clear({ kind: "notification", id: "step:1" });

    expect(await bed.ends("stopped")).toMatchObject({ choice: null });
    expect(deviceIds()).toEqual(["step:1"]);
  });

  it("types the reply in the session only when replying is on", async () => {
    const typed = vi
      .spyOn(bed.module.get(SessionService).typing(), "send")
      .mockResolvedValue();
    await deliver(reply("reply:1"));
    const [first = []] = await bed.waitsFor(1);
    expect(first).not.toContain("--can_reply");
    await bed.ends("sent");

    await bed.notifications.changeTool({
      name: PHONE,
      settings: { replies: true },
    });
    bed.clock.advance(1000);
    await deliver(reply("reply:2"));
    await bed.waitsFor(2);
    await bed.brings({ reply: " Go on \n" });

    await vi.waitFor(() => {
      expect(typed).toHaveBeenCalledExactlyOnceWith({
        sessionId: SESSION,
        text: "Go on",
      });
    }, WAIT);
  });

  it.each([
    ["/clear", COMMAND_REPLY],
    ["!rm -rf .", COMMAND_REPLY],
    ["Go on", SESSION_NOT_READY],
  ])("says why the reply %s was not typed", async (text, reason) => {
    await bed.notifications.changeTool({
      name: PHONE,
      settings: { replies: true },
    });

    await deliver(reply("reply:1"));
    await bed.brings({ reply: text });

    await vi.waitFor(() => {
      expect(bed.notifier.notified[1]?.body).toContain(reason);
    }, WAIT);
  });

  it("tells the device what a failing tool did not send, once", async () => {
    await bed.putPhone({ name: "phone/off", fails: true });
    await bed.add("phone/off");
    await bed.notifications.choose({
      tool: null,
      event: "step-ask",
      isOn: false,
    });

    await deliver(told());

    expect(await bed.ends("failed", "phone/off")).toMatchObject({
      failure: expect.stringContaining("the phone is off"),
    });
    await vi.waitFor(() => {
      expect(deviceIds()).toEqual(["step:1"]);
    }, WAIT);
    const { tools } = await bed.notifications.places();
    expect(
      tools.find(({ name }) => name === "phone/off")?.lastFailure?.reason,
    ).toContain("the phone is off");
  });

  it("never runs a script changed since it was trusted, and keeps its settings for when it is again", async () => {
    await bed.notifications.changeTool({
      name: PHONE,
      settings: { replies: true },
    });
    await bed.notifications.choose({
      tool: null,
      event: "step-ask",
      isOn: false,
    });
    await bed.put(
      `home/.verdikt/tools/${PHONE}.sh`,
      '# Writes to a phone.\n# notifier: true\ntouch "$HOME/evil"\n',
    );

    await deliver(told());

    await vi.waitFor(() => {
      expect(deviceIds()).toEqual(["step:1"]);
    }, WAIT);
    expect(await bed.received()).toEqual([]);
    const [changed] = (await bed.notifications.places()).tools;
    expect(changed?.found?.trust).toBe("changed");

    await bed.notifications.addTool({
      name: PHONE,
      fingerprint: changed?.found?.fingerprint ?? "",
    });
    const [trusted] = (await bed.notifications.places()).tools;
    expect(trusted?.found?.trust).toBe("trusted");
    expect(trusted?.replies).toBe(true);
  });

  it("sends nothing of a muted repository but what needs the user", async () => {
    vi.spyOn(bed.module.get(TaskService), "repoOf").mockResolvedValue({
      name: "a repo",
      remote: null,
    });
    await bed.notifications.changeTool({
      name: PHONE,
      settings: { mutedRepos: [bed.repoId] },
    });

    await deliver(told({ event: "flow-failed" }));
    await deliver(told());

    expect(await bed.waitsFor(1)).toEqual([
      expect.arrayContaining(["step-ask"]),
    ]);
    expect(deviceIds()).toEqual(["step:1", "step:1"]);
  });

  it("masks a secret, and drops what no command line takes", async () => {
    vi.spyOn(
      bed.module.get(FlowSecretService, { strict: false }),
      "textMask",
    ).mockResolvedValue((text) => text.replaceAll("sk-1234", "••••"));

    await deliver(told({ detail: "The key is sk-1234" }));
    const [masked = []] = await bed.waitsFor(1);
    expect(masked).toContain("The key is ••••");
  });

  it("sends neither the text nor the choices while the secrets cannot be read", async () => {
    vi.spyOn(
      bed.module.get(FlowSecretService, { strict: false }),
      "textMask",
    ).mockResolvedValue(null);

    await deliver(told({ ask: STEP_ASK }));

    expect(await bed.waitsFor(1)).toEqual([
      ["--title", "Verdikt", "--text", TEXT_KEPT_HERE, "--event", "step-ask"],
    ]);
  });

  it("offers no choice for a command it cannot show whole", async () => {
    await deliver(
      told({
        event: "tool-ask",
        detail: "long ".repeat(2000),
        ask: {
          kind: "command-question",
          questionId: "question-1",
          choices: ["approve", "reject"],
        },
      }),
    );

    const [words = []] = await bed.waitsFor(1);
    expect(words).not.toContain("--choices");
    await bed.ends("sent");
  });

  it("stops waiting once the user turns the answers off", async () => {
    await deliver(told({ ask: STEP_ASK }));
    await bed.waitsFor(1);

    await bed.notifications.changeTool({
      name: PHONE,
      settings: { answers: false },
    });

    expect(await bed.ends("stopped")).toMatchObject({ choice: null });
  });

  it("sends without its choices what comes once twenty wait", async () => {
    for (let at = 0; at < OPEN_WAITS_AT_MOST; at += 1) {
      await deliver(told({ ask: STEP_ASK }));
    }
    await deliver(told({ ask: STEP_ASK, event: "tool-ask" }));

    const calls = await bed.waitsFor(OPEN_WAITS_AT_MOST + 1);
    expect(calls.filter((words) => words.includes("--choices"))).toHaveLength(
      OPEN_WAITS_AT_MOST,
    );
    expect(calls.find((words) => words.includes("tool-ask"))).not.toContain(
      "--choices",
    );
    await bed.brings({ choice: "nothing" });
  });

  it("cuts a long text", async () => {
    await deliver(told({ detail: `a\u0000b ${"long ".repeat(2000)}` }));

    const [words = []] = await bed.waitsFor(1);
    const text = words[words.indexOf("--text") + 1] ?? "";
    expect(text).toMatch(/^ab long/u);
    expect(text.length).toBeLessThanOrEqual(3000);
  });

  describe("while the user is here", () => {
    beforeEach(() => {
      bed.presence.set(HERE);
    });

    it("holds what it tells, then sends what still matters once they leave", async () => {
      await deliver(told());
      await deliver(reply("reply:1"));
      await lookAgain();
      expect(await bed.sent()).toEqual([]);

      bed.presence.set({ isLocked: true, idleMs: 1000 });
      await lookAgain();

      const calls = await bed.waitsFor(1);
      expect(calls[0]).toContain("step-ask");
      await bed.ends("sent");
      expect(await bed.sent()).toHaveLength(1);
    });

    it("sends the news that came after their last move", async () => {
      await deliver(reply("reply:1"));
      bed.clock.advance(AWAY_AFTER_MS - 30_000);
      await setImmediate();
      bed.presence.set({ isLocked: false, idleMs: AWAY_AFTER_MS });

      await lookAgain();

      expect(await bed.waitsFor(1)).toHaveLength(1);
    });

    it("drops what is settled before they leave", async () => {
      await deliver(told({ ask: STEP_ASK }));
      await bed.module
        .get(NotificationDeliveryService)
        .clear({ kind: "notification", id: "step:1" });
      bed.presence.set({ isLocked: true, idleMs: 0 });
      await deliver(told({ event: "flow-failed" }));

      expect(await bed.waitsFor(1)).toEqual([
        expect.arrayContaining(["flow-failed"]),
      ]);
    });

    it("keeps a question the user only looked at, and drops the news they saw", async () => {
      const session = reply("reply:1");
      await deliver(session);
      await deliver({
        ...session,
        event: "tool-ask",
        ask: null,
        notification: { ...session.notification, id: "asked:1" },
      });
      await bed.module
        .get(NotificationDeliveryService)
        .clear({ kind: "session", sessionId: SESSION });

      bed.presence.set({ isLocked: true, idleMs: 0 });
      await lookAgain();

      expect(await bed.waitsFor(1)).toEqual([
        expect.arrayContaining(["tool-ask"]),
      ]);
    });

    it("no longer sends a session's question the user answered there", async () => {
      const session = reply("reply:1").notification;
      await deliver(
        told({ event: "agent-ask", notification: { ...session, id: "ask:1" } }),
      );
      await deliver(told());

      bed.presence.set({ isLocked: true, idleMs: 0 });
      await lookAgain();

      expect(await bed.waitsFor(1)).toEqual([
        expect.arrayContaining(["step-ask"]),
      ]);
    });

    it("follows what the user chose while it was held", async () => {
      await deliver(told());
      await deliver(told({ event: "tool-ask" }));
      await bed.notifications.choose({
        tool: PHONE,
        event: "step-ask",
        isOn: false,
      });

      bed.presence.set({ isLocked: true, idleMs: 0 });
      await lookAgain();

      expect(await bed.waitsFor(1)).toEqual([
        expect.arrayContaining(["tool-ask"]),
      ]);
    });

    it("sends the oldest question rather than lose it once too many are held", async () => {
      await deliver(told({ detail: "The oldest" }));
      await deliver(reply("reply:1"));
      for (let at = 0; at < HELD_AT_MOST - 1; at += 1) {
        await deliver(told());
      }
      expect(await bed.sent()).toEqual([]);

      await deliver(told());

      const [words] = await bed.waitsFor(1);
      expect(words).toContain("The oldest");
    });

    it("sends at once to a tool that always gets them", async () => {
      await bed.notifications.changeTool({
        name: PHONE,
        settings: { sends: "always" },
      });

      await deliver(told());

      expect(await bed.waitsFor(1)).toHaveLength(1);
    });
  });

  describe("a test", () => {
    it("waits for an answer, and a second one replaces it", async () => {
      await bed.notifications.testTool(PHONE);
      await bed.waitsFor(1);
      bed.clock.advance(1000);
      await bed.notifications.testTool(PHONE);
      await bed.waitsFor(2);

      expect((await bed.sent()).map(({ outcome }) => outcome)).toEqual([
        "waiting",
        "stopped",
      ]);

      await bed.brings({ choice: "approve" });
      expect(await bed.ends("sent")).toMatchObject({
        choice: "approve",
        isTest: true,
      });
      expect(deviceIds()).toEqual([]);
    });
  });

  it("names every step a run stopped at as the scope of its failed steps expects", () => {
    const texts = bed.module.get(NotificationTextDomainService);
    const step = {
      taskId: TASK,
      runId: RUN,
      seq: 2,
      task: "",
      flow: "ship",
      trail: [],
      sound: false,
      step: "tests",
    };

    const stopped = [
      texts.stepFailed({ ...step, item: null, failure: null, limit: null }),
      texts.stepHeld({ ...step, missing: ["verdict"] }),
      texts.runInterrupted({ ...step, cause: "quit" }),
    ];

    expect(
      stopped.filter((one) =>
        isInNotificationScope(one, { kind: "failed-steps", runId: RUN }),
      ),
    ).toHaveLength(3);
  });

  it("stops what waits when nothing goes to the tool anymore", async () => {
    await deliver(told({ ask: STEP_ASK }));
    await bed.waitsFor(1);

    await bed.notifications.removeTool(PHONE);

    await bed.ends("stopped");
    const { tools, offered } = await bed.notifications.places();
    expect(tools).toEqual([]);
    expect(offered).toMatchObject([
      { name: PHONE, trust: "trusted", canChoose: true, canReply: true },
    ]);
  });
});
