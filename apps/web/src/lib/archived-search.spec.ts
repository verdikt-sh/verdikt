import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import {
  archivedSearchMiddlewares,
  validateArchivedSearch,
} from "~/lib/archived-search";

async function openAt(path: string) {
  const rootRoute = createRootRoute();
  const archived = createRoute({
    getParentRoute: () => rootRoute,
    path: "/archived",
    validateSearch: validateArchivedSearch,
    search: { middlewares: archivedSearchMiddlewares },
  });
  const newTask = createRoute({
    getParentRoute: () => rootRoute,
    path: "/new-task",
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([archived, newTask]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return router;
}

function searchOf(router: Awaited<ReturnType<typeof openAt>>): unknown {
  return router.state.matches.at(-1)?.search;
}

describe("the Archived page's search in the URL", () => {
  it("reads the query from aq", async () => {
    const router = await openAt("/archived?aq=rate");

    expect(searchOf(router)).toEqual({ aq: "rate", show: "all" });
  });

  it("is an empty query without aq, and for a value that is not text", async () => {
    expect(searchOf(await openAt("/archived"))).toEqual({
      aq: "",
      show: "all",
    });
    expect(searchOf(await openAt("/archived?aq=12"))).toEqual({
      aq: "",
      show: "all",
    });
  });

  it("never writes an empty query into the URL", async () => {
    const router = await openAt("/archived?aq=rate");

    await router.navigate({
      to: "/archived",
      search: { aq: "", show: "all" },
      replace: true,
    });

    expect(router.state.location.href).toBe("/archived");
  });

  it("reads the section the filter names, and all of them for anything else", async () => {
    expect(searchOf(await openAt("/archived?show=runs"))).toEqual({
      aq: "",
      show: "runs",
    });
    expect(searchOf(await openAt("/archived?show=others"))).toEqual({
      aq: "",
      show: "all",
    });
  });

  it("is not kept by another screen", async () => {
    const router = await openAt("/archived?aq=rate");

    await router.navigate({ to: "/new-task" });

    expect(router.state.location.search).toEqual({});
  });
});
