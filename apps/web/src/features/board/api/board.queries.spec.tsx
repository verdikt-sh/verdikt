import type { BoardChange, BoardMember, Card } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { cardDocuments } from "~/__tests__/card-documents";
import type * as Feed from "~/features/board/api/board.queries";
import type * as BoardStore from "~/features/board/stores/board";

let feed: typeof Feed;
let store: typeof BoardStore;

const host = vi.hoisted(() => ({
  status: "connected",
  statusListeners: new Set<() => void>(),
  organisation: "Northwind" as string | null,
  watchBoard:
    vi.fn<
      (
        input: { after: number },
        options: { signal?: AbortSignal },
      ) => Promise<unknown>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { serverWith, SHOWING_NORTHWIND } =
    await import("~/__tests__/server-state");
  const client = {
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
    server: {
      get: () =>
        Promise.resolve(
          serverWith(
            host.organisation === null
              ? null
              : { organisation: { name: host.organisation } },
          ),
        ),
    },
    team: {
      board: () => Promise.resolve({ members: [], cards: [], next: 0 }),
      watchBoard: (
        input: { after: number },
        options: { signal?: AbortSignal },
      ) => host.watchBoard(input, options),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => host.status,
    onHostConnectionChange: (listener: () => void) => {
      host.statusListeners.add(listener);
      return () => host.statusListeners.delete(listener);
    },
  };
});

let queryClient: QueryClient;

const ME: BoardMember = { id: "me", name: "Alex Martin", you: true };
const LEA: BoardMember = { id: "lea", name: "Léa Moreau", you: false };

function card(taskId: string, changedAt: string): Card {
  return {
    taskId,
    memberId: "lea",
    title: `Task ${taskId}`,
    documents: cardDocuments(1),
    activity: null,
    changedAt,
  };
}

const A = card("a", "2026-11-20T10:00:00.000Z");
const B = card("b", "2026-11-21T10:00:00.000Z");

async function* changes(...sent: BoardChange[]) {
  for (const change of sent) {
    yield await Promise.resolve(change);
  }
}

async function* hanging(
  signal: AbortSignal | undefined,
  ...sent: BoardChange[]
) {
  yield* changes(...sent);
  await new Promise((resolve) => {
    signal?.addEventListener("abort", resolve);
  });
}

async function* broken(...sent: BoardChange[]) {
  yield* changes(...sent);
  throw new Error("the stream broke");
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function follow(following = true) {
  return renderHook(
    ({ on }: { on: boolean }) => {
      feed.useFollowBoard(on);
      return {
        members: store.useBoardMembers(),
        lea: store.useBoardColumn("lea"),
        a: store.useBoardCard("a"),
      };
    },
    { wrapper, initialProps: { on: following } },
  );
}

function setConnection(status: string): void {
  host.status = status;
  act(() => {
    for (const listener of host.statusListeners) listener();
  });
}

beforeEach(async () => {
  vi.resetModules();
  feed = await import("~/features/board/api/board.queries");
  store = await import("~/features/board/stores/board");
  queryClient = new QueryClient();
  host.status = "connected";
  host.organisation = "Northwind";
  host.watchBoard.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("lays a whole board sent in several batches down at once, on its last batch", async () => {
  const seen: (readonly string[])[] = [];
  host.watchBoard.mockImplementation((_input, { signal }) =>
    Promise.resolve(
      hanging(
        signal,
        { members: [ME, LEA], cards: [A], removed: [], next: 0 },
        { members: null, cards: [B], removed: [], next: 7 },
      ),
    ),
  );

  const { result } = renderHook(
    () => {
      feed.useFollowBoard(true);
      const lea = store.useBoardColumn("lea");
      seen.push(lea);
      return { lea, members: store.useBoardMembers() };
    },
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(result.current.lea).toEqual(["b", "a"]);
  });
  expect(result.current.members).toEqual([ME, LEA]);
  expect(seen.filter((ids) => ids.length > 0)).not.toContainEqual(["a"]);
  expect(host.watchBoard).toHaveBeenCalledWith(
    { after: 0 },
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
});

it("applies a delta after the whole board", async () => {
  host.watchBoard.mockImplementation((_input, { signal }) =>
    Promise.resolve(
      hanging(
        signal,
        { members: [LEA], cards: [A], removed: [], next: 3 },
        {
          members: null,
          cards: [{ ...A, documents: cardDocuments(20) }, B],
          removed: [],
          next: 4,
        },
        { members: null, cards: [], removed: ["b"], next: 5 },
      ),
    ),
  );

  const { result } = follow();

  await vi.waitFor(() => {
    expect(result.current.a?.documents.count).toBe(20);
  });
  await vi.waitFor(() => {
    expect(result.current.lea).toEqual(["a"]);
  });
});

it("follows again from the last cursor it knew once the stream breaks", async () => {
  host.watchBoard
    .mockImplementationOnce(() =>
      Promise.resolve(
        broken(
          { members: [LEA], cards: [A], removed: [], next: 3 },
          { members: null, cards: [B], removed: [], next: 9 },
        ),
      ),
    )
    .mockImplementation((_input, { signal }) =>
      Promise.resolve(
        hanging(signal, {
          members: null,
          cards: [{ ...A, title: "Renamed" }],
          removed: [],
          next: 10,
        }),
      ),
    );

  const { result } = follow();

  await vi.waitFor(() => {
    expect(result.current.a?.title).toBe("Renamed");
  });
  expect(host.watchBoard).toHaveBeenLastCalledWith(
    { after: 9 },
    expect.anything(),
  );
  expect(result.current.lea).toEqual(["b", "a"]);
});

it("stops following when the screen goes away", async () => {
  let signalSeen: AbortSignal | undefined;
  host.watchBoard.mockImplementation((_input, { signal }) => {
    signalSeen = signal;
    return Promise.resolve(hanging(signal));
  });

  const { unmount } = follow();
  await vi.waitFor(() => {
    expect(host.watchBoard).toHaveBeenCalledTimes(1);
  });
  unmount();

  expect(signalSeen?.aborted).toBe(true);
});

it("asks nothing while sharing is paused", async () => {
  follow(false);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  expect(host.watchBoard).not.toHaveBeenCalled();
});

it("asks nothing until the host is connected, then follows", async () => {
  host.watchBoard.mockImplementation((_input, { signal }) =>
    Promise.resolve(hanging(signal)),
  );
  host.status = "connecting";

  follow();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(host.watchBoard).not.toHaveBeenCalled();

  setConnection("connected");
  await vi.waitFor(() => {
    expect(host.watchBoard).toHaveBeenCalledTimes(1);
  });
});

it("asks nothing without an organisation", async () => {
  host.organisation = null;

  follow();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  expect(host.watchBoard).not.toHaveBeenCalled();
});
