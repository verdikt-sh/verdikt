import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Copy, Folder, Link2 } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CopyButton } from "~/features/reader/components/header/copy-button";
import type { CopyChoice } from "~/hooks/use-document-copy";

const REASON = "Paused: update Verdikt to 0.4.0 or later. See the banner.";

const onCopy = vi.fn<(choice: CopyChoice) => void>();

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
const PATH: CopyChoice = {
  ...QUIET,
  kind: "path",
  label: "Copy path",
  icon: Folder,
};
const LINK: CopyChoice = {
  ...QUIET,
  kind: "link",
  label: "Copy link",
  icon: Link2,
};
const PAUSED: CopyChoice = { ...LINK, disabledReason: { text: REASON } };

function renderButton(choices: CopyChoice[], copied = false) {
  render(
    <TooltipProvider delayDuration={0}>
      <CopyButton
        choices={choices}
        copied={copied}
        onCopy={onCopy}
        platform="darwin"
      />
    </TooltipProvider>,
  );
}

async function openMenu(): Promise<HTMLElement> {
  fireEvent.pointerDown(screen.getByRole("button", { name: "Copy" }), {
    button: 0,
    ctrlKey: false,
  });
  return screen.findByRole("menu");
}

beforeEach(() => {
  onCopy.mockReset();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

describe("CopyButton", () => {
  it("opens a menu of the contents and the path with their shortcuts, then the link past a separator", async () => {
    renderButton([CONTENTS, PATH, LINK]);

    const menu = await openMenu();

    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Copy contents⇧⌘C", "Copy path⌥⌘C", "Copy link"]);
    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(menu).toHaveClass("w-max", "max-w-72");
    expect(screen.getByRole("button", { name: "Copy" })).not.toHaveClass(
      "hidden",
    );
  });

  it("hands the chosen entry to its owner and closes", async () => {
    renderButton([CONTENTS, PATH, LINK]);

    await openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /Copy path/u }));

    expect(onCopy).toHaveBeenCalledExactlyOnceWith(PATH);
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
  });

  it("opens a menu even with a single entry, and shows no separator", async () => {
    renderButton([PATH]);

    await openMenu();

    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  });

  it("is walked with the keyboard, and gives the focus back to the button on Escape", async () => {
    renderButton([CONTENTS, PATH]);
    const button = screen.getByRole("button", { name: "Copy" });

    act(() => {
      button.focus();
    });
    fireEvent.keyDown(button, { key: "Enter" });
    const contents = await screen.findByRole("menuitem", {
      name: /Copy contents/u,
    });
    await waitFor(() => {
      expect(contents).toHaveFocus();
    });
    fireEvent.keyDown(contents, { key: "ArrowDown" });
    const path = screen.getByRole("menuitem", { name: /Copy path/u });
    await waitFor(() => {
      expect(path).toHaveFocus();
    });
    fireEvent.keyDown(path, { key: "Enter" });

    expect(onCopy).toHaveBeenCalledExactlyOnceWith(PATH);
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(button).toHaveFocus();
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyDown(await screen.findByRole("menu"), { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(button).toHaveFocus();
  });

  it("turns off the link entry with its reason while sharing is paused, and keeps the menu open on it", async () => {
    renderButton([PATH, PAUSED]);

    await openMenu();
    const link = screen.getByRole("menuitem", { name: /Copy link/u });
    expect(link).toHaveAttribute("aria-disabled", "true");
    expect(link).toHaveTextContent(REASON);
    fireEvent.click(link);

    expect(onCopy).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("shows a check while a copy has just been made", async () => {
    renderButton([PATH], true);
    act(() => {
      screen.getByRole("button", { name: "Copy" }).focus();
    });

    expect(await screen.findByRole("tooltip")).toHaveTextContent("Copied");
  });

  it("is absent when there is nothing to copy", () => {
    renderButton([]);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
