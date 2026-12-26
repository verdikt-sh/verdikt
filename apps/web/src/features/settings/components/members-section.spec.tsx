import type { Member } from "@repo/sdk";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { ConfirmFocus } from "~/components/confirm-dialog";
import { TooltipProvider } from "~/components/ui/tooltip";
import { MembersSection } from "~/features/settings/components/members-section";

const MARIE: Member = {
  id: "marie",
  name: "Marie Dubois",
  email: "marie@northwind.dev",
  role: "owner",
  deviceCount: 2,
  you: false,
};

const THOMAS: Member = {
  id: "thomas",
  name: "Thomas Petit",
  email: "thomas@northwind.dev",
  role: "member",
  deviceCount: 2,
  you: false,
};

const LÉA: Member = {
  id: "lea",
  name: "Léa Bernard",
  email: "lea@northwind.dev",
  role: "member",
  deviceCount: 1,
  you: false,
};

function renderSection({
  members = [MARIE, THOMAS],
  failed = false,
  retrying = false,
}: {
  members?: Member[] | "loading";
  failed?: boolean;
  retrying?: boolean;
} = {}) {
  const handlers = {
    onRetry: vi.fn(),
    onInvite: vi.fn(),
    onReset: vi.fn(),
    onRemove: vi.fn<(member: Member, focus: ConfirmFocus) => void>(),
  };
  render(
    <MembersSection
      members={members === "loading" ? undefined : members}
      failed={failed}
      retrying={retrying}
      listedAt={0}
      organisation="Northwind"
      {...handlers}
    />,
    { wrapper: TooltipProvider },
  );
  return handlers;
}

async function choose(name: string, item: string): Promise<void> {
  fireEvent.keyDown(
    screen.getByRole("button", { name: `Actions for ${name}` }),
    {
      key: "Enter",
    },
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
  await waitFor(() => {
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
}

it("titles the members with their count and lists them", () => {
  renderSection();

  const section = screen.getByRole("region", { name: "Members" });
  expect(section).toHaveTextContent("Members2");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
});

it("says the members are loading, with Invite already there", () => {
  renderSection({ members: "loading" });

  expect(screen.getByRole("status")).toHaveTextContent("Loading members…");
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Invite" })).toBeEnabled();
});

it("holds Try again while it lists the members again", () => {
  renderSection({ members: "loading", failed: true, retrying: true });

  expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

it("says the members could not be loaded, and lists them again on Try again", () => {
  const { onRetry } = renderSection({ members: "loading", failed: true });

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Members could not be loaded.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledOnce();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});

it("invites, from the Invite button", () => {
  const { onInvite } = renderSection();
  const invite = screen.getByRole("button", { name: "Invite" });

  fireEvent.click(invite);

  expect(onInvite).toHaveBeenCalledExactlyOnceWith(invite);
});

it("resets a password from the row's menu, which focus returns to", async () => {
  const { onReset } = renderSection();

  await choose("Thomas Petit", "Reset password…");

  expect(onReset).toHaveBeenCalledExactlyOnceWith(
    THOMAS,
    screen.getByRole("button", { name: "Actions for Thomas Petit" }),
  );
});

it("asks to remove a member, with the row's menu to return to, and moves no focus yet", async () => {
  const { onRemove } = renderSection({ members: [MARIE, THOMAS, LÉA] });

  await choose("Thomas Petit", "Remove from Northwind");

  expect(onRemove).toHaveBeenCalledExactlyOnceWith(THOMAS, {
    opener: screen.getByRole("button", { name: "Actions for Thomas Petit" }),
    moveOn: expect.any(Function),
  });
  expect(
    screen.getByRole("button", { name: "Actions for Léa Bernard" }),
  ).not.toHaveFocus();
});

it("moves the focus on to the next member's menu once one is removed", async () => {
  const { onRemove } = renderSection({ members: [MARIE, THOMAS, LÉA] });
  await choose("Thomas Petit", "Remove from Northwind");

  onRemove.mock.calls[0]?.[1].moveOn();

  expect(
    screen.getByRole("button", { name: "Actions for Léa Bernard" }),
  ).toHaveFocus();
});

it("moves the focus on to Invite once the last member with a menu is removed", async () => {
  const { onRemove } = renderSection();
  await choose("Thomas Petit", "Remove from Northwind");

  onRemove.mock.calls[0]?.[1].moveOn();

  expect(screen.getByRole("button", { name: "Invite" })).toHaveFocus();
});
