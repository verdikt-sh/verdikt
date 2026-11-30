import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "~/components/ui/button";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  type DocumentListing,
  ReaderHeader,
  type ShownKind,
} from "~/features/reader/components/header/reader-header";

type HeaderOptions = {
  path?: string;
  kind?: ShownKind;
  listing?: DocumentListing | null;
  lines?: { from: number; to: number } | null;
};

function header({
  path = ".verdikt/tasks/fix-the-login/plan.md",
  kind = "markdown",
  listing = "task-folder",
  lines = null,
}: HeaderOptions = {}) {
  const onViewChange = vi.fn<(view: "rendered" | "source") => void>();
  const onClearLines = vi.fn<() => void>();
  render(
    <TooltipProvider>
      <ReaderHeader
        path={path}
        kind={kind}
        listing={listing}
        age="2h"
        view="rendered"
        lines={lines}
        onViewChange={onViewChange}
        onClearLines={onClearLines}
      />
    </TooltipProvider>,
  );
  return { onViewChange, onClearLines };
}

vi.mock("~/lib/host", () => ({
  documentFrameUrl: "verdikt-document://frame/",
}));

describe("ReaderHeader", () => {
  it("shows a task document's folder, its age and the view switch, and leaves its name to the tab", () => {
    const { onViewChange } = header();

    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.queryByText("plan.md")).not.toBeInTheDocument();
    expect(screen.getByText(".verdikt/tasks/fix-the-login/")).toHaveAttribute(
      "title",
      ".verdikt/tasks/fix-the-login/plan.md",
    );
    expect(screen.getByTitle("Last written")).toHaveTextContent("2h");
    expect(screen.queryByText(/In the worktree/)).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Source", pressed: false }),
    );

    expect(onViewChange).toHaveBeenCalledWith("source");
  });

  it("truncates a long folder before the age, which never shrinks", () => {
    header({
      path: "packages/a-very-long-package-name/src/with/many/nested/folders/plan.md",
    });

    expect(
      screen.getByText(
        "packages/a-very-long-package-name/src/with/many/nested/folders/",
      ),
    ).toHaveClass("min-w-0", "truncate", "shrink-100");
    expect(screen.getByTitle("Last written")).toHaveClass("shrink-0");
  });

  it("says a .md outside the task folder is in the worktree", () => {
    header({ path: "README.md", listing: "worktree" });

    expect(screen.getByText("In the worktree")).toBeInTheDocument();
    expect(screen.queryByText(/Read only/)).not.toBeInTheDocument();
  });

  it("says a file of the worktree the user added is among the artifacts", () => {
    header({ path: "docs/rate-limits.md", listing: "added" });

    expect(screen.getByText("Added to artifacts")).toBeInTheDocument();
    expect(screen.queryByText(/In the worktree/)).not.toBeInTheDocument();
  });

  it("says nothing of where a file is while the list is not known", () => {
    header({ path: "README.md", listing: null });

    expect(screen.queryByText(/In the worktree/)).not.toBeInTheDocument();
    expect(screen.queryByText("Added to artifacts")).not.toBeInTheDocument();
  });

  it("says code is in the worktree and read only, with no view switch", () => {
    header({ path: "src/api/router.ts", kind: "text", listing: "worktree" });

    expect(screen.getByText("In the worktree · Read only")).toBeInTheDocument();
    expect(
      screen.queryByRole("group", { name: "View" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Source" }),
    ).not.toBeInTheDocument();
  });

  it("shows an .html with the view switch, not read only", () => {
    header({ path: ".verdikt/tasks/fix-the-login/page.html", kind: "html" });

    expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();
    expect(screen.queryByText(/Read only/)).not.toBeInTheDocument();
  });

  it("shows the highlighted lines, and clears them", () => {
    const { onClearLines } = header({ lines: { from: 12, to: 30 } });

    expect(screen.getByText("Lines 12–30")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Clear the highlighted lines" }),
    );

    expect(onClearLines).toHaveBeenCalledTimes(1);
  });

  it.each(["rendered", "source"] as const)(
    "puts Find, Add to artifacts, the copy button, then the comments it is given last (%s)",
    (view) => {
      render(
        <TooltipProvider>
          <ReaderHeader
            path="plan.md"
            kind="markdown"
            listing="worktree"
            age="2h"
            view={view}
            lines={null}
            onViewChange={vi.fn<(view: "rendered" | "source") => void>()}
            onClearLines={vi.fn<() => void>()}
            find={<Button>Find</Button>}
            addToDocuments={<Button>Add</Button>}
            copy={<Button>Copy link or path</Button>}
            comments={<Button>Comments</Button>}
          />
        </TooltipProvider>,
      );

      const names = screen
        .getAllByRole("button")
        .map((button) => button.textContent);
      expect(names.slice(-4)).toEqual([
        "Find",
        "Add",
        "Copy link or path",
        "Comments",
      ]);
    },
  );

  it("shows no folder for a file at the root, only its age", () => {
    header({ path: "README.md", listing: "worktree" });

    expect(screen.queryByTitle("README.md")).not.toBeInTheDocument();
    expect(screen.getByTitle("Last written")).toHaveTextContent("2h");
  });
});
