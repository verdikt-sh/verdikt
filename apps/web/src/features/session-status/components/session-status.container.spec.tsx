import type { SessionStatusChanges } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type * as Container from "~/features/session-status/session-status.container";
import type * as SessionStatuses from "~/hooks/use-session-statuses";

let container: typeof Container;
let hooks: typeof SessionStatuses;

const host = vi.hoisted(() => ({
  view: vi.fn<(input: unknown) => Promise<unknown>>(),
  titleSignals: [] as Array<AbortSignal | undefined>,
  streams: [] as Array<{
    signal: AbortSignal | undefined;
    send: (batch: SessionStatusChanges) => void;
    fail: () => void;
  }>,
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () =>
        Promise.resolve({
          tasks: [],
          flowConversations: [],
          toolConversations: [],
        }),
    },
    system: {
      watchCommandWrites: (
        _input: unknown,
        options: { signal?: AbortSignal },
      ) => Promise.resolve(silent(options.signal)),
    },
    session: {
      view: (input: unknown) => host.view(input),
      watchStatuses: (_input: unknown, options: { signal?: AbortSignal }) =>
        Promise.resolve(stream(options.signal)),
      watchTitles: (_input: unknown, options: { signal?: AbortSignal }) => {
        host.titleSignals.push(options.signal);
        return Promise.resolve(silent(options.signal));
      },
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const OTHER_ID = "0190a4c0-0000-7000-9000-000000000002";
const SESSION_PATH = `/tasks/${TASK_ID}/sessions/${SESSION_ID}`;
const OTHER_PATH = `/tasks/${TASK_ID}/sessions/${OTHER_ID}`;
const TASK_PATH = `/tasks/${TASK_ID}`;
const SETTLE_MS = 20;
let goTo: (path: string) => Promise<void>;
let landing: Promise<string>;
const shown: string[] = [];
let containerCommits = 0;

async function* stream(signal: AbortSignal | undefined) {
  const queued: SessionStatusChanges[] = [];
  let failed = false;
  let wake: (() => void) | null = null;
  host.streams.push({
    signal,
    send: (batch) => {
      queued.push(batch);
      wake?.();
    },
    fail: () => {
      failed = true;
      wake?.();
    },
  });
  for (;;) {
    const batch = queued.shift();
    if (batch !== undefined) {
      yield batch;
      continue;
    }
    if (failed) throw new Error("the stream broke");
    if (signal?.aborted === true) return;
    await new Promise<void>((resolve) => {
      wake = resolve;
      signal?.addEventListener("abort", () => resolve());
    });
  }
}

async function* silent(signal: AbortSignal | undefined) {
  await new Promise<void>((resolve) => {
    signal?.addEventListener("abort", () => resolve());
  });
  yield* [];
}

function Probe() {
  const status = hooks.useSessionStatus({
    id: SESSION_ID,
    status: "unread",
    markedUnread: false,
  });
  shown.push(status);
  return <p>{status}</p>;
}

async function send(
  opening: number,
  batch: SessionStatusChanges = { changes: [] },
): Promise<void> {
  await vi.waitFor(() => {
    expect(host.streams.length).toBeGreaterThan(opening);
  });
  act(() => {
    host.streams[opening]?.send(batch);
  });
}

async function showAt(path: string): Promise<void> {
  const history = createMemoryHistory({ initialEntries: [path] });
  goTo = async (to) => {
    await act(async () => {
      history.push(to);
      await router.load();
    });
  };
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <Profiler
          id="container"
          onRender={() => {
            containerCommits += 1;
          }}
        >
          <container.SessionStatusContainer />
        </Profiler>
        <Probe />
        <Outlet />
      </>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/",
        loader: async () => {
          throw redirect({ to: await landing, replace: true });
        },
      }),
      createRoute({ getParentRoute: () => rootRoute, path: "/tasks/$taskId" }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/sessions/$sessionId",
      }),
    ]),
    history,
    defaultPendingMs: 0,
    defaultPendingComponent: () => <output>Loading</output>,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("paragraph");
}

function viewed(): unknown[] {
  return host.view.mock.calls.map(([input]) => input);
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, SETTLE_MS);
    });
  });
}

function fire(type: "focus" | "blur"): void {
  act(() => {
    window.dispatchEvent(new Event(type));
  });
}

