import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeAll, expect, it, vi } from "vitest";

import { ofVersions } from "~/__tests__/versioned-documents";
import { VersionSelect } from "~/features/reader/components/header/version-select";

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
});

const DOCUMENT = ofVersions({
  worktree: { fingerprint: "b" },
  variants: [
    { label: "careful", kept: "not-kept", fingerprint: "a" },
    { label: "terse", kept: "kept", fingerprint: "b" },
  ],
});

function show(path: string) {
  const onSwap = vi.fn<(from: string, to: string) => void>();
  render(<VersionSelect document={DOCUMENT} path={path} onSwap={onSwap} />);
  return onSwap;
}

it("names the version shown, and says of each where it stands", async () => {
  show(DOCUMENT.front.path);
  const menu = screen.getByRole("combobox", { name: "Version" });
  expect(menu).toHaveTextContent("Run 1 · terse");
  expect(menu).not.toHaveTextContent("in the worktree");

  await userEvent.click(menu);

  expect(
    screen.getAllByRole("option").map((option) => option.textContent),
  ).toEqual([
    "Run 1 · terse in the worktree · kept",
    "Run 1 · careful not kept",
  ]);
  expect(
    within(screen.getByRole("listbox")).getByRole("option", { selected: true }),
  ).toHaveTextContent("Run 1 · terse");
});

it("knows the version by any of its files, and swaps the tab for the one picked", async () => {
  const [, original = ""] = DOCUMENT.front.files;
  const onSwap = show(original);

  await userEvent.click(screen.getByRole("combobox", { name: "Version" }));
  await userEvent.click(screen.getByRole("option", { name: /careful/u }));

  expect(onSwap).toHaveBeenCalledExactlyOnceWith(
    original,
    DOCUMENT.versions[1]?.path,
  );
});
