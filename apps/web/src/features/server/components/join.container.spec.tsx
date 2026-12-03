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
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { JoinContainer } from "~/features/server/join.container";
import { syncAnnouncementQuery } from "~/lib/host-queries";

const INVITATION = {
  kind: "invitation",
  state: "valid",
  organisation: { name: "Northwind" },
  server: { host: "verdikt.northwind.dev" },
  invitedBy: "Léa Moreau",
  email: null,
};

const PASSWORD = "staple-battery-horse";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  getAccessLink: vi.fn<() => Promise<unknown>>(),
  acceptAccessLink: vi.fn<(input: unknown) => Promise<null>>(),
  dismissAccessLink: vi.fn<() => Promise<null>>(),
  announcement: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: {
      get: () => host.get(),
      getAccessLink: () => host.getAccessLink(),
      acceptAccessLink: (input: unknown) => host.acceptAccessLink(input),
      dismissAccessLink: () => host.dismissAccessLink(),
    },
    sync: {
      mode: () => Promise.resolve({ mode: "solo" }),
      announcement: () => host.announcement(),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

beforeEach(() => {
  host.get.mockReset();
  host.get.mockResolvedValue({ connection: null });
  host.getAccessLink.mockReset();
  host.getAccessLink.mockResolvedValue({
    link: INVITATION,
    suggestedName: "Sam Rivera",
  });
  host.acceptAccessLink.mockReset();
  host.acceptAccessLink.mockResolvedValue(null);
  host.dismissAccessLink.mockReset();
  host.dismissAccessLink.mockResolvedValue(null);
  host.announcement.mockReset();
  host.announcement.mockResolvedValue({ tasks: 0, documents: 0, comments: 0 });
});

function openJoin(opened?: {
  kind: string;
  server: { host: string };
}): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const root = createRootRoute({ component: () => <Outlet /> });
  const join = createRoute({
    getParentRoute: () => root,
    path: "/join",
    component: JoinContainer,
  });
  const app = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <p>The app</p>,
  });
  const settings = createRoute({
    getParentRoute: () => root,
    path: "/settings/organization",
    loader: () => new Promise((resolve) => setTimeout(resolve, 50)),
    component: () => <p>Organization settings</p>,
  });
  const history = createMemoryHistory({ initialEntries: ["/"] });
  history.replace("/join", opened === undefined ? {} : { accessLink: opened });
  const router = createRouter({
    routeTree: root.addChildren([join, app, settings]),
    history,
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return queryClient;
}

async function createPassword(email = "sam@northwind.dev") {
  fireEvent.change(await screen.findByLabelText("Email"), {
    target: { value: email },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: PASSWORD },
  });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: PASSWORD },
  });
  fireEvent.click(
    screen.getByRole("button", { name: /Create password and join/ }),
  );
}

