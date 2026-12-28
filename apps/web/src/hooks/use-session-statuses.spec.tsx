import type { Session, SessionStatus } from "@repo/sdk";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as SessionStatuses from "~/hooks/use-session-statuses";

let hooks: typeof SessionStatuses;

const ONE = "0190a4c0-0000-7000-9000-000000000001";
const TWO = "0190a4c0-0000-7000-9000-000000000002";
const THREE = "0190a4c0-0000-7000-9000-000000000003";
const FOUR = "0190a4c0-0000-7000-9000-000000000004";

beforeEach(async () => {
  vi.resetModules();
  hooks = await import("~/hooks/use-session-statuses");
});

function session(id: string, status: SessionStatus): Session {
  return {
    id,
    title: id,
    status,
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function markedSession(id: string, status: SessionStatus): Session {
  return { ...session(id, status), markedUnread: true };
}

function shownFor(status: SessionStatus, markedUnread: boolean): SessionStatus {
  const listed = markedUnread
    ? markedSession(ONE, status)
    : session(ONE, status);
  return renderHook(() => hooks.useSessionStatus(listed)).result.current;
}

function storeActions() {
  return renderHook(() => hooks.useSessionStatusActions()).result.current;
}

function twoSessions(listed: { one: SessionStatus; two: SessionStatus }) {
  return renderHook(() => ({
    one: hooks.useSessionStatus(session(ONE, listed.one)),
    two: hooks.useSessionStatus(session(TWO, listed.two)),
  }));
}

describe("useSessionStatus", () => {
  it("is the listed status while the stream has said nothing of the session", () => {
    const { result } = twoSessions({ one: "unread", two: "failed" });

    expect(result.current).toEqual({ one: "unread", two: "failed" });
  });

  it("follows what the stream says over the list, and only for that session", () => {
    const { result } = twoSessions({ one: "idle", two: "idle" });
    const store = storeActions();

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "working",
          markedUnread: false,
          silent: false,
        },
      ]);
    });

    expect(result.current).toEqual({ one: "working", two: "idle" });
  });

  it("forgets everything the stream said before when a new stream replaces it", () => {
    const { result } = twoSessions({ one: "idle", two: "idle" });
    const store = storeActions();
    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "working",
          markedUnread: false,
          silent: false,
        },
      ]);
    });

    act(() => {
      store.replace([
        {
          sessionId: TWO,
          status: "failed",
          markedUnread: false,
          silent: false,
        },
      ]);
    });

    expect(result.current).toEqual({ one: "idle", two: "failed" });
  });

  it("shows an unread session the page views as idle at once, from the stream or from the list", () => {
    const { result } = twoSessions({ one: "idle", two: "unread" });
    const store = storeActions();
    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "unread",
          markedUnread: false,
          silent: false,
        },
      ]);
    });

    act(() => {
      store.view(ONE);
    });
    expect(result.current).toEqual({ one: "idle", two: "unread" });

    act(() => {
      store.view(TWO);
    });
    expect(result.current).toEqual({ one: "unread", two: "idle" });

    act(() => {
      store.view(null);
    });
    expect(result.current).toEqual({ one: "unread", two: "unread" });
  });

  it("does not hide a status that is not unread when the page views the session", () => {
    const { result } = twoSessions({ one: "working", two: "failed" });
    const store = storeActions();

    act(() => {
      store.view(ONE);
    });
    expect(result.current.one).toBe("working");

    act(() => {
      store.view(TWO);
    });
    expect(result.current.two).toBe("failed");
  });

  it("shows unread when the next change the stream pushes for the viewed session says so", () => {
    const { result } = twoSessions({ one: "unread", two: "idle" });
    const store = storeActions();
    act(() => {
      store.view(ONE);
      store.view(ONE);
    });
    expect(result.current.one).toBe("idle");

    act(() => {
      store.apply([
        {
          sessionId: TWO,
          status: "working",
          markedUnread: false,
          silent: false,
        },
      ]);
    });
    expect(result.current.one).toBe("idle");

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "unread",
          markedUnread: false,
          silent: false,
        },
      ]);
    });
    expect(result.current.one).toBe("unread");
  });

  it("never shows the viewed session unread when a new stream says it is", () => {
    const shown: SessionStatus[] = [];
    renderHook(() => {
      const status = hooks.useSessionStatus(session(ONE, "idle"));
      shown.push(status);
      return status;
    });
    const store = storeActions();
    act(() => {
      store.view(ONE);
      store.apply([
        { sessionId: ONE, status: "idle", markedUnread: false, silent: false },
      ]);
    });

    act(() => {
      store.replace([
        {
          sessionId: ONE,
          status: "unread",
          markedUnread: false,
          silent: false,
        },
      ]);
    });
    act(() => {
      store.replace([
        {
          sessionId: ONE,
          status: "unread",
          markedUnread: false,
          silent: false,
        },
      ]);
    });

    expect(shown).not.toContain("unread");
  });
});

