import {
  NOTIFICATION_BODY_LIMIT,
  NotificationTextDomainService,
} from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const THREAD = "0190a3c2-7b1e-7c00-a000-000000000001";
const COMMENT = "0190a3c2-7b1e-7c00-b000-000000000001";
const ORG = "0190a3c2-7b1e-7c00-c000-000000000001";

const texts = new NotificationTextDomainService();

describe("NotificationTextDomainService", () => {
  it("says which session finished, under its task, with the start of its last answer, and opens that exact session", () => {
    expect(
      texts.replyFinished({
        id: "reply-finished:1",
        taskId: TASK,
        sessionId: SESSION,
        task: "Rate limit the public API",
        session: "Add the limiter",
        lastMessage: "The limiter is in place.\n\nTests pass.",
        sound: true,
      }),
    ).toEqual({
      id: "reply-finished:1",
      kind: "reply-finished",
      title: "Add the limiter finished",
      subtitle: "Rate limit the public API",
      body: "The limiter is in place. Tests pass.",
      target: { kind: "session", taskId: TASK, sessionId: SESSION },
      sound: true,
    });
  });

  it("leaves the body empty when the last answer is unknown", () => {
    expect(
      texts.replyFinished({
        id: "reply-finished:1",
        taskId: TASK,
        sessionId: SESSION,
        task: "Rate limit the public API",
        session: "Add the limiter",
        lastMessage: null,
        sound: false,
      }).body,
    ).toBe("");
  });

  it("cuts a long answer and marks the cut", () => {
    const body = texts.replyFinished({
      id: "reply-finished:1",
      taskId: TASK,
      sessionId: SESSION,
      task: "Rate limit the public API",
      session: "Add the limiter",
      lastMessage: "word ".repeat(200),
      sound: true,
    }).body;

    expect(body.length).toBeLessThanOrEqual(NOTIFICATION_BODY_LIMIT);
    expect(body.endsWith("…")).toBe(true);
  });

  it("says a session needs a permission or an answer, under its task and session, with what it asks", () => {
    const asked = (ask: "permission" | "answer", request: string) =>
      texts.inputNeeded({
        id: "needs-you:1",
        taskId: TASK,
        sessionId: SESSION,
        task: "Rate limit the public API",
        session: "Add the limiter",
        ask,
        request,
        sound: true,
      });

    expect(asked("permission", "Bash: pnpm test")).toEqual({
      id: "needs-you:1",
      kind: "needs-you",
      title: "Add the limiter needs your permission",
      subtitle: "Rate limit the public API · Add the limiter",
      body: "Bash: pnpm test",
      target: { kind: "session", taskId: TASK, sessionId: SESSION },
      sound: true,
    });
    expect(asked("answer", "Which limit per minute?").title).toBe(
      "Add the limiter needs your answer",
    );
  });

  it("says who commented or replied on which document, and opens the thread", () => {
    const written = (isReply: boolean) =>
      texts.comment({
        commentId: COMMENT,
        threadId: THREAD,
        orgId: ORG,
        taskId: TASK,
        memberTask: true,
        path: "docs/plan.md",
        task: "Their task",
        author: "Grace",
        isReply,
        body: "Why now?",
        sound: true,
      });

    expect(written(true)).toEqual({
      id: `comment:${COMMENT}`,
      kind: "comment",
      title: "Grace replied on plan.md",
      subtitle: "Their task",
      body: "Why now?",
      target: {
        kind: "thread",
        orgId: ORG,
        taskId: TASK,
        memberTask: true,
        path: "docs/plan.md",
        threadId: THREAD,
      },
      sound: true,
    });
    expect(written(false).title).toBe("Grace commented on plan.md");
  });
});