it("shows Verdikt's tile alone while it looks at the link", async () => {
  host.getAccessLink.mockReturnValue(new Promise(() => undefined));
  openJoin();

  expect(
    await screen.findByRole("main", { name: "Join an organization" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  expect(screen.queryByText("N")).not.toBeInTheDocument();
});

it("creates the password, then opens the app", async () => {
  openJoin();

  expect(
    await screen.findByRole("heading", { name: "Join Northwind" }),
  ).toBeInTheDocument();
  expect(screen.getByText("N")).toBeInTheDocument();
  await createPassword();

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(host.acceptAccessLink).toHaveBeenCalledExactlyOnceWith({
    email: "sam@northwind.dev",
    password: PASSWORD,
    name: "Sam Rivera",
  });
});

it("announces what joining shares with the organization, before and once the counts arrive, in the same box", async () => {
  const counts = Promise.withResolvers<unknown>();
  host.announcement.mockReturnValue(counts.promise);
  openJoin();

  const before = await screen.findByRole("note", {
    name: "Connecting shares what is already on this device",
  });
  expect(before).toHaveTextContent(
    "Your tasks, their documents and comments go to the server and become visible to everyone in Northwind.",
  );

  counts.resolve({ tasks: 65, documents: 236, comments: 168 });

  expect(
    await screen.findByText(
      /^Your 65 tasks, their 236 documents and 168 comments/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("note", {
      name: "Connecting shares what is already on this device",
    }),
  ).toBe(before);
});

it("keeps the announcement without numbers once the host fails to count", async () => {
  host.announcement.mockRejectedValue(new Error("the disk failed"));
  const queryClient = openJoin();

  await waitFor(() => {
    expect(
      queryClient.getQueryState(syncAnnouncementQuery().queryKey)?.status,
    ).toBe("error");
  });
  expect(
    screen.getByRole("note", {
      name: "Connecting shares what is already on this device",
    }),
  ).toHaveTextContent(
    "Your tasks, their documents and comments go to the server and become visible to everyone in Northwind.",
  );
});

it("goes back to the app when no link waits", async () => {
  host.getAccessLink.mockResolvedValue({ link: null });
  openJoin();

  expect(await screen.findByText("The app")).toBeInTheDocument();
});

it("forgets the link and goes back to the app on Not now", async () => {
  openJoin();

  fireEvent.click(await screen.findByRole("link", { name: "Not now" }));

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(host.dismissAccessLink).toHaveBeenCalledOnce();
});

it("shows under Email that the email already has an account", async () => {
  host.acceptAccessLink.mockRejectedValue(new ORPCError("SERVER.EMAIL_TAKEN"));
  openJoin();

  await createPassword();

  expect(
    await screen.findByText(
      "sam@northwind.dev already has an account on verdikt.northwind.dev. Connect with it in Settings › Organization.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(
    /already has an account/u,
  );
});

it("shows Connect's line when the server cannot be reached, and keeps the button", async () => {
  host.acceptAccessLink.mockRejectedValue(new ORPCError("SERVER.UNREACHABLE"));
  openJoin();

  await createPassword();

  expect(
    await screen.findByText(
      "Can't reach verdikt.northwind.dev. Check the address and your network, then try again.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Create password and join/ }),
  ).toBeEnabled();
});

it("reads the link again once the server says it was spent, and says so", async () => {
  host.acceptAccessLink.mockImplementation(() => {
    host.getAccessLink.mockResolvedValue({
      link: { ...INVITATION, state: "used", invitedBy: null },
    });
    return Promise.reject(new ORPCError("SERVER.ACCESS_LINK_SPENT"));
  });
  openJoin();

  await createPassword();

  expect(
    await screen.findByRole("heading", {
      name: "This invitation was already used",
    }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByText("N")).not.toBeInTheDocument();
});

it("forgets a used link and opens Settings, even while Settings loads", async () => {
  host.getAccessLink.mockResolvedValue({
    link: { ...INVITATION, state: "used", invitedBy: null },
  });
  host.dismissAccessLink.mockImplementation(() => {
    host.getAccessLink.mockResolvedValue({ link: null });
    return Promise.resolve(null);
  });
  openJoin();

  fireEvent.click(
    await screen.findByRole("link", { name: "Open Settings › Organization" }),
  );

  expect(await screen.findByText("Organization settings")).toBeInTheDocument();
  expect(host.dismissAccessLink).toHaveBeenCalledOnce();
});

it("lets a connected app go back to Verdikt from a spent link", async () => {
  host.get.mockResolvedValue({
    connection: {
      organisation: { name: "Northwind" },
      server: {
        origin: "https://verdikt.northwind.dev",
        host: "verdikt.northwind.dev",
      },
      account: { email: "alex@northwind.dev", role: "admin", name: null },
      link: "reachable",
      incompatibility: null,
    },
  });
  host.getAccessLink.mockResolvedValue({
    link: { ...INVITATION, state: "expired", invitedBy: null },
  });
  openJoin();

  fireEvent.click(await screen.findByRole("link", { name: "Back to Verdikt" }));

  expect(await screen.findByText("The app")).toBeInTheDocument();
});

it("says the server could not be reached, then looks again on Try again", async () => {
  host.getAccessLink.mockRejectedValue(new ORPCError("SERVER.UNREACHABLE"));
  openJoin();

  expect(
    await screen.findByRole("heading", { name: "Can't reach the server." }),
  ).toBeInTheDocument();
  host.getAccessLink.mockResolvedValue({
    link: INVITATION,
    suggestedName: "Sam Rivera",
  });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(
    await screen.findByRole("heading", { name: "Join Northwind" }),
  ).toBeInTheDocument();
});

it("says why it cannot open the link when the versions do not go together", async () => {
  host.getAccessLink.mockRejectedValue(new ORPCError("SERVER.APP_TOO_OLD"));
  openJoin();

  expect(
    await screen.findByRole("heading", { name: "Can't open this link" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "The server needs a newer Verdikt. Update Verdikt, then try again.",
    ),
  ).toBeInTheDocument();
});

it("words a reset link the server could not be asked about as a reset of the host it opened", async () => {
  host.getAccessLink.mockRejectedValue(new ORPCError("SERVER.UNREACHABLE"));
  openJoin({ kind: "reset", server: { host: "verdikt.northwind.dev" } });

  expect(
    await screen.findByRole("heading", {
      name: "Can't reach verdikt.northwind.dev.",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("main", { name: "Choose a new password" }),
  ).toBeInTheDocument();
});

it("names the host it opened when the versions do not go together", async () => {
  host.getAccessLink.mockRejectedValue(new ORPCError("SERVER.APP_TOO_OLD"));
  openJoin({ kind: "invitation", server: { host: "verdikt.northwind.dev" } });

  expect(
    await screen.findByText(
      "verdikt.northwind.dev needs a newer Verdikt. Update Verdikt, then try again.",
    ),
  ).toBeInTheDocument();
});

it("says your organization on a spent link it knows no organization of", async () => {
  host.getAccessLink.mockResolvedValue({
    link: {
      ...INVITATION,
      state: "expired",
      organisation: null,
      invitedBy: null,
    },
  });
  openJoin();

  expect(
    await screen.findByText(
      "It expired or was cancelled. Ask an admin of your organization for a new one.",
    ),
  ).toBeInTheDocument();
});
