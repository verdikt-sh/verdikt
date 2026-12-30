import { ORPCError } from "@orpc/client";
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderAt } from "~/__tests__/render-at";
import {
  NORTHWIND_ID,
  SHOWING_NORTHWIND,
  serverWith,
} from "~/__tests__/server-state";
import { OrganizationContainer } from "~/features/settings/organization.container";
import { OrganizationsContainer } from "~/features/settings/organizations.container";
import { serverQuery } from "~/lib/host-queries";

const CONNECTION = {
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "reachable",
  copiesConversations: true,
};

const NAMED = {
  ...CONNECTION,
  account: { ...CONNECTION.account, name: "Alex Martin" },
};

const THIS_MAC = {
  id: "this-device",
  name: "MacBook Pro 14″",
  appVersion: "0.1.0",
  signedInAt: "2026-11-02T09:00:00.000Z",
  lastActiveAt: "2026-11-02T09:00:00.000Z",
  current: true,
};

const MAC_MINI = {
  id: "mac-mini",
  name: "Mac mini (office)",
  appVersion: "0.1.0",
  signedInAt: "2026-10-14T09:00:00.000Z",
  lastActiveAt: "2026-11-11T09:00:00.000Z",
  current: false,
};

const MEMBERS = [
  {
    id: "marie",
    name: "Marie Dubois",
    email: "marie@northwind.dev",
    role: "owner",
    deviceCount: 2,
    you: false,
  },
  {
    id: "alex",
    name: "Alex Martin",
    email: "alex@northwind.dev",
    role: "admin",
    deviceCount: 2,
    you: true,
  },
  {
    id: "thomas",
    name: "Thomas Petit",
    email: "thomas@northwind.dev",
    role: "member",
    deviceCount: 2,
    you: false,
  },
];

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  connect: vi.fn<(input: unknown) => Promise<unknown>>(),
  current: null as string | null,
  setPreference: vi.fn<(input: unknown) => Promise<null>>(),
  check: vi.fn<() => Promise<null>>(),
  listDevices: vi.fn<() => Promise<unknown>>(),
  signOutDevice: vi.fn<(input: unknown) => Promise<null>>(),
  listMembers: vi.fn<() => Promise<unknown>>(),
  removeMember: vi.fn<(input: unknown) => Promise<unknown>>(),
  createInvitationLink: vi.fn<() => Promise<unknown>>(),
  createResetLink: vi.fn<(input: unknown) => Promise<unknown>>(),
  renameAccount: vi.fn<(input: unknown) => Promise<null>>(),
  notify: vi.fn(),
  syncStatus: vi.fn<() => Promise<unknown>>(),
  never: () => new Promise(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    preference: {
      get: () =>
        Promise.resolve({
          ...SHOWING_NORTHWIND,
          currentOrganisation: host.current,
        }),
      set: (input: unknown) => host.setPreference(input),
    },
    server: {
      get: () => host.get(),
      connect: (input: unknown) => host.connect(input),
      check: () => host.check(),
      listDevices: () => host.listDevices(),
      signOutDevice: (input: unknown) => host.signOutDevice(input),
      listMembers: () => host.listMembers(),
      removeMember: (input: unknown) => host.removeMember(input),
      createInvitationLink: () => host.createInvitationLink(),
      createResetLink: (input: unknown) => host.createResetLink(input),
      resetMemberPassword: host.never,
      renameAccount: (input: unknown) => host.renameAccount(input),
      revokeAccessLink: () => Promise.resolve(null),
    },
    sync: {
      mode: () => Promise.resolve("solo"),
      status: () => host.syncStatus(),
      disconnect: host.never,
    },
    export: { run: host.never, reveal: host.never },
    serverUpdate: { read: () => Promise.resolve(null) },
  };
  return fakeHost(client as never);
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

beforeEach(() => {
  host.get.mockReset();
  host.get.mockResolvedValue(serverWith(null));
  host.current = NORTHWIND_ID;
  host.setPreference.mockReset();
  host.setPreference.mockImplementation(() => {
    host.current = NORTHWIND_ID;
    return Promise.resolve(null);
  });
  host.connect.mockReset();
  host.check.mockReset();
  host.check.mockResolvedValue(null);
  host.listDevices.mockReset();
  host.listDevices.mockResolvedValue({ devices: [THIS_MAC, MAC_MINI] });
  host.signOutDevice.mockReset();
  host.listMembers.mockReset();
  host.listMembers.mockResolvedValue({ members: MEMBERS });
  host.removeMember.mockReset();
  host.createInvitationLink.mockReset();
  host.createInvitationLink.mockReturnValue(new Promise(() => undefined));
  host.createResetLink.mockReset();
  host.renameAccount.mockReset();
  host.renameAccount.mockResolvedValue(null);
  host.createResetLink.mockReturnValue(new Promise(() => undefined));
  host.notify.mockReset();
  host.syncStatus.mockReset();
  host.syncStatus.mockResolvedValue({
    orgId: NORTHWIND_ID,
    status: { state: "synced" },
    next: 1,
  });
});

let leavePage = (): void => undefined;

function renderOrganization() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { unmount } = renderAt({
    path: "/settings/organizations/$orgId",
    at: `/settings/organizations/${NORTHWIND_ID}`,
    queryClient,
    screen: (
      <OrganizationContainer
        orgId={NORTHWIND_ID}
        uploadWhenShown={<p>Upload slot</p>}
      />
    ),
    others: { "/settings/organizations": <OrganizationsContainer /> },
  });
  leavePage = unmount;
  return { queryClient };
}

