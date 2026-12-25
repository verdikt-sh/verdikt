import type { ShortcutOverrides } from "@repo/sdk/electron-bridge";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { KeymapProvider } from "~/components/app-shell/keymap-provider";
import { ShortcutHint } from "~/components/shortcut-hint";

function hint(overrides: ShortcutOverrides, platform = "darwin"): string {
  const { container } = render(
    <KeymapProvider overrides={overrides} platform="darwin">
      <ShortcutHint id="command-menu" platform={platform} />
    </KeymapProvider>,
  );
  return container.textContent;
}

it("shows the chord the shortcut has now, and nothing once it is cleared", () => {
  const chord = {
    key: "j",
    code: "KeyJ",
    match: "key",
    meta: true,
    alt: false,
    shift: false,
    ctrl: false,
  } as const;

  expect(hint({})).toBe("⌘K");
  expect(hint({ darwin: { "command-menu": [chord] } })).toBe("⌘J");
  expect(hint({ darwin: { "command-menu": [] } })).toBe("");
});

it("shows the default chord outside the provider, and nothing on an unknown platform", () => {
  const { container } = render(
    <ShortcutHint id="command-menu" platform="linux" form="text" />,
  );
  expect(container).toHaveTextContent("Ctrl+Shift+K");
  expect(hint({}, "win32")).toBe("");
});
