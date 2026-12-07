import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { BranchLine } from "~/features/reader/components/files/branch-line";

function show(
  onCopy: (branch: string) => void = vi.fn<(branch: string) => void>(),
) {
  return render(
    <TooltipProvider>
      <BranchLine branch="alex/fix-the-login" onCopy={onCopy} />
    </TooltipProvider>,
  );
}

it("names the branch alone, with no word that reads as the task's On or Off", () => {
  const { container } = show();

  expect(container).toHaveTextContent(/^alex\/fix-the-login$/u);
  expect(screen.getByRole("img", { name: "Branch" })).toBeInTheDocument();
});

it("copies the branch name", () => {
  const onCopy = vi.fn<(branch: string) => void>();
  show(onCopy);

  fireEvent.click(screen.getByRole("button", { name: "Copy branch name" }));

  expect(onCopy).toHaveBeenCalledWith("alex/fix-the-login");
});
