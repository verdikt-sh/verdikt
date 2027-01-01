import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { configure, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { StorageBrowseContainer } from "~/features/settings/storage-browse.container";
import { StorageContainer } from "~/features/settings/storage.container";
import {
  validateBrowseSearch,
  validateStorageSearch,
} from "~/lib/storage-search";

const VIEWPORT = { clientHeight: 600, clientWidth: 1000 };

export function stubStorageScreen(
  viewport: Partial<typeof VIEWPORT> = {},
): () => void {
  configure({ defaultHidden: true });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(
      { ...VIEWPORT, ...viewport }[size],
    );
  }
  return () => {
    configure({ defaultHidden: false });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  };
}

export function renderStorage(at = "/settings/storage") {
  const root = createRootRoute({ component: Outlet });
  const storage = createRoute({
    getParentRoute: () => root,
    path: "/settings/storage",
    validateSearch: validateStorageSearch,
    component: StorageContainer,
  });
  const browse = createRoute({
    getParentRoute: () => root,
    path: "/settings/storage/browse",
    validateSearch: validateBrowseSearch,
    component: () => (
      <div data-opens-at-top="">
        <StorageBrowseContainer />
      </div>
    ),
  });
  Object.assign(browse.options, { id: "/settings/storage_/browse" });
  const router = createRouter({
    routeTree: root.addChildren([storage, browse]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return { search: () => router.state.location.search };
}

export async function choose(label: string, option: string): Promise<void> {
  fireEvent.keyDown(await screen.findByLabelText(label), {
    key: "Enter",
  });
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), {
    key: "Enter",
  });
}
