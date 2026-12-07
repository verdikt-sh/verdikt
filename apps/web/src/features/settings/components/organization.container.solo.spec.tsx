import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { OrganizationContainer } from "~/features/settings/organization.container";
import { syncAnnouncementQuery } from "~/lib/host-queries";
import { notify, notifyWithAction } from "~/lib/notify";

const ANNOUNCED = "Connecting shares what is already on this device";

const host = vi.hoisted(() => ({
  announcement: vi.fn<() => Promise<unknown>>(),
  run: vi.fn<() => Promise<unknown>>(),
  reveal: vi.fn<(input: unknown) => Promise<unknown>>(),
  never: () => new Promise(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { never } = host;
  const client = {
    server: {
      get: () => Promise.resolve({ connection: null }),
      check: () => Promise.resolve(null),
      connect: never,
      listDevices: never,
      signOutDevice: never,
      listMembers: never,
      removeMember: never,
      createInvitationLink: never,
      createResetLink: never,
      resetMemberPassword: never,
      revokeAccessLink: never,
    },
    sync: {
      mode: () => Promise.resolve("solo"),
      status: () => Promise.resolve({ status: { state: "solo" }, next: 1 }),
      announcement: () => host.announcement(),
    },
    export: {
      run: () => host.run(),
      reveal: (input: unknown) => host.reveal(input),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
  };
});

vi.mock("~/lib/notify", () => ({ notify: vi.fn(), notifyWithAction: vi.fn() }));

beforeEach(() => {
  host.announcement.mockReset();
  host.announcement.mockResolvedValue({ tasks: 0, documents: 0, comments: 0 });
  host.run.mockReset();
  host.reveal.mockReset();
  vi.mocked(notify).mockReset();
  vi.mocked(notifyWithAction).mockReset();
});

function openOrganization(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <OrganizationContainer upload={null} setUp={<p>Set up slot</p>} />
    </QueryClientProvider>,
  );
  return queryClient;
}

it("says this device holds the only copy, above the Connect form", async () => {
  openOrganization();

  const notice = await screen.findByRole("note", {
    name: "The only copy of your work is on this device.",
  });
  expect(
    notice.compareDocumentPosition(
      screen.getByRole("heading", { name: "Connect with an existing account" }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("offers to set up a new organization below the Connect form", async () => {
  openOrganization();

  const connect = await screen.findByRole("heading", {
    name: "Connect with an existing account",
  });
  expect(
    connect.compareDocumentPosition(screen.getByText("Set up slot")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("announces what connecting shares before and once the counts arrive, in the same box", async () => {
  const counts = Promise.withResolvers<unknown>();
  host.announcement.mockReturnValue(counts.promise);
  openOrganization();

  const before = await screen.findByRole("note", { name: ANNOUNCED });
  expect(before).toHaveTextContent(
    "Your tasks, their documents and comments go to the server and become visible to everyone in the organization.",
  );

  counts.resolve({ tasks: 65, documents: 236, comments: 168 });

  await waitFor(() => {
    expect(screen.getByRole("note", { name: ANNOUNCED })).toHaveTextContent(
      "Your 65 tasks, their 236 documents and 168 comments go to the server",
    );
  });
  expect(screen.getByRole("note", { name: ANNOUNCED })).toBe(before);
});

it("keeps the announcement without numbers once the host fails to count", async () => {
  host.announcement.mockRejectedValue(new Error("the disk failed"));
  const queryClient = openOrganization();

  await waitFor(() => {
    expect(
      queryClient.getQueryState(syncAnnouncementQuery().queryKey)?.status,
    ).toBe("error");
  });
  expect(screen.getByRole("note", { name: ANNOUNCED })).toHaveTextContent(
    "Your tasks, their documents and comments go to the server and become visible to everyone in the organization.",
  );
});

it("exports a copy from the notice, then shows it in Finder from the toast", async () => {
  const name = "verdikt-export-2026-11-13.zip";
  const written = Promise.withResolvers<unknown>();
  host.run.mockReturnValue(written.promise);
  host.reveal.mockResolvedValue(null);
  openOrganization();

  const button = await screen.findByRole("button", { name: "Export a copy" });
  fireEvent.click(button);
  await waitFor(() => {
    expect(button).toBeDisabled();
  });
  written.resolve({ name, shownPath: `~/Downloads/${name}` });

  await waitFor(() => {
    expect(notifyWithAction).toHaveBeenCalledWith("EXPORT.DONE", {
      values: { file: `~/Downloads/${name}` },
      onAction: expect.any(Function),
    });
  });
  expect(button).toBeEnabled();
  vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();
  await waitFor(() => {
    expect(host.reveal).toHaveBeenCalledWith({ name });
  });
});

it("says an export failed by its code", async () => {
  host.run.mockRejectedValue(new Error("the disk failed"));
  openOrganization();

  fireEvent.click(await screen.findByRole("button", { name: "Export a copy" }));

  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(notifyWithAction).not.toHaveBeenCalled();
});
