import type { OrganisationServerUpdate } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const host = vi.hoisted(() => ({
  role: "admin" as "admin" | "member",
  update: null as unknown,
  release: null as unknown,
  read: vi.fn<(input: unknown) => void>(),
  start: vi.fn<(input: unknown) => Promise<null>>(),
  acknowledge: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    release: { newer: () => Promise.resolve(host.release as null) },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: NORTHWIND } as never),
    },
    server: {
      get: () =>
        Promise.resolve({
          connections: [
            {
              orgId: NORTHWIND,
              organisation: { name: "Northwind" },
              server: { origin: "https://v.dev", host: "v.dev" },
              account: { email: "a@b.dev", role: host.role, name: "Alex" },
              link: "reachable",
              incompatibility: null,
              copiesConversations: false,
              deletesConversations: false,
              membersReadInsights: false,
            },
          ],
        } as never),
    },
    serverUpdate: {
      read: (input) => {
        host.read(input);
        return Promise.resolve(host.update as OrganisationServerUpdate);
      },
      start: host.start,
      acknowledge: host.acknowledge,
    },
  });
});

const BEHIND: OrganisationServerUpdate = {
  orgId: NORTHWIND,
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

async function show(): Promise<void> {
  const { UpdatesNotice } =
    await import("~/features/sidebar/components/updates-notice");
  render(
    <QueryClientProvider client={new QueryClient()}>
      <UpdatesNotice />
    </QueryClientProvider>,
  );
}

function progress(
  phase: "updating" | "migrating" | "done" | "failed" | "late",
  failure: "not-ready" | "stopped" | null = null,
): OrganisationServerUpdate {
  return {
    ...BEHIND,
    progress: {
      from: "0.8.0",
      to: "0.9.0",
      phase,
      failure,
      isWatched: true,
    },
  };
}

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  host.role = "admin";
  host.update = BEHIND;
  host.release = null;
  host.read.mockReset();
  host.start.mockReset();
  host.start.mockResolvedValue(null);
  host.acknowledge.mockReset();
  host.acknowledge.mockResolvedValue(null);
});

it("tells an admin that the server can be updated, and starts it after the question", async () => {
  await show();
  await userEvent.click(
    await screen.findByRole("button", { name: "Update server" }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Update Northwind's server to 0.9.0?",
  });
  expect(within(dialog).getByText("No breaking changes.")).toBeInTheDocument();
  expect(within(dialog).getByText(/pg_dump/u)).toBeInTheDocument();
  expect(within(dialog).queryByText(/too old/u)).not.toBeInTheDocument();
  host.update = progress("updating");
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Update server/u }),
  );

  expect(
    await screen.findByText("Updating Northwind's server"),
  ).toBeInTheDocument();
  expect(host.start).toHaveBeenCalledWith({
    orgId: NORTHWIND,
    version: "0.9.0",
  });
  expect(
    screen.queryByRole("button", { name: "Dismiss" }),
  ).not.toBeInTheDocument();
});

it("shows the commands to run when the server cannot update itself, and starts nothing", async () => {
  host.update = { ...BEHIND, way: "none" };
  await show();
  await userEvent.click(
    await screen.findByRole("button", { name: "Update server" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(/up --detach --build/u)).toBeInTheDocument();
  await userEvent.click(
    within(dialog).getByRole("button", { name: "Docker, published image" }),
  );
  expect(within(dialog).getByText(/docker pull/u)).toHaveTextContent(
    "git pull docker pull ghcr.io/verdikt-sh/verdikt-server:0.9.0 docker tag ghcr.io/verdikt-sh/verdikt-server:0.9.0 verdikt-server:installed docker compose up --detach --wait",
  );
  await userEvent.click(
    within(dialog).getByRole("button", { name: "Google Cloud" }),
  );
  expect(within(dialog).getByText(/VERSION=0\.9\.0/u)).toBeInTheDocument();
  expect(
    within(dialog).queryByRole("button", { name: "Cancel" }),
  ).not.toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: /^Done/u }));

  expect(host.start).not.toHaveBeenCalled();
});

