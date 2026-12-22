import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { RunGlyph } from "~/components/run-glyph";
import { statusLook } from "~/lib/run-status";

it.each([
  ["interrupted", "Interrupted"],
  ["suspended", "Suspended"],
  ["paused", "Paused"],
  ["pausing", "Pausing"],
] as const)("names the glyph of a run %s by the state shown", (state, name) => {
  render(<RunGlyph look={statusLook(state)} />);

  expect(screen.getByRole("img", { name })).toHaveAttribute("title", name);
});
