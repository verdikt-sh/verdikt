import type { BoardMember, Card } from "@repo/sdk";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { cardDocuments } from "~/__tests__/card-documents";
import type * as BoardStore from "~/features/board/stores/board";

let store: typeof BoardStore;

const ME: BoardMember = { id: "me", name: "Alex Martin", you: true };
const LEA: BoardMember = { id: "lea", name: "Léa Moreau", you: false };

function card(
  taskId: string,
  changes: Partial<Card> & { changedAt: string },
): Card {
  return {
    taskId,
    memberId: "lea",
    title: `Task ${taskId}`,
    documents: cardDocuments(1),
    activity: null,
    ...changes,
  };
}

function board() {
  return renderHook(() => ({
    members: store.useBoardMembers(),
    lea: store.useBoardColumn("lea"),
    me: store.useBoardColumn("me"),
    a: store.useBoardCard("a"),
    b: store.useBoardCard("b"),
    writes: store.useBoardWrites(),
    empty: store.useBoardEmpty(),
  }));
}

const A = card("a", { changedAt: "2026-11-20T10:00:00.000Z" });
const B = card("b", { changedAt: "2026-11-21T10:00:00.000Z" });
const C = card("c", { changedAt: "2026-11-21T10:00:00.000Z" });
const MINE = card("m", {
  memberId: "me",
  changedAt: "2026-11-01T10:00:00.000Z",
});

beforeEach(async () => {
  vi.resetModules();
  store = await import("~/features/board/stores/board");
});

it("starts empty", () => {
  const { result } = board();

  expect(result.current.members).toEqual([]);
  expect(result.current.lea).toEqual([]);
  expect(result.current.a).toBeUndefined();
});

it("says the board is empty once its members came without a card, and not before", () => {
  const { result } = board();
  expect(result.current.empty).toBe(false);

  act(() => {
    result.current.writes.replace({ members: [ME, LEA], cards: [] });
  });
  expect(result.current.empty).toBe(true);

  act(() => {
    result.current.writes.apply({ cards: [A], removed: [] });
  });
  expect(result.current.empty).toBe(false);
});

it("sorts each column by the last change, newest first, then by task id", () => {
  const { result } = board();

  act(() => {
    result.current.writes.replace({
      members: [ME, LEA],
      cards: [A, C, MINE, B],
    });
  });

  expect(result.current.members).toEqual([ME, LEA]);
  expect(result.current.lea).toEqual(["b", "c", "a"]);
  expect(result.current.me).toEqual(["m"]);
  expect(result.current.a).toEqual(A);
});

it("keeps a card equal field by field, and a column whose ids did not move, when the whole board comes again", () => {
  const { result } = board();
  act(() => {
    result.current.writes.replace({ members: [ME, LEA], cards: [A, B, MINE] });
  });
  const before = result.current;

  act(() => {
    result.current.writes.replace({
      members: [{ ...ME }, { ...LEA }],
      cards: [{ ...A }, { ...B, title: "Renamed" }, { ...MINE }],
    });
  });

  expect(result.current.members).toBe(before.members);
  expect(result.current.a).toBe(before.a);
  expect(result.current.b).not.toBe(before.b);
  expect(result.current.b?.title).toBe("Renamed");
  expect(result.current.lea).toBe(before.lea);
  expect(result.current.me).toBe(before.me);
});

it("drops the cards a whole board leaves out", () => {
  const { result } = board();
  act(() => {
    result.current.writes.replace({ members: [LEA], cards: [A, B] });
  });

  act(() => {
    result.current.writes.replace({ members: [LEA], cards: [B] });
  });

  expect(result.current.a).toBeUndefined();
  expect(result.current.lea).toEqual(["b"]);
});

it("applies a delta that keeps the order without touching the column", () => {
  const { result } = board();
  act(() => {
    result.current.writes.replace({ members: [ME, LEA], cards: [A, B, MINE] });
  });
  const before = result.current;

  act(() => {
    result.current.writes.apply({
      cards: [{ ...A, documents: cardDocuments(30) }],
      removed: [],
    });
  });

  expect(result.current.a?.documents.count).toBe(30);
  expect(result.current.b).toBe(before.b);
  expect(result.current.lea).toBe(before.lea);
  expect(result.current.me).toBe(before.me);
});

