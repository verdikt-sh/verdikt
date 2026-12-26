import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ExportButton } from "~/components/export-button";

it("exports a copy", () => {
  const onExport = vi.fn();
  render(<ExportButton pending={false} onExport={onExport} />);

  fireEvent.click(screen.getByRole("button", { name: "Export a copy" }));

  expect(onExport).toHaveBeenCalledOnce();
});

it("cannot be pressed while an export is written", () => {
  render(<ExportButton pending onExport={vi.fn()} />);

  expect(screen.getByRole("button", { name: "Export a copy" })).toBeDisabled();
});
