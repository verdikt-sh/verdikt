import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID, serverWith } from "~/__tests__/server-state";
import { ConnectContainer } from "~/features/settings/connect.container";

const host = vi.hoisted(() => ({
  server: vi.fn<() => Promise<unknown>>(),
  connect: vi.fn<(input: unknown) => Promise<unknown>>(),
  disconnect: vi.fn<(input: unknown) => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
  choices: vi.fn<() => Promise<unknown>>(),
  notify: vi.fn(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: {
      get: () => host.server(),
      connect: (input: unknown) => host.connect(input),
    },
    deviceStorage: {
      choices: () => host.choices(),
      onlyOnServer: () => Promise.resolve({ moves: [] }),
      bringBack: () => new Promise(() => undefined),
    },
    sync: { disconnect: (input: unknown) => host.disconnect(input) },
    task: { list: () => Promise.resolve([]) },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: null }),
      set: (input: unknown) => host.setPreference(input),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

beforeEach(() => {
  host.server.mockReset();
  host.server.mockResolvedValue(serverWith(null));
  host.disconnect.mockReset();
  host.choices.mockReset();
  host.choices.mockResolvedValue({ scopes: [] });
  host.notify.mockReset();
  host.connect.mockReset();
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
});

async function connectWith(onConnected: () => void): Promise<void> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const root = createRootRoute({ component: () => <Outlet /> });
  const connect = createRoute({
    getParentRoute: () => root,
    path: "/settings/organization/connect",
    component: () => <ConnectContainer onConnected={onConnected} />,
  });
  const organisation = createRoute({
    getParentRoute: () => root,
    path: "/settings/organization",
    component: () => <p>Organization settings</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([connect, organisation]),
    history: createMemoryHistory({
      initialEntries: ["/settings/organization/connect"],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText("Server"), {
    target: { value: "verdikt.northwind.dev" },
  });
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "alex@northwind.dev" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "secret" },
  });
  fireEvent.submit(
    screen.getByRole("form", { name: "Connect with an existing account" }),
  );
}

it("shows the organisation it joined, then hands over", async () => {
  host.connect.mockResolvedValue({ orgId: NORTHWIND_ID });
  const onConnected = vi.fn<() => void>();

  await connectWith(onConnected);

  await waitFor(() => {
    expect(onConnected).toHaveBeenCalledOnce();
  });
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("stays on the form when the server refuses", async () => {
  host.connect.mockRejectedValue(new Error("refused"));
  const onConnected = vi.fn<() => void>();

  await connectWith(onConnected);

  expect(
    await screen.findByRole("button", { name: "Try again" }),
  ).toBeEnabled();
  expect(host.connect).toHaveBeenCalledOnce();
  expect(onConnected).not.toHaveBeenCalled();
});

const HELD_BY_ALEX = {
  orgId: NORTHWIND_ID,
  organisation: "Northwind",
  name: "Alex Martin",
  email: "alex@northwind.dev",
};

function refusedFor(data: object): ORPCError<string, unknown> {
  return new ORPCError("SERVER.OTHER_MEMBER", { data });
}

it("says the organisation is still connected as its member, and opens its page to disconnect it", async () => {
  host.server.mockResolvedValue(
    serverWith({ organisation: "Northwind" }, null),
  );
  host.connect.mockRejectedValue(refusedFor(HELD_BY_ALEX));

  await connectWith(vi.fn<() => void>());

  await waitFor(() => {
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Northwind is connected as Alex Martin. Disconnect it first.",
    );
  });
  fireEvent.click(screen.getByRole("button", { name: "Disconnect it first." }));

  expect(await screen.findByText("Organization settings")).toBeInTheDocument();
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("says whose work this Mac holds once the organisation has no session", async () => {
  host.connect.mockRejectedValue(refusedFor(HELD_BY_ALEX));

  await connectWith(vi.fn<() => void>());

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This Mac holds Alex Martin's work in Northwind. Sign in as alex@northwind.dev, or remove Northwind from this Mac first.",
  );
});

it("names the holder by their email when it does not know their name", async () => {
  host.connect.mockRejectedValue(refusedFor({ ...HELD_BY_ALEX, name: null }));

  await connectWith(vi.fn<() => void>());

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This Mac holds alex@northwind.dev's work in Northwind. Sign in as alex@northwind.dev,",
  );
});

it("removes the organisation through the disconnect dialog, then clears the error and keeps what was typed", async () => {
  host.connect.mockRejectedValue(refusedFor(HELD_BY_ALEX));
  host.disconnect.mockResolvedValue(null);

  await connectWith(vi.fn<() => void>());
  fireEvent.click(
    await screen.findByRole("button", {
      name: "remove Northwind from this Mac",
    }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Disconnect from Northwind?",
  });
  fireEvent.click(within(dialog).getByRole("button", { name: /^Disconnect/u }));

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith("SYNC.DISCONNECTED");
  });
  expect(host.disconnect).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND_ID,
    leavesBehind: false,
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Email")).toHaveValue("alex@northwind.dev");
  expect(screen.getByLabelText("Password")).toHaveValue("secret");
});

it("keeps the refusal and says so when the organisation cannot be removed", async () => {
  host.connect.mockRejectedValue(refusedFor(HELD_BY_ALEX));
  host.disconnect.mockRejectedValue(new Error("stuck"));

  await connectWith(vi.fn<() => void>());
  fireEvent.click(
    await screen.findByRole("button", {
      name: "remove Northwind from this Mac",
    }),
  );
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: /^Disconnect/u,
    }),
  );

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith("UNEXPECTED");
  });
  expect(screen.getByRole("alert")).toHaveTextContent("This Mac holds");
});

it.each([
  { what: "no holder", refusal: new ORPCError("SERVER.OTHER_MEMBER") },
  {
    what: "a holder it cannot read",
    refusal: refusedFor({ name: "Alex Martin" }),
  },
])(
  "says the generic refusal when the refusal carries $what",
  async ({ refusal }) => {
    host.connect.mockRejectedValue(refusal);

    await connectWith(vi.fn<() => void>());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong");
    expect(alert).not.toHaveTextContent("{");
  },
);

it("keeps the organisation and the refusal when the removal is cancelled", async () => {
  host.connect.mockRejectedValue(refusedFor(HELD_BY_ALEX));

  await connectWith(vi.fn<() => void>());
  fireEvent.click(
    await screen.findByRole("button", {
      name: "remove Northwind from this Mac",
    }),
  );
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Cancel",
    }),
  );

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.disconnect).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("This Mac holds");
});

it("offers no removal when it cannot read this Mac's connections", async () => {
  host.server.mockRejectedValue(new Error("host stuck"));
  host.connect.mockRejectedValue(refusedFor(HELD_BY_ALEX));

  await connectWith(vi.fn<() => void>());

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Something went wrong",
  );
  expect(
    screen.queryByRole("button", { name: /remove Northwind/iu }),
  ).not.toBeInTheDocument();
});

it("comes with the server of the organization to sign in to again", async () => {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <ConnectContainer
        server="https://verdikt.northwind.dev"
        onConnected={() => undefined}
      />
    </QueryClientProvider>,
  );

  expect(await screen.findByLabelText("Server")).toHaveValue(
    "https://verdikt.northwind.dev",
  );
});
