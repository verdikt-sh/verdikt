import type { RunMerge, UnmarkedConflict } from "@repo/sdk";
import type { ChooseVersionInput, VersionChoice } from "@repo/sdk/variant";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { VersionChoiceBanner } from "~/features/task-work/components/version-choice-banner";

const host = vi.hoisted(() => ({
  chooseVersion: vi.fn<(input: ChooseVersionInput) => Promise<VersionChoice>>(),
  leaveLaneOut:
    vi.fn<
      (input: {
        runId: string;
        seq: number;
        lane: string;
      }) => Promise<{ handled: boolean }>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: { leaveLaneOut: host.leaveLaneOut },
    variant: { chooseVersion: host.chooseVersion },
  });
});

beforeEach(() => {
  host.chooseVersion.mockReset();
  host.leaveLaneOut.mockReset();
});

const LOGO: UnmarkedConflict = {
  path: "logo.svg",
  names: ["logo.svg"],
  versions: { before: "deleted", lane: "changed" },
  from: { kind: "lane", lane: "docs" },
  edited: false,
  chosen: null,
};

const ICON: UnmarkedConflict = {
  ...LOGO,
  path: "icon.png",
  names: ["icon.png"],
  versions: { before: "changed", lane: "changed" },
};

const RUN = {
  runId: "r",
  seq: 4,
  conflict: { seq: 4, lane: "design", leavable: true },
};

const AGENT = {
  seq: 5,
  sessionId: "s",
  review: false,
  paths: ["a.md"],
  hunks: 1,
  runsOnce: false,
};

function heldOn(
  unmarked: UnmarkedConflict[],
  more: Partial<RunMerge> = {},
): RunMerge {
  return {
    phase: "held",
    lanes: [
      { lane: "docs", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
      {
        lane: "design",
        outcome: "conflict",
        paths: unmarked.map(({ path }) => path),
        hunks: 0,
        unmarked,
      },
    ],
    next: null,
    failure: "choice",
    resolve: { agent: null, model: "sonnet", effort: "medium", always: false },
    agent: null,
    ...more,
  };
}

function banner(merge: RunMerge, run = RUN) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <VersionChoiceBanner run={run} merge={merge} />
      <ToasterMount />
    </QueryClientProvider>
  );
}

function labels(): (string | null)[] {
  return screen.getAllByRole("button").map((button) => button.textContent);
}

it("says what each part did to the only file, offers both versions, and keeps the one chosen in one click", async () => {
  host.chooseVersion.mockResolvedValue({ outcome: "chosen" });
  render(banner(heldOn([LOGO])));

  expect(screen.getByRole("status")).toHaveTextContent(
    "docs deleted logo.svg, design changed it",
  );
  expect(labels()).toEqual([
    "Delete the file",
    "Keep design",
    "Leave design out",
  ]);

  fireEvent.click(screen.getByRole("button", { name: "Keep design" }));

  await vi.waitFor(() => {
    expect(host.chooseVersion).toHaveBeenCalledExactlyOnceWith({
      runId: "r",
      seq: 4,
      lane: "design",
      path: "logo.svg",
      version: "lane",
    });
  });
  await vi.waitFor(() => {
    expect(
      screen.getByRole("button", { name: "Delete the file" }),
    ).toBeDisabled();
  });
});

it.each([
  [
    { ...LOGO, versions: { before: "changed", lane: "deleted" } },
    "docs changed logo.svg, design deleted it",
    ["Keep docs", "Delete the file"],
  ],
  [ICON, "docs and design both changed icon.png", ["Keep docs", "Keep design"]],
  [
    { ...LOGO, from: { kind: "task" } },
    "The task deleted logo.svg, design changed it",
    ["Delete the file", "Keep design"],
  ],
  [
    { ...ICON, from: { kind: "task" } },
    "The task and design both changed icon.png",
    ["Keep the task’s version", "Keep design"],
  ],
  [
    { ...ICON, from: null },
    "The files so far and design both changed icon.png",
    ["Keep the version so far", "Keep design"],
  ],
  [
    { ...LOGO, from: null },
    "The files so far no longer have logo.svg, design changed it",
    ["Delete the file", "Keep design"],
  ],
  [
    {
      ...LOGO,
      from: null,
      versions: { before: "changed", lane: "deleted" },
    },
    "The files so far changed logo.svg, design deleted it",
    ["Keep the version so far", "Delete the file"],
  ],
  [
    { ...LOGO, edited: true },
    "logo.svg was changed since the merge. Keeping another version replaces it.",
    ["Keep the file as it is", "Delete the file", "Keep design"],
  ],
  [
    { ...LOGO, names: ["a.md", "b.md"], versions: null, from: null },
    "Git could not combine a.md and b.md: they were moved, deleted or replaced on both sides",
    ["Keep the files as they are"],
  ],
] satisfies [UnmarkedConflict, string, string[]][])(
  "says and offers what the file allows: %o",
  (conflict, text, offers) => {
    render(banner(heldOn([conflict])));

    expect(screen.getByRole("status")).toHaveTextContent(text);
    expect(labels()).toEqual([...offers, "Leave design out"]);
  },
);

