import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
import {
  BannerPortal,
  BannerSlot,
  BannerSlotProvider,
} from "~/components/app-shell/banner-slot";
import { ServerCompatibilityContainer } from "~/features/server/server-compatibility.container";

const CONNECTION = {
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "member", name: null },
  link: "unchecked",
  incompatibility: null,
};

const APP_TOO_OLD = {
  outdated: "app",
  version: "0.1.0",
  neededVersion: "0.4.0",
};

const SERVER_TOO_OLD = {
  outdated: "server",
  version: "0.8.0",
  neededVersion: "0.9.0",
};

const OFFER = {
  orgId: NORTHWIND_ID,
  organisation: "Northwind",
  version: "0.8.0",
  way: "compose",
  offered: {
    version: "0.9.0",
    url: "https://example.com/0.9.0",
    breaking: { changes: [], isComplete: true },
    outdatedDevices: 0,
  },
  progress: null,
};

const UPDATE_VERDIKT =
  "Update Verdikt to 0.4.0 or later to sync with Northwind.";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  check: vi.fn<() => Promise<null>>(),
  notify: vi.fn(),
  readUpdate: vi.fn<(input: unknown) => Promise<unknown>>(),
  startUpdate: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    preference: { get: () => Promise.resolve(SHOWING_NORTHWIND) },
    server: {
      get: () => host.get(),
      check: () => host.check(),
      listDevices: () => Promise.resolve({ devices: [] }),
      listMembers: () => Promise.resolve({ members: [] }),
    },
    serverUpdate: {
      read: (input: unknown) => host.readUpdate(input),
      start: (input: unknown) => host.startUpdate(input),
    },
    sync: { mode: () => Promise.resolve({ mode: "solo" }) },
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
  host.get.mockResolvedValue(serverWith(CONNECTION));
  host.check.mockReset();
  host.check.mockResolvedValue(null);
  host.notify.mockReset();
  host.readUpdate.mockReset();
  host.readUpdate.mockResolvedValue(null);
  host.startUpdate.mockReset();
  host.startUpdate.mockResolvedValue(null);
});

function Screen({ name }: { name: string }) {
  return (
    <main aria-label={name}>
      <BannerSlot />
      <p>{name} content</p>
    </main>
  );
}

function App({
  screenName = "Shell",
  laterBanner = false,
}: {
  screenName?: string;
  laterBanner?: boolean;
}) {
  return (
    <BannerSlotProvider>
      <ServerCompatibilityContainer />
      <Screen key={screenName} name={screenName} />
      {laterBanner && (
        <BannerPortal>
          <div role="status">Can't reach verdikt.northwind.dev.</div>
        </BannerPortal>
      )}
    </BannerSlotProvider>
  );
}

function renderRoot(props: Parameters<typeof App>[0] = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <App {...props} />
    </QueryClientProvider>,
  );
  return {
    rerender: (next: Parameters<typeof App>[0]) => {
      view.rerender(
        <QueryClientProvider client={queryClient}>
          <App {...next} />
        </QueryClientProvider>,
      );
    },
  };
}

it("checks nothing while the host has not said whether it is connected", () => {
  host.get.mockReturnValue(new Promise(() => undefined));
  renderRoot();

  expect(screen.getByRole("main")).toHaveTextContent("Shell content");
  expect(host.check).not.toHaveBeenCalled();
});

it("checks the server once connected, and again each time the window comes to the front", async () => {
  renderRoot();
  await waitFor(() => {
    expect(host.check).toHaveBeenCalledOnce();
  });

  window.dispatchEvent(new Event("focus"));

  await waitFor(() => {
    expect(host.check).toHaveBeenCalledTimes(2);
  });
});

it("checks nothing once connected when the host has just reached the server, and checks again when the window comes to the front", async () => {
  host.get.mockResolvedValue(serverWith({ ...CONNECTION, link: "reachable" }));
  renderRoot();
  await screen.findByText("Shell content");
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(host.check).not.toHaveBeenCalled();

  window.dispatchEvent(new Event("focus"));

  await waitFor(() => {
    expect(host.check).toHaveBeenCalledOnce();
  });
});

it("checks nothing while the app is solo, even when the window comes to the front", async () => {
  host.get.mockResolvedValue(serverWith(null));
  renderRoot();
  await waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });

  window.dispatchEvent(new Event("focus"));

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.check).not.toHaveBeenCalled();
});

it("shows the banner in the screen's slot while the versions do not go together, and keeps the screen", async () => {
  host.get.mockResolvedValue(
    serverWith({ ...CONNECTION, incompatibility: APP_TOO_OLD }),
  );
  renderRoot();

  const shell = screen.getByRole("main", { name: "Shell" });
  expect(await within(shell).findByRole("alert")).toHaveTextContent(
    UPDATE_VERDIKT,
  );
  expect(shell).toHaveTextContent("Shell content");
  expect(screen.getAllByRole("main")).toHaveLength(1);
});

