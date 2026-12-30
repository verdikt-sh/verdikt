import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";

import { TooltipProvider } from "~/components/ui/tooltip";

export function renderAt({
  path,
  at = path,
  queryClient,
  screen,
  others = {},
}: {
  path: string;
  at?: string;
  queryClient: QueryClient;
  screen: ReactNode;
  others?: Readonly<Record<string, ReactNode>>;
}): { unmount: () => void; go: (path: string) => Promise<void> } {
  const root = createRootRoute({ component: Outlet });
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [at] }),
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path,
        component: () => screen,
      }),
      ...Object.entries(others).map(([otherPath, other]) =>
        createRoute({
          getParentRoute: () => root,
          path: otherPath,
          component: () => other,
        }),
      ),
    ]),
  });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return {
    unmount,
    go: (to) =>
      act(async () => {
        router.history.push(to);
        await router.load();
      }),
  };
}
