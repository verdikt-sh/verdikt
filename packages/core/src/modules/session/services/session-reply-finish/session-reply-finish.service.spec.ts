import type { EventBus } from "@nestjs/cqrs";
import { SessionReplyFinishedEvent } from "@repo/core/modules/session/domain/session/session-reply-finished.event";
import { SessionReplyFinishService } from "@repo/core/modules/session/services/session-reply-finish/session-reply-finish.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OTHER = "0190a3c2-7b1e-7c00-9000-000000000002";
const QUIET_MS = 1500;

describe("SessionReplyFinishService", () => {
  let published: unknown[];
  let finishes: SessionReplyFinishService;

  function stop(
    n: number,
    { sessionId = SESSION, waitsOnWork = false } = {},
  ): void {
    finishes.heard(sessionId, { n, startsWork: false });
    finishes.stopped({
      taskId: TASK,
      sessionId,
      n,
      stop: { lastMessage: `reply ${n}`, waitsOnWork },
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    published = [];
    const events: Pick<EventBus, "publish"> = {
      publish: (event: unknown) => {
        published.push(event);
      },
    };
    finishes = new SessionReplyFinishService(
      { quietMs: QUIET_MS },
      events as EventBus,
    );
  });

  afterEach(() => {
    finishes.beforeApplicationShutdown();
    vi.useRealTimers();
  });

  it("says a reply finished once the session stayed quiet after its Stop", () => {
    stop(1);
    vi.advanceTimersByTime(QUIET_MS - 1);
    expect(published).toEqual([]);

    vi.advanceTimersByTime(1);

    expect(published).toEqual([
      new SessionReplyFinishedEvent(TASK, SESSION, "reply 1"),
    ]);
  });

  it("says nothing when another hook comes before the session went quiet", () => {
    stop(1);
    vi.advanceTimersByTime(QUIET_MS / 2);
    finishes.heard(SESSION, { n: 2, startsWork: true });

    vi.advanceTimersByTime(QUIET_MS * 2);

    expect(published).toEqual([]);
  });

  it("ignores a Stop applied after a later hook was already heard", () => {
    finishes.heard(SESSION, { n: 1, startsWork: false });
    finishes.heard(SESSION, { n: 2, startsWork: true });
    finishes.stopped({
      taskId: TASK,
      sessionId: SESSION,
      n: 1,
      stop: { lastMessage: "late", waitsOnWork: false },
    });

    vi.advanceTimersByTime(QUIET_MS * 2);

    expect(published).toEqual([]);
  });

  it("says nothing for a Stop that lists running background tasks, and speaks at the later Stop (claude-code#104047)", () => {
    stop(1, { waitsOnWork: true });
    vi.advanceTimersByTime(QUIET_MS * 2);
    expect(published).toEqual([]);

    stop(2);
    vi.advanceTimersByTime(QUIET_MS);

    expect(published).toEqual([
      new SessionReplyFinishedEvent(TASK, SESSION, "reply 2"),
    ]);
  });

  it("says it at most once per reply, until work starts again", () => {
    stop(1);
    vi.advanceTimersByTime(QUIET_MS);
    stop(2);
    vi.advanceTimersByTime(QUIET_MS);
    expect(published).toHaveLength(1);

    finishes.heard(SESSION, { n: 3, startsWork: true });
    stop(4);
    vi.advanceTimersByTime(QUIET_MS);

    expect(published).toHaveLength(2);
  });

  it("says nothing for the idle notification that comes about 60 s after the Stop (cmux#1027)", () => {
    stop(1);
    vi.advanceTimersByTime(QUIET_MS);
    vi.advanceTimersByTime(60_000);
    finishes.heard(SESSION, { n: 2, startsWork: false });
    vi.advanceTimersByTime(QUIET_MS * 2);

    expect(published).toHaveLength(1);
  });

  it("waits for each session on its own", () => {
    stop(1, { sessionId: SESSION });
    stop(1, { sessionId: OTHER });
    finishes.heard(SESSION, { n: 2, startsWork: true });

    vi.advanceTimersByTime(QUIET_MS);

    expect(published).toEqual([
      new SessionReplyFinishedEvent(TASK, OTHER, "reply 1"),
    ]);
  });

  it("forgets a session whose hooks close", () => {
    stop(1);
    finishes.forget(SESSION);

    vi.advanceTimersByTime(QUIET_MS);

    expect(published).toEqual([]);
  });

  it("says nothing for a Stop of a claude that ended, applied once its hooks closed", () => {
    finishes.heard(SESSION, { n: 1, startsWork: false });
    finishes.forget(SESSION);
    finishes.stopped({
      taskId: TASK,
      sessionId: SESSION,
      n: 1,
      stop: { lastMessage: "reply 1", waitsOnWork: false },
    });

    vi.advanceTimersByTime(QUIET_MS);

    expect(published).toEqual([]);
  });

  it("says the first reply of the next claude finished, though the one before ended on a finished reply", () => {
    stop(1);
    vi.advanceTimersByTime(QUIET_MS);
    finishes.forget(SESSION);

    stop(1);
    vi.advanceTimersByTime(QUIET_MS);

    expect(published).toHaveLength(2);
  });

  it("never says a reply finished once the host stops", () => {
    stop(1);
    finishes.beforeApplicationShutdown();

    vi.advanceTimersByTime(QUIET_MS * 2);

    expect(published).toEqual([]);
  });
});
