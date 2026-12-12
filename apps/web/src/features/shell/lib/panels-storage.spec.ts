import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { readPanels, writePanels } from "~/features/shell/lib/panels-storage";

const DEFAULTS = {
  sidebar: { width: 260, folded: false },
  right: { width: 300, folded: false },
  reading: { width: 620 },
};

class RefusingStorage {
  public getItem(): string | null {
    throw new DOMException("denied", "SecurityError");
  }

  public setItem(): void {
    throw new DOMException("full", "QuotaExceededError");
  }
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads the default layout when nothing was saved", () => {
  expect(readPanels()).toEqual(DEFAULTS);
});

it("reads back the layout it wrote", () => {
  const layout = {
    sidebar: { width: 340, folded: true },
    right: { width: 380, folded: false },
    reading: { width: 700 },
  };

  writePanels(layout);

  expect(readPanels()).toEqual(layout);
});

it("bounds each width to its panel when it reads", () => {
  writePanels({
    sidebar: { width: 900, folded: false },
    right: { width: 10, folded: true },
    reading: { width: 2000 },
  });

  expect(readPanels()).toEqual({
    sidebar: { width: 420, folded: false },
    right: { width: 240, folded: true },
    reading: { width: 2000 },
  });
});

it("reads the default reading width from a layout saved before it existed, or one it cannot read", () => {
  for (const reading of ["", ',"reading":{"width":"wide"}', ',"reading":7']) {
    localStorage.setItem(
      "verdikt:panels",
      `{"sidebar":{"width":340,"folded":false},"right":{"width":380,"folded":true}${reading}}`,
    );

    expect(readPanels()).toEqual({
      sidebar: { width: 340, folded: false },
      right: { width: 380, folded: true },
      reading: { width: 620 },
    });
  }
});

it("reads the default layout when the storage holds something else", () => {
  for (const stored of [
    "not json",
    "[]",
    '{"sidebar":{"width":"wide","folded":false}}',
    '{"sidebar":{"width":300,"folded":"no"},"right":{"width":300,"folded":false}}',
  ]) {
    localStorage.setItem("verdikt:panels", stored);

    expect(readPanels()).toEqual(DEFAULTS);
  }
});

it("reads the defaults and throws nothing when the storage cannot be used", () => {
  vi.stubGlobal("localStorage", new RefusingStorage());

  expect(() => {
    writePanels(DEFAULTS);
  }).not.toThrow();
  expect(readPanels()).toEqual(DEFAULTS);
});
