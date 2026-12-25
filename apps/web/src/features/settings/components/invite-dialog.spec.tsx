import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { InviteDialog } from "~/features/settings/components/invite-dialog";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const LINK = {
  id: "invitation-1",
  url: "https://verdikt.northwind.dev/invite/k7Qm2x9RtVbA4nLp",
};

const host = vi.hoisted(() => ({
  createInvitationLink: vi.fn<() => Promise<unknown>>(),
  revokeAccessLink: vi.fn<(input: unknown) => Promise<null>>(),
  writeText: vi.fn<(text: string) => Promise<void>>(),
  notify: vi.fn(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: {
      get: () => Promise.resolve({ connections: [] }),
      createInvitationLink: () => host.createInvitationLink(),
      revokeAccessLink: (input: unknown) => host.revokeAccessLink(input),
    },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: null }),
    },
    sync: { mode: () => Promise.resolve("solo") },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyFailure: failureNoticeOn(host.notify),
    notifyFixedFailure: (_error: unknown, code: string) => host.notify(code),
  };
});

beforeEach(() => {
  host.notify.mockReset();
  host.createInvitationLink.mockReset();
  host.createInvitationLink.mockResolvedValue(LINK);
  host.revokeAccessLink.mockReset();
  host.revokeAccessLink.mockResolvedValue(null);
  host.writeText.mockReset();
  host.writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: host.writeText },
    configurable: true,
  });
});

function renderDialog(opener: HTMLElement | null = null) {
  const onClose = vi.fn();
  const onCopied = vi.fn();
  const onRefused = vi.fn();
  const queryClient = new QueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <InviteDialog
        orgId={NORTHWIND}
        values={{ organisation: "Northwind", server: "verdikt.northwind.dev" }}
        opener={opener}
        onClose={onClose}
        onCopied={onCopied}
        onRefused={onRefused}
      />
    </QueryClientProvider>,
  );
  return { onClose, onCopied, onRefused, view };
}

it("issues the link as it opens, with Copy link greyed until it comes", async () => {
  host.createInvitationLink.mockReturnValue(new Promise(() => undefined));
  renderDialog();

  expect(
    screen.getByRole("dialog", { name: "Invite to Northwind" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Copy link/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  await waitFor(() => {
    expect(host.createInvitationLink).toHaveBeenCalledOnce();
  });
});

it("copies the link, keeps it, and says so", async () => {
  const { onCopied, view } = renderDialog();

  expect(await screen.findByText(LINK.url)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Copy link/ }));

  await waitFor(() => {
    expect(onCopied).toHaveBeenCalledOnce();
  });
  expect(host.writeText).toHaveBeenCalledExactlyOnceWith(LINK.url);
  view.unmount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(host.revokeAccessLink).not.toHaveBeenCalled();
});

it("copies the link on ⌘↵", async () => {
  const { onCopied } = renderDialog();
  await screen.findByText(LINK.url);

  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  await waitFor(() => {
    expect(onCopied).toHaveBeenCalledOnce();
  });
});

it("revokes the link when it closes without copying", async () => {
  const { onClose, view } = renderDialog();
  await screen.findByText(LINK.url);

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledOnce();
  view.unmount();

  await waitFor(() => {
    expect(host.revokeAccessLink).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND,
      linkId: LINK.id,
    });
  });
});

it("revokes a link that arrives after it closed", async () => {
  const { promise, resolve } = Promise.withResolvers<unknown>();
  host.createInvitationLink.mockReturnValue(promise);
  const { view } = renderDialog();

  view.unmount();
  resolve(LINK);

  await waitFor(() => {
    expect(host.revokeAccessLink).toHaveBeenCalledOnce();
  });
});

it("says in the box why no link came, with Copy link still greyed", async () => {
  host.createInvitationLink.mockRejectedValue(
    new ORPCError("SERVER.UNREACHABLE"),
  );
  renderDialog();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Can't reach verdikt.northwind.dev.",
  );
  expect(screen.getByRole("button", { name: /Copy link/ })).toBeDisabled();
});

it("hands a refused link to the page, which decides what the refusal means", async () => {
  const refusal = new ORPCError("SERVER.NOT_ALLOWED");
  host.createInvitationLink.mockRejectedValue(refusal);
  const { onRefused } = renderDialog();

  await waitFor(() => {
    expect(onRefused).toHaveBeenCalledExactlyOnceWith(refusal);
  });
});

it("says the link could not be copied, stays open, and still revokes it on Cancel", async () => {
  host.writeText.mockRejectedValue(new Error("denied"));
  const { onCopied, view } = renderDialog();
  await screen.findByText(LINK.url);

  fireEvent.click(screen.getByRole("button", { name: /Copy link/ }));

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith(
      "ACCESS_LINK.NOT_COPIED",
    );
  });
  expect(onCopied).not.toHaveBeenCalled();
  view.unmount();
  await waitFor(() => {
    expect(host.revokeAccessLink).toHaveBeenCalledOnce();
  });
});

it("says the link still works when revoking it fails", async () => {
  host.revokeAccessLink.mockRejectedValue(new ORPCError("SERVER.UNREACHABLE"));
  const { view } = renderDialog();
  await screen.findByText(LINK.url);

  view.unmount();

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith(
      "ACCESS_LINK.NOT_REVOKED",
    );
  });
});

it("gives the focus back to what opened it", async () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  const { onClose, view } = renderDialog(opener);
  await screen.findByText(LINK.url);

  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
  view.unmount();

  await waitFor(() => {
    expect(opener).toHaveFocus();
  });
  opener.remove();
});
