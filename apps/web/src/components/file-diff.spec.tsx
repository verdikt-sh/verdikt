import type { ScriptDiff } from "@repo/sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { FileDiff } from "~/components/file-diff";

const DIFF: ScriptDiff = {
  added: 1,
  removed: 1,
  lines: [
    { change: "same", before: 1, after: 1, text: "export function login() {" },
    { change: "removed", before: 2, after: null, text: "  return false;" },
    { change: "added", before: null, after: 2, text: "  return check();" },
  ],
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows the diff of a file in one column, its removed and added lines together", () => {
  render(<FileDiff path="src/login.ts" diff={DIFF} />);

  expect(screen.getByRole("button", { name: "Unified" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const unified = screen.getByRole("region", {
    name: "Changes to src/login.ts",
  });
  expect(unified).toHaveTextContent("return false;");
  expect(unified).toHaveTextContent("return check();");
});

it("splits the diff into the file before and after", () => {
  render(<FileDiff path="src/login.ts" diff={DIFF} />);

  fireEvent.click(screen.getByRole("button", { name: "Split" }));

  const before = screen.getByRole("region", {
    name: "Changes to src/login.ts before",
  });
  const after = screen.getByRole("region", {
    name: "Changes to src/login.ts after",
  });
  expect(before).toHaveTextContent("return false;");
  expect(before).not.toHaveTextContent("return check();");
  expect(after).toHaveTextContent("return check();");
  expect(after).not.toHaveTextContent("return false;");
  expect(after).toHaveTextContent("export function login() {");
});

it("says a binary file has no line to show, instead of an empty diff", () => {
  render(
    <FileDiff
      path="docs/logo.png"
      diff={{ added: 0, removed: 0, lines: [] }}
      unshown="binary"
    />,
  );

  expect(
    screen.getByText("docs/logo.png is a binary file: no line to show."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("region")).not.toBeInTheDocument();
});

it("says a file is too large to compare, and past what size", () => {
  render(<FileDiff path="data.csv" diff={null} unshown="large" />);

  expect(
    screen.getByText(
      "data.csv is over 1 MB or 20,000 lines: too large to compare here.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("says no line differs and still shows the file, and says a file is empty", () => {
  const same: ScriptDiff = {
    added: 0,
    removed: 0,
    lines: [{ change: "same", before: 1, after: 1, text: "the plan" }],
  };
  const { rerender } = render(<FileDiff path="plan.md" diff={same} />);

  expect(screen.getByText("No line of plan.md differs.")).toBeInTheDocument();
  expect(screen.getByRole("region")).toHaveTextContent("the plan");

  rerender(<FileDiff path="empty.txt" diff={{ ...same, lines: [] }} />);

  expect(
    screen.getByText("empty.txt is empty: no line to show."),
  ).toBeInTheDocument();
});
