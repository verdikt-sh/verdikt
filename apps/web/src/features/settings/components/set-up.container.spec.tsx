import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useLocation,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { SetUpContainer } from "~/features/settings/set-up.container";

const TOKEN = "Zk7Qm2x9RtVbA4nLpW3eYc8uHs6dFj1oGa5iKq0rT2v";

const LINK = `https://verdikt.northwind.dev/invite/${TOKEN}`;

const NOT_A_LINK =
  "Paste the first admin link from your server's logs, such as https://verdikt.your-company.com/invite/…";

const host = vi.hoisted(() => ({
  openAccessLink: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    server: {
      openAccessLink: (input) => host.openAccessLink(input) as never,
    },
  }),
);

beforeEach(() => {
  host.openAccessLink.mockReset();
  host.openAccessLink.mockResolvedValue({
    kind: "first-admin",
    server: { host: "verdikt.northwind.dev" },
  });
});

function JoinProbe() {
  const opened = useLocation({
    select: (location) => location.state.accessLink ?? null,
  });
  return <main aria-label="Join">{JSON.stringify(opened)}</main>;
}

function openSettings() {
  const root = createRootRoute({ component: Outlet });
  const router = createRouter({
    history: createMemoryHistory({
      initialEntries: ["/settings/organization"],
    }),
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/settings/organization",
        component: SetUpContainer,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/join",
        component: JoinProbe,
      }),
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

async function paste(text: string): Promise<void> {
  const user = userEvent.setup();
  const field = await screen.findByLabelText("First admin link");
  await user.clear(field);
  if (text !== "") {
    await user.click(field);
    await user.paste(text);
  }
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

it("offers to set up a new organization with the first admin link", async () => {
  openSettings();

  expect(
    await screen.findByRole("heading", { name: "Set up a new organization" }),
  ).toBeVisible();
  expect(screen.getByLabelText("First admin link")).toHaveAttribute(
    "placeholder",
    "https://verdikt.your-company.com/invite/…",
  );
});

it("hands the pasted link to the app, then opens Join on it", async () => {
  const router = openSettings();

  await paste(`  ${LINK}\n`);

  expect(await screen.findByRole("main", { name: "Join" })).toHaveTextContent(
    "first-admin",
  );
  expect(host.openAccessLink).toHaveBeenCalledWith({
    kind: "join",
    server: "https://verdikt.northwind.dev",
    token: TOKEN,
  });
  expect(router.state.location.pathname).toBe("/join");
  expect(router.state.location.href).not.toContain(TOKEN);
});

it.each([
  ["nothing", ""],
  ["a server address", "https://verdikt.northwind.dev"],
  ["a reset link", `https://verdikt.northwind.dev/reset/${TOKEN}`],
])(
  "says what to paste when given %s, and opens nothing",
  async (_case, text) => {
    const router = openSettings();

    await paste(text);

    const field = screen.getByLabelText("First admin link");
    expect(await screen.findByText(NOT_A_LINK)).toBeVisible();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(NOT_A_LINK);
    expect(host.openAccessLink).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/settings/organization");
  },
);

it("clears the error once a valid link is pasted", async () => {
  openSettings();
  await paste("not a link");
  expect(await screen.findByText(NOT_A_LINK)).toBeVisible();

  await paste(LINK);

  expect(await screen.findByRole("main", { name: "Join" })).toBeVisible();
});

it("says why the app could not take the link, and stays", async () => {
  host.openAccessLink.mockRejectedValue(new ORPCError("TOO_MANY_REQUESTS"));
  const router = openSettings();

  await paste(LINK);

  expect(await screen.findByText("Something went wrong")).toBeVisible();
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });
  expect(router.state.location.pathname).toBe("/settings/organization");
});

it("continues on ⌘↩ in the link field, without also confirming the Connect form", async () => {
  openSettings();
  const confirmed: boolean[] = [];
  const listen = (event: KeyboardEvent): void => {
    if (event.key === "Enter") {
      confirmed.push(event.defaultPrevented);
    }
  };
  window.addEventListener("keydown", listen);
  const user = userEvent.setup();

  await user.click(await screen.findByLabelText("First admin link"));
  await user.paste(LINK);
  await user.keyboard("{Meta>}{Enter}{/Meta}");

  window.removeEventListener("keydown", listen);
  expect(await screen.findByRole("main", { name: "Join" })).toBeVisible();
  expect(host.openAccessLink).toHaveBeenCalledOnce();
  expect(confirmed).toEqual([true]);
});

it("opens the link once while it waits, even when Enter is pressed again", async () => {
  host.openAccessLink.mockReturnValue(new Promise(() => {}));
  openSettings();
  const user = userEvent.setup();

  await user.click(await screen.findByLabelText("First admin link"));
  await user.paste(LINK);
  await user.keyboard("{Enter}");
  await user.keyboard("{Enter}");

  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(host.openAccessLink).toHaveBeenCalledOnce();
});