it.each([
  ["a deletion and a change", LOGO, ["Delete the file", "Keep design"]],
  [
    "a file changed by hand",
    { ...LOGO, edited: true },
    ["Keep the file as it is", "Delete the file", "Keep design"],
  ],
] satisfies [string, UnmarkedConflict, string[]][])(
  "puts no version forward for %s: they all look the same, and none has the focus",
  (_, conflict, versions) => {
    render(banner(heldOn([conflict])));

    for (const name of versions) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "data-variant",
        "outline",
      );
    }
    expect(
      screen.getByRole("button", { name: "Leave design out" }),
    ).toHaveAttribute("data-variant", "ghost");
    expect(document.body).toHaveFocus();
  },
);

it("lists the files that still wait one by one, each with its own versions, chosen from the keyboard", async () => {
  host.chooseVersion.mockResolvedValue({ outcome: "chosen" });
  const user = userEvent.setup();
  render(
    banner(heldOn([{ ...LOGO, path: "a.svg", chosen: "lane" }, LOGO, ICON])),
  );

  expect(screen.getByRole("status")).toHaveTextContent(
    "Choose the version to keep of each file 1 of 3 chosen.",
  );
  expect(screen.queryByText(/a\.svg/u)).not.toBeInTheDocument();
  const icon = within(screen.getByRole("region", { name: "icon.png" }));
  expect(
    within(screen.getByRole("region", { name: "logo.svg" })).getByRole(
      "button",
      { name: "Delete the file" },
    ),
  ).toBeEnabled();

  await user.tab();
  expect(
    screen.getByRole("button", { name: "Leave design out" }),
  ).toHaveFocus();
  await user.tab();
  await user.tab();
  await user.tab();
  expect(icon.getByRole("button", { name: "Keep docs" })).toHaveFocus();
  await user.keyboard("{Enter}");

  await vi.waitFor(() => {
    expect(host.chooseVersion).toHaveBeenCalledWith(
      expect.objectContaining({ path: "icon.png", version: "before" }),
    );
  });
});

it.each([
  ["refused", /no longer waits for a choice/u],
  ["failed", /could not be written/u],
] as const)(
  "says when the choice was %s, and lets the user choose again",
  async (outcome, text) => {
    host.chooseVersion.mockResolvedValue({ outcome });
    render(banner(heldOn([LOGO])));

    fireEvent.click(screen.getByRole("button", { name: "Keep design" }));

    expect(await screen.findByText(text)).toBeVisible();
    expect(screen.getByRole("button", { name: "Keep design" })).toBeEnabled();
  },
);

it("leaves the part out, unless it cannot be", async () => {
  host.leaveLaneOut.mockResolvedValue({ handled: true });
  const { rerender } = render(banner(heldOn([LOGO])));

  fireEvent.click(screen.getByRole("button", { name: "Leave design out" }));

  await vi.waitFor(() => {
    expect(host.leaveLaneOut).toHaveBeenCalledWith({
      runId: "r",
      seq: 4,
      lane: "design",
    });
  });
  rerender(
    banner(heldOn([LOGO]), {
      ...RUN,
      conflict: { ...RUN.conflict, leavable: false },
    }),
  );
  expect(
    screen.queryByRole("button", { name: "Leave design out" }),
  ).not.toBeInTheDocument();
});

it("shows on the page of the agent that resolved the text too, and on no other step", () => {
  const merge = heldOn([LOGO], { agent: AGENT });
  const { rerender } = render(banner(merge, { ...RUN, seq: 5 }));
  expect(screen.getByRole("status")).toBeVisible();

  rerender(banner(merge, { ...RUN, seq: 1 }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("shows nothing while the agent resolves the text, nor while it left markers", () => {
  const { rerender } = render(
    banner(heldOn([LOGO], { phase: "resolving", failure: null, agent: AGENT })),
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();

  rerender(banner(heldOn([LOGO], { failure: "markers", agent: AGENT })));
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
