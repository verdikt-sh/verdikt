import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";

import { MoveToPersonalDialog } from "~/features/move-task/components/move-to-personal-dialog";

type Props = ComponentProps<typeof MoveToPersonalDialog>;

const LEAVES =
  "The task leaves Northwind, and you keep working on it as before.";
const GONE = `${LEAVES} Your team no longer sees it, its documents or your comments.`;
const OUT_OF_REACH = `${LEAVES} The server can't be reached: your team still sees the task until it can.`;
const UNCHECKED = `${LEAVES} Your team no longer sees it once the server is reached.`;
const PAUSED = `${LEAVES} Sharing is paused: your team still sees the task until it resumes.`;
const PICKED_UP =
  "If a teammate picked up this task, their agent stops and they can't continue it. Their code stays on their computer.";
const COMMENTS =
  "Your teammates' comments, and your replies in their threads, don't come with it.";
const MAYBE_COMMENTS =
  "If your teammates commented, their comments, and your replies in their threads, don't come with it.";
const DELETED = "The server's copies of its conversations are deleted.";
const DELETED_LATER =
  "The server's copies of its conversations are deleted once it can be reached.";
const KEPT =
  "The server's copies of its conversations stay until the server is updated.";
const UNKNOWN =
  "If the server has copies of its conversations, they are deleted once it can do it.";

const MISMATCH = {
  outdated: "app",
  version: "0.1.0",
  neededVersion: "0.4.0",
} as const;

function open({
  connection = {},
  membersCommented = false,
  onlyOnServer = null,
}: {
  onlyOnServer?: Props["onlyOnServer"];
  connection?: Partial<NonNullable<Props["connection"]>>;
  membersCommented?: boolean | null;
}): { paragraph: string | null; points: (string | null)[] } {
  render(
    <MoveToPersonalDialog
      organisation="Northwind"
      connection={{
        link: "reachable",
        incompatibility: null,
        copiesConversations: false,
        deletesConversations: true,
        ...connection,
      }}
      membersCommented={membersCommented}
      onlyOnServer={onlyOnServer}
      opener={null}
      onClose={vi.fn<() => void>()}
      onConfirm={vi.fn<() => void>()}
    />,
  );
  const dialog = screen.getByRole("dialog", { name: "Move to Personal?" });
  const described = dialog.getAttribute("aria-describedby") ?? "";
  return {
    paragraph: document.getElementById(described)?.textContent ?? null,
    points: within(dialog)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  };
}

it("says the least when nobody commented and the server keeps no conversations", () => {
  expect(open({})).toEqual({ paragraph: GONE, points: [PICKED_UP] });
});

it("says everything when teammates commented and the server has copies it can delete", () => {
  expect(
    open({
      connection: { copiesConversations: true },
      membersCommented: true,
    }),
  ).toEqual({ paragraph: GONE, points: [PICKED_UP, COMMENTS, DELETED] });
});

it("does not claim to know whether teammates commented when it could not be read", () => {
  expect(open({ membersCommented: null }).points).toEqual([
    PICKED_UP,
    MAYBE_COMMENTS,
  ]);
});

it.each([
  {
    copiesConversations: true,
    deletesConversations: false,
    membersReadInsights: false,
    link: "reachable",
    says: KEPT,
  },
  {
    copiesConversations: null,
    deletesConversations: null,
    membersReadInsights: null,
    link: "unchecked",
    says: UNKNOWN,
  },
  {
    copiesConversations: true,
    deletesConversations: null,
    membersReadInsights: null,
    link: "unreachable",
    says: UNKNOWN,
  },
  {
    copiesConversations: true,
    deletesConversations: true,
    membersReadInsights: true,
    link: "unreachable",
    says: DELETED_LATER,
  },
] as const)(
  "says what becomes of the conversation copies when copied is $copiesConversations, deletable is $deletesConversations and the server is $link",
  ({ says, ...connection }) => {
    expect(open({ connection }).points).toEqual([PICKED_UP, says]);
  },
);

it.each([
  {
    state: "out of reach",
    link: "unreachable",
    paused: null,
    OUT: OUT_OF_REACH,
  },
  { state: "paused", link: "reachable", paused: MISMATCH, OUT: PAUSED },
  {
    state: "not checked yet",
    link: "unchecked",
    paused: null,
    OUT: UNCHECKED,
  },
] as const)(
  "does not say the team already stopped seeing the task while the server is $state",
  ({ link, paused, OUT }) => {
    expect(
      open({ connection: { link, incompatibility: paused } }).paragraph,
    ).toBe(OUT);
  },
);

it("says what would be lost with the server's copies, and offers to bring it back first", () => {
  const bringBack = vi.fn<() => void>();
  open({
    onlyOnServer: {
      count: 2,
      bytes: 3_000_000,
      isComingBack: false,
      bringBack,
    },
  });

  const dialog = screen.getByRole("dialog", { name: "Move to Personal?" });
  expect(dialog).toHaveTextContent(
    "2 items, 3 MB, are kept only on the server of Northwind",
  );
  expect(dialog).toHaveTextContent(
    "If you move the task now, the server deletes it all and nothing brings it back.",
  );
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Bring back first" }),
  );
  expect(bringBack).toHaveBeenCalledOnce();
  expect(
    within(dialog).getByRole("button", { name: /^Move without them/u }),
  ).toBeEnabled();
});

it("holds the move while they come back", () => {
  open({
    onlyOnServer: {
      count: 1,
      bytes: 3,
      isComingBack: true,
      bringBack: vi.fn<() => void>(),
    },
  });

  expect(
    screen.getByRole("button", { name: /^Move without them/u }),
  ).toBeDisabled();
  expect(screen.getByRole("button", { name: "Bringing back…" })).toBeDisabled();
});
