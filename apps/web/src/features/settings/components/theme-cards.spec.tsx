import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ThemeCards } from "~/features/settings/components/theme-cards";

it("offers System, Light and Dark as one group of radios, with the theme in use checked", () => {
  render(<ThemeCards theme="light" onChange={vi.fn()} />);

  const group = screen.getByRole("radiogroup", { name: "Theme" });
  const radios = within(group).getAllByRole("radio");
  expect(radios.map((radio) => radio.getAttribute("aria-label"))).toEqual([
    "System",
    "Light",
    "Dark",
  ]);
  expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "System" })).not.toBeChecked();
  expect(
    within(radios[0] as HTMLElement).getByText("Follows the system"),
  ).toBeVisible();
});

it("asks for the theme clicked", () => {
  const onChange = vi.fn();
  render(<ThemeCards theme="system" onChange={onChange} />);

  fireEvent.click(screen.getByRole("radio", { name: "Dark" }));

  expect(onChange).toHaveBeenCalledExactlyOnceWith("dark");
});

it("moves to the next theme with an arrow key", async () => {
  const onChange = vi.fn();
  render(<ThemeCards theme="system" onChange={onChange} />);
  const system = screen.getByRole("radio", { name: "System" });
  system.focus();

  fireEvent.keyDown(system, { key: "ArrowRight" });

  await waitFor(() => {
    expect(onChange).toHaveBeenCalledWith("light");
  });
  expect(screen.getByRole("radio", { name: "Light" })).toHaveFocus();
});
