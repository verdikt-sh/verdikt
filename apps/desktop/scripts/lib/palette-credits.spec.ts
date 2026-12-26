import { fileURLToPath } from "node:url";

import { THEMES } from "@repo/sdk/themes";
import { expect, it } from "vitest";

import { PALETTES, readPaletteCredits } from "./palette-credits.js";
import { LICENSE_FALLBACKS_DIR, renderNotices } from "./third-party-notices.js";

const OWN_THEMES = [
  "light",
  "white",
  "paper",
  "dark",
  "black",
  "midnight",
  "ember",
];

it("credits the palette of every theme that is not our own", () => {
  const named = THEMES.map(({ id }) => id).filter(
    (id) => !OWN_THEMES.includes(id),
  );

  expect(PALETTES.flatMap(({ themes }) => themes).toSorted()).toEqual(
    named.toSorted(),
  );
});

it("puts the name, the licence, the link and the terms of each palette in the notices", () => {
  const licenses = fileURLToPath(
    new URL(`../../${LICENSE_FALLBACKS_DIR}`, import.meta.url),
  );

  const notices = renderNotices([], readPaletteCredits(licenses));

  for (const { name, url } of PALETTES) {
    expect(notices).toContain(`${name} (colour palette), ${url}`);
  }
  expect(notices.match(/License: MIT/gu)).toHaveLength(PALETTES.length);
  expect(notices.match(/Permission is hereby granted/gu)).toHaveLength(
    PALETTES.length,
  );
});
