import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  brandHuesOf,
  contrastOf,
  modesOf,
  STYLESHEET,
  THEMES_STYLESHEET,
  themesOf,
} from "../lint/token-contrast.mts";
import { DARK_SEEDS } from "./dark-seeds.mts";
import { generateThemes } from "./generate-themes.mts";
import { LIGHT_SEEDS } from "./light-seeds.mts";

const seeds = [...LIGHT_SEEDS, ...DARK_SEEDS];
const stylesheet = readFileSync(STYLESHEET, "utf8");
const files = generateThemes(stylesheet);

describe("generate-themes", () => {
  for (const [file, text] of files) {
    test(`${file} is what the seeds give: run pnpm themes:generate after changing one`, () => {
      assert.equal(readFileSync(file, "utf8"), text);
    });
  }

  test("draws every seed as a readable theme whose brand is no status", () => {
    const themes = themesOf(files.get(THEMES_STYLESHEET) ?? "", {
      base: modesOf(stylesheet),
    });

    assert.equal(themes.length, seeds.length);
    assert.deepEqual(contrastOf(themes).violations, []);
    assert.deepEqual(brandHuesOf(themes), []);
  });

  test("gives every theme its sixteen terminal colours", () => {
    const blocks = (files.get(THEMES_STYLESHEET) ?? "").split("}\n");
    for (const block of blocks.filter((text) => text.trim() !== ""))
      assert.equal(block.match(/--ansi-/g)?.length, 16, block.slice(0, 60));
  });

  test("names each theme once", () => {
    const ids = ["light", "dark", ...seeds.map(({ id }) => id)];
    assert.equal(new Set(ids).size, ids.length);
  });
});
