import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { ResetPasswordDialog } from "~/features/settings/components/reset-password-dialog";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const THOMAS = {
  id: "thomas",
  name: "Thomas Petit",
  email: "thomas@northwind.dev",
  role: "member" as const,
  deviceCount: 2,
  you: false,
};

const LINK = {
  id: "reset-1",
  url: "https://verdikt.northwind.dev/reset/Zp4cW8sJ1uYd6HqE",
};

const host = vi.hoisted(() => ({
  createResetLink: vi.fn<(input: unknown) => Promise<unknown>>(),
  resetMemberPassword: vi.fn<(input: unknown) => Promise<unknown>>(),
  revokeAccessLink: vi.fn<(input: unknown) => Promise<null>>(),
  writeText: vi.fn<(text: string) => Promise<void>>(),
  notify: vi.fn(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: {
      get: () => Promise.resolve({ connections: [] }),
      listMembers: () => Promise.resolve({ members: [] }),
      createResetLink: (input: unknown) => host.createResetLink(input),
      resetMemberPassword: (input: unknown) => host.resetMemberPassword(input),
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
  host.createResetLink.mockReset();
  host.createResetLink.mockResolvedValue(LINK);
  host.resetMemberPassword.mockReset();
  host.resetMemberPassword.mockResolvedValue({ devicesSignedOut: 2 });
  host.revokeAccessLink.mockReset();
  host.revokeAccessLink.mockResolvedValue(null);
  host.writeText.mockReset();
  host.writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: host.writeText },
    configurable: true,
  });
});

function renderDialog(member = THOMAS) {
  const handlers = {
    onClose: vi.fn(),
    onCopied: vi.fn(),
    onRefused: vi.fn(),
    onFailed: vi.fn(),
  };
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <ResetPasswordDialog
        orgId={NORTHWIND}
        member={member}
        opener={null}
        values={{ organisation: "Northwind", server: "verdikt.northwind.dev" }}
        {...handlers}
      />
    </QueryClientProvider>,
  );
  return { ...handlers, view };
}

it("names the member and their devices, without a close button, and issues the link as it opens", async () => {
  renderDialog();

  expect(
    screen.getByRole("dialog", { name: "Reset Thomas Petit's password?" }),
  ).toHaveTextContent(
    "Their password stops working and their 2 devices are signed out at once. You get a link to send them: it opens Verdikt on a new password.",
  );
  expect(
    screen.queryByRole("button", { name: "Close" }),
  ).not.toBeInTheDocument();
  expect(await screen.findByText(LINK.url)).toBeInTheDocument();
  expect(host.createResetLink).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND,
    memberId: "thomas",
  });
  expect(host.resetMemberPassword).not.toHaveBeenCalled();
});

it.each([
  [1, "their device is signed out"],
  [0, "Their password stops working. You get"],
])("words %i devices", (count, words) => {
  renderDialog({ ...THOMAS, deviceCount: count });

  expect(screen.getByRole("dialog")).toHaveTextContent(words);
});

it("resets the password, then copies the link and keeps it", async () => {
  const { onCopied, view } = renderDialog();
  await screen.findByText(LINK.url);

  fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });

  await waitFor(() => {
    expect(onCopied).toHaveBeenCalledOnce();
  });
  expect(host.resetMemberPassword).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND,
    memberId: "thomas",
  });
  expect(host.writeText).toHaveBeenCalledExactlyOnceWith(LINK.url);
  view.unmount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(host.revokeAccessLink).not.toHaveBeenCalled();
});

it("stays open and says why when the reset fails", async () => {
  host.resetMemberPassword.mockRejectedValue(
    new ORPCError("SERVER.MEMBER_GONE"),
  );
  const { onCopied, onFailed } = renderDialog();
  await screen.findByText(LINK.url);

  fireEvent.click(screen.getByRole("button", { name: /Reset and copy link/ }));

  await waitFor(() => {
    expect(onFailed).toHaveBeenCalledOnce();
  });
  expect(onCopied).not.toHaveBeenCalled();
  expect(host.writeText).not.toHaveBeenCalled();
});

it("revokes the link on Cancel, without touching the password", async () => {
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
  expect(host.resetMemberPassword).not.toHaveBeenCalled();
});

it("cannot be closed while the reset is on its way, and keeps the link once it is sent", async () => {
  const resetting = Promise.withResolvers<unknown>();
  host.resetMemberPassword.mockReturnValue(resetting.promise);
  const { onClose, onCopied, view } = renderDialog();
  await screen.findByText(LINK.url);

  fireEvent.click(screen.getByRole("button", { name: /Reset and copy link/ }));
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();

  view.unmount();
  resetting.resolve({ devicesSignedOut: 2 });
  await waitFor(() => {
    expect(onCopied).toHaveBeenCalledOnce();
  });
  expect(host.revokeAccessLink).not.toHaveBeenCalled();
});

it("revokes the link when the reset fails after the dialog is gone", async () => {
  const resetting = Promise.withResolvers<unknown>();
  host.resetMemberPassword.mockReturnValue(resetting.promise);
  const { onFailed, view } = renderDialog();
  await screen.findByText(LINK.url);
  fireEvent.click(screen.getByRole("button", { name: /Reset and copy link/ }));
  await waitFor(() => {
    expect(host.resetMemberPassword).toHaveBeenCalledOnce();
  });

  view.unmount();
  resetting.reject(new ORPCError("SERVER.UNREACHABLE"));

  await waitFor(() => {
    expect(host.revokeAccessLink).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND,
      linkId: LINK.id,
    });
  });
  expect(onFailed).toHaveBeenCalledOnce();
});

it("keeps the link for a later Cancel when the reset fails while it is open", async () => {
  host.resetMemberPassword.mockRejectedValue(
    new ORPCError("SERVER.UNREACHABLE"),
  );
  const { onFailed, view } = renderDialog();
  await screen.findByText(LINK.url);

  fireEvent.click(screen.getByRole("button", { name: /Reset and copy link/ }));
  await waitFor(() => {
    expect(onFailed).toHaveBeenCalledOnce();
  });
  expect(host.revokeAccessLink).not.toHaveBeenCalled();

  view.unmount();
  await waitFor(() => {
    expect(host.revokeAccessLink).toHaveBeenCalledOnce();
  });
});

it("says the link could not be copied after the reset, and keeps it", async () => {
  host.writeText.mockRejectedValue(new Error("denied"));
  const { onCopied, view } = renderDialog();
  await screen.findByText(LINK.url);

  fireEvent.click(screen.getByRole("button", { name: /Reset and copy link/ }));

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith(
      "ACCESS_LINK.NOT_COPIED",
    );
  });
  expect(onCopied).not.toHaveBeenCalled();
  view.unmount();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(host.revokeAccessLink).not.toHaveBeenCalled();
});

it("hands a refused reset link to the page", async () => {
  const refusal = new ORPCError("SERVER.MEMBER_GONE");
  host.createResetLink.mockRejectedValue(refusal);
  const { onRefused } = renderDialog();

  await waitFor(() => {
    expect(onRefused).toHaveBeenCalledExactlyOnceWith(refusal);
  });
});
