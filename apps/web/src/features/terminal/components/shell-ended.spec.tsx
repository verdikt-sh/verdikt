import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  endingText,
  ShellEnded,
} from "~/features/terminal/components/shell-ended";

const ENDING = { kind: "lost" } as const;

it("opens another shell from its button", () => {
  const onOpen = vi.fn();
  render(
    <ShellEnded
      label="Task shell"
      ending={ENDING}
      opening={false}
      onOpen={onOpen}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Open a shell" }));

  expect(onOpen).toHaveBeenCalledOnce();
});

it("cannot open a second shell while one is opening", () => {
  render(
    <ShellEnded label="Task shell" ending={ENDING} opening onOpen={vi.fn()} />,
  );

  expect(screen.getByRole("button", { name: "Open a shell" })).toBeDisabled();
});

it("says what to do when the host refused a session whose model Claude Code no longer offers", () => {
  expect(endingText({ kind: "refused", code: "AGENT.MODEL_NOT_LISTED" })).toBe(
    "The agent of this session no longer offers its model. Start a new session with another model.",
  );
});
