import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  SidebarFooter,
  type SidebarFooterStatus,
} from "~/features/sidebar/components/sidebar-footer";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const SOLO = {
  mode: "solo",
  exporting: false,
  onReport: vi.fn(),
} as const;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

async function renderFooter(props: ComponentProps<typeof SidebarFooter>) {
  const rootRoute = createRootRoute();
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <TooltipProvider>
        <SidebarFooter {...props} />
      </TooltipProvider>
    ),
  });
  const organization = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings/organizations/$orgId",
    component: () => <p>Organization settings</p>,
  });
  const organizations = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings/organizations",
    component: () => <p>Organizations settings</p>,
  });
  const notSent = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings/organization/not-sent",
    component: () => <p>What is not sent</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      home,
      organization,
      organizations,
      notSent,
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("contentinfo");
}

function connected(status: SidebarFooterStatus | null) {
  return renderFooter({
    mode: "connected",
    organisations: [
      {
        orgId: NORTHWIND,
        name: "Northwind",
        unread: false,
        notSent: 0,
        leaving: false,
      },
    ],
    personalUnread: false,
    shown: {
      orgId: NORTHWIND,
      name: "Northwind",
      server: "verdikt.northwind.dev",
      status,
    },
    onSwitch: vi.fn(),
    onReport: vi.fn(),
  });
}

it.each([
  [false, "Local only"],
  [true, "Exporting…"],
])(
  "leads to the organization settings when solo, with no menu (exporting: %s)",
  async (exporting, status) => {
    await renderFooter({ ...SOLO, exporting });

    const personal = screen.getByRole("link", { name: /^Personal/u });
    expect(personal).toHaveTextContent(status);
    expect(
      screen.queryByRole("button", { name: /^Personal/u }),
    ).not.toBeInTheDocument();
    fireEvent.click(personal);

    expect(
      await screen.findByText("Organizations settings"),
    ).toBeInTheDocument();
  },
);

it.each([
  ["solo", () => renderFooter(SOLO)],
  ["connected", () => connected({ state: "offline" })],
])("opens the settings from its gear, %s", async (_, show) => {
  await show();

  expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
    "href",
    "/settings/general",
  );
});

it("shows the organisation's tile and name once connected", async () => {
  await connected({ state: "synced" });

  expect(screen.getByText("N")).toBeInTheDocument();
  expect(screen.getByText("Northwind")).toBeInTheDocument();
});

it("opens the menu of the spaces from the footer", async () => {
  await connected({ state: "synced" });

  fireEvent.pointerDown(screen.getByRole("button", { name: /Northwind/ }), {
    button: 0,
    ctrlKey: false,
  });

  expect(
    await screen.findByRole("menuitemradio", { name: "Northwind" }),
  ).toBeChecked();
});

it("says Personal when no organisation is shown", async () => {
  await renderFooter({
    mode: "connected",
    organisations: [
      {
        orgId: NORTHWIND,
        name: "Northwind",
        unread: false,
        notSent: 0,
        leaving: false,
      },
    ],
    personalUnread: false,
    shown: null,
    onSwitch: vi.fn(),
    onReport: vi.fn(),
  });

  expect(screen.getByRole("button", { name: "Personal" })).toBeInTheDocument();
  expect(
    screen.queryByTitle(/verdikt\.northwind\.dev$/u),
  ).not.toBeInTheDocument();
});

it.each([
  [{ state: "syncing" } as const, "Syncing"],
  [{ state: "synced" } as const, "Synced"],
  [{ state: "offline" } as const, "Offline"],
  [{ state: "paused" } as const, "Sync paused"],
  [{ state: "uploading", percent: 38 } as const, "Uploading 38%"],
])("says the sync status %o as %s", async (status, label) => {
  await connected(status);

  const note = screen.getByTitle(`${label} · verdikt.northwind.dev`);
  expect(note).toHaveTextContent(label);
});

it.each([
  { state: "offline" } as const,
  { state: "paused" } as const,
  { state: "uploading", percent: 38 } as const,
])("leads from the sync status %o to what explains it", async (status) => {
  await connected(status);

  fireEvent.click(screen.getByTitle(/verdikt\.northwind\.dev$/u));

  expect(await screen.findByText("Organization settings")).toBeInTheDocument();
});

it.each(["synced", "syncing"] as const)(
  "says %s to a screen reader only",
  async (state) => {
    await connected({ state });

    const note = screen.getByTitle(/verdikt\.northwind\.dev$/u);
    expect(note).toHaveClass("sr-only");
    expect(note).not.toHaveAttribute("href");
  },
);

it("says no status while it is not known yet", async () => {
  await connected(null);

  expect(screen.getByText("Northwind")).toBeInTheDocument();
  expect(
    screen.queryByTitle(/verdikt\.northwind\.dev$/u),
  ).not.toBeInTheDocument();
});

it.each(["solo", "connected"])(
  "asks for a report from its icon, %s",
  async (mode) => {
    const onReport = vi.fn<(anchor: DOMRect) => void>();
    await renderFooter(
      mode === "solo"
        ? { ...SOLO, onReport }
        : {
            mode: "connected",
            organisations: [],
            personalUnread: false,
            shown: null,
            onSwitch: vi.fn(),
            onReport,
          },
    );

    fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));

    expect(onReport).toHaveBeenCalledOnce();
    expect(onReport.mock.lastCall?.[0]).toHaveProperty("width");
  },
);

it("shows no tooltip when the focus comes back to the icon from a dialog that closed, but does for the keyboard", async () => {
  await connected(null);
  const icon = screen.getByRole("button", { name: "Report a problem" });
  const menu = screen.getByRole("button", { name: /Northwind/u });
  fireEvent.pointerMove(icon);
  expect(await screen.findByRole("tooltip")).toBeInTheDocument();
  fireEvent.click(icon);
  await waitFor(() => {
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  act(() => {
    icon.focus();
  });
  expect(icon).toHaveFocus();
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

  act(() => {
    menu.focus();
  });
  act(() => {
    icon.focus();
  });
  expect(await screen.findByRole("tooltip")).toBeInTheDocument();
});

it("leads from the count of what is not sent to its page", async () => {
  await connected({ state: "not-sent", count: 3, syncing: false });

  fireEvent.click(screen.getByRole("link", { name: "3 not sent" }));

  expect(await screen.findByText("What is not sent")).toBeInTheDocument();
});
