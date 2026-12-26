import { fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ThemeTiles } from "~/features/settings/components/theme-tiles";

const NORD: unknown = expect.objectContaining({ id: "nord" });

function renderTiles(used: "nord" | null = "nord") {
  const onPick = vi.fn();
  const onPreview = vi.fn();
  render(
    <ThemeTiles
      mode="dark"
      used={used}
      onPick={onPick}
      onPreview={onPreview}
    />,
  );
  return { onPick, onPreview };
}

it("offers the themes of its mode, Dark then Black first, with the one in use pressed", () => {
  renderTiles();

  const names = screen.getAllByRole("button").map((tile) => tile.textContent);
  expect(names.slice(0, 2)).toEqual(["Dark", "Black"]);
  expect(names).not.toContain("Paper");
  expect(screen.getByRole("button", { pressed: true })).toHaveAccessibleName(
    "Nord",
  );
});

it("presses none when the mode never shows them", () => {
  renderTiles(null);

  expect(
    screen.queryByRole("button", { pressed: true }),
  ).not.toBeInTheDocument();
});

it("picks the theme clicked", () => {
  const { onPick } = renderTiles();

  fireEvent.click(screen.getByRole("button", { name: "Nord" }));

  expect(onPick).toHaveBeenCalledExactlyOnceWith(NORD);
});

it("previews the theme under the pointer or the focus, and stops once left", async () => {
  const { onPreview } = renderTiles();
  const nord = screen.getByRole("button", { name: "Nord" });

  await userEvent.hover(nord);
  expect(onPreview).toHaveBeenLastCalledWith(NORD);
  await userEvent.unhover(nord);
  expect(onPreview).toHaveBeenLastCalledWith(null);

  fireEvent.focus(nord);
  expect(onPreview).toHaveBeenLastCalledWith(NORD);
  fireEvent.blur(nord);
  expect(onPreview).toHaveBeenLastCalledWith(null);
});
