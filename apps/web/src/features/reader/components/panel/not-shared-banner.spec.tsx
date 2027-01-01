import type { DocumentSharing, Server, Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as Component from "~/features/reader/components/panel/not-shared-banner";
import type * as HostQueries from "~/lib/host-queries";

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const ORG_ID = "0190a4c0-0000-7000-8000-0000000000bb";

const host = vi.hoisted(() => ({
  sharing: vi.fn<(input: { taskId: string }) => Promise<DocumentSharing>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const server = {
    connections: [
      {
        orgId: "0190a4c0-0000-7000-8000-0000000000bb",
        organisation: { name: "Northwind" },
        server: { origin: "https://verdikt.northwind.dev", host: "northwind" },
        account: { email: "ada@northwind.dev", role: "member", name: null },
        link: "reachable",
        incompatibility: null,
      },
    ],
    shown: null,
  } as Server;
  return fakeHost({
    server: { get: () => Promise.resolve(server) },
    document: { sharing: host.sharing },
  });
});

let NotSharedBanner: typeof Component.NotSharedBanner;
let queries: typeof HostQueries;

beforeEach(async () => {
  host.sharing.mockReset();
  host.sharing.mockResolvedValue({
    items: [
      { name: "spec.pdf", kind: "pdf", notShared: "kind", maxBytes: 1024 },
    ],
  });
  vi.resetModules();
  ({ NotSharedBanner } =
    await import("~/features/reader/components/panel/not-shared-banner"));
  queries = await import("~/lib/host-queries");
});

function renderBanner(orgId: string | null, name: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const task = { id: TASK_ID, orgId } as Task;
  client.setQueryData<TaskList>(queries.taskListQuery().queryKey, {
    tasks: [task],
    flowConversations: [],
    toolConversations: [],
  });
  render(
    <QueryClientProvider client={client}>
      <NotSharedBanner taskId={TASK_ID} name={name} />
    </QueryClientProvider>,
  );
}

it("says a file is not shared, naming the organisation that does not keep its kind", async () => {
  renderBanner(ORG_ID, "spec.pdf");

  expect(
    await screen.findByText("Not shared: PDFs are not kept by Northwind."),
  ).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Comments still go, with the passage they quote.",
  );
});

it("shows nothing for a file the organisation keeps", async () => {
  renderBanner(ORG_ID, "plan.md");

  await vi.waitFor(() => {
    expect(host.sharing).toHaveBeenCalledWith({ taskId: TASK_ID });
  });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("shows nothing and asks nothing for a solo task", async () => {
  renderBanner(null, "spec.pdf");

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(host.sharing).not.toHaveBeenCalled();
});
