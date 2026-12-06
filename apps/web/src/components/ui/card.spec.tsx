import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it } from "vitest";

import { Card } from "~/components/ui/card";

it.each<[string, ComponentProps<typeof Card>, "ring" | "border" | "dashed"]>([
  ["the default tone", {}, "ring"],
  ["the warning tone", { tone: "warning" }, "ring"],
  ["the info tone", { tone: "info" }, "ring"],
  ["the destructive tone", { tone: "destructive" }, "ring"],
  ["the code tone", { tone: "code" }, "border"],
  ["the code tone asked for a ring", { tone: "code", edge: "ring" }, "ring"],
  ["the default tone asked for a border", { edge: "border" }, "border"],
  ["the default tone asked for a dashed edge", { edge: "dashed" }, "dashed"],
])("with %s, says which edge it draws", (_case, props, drawn) => {
  render(<Card {...props} data-testid="card" />);

  expect(screen.getByTestId("card")).toHaveAttribute("data-edge", drawn);
});

it("draws a figure with the corners of the mockup and no inner spacing", () => {
  render(<Card size="figure" edge="border" data-testid="card" />);

  const card = screen.getByTestId("card");
  expect(card).toHaveAttribute("data-size", "figure");
  expect(card).toHaveClass(
    "data-[size=figure]:rounded-[10px]",
    "data-[size=figure]:[--card-spacing:0]",
  );
});

it.each<[string, ComponentProps<typeof Card>, "flat" | "raised"]>([
  ["no lift asked", {}, "flat"],
  ["a flat lift", { lift: "flat" }, "flat"],
  ["a raised lift", { lift: "raised" }, "raised"],
])("with %s, says how high it sits", (_case, props, lift) => {
  render(<Card {...props} data-testid="card" />);

  const card = screen.getByTestId("card");
  expect(card).toHaveAttribute("data-lift", lift);
  expect(card).toHaveClass(
    "data-[lift=raised]:shadow-md",
    "data-[lift=raised]:ring-foreground/15",
  );
});

it("tints an info card with the info colour, as the mockup does", () => {
  render(<Card tone="info" edge="border" data-testid="card" />);

  const card = screen.getByTestId("card");
  expect(card).toHaveAttribute("data-tone", "info");
  expect(card).toHaveClass(
    "data-[tone=info]:border-info/25",
    "data-[tone=info]:bg-info/6",
  );
});