beforeEach(async () => {
  vi.resetModules();
  container =
    await import("~/features/session-status/session-status.container");
  hooks = await import("~/hooks/use-session-statuses");
  host.view.mockReset();
  host.view.mockResolvedValue(null);
  host.streams.length = 0;
  host.titleSignals.length = 0;
  shown.length = 0;
  landing = Promise.resolve(SESSION_PATH);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});

afterEach(() => {
  fire("focus");
  vi.restoreAllMocks();
});

it("shows the viewed session of the route as idle at once, and tells the host once the stream is open", async () => {
  await showAt(`/tasks/${TASK_ID}/sessions/${SESSION_ID}`);

  expect(screen.getByRole("paragraph")).toHaveTextContent("idle");
  expect(viewed()).toEqual([]);

  await send(0);

  await vi.waitFor(() => {
    expect(viewed()).toEqual([{ sessionId: SESSION_ID, opened: false }]);
  });
  expect(screen.getByRole("paragraph")).toHaveTextContent("idle");
});

it("tells the host nothing when the stream opens or opens again outside a session's route, since the host holds no session until told one", async () => {
  await showAt(`/tasks/${TASK_ID}`);
  await send(0);
  await vi.waitFor(() => {
    expect(hooks.readSessionStatusEpoch()).toBe(1);
  });
  act(() => {
    host.streams[0]?.fail();
  });
  await send(1);
  await vi.waitFor(() => {
    expect(hooks.readSessionStatusEpoch()).toBe(2);
  });
  await settle();

  expect(viewed()).toEqual([]);
  expect(screen.getByRole("paragraph")).toHaveTextContent("unread");
});

it("tells the host the page left its session once, and not again when the stream opens again", async () => {
  await showAt(SESSION_PATH);
  await send(0);
  await goTo(TASK_PATH);
  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: null, opened: false });
  });

  act(() => {
    host.streams[0]?.fail();
  });
  await send(1);
  await vi.waitFor(() => {
    expect(hooks.readSessionStatusEpoch()).toBe(2);
  });
  await settle();

  expect(viewed()).toEqual([
    { sessionId: SESSION_ID, opened: false },
    { sessionId: null, opened: false },
  ]);
});

it("tells the host the page shows no session again when the stream opens, once telling it so failed", async () => {
  await showAt(SESSION_PATH);
  await send(0);
  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(1);
  });
  host.view.mockRejectedValue(new Error("the host is gone"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await goTo(TASK_PATH);
  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(3);
  });
  host.view.mockResolvedValue(null);

  act(() => {
    host.streams[0]?.fail();
  });
  await send(1);

  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(4);
  });
  expect(viewed().at(-1)).toEqual({ sessionId: null, opened: false });
});

it("tells the host the page shows no session while the window is in the background, and the session again when it comes back", async () => {
  await showAt(`/tasks/${TASK_ID}/sessions/${SESSION_ID}`);
  await send(0);
  await vi.waitFor(() => {
    expect(viewed()).toContainEqual({ sessionId: SESSION_ID, opened: false });
  });

  fire("blur");
  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: null, opened: false });
  });

  fire("focus");
  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: SESSION_ID, opened: false });
  });
  expect(viewed()).not.toContainEqual(
    expect.objectContaining({ opened: true }),
  );
});

it("renders once when the window leaves, and not again when the host answers the view", async () => {
  await showAt(SESSION_PATH);
  await send(0);
  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(1);
  });
  const answer = Promise.withResolvers<unknown>();
  host.view.mockReturnValueOnce(answer.promise);
  const before = containerCommits;

  fire("blur");
  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: null, opened: false });
  });
  await act(async () => {
    answer.resolve(null);
    await new Promise((resolve) => {
      setTimeout(resolve, SETTLE_MS);
    });
  });

  expect(containerCommits - before).toBe(1);
});

it("does not render when the stream opens or opens again, since the stream only makes it tell the host again", async () => {
  await showAt(SESSION_PATH);
  const before = containerCommits;

  await send(0);
  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(1);
  });
  act(() => {
    host.streams[0]?.fail();
  });
  await send(1);
  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(2);
  });

  expect(containerCommits - before).toBe(0);
});

it("tells the host the user opened a session once, when the route moves to it from another session", async () => {
  await showAt(SESSION_PATH);
  await send(0);
  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(1);
  });

  await goTo(OTHER_PATH);

  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: OTHER_ID, opened: true });
  });

  fire("blur");
  fire("focus");

  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: OTHER_ID, opened: false });
  });
  expect(
    viewed().filter((view) => (view as { opened: boolean }).opened),
  ).toHaveLength(1);
});

