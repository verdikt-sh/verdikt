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

import {
  NORTHWIND_ID,
  SHOWING_NORTHWIND,
  serverWith,
} from "~/__tests__/server-state";
import { JoinContainer } from "~/features/server/join.container";

const INVITATION = {
  kind: "invitation",
  state: "valid",
  organisation: { name: "Northwind" },
  server: {
    host: "verdikt.northwind.dev",
    origin: "https://verdikt.northwind.dev",
  },
  invitedBy: "Léa Moreau",
  email: null,
  copiesConversations: false,
  sendRules: null,
};

const PASSWORD = "staple-battery-horse";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  getAccessLink: vi.fn<() => Promise<unknown>>(),
  acceptAccessLink: vi.fn<(input: unknown) => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<null>>(),
  dismissAccessLink: vi.fn<() => Promise<null>>(),
  disconnect: vi.fn<(input: unknown) => Promise<unknown>>(),
  choices: vi.fn<() => Promise<unknown>>(),
  notify: vi.fn(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    preference: {
      get: () => Promise.resolve(SHOWING_NORTHWIND),
      set: (input: unknown) => host.setPreference(input),
    },
    server: {
      get: () => host.get(),
      getAccessLink: () => host.getAccessLink(),
      acceptAccessLink: (input: unknown) => host.acceptAccessLink(input),
      dismissAccessLink: () => host.dismissAccessLink(),
    },
    sync: {
      mode: () => Promise.resolve({ mode: "solo" }),
      disconnect: (input: unknown) => host.disconnect(input),
    },
    task: { list: () => Promise.resolve([]) },
    deviceStorage: {
      choices: () => host.choices(),
      onlyOnServer: () => Promise.resolve({ moves: [] }),
      bringBack: () => new Promise(() => undefined),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

beforeEach(() => {
  host.get.mockReset();
  host.get.mockResolvedValue(serverWith(null));
  host.getAccessLink.mockReset();
  host.getAccessLink.mockResolvedValue({
    link: INVITATION,
    suggestedName: "Sam Rivera",
  });
  host.acceptAccessLink.mockReset();
  host.acceptAccessLink.mockResolvedValue({ orgId: NORTHWIND_ID });
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
  host.dismissAccessLink.mockReset();
  host.dismissAccessLink.mockResolvedValue(null);
  host.disconnect.mockReset();
  host.choices.mockReset();
  host.choices.mockResolvedValue({ scopes: [] });
  host.notify.mockReset();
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
  expect(host.setPreference).toHaveBeenCalledExactlyOnceWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("announces nothing of what is on this device, since joining shares no Personal task", async () => {
  openJoin();

  expect(
    await screen.findByRole("button", { name: /^Create password and join/u }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
  expect(document.body).toHaveTextContent(
    /^\+NJoin NorthwindLéa Moreau invited you to Northwind on verdikt\.northwind\.dev\. Create your password to sign in\.EmailYour namePasswordConfirm passwordWhat is sent to Northwind.*under Storage\.Create password and join⌘↵Not now$/u,
  );
  expect(document.body).toHaveTextContent("Personal tasks are never sent.");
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
  host.get.mockResolvedValue(
    serverWith({
      organisation: { name: "Northwind" },
      server: {
        origin: "https://verdikt.northwind.dev",
        host: "verdikt.northwind.dev",
      },
      account: { email: "alex@northwind.dev", role: "admin", name: null },
      link: "reachable",
      incompatibility: null,
    }),
  );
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

const CONNECTED_AS_ALEX = {
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: {
    email: "alex@northwind.dev",
    role: "member",
    name: "Alex Martin",
  },
  link: "reachable",
  incompatibility: null,
};

const HELD_BY_ALEX = {
  orgId: NORTHWIND_ID,
  organisation: "Northwind",
  name: "Alex Martin",
  email: "alex@northwind.dev",
};

function forgetsTheLink(): void {
  host.dismissAccessLink.mockImplementation(() => {
    host.getAccessLink.mockResolvedValue({ link: null });
    return Promise.resolve(null);
  });
}

it("says this Mac is already in the organisation of an invitation, as whom, and offers no form", async () => {
  host.get.mockResolvedValue(serverWith(CONNECTED_AS_ALEX));
  openJoin();

  expect(
    await screen.findByRole("heading", { name: "You're already in Northwind" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Alex Martin")).toBeInTheDocument();
  expect(screen.getByText("alex@northwind.dev")).toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
  expect(host.acceptAccessLink).not.toHaveBeenCalled();
});

it("forgets the link and goes back to the app from the already connected screen", async () => {
  host.get.mockResolvedValue(serverWith(CONNECTED_AS_ALEX));
  forgetsTheLink();
  openJoin();

  fireEvent.click(
    await screen.findByRole("button", { name: /Back to Verdikt/u }),
  );

  expect(await screen.findByText("The app")).toBeInTheDocument();
  expect(host.dismissAccessLink).toHaveBeenCalledOnce();
});

it("forgets the link and opens the organisation in Settings from the already connected screen", async () => {
  host.get.mockResolvedValue(serverWith(CONNECTED_AS_ALEX, null));
  forgetsTheLink();
  openJoin();

  fireEvent.click(
    await screen.findByRole("button", { name: "Open Settings › Organization" }),
  );

  expect(await screen.findByText("Organization settings")).toBeInTheDocument();
  expect(host.dismissAccessLink).toHaveBeenCalledOnce();
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("shows the form for a link to another server than the one this Mac is connected to", async () => {
  host.get.mockResolvedValue(
    serverWith({
      ...CONNECTED_AS_ALEX,
      server: { origin: "https://verdikt.acme.dev", host: "verdikt.acme.dev" },
    }),
  );
  openJoin();

  expect(
    await screen.findByRole("heading", { name: "Join Northwind" }),
  ).toBeInTheDocument();
});

it("shows the form for a link whose origin it could not read", async () => {
  host.get.mockResolvedValue(serverWith(CONNECTED_AS_ALEX));
  host.getAccessLink.mockResolvedValue({
    link: { ...INVITATION, server: { ...INVITATION.server, origin: null } },
  });
  openJoin();

  expect(
    await screen.findByRole("heading", { name: "Join Northwind" }),
  ).toBeInTheDocument();
});

it.each([
  {
    whose: "the connected member, whatever the case",
    email: "Alex@Northwind.dev",
  },
  { whose: "no one it knows", email: null },
])("lets a reset link for $whose choose a new password", async ({ email }) => {
  host.get.mockResolvedValue(serverWith(CONNECTED_AS_ALEX));
  host.getAccessLink.mockResolvedValue({
    link: { ...INVITATION, kind: "reset", invitedBy: null, email },
  });
  openJoin();

  expect(
    await screen.findByRole("heading", { name: "Choose a new password" }),
  ).toBeInTheDocument();
});

it("says a reset link for another member is for another account", async () => {
  host.get.mockResolvedValue(serverWith(CONNECTED_AS_ALEX));
  host.getAccessLink.mockResolvedValue({
    link: {
      ...INVITATION,
      kind: "reset",
      invitedBy: null,
      email: "sam@northwind.dev",
    },
  });
  openJoin();

  expect(
    await screen.findByRole("heading", {
      name: "This reset link is for another account",
    }),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
});

it("keeps what was typed and says whose work this Mac holds once the core refuses the new member", async () => {
  host.acceptAccessLink.mockRejectedValue(
    new ORPCError("SERVER.OTHER_MEMBER", { data: HELD_BY_ALEX }),
  );
  openJoin();

  await createPassword();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Your account is ready, but this Mac still holds Alex Martin's work in Northwind. Remove Northwind from this Mac, then connect as sam@northwind.dev in Settings › Organization.",
  );
  expect(screen.getByLabelText("Email")).toHaveValue("sam@northwind.dev");
  expect(screen.getByLabelText("Your name")).toHaveValue("Sam Rivera");
  expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to Verdikt" })).toBeVisible();
});

it("says the new password is set when the core refuses another member's reset link", async () => {
  host.getAccessLink.mockResolvedValue({
    link: {
      ...INVITATION,
      kind: "reset",
      invitedBy: null,
      email: "sam@northwind.dev",
    },
  });
  host.acceptAccessLink.mockRejectedValue(
    new ORPCError("SERVER.OTHER_MEMBER", { data: HELD_BY_ALEX }),
  );
  openJoin();

  fireEvent.change(await screen.findByLabelText("Password"), {
    target: { value: PASSWORD },
  });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: PASSWORD },
  });
  fireEvent.click(
    screen.getByRole("button", { name: /Save password and sign in/u }),
  );

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Your new password is set, but this Mac still holds Alex Martin's work in Northwind. Remove Northwind from this Mac, then connect as sam@northwind.dev in Settings › Organization.",
  );
});

it("removes the organisation, then forgets the link and opens Settings › Organization", async () => {
  host.acceptAccessLink.mockRejectedValue(
    new ORPCError("SERVER.OTHER_MEMBER", { data: HELD_BY_ALEX }),
  );
  host.disconnect.mockResolvedValue(null);
  forgetsTheLink();
  openJoin();

  await createPassword();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Remove Northwind from this Mac",
    }),
  );
  fireEvent.click(
    within(
      await screen.findByRole("dialog", { name: "Disconnect from Northwind?" }),
    ).getByRole("button", { name: /^Disconnect/u }),
  );

  expect(await screen.findByText("Organization settings")).toBeInTheDocument();
  expect(host.disconnect).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND_ID,
    leavesBehind: false,
  });
  expect(host.notify).toHaveBeenCalledExactlyOnceWith("SYNC.DISCONNECTED");
  expect(host.dismissAccessLink).toHaveBeenCalledOnce();
});

it("keeps the refused form when the removal is cancelled", async () => {
  host.acceptAccessLink.mockRejectedValue(
    new ORPCError("SERVER.OTHER_MEMBER", { data: HELD_BY_ALEX }),
  );
  openJoin();

  await createPassword();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Remove Northwind from this Mac",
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
  expect(screen.getByRole("alert")).toHaveTextContent("Your account is ready");
});

it("says the organisation is still connected as its member when the core refuses for it", async () => {
  host.get.mockResolvedValue(
    serverWith(
      {
        ...CONNECTED_AS_ALEX,
        server: {
          origin: "https://northwind.example",
          host: "northwind.example",
        },
      },
      null,
    ),
  );
  host.acceptAccessLink.mockRejectedValue(
    new ORPCError("SERVER.OTHER_MEMBER", { data: HELD_BY_ALEX }),
  );
  forgetsTheLink();
  openJoin();

  await createPassword();
  fireEvent.click(
    await screen.findByRole("button", { name: "Disconnect it first." }),
  );

  expect(await screen.findByText("Organization settings")).toBeInTheDocument();
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("shows neither the form nor the already connected screen until it knows this Mac's connections", async () => {
  const server = Promise.withResolvers<unknown>();
  host.get.mockReturnValue(server.promise);
  openJoin();

  expect(await screen.findByText("N")).toBeInTheDocument();
  expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  server.resolve(serverWith(CONNECTED_AS_ALEX));

  expect(
    await screen.findByRole("heading", { name: "You're already in Northwind" }),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
});

it("still shows the form when it cannot read this Mac's connections", async () => {
  host.get.mockRejectedValue(new Error("host stuck"));
  openJoin();

  expect(
    await screen.findByRole("heading", { name: "Join Northwind" }),
  ).toBeInTheDocument();
});

it("offers no removal when the core refuses and this Mac's connections could not be read", async () => {
  host.get.mockRejectedValue(new Error("host stuck"));
  host.acceptAccessLink.mockRejectedValue(
    new ORPCError("SERVER.OTHER_MEMBER", { data: HELD_BY_ALEX }),
  );
  openJoin();

  await createPassword();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Something went wrong",
  );
  expect(
    screen.queryByRole("button", { name: "Remove Northwind from this Mac" }),
  ).not.toBeInTheDocument();
});

function whatIsSent(): (string | null)[] {
  return within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((item) => item.textContent);
}

it("lists what the rules of the organization send, before joining it", async () => {
  host.getAccessLink.mockResolvedValue({
    link: {
      ...INVITATION,
      copiesConversations: true,
      sendRules: [
        { kind: "documents", rule: "choice" },
        { kind: "costs", rule: "never" },
        { kind: "conversations", rule: "required" },
      ],
    },
    suggestedName: null,
  });
  openJoin();

  const sent = await screen.findByRole("region", {
    name: "What is sent to Northwind",
  });
  expect(sent).not.toHaveTextContent("These are the usual rules");
  expect(whatIsSent()).toEqual([
    "Tasks, comments and labelsThe shared board is made of them. Their activity goes too, and a private copy of your automations.Always",
    "DocumentsEvery member can read them.Your choice, on",
    "ConversationsOnly their author can read them.Always",
    expect.stringMatching(/^Subagents and large results.*Your choice, off$/u),
    expect.stringMatching(/^Skill and flow uses.*Always$/u),
    expect.stringMatching(/^Frictions.*Always$/u),
    expect.stringMatching(/^Load of the computer.*Your choice, off$/u),
  ]);
});

it("says the usual rules when the server tells none, without the conversations it does not copy", async () => {
  openJoin();

  expect(
    await screen.findByText(/^These are the usual rules/u),
  ).toBeInTheDocument();
  expect(whatIsSent()).toHaveLength(6);
  expect(screen.queryByText("Conversations")).not.toBeInTheDocument();
});

it.each([
  { kind: "invitation", isSaid: false },
  { kind: "reset", isSaid: true },
] as const)(
  "says earlier choices apply again only to who may have been in it before ($kind)",
  async ({ kind, isSaid }) => {
    host.getAccessLink.mockResolvedValue({
      link: { ...INVITATION, kind },
      suggestedName: null,
    });
    openJoin();

    const sent = await screen.findByRole("region", {
      name: "What is sent to Northwind",
    });
    expect(
      within(sent).queryAllByText(/your choices there apply again\./u),
    ).toHaveLength(isSaid ? 1 : 0);
  },
);
