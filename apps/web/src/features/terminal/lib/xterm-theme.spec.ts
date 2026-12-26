import { expect, it } from "vitest";

import { xtermTheme } from "~/features/terminal/lib/xterm-theme";

type Rgba = readonly [number, number, number, number];

const colours: Record<string, Rgba> = {
  "oklch(0.975 0 0)": [247, 247, 247, 255],
  "oklch(0.24 0 0)": [31, 31, 31, 255],
  "oklch(0.5 0.095 228)": [10, 109, 142, 255],
  "oklch(0.86 0.085 222 / 75%)": [144, 222, 249, 191],
  "color-mix(in oklab, black 50%, white)": [99, 99, 99, 255],
};

function tokens(values: Record<string, string>) {
  return {
    getPropertyValue: (name: string) => values[name] ?? "",
  };
}

function read(colour: string): Rgba | undefined {
  return colours[colour];
}

it("paints the terminal with the code tokens and the ring, in hex", () => {
  const light = tokens({
    "--code": "oklch(0.975 0 0)",
    "--code-foreground": "oklch(0.24 0 0)",
    "--ring": " oklch(0.5 0.095 228) ",
  });

  expect(xtermTheme(light, { read })).toEqual({
    background: "#f7f7f7",
    foreground: "#1f1f1f",
    cursor: "#1f1f1f",
    cursorAccent: "#f7f7f7",
    selectionBackground: "#0a6d8e",
  });
});

it("keeps the alpha of a translucent selection", () => {
  const dark = tokens({ "--ring": "oklch(0.86 0.085 222 / 75%)" });

  expect(xtermTheme(dark, { read })).toEqual({
    selectionBackground: "#90def9bf",
  });
});

it("reads any colour the browser can paint, not only oklch", () => {
  const mixed = tokens({ "--code": "color-mix(in oklab, black 50%, white)" });

  expect(xtermTheme(mixed, { read })).toEqual({
    background: "#636363",
    cursorAccent: "#636363",
  });
});

it("leaves out a token the browser cannot paint, so xterm keeps its default", () => {
  const unreadable = tokens({
    "--code": "var(--missing)",
    "--code-foreground": "oklch(0.24 0 0)",
  });

  expect(xtermTheme(unreadable, { read })).toEqual({
    foreground: "#1f1f1f",
    cursor: "#1f1f1f",
  });
  expect(xtermTheme(tokens({}), { read })).toEqual({});
});

it("paints a terminal that sits on the page with the page's background", () => {
  const light = tokens({
    "--code": "oklch(0.975 0 0)",
    "--background": "oklch(1 0 0)",
    "--code-foreground": "oklch(0.24 0 0)",
  });
  const white: Record<string, Rgba> = {
    ...colours,
    "oklch(1 0 0)": [255, 255, 255, 255],
  };

  expect(
    xtermTheme(light, {
      read: (colour) => white[colour],
      surface: "page",
    }),
  ).toEqual({
    background: "#ffffff",
    foreground: "#1f1f1f",
    cursor: "#1f1f1f",
    cursorAccent: "#ffffff",
  });
});

it("takes the terminal colours of a theme that names them, and leaves xterm's own otherwise", () => {
  const nord = tokens({
    "--ansi-red": "oklch(0.24 0 0)",
    "--ansi-bright-blue": "oklch(0.5 0.095 228)",
  });

  expect(xtermTheme(nord, { read })).toEqual({
    red: "#1f1f1f",
    brightBlue: "#0a6d8e",
  });
});
