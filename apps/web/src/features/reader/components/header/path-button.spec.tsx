import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Folder } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { PathButton } from "~/features/reader/components/header/path-button";
import type { CopyChoice } from "~/hooks/use-document-copy";

const copy = vi.fn<() => void>();

const PATH: CopyChoice = {
  kind: "path",
  label: "Copy path",
  icon: Folder,
  copy: () => Promise.resolve(true),
  announce: () => {},
  disabledReason: null,
};

const SHOWN = "docs/architecture/api/rate-limiting.md";

function cutFromTheLeft(_: string, element: Element | null): boolean {
  return (
    element?.getAttribute("dir") === "rtl" && element.textContent === SHOWN
  );
}

function renderPath(choice: CopyChoice | null, copied = false) {
  render(
    <TooltipProvider delayDuration={0}>
      <PathButton
        path={SHOWN}
        control={choice === null ? null : { choice, copied, copy }}
        platform="darwin"
      />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  copy.mockReset();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

describe("PathButton", () => {
  it("shows the path in monospace, cut from the left so its end stays in view", () => {
    renderPath(PATH);

    expect(screen.getByText(SHOWN)).toHaveAttribute("dir", "ltr");
    expect(screen.getByText(cutFromTheLeft)).toHaveClass(
      "font-mono",
      "truncate",
    );
  });

  it("keeps about 84 px of the path at any width", () => {
    renderPath(PATH);

    expect(
      screen.getByRole("button", { name: `Copy path ${SHOWN}` }),
    ).toHaveClass("min-w-21");
  });

  it("copies the path on a click, named with its shortcut", async () => {
    renderPath(PATH);
    const button = screen.getByRole("button", { name: `Copy path ${SHOWN}` });

    await userEvent.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Copy path⌥⌘C",
    );
    await userEvent.click(button);

    expect(copy).toHaveBeenCalledOnce();
  });

  it("confirms a copy with a check of its own", async () => {
    renderPath(PATH, true);

    await userEvent.hover(
      screen.getByRole("button", { name: `Copy path ${SHOWN}` }),
    );
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/^Copied$/u);
  });

  it("shows the path as plain text when it has no path on this Mac to copy", () => {
    renderPath(null);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(cutFromTheLeft)).toHaveClass(
      "font-mono",
      "truncate",
    );
  });
});