describe("a session marked unread", () => {
  it.each([
    ["idle", "unread"],
    ["working", "unread"],
    ["unread", "unread"],
    ["needs-input", "needs-input"],
    ["failed", "failed"],
  ] as const)("shows a marked session %s as %s", (status, expected) => {
    expect(shownFor(status, true)).toBe(expected);
  });

  it("shows the mark the stream pushes while the session works, and after its reply ends", () => {
    const { result } = twoSessions({ one: "working", two: "idle" });
    const store = storeActions();

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "working",
          markedUnread: true,
          silent: false,
        },
      ]);
    });
    expect(result.current.one).toBe("unread");

    act(() => {
      store.apply([
        { sessionId: ONE, status: "idle", markedUnread: true, silent: false },
      ]);
    });
    expect(result.current.one).toBe("unread");
  });

  it("shows a request or a failure over the mark, and the mark again once it clears", () => {
    const { result } = twoSessions({ one: "working", two: "idle" });
    const store = storeActions();

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "needs-input",
          markedUnread: true,
          silent: false,
        },
      ]);
    });
    expect(result.current.one).toBe("needs-input");

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "working",
          markedUnread: true,
          silent: false,
        },
      ]);
    });
    expect(result.current.one).toBe("unread");
  });

  it("shows what is under the mark at once when the user opens the session, until the stream speaks of it", () => {
    const { result } = renderHook(() => ({
      working: hooks.useSessionStatus(markedSession(ONE, "working")),
      idle: hooks.useSessionStatus(markedSession(TWO, "idle")),
    }));
    const store = storeActions();

    act(() => {
      store.view(ONE, true);
    });
    expect(result.current.working).toBe("working");
    expect(result.current.idle).toBe("unread");

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "working",
          markedUnread: true,
          silent: false,
        },
      ]);
    });
    expect(result.current.working).toBe("unread");
  });

  it("keeps showing the mark of a session the page views without the user opening it", () => {
    const { result } = renderHook(() => ({
      working: hooks.useSessionStatus(markedSession(ONE, "working")),
      unread: hooks.useSessionStatus(markedSession(TWO, "unread")),
    }));
    const store = storeActions();

    act(() => {
      store.view(ONE);
    });
    expect(result.current.working).toBe("unread");

    act(() => {
      store.view(TWO, false);
    });
    expect(result.current.unread).toBe("unread");
  });

  it("shows the mark a new stream brings for the session the user opened before it", () => {
    const { result } = renderHook(() =>
      hooks.useSessionStatus(session(ONE, "idle")),
    );
    const store = storeActions();
    act(() => {
      store.view(ONE, true);
    });

    act(() => {
      store.replace([
        { sessionId: ONE, status: "idle", markedUnread: true, silent: false },
      ]);
    });

    expect(result.current).toBe("unread");
  });

  it("hides the mark once the page says the user opened the session it already views", () => {
    const { result } = renderHook(() =>
      hooks.useSessionStatus(markedSession(ONE, "idle")),
    );
    const store = storeActions();
    act(() => {
      store.view(ONE);
    });
    expect(result.current).toBe("unread");

    act(() => {
      store.view(ONE, true);
    });
    expect(result.current).toBe("idle");

    act(() => {
      store.view(ONE);
    });
    expect(result.current).toBe("idle");
  });

  it("hides the mark again when the user opens the session already on screen, and tells the listeners", () => {
    const { result } = renderHook(() =>
      hooks.useSessionStatus(session(ONE, "idle")),
    );
    const store = storeActions();
    const openedAgain = vi.fn<(sessionId: string) => void>();
    hooks.onSessionOpenedAgain(openedAgain);
    act(() => {
      store.view(ONE, true);
      store.apply([
        { sessionId: ONE, status: "idle", markedUnread: true, silent: false },
      ]);
    });
    expect(result.current).toBe("unread");

    act(() => {
      store.openAgain(ONE);
    });

    expect(result.current).toBe("idle");
    expect(openedAgain).toHaveBeenCalledExactlyOnceWith(ONE);
  });

  it("opens nothing when the session asked for is not the one on screen", () => {
    const { result } = renderHook(() =>
      hooks.useSessionStatus(markedSession(ONE, "idle")),
    );
    const store = storeActions();
    const openedAgain = vi.fn<(sessionId: string) => void>();
    hooks.onSessionOpenedAgain(openedAgain);
    act(() => {
      store.view(TWO, true);
    });

    act(() => {
      store.openAgain(ONE);
    });

    expect(result.current).toBe("unread");
    expect(openedAgain).not.toHaveBeenCalled();
  });

  it("makes its task need the user", () => {
    const { result } = renderHook(() =>
      hooks.useSessionsWaitingOnYou([markedSession(ONE, "working")]),
    );

    expect(result.current).toBe(1);
  });
});

