import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { NotSharedBadge } from "~/features/task-view/components/not-shared-badge";

it("marks a file held back from the organisation, with the reason on hover", () => {
  render(<NotSharedBadge text="Not shared: PDFs are not kept by Northwind" />);

  expect(screen.getByText("Not shared")).toHaveAttribute(
    "title",
    "Not shared: PDFs are not kept by Northwind",
  );
});

it("marks nothing for a shared file", () => {
  const { container } = render(<NotSharedBadge text={null} />);

  expect(container).toBeEmptyDOMElement();
});
