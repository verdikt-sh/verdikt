import type { RunMerge } from "@repo/sdk";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { JoinBlock } from "~/features/task-work/components/join-block";

function mergeOf(more: Partial<RunMerge>): RunMerge {
  return {
    phase: "done",
    lanes: [
      { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
      { lane: "ui", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
    ],
    next: { id: "check", does: "pnpm test" },
    failure: null,
    resolve: { agent: null, model: "sonnet", effort: "medium", always: false },
    agent: null,
    ...more,
  };
}

function stepTexts(): string[] {
  return screen.getAllByRole("listitem").map((item) => item.textContent);
}

it("tells that all parts stay, checks them with git, merges them with no agent, then plays the next step", () => {
  render(<JoinBlock merge={mergeOf({})} />);

  expect(screen.getByText("merge · all parts")).toBeVisible();
  expect(
    screen.getByText(/Each part did a different piece of the work/u),
  ).toBeVisible();
  expect(stepTexts()).toEqual([
    "1Checked with git merge-treeapi clean · ui clean",
    "2api and ui merged into the taskno agent: nothing rewritten, costs nothing",
    "3Then check runspnpm test, the flow's next step",
  ]);
});

it("marks the step the merge is at as active and the following ones as still to come", () => {
  render(<JoinBlock merge={mergeOf({ phase: "merging", lanes: [] })} />);

  const marks = screen
    .getAllByRole("listitem")
    .map((item) => item.getAttribute("data-state"));
  expect(marks).toEqual(["done", "active", "next"]);
});

it("says a lane left out of the merge and leaves it out of what was merged", () => {
  render(
    <JoinBlock
      merge={mergeOf({
        lanes: [
          { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
          {
            lane: "docs",
            outcome: "left-out",
            paths: [],
            hunks: 0,
            unmarked: [],
          },
        ],
        next: null,
      })}
    />,
  );

  expect(stepTexts()).toEqual([
    "1Checked with git merge-treeapi clean · docs left out",
    "2api merged into the taskno agent: nothing rewritten, costs nothing",
  ]);
});

it("says why the merge stopped, on a conflict or on a git failure, and that nothing was merged", () => {
  const conflict = mergeOf({
    phase: "held",
    lanes: [
      { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
      {
        lane: "docs",
        outcome: "conflict",
        paths: ["docs/api.md"],
        hunks: 1,
        unmarked: [],
      },
    ],
    failure: "conflict",
  });
  const { rerender } = render(<JoinBlock merge={conflict} />);

  expect(stepTexts()[0]).toBe(
    "1Checked with git merge-treeapi clean · docs: 1 conflict in docs/api.md",
  );
  expect(
    screen
      .getAllByRole("listitem")
      .map((item) => item.getAttribute("data-state")),
  ).toEqual(["active", "next", "next"]);
  expect(screen.getByText(/conflict with each other/u)).toBeVisible();

  rerender(
    <JoinBlock merge={mergeOf({ phase: "held", lanes: [], failure: "git" })} />,
  );

  expect(screen.getByText(/Git could not merge the parts/u)).toBeVisible();
});

const RESOLVING = {
  seq: 4,
  sessionId: "s-resolve",
  review: false,
  paths: ["docs/api.md"],
  hunks: 1,
  runsOnce: false,
};

it("adds the agent that resolves a conflicting part, with the model and effort of resolve:, as the active step", () => {
  render(
    <JoinBlock
      merge={mergeOf({
        phase: "resolving",
        lanes: [
          { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
          {
            lane: "docs",
            outcome: "conflict",
            paths: ["docs/api.md"],
            hunks: 1,
            unmarked: [],
          },
        ],
        agent: RESOLVING,
      })}
    />,
  );

  expect(stepTexts().slice(1)).toEqual([
    "2api merged into the taskno agent: nothing rewritten, costs nothing",
    "3An agent resolves docs/api.mdSonnet · medium, from resolve: · 1 hunk",
    "4Then check runspnpm test, the flow's next step",
  ]);
  expect(
    screen
      .getAllByRole("listitem")
      .map((item) => item.getAttribute("data-state")),
  ).toEqual(["done", "done", "active", "next"]);
});

it("says a part an agent resolved was merged, and holds on the agent's step when it left markers", () => {
  render(
    <JoinBlock
      merge={mergeOf({
        phase: "held",
        lanes: [
          { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
          {
            lane: "docs",
            outcome: "conflict",
            paths: ["docs/api.md"],
            hunks: 2,
            unmarked: [],
          },
        ],
        failure: "markers",
        agent: { ...RESOLVING, hunks: 2 },
      })}
    />,
  );

  expect(
    screen
      .getAllByRole("listitem")
      .map((item) => item.getAttribute("data-state")),
  ).toEqual(["done", "done", "active", "next"]);
  expect(screen.queryByText(/left conflict markers/u)).not.toBeInTheDocument();
});

it("adds the review of the merge under resolve: always, even when every part merged clean", () => {
  render(
    <JoinBlock
      merge={mergeOf({
        resolve: { agent: null, model: "opus", effort: "high", always: true },
      })}
    />,
  );

  expect(stepTexts()[2]).toBe(
    "3An agent reviews the mergeOpus · high, from resolve: always",
  );
});

it("says a part an agent resolved merged with the conflicts it had", () => {
  render(
    <JoinBlock
      merge={mergeOf({
        lanes: [
          {
            lane: "docs",
            outcome: "merged",
            paths: ["docs/api.md"],
            hunks: 1,
            unmarked: [],
          },
        ],
        agent: { ...RESOLVING, sessionId: null },
        next: null,
      })}
    />,
  );

  expect(stepTexts()[0]).toBe(
    "1Checked with git merge-treedocs: 1 conflict in docs/api.md",
  );
  expect(
    screen
      .getAllByRole("listitem")
      .map((item) => item.getAttribute("data-state")),
  ).toEqual(["done", "done", "done"]);
});

const LOGO = {
  path: "logo.svg",
  names: ["logo.svg"],
  versions: { before: "deleted", lane: "changed" },
  from: { kind: "lane", lane: "api" },
  edited: false,
  chosen: null,
} as const;

function states(): (string | null)[] {
  return screen
    .getAllByRole("listitem")
    .map((item) => item.getAttribute("data-state"));
}

function lanesWith(
  outcome: "conflict" | "merged",
  unmarked: RunMerge["lanes"][number]["unmarked"],
): RunMerge["lanes"] {
  return [
    { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
    {
      lane: "docs",
      outcome,
      paths: unmarked.flatMap(({ names }) => names),
      hunks: 0,
      unmarked,
    },
  ];
}

it("makes the choice of a person the active step while a file waits for one, before the review of resolve: always", () => {
  render(
    <JoinBlock
      merge={mergeOf({
        phase: "held",
        failure: "choice",
        lanes: lanesWith("conflict", [{ ...LOGO, names: ["logo.svg"] }]),
        resolve: {
          agent: null,
          model: "sonnet",
          effort: "medium",
          always: true,
        },
      })}
    />,
  );

  expect(stepTexts()).toEqual([
    "1Checked with git merge-treeapi clean · docs: 1 conflict in logo.svg",
    "2api merged into the taskno agent: nothing rewritten, costs nothing",
    "3You choose a version of logo.svglogo.svg waits for your choice",
    "4An agent reviews the mergeSonnet · medium, from resolve: always",
    "5Then check runspnpm test, the flow's next step",
  ]);
  expect(states()).toEqual(["done", "done", "active", "next", "next"]);
});

function file(
  name: string,
  more: Partial<RunMerge["lanes"][number]["unmarked"][number]>,
) {
  return { ...LOGO, path: name, names: [name], ...more };
}

it("still counts the text an agent resolved beside a file a person chose", () => {
  const [api, docs] = lanesWith("merged", [
    file("logo.svg", { chosen: "lane" }),
  ]);
  const lanes = [api, docs].filter((lane) => lane !== undefined);
  render(
    <JoinBlock
      merge={mergeOf({
        lanes: lanes.map((lane) =>
          lane.lane === "docs"
            ? { ...lane, paths: ["guide.md", "logo.svg"] }
            : lane,
        ),
      })}
    />,
  );

  expect(stepTexts()[0]).toContain("docs: 2 conflicts in guide.md, logo.svg");
});

it("says which version was kept of each file once the merge is done", () => {
  render(
    <JoinBlock
      merge={mergeOf({
        lanes: lanesWith("merged", [
          file("a.svg", { chosen: "lane" }),
          file("b.svg", { chosen: "before" }),
          file("c.svg", {
            chosen: "before",
            versions: { before: "changed", lane: "changed" },
          }),
          file("d.svg", { chosen: "as-is", versions: null, from: null }),
          file("g.svg", { chosen: "as-is", edited: true }),
          file("e.svg", {
            chosen: "before",
            versions: { before: "changed", lane: "changed" },
            from: { kind: "task" },
          }),
          file("f.svg", {
            chosen: "before",
            versions: { before: "changed", lane: "changed" },
            from: null,
          }),
        ]),
      })}
    />,
  );

  expect(stepTexts()[2]).toContain(
    [
      "kept a.svg from docs",
      "deleted b.svg",
      "kept c.svg from api",
      "kept d.svg as the merge left it",
      "kept g.svg as it was in the task",
      "kept e.svg from the task",
      "kept f.svg as merged so far",
    ].join(" · "),
  );
});
