import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { MemberChip } from "~/features/reader/components/header/member-chip";

const SAID = "From Calixte's session · Read only";

function renderChip() {
  render(
    <TooltipProvider delayDuration={0}>
      <MemberChip name="Calixte Martin" />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

describe("MemberChip", () => {
  it("says whose session the document comes from and that it is read only", () => {
    renderChip();

    expect(screen.getByRole("img", { name: SAID })).toHaveTextContent(
      "Calixte",
    );
    expect(screen.queryByText("Read only")).not.toBeInTheDocument();
  });

  it("says it again in its tooltip on hover", async () => {
    renderChip();

    await userEvent.hover(screen.getByRole("img", { name: SAID }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(SAID);
  });

  it("drops the first name below 430 px, and never truncates", () => {
    renderChip();

    expect(screen.getByText("Calixte")).toHaveClass(
      "hidden",
      "@min-[430px]:inline",
    );
    const chip = screen.getByRole("img", { name: SAID });
    expect(chip).toHaveClass("shrink-0");
    expect(chip).not.toHaveClass("truncate");
  });
});