async function connectWith(values: {
  server: string;
  email?: string;
  password?: string;
}) {
  fireEvent.change(await screen.findByLabelText("Server"), {
    target: { value: values.server },
  });
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: values.email ?? "alex@northwind.dev" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: values.password ?? "correct-horse" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Connect|Try again/ }));
}

it("renders nothing until the host says whether the app is connected", () => {
  host.get.mockReturnValue(new Promise(() => undefined));
  renderOrganization();

  expect(screen.queryByRole("heading")).not.toBeInTheDocument();
});

it("connects, then opens the page of the organisation it joined", async () => {
  host.current = null;
  host.connect.mockImplementation(() => {
    host.get.mockResolvedValue(serverWith(CONNECTION));
    return Promise.resolve({ orgId: NORTHWIND_ID });
  });
  renderOrganization();

  await connectWith({ server: "verdikt.northwind.dev" });

  expect(
    await screen.findByRole("heading", { level: 1, name: "Northwind" }),
  ).toBeInTheDocument();
  expect(host.connect).toHaveBeenCalledExactlyOnceWith({
    server: "verdikt.northwind.dev",
    email: "alex@northwind.dev",
    password: "correct-horse",
  });
  expect(host.setPreference).toHaveBeenCalledExactlyOnceWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("waits for the server read in flight before leaving a page whose organisation it does not know yet", async () => {
  const read = Promise.withResolvers<unknown>();
  host.get.mockReturnValue(read.promise);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(serverQuery().queryKey, serverWith(null) as never);
  void queryClient.query({ ...serverQuery(), staleTime: 0 });
  renderAt({
    path: "/settings/organizations/$orgId",
    at: `/settings/organizations/${NORTHWIND_ID}`,
    queryClient,
    screen: (
      <OrganizationContainer
        orgId={NORTHWIND_ID}
        uploadWhenShown={<p>Upload slot</p>}
      />
    ),
    others: { "/settings/organizations": <OrganizationsContainer /> },
  });
  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });

  read.resolve(serverWith(CONNECTION));

  expect(
    await screen.findByRole("heading", { level: 1, name: "Northwind" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { level: 1, name: "Organizations" }),
  ).not.toBeInTheDocument();
});

it("accepts an email pasted with a space after it, and sends it without the space", async () => {
  host.current = null;
  host.connect.mockImplementation(() => {
    host.get.mockResolvedValue(serverWith(CONNECTION));
    return Promise.resolve({ orgId: NORTHWIND_ID });
  });
  renderOrganization();

  await connectWith({
    server: "verdikt.northwind.dev",
    email: "alex@northwind.dev ",
  });

  await waitFor(() => {
    expect(host.connect).toHaveBeenCalledExactlyOnceWith({
      server: "verdikt.northwind.dev",
      email: "alex@northwind.dev",
      password: "correct-horse",
    });
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it.each([
  {
    code: "SERVER.UNREACHABLE",
    field: "Server",
    text: "Can't reach verdikt.northwind.dev. Check the address and your network, then try again.",
  },
  {
    code: "SERVER.ADDRESS_INVALID",
    field: "Server",
    text: "Enter your server's address, such as https://verdikt.your-company.com.",
  },
  {
    code: "SERVER.APP_TOO_OLD",
    field: "Server",
    text: "verdikt.northwind.dev needs a newer Verdikt. Update Verdikt, then try again.",
  },
  {
    code: "SERVER.TOO_OLD",
    field: "Server",
    text: "verdikt.northwind.dev runs a server too old for this Verdikt. An admin has to update it.",
  },
  {
    code: "SERVER.SIGN_IN_REFUSED",
    field: "Email",
    text: "Wrong email or password for verdikt.northwind.dev. Your account has to exist on this server: if you have none, ask an admin for an access link.",
  },
  {
    code: "SERVER.SIGN_IN_REFUSED",
    field: "Password",
    text: "Wrong email or password for verdikt.northwind.dev.",
  },
  {
    code: "SERVER.EMAIL_INVALID",
    field: "Email",
    text: "This is not a valid email address.",
  },
])(
  "says $code under $field, with the host the user typed",
  async ({ code, field, text }) => {
    host.connect.mockRejectedValue(new ORPCError(code));
    renderOrganization();

    await connectWith({ server: "https://verdikt.northwind.dev/" });

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.getByLabelText(field)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByRole("button", { name: /^Try again/ })).toBeEnabled();
  },
);

it("says the keychain refused in the form's foot", async () => {
  host.connect.mockRejectedValue(new ORPCError("SERVER.KEYCHAIN_UNAVAILABLE"));
  renderOrganization();

  await connectWith({ server: "verdikt.northwind.dev" });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Verdikt can't keep your sign-in in the keychain, so it did not connect.",
  );
});

it("says in the form's foot that the server refused too many attempts", async () => {
  host.connect.mockRejectedValue(new ORPCError("SERVER.TOO_MANY_ATTEMPTS"));
  renderOrganization();

  await connectWith({ server: "verdikt.northwind.dev" });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Too many attempts. Wait a moment, then try again.",
  );
  expect(screen.getByLabelText("Email")).not.toHaveAttribute(
    "aria-invalid",
    "true",
  );
});

it("says something went wrong for a failure it has no words for", async () => {
  host.connect.mockRejectedValue(new Error("lost"));
  renderOrganization();

  await connectWith({ server: "verdikt.northwind.dev" });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Something went wrong",
  );
});

it("asks for the address, without calling the server, when Server is empty", async () => {
  renderOrganization();

  await connectWith({ server: "  " });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Enter your server's address, such as https://verdikt.your-company.com.",
  );
  expect(host.connect).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: /^Connect/ })).toBeEnabled();
});

