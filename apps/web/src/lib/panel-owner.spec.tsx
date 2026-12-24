import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as PanelOwner from "~/lib/panel-owner";
import type * as PanelSearchModule from "~/lib/panel-search";
import type * as TaskPanels from "~/lib/task-panels";
import {
  taskViewSearchMiddlewares,
  validateTaskViewSearch,
} from "~/lib/task-view-search";

const ONE = "0190a4c0-0000-7000-8000-000000000001";
const TWO = "0190a4c0-0000-7000-8000-000000000002";
const SESSION = "0190a4c0-0000-7000-8000-00000000000a";
const PLAN = ".verdikt/tasks/fix-the-login/plan.md";
const NOTES = ".verdikt/tasks/fix-the-login/notes.md";

let guard: typeof PanelOwner;

let panel: typeof PanelSearchModule;

let memory: typeof TaskPanels;

function paramOf(params: object, name: string): string | null {
  const value: unknown = Reflect.get(params, name);
  return typeof value === "string" ? value : null;
}

async function openAt(path: string) {
  const rootRoute = createRootRoute();
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    validateSearch: panel.validatePanelSearch,
    search: { middlewares: panel.panelSearchMiddlewares },
    beforeLoad: ({ params, search, cause, preload, matches, location }) => {
      const next = guard.keepTabsInTheirTask({
        taskId: paramOf(params, "taskId"),
        sessionId: paramOf(params, "sessionId"),
        screen: matches.at(-1)?.fullPath,
        search,
        cause,
        preload,
        entry: location.state.key,
      });
      if (next !== null) {
        throw redirect({ to: ".", search: next, replace: true });
      }
    },
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/",
          loader: () => {
            throw redirect({
              to: "/tasks/$taskId/work",
              params: { taskId: ONE },
            });
          },
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/",
          validateSearch: validateTaskViewSearch,
          search: { middlewares: taskViewSearchMiddlewares },
        }),
        createRoute({ getParentRoute: () => app, path: "/tasks/$taskId/work" }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/sessions/$sessionId",
        }),
        createRoute({ getParentRoute: () => app, path: "/new-task" }),
        createRoute({
          getParentRoute: () => app,
          path: "/board/tasks/$taskId",
          validateSearch: validateTaskViewSearch,
          search: { middlewares: taskViewSearchMiddlewares },
        }),
      ]),
      createRoute({ getParentRoute: () => rootRoute, path: "/settings" }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return router;
}

function searchOf(
  router: Awaited<ReturnType<typeof openAt>>,
): Record<string, unknown> {
  return router.state.location.search;
}

function workOf(taskId: string): string {
  return `/tasks/${taskId}/work`;
}

async function openTabs(
  router: Awaited<ReturnType<typeof openAt>>,
  search: Record<string, unknown>,
) {
  await router.navigate({
    to: ".",
    search: (previous: Record<string, unknown>) => ({ ...previous, ...search }),
  });
}

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  guard = await import("~/lib/panel-owner");
  panel = await import("~/lib/panel-search");
  memory = await import("~/lib/task-panels");
});

