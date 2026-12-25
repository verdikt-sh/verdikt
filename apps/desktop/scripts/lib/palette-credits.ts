import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Credit } from "./third-party-notices.ts";

type Palette = {
  themes: readonly string[];
  name: string;
  license: string;
  url: string;
  file: string;
};

export const PALETTES: readonly Palette[] = [
  {
    themes: ["catppuccin-latte", "catppuccin-mocha"],
    name: "Catppuccin",
    license: "MIT",
    url: "https://github.com/catppuccin/palette",
    file: "palette-catppuccin.txt",
  },
  {
    themes: ["dracula"],
    name: "Dracula",
    license: "MIT",
    url: "https://github.com/dracula/dracula-theme",
    file: "palette-dracula.txt",
  },
  {
    themes: ["gruvbox-light", "gruvbox-dark"],
    name: "gruvbox",
    license: "MIT",
    url: "https://github.com/morhetz/gruvbox",
    file: "palette-gruvbox.txt",
  },
  {
    themes: ["nord"],
    name: "Nord",
    license: "MIT",
    url: "https://github.com/nordtheme/nord",
    file: "palette-nord.txt",
  },
  {
    themes: ["rose-pine-dawn", "rose-pine"],
    name: "Rosé Pine",
    license: "MIT",
    url: "https://github.com/rose-pine/rose-pine-theme",
    file: "palette-rose-pine.txt",
  },
  {
    themes: ["solarized-light", "solarized-dark"],
    name: "Solarized",
    license: "MIT",
    url: "https://github.com/altercation/solarized",
    file: "palette-solarized.txt",
  },
  {
    themes: ["tokyo-night"],
    name: "Tokyo Night",
    license: "MIT",
    url: "https://github.com/tokyo-night/tokyo-night-vscode-theme",
    file: "palette-tokyo-night.txt",
  },
];

export function readPaletteCredits(licensesDir: string): Credit[] {
  return PALETTES.map(({ name, license, url, file }) => ({
    title: `${name} (colour palette), ${url}`,
    license,
    texts: [{ file, text: readFileSync(join(licensesDir, file), "utf8") }],
  }));
}