it.each([
  {
    fault: "an empty email",
    values: { email: "  " },
    field: "Email",
    other: "Password",
    text: "Enter your email.",
  },
  {
    fault: "an empty password",
    values: { password: "" },
    field: "Password",
    other: "Email",
    text: "Enter your password.",
  },
  {
    fault: "an email without a domain",
    values: { email: "alex@northwind" },
    field: "Email",
    other: "Password",
    text: "This is not a valid email address.",
  },
])(
  "points at $fault, without calling the server",
  async ({ values, field, other, text }) => {
    renderOrganization();

    await connectWith({ server: "verdikt.northwind.dev", ...values });

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.getByLabelText(field)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText(other)).not.toHaveAttribute("aria-invalid");
    expect(host.connect).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Connect/ })).toBeEnabled();
  },
);

it("says something went wrong when the server refused the sign-in for a reason it gave no words for", async () => {
  host.connect.mockRejectedValue(new ORPCError("SERVER.SIGN_IN_FAILED"));
  renderOrganization();

  await connectWith({ server: "verdikt.northwind.dev" });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Something went wrong while signing in to verdikt.northwind.dev. Try again, or ask an admin to check the server.",
  );
  expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
  expect(screen.getByLabelText("Password")).not.toHaveAttribute("aria-invalid");
});

it("keeps Try again when a field is left empty after a failed attempt", async () => {
  host.connect.mockRejectedValueOnce(new ORPCError("SERVER.UNREACHABLE"));
  renderOrganization();
  await connectWith({ server: "verdikt.northwind.dev" });
  await screen.findByRole("button", { name: /^Try again/ });

  await connectWith({ server: "" });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Enter your server's address, such as https://verdikt.your-company.com.",
  );
  expect(screen.getByRole("button", { name: /^Try again/ })).toBeEnabled();
  expect(host.connect).toHaveBeenCalledOnce();
});

