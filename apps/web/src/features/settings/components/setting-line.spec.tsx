import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  SettingChoice,
  SettingLine,
  SettingSwitch,
} from "~/features/settings/components/setting-line";
import { FoundSettingContext } from "~/features/settings/hooks/use-found-setting";
import { type Setting, settingsOf } from "~/features/settings/lib/setting";

const SETTINGS = settingsOf("notifications", {
  sound: { title: "Play a sound" },
  test: { title: "Test notification" },
  size: { title: "Size" },
});

const SIZES = [
  { value: "small", label: "Small" },
  { value: "large", label: "Large" },
] as const;

const scrollIntoView = vi.fn<(this: Element) => void>();
const animate = vi.fn<Element["animate"]>();

beforeEach(() => {
  scrollIntoView.mockReset();
  animate.mockReset();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Element.prototype.scrollIntoView = scrollIntoView;
  Element.prototype.animate = animate;
  return () => {
    vi.unstubAllGlobals();
  };
});

it("shows a title, a detail and its control", () => {
  render(
    <SettingLine title="Updates" detail="Looks once a day.">
      <button type="button">Check now</button>
    </SettingLine>,
  );

  expect(screen.getByText("Updates")).toBeInTheDocument();
  expect(screen.getByText("Looks once a day.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check now" })).toBeInTheDocument();
});

it("names a switch after its line, and describes it with the detail", async () => {
  const onCheckedChange = vi.fn<(checked: boolean) => void>();
  render(
    <SettingSwitch
      setting={SETTINGS.sound}
      detail="One sound when several arrive."
      checked
      onCheckedChange={onCheckedChange}
    />,
  );

  const control = screen.getByRole("switch", { name: "Play a sound" });
  expect(control).toBeChecked();
  expect(control).toHaveAccessibleDescription("One sound when several arrive.");
  await userEvent.click(control);
  expect(onCheckedChange).toHaveBeenCalledExactlyOnceWith(false);
});

function Sizes() {
  const [size, setSize] = useState<"small" | "large">("small");
  return (
    <SettingChoice
      setting={SETTINGS.size}
      value={size}
      options={SIZES}
      onValueChange={setSize}
    />
  );
}

it("moves a choice with the arrows, one stop for Tab", async () => {
  render(<Sizes />);
  expect(screen.getByRole("radiogroup", { name: "Size" })).toBeInTheDocument();

  await userEvent.tab();
  expect(screen.getByRole("radio", { name: "Small" })).toHaveFocus();
  await userEvent.keyboard("{ArrowRight>}");
  await vi.waitFor(() => {
    expect(screen.getByRole("radio", { name: "Large" })).toHaveFocus();
  });
  await userEvent.keyboard("{/ArrowRight}");

  expect(screen.getByRole("radio", { name: "Large" })).toBeChecked();
});

function lines(setting: Setting | null, onShown: () => void) {
  return (
    <FoundSettingContext value={setting === null ? null : { setting, onShown }}>
      <SettingLine setting={SETTINGS.sound} />
      <SettingLine setting={SETTINGS.test} />
    </FoundSettingContext>
  );
}

it("scrolls to the setting found, highlights it and says it showed it", () => {
  const onShown = vi.fn();
  const { rerender } = render(lines(null, onShown));
  expect(animate).not.toHaveBeenCalled();

  rerender(lines(SETTINGS.test, onShown));

  expect(scrollIntoView).toHaveBeenCalledOnce();
  expect(scrollIntoView.mock.contexts[0]).toHaveTextContent(
    "Test notification",
  );
  expect(animate).toHaveBeenCalledOnce();
  expect(onShown).toHaveBeenCalledOnce();
});

it("shows the top of a found setting taller than half the window", () => {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
    window.innerHeight,
  );

  render(lines(SETTINGS.test, vi.fn()));

  expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
});