it("takes the banner away once Check again learns the versions go together", async () => {
  host.get.mockResolvedValue(
    serverWith({ ...CONNECTION, incompatibility: APP_TOO_OLD }),
  );
  renderRoot();
  fireEvent.click(await screen.findByRole("button", { name: "Check again" }));
  host.get.mockResolvedValue(serverWith(CONNECTION));

  await waitFor(() => {
    expect(host.check).toHaveBeenCalledTimes(2);
  });
  await waitFor(() => {
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  expect(screen.getByRole("main")).toHaveTextContent("Shell content");
});

it("stays above a banner that took its place in the slot before the verdict arrived", async () => {
  const answer = Promise.withResolvers<unknown>();
  host.get.mockReturnValue(answer.promise);
  renderRoot({ laterBanner: true });
  const status = await within(
    screen.getByRole("main", { name: "Shell" }),
  ).findByRole("status");

  answer.resolve(serverWith({ ...CONNECTION, incompatibility: APP_TOO_OLD }));

  const alert = await screen.findByRole("alert");
  expect(
    alert.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("follows the slot from one screen to the next", async () => {
  host.get.mockResolvedValue(
    serverWith({ ...CONNECTION, incompatibility: APP_TOO_OLD }),
  );
  const view = renderRoot();
  await within(screen.getByRole("main", { name: "Shell" })).findByRole("alert");

  view.rerender({ screenName: "Settings" });

  expect(
    await within(screen.getByRole("main", { name: "Settings" })).findByRole(
      "alert",
    ),
  ).toHaveTextContent(UPDATE_VERDIKT);
  expect(screen.getAllByRole("alert")).toHaveLength(1);
});

it("says the user was signed out of the organisation when the server ended the session", async () => {
  host.check.mockRejectedValue(new ORPCError("SERVER.SESSION_ENDED"));
  renderRoot();

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith(
      "SERVER.SESSION_ENDED",
      { organisation: "Northwind" },
    );
  });
});

it("says nothing when a check fails for another reason", async () => {
  host.check.mockRejectedValue(new Error("lost"));
  renderRoot();
  await waitFor(() => {
    expect(host.check).toHaveBeenCalledOnce();
  });

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.notify).not.toHaveBeenCalled();
});

it("leads an admin from the banner of a server too old to the question that updates it", async () => {
  host.get.mockResolvedValue(
    serverWith({
      ...CONNECTION,
      account: { ...CONNECTION.account, role: "admin" },
      incompatibility: SERVER_TOO_OLD,
    }),
  );
  host.readUpdate.mockResolvedValue(OFFER);
  renderRoot();
  fireEvent.click(await screen.findByRole("button", { name: "Update server" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Update Northwind's server to 0.9.0?",
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: /^Update server/u }),
  );

  await waitFor(() => {
    expect(host.startUpdate).toHaveBeenCalledWith({
      orgId: NORTHWIND_ID,
      version: "0.9.0",
    });
  });
});

it("leaves a member of a server too old the guide, and asks nothing about its update", async () => {
  host.get.mockResolvedValue(
    serverWith({ ...CONNECTION, incompatibility: SERVER_TOO_OLD }),
  );
  renderRoot();

  expect(
    await screen.findByRole("button", { name: "Update guide" }),
  ).toBeInTheDocument();
  expect(host.readUpdate).not.toHaveBeenCalled();
});

it("takes the banner away once the update of the server ended", async () => {
  const admin = {
    ...CONNECTION,
    account: { ...CONNECTION.account, role: "admin" },
  };
  host.get.mockResolvedValue(
    serverWith({ ...admin, incompatibility: SERVER_TOO_OLD }),
  );
  const progress = {
    from: "0.8.0",
    to: "0.9.0",
    phase: "updating",
    failure: null,
    isWatched: true,
  };
  host.readUpdate.mockResolvedValue({ ...OFFER, progress });
  renderRoot();
  expect(
    await screen.findByRole("button", { name: "Updating…" }),
  ).toBeDisabled();

  host.readUpdate.mockResolvedValue({
    ...OFFER,
    version: "0.9.0",
    offered: null,
    progress: { ...progress, phase: "done", isWatched: false },
  });
  host.get.mockResolvedValue(serverWith(admin));

  await waitFor(
    () => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
    { timeout: 4500 },
  );
});

it("asks again how the server updates when it turns out to run another version than the one read", async () => {
  host.get.mockResolvedValue(
    serverWith({
      ...CONNECTION,
      account: { ...CONNECTION.account, role: "admin" },
      incompatibility: { ...SERVER_TOO_OLD, version: "0.7.0" },
    }),
  );
  host.readUpdate.mockResolvedValueOnce(OFFER);
  host.readUpdate.mockResolvedValue({ ...OFFER, version: "0.7.0" });
  renderRoot();
  fireEvent.click(await screen.findByRole("button", { name: "Update server" }));

  expect(await screen.findByRole("dialog")).toHaveTextContent("It runs 0.7.0.");
  expect(host.readUpdate).toHaveBeenCalledTimes(2);
});
