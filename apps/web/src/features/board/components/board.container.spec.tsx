import type { BoardChange, BoardMember, Card } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { cardDocuments } from "~/__tests__/card-documents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import type * as HeaderSlots from "~/components/app-shell/header-slot";
import type * as Container from "~/features/board/board.container";

type Incompatibility = {
  outdated: "app" | "server";
  version: string;
  neededVersion: string;
};

let container: typeof Container;

let headerSlots: typeof HeaderSlots;

let queryClient: QueryClient;

const host = vi.hoisted(() => ({
  mode: "organisation" as "organisation" | "solo",
  incompatibility: null as Incompatibility | null,
  loadOnHover: true,
  warmTask: vi.fn<(input: { taskId: string }) => Promise<null>>(),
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
            host.mode === "solo"
              ? null
              : {
                  organisation: { name: "Northwind" },
                  incompatibility: host.incompatibility,
                },
          ),
        ),
    },
    sync: {
      mode: () => Promise.resolve({ mode: host.mode }),
      status: () => new Promise(() => undefined),
    },
    task: { list: () => new Promise(() => undefined) },
    flow: { taskRuns: () => new Promise(() => undefined) },
    deviceStorage: {
      choices: () => Promise.resolve({ loadOnHover: host.loadOnHover }),
    },
    team: {
      warmTask: (input: { taskId: string }) => host.warmTask(input),
      board: () => Promise.resolve({ members: [], cards: [], next: 0 }),
      watchBoard: (
        input: { after: number },
        options: { signal?: AbortSignal },
      ) => host.watchBoard(input, options),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

const ME: BoardMember = { id: "me", name: "Alex Martin", you: true };
const LEA: BoardMember = { id: "lea", name: "Léa Moreau", you: false };

const offsets = new WeakMap<Element, { left: number; top: number }>();

function scrollTo(this: Element, options?: ScrollToOptions | number): void {
  if (typeof options !== "object") return;
  this.scrollLeft = options.left ?? this.scrollLeft;
  this.scrollTop = options.top ?? this.scrollTop;
}

function readOffset(element: Element, axis: "left" | "top"): number {
  return element.isConnected ? (offsets.get(element)?.[axis] ?? 0) : 0;
}

function writeOffset(
  element: Element,
  change: { left: number } | { top: number },
): void {
  offsets.set(element, {
    left: 0,
    top: 0,
    ...offsets.get(element),
    ...change,
  });
}

function scrollBy(
  element: Element,
  { left, top }: { left: number; top: number },
): void {
  element.scrollLeft = left;
  element.scrollTop = top;
  fireEvent.scroll(element);
}

function card(taskId: string, memberId: string): Card {
  return {
    taskId,
    memberId,
    title: `Task ${taskId}`,
    documents: cardDocuments(1),
    activity: null,
    changedAt: "2026-11-24T10:00:00.000Z",
  };
}

async function* hanging(signal: AbortSignal | undefined, sent: BoardChange) {
  yield await Promise.resolve(sent);
  await new Promise((resolve) => {
    signal?.addEventListener("abort", resolve);
  });
}

function sendBoard(members: BoardMember[], cards: Card[]): void {
  host.watchBoard.mockImplementation((_input, { signal }) =>
    Promise.resolve(hanging(signal, { members, cards, removed: [], next: 1 })),
  );
}

function renderBoard() {
  const rootRoute = createRootRoute({
    component: () => (
      <headerSlots.HeaderSlotProvider>
        <header aria-label="Header">
          <headerSlots.HeaderSlot name="title" />
        </header>
        <Outlet />
      </headerSlots.HeaderSlotProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/" }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/board",
        component: container.BoardContainer,
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/board/tasks/$taskId",
      }),
      createRoute({ getParentRoute: () => rootRoute, path: "/tasks/$taskId" }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/board"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { navigate: router.navigate.bind(router) };
}

function scrollerOf(): HTMLElement {
  return screen.getByRole("region", { name: "Board columns" });
}

beforeEach(async () => {
  vi.resetModules();
  container = await import("~/features/board/board.container");
  headerSlots = await import("~/components/app-shell/header-slot");
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host.mode = "organisation";
  host.incompatibility = null;
  host.watchBoard.mockReset();
  host.loadOnHover = true;
  host.warmTask.mockReset().mockResolvedValue(null);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
  vi.spyOn(Element.prototype, "scrollLeft", "get").mockImplementation(
    function scrollLeft(this: Element) {
      return readOffset(this, "left");
    },
  );
  vi.spyOn(Element.prototype, "scrollLeft", "set").mockImplementation(
    function scrollLeft(this: Element, value: number) {
      writeOffset(this, { left: value });
    },
  );
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(
    function scrollTop(this: Element) {
      return readOffset(this, "top");
    },
  );
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(
    function scrollTop(this: Element, value: number) {
      writeOffset(this, { top: value });
    },
  );
  Element.prototype.scrollTo = scrollTo;
});

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, "scrollTo");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("renders not found in solo, and follows nothing", async () => {
  host.mode = "solo";
  renderBoard();

  expect(await screen.findByText("Page not found")).toBeInTheDocument();
  expect(screen.queryByRole("main", { name: "Board" })).not.toBeInTheDocument();
  expect(host.watchBoard).not.toHaveBeenCalled();
});

it("puts my column first, then my colleagues', each with its cards", async () => {
  sendBoard([ME, LEA], [card("m-1", "me"), card("l-1", "lea")]);
  renderBoard();

  const mine = await screen.findByRole("region", { name: "Alex Martin (you)" });
  const columns = within(
    screen.getByRole("group", { name: "Members" }),
  ).getAllByRole("region");
  expect(columns.map((column) => column.getAttribute("aria-label"))).toEqual([
    "Alex Martin (you)",
    "Léa Moreau",
  ]);
  expect(within(mine).getByRole("link", { name: /Task m-1/u })).toHaveAttribute(
    "href",
    "/tasks/m-1",
  );
  expect(
    within(screen.getByRole("region", { name: "Léa Moreau" })).getByRole(
      "link",
      {
        name: /Task l-1/u,
      },
    ),
  ).toHaveAttribute("href", "/board/tasks/l-1");
  expect(screen.getByRole("banner", { name: "Header" })).toHaveTextContent(
    "Board",
  );
});

it("says no task is on the board yet when the organization has none, without columns", async () => {
  sendBoard([ME, LEA], []);
  renderBoard();

  expect(await screen.findByText("No tasks yet")).toBeInTheDocument();
  expect(
    screen.getByText(
      "Tasks show up here, one column per person, as soon as someone in the organization creates one.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("group", { name: "Members" }),
  ).not.toBeInTheDocument();
});

it("says the Board is paused when this app is too old, and follows nothing", async () => {
  host.incompatibility = {
    outdated: "app",
    version: "1.0.0",
    neededVersion: "2.0.0",
  };
  renderBoard();

  expect(await screen.findByText("Board is paused")).toBeInTheDocument();
  expect(
    screen.getByText(/this version of Verdikt can no longer talk to it/u),
  ).toBeInTheDocument();
  expect(host.watchBoard).not.toHaveBeenCalled();
});

it("says the Board is paused when the server is too old", async () => {
  host.incompatibility = {
    outdated: "server",
    version: "1.0.0",
    neededVersion: "2.0.0",
  };
  renderBoard();

  expect(await screen.findByText("Board is paused")).toBeInTheDocument();
  expect(
    screen.getByText(/that server is too old for this Verdikt/u),
  ).toBeInTheDocument();
});

it("puts the scroll back where it was on the way back to the Board", async () => {
  sendBoard([ME, LEA], [card("m-1", "me"), card("l-1", "lea")]);
  const { navigate } = renderBoard();
  await screen.findByRole("region", { name: "Léa Moreau" });

  scrollBy(scrollerOf(), { left: 140, top: 90 });
  await act(() =>
    navigate({ to: "/board/tasks/$taskId", params: { taskId: "l-1" } }),
  );
  expect(screen.queryByRole("main", { name: "Board" })).not.toBeInTheDocument();
  await act(() => navigate({ to: "/board" }));

  await screen.findByRole("region", { name: "Léa Moreau" });
  expect(scrollerOf().scrollLeft).toBe(140);
  expect(scrollerOf().scrollTop).toBe(90);
});

it("puts the scroll down back once the columns are tall enough to hold it", async () => {
  sendBoard([ME, LEA], [card("m-1", "me"), card("l-1", "lea")]);
  const { navigate } = renderBoard();
  await screen.findByRole("region", { name: "Léa Moreau" });
  scrollBy(scrollerOf(), { left: 0, top: 90 });
  await act(() =>
    navigate({ to: "/board/tasks/$taskId", params: { taskId: "l-1" } }),
  );
  let short = true;
  Element.prototype.scrollTo = function scrollShort(
    this: Element,
    options?: ScrollToOptions | number,
  ): void {
    if (typeof options !== "object") return;
    const both = options.left !== undefined && options.top !== undefined;
    this.scrollLeft = options.left ?? this.scrollLeft;
    this.scrollTop = short && both ? 0 : (options.top ?? this.scrollTop);
    short &&= !both;
  };

  await act(() => navigate({ to: "/board" }));

  await vi.waitFor(() => {
    expect(scrollerOf().scrollTop).toBe(90);
  });
});

it("counts the activity line in the height of the cards it has not shown yet", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(89);
  sendBoard(
    [ME],
    Array.from({ length: 100 }, (_, index) => ({
      ...card(`m-${index}`, "me"),
      activity: {
        flow: null,
        sessions: 1,
        working: 1,
        needsInput: 0,
        failed: 0,
        unread: 0,
      },
    })),
  );
  renderBoard();

  expect(
    await screen.findByRole("list", { name: "Alex Martin's tasks" }),
  ).toHaveStyle({ "--list-height": `${100 * 89 + 99 * 6}px` });
});

const POINTED_FOR_MS = 150;

function awayCard(taskId: string): Card {
  return {
    ...card(taskId, "lea"),
    documents: cardDocuments(1, { awayBytes: 14_000_000 }),
  };
}

async function colleaguesCards(
  cards: Card[],
): Promise<[HTMLElement, ...HTMLElement[]]> {
  sendBoard([ME, LEA], cards);
  renderBoard();
  const column = await screen.findByRole("region", { name: "Léa Moreau" });
  await vi.waitFor(() => {
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .some(
          ({ queryKey, state }) =>
            JSON.stringify(queryKey).includes("choices") &&
            state.data !== undefined,
        ),
    ).toBe(true);
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const [first, ...others] = within(column).getAllByRole("link");
  if (first === undefined) throw new Error("the colleague has no card");
  return [first, ...others];
}

function wait(milliseconds: number): void {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

afterEach(() => {
  vi.useRealTimers();
});

it("loads the documents of a card pointed at for 150 ms, and of no card the pointer only crosses", async () => {
  const [first, second = first] = await colleaguesCards([
    awayCard("l-1"),
    awayCard("l-2"),
  ]);

  fireEvent.pointerEnter(first);
  wait(POINTED_FOR_MS - 1);
  fireEvent.pointerLeave(first);
  wait(POINTED_FOR_MS);
  expect(host.warmTask).not.toHaveBeenCalled();

  fireEvent.pointerEnter(second);
  wait(POINTED_FOR_MS);
  expect(host.warmTask.mock.calls).toEqual([[{ taskId: "l-2" }]]);
});

it("loads the documents of a card that holds the keyboard focus", async () => {
  const [link] = await colleaguesCards([awayCard("l-1")]);

  fireEvent.focus(link);
  wait(POINTED_FOR_MS);

  expect(host.warmTask).toHaveBeenCalledExactlyOnceWith({ taskId: "l-1" });
});

it("asks nothing for a card whose documents are here or already on their way", async () => {
  const away = awayCard("l-2");
  const links = await colleaguesCards([
    card("l-1", "lea"),
    { ...away, documents: { ...away.documents, isLoading: true } },
  ]);

  for (const link of links) {
    fireEvent.pointerEnter(link);
    wait(POINTED_FOR_MS);
  }

  expect(host.warmTask).not.toHaveBeenCalled();
});

it("loads nothing ahead when loading on hover is off", async () => {
  host.loadOnHover = false;
  const [link] = await colleaguesCards([awayCard("l-1")]);

  fireEvent.pointerEnter(link);
  wait(POINTED_FOR_MS);

  expect(host.warmTask).not.toHaveBeenCalled();
});
