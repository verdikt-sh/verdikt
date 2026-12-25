import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeDocumentView } from "~/lib/document-view-storage";
import {
  documentViewOf,
  taskViewSearchMiddlewares,
  validateTaskViewSearch,
} from "~/lib/task-view-search";

const ONE = "0190a4c0-0000-7000-8000-000000000001";
const TWO = "0190a4c0-0000-7000-8000-000000000002";

async function openAt(path: string) {
  const rootRoute = createRootRoute();
  const taskView = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId",
    validateSearch: validateTaskViewSearch,
    search: { middlewares: taskViewSearchMiddlewares },
  });
  const newTask = createRoute({
    getParentRoute: () => rootRoute,
    path: "/new-task",
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([taskView, newTask]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return router;
}

function viewOf(router: Awaited<ReturnType<typeof openAt>>): unknown {
  const search = router.state.matches.at(-1)?.search;
  if (search === undefined || !("rename" in search)) return search;
  return { view: documentViewOf(search), rename: search.rename };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the task view's search in the URL", () => {
  it("is the grid by default, and for a value it does not know", async () => {
    const router = await openAt(`/tasks/${ONE}?view=board`);

    expect(viewOf(router)).toEqual({ view: "grid", rename: false });
  });

  it("never writes the grid into the URL", async () => {
    const router = await openAt(`/tasks/${ONE}?view=list`);

    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: ONE },
      search: { view: "grid" },
    });

    expect(router.state.location.href).toBe(`/tasks/${ONE}`);
    expect(viewOf(router)).toEqual({ view: "grid", rename: false });
  });

  it("keeps the list from one task to the next, and can go back to the grid", async () => {
    const router = await openAt(`/tasks/${ONE}`);
    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: ONE },
      search: { view: "list" },
    });

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    expect(router.state.location.search).toEqual({ view: "list" });
    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: TWO },
      search: { view: "grid" },
    });
    expect(router.state.location.search).toEqual({});
  });

  it("is not kept by a screen that has no documents", async () => {
    const router = await openAt(`/tasks/${ONE}?view=list`);

    await router.navigate({ to: "/new-task" });

    expect(router.state.location.search).toEqual({});
  });

  it("asks to rename the task only when told to, and never writes the refusal into the URL", async () => {
    const router = await openAt(`/tasks/${ONE}?rename=true`);

    expect(viewOf(router)).toEqual({ view: "grid", rename: true });
    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: ONE },
      search: (search) => ({ ...search, rename: false }),
      replace: true,
    });

    expect(router.state.location.href).toBe(`/tasks/${ONE}`);
    expect(viewOf(router)).toEqual({ view: "grid", rename: false });
  });

  it("does not carry the rename to the next task", async () => {
    const router = await openAt(`/tasks/${ONE}?view=list&rename=true`);

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    expect(router.state.location.search).toEqual({ view: "list" });
  });

  it("opens a task in the view last picked, after a screen that has no documents", async () => {
    const router = await openAt("/new-task");
    writeDocumentView("list");

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    expect(router.state.location.search).toEqual({ view: "list" });
    expect(viewOf(router)).toEqual({ view: "list", rename: false });
  });

  it("keeps the view the URL already holds over the one last picked", async () => {
    const router = await openAt(`/tasks/${ONE}?view=list`);
    writeDocumentView("grid");

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    expect(router.state.location.search).toEqual({ view: "list" });
  });

  it("goes back to the grid once the grid is picked again", async () => {
    const router = await openAt(`/tasks/${ONE}?view=list`);
    writeDocumentView("grid");

    await router.navigate({
      to: "/tasks/$taskId",
      params: { taskId: ONE },
      search: { view: "grid" },
    });
    await router.navigate({ to: "/new-task" });
    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    expect(router.state.location.href).toBe(`/tasks/${TWO}`);
  });

  it("asks to open the flow graph, on a step when told which, and drops a step without the graph", async () => {
    const router = await openAt(
      `/tasks/${ONE}?graph=true&graphStep=review&view=list`,
    );

    expect(router.state.location.search).toEqual({
      graph: true,
      graphStep: "review",
      view: "list",
    });

    expect(
      validateTaskViewSearch({
        graphStep: "review",
        view: "list",
      } as Parameters<typeof validateTaskViewSearch>[0]),
    ).toEqual({ view: "list", rename: false });
  });

  it("does not carry the open graph to the next task", async () => {
    const router = await openAt(`/tasks/${ONE}?view=list&graph=true`);

    await router.navigate({ to: "/tasks/$taskId", params: { taskId: TWO } });

    expect(router.state.location.search).toEqual({ view: "list" });
  });
});
