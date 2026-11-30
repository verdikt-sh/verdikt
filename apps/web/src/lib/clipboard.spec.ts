import { afterEach, describe, expect, it, vi } from "vitest";

import { writeClipboard } from "~/lib/clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("writeClipboard", () => {
  it("answers false, without throwing, when the page has no clipboard", async () => {
    vi.stubGlobal("navigator", {});

    expect(await writeClipboard({ text: "x", html: null })).toBe(false);
    expect(await writeClipboard({ text: "x", html: "<b>x</b>" })).toBe(false);
  });
});
