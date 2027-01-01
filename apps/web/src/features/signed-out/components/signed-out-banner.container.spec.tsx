import type { MoveStatuses, SignedOutOrganisations } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { resetStores } from "~/__tests__/resettable-stores";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { SignedOutBannerContainer } from "~/features/signed-out/signed-out-banner.container";

const TITLE =
  "2 items are only on the server of Northwind, and you are signed out of it.";

const host = vi.hoisted(() => ({
  onlyOnServer: vi.fn<(input: unknown) => Promise<MoveStatuses>>(),
  listSignedOut: vi.fn<() => Promise<SignedOutOrganisations>>(),
}));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    deviceStorage: { onlyOnServer: host.onlyOnServer },
    server: { listSignedOut: host.listSignedOut },
  });
});

function moved(id: string): MoveStatuses["moves"][number] {
  return {
    kind: "conversations",
    id,
    name: "Fix the login",
    bytes: 1000,
    taskId: null,
    taskTitle: null,
    organisationId: NORTHWIND_ID,
    state: "moved",
    reason: null,
    leavesAt: null,
  };
}

function open(): void {
  const router = createRouter({
    routeTree: createRootRoute({ component: SignedOutBannerContainer }),
    history: createMemoryHistory(),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  resetStores();
  host.onlyOnServer.mockResolvedValue({ moves: [moved("a"), moved("b")] });
  host.listSignedOut.mockResolvedValue({
    organisations: [
      {
        orgId: NORTHWIND_ID,
        name: "Northwind",
        origin: "https://verdikt.northwind.dev",
      },
    ],
  });
});

it("says how many items can no longer be read, and where to sign in again", async () => {
  open();

  expect(await screen.findByText(TITLE)).toBeInTheDocument();
  expect(
    screen.getByText(
      "Sign in again to read them. If you were removed from it, they can no longer be read.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    `/settings/organization/connect?to=${NORTHWIND_ID}`,
  );
  expect(host.onlyOnServer).toHaveBeenCalledWith({
    orgId: null,
    taskId: null,
  });
});

it("stays away once dismissed, until there are others", async () => {
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  expect(screen.queryByText(TITLE)).not.toBeInTheDocument();

  host.onlyOnServer.mockResolvedValue({ moves: [moved("a")] });
  open();

  expect(
    await screen.findByText(
      "1 item is only on the server of Northwind, and you are signed out of it.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "Sign in again to read it. If you were removed from it, it can no longer be read.",
    ),
  ).toBeInTheDocument();
});

it("still warns when the organization was never named", async () => {
  host.listSignedOut.mockResolvedValue({ organisations: [] });
  open();

  expect(
    await screen.findByText(
      "2 items are only on the server of an organization, and you are signed out of it.",
    ),
  ).toBeInTheDocument();
});
