import type { CommandInstall } from "@repo/sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { CommandLineRow } from "~/features/settings/components/command-line-row";

const INSTALL: CommandInstall = {
  name: "verdikt",
  state: "absent",
  file: "/home/ada/.local/bin/verdikt",
  onPath: true,
  pathLine: null,
};

function shown(install: CommandInstall | null, changing = false) {
  const onChange = vi.fn();
  const { container } = render(
    <CommandLineRow
      install={install}
      changing={changing}
      onChange={onChange}
    />,
  );
  return { onChange, text: container.textContent };
}

it.each([
  ["absent", "Install", "install", "Use verdikt in your terminal."],
  ["installed", "Remove", "remove", "Use verdikt in your terminal."],
  ["moved", "Repair", "install", "verdikt opens another copy of Verdikt."],
] as const)("when %s, offers to %s", (state, label, change, detail) => {
  const { onChange, text } = shown({ ...INSTALL, state });

  expect(text).toContain(detail);
  fireEvent.click(screen.getByRole("button", { name: label }));

  expect(onChange).toHaveBeenCalledExactlyOnceWith(change);
});

it("names the program in the way, and offers nothing", () => {
  const { text } = shown({ ...INSTALL, state: "in-the-way" });

  expect(text).toContain(INSTALL.file);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("gives the line to add when the terminal does not look in its folder", () => {
  const pathLine = 'export PATH="$HOME/.local/bin:$PATH"';
  const { text } = shown({
    ...INSTALL,
    state: "installed",
    onPath: false,
    pathLine,
  });

  expect(text).toContain(pathLine);
});

it("takes no second click while the first one works", () => {
  shown(INSTALL, true);

  expect(screen.getByRole("button", { name: "Install" })).toBeDisabled();
});

it("shows its line before the answer comes, with nothing to click", () => {
  const { text } = shown(null);

  expect(text).toContain("Command line");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
