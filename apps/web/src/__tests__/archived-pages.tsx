import type { Server } from "@repo/sdk";
import type { ArchivedTaskRead, ArchivedTaskView } from "@repo/sdk/archive";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  type AnyRouter,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  type RouterHistory,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";

import { CONNECTED_TO_NORTHWIND } from "~/__tests__/server-state";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  type ArchivedOrigin,
  validateArchivedOrigin,
} from "~/lib/archived-origin";
import {
  archivedSearchMiddlewares,
  validateArchivedSearch,
} from "~/lib/archived-search";
import { type StepSearch, validateStepSearch } from "~/lib/step-link";

export const ARCHIVED_TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

export const WRITE_SESSION_ID = "0190a4c0-0000-7000-8000-000000000011";

export const ARCHIVED_TASK: ArchivedTaskView = {
  id: ARCHIVED_TASK_ID,
  title: "Rename the export button",
  repoName: "website",
  branch: "verdikt/rename-the-export-button",
  orgId: null,
  files: "gone",
  archivedAt: "2026-11-12T12:00:00.000Z",
  sessions: [
    {
      id: WRITE_SESSION_ID,
      title: "Write the label",
      agent: "claude",
      lastActiveAt: "2026-11-12T11:00:00.000Z",
      hasConversation: true,
    },
  ],
  flowConversation: null,
  toolConversation: null,
};

export async function serverShowingTheTask(
  read: Promise<ArchivedTaskRead>,
): Promise<Server> {
  return { ...CONNECTED_TO_NORTHWIND, shown: (await read)?.orgId ?? null };
}

export function openArchivedPage({
  at,
  path,
  screen,
}: {
  at: string;
  path: string;
  screen: ReactNode;
}): Pick<AnyRouter, "navigate" | "state"> & { history: RouterHistory } {
  const root = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="title" />
            <HeaderSlot name="actions" />
          </header>
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => root,
    id: "_app",
    component: Outlet,
  });
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    routeTree: root.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: at,
          validateSearch: (
            search: StepSearch & ArchivedOrigin & SearchSchemaInput,
          ) => ({
            ...validateStepSearch(search),
            ...validateArchivedOrigin(search),
          }),
          component: () => screen,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/archived/",
          validateSearch: validateArchivedSearch,
          search: { middlewares: archivedSearchMiddlewares },
          component: () => <p>Archived list</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/automations/",
          component: () => <p>Automations</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/automations/$automationId",
          component: () => <p>Automation</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId",
          component: () => <p>Live task</p>,
        }),
      ]),
    ]),
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