it("drops the last error while trying again, and keeps Try again", async () => {
  host.connect.mockRejectedValueOnce(new ORPCError("SERVER.UNREACHABLE"));
  host.connect.mockReturnValueOnce(new Promise(() => undefined));
  renderOrganization();
  await connectWith({ server: "verdikt.northwind.dev" });
  await screen.findByRole("alert");

  fireEvent.click(screen.getByRole("button", { name: /^Try again/ }));

  expect(
    await screen.findByRole("button", { name: /^Try again/ }),
  ).toBeDisabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

async function expectNoDialog(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
}

async function askToSignOutMacMini(): Promise<HTMLElement> {
  renderOrganization();
  await screen.findByText("Mac mini (office)");
  const signOut = within(deviceRow("Mac mini (office)")).getByRole("button", {
    name: /Sign out/,
  });
  signOut.focus();
  fireEvent.click(signOut);
  return signOut;
}

async function signOutMacMini(): Promise<void> {
  await askToSignOutMacMini();
  fireEvent.click(
    within(
      screen.getByRole("dialog", { name: "Sign out of Mac mini (office)?" }),
    ).getByRole("button", { name: /^Sign out/ }),
  );
}

function deviceRow(name: string): HTMLElement {
  const [row] = screen
    .getAllByRole("listitem")
    .filter((item) => within(item).queryByText(name) !== null);
  if (row === undefined) throw new Error(`no row for ${name}`);
  return row;
}

async function expectTryAgainToStay({
  list,
  region,
  text,
  listed,
}: {
  list: typeof host.listDevices;
  region: string;
  text: string;
  listed: unknown;
}): Promise<void> {
  const again = Promise.withResolvers<unknown>();
  const last = Promise.withResolvers<unknown>();
  list
    .mockRejectedValueOnce(new ORPCError("SERVER.UNREACHABLE"))
    .mockReturnValueOnce(again.promise)
    .mockReturnValueOnce(last.promise);
  renderOrganization();
  const group = await screen.findByRole("region", { name: region });
  const tryAgain = await within(group).findByRole("button", {
    name: "Try again",
  });
  tryAgain.focus();
  fireEvent.click(tryAgain);

  await waitFor(() => {
    expect(tryAgain).toHaveAttribute("aria-disabled", "true");
  });
  expect(tryAgain).toBeInTheDocument();
  expect(tryAgain).toHaveFocus();
  expect(group).toHaveTextContent(text);
  fireEvent.click(tryAgain);
  expect(list).toHaveBeenCalledTimes(2);

  again.reject(new ORPCError("SERVER.UNREACHABLE"));
  await waitFor(() => {
    expect(tryAgain).toHaveAttribute("aria-disabled", "false");
  });
  expect(tryAgain).toHaveFocus();
  fireEvent.click(tryAgain);
  last.resolve(listed);
  await waitFor(() => {
    expect(tryAgain).not.toBeInTheDocument();
  });
}

async function rename(name: string): Promise<void> {
  const field = await screen.findByRole("textbox", { name: "Your name" });
  fireEvent.change(field, { target: { value: name } });
  fireEvent.blur(field);
}

it("keeps no password in the mutations once the server answered, whether it refuses or connects", async () => {
  host.connect.mockRejectedValueOnce(
    new ORPCError("SERVER.SIGN_IN_REFUSED", { message: "refused" }),
  );
  const { queryClient } = renderOrganization();
  const kept = () =>
    JSON.stringify(
      queryClient
        .getMutationCache()
        .getAll()
        .map(({ state }) => state.variables),
    );
  await connectWith({ server: "verdikt.northwind.dev" });
  await screen.findByRole("alert");

  await waitFor(() => {
    expect(kept()).not.toContain("correct-horse");
  });

  host.connect.mockImplementation(() => {
    host.get.mockResolvedValue(serverWith(CONNECTION));
    return Promise.resolve({ orgId: NORTHWIND_ID });
  });
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  expect(await screen.findByText("Mac mini (office)")).toBeInTheDocument();
  await waitFor(() => {
    expect(kept()).not.toContain("correct-horse");
  });
});

describe("connected", () => {
  beforeEach(() => {
    host.get.mockImplementation(() =>
      Promise.resolve(serverWith({ ...CONNECTION })),
    );
  });

  it("renames the account from Your name, then reads the server again", async () => {
    host.get.mockResolvedValue(
      serverWith({
        ...CONNECTION,
        account: { ...CONNECTION.account, name: "Alex Martin" },
      }),
    );
    renderOrganization();
    const field = await screen.findByRole("textbox", { name: "Your name" });
    const reads = host.get.mock.calls.length;

    fireEvent.change(field, { target: { value: "Alex M." } });
    fireEvent.blur(field);

    await waitFor(() => {
      expect(host.renameAccount).toHaveBeenCalledExactlyOnceWith({
        orgId: NORTHWIND_ID,
        name: "Alex M.",
      });
    });
    await waitFor(() => {
      expect(host.get.mock.calls.length).toBeGreaterThan(reads);
    });
  });

  it("says why a rename failed, and shows the name the server kept", async () => {
    host.get.mockResolvedValue(
      serverWith({
        ...CONNECTION,
        account: { ...CONNECTION.account, name: "Alex Martin" },
      }),
    );
    host.renameAccount.mockRejectedValue(
      new ORPCError("SERVER.UNREACHABLE", { message: "unreachable" }),
    );
    renderOrganization();
    const field = await screen.findByRole("textbox", { name: "Your name" });

    fireEvent.change(field, { target: { value: "Alex M." } });
    fireEvent.blur(field);

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith("SERVER.UNREACHABLE", {
        server: "verdikt.northwind.dev",
      });
    });
    expect(
      await screen.findByRole("textbox", { name: "Your name" }),
    ).toHaveValue("Alex Martin");
  });

  it("lists the signed-in devices once the server answered", async () => {
    renderOrganization();

    expect(await screen.findByText("Mac mini (office)")).toBeInTheDocument();
    expect(screen.getByText("This device")).toBeInTheDocument();
  });

  it("neither warns of an only copy nor offers to connect", async () => {
    renderOrganization();

    expect(await screen.findByText("Mac mini (office)")).toBeInTheDocument();
    expect(screen.queryByText(/only copy/u)).not.toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("says the devices are loading, in the place they take", async () => {
    host.listDevices.mockReturnValue(new Promise(() => undefined));
    renderOrganization();

    expect(
      within(
        await screen.findByRole("region", { name: "Your devices" }),
      ).getByRole("status"),
    ).toHaveTextContent("Loading your devices…");
  });

  it("says the devices could not be loaded, and lists them on Try again", async () => {
    host.listDevices.mockRejectedValueOnce(new ORPCError("SERVER.UNREACHABLE"));
    renderOrganization();

    const alert = await within(
      await screen.findByRole("region", { name: "Your devices" }),
    ).findByRole("alert");
    expect(alert).toHaveTextContent("Your devices could not be loaded.");
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Mac mini (office)")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps Try again in place, with the focus and off, while the devices are read again", async () => {
    await expectTryAgainToStay({
      list: host.listDevices,
      region: "Your devices",
      text: "Your devices could not be loaded.",
      listed: { devices: [THIS_MAC, MAC_MINI] },
    });

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Your devices" }),
      ).toHaveFocus();
    });
  });

  it("says each of two devices that could not be signed out", async () => {
    const studio = { ...MAC_MINI, id: "studio", name: "Studio" };
    host.listDevices.mockResolvedValue({
      devices: [THIS_MAC, MAC_MINI, studio],
    });
    const first = Promise.withResolvers<null>();
    const second = Promise.withResolvers<null>();
    host.signOutDevice
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await signOutMacMini();
    await expectNoDialog();
    fireEvent.click(screen.getByRole("button", { name: "Sign out Studio" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Sign out of Studio?",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^Sign out/ }));
    await waitFor(() => {
      expect(host.signOutDevice).toHaveBeenCalledTimes(2);
    });

    first.reject(new ORPCError("SERVER.UNREACHABLE"));
    second.reject(new ORPCError("SERVER.UNREACHABLE"));

    for (const device of ["Mac mini (office)", "Studio"]) {
      await waitFor(() => {
        expect(host.notify).toHaveBeenCalledWith("SERVER.UNREACHABLE", {
          server: "verdikt.northwind.dev",
          device,
        });
      });
    }
  });

  it.each([
    [
      "SERVER.UNREACHABLE",
      { server: "verdikt.northwind.dev", device: "Mac mini (office)" },
    ],
    ["SERVER.SESSION_ENDED", { organisation: "Northwind" }],
  ] as const)(
    "says %s for a device signed out before the page was left",
    async (code, values) => {
      const answer = Promise.withResolvers<null>();
      host.signOutDevice.mockReturnValue(answer.promise);
      await signOutMacMini();
      await waitFor(() => {
        expect(host.signOutDevice).toHaveBeenCalledOnce();
      });
      leavePage();

      answer.reject(new ORPCError(code));

      await waitFor(() => {
        expect(host.notify).toHaveBeenCalledExactlyOnceWith(code, values);
      });
    },
  );

  it("says each rename that failed, and leaves the field to the last one while it runs", async () => {
    host.get.mockResolvedValue(serverWith(NAMED));
    const first = Promise.withResolvers<null>();
    const second = Promise.withResolvers<null>();
    host.renameAccount
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    renderOrganization();
    await rename("Alex M.");
    await rename("Alex P.");
    await waitFor(() => {
      expect(host.renameAccount).toHaveBeenCalledTimes(2);
    });

    first.reject(new ORPCError("SERVER.UNREACHABLE"));
    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledOnce();
    });
    expect(screen.getByRole("textbox", { name: "Your name" })).toHaveValue(
      "Alex P.",
    );
    second.reject(new ORPCError("SERVER.UNREACHABLE"));

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByRole("textbox", { name: "Your name" })).toHaveValue(
      "Alex Martin",
    );
  });

  it("says that a rename failed once the page is left", async () => {
    host.get.mockResolvedValue(serverWith(NAMED));
    const answer = Promise.withResolvers<null>();
    host.renameAccount.mockReturnValue(answer.promise);
    renderOrganization();
    await rename("Alex M.");
    await waitFor(() => {
      expect(host.renameAccount).toHaveBeenCalledOnce();
    });
    leavePage();

    answer.reject(new ORPCError("SERVER.UNREACHABLE"));

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith(
        "SERVER.UNREACHABLE",
        { server: "verdikt.northwind.dev" },
      );
    });
  });

  it("hides the name of the account while the server gives none", async () => {
    renderOrganization();

    expect(
      await screen.findByText("alex@northwind.dev · Member"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: "Your name" }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["owner", "Owner"],
    ["admin", "Admin"],
    ["member", "Member"],
  ])("calls the %s role %s on the account's own line", async (role, label) => {
    host.get.mockResolvedValue(
      serverWith({ ...CONNECTION, account: { ...CONNECTION.account, role } }),
    );
    renderOrganization();

    expect(
      await screen.findByText(`alex@northwind.dev · ${label}`),
    ).toBeInTheDocument();
  });

  it("links to the page that joins another organization", async () => {
    renderOrganization();

    expect(await screen.findByRole("link", { name: "Join…" })).toHaveAttribute(
      "href",
      "/settings/organization/connect",
    );
  });

  it("says at once that a server already unreachable cannot be reached, and checks it again on Retry", async () => {
    host.get.mockResolvedValue(
      serverWith({ ...CONNECTION, link: "unreachable" }),
    );
    renderOrganization();

    expect(await screen.findByText("Unreachable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(host.check).toHaveBeenCalledOnce();
    });
  });

  it("puts the upload above the page and says what waits while unreachable", async () => {
    host.get.mockResolvedValue(
      serverWith({ ...CONNECTION, link: "unreachable" }),
    );
    host.syncStatus.mockResolvedValue({
      orgId: NORTHWIND_ID,
      status: { state: "offline", waiting: 2, lastSyncedAt: null },
      next: 2,
    });
    renderOrganization();

    expect(
      await screen.findByText(
        "2 changes wait on this device and go up when it answers",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Upload slot")).toBeInTheDocument();
  });

  it("manages an organisation that is not shown, without showing it, and leaves out what only the organisation shown syncs", async () => {
    host.current = null;
    host.get.mockResolvedValue(
      serverWith({ ...CONNECTION, link: "unreachable" }, null),
    );
    host.syncStatus.mockResolvedValue({
      orgId: null,
      status: { state: "solo" },
      next: 2,
    });
    renderOrganization();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Northwind" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Mac mini (office)")).toBeInTheDocument();
    expect(screen.getByText("Unreachable")).toBeInTheDocument();
    expect(screen.queryByText("Upload slot")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(host.check).toHaveBeenCalledOnce();
    });
    expect(host.setPreference).not.toHaveBeenCalled();
  });

  it("asks before signing a device out, and says what it does to that Mac", async () => {
    await askToSignOutMacMini();

    expect(
      screen.getByRole("dialog", { name: "Sign out of Mac mini (office)?" }),
    ).toHaveTextContent(
      "That device goes back to solo mode the next time it reaches the server. Its work stays on it.",
    );
    expect(host.signOutDevice).not.toHaveBeenCalled();
    expect(screen.getByText("Mac mini (office)")).toBeInTheDocument();
  });

  it("signs no device out on Cancel, and gives the focus back to Sign out", async () => {
    const signOut = await askToSignOutMacMini();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await expectNoDialog();
    await waitFor(() => {
      expect(signOut).toHaveFocus();
    });
    expect(host.signOutDevice).not.toHaveBeenCalled();
    expect(host.notify).not.toHaveBeenCalled();
    expect(screen.getByText("Mac mini (office)")).toBeInTheDocument();
  });

  it("signs a device out once confirmed, which leaves the list at once, and says so", async () => {
    const signedOut = Promise.withResolvers<null>();
    host.signOutDevice.mockImplementation(() => {
      host.listDevices.mockResolvedValue({ devices: [THIS_MAC] });
      return signedOut.promise;
    });
    await signOutMacMini();

    await waitFor(() => {
      expect(screen.queryByText("Mac mini (office)")).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Your devices" }),
      ).toHaveFocus();
    });
    expect(host.notify).not.toHaveBeenCalled();
    signedOut.resolve(null);
    expect(host.signOutDevice).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      deviceId: "mac-mini",
    });
    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith("DEVICE.SIGNED_OUT", {
        device: "Mac mini (office)",
      });
    });
  });

  it("puts the device back and says why when signing it out fails", async () => {
    host.signOutDevice.mockRejectedValue(new ORPCError("SERVER.UNREACHABLE"));
    await signOutMacMini();

    expect(await screen.findByText("Mac mini (office)")).toBeInTheDocument();
    expect(host.notify).toHaveBeenCalledExactlyOnceWith("SERVER.UNREACHABLE", {
      server: "verdikt.northwind.dev",
      device: "Mac mini (office)",
    });
  });

  it("says the user was signed out of the organisation when signing a device out finds the session ended", async () => {
    host.signOutDevice.mockRejectedValue(new ORPCError("SERVER.SESSION_ENDED"));
    await signOutMacMini();

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith("SERVER.SESSION_ENDED", {
        organisation: "Northwind",
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(host.notify).toHaveBeenCalledOnce();
  });

  it("says once that the user was signed out of the organisation when listing the devices finds the session ended", async () => {
    host.listDevices.mockImplementation(() => {
      host.get.mockResolvedValue(serverWith(null));
      return Promise.reject(new ORPCError("SERVER.SESSION_ENDED"));
    });
    renderOrganization();

    expect(await screen.findByLabelText("Server")).toBeInTheDocument();
    expect(host.notify).toHaveBeenCalledExactlyOnceWith(
      "SERVER.SESSION_ENDED",
      { organisation: "Northwind" },
    );
  });

  it("says once that the user was signed out when Retry finds the session ended", async () => {
    host.get.mockImplementation(() =>
      Promise.resolve(serverWith({ ...CONNECTION, link: "unreachable" })),
    );
    host.check.mockRejectedValue(new ORPCError("SERVER.SESSION_ENDED"));
    renderOrganization();

    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith(
        "SERVER.SESSION_ENDED",
        { organisation: "Northwind" },
      );
    });
  });
});