describe("the tabs of a task", () => {
  it("follow the user to a session of the task and to its task view", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN, NOTES], doc: NOTES, dw: 700 });

    await router.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: ONE, sessionId: SESSION },
    });
    expect(searchOf(router)).toEqual({
      tabs: [PLAN, NOTES],
      doc: NOTES,
      dw: 700,
    });

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });
    expect(searchOf(router)).toEqual({
      tabs: [PLAN, NOTES],
      doc: NOTES,
      dw: 700,
    });
  });

  it("come back as they were left when the user returns from another task", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, {
      tabs: [PLAN, NOTES],
      doc: PLAN,
      dv: "source",
      lines: "3-9",
      dw: 700,
    });

    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: TWO },
    });
    expect(router.state.location.pathname).toBe(workOf(TWO));
    expect(searchOf(router)).toEqual({});

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });
    expect(searchOf(router)).toEqual({
      tabs: [PLAN, NOTES],
      doc: PLAN,
      dv: "source",
      lines: "3-9",
      dw: 700,
    });
  });

  it("stay closed on the way back once they were closed", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN, dw: 700 });
    await openTabs(router, { tabs: undefined, doc: undefined });

    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: TWO },
    });
    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: ONE },
    });

    expect(searchOf(router)).toEqual({});
  });

  it("stay closed when the user steps back within the task", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN, NOTES], doc: NOTES });
    await openTabs(router, { tabs: [PLAN], doc: PLAN });

    router.history.back();
    await router.load();

    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
    router.history.forward();
    await router.load();
    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("keep their last state on the screen the user steps back to within the task", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN });
    await router.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: ONE, sessionId: SESSION },
    });
    await openTabs(router, { tabs: [PLAN], doc: PLAN, dv: "source" });

    router.history.back();
    await router.load();
    router.history.back();
    await router.load();

    expect(router.state.location.pathname).toBe(workOf(ONE));
    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN, dv: "source" });
  });

  it("are not brought back by an older entry of the task, which the remembered panel replaces", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN, NOTES], doc: NOTES });
    await openTabs(router, { tabs: [PLAN], doc: PLAN });
    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: ONE },
      search: { tabs: [PLAN, NOTES], doc: NOTES },
    });

    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("bring back the places of the tabs left behind", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN, at: "rollout" });
    await openTabs(router, { tabs: [PLAN, NOTES], doc: NOTES, at: undefined });

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });
    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });

    expect(searchOf(router)).toEqual({ tabs: [PLAN, NOTES], doc: NOTES });
    expect(memory.recalledTab({ taskId: ONE, path: PLAN })).toEqual({
      at: "rollout",
    });
  });

  it("come back when the user returns from Settings to the task", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN, at: "rollout" });

    await router.navigate({ to: "/settings" });
    expect(searchOf(router)).toEqual({});
    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: ONE },
    });

    expect(searchOf(router)).toEqual({
      tabs: [PLAN],
      doc: PLAN,
      at: "rollout",
    });
  });

  it("come back when Settings closes to the last task through the home route", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN });

    await router.navigate({ to: "/settings" });
    await router.navigate({ to: "/" });

    expect(router.state.location.pathname).toBe(workOf(ONE));
    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("are adopted from the URL a page loads", async () => {
    const tabs = encodeURIComponent(JSON.stringify([PLAN]));
    const router = await openAt(`${workOf(ONE)}?tabs=${tabs}&lines=%2212%22`);

    expect(router.state.matches.at(-1)?.search).toMatchObject({
      tabs: [PLAN],
      doc: PLAN,
      lines: "12",
    });
    await router.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: ONE, sessionId: SESSION },
    });
    expect(searchOf(router)).toMatchObject({ tabs: [PLAN], lines: "12" });
  });

  it("leave the full page behind on any navigation", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN, full: true });
    expect(searchOf(router)).toMatchObject({ full: true });

    await router.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: ONE, sessionId: SESSION },
    });

    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("bring the full page back when the user returns from another task", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN, full: true });

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });
    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });

    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN, full: true });
  });

  it("do not bring back a full page left within the task", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN, full: true });
    await router.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: ONE, sessionId: SESSION },
    });

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });
    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });

    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("are not forgotten when a link to another task is only preloaded", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN });

    await router.preloadRoute({
      to: "/tasks/$taskId/work",
      params: { taskId: TWO },
    });
    await router.navigate({ to: "/settings" });
    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: ONE },
    });

    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("are not kept by a screen without a task, and do nothing there", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN });

    await router.navigate({ to: "/new-task" });

    expect(router.state.location.pathname).toBe("/new-task");
    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });
});

describe("the tabs of a task picked up from the board", () => {
  it("follow the user between its board page and the task they picked up, which are one task", async () => {
    const router = await openAt(`/board/tasks/${ONE}`);
    await openTabs(router, { tabs: [PLAN], doc: PLAN });

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });
    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });

    await openTabs(router, { tabs: [PLAN, NOTES], doc: NOTES });
    await router.navigate({
      to: "/board/tasks/$taskId",
      params: { taskId: ONE },
    });
    expect(searchOf(router)).toEqual({ tabs: [PLAN, NOTES], doc: NOTES });
  });

  it("close when the user goes from its board page to another task", async () => {
    const router = await openAt(`/board/tasks/${ONE}`);
    await openTabs(router, { tabs: [PLAN], doc: PLAN });

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    expect(router.state.location.pathname).toBe(`/tasks/${TWO}`);
    expect(searchOf(router)).toEqual({});
  });
});

