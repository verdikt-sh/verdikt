import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { OrganisationTile } from "~/components/organisation-tile";

it("shows the organisation's initial, in capitals, hidden from screen readers", () => {
  render(<OrganisationTile name=" northwind" />);

  const tile = screen.getByText("N");
  expect(tile).toHaveAttribute("aria-hidden", "true");
});

it("draws a large tile for the screens a link opens", () => {
  render(<OrganisationTile name="Northwind" size="lg" />);

  expect(screen.getByText("N")).toHaveClass(
    "size-11",
    "text-tile-large",
    "text-background!",
  );
});
