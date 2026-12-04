import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Copy, Link2 } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CopyButton } from "~/features/reader/components/header/copy-button";
import type { CopyChoice } from "~/hooks/use-document-copy";

const REASON = "Paused: update Verdikt to 0.4.0 or later. See the banner.";

const copy = vi.fn<() => void>();

const QUIET = {
  copy: () => Promise.resolve(true),
  announce: () => {},
  disabledReason: null,
};

const CONTENTS: CopyChoice = {
  ...QUIET,
  kind: "contents",
  label: "Copy contents",
  icon: Copy,
};
const LINK: CopyChoice = {
  ...QUIET,
  kind: "link",
  label: "Copy link",
  icon: Link2,
};
const PAUSED: CopyChoice = { ...LINK, disabledReason: { text: REASON } };

function renderButton(choice: CopyChoice, copied = false) {
  render(
    <TooltipProvider delayDuration={0}>
      <CopyButton control={{ choice, copied, copy }} platform="darwin" />
    </TooltipProvider>,
  );
}

async function tooltipOf(name: string): Promise<HTMLElement> {
  await userEvent.hover(screen.getByRole("button", { name }));
  return screen.findByRole("tooltip");
}

beforeEach(() => {
  copy.mockReset();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

describe("CopyButton", () => {
  it("copies the contents in one click, with no menu", async () => {
    renderButton(CONTENTS);

    await userEvent.click(
      screen.getByRole("button", { name: "Copy contents" }),
    );

    expect(copy).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("names the contents with their shortcut", async () => {
    renderButton(CONTENTS);

    expect(await tooltipOf("Copy contents")).toHaveTextContent(
      "Copy contents⇧⌘C",
    );
  });

  it("copies the link from a button of its own, with no shortcut", async () => {
    renderButton(LINK);

    expect(await tooltipOf("Copy link")).toHaveTextContent(/^Copy link$/u);
    await userEvent.click(screen.getByRole("button", { name: "Copy link" }));

    expect(copy).toHaveBeenCalledOnce();
  });

  it("turns the link off with its reason while sharing is paused", async () => {
    renderButton(PAUSED);

    expect(screen.getByRole("button", { name: "Copy link" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(await tooltipOf("Copy link")).toHaveTextContent(REASON);
  });

  it("says Copied while a copy has just been made", async () => {
    renderButton(CONTENTS, true);

    expect(await tooltipOf("Copy contents")).toHaveTextContent(/^Copied$/u);
  });
});
