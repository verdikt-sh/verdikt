import type { TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  toolConversation,
  toolGroups,
  toolRepoId,
  toolSummary,
} from "~/__tests__/tools";
import { ToolSourceContainer } from "~/features/reader/tool-source.container";
import { useShownToolDetail } from "~/hooks/use-shown-tool-detail";
import { useToolOnScreen } from "~/hooks/use-tool-on-screen";
import { validateToolEditSearch } from "~/lib/tool-ref";

const host = vi.hoisted(() => ({
  get: vi.fn<(input: unknown) => Promise<never>>(),
}));

const TALK = toolConversation();

const TASKS: TaskList = {
  tasks: [],
  automationRuns: [],
  flowConversations: [],
  toolConversations: [TALK],
};

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      groups: () =>
        Promise.resolve(
          toolGroups({ platform: [toolSummary({ name: TALK.toolName })] }),
        ),
      get: (input) => host.get(input),
    },
    task: { list: () => Promise.resolve(TASKS) },
  });
});

function Panel() {
  useShownToolDetail(useToolOnScreen().listed);
  return <ToolSourceContainer />;
}

it("reads the tool once for the script and the panel around it", async () => {
  host.get.mockReturnValue(new Promise<never>(() => undefined));
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/flows/tools/edit/$",
        validateSearch: validateToolEditSearch,
        component: Panel,
      }),
    ]),
    history: createMemoryHistory({
      initialEntries: [
        `/flows/tools/edit/${TALK.toolName}?conversation=${TALK.task.id}`,
      ],
    }),
  });
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  await vi.waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });
  expect(host.get.mock.calls).toEqual([
    [
      {
        repoId: toolRepoId("platform"),
        name: TALK.toolName,
        conversationId: TALK.task.id,
      },
    ],
  ]);
});
