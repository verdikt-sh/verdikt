import { describe, expect, it } from "vitest";

import { neutralisePasteControls } from "~/lib/paste-controls";

describe("neutralisePasteControls", () => {
  it("shows ESC and the 8-bit CSI as a visible escape", () => {
    expect(neutralisePasteControls("a\u001Bb\u009Bc")).toBe("a␛b␛c");
  });

  it("leaves no end of a bracketed paste in the text", () => {
    const text = neutralisePasteControls("x\u001B[201~y\u009B201~z");

    expect(text).toBe("x␛[201~y␛201~z");
    expect(text).not.toContain("\u001B");
    expect(text).not.toContain("\u009B");
  });

  it("keeps a text without a control as it is, tabs, line breaks and characters outside the BMP included", () => {
    const text = "line one\n\tline two\r\nemoji 😀 end";

    expect(neutralisePasteControls(text)).toBe(text);
  });
});