describe("a key the panel takes out", () => {
  it("stays out of the next URL instead of being kept", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, {
      tabs: [PLAN],
      doc: PLAN,
      dv: "source",
      lines: "12-30",
      at: "rollout",
    });

    await openTabs(router, { dv: undefined, lines: undefined, at: undefined });
    await router.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: ONE, sessionId: SESSION },
    });

    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("is not given back from Settings once the last tab was closed", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN });
    await openTabs(router, { tabs: undefined, doc: undefined });
    expect(searchOf(router)).toEqual({});

    await router.navigate({ to: "/settings" });
    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: ONE },
    });

    expect(searchOf(router)).toEqual({});
  });

  it("does not bring the reading width back from Settings once no tab is left", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN, dw: 700 });
    await openTabs(router, { tabs: undefined, doc: undefined });
    expect(searchOf(router)).toEqual({ dw: 700 });

    await router.navigate({ to: "/settings" });
    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: ONE },
    });

    expect(router.state.location.pathname).toBe(workOf(ONE));
    expect(searchOf(router)).toEqual({});
  });
});

describe("a link handed to a task", () => {
  it("puts its document in front of the tabs the task left open", async () => {
    const router = await openAt(workOf(TWO));
    await openTabs(router, { tabs: [NOTES], doc: NOTES, dw: 700 });
    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });
    await openTabs(router, { tabs: [NOTES], doc: NOTES });

    memory.awaitArrival({ taskId: TWO, path: PLAN });
    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: TWO },
      search: (previous: Record<string, unknown>) => ({
        ...previous,
        ...panel.cleared(panel.PANEL_KEYS),
        ...memory.linkedPanel(TWO, PLAN),
      }),
    });

    expect(router.state.location.pathname).toBe(`/tasks/${TWO}`);
    expect(searchOf(router)).toEqual({
      tabs: [NOTES, PLAN],
      doc: PLAN,
      dw: 700,
    });
  });

  it("opens its document alone on a task that left no tab", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [NOTES], doc: NOTES, dw: 700 });

    memory.awaitArrival({ taskId: TWO, path: PLAN });
    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: TWO },
      search: (previous: Record<string, unknown>) => ({
        ...previous,
        ...panel.cleared(panel.PANEL_KEYS),
      }),
    });

    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("adds its tab beside the open ones on the task the user is on", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [NOTES], doc: NOTES });

    memory.awaitArrival({ taskId: ONE, path: PLAN });
    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: ONE },
    });

    expect(searchOf(router)).toEqual({ tabs: [NOTES, PLAN], doc: PLAN });
  });
});

describe("the session a task was last on", () => {
  it("is the session the user arrives on, then the task view", async () => {
    const router = await openAt(workOf(ONE));

    await router.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: ONE, sessionId: SESSION },
    });
    expect(memory.memoryOf(ONE)?.lastSessionId).toBe(SESSION);

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });
    expect(memory.memoryOf(ONE)?.lastSessionId).toBeNull();
  });

  it("is kept on a screen of the task that is neither a session nor its task view", async () => {
    const router = await openAt(`/tasks/${ONE}/sessions/${SESSION}`);

    await router.navigate({ to: workOf(ONE) });

    expect(memory.memoryOf(ONE)?.lastSessionId).toBe(SESSION);
  });

  it("is written without moving the user, and keeps the tabs the URL opens", async () => {
    const router = await openAt(
      `/tasks/${ONE}/sessions/${SESSION}?tabs=${encodeURIComponent(JSON.stringify([PLAN]))}&doc=${encodeURIComponent(JSON.stringify(PLAN))}`,
    );

    expect(router.state.location.pathname).toBe(
      `/tasks/${ONE}/sessions/${SESSION}`,
    );
    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
    expect(memory.memoryOf(ONE)).toMatchObject({
      lastSessionId: SESSION,
      active: PLAN,
    });
  });
});

describe("the guard", () => {
  it("changes nothing when the URL already shows the remembered panel", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN });
    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    expect(
      guard.keepTabsInTheirTask({
        taskId: ONE,
        sessionId: null,
        screen: "/tasks/$taskId/work",
        search: { tabs: [PLAN], doc: PLAN },
        cause: "enter",
        preload: false,
        entry: undefined,
      }),
    ).toBeNull();
  });
});
