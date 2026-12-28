import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { InstallCommand } from "~/features/first-launch/components/install-command";

const COMMAND = "curl -fsSL https://claude.ai/install.sh | bash";

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  writeText.mockReset();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderCommand(onCopied: () => void) {
  render(
    <TooltipProvider>
      <InstallCommand
        agent="Claude Code"
        command={COMMAND}
        onCopied={onCopied}
      />
    </TooltipProvider>,
  );
}

it("shows the official install command", () => {
  renderCommand(vi.fn());

  expect(screen.getByText(COMMAND)).toBeInTheDocument();
});

it("copies the command, then says so", async () => {
  writeText.mockResolvedValue(undefined);
  const onCopied = vi.fn();
  renderCommand(onCopied);

  fireEvent.click(
    screen.getByRole("button", {
      name: "Copy the install command of Claude Code",
    }),
  );

  expect(writeText).toHaveBeenCalledWith(COMMAND);
  await vi.waitFor(() => {
    expect(onCopied).toHaveBeenCalledOnce();
  });
});

it("says nothing was copied when the clipboard refuses", async () => {
  writeText.mockRejectedValue(new Error("denied"));
  const onCopied = vi.fn();
  renderCommand(onCopied);

  fireEvent.click(
    screen.getByRole("button", {
      name: "Copy the install command of Claude Code",
    }),
  );

  await vi.waitFor(() => {
    expect(writeText).toHaveBeenCalled();
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(onCopied).not.toHaveBeenCalled();
});
