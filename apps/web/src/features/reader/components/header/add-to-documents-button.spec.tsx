import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { AddToDocumentsButton } from "~/features/reader/components/header/add-to-documents-button";

it("adds the file to the artifacts, named even when its label is hidden", () => {
  const onAdd = vi.fn<() => void>();
  render(
    <TooltipProvider>
      <AddToDocumentsButton onAdd={onAdd} />
    </TooltipProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Add to artifacts" }));

  expect(onAdd).toHaveBeenCalledOnce();
  expect(screen.getByText("Add to artifacts")).toHaveClass(
    "hidden",
    "@min-[480px]:inline",
  );
});