it("tells the host the user opened the session again when the route leaves for a page without a session and comes back", async () => {
  await showAt(SESSION_PATH);
  await send(0);
  await goTo(TASK_PATH);
  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: null, opened: false });
  });

  await goTo(SESSION_PATH);

  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: SESSION_ID, opened: true });
  });
});

it("tells the host the user opened the session on screen again when its row is opened again", async () => {
  await showAt(SESSION_PATH);
  await send(0);
  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(1);
  });

  act(() => {
    hooks.openSessionAgain(SESSION_ID);
  });

  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: SESSION_ID, opened: true });
  });
});

it("tells the host the user opened a session they went to before the stream opened, and hides the mark the stream brings until the host answers", async () => {
  await showAt(TASK_PATH);
  await goTo(SESSION_PATH);
  expect(viewed()).toEqual([]);

  await send(0, {
    changes: [
      {
        sessionId: SESSION_ID,
        status: "idle",
        markedUnread: true,
        silent: false,
      },
    ],
  });

  await vi.waitFor(() => {
    expect(viewed()).toEqual([{ sessionId: SESSION_ID, opened: true }]);
  });
  expect(screen.getByRole("paragraph")).toHaveTextContent("idle");
});

it("tells the host the user opened a session the route moved to while the window was in the background, once it comes back", async () => {
  await showAt(SESSION_PATH);
  await send(0);
  fire("blur");
  await goTo(OTHER_PATH);
  await vi.waitFor(() => {
    expect(hooks.readSessionStatusEpoch()).toBe(1);
  });
  await settle();
  expect(viewed()).not.toContainEqual(
    expect.objectContaining({ sessionId: OTHER_ID }),
  );

  fire("focus");

  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: OTHER_ID, opened: true });
  });
});

it("opens nothing when the app starts on the landing route and it sends the page to a session", async () => {
  const { promise, resolve } = Promise.withResolvers<string>();
  landing = promise;
  await showAt("/");
  expect(await screen.findByRole("status")).toHaveTextContent("Loading");
  await send(0);
  await vi.waitFor(() => {
    expect(hooks.readSessionStatusEpoch()).toBe(1);
  });
  await settle();
  expect(viewed()).toEqual([]);

  await act(async () => {
    resolve(SESSION_PATH);
    await promise;
  });

  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: SESSION_ID, opened: false });
  });
  expect(viewed()).not.toContainEqual(
    expect.objectContaining({ opened: true }),
  );
});

it("opens nothing when the landing route sends the page to a session later, and opens the session again once the user comes back to it", async () => {
  await showAt(TASK_PATH);
  await send(0);

  await goTo("/");

  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: SESSION_ID, opened: false });
  });
  expect(viewed()).not.toContainEqual(
    expect.objectContaining({ opened: true }),
  );

  await goTo(OTHER_PATH);
  await goTo(SESSION_PATH);

  await vi.waitFor(() => {
    expect(viewed().at(-1)).toEqual({ sessionId: SESSION_ID, opened: true });
  });
});

it("tells the host the viewed session again each time the stream opens, since a host started again forgot it, and never shows it unread meanwhile", async () => {
  await showAt(`/tasks/${TASK_ID}/sessions/${SESSION_ID}`);
  await send(0);
  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(1);
  });
  shown.length = 0;

  act(() => {
    host.streams[0]?.fail();
  });
  await send(1, {
    changes: [
      {
        sessionId: SESSION_ID,
        status: "unread",
        markedUnread: false,
        silent: false,
      },
    ],
  });

  await vi.waitFor(() => {
    expect(viewed()).toHaveLength(2);
  });
  expect(viewed().at(-1)).toEqual({ sessionId: SESSION_ID, opened: false });
  expect(screen.getByRole("paragraph")).toHaveTextContent("idle");
  expect(shown).not.toContain("unread");
});

it("follows the short titles of the sessions beside their statuses", async () => {
  await showAt(`/tasks/${TASK_ID}`);

  await vi.waitFor(() => {
    expect(host.titleSignals).toHaveLength(1);
  });
  await send(0);
  expect(host.titleSignals[0]?.aborted).toBe(false);
});
