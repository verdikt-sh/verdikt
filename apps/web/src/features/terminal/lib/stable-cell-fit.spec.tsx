import type { Terminal } from "@xterm/xterm";
import { afterEach, expect, it, vi } from "vitest";

import { StableCellFit } from "~/features/terminal/lib/stable-cell-fit";

const CHARACTER = { width: 7.8, height: 15.6 };

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function terminalIn(
  box: { width: number; height: number },
  grid: { cols: number; rows: number },
): Terminal {
  const parent = document.createElement("div");
  parent.style.width = `${box.width}px`;
  parent.style.height = `${box.height}px`;
  const element = document.createElement("div");
  parent.append(element);
  document.body.append(parent);
  const terminal = {
    element,
    cols: grid.cols,
    rows: grid.rows,
    options: {
      fontFamily: "monospace",
      fontSize: 13,
      lineHeight: 1,
      letterSpacing: 0,
      scrollback: 5000,
      overviewRuler: {},
    },
  };
  return terminal as unknown as Terminal;
}

function fitFor(terminal: Terminal): StableCellFit {
  const fit = new StableCellFit(() => CHARACTER);
  fit.activate(terminal);
  return fit;
}

it("proposes the same grid for the same box, whatever the current grid", () => {
  const box = { width: 814, height: 600 };

  const fromSmall = fitFor(terminalIn(box, { cols: 52, rows: 10 }));
  const fromLarge = fitFor(terminalIn(box, { cols: 75, rows: 50 }));

  expect(fromSmall.proposeDimensions()).toEqual({ cols: 114, rows: 37 });
  expect(fromLarge.proposeDimensions()).toEqual({ cols: 114, rows: 37 });
});

it("sizes the cell like the DOM renderer once WebGL is gone", () => {
  const fit = fitFor(
    terminalIn({ width: 814, height: 600 }, { cols: 80, rows: 24 }),
  );

  fit.useRenderer("dom");

  expect(fit.proposeDimensions()).toEqual({ cols: 102, rows: 37 });
});

it("keeps at least two columns and one row", () => {
  const fit = fitFor(
    terminalIn({ width: 10, height: 4 }, { cols: 80, rows: 24 }),
  );

  expect(fit.proposeDimensions()).toEqual({ cols: 2, rows: 1 });
});

it("proposes nothing before it is activated or while no font is measured", () => {
  const unmeasured = new StableCellFit(() => undefined);
  unmeasured.activate(
    terminalIn({ width: 814, height: 600 }, { cols: 80, rows: 24 }),
  );

  expect(
    new StableCellFit(() => CHARACTER).proposeDimensions(),
  ).toBeUndefined();
  expect(unmeasured.proposeDimensions()).toBeUndefined();
});

const JETBRAINS_MONO_13PX = { width: 7.8, height: 17.16 };

function heldAt(
  ratio: number,
  {
    renderer = "webgl",
    character = JETBRAINS_MONO_13PX,
  }: {
    renderer?: "webgl" | "dom";
    character?: { width: number; height: number };
  } = {},
): { grid: unknown; letterSpacing: unknown; lineHeight: unknown } {
  vi.stubGlobal("devicePixelRatio", ratio);
  const terminal = terminalIn(
    { width: 814, height: 600 },
    { cols: 80, rows: 24 },
  );
  const fit = new StableCellFit(() => character);
  fit.activate(terminal);
  fit.useRenderer(renderer);
  fit.holdCellSize();
  return {
    grid: fit.proposeDimensions(),
    letterSpacing: terminal.options.letterSpacing,
    lineHeight: terminal.options.lineHeight,
  };
}

function webglCell({
  ratio,
  letterSpacing,
  lineHeight,
  character = JETBRAINS_MONO_13PX,
}: {
  ratio: number;
  letterSpacing: number;
  lineHeight: number;
  character?: { width: number; height: number };
}): { width: number; height: number } {
  const width = Math.floor(character.width * ratio) + Math.round(letterSpacing);
  const height = Math.floor(Math.ceil(character.height * ratio) * lineHeight);
  return { width: width / ratio, height: height / ratio };
}

it("holds the same grid on a screen of ratio 1 as on one of ratio 2", () => {
  const retina = heldAt(2);
  const external = heldAt(1);

  expect(retina.grid).toEqual({ cols: 100, rows: 33 });
  expect(external.grid).toEqual(retina.grid);
});

it("makes WebGL draw a cell of whole CSS pixels, the same at ratio 1 and 2", () => {
  for (const ratio of [1, 2]) {
    const held = heldAt(ratio);

    expect(
      webglCell({
        ratio,
        letterSpacing: Number(held.letterSpacing),
        lineHeight: Number(held.lineHeight),
      }),
    ).toEqual({ width: 8, height: 18 });
  }
});

it("holds the DOM renderer's grid across ratios too, without spacing its letters", () => {
  const retina = heldAt(2, { renderer: "dom" });
  const external = heldAt(1, { renderer: "dom" });

  expect(retina.letterSpacing).toBe(0);
  expect(external.grid).toEqual(retina.grid);
});

it("never asks xterm for a line height under 1, even on a fractional ratio", () => {
  for (const ratio of [1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
    expect(Number(heldAt(ratio).lineHeight)).toBeGreaterThanOrEqual(1);
  }
});

it("rounds the cell to the glyph's own whole CSS pixels, for any font, and to the nearest device pixel on a fractional ratio", () => {
  const fonts = [
    { width: 6.6, height: 15.2 },
    { width: 7.8, height: 17.16 },
    { width: 8.4, height: 19.5 },
    { width: 9.6, height: 22.1 },
  ];
  for (const character of fonts) {
    for (const ratio of [1, 1.25, 1.5, 2]) {
      const held = heldAt(ratio, { character });

      expect(
        webglCell({
          ratio,
          letterSpacing: Number(held.letterSpacing),
          lineHeight: Number(held.lineHeight),
          character,
        }),
      ).toEqual({
        width: Math.round(Math.round(character.width) * ratio) / ratio,
        height: Math.round(Math.ceil(character.height) * ratio) / ratio,
      });
    }
  }
});
