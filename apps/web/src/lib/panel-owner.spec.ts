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

function taskIdOf(params: object): string | null {
  const taskId: unknown = Reflect.get(params, "taskId");
  return typeof taskId === "string" ? taskId : null;
}

async function openAt(path: string) {
  const rootRoute = createRootRoute();
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    validateSearch: panel.validatePanelSearch,
    search: { middlewares: panel.panelSearchMiddlewares },
    beforeLoad: ({ params, search, cause, preload }) => {
      const next = guard.keepTabsInTheirTask({
        taskId: taskIdOf(params),
        search,
        cause,
        preload,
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
  vi.resetModules();
  guard = await import("~/lib/panel-owner");
  panel = await import("~/lib/panel-search");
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

  it("close when the user goes to another task, and stay closed on the way back", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN });

    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: TWO },
    });
    expect(router.state.location.pathname).toBe(workOf(TWO));
    expect(searchOf(router)).toEqual({});

    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: ONE },
    });
    expect(searchOf(router)).toEqual({});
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

  it("forget where each was read once another task is entered, even without a tab there", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [PLAN], doc: PLAN });
    panel.rememberTab({ taskId: ONE, path: PLAN }, { at: "rollout" });

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });
    await router.navigate({ to: "/tasks/$taskId", params: { taskId: ONE } });

    expect(panel.recalledTab(PLAN)).toEqual({});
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
  it("keeps the tabs it navigates with on another task", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [NOTES], doc: NOTES, dw: 700 });

    const owned = guard.handPanelTo(TWO);
    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: TWO },
      search: (previous: Record<string, unknown>) =>
        panel.withTab(
          { ...previous, ...panel.cleared(panel.PANEL_KEYS) },
          { path: PLAN },
        ),
    });

    expect(owned).toBe(false);
    expect(router.state.location.pathname).toBe(`/tasks/${TWO}`);
    expect(searchOf(router)).toEqual({ tabs: [PLAN], doc: PLAN });
  });

  it("adds its tab beside the open ones on the task that holds the panel", async () => {
    const router = await openAt(workOf(ONE));
    await openTabs(router, { tabs: [NOTES], doc: NOTES });

    const owned = guard.handPanelTo(ONE);
    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: ONE },
      search: (previous: Record<string, unknown>) =>
        panel.withTab(previous, { path: PLAN }),
    });

    expect(owned).toBe(true);
    expect(searchOf(router)).toEqual({ tabs: [NOTES, PLAN], doc: PLAN });
  });
});
