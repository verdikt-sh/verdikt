import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "~/components/ui/button";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  ReaderHeader,
  type ShownKind,
} from "~/features/reader/components/header/reader-header";

type HeaderOptions = {
  kind?: ShownKind;
  lines?: { from: number; to: number } | null;
};

function header({ kind = "markdown", lines = null }: HeaderOptions = {}) {
  const onViewChange = vi.fn<(view: "rendered" | "source") => void>();
  const onClearLines = vi.fn<() => void>();
  render(
    <TooltipProvider>
      <ReaderHeader
        path={<span>plan.md</span>}
        kind={kind}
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

function shownAt(classes: string): HTMLElement {
  return screen.getByText((_, element) =>
    classes
      .split(" ")
      .every((name) => element?.classList.contains(name) === true),
  );
}

describe("ReaderHeader", () => {
  it("gives up the age, then the path, of a document that gives way in a narrow panel", () => {
    render(
      <TooltipProvider>
        <ReaderHeader
          path={<span>plan.md</span>}
          kind="markdown"
          age="2h"
          view="rendered"
          lines={null}
          onViewChange={vi.fn<() => void>()}
          onClearLines={vi.fn<() => void>()}
          givesWay
        />
      </TooltipProvider>,
    );

    expect(screen.getByTitle("Last written")).toHaveClass(
      "@max-[600px]:hidden",
    );
    expect(shownAt("min-w-0 @max-[460px]:hidden")).toHaveTextContent("plan.md");
  });

  it("shows the path, its age at every width and the view switch", () => {
    const { onViewChange } = header();

    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.getByText("plan.md")).toBeInTheDocument();
    expect(screen.getByTitle("Last written")).toHaveTextContent("2h");
    expect(screen.getByTitle("Last written")).toHaveClass("shrink-0");
    expect(screen.getByTitle("Last written")).not.toHaveClass("hidden");
    expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Source", pressed: false }),
    );

    expect(onViewChange).toHaveBeenCalledWith("source");
  });

  it("shows Rendered and Source in full from 560 px, and the toggle below", () => {
    header();

    expect(
      within(shownAt("hidden @min-[560px]:flex")).getByRole("group", {
        name: "View",
      }),
    ).toBeInTheDocument();
    expect(
      within(shownAt("flex @min-[560px]:hidden")).getByRole("button", {
        name: "Source",
        pressed: false,
      }),
    ).toBeInTheDocument();
  });

  it("says nothing of where a document of mine is listed", () => {
    header();

    expect(shownAt("@container")).toHaveTextContent(
      /^plan\.md2hRenderedSource$/u,
    );
  });

  it("shows code with no view switch", () => {
    header({ kind: "text" });

    expect(
      screen.queryByRole("group", { name: "View" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Source" }),
    ).not.toBeInTheDocument();
  });

  it("shows an .html with the view switch", () => {
    header({ kind: "html" });

    expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();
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
    "puts the lines, the member, the path and the age first, then Find, the copies, the comments and the menu (%s)",
    (view) => {
      render(
        <TooltipProvider>
          <ReaderHeader
            path={<Button>Path</Button>}
            kind="markdown"
            age="2h"
            view={view}
            lines={{ from: 3, to: 3 }}
            onViewChange={vi.fn<(view: "rendered" | "source") => void>()}
            onClearLines={vi.fn<() => void>()}
            origin={<Button>Member</Button>}
            find={<Button>Find</Button>}
            copy={<Button>Copy</Button>}
            link={<Button>Link</Button>}
            comments={<Button>Comments</Button>}
            more={<Button>More</Button>}
          />
        </TooltipProvider>,
      );

      const names = screen
        .getAllByRole("button")
        .map((button) => button.textContent);
      expect(names.slice(1, 3)).toEqual(["Member", "Path"]);
      expect(names.slice(-5)).toEqual([
        "Find",
        "Copy",
        "Link",
        "Comments",
        "More",
      ]);
      expect(
        screen
          .getByRole("button", { name: "Path" })
          .compareDocumentPosition(screen.getByTitle("Last written")),
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    },
  );
});
