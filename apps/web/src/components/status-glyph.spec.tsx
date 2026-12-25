import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { StatusGlyph } from "~/components/status-glyph";

it.each([
  ["working", "Working"],
  ["unread", "Unread"],
  ["needs-input", "Needs input"],
  ["failed", "Failed"],
] as const)("names the %s glyph %s", (status, name) => {
  render(<StatusGlyph status={status} />);

  expect(screen.getByRole("img", { name })).toHaveAttribute("title", name);
});

it("shows nothing for an idle session", () => {
  render(<StatusGlyph status="idle" />);

  expect(screen.queryByRole("img")).not.toBeInTheDocument();
});

it("animates only the working glyph", () => {
  render(
    <>
      <StatusGlyph status="working" />
      <StatusGlyph status="unread" />
      <StatusGlyph status="failed" />
    </>,
  );

  const animated = screen
    .getAllByRole("img")
    .filter((glyph) => glyph.innerHTML.includes("glyph-wave"));
  expect(animated.map((glyph) => glyph.getAttribute("aria-label"))).toEqual([
    "Working",
  ]);
});

it("waves HTML boxes, which the compositor moves without a layout, rather than SVG shapes", () => {
  render(<StatusGlyph status="working" />);

  const { innerHTML } = screen.getByRole("img");
  const [, wave = ""] = innerHTML.split("glyph-wave");
  expect(wave.match(/<span[^>]*><svg/gu)).toHaveLength(3);
});