async function askToRemove(name: string): Promise<HTMLElement> {
  const actions = await screen.findByRole("button", {
    name: `Actions for ${name}`,
  });
  actions.focus();
  fireEvent.keyDown(actions, { key: "Enter" });
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Remove from Northwind" }),
  );
  await screen.findByRole("dialog", {
    name: `Remove ${name} from Northwind?`,
  });
  return actions;
}

function askToRemoveThomas(): Promise<HTMLElement> {
  renderOrganization();
  return askToRemove("Thomas Petit");
}

async function removeThomas(): Promise<number> {
  await askToRemoveThomas();
  const checks = host.check.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: /^Remove/ }));
  return checks;
}

describe("connected as an admin", () => {
  beforeEach(() => {
    host.get.mockImplementation(() =>
      Promise.resolve(
        serverWith({
          ...CONNECTION,
          account: { email: "alex@northwind.dev", role: "admin", name: null },
        }),
      ),
    );
  });

  it("lists the members, with how many they are", async () => {
    renderOrganization();

    expect(await screen.findByText("Thomas Petit")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Members" })).toHaveTextContent(
      "Members3",
    );
  });

  it("asks before removing a member, and says what it does to them", async () => {
    await askToRemoveThomas();

    expect(screen.getByRole("dialog")).toHaveTextContent(
      "They are signed out of every device at once. Their documents stay.",
    );
    expect(host.removeMember).not.toHaveBeenCalled();
    expect(screen.getByText("Thomas Petit")).toBeInTheDocument();
  });

  it("removes no member on Cancel, and gives the focus back to the row's menu", async () => {
    const actions = await askToRemoveThomas();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await expectNoDialog();
    await waitFor(() => {
      expect(actions).toHaveFocus();
    });
    expect(host.removeMember).not.toHaveBeenCalled();
    expect(host.notify).not.toHaveBeenCalled();
    expect(screen.getByText("Thomas Petit")).toBeInTheDocument();
  });

  it("removes a member once confirmed, at once, then says how many devices it signed out", async () => {
    const removed = Promise.withResolvers<unknown>();
    host.removeMember.mockReturnValue(removed.promise);

    await removeThomas();

    await waitFor(() => {
      expect(screen.queryByText("Thomas Petit")).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Invite" })).toHaveFocus();
    });
    expect(host.notify).not.toHaveBeenCalled();
    removed.resolve({ devicesSignedOut: 2 });
    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith("MEMBER.REMOVED", {
        name: "Thomas Petit",
        devices: "their 2 devices",
      });
    });
  });

  it("says a member removed was signed in on no device", async () => {
    host.removeMember.mockResolvedValue({ devicesSignedOut: 0 });

    await removeThomas();

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith(
        "MEMBER.REMOVED_NO_DEVICE",
        { name: "Thomas Petit" },
      );
    });
  });

  it("puts the member back and says why when removing them fails", async () => {
    host.removeMember.mockRejectedValue(new ORPCError("SERVER.UNREACHABLE"));

    await removeThomas();

    expect(await screen.findByText("Thomas Petit")).toBeInTheDocument();
    expect(host.notify).toHaveBeenCalledExactlyOnceWith("SERVER.UNREACHABLE", {
      server: "verdikt.northwind.dev",
      organisation: "Northwind",
      name: "Thomas Petit",
    });
  });

  it("reads the list again when the member was already gone", async () => {
    host.removeMember.mockRejectedValue(new ORPCError("SERVER.MEMBER_GONE"));

    await removeThomas();

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith("SERVER.MEMBER_GONE", {
        server: "verdikt.northwind.dev",
        organisation: "Northwind",
        name: "Thomas Petit",
      });
    });
    await waitFor(() => {
      expect(host.listMembers.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it("checks the server again when the role no longer allows it", async () => {
    host.removeMember.mockRejectedValue(new ORPCError("SERVER.NOT_ALLOWED"));

    const checks = await removeThomas();

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith(
        "SERVER.NOT_ALLOWED",
        expect.objectContaining({ organisation: "Northwind" }),
      );
    });
    await waitFor(() => {
      expect(host.check.mock.calls.length).toBeGreaterThan(checks);
    });
  });

  it("opens the invitation dialog, and gives the focus back to Invite when it closes", async () => {
    renderOrganization();
    const invite = await screen.findByRole("button", { name: "Invite" });
    invite.focus();

    fireEvent.click(invite);
    const dialog = await screen.findByRole("dialog", {
      name: "Invite to Northwind",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(invite).toHaveFocus();
    });
  });

  it("gives the focus back to the row's menu when the reset dialog closes", async () => {
    renderOrganization();
    const actions = await screen.findByRole("button", {
      name: "Actions for Thomas Petit",
    });
    fireEvent.keyDown(actions, { key: "Enter" });
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Reset password…" }),
    );

    fireEvent.keyDown(
      await screen.findByRole("dialog", {
        name: "Reset Thomas Petit's password?",
      }),
      { key: "Escape" },
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(actions).toHaveFocus();
    });
  });

  it("says the members are loading", async () => {
    host.listMembers.mockReturnValue(new Promise(() => undefined));
    renderOrganization();

    expect(
      await screen.findByRole("region", { name: "Members" }),
    ).toHaveTextContent("Loading members…");
  });

  it("says in the section that the members could not be loaded", async () => {
    host.listMembers.mockRejectedValue(new ORPCError("SERVER.UNREACHABLE"));
    renderOrganization();

    expect(
      await within(
        await screen.findByRole("region", { name: "Members" }),
      ).findByRole("alert"),
    ).toHaveTextContent("Members could not be loaded.");
    expect(host.notify).not.toHaveBeenCalled();
  });

  it("keeps Try again in place, with the focus and off, while the members are read again", async () => {
    await expectTryAgainToStay({
      list: host.listMembers,
      region: "Members",
      text: "Members could not be loaded.",
      listed: { members: MEMBERS },
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Invite" })).toHaveFocus();
    });
  });

  it("says each of two members who could not be removed", async () => {
    host.listMembers.mockResolvedValue({
      members: [
        ...MEMBERS,
        { ...MEMBERS[2], id: "ines", name: "Inès Laurent" },
      ],
    });
    const first = Promise.withResolvers<unknown>();
    const second = Promise.withResolvers<unknown>();
    host.removeMember
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await removeThomas();
    await expectNoDialog();
    await askToRemove("Inès Laurent");
    fireEvent.click(screen.getByRole("button", { name: /^Remove/ }));
    await waitFor(() => {
      expect(host.removeMember).toHaveBeenCalledTimes(2);
    });

    first.reject(new ORPCError("SERVER.UNREACHABLE"));
    second.reject(new ORPCError("SERVER.UNREACHABLE"));

    for (const name of ["Thomas Petit", "Inès Laurent"]) {
      await waitFor(() => {
        expect(host.notify).toHaveBeenCalledWith("SERVER.UNREACHABLE", {
          server: "verdikt.northwind.dev",
          organisation: "Northwind",
          name,
        });
      });
    }
  });

  it.each(["SERVER.UNREACHABLE", "SERVER.NOT_ALLOWED"])(
    "says %s for a member removed before the page was left",
    async (code) => {
      const answer = Promise.withResolvers<unknown>();
      host.removeMember.mockReturnValue(answer.promise);
      await removeThomas();
      await waitFor(() => {
        expect(host.removeMember).toHaveBeenCalledOnce();
      });
      leavePage();

      answer.reject(new ORPCError(code));

      await waitFor(() => {
        expect(host.notify).toHaveBeenCalledExactlyOnceWith(code, {
          server: "verdikt.northwind.dev",
          organisation: "Northwind",
          name: "Thomas Petit",
        });
      });
    },
  );

  it("says the user was signed out when removing a member finds the session ended", async () => {
    host.removeMember.mockRejectedValue(new ORPCError("SERVER.SESSION_ENDED"));

    await removeThomas();

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith(
        "SERVER.SESSION_ENDED",
        { organisation: "Northwind" },
      );
    });
  });

  it("lists the members again on Try again", async () => {
    host.listMembers.mockRejectedValueOnce(new ORPCError("SERVER.UNREACHABLE"));
    renderOrganization();

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Thomas Petit")).toBeInTheDocument();
  });

  it("checks the server again when listing the members finds the role changed", async () => {
    host.listMembers.mockRejectedValue(new ORPCError("SERVER.NOT_ALLOWED"));
    renderOrganization();

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith(
        "SERVER.NOT_ALLOWED",
        expect.objectContaining({ organisation: "Northwind" }),
      );
    });
    await waitFor(() => {
      expect(host.check).toHaveBeenCalled();
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("closes the invitation and checks the server again when the role no longer allows a link", async () => {
    host.createInvitationLink.mockRejectedValue(
      new ORPCError("SERVER.NOT_ALLOWED"),
    );
    renderOrganization();

    fireEvent.click(await screen.findByRole("button", { name: "Invite" }));

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith(
        "SERVER.NOT_ALLOWED",
        expect.objectContaining({ organisation: "Northwind" }),
      );
    });
    await waitFor(() => {
      expect(host.check).toHaveBeenCalled();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the reset and reads the list again when the member is gone", async () => {
    host.createResetLink.mockRejectedValue(new ORPCError("SERVER.MEMBER_GONE"));
    renderOrganization();
    fireEvent.keyDown(
      await screen.findByRole("button", { name: "Actions for Thomas Petit" }),
      { key: "Enter" },
    );

    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Reset password…" }),
    );

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith("SERVER.MEMBER_GONE", {
        server: "verdikt.northwind.dev",
        organisation: "Northwind",
        name: "Thomas Petit",
      });
    });
    await waitFor(() => {
      expect(host.listMembers).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("connected as a member", () => {
  it("keeps the connection, the devices and the way out", async () => {
    host.get.mockResolvedValue(serverWith(CONNECTION));
    renderOrganization();

    expect(
      await screen.findByRole("region", { name: "Connection" }),
    ).toHaveTextContent("alex@northwind.dev · Member");
    expect(
      await screen.findByRole("button", { name: "Sign out Mac mini (office)" }),
    ).toBeEnabled();
    expect(screen.getByRole("link", { name: "Join…" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Invite" }),
    ).not.toBeInTheDocument();
  });

  it("shows no members and never asks for them", async () => {
    host.get.mockResolvedValue(serverWith(CONNECTION));
    renderOrganization();

    await screen.findByText("Mac mini (office)");

    expect(
      screen.queryByRole("region", { name: "Members" }),
    ).not.toBeInTheDocument();
    expect(host.listMembers).not.toHaveBeenCalled();
  });
});

describe("connected while sharing is paused", () => {
  const SERVER_TOO_OLD = {
    outdated: "server",
    version: "0.0.9",
    neededVersion: "0.1.0",
  };

  function pausedAs(
    role: "owner" | "admin" | "member",
    link: "reachable" | "unreachable" = "reachable",
  ) {
    return serverWith({
      ...CONNECTION,
      account: { email: "alex@northwind.dev", role, name: null },
      link,
      incompatibility: SERVER_TOO_OLD,
    });
  }

  it.each(["owner", "admin"] as const)(
    "shows the member list paused to an %s, and asks the server for neither members nor devices",
    async (role) => {
      host.get.mockResolvedValue(pausedAs(role));
      renderOrganization();

      expect(
        await screen.findByText("The member list is paused"),
      ).toBeInTheDocument();
      expect(screen.getByText("Sync paused")).toBeInTheDocument();
      expect(
        screen.queryByRole("region", { name: "Members" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Invite" }),
      ).not.toBeInTheDocument();
      expect(host.listMembers).not.toHaveBeenCalled();
      expect(host.listDevices).not.toHaveBeenCalled();
    },
  );

  it("shows a member the server paused, with no paused list", async () => {
    host.get.mockResolvedValue(pausedAs("member"));
    renderOrganization();

    expect(await screen.findByText("Sync paused")).toBeInTheDocument();
    expect(
      screen.queryByText("The member list is paused"),
    ).not.toBeInTheDocument();
  });

  it("keeps the devices it already listed, without listing them again", async () => {
    host.get.mockResolvedValue(
      serverWith({
        ...CONNECTION,
        account: { email: "alex@northwind.dev", role: "admin", name: null },
      }),
    );
    const { queryClient } = renderOrganization();
    await screen.findByText("Mac mini (office)");

    host.get.mockResolvedValue(pausedAs("admin"));
    host.listDevices.mockRejectedValue(new ORPCError("SERVER.TOO_OLD"));
    await queryClient.invalidateQueries();
    await screen.findByText("The member list is paused");
    const listed = host.listDevices.mock.calls.length;

    await queryClient.invalidateQueries();

    expect(screen.getByText("Mac mini (office)")).toBeInTheDocument();
    expect(host.listDevices).toHaveBeenCalledTimes(listed);
  });

  it.each([
    {
      what: "an invitation",
      name: "Invite to Northwind",
      open: async () => {
        fireEvent.click(await screen.findByRole("button", { name: "Invite" }));
      },
    },
    {
      what: "a removal to confirm",
      name: "Remove Thomas Petit from Northwind?",
      open: async () => {
        fireEvent.keyDown(
          await screen.findByRole("button", {
            name: "Actions for Thomas Petit",
          }),
          { key: "Enter" },
        );
        fireEvent.click(
          await screen.findByRole("menuitem", {
            name: "Remove from Northwind",
          }),
        );
      },
    },
    {
      what: "a sign-out to confirm",
      name: "Sign out of Mac mini (office)?",
      open: async () => {
        fireEvent.click(
          await screen.findByRole("button", {
            name: "Sign out Mac mini (office)",
          }),
        );
      },
    },
  ] as const)(
    "no longer shows $what that was open when the pause came",
    async ({ name, open }) => {
      host.get.mockResolvedValue(
        serverWith({
          ...CONNECTION,
          account: { email: "alex@northwind.dev", role: "admin", name: null },
        }),
      );
      const { queryClient } = renderOrganization();
      await open();
      await screen.findByRole("dialog", { name });

      host.get.mockResolvedValue(pausedAs("admin"));
      await queryClient.invalidateQueries();

      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });
      expect(screen.getByText("The member list is paused")).toBeInTheDocument();
    },
  );

  it("pause then resume: no dialog comes back", async () => {
    const reachableAdmin = serverWith({
      ...CONNECTION,
      account: { email: "alex@northwind.dev", role: "admin", name: null },
    });
    host.get.mockResolvedValue(reachableAdmin);
    const { queryClient } = renderOrganization();
    fireEvent.click(await screen.findByRole("button", { name: "Invite" }));
    await screen.findByRole("dialog", { name: "Invite to Northwind" });
    host.get.mockResolvedValue(pausedAs("admin"));
    await queryClient.invalidateQueries();
    await screen.findByText("The member list is paused");

    host.get.mockResolvedValue(reachableAdmin);
    await queryClient.invalidateQueries();

    expect(
      await screen.findByRole("button", { name: "Invite" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says the server is unreachable on its row, and keeps the member list paused", async () => {
    host.get.mockResolvedValue(pausedAs("admin", "unreachable"));
    renderOrganization();

    expect(await screen.findByText("Unreachable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByText("Sync paused")).not.toBeInTheDocument();
    expect(
      screen.getByText("The versions differ: see the banner above."),
    ).toBeInTheDocument();
    expect(screen.getByText("The member list is paused")).toBeInTheDocument();
    expect(host.listMembers).not.toHaveBeenCalled();
  });
});