it("changes only the card whose documents download, and keeps it as it is when nothing differs", () => {
  const { result } = board();
  act(() => {
    result.current.writes.replace({ members: [ME, LEA], cards: [A, B, MINE] });
  });
  const before = result.current;

  act(() => {
    result.current.writes.apply({
      cards: [{ ...A, documents: cardDocuments(1) }],
      removed: [],
    });
  });
  expect(result.current.a).toBe(before.a);

  act(() => {
    result.current.writes.apply({
      cards: [{ ...A, documents: cardDocuments(1, { isLoading: true }) }],
      removed: [],
    });
  });
  expect(result.current.a?.documents.isLoading).toBe(true);
  expect(result.current.b).toBe(before.b);
  expect(result.current.lea).toBe(before.lea);
});

it("moves a card up its column when it changes last, and leaves the other columns alone", () => {
  const { result } = board();
  act(() => {
    result.current.writes.replace({ members: [ME, LEA], cards: [A, B, MINE] });
  });
  const before = result.current;

  act(() => {
    result.current.writes.apply({
      cards: [{ ...A, changedAt: "2026-11-22T10:00:00.000Z" }],
      removed: [],
    });
  });

  expect(result.current.lea).toEqual(["a", "b"]);
  expect(result.current.me).toBe(before.me);
});

it("takes a card whose task activity alone changed, and keeps one whose activity is equal", () => {
  const activity = {
    flow: {
      name: "ship",
      personal: false,
      status: "running" as const,
      step: "review",
      round: 0,
      index: 1,
      count: 3,
      paused: false,
    },
    sessions: 1,
    working: 1,
    needsInput: 0,
    failed: 0,
    unread: 0,
  };
  const { result } = board();
  act(() => {
    result.current.writes.replace({
      members: [ME, LEA],
      cards: [{ ...A, activity }, B, MINE],
    });
  });
  const before = result.current;

  act(() => {
    result.current.writes.replace({
      members: [ME, LEA],
      cards: [
        { ...A, activity: structuredClone(activity) },
        { ...B, activity: { ...activity, flow: null } },
        MINE,
      ],
    });
  });

  expect(result.current.a).toBe(before.a);
  expect(result.current.b).not.toBe(before.b);
  expect(result.current.b?.activity?.flow).toBeNull();
});

it("adds a new card, removes a removed one, and moves a card to its new member", () => {
  const { result } = board();
  act(() => {
    result.current.writes.replace({ members: [ME, LEA], cards: [A, B, MINE] });
  });

  act(() => {
    result.current.writes.apply({
      cards: [C, { ...MINE, memberId: "lea" }],
      removed: ["b", "unknown"],
    });
  });

  expect(result.current.b).toBeUndefined();
  expect(result.current.lea).toEqual(["c", "a", "m"]);
  expect(result.current.me).toEqual([]);
});

it("changes nothing for a delta with nothing new", () => {
  const { result } = board();
  act(() => {
    result.current.writes.replace({ members: [LEA], cards: [A] });
  });
  const before = result.current;

  act(() => {
    result.current.writes.apply({ cards: [{ ...A }], removed: [] });
  });

  expect(result.current.a).toBe(before.a);
  expect(result.current.lea).toBe(before.lea);
});

it("starts empty again, scroll included, only when the organisation changes", () => {
  const { result } = board();
  act(() => {
    result.current.writes.reset("Northwind");
    result.current.writes.replace({ members: [LEA], cards: [A] });
    store.keepBoardScroll({ left: 300, top: 40 });
    result.current.writes.reset("Northwind");
  });

  expect(result.current.lea).toEqual(["a"]);
  expect(store.readBoardScroll()).toEqual({ left: 300, top: 40 });

  act(() => {
    result.current.writes.reset("Acme");
  });

  expect(result.current.members).toEqual([]);
  expect(result.current.a).toBeUndefined();
  expect(store.readBoardScroll()).toEqual({ left: 0, top: 0 });
});
