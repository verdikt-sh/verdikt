import { render, screen } from "@testing-library/react";
import { FilePlusCorner } from "lucide-react";
import { expect, it } from "vitest";

import { DropHint } from "~/components/ui/drop-hint";

it.each(["card", "page"] as const)(
  "says what a drop does, in the %s tone",
  (tone) => {
    render(
      <DropHint
        data-testid="hint"
        tone={tone}
        title="Drop to attach files"
        detail="It stays where it is."
      />,
    );

    const hint = screen.getByTestId("hint");
    expect(hint).toHaveAttribute("data-tone", tone);
    expect(hint).toHaveTextContent("Drop to attach filesIt stays where it is.");
    expect(hint.innerHTML).not.toContain("<svg");
  },
);

it("shows its icon, hidden from assistive technologies", () => {
  render(
    <DropHint
      data-testid="hint"
      tone="page"
      icon={FilePlusCorner}
      title="Drop to attach files"
      detail="It stays where it is."
    />,
  );

  const { innerHTML } = screen.getByTestId("hint");
  expect(innerHTML).toContain("lucide-file-plus-corner");
  expect(innerHTML).toContain('aria-hidden="true"');
});

it("keeps the slot it is given", () => {
  render(
    <DropHint
      data-slot="prompt-field-drop-hint"
      data-testid="hint"
      tone="card"
      title="Drop"
      detail="Here"
    />,
  );

  expect(screen.getByTestId("hint")).toHaveAttribute(
    "data-slot",
    "prompt-field-drop-hint",
  );
});