describe("readSessionWorking", () => {
  it("tells a session works under its mark, by the list or by the stream", () => {
    const store = storeActions();
    act(() => {
      store.apply([
        {
          sessionId: TWO,
          status: "working",
          markedUnread: true,
          silent: false,
        },
      ]);
    });

    expect({
      listed: hooks.readSessionWorking(markedSession(ONE, "working")),
      streamed: hooks.readSessionWorking(session(TWO, "idle")),
      idle: hooks.readSessionWorking(markedSession(ONE, "idle")),
    }).toEqual({ listed: true, streamed: true, idle: false });
  });
});

describe("useSessionsWaitingOnYou", () => {
  it("counts the sessions that are unread or need input, and leaves a failed one out", () => {
    const { result } = renderHook(() =>
      hooks.useSessionsWaitingOnYou([
        session(ONE, "unread"),
        session(TWO, "needs-input"),
        session(THREE, "failed"),
        session(FOUR, "working"),
      ]),
    );

    expect(result.current).toBe(2);
  });

  it("counts none for sessions that are idle or working, or for none", () => {
    const { result } = renderHook(() => ({
      some: hooks.useSessionsWaitingOnYou([
        session(ONE, "idle"),
        session(TWO, "working"),
      ]),
      none: hooks.useSessionsWaitingOnYou([]),
    }));

    expect(result.current).toEqual({ some: 0, none: 0 });
  });

  it("follows the stream over the list, and an unread session the page views", () => {
    const sessions = [session(ONE, "idle")];
    const { result } = renderHook(() =>
      hooks.useSessionsWaitingOnYou(sessions),
    );
    const store = storeActions();

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "needs-input",
          markedUnread: false,
          silent: false,
        },
      ]);
    });
    expect(result.current).toBe(1);

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "unread",
          markedUnread: false,
          silent: false,
        },
      ]);
      store.view(ONE);
    });
    expect(result.current).toBe(0);
  });
});

describe("useSessionsFailed", () => {
  it("is true when a session failed, by the list or by the stream, and false otherwise", () => {
    const sessions = [session(ONE, "needs-input"), session(TWO, "unread")];
    const store = storeActions();
    const { result } = renderHook(() => ({
      listed: hooks.useSessionsFailed([session(ONE, "failed")]),
      streamed: hooks.useSessionsFailed(sessions),
      none: hooks.useSessionsFailed([]),
    }));
    expect(result.current).toEqual({
      listed: true,
      streamed: false,
      none: false,
    });

    act(() => {
      store.apply([
        {
          sessionId: TWO,
          status: "failed",
          markedUnread: false,
          silent: false,
        },
      ]);
    });

    expect(result.current.streamed).toBe(true);
  });
});

describe("readSessionStatusEpoch", () => {
  it("grows each time a stream replaces the statuses, and not when a change is applied, and calls the listeners of a replace only", () => {
    const store = storeActions();
    const replaced = vi.fn();
    const stop = hooks.onSessionStatusReplaced(replaced);
    expect(hooks.readSessionStatusEpoch()).toBe(0);

    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "working",
          markedUnread: false,
          silent: false,
        },
      ]);
    });
    expect(hooks.readSessionStatusEpoch()).toBe(0);
    expect(replaced).not.toHaveBeenCalled();

    act(() => {
      store.replace([]);
    });
    expect(hooks.readSessionStatusEpoch()).toBe(1);
    expect(replaced).toHaveBeenCalledOnce();
    stop();
  });

  it("renders no reader again for an empty change or a change to another session", () => {
    let reads = 0;
    renderHook(() => {
      reads += 1;
      return hooks.useSessionStatus(session(ONE, "idle"));
    });
    const store = storeActions();
    const readsBefore = reads;

    act(() => {
      store.apply([]);
      store.apply([
        {
          sessionId: TWO,
          status: "working",
          markedUnread: false,
          silent: false,
        },
      ]);
    });

    expect(reads).toBe(readsBefore);
  });
});

describe("readSessionStatus", () => {
  it("reads the same status a row shows, once, without subscribing", () => {
    const store = storeActions();
    act(() => {
      store.apply([
        {
          sessionId: ONE,
          status: "working",
          markedUnread: false,
          silent: false,
        },
      ]);
      store.apply([
        {
          sessionId: TWO,
          status: "unread",
          markedUnread: false,
          silent: false,
        },
      ]);
      store.view(TWO);
    });

    expect({
      one: hooks.readSessionStatus(session(ONE, "idle")),
      two: hooks.readSessionStatus(session(TWO, "idle")),
      listed: hooks.readSessionStatus(
        session("0190a4c0-0000-7000-9000-000000000003", "failed"),
      ),
    }).toEqual({ one: "working", two: "idle", listed: "failed" });
  });
});
