import { afterEach, expect, it, vi } from "vitest";

import { isOutsideLink, openOutside } from "~/lib/open-outside";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("opens the address in a new window that cannot reach back to the app", () => {
  const open = vi.fn();
  vi.stubGlobal("open", open);

  openOutside("https://example.com/");

  expect(open).toHaveBeenCalledExactlyOnceWith(
    "https://example.com/",
    "_blank",
    "noopener",
  );
});

it("tells a web or mail address from any other link", () => {
  expect(isOutsideLink("https://example.com/")).toBe(true);
  expect(isOutsideLink("HTTP://example.com/")).toBe(true);
  expect(isOutsideLink("mailto:a@b.c")).toBe(true);
  expect(isOutsideLink("./plan.md")).toBe(false);
  expect(isOutsideLink("javascript:alert(1)")).toBe(false);
  expect(isOutsideLink("#top")).toBe(false);
});