it("says what breaks and which devices would be too old", async () => {
  host.update = {
    ...BEHIND,
    offered: {
      version: "0.9.0",
      url: "https://example.com/0.9.0",
      breaking: {
        changes: [{ version: "0.9.0", text: "sign in again" }],
        isComplete: true,
      },
      outdatedDevices: 2,
    },
  };
  await show();
  await userEvent.click(
    await screen.findByRole("button", { name: "Update server" }),
  );
  const dialog = await screen.findByRole("dialog");

  expect(within(dialog).getByText("sign in again")).toBeInTheDocument();
  expect(
    within(dialog).getByText(/^2 devices run a Verdikt too old for 0\.9\.0/u),
  ).toBeInTheDocument();
  expect(
    within(dialog).queryByText("No breaking changes."),
  ).not.toBeInTheDocument();
});

it("tells of the app and of the server together, and only the server part is dismissed", async () => {
  host.release = {
    version: "0.9.0",
    url: "https://example.com/0.9.0",
    breaking: { changes: [], isComplete: true },
  };
  await show();

  expect(await screen.findByText("Verdikt 0.9.0 is out")).toBeInTheDocument();
  expect(
    await screen.findByText("Northwind's server can be updated"),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Dismiss" })).toHaveLength(1);
});

it("stays dismissed for this version, and comes back for the next", async () => {
  await show();
  await userEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  expect(screen.queryByText(/can be updated$/u)).not.toBeInTheDocument();
  expect(
    JSON.parse(
      localStorage.getItem("verdikt:dismissed-server-updates") ?? "null",
    ),
  ).toEqual({ [NORTHWIND]: "0.9.0" });
  expect(host.acknowledge).not.toHaveBeenCalled();
});

it.each([
  [progress("migrating"), "0.9.0 is migrating its database"],
  [
    progress("failed", "not-ready"),
    "0.9.0 did not start, so 0.8.0 was put back.",
  ],
  [
    { ...progress("failed", "not-ready"), way: "cloud-run" as const },
    "Google Cloud keeps 0.8.0 running.",
  ],
  [progress("failed", "stopped"), "0.8.0 did not come back"],
  [progress("late"), "It does not run 0.9.0 yet."],
])("says where the update stands: %#", async (update, said) => {
  host.update = update;
  await show();

  expect(await screen.findByText(new RegExp(said, "u"))).toBeInTheDocument();
});

it("forgets an update that ended once dismissed", async () => {
  host.update = { ...progress("done"), offered: null, version: "0.9.0" };
  await show();
  expect(
    await screen.findByText("Northwind's server now runs 0.9.0"),
  ).toBeInTheDocument();
  host.update = { ...BEHIND, offered: null, version: "0.9.0" };
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));

  expect(host.acknowledge).toHaveBeenCalledWith({ orgId: NORTHWIND });
  expect(screen.queryByText(/now runs/u)).not.toBeInTheDocument();
});

it("still offers the next version after the message of a done update is dismissed", async () => {
  const next = {
    ...BEHIND,
    version: "0.9.0",
    offered: {
      version: "0.10.0",
      url: "https://example.com/0.10.0",
      breaking: { changes: [], isComplete: true },
      outdatedDevices: 0,
    },
  };
  host.update = { ...next, progress: progress("done").progress };
  await show();
  await screen.findByText("Northwind's server now runs 0.9.0");
  host.update = next;
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));

  expect(await screen.findByText("From 0.9.0 to 0.10.0")).toBeInTheDocument();
});

it("does not offer again the version whose failure was dismissed", async () => {
  host.update = progress("failed", "not-ready");
  await show();
  await screen.findByText("Northwind's server was not updated");
  host.update = BEHIND;
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));

  expect(host.acknowledge).toHaveBeenCalledOnce();
  expect(screen.queryByText(/can be updated$/u)).not.toBeInTheDocument();
});

it("offers nothing while the server has not said how it updates", async () => {
  host.update = { ...BEHIND, way: "unknown" };
  await show();
  await vi.waitFor(() => {
    expect(host.read).toHaveBeenCalledWith({ orgId: NORTHWIND });
  });

  expect(screen.queryByText(/can be updated$/u)).not.toBeInTheDocument();
});

it("asks nothing and shows nothing to a member", async () => {
  host.role = "member";
  host.release = {
    version: "0.9.0",
    url: "https://example.com/0.9.0",
    breaking: { changes: [], isComplete: true },
  };
  await show();

  expect(await screen.findByText("Verdikt 0.9.0 is out")).toBeInTheDocument();
  expect(host.read).not.toHaveBeenCalled();
  expect(screen.queryByText(/can be updated$/u)).not.toBeInTheDocument();
});
