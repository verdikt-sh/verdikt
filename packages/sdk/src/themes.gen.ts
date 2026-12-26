export const LIGHT_THEMES = [
  "light",
  "white",
  "paper",
  "catppuccin-latte",
  "rose-pine-dawn",
  "gruvbox-light",
  "solarized-light",
] as const;

export const DARK_THEMES = [
  "dark",
  "black",
  "midnight",
  "ember",
  "catppuccin-mocha",
  "tokyo-night",
  "dracula",
  "nord",
  "gruvbox-dark",
  "rose-pine",
  "solarized-dark",
] as const;

export const THEMES = [
  {
    id: "light",
    label: "Light",
    mode: "light",
    background: "#ffffff",
  },
  {
    id: "white",
    label: "White",
    mode: "light",
    background: "#ffffff",
  },
  {
    id: "paper",
    label: "Paper",
    mode: "light",
    background: "#faf7f1",
  },
  {
    id: "catppuccin-latte",
    label: "Catppuccin Latte",
    mode: "light",
    background: "#eff1f5",
  },
  {
    id: "rose-pine-dawn",
    label: "Rosé Pine Dawn",
    mode: "light",
    background: "#faf4ed",
  },
  {
    id: "gruvbox-light",
    label: "Gruvbox Light",
    mode: "light",
    background: "#fbf1c8",
  },
  {
    id: "solarized-light",
    label: "Solarized Light",
    mode: "light",
    background: "#fdf6e3",
  },
  {
    id: "dark",
    label: "Dark",
    mode: "dark",
    background: "#0a0a0a",
  },
  {
    id: "black",
    label: "Black",
    mode: "dark",
    background: "#000000",
  },
  {
    id: "midnight",
    label: "Midnight",
    mode: "dark",
    background: "#0b1020",
  },
  {
    id: "ember",
    label: "Ember",
    mode: "dark",
    background: "#171210",
  },
  {
    id: "catppuccin-mocha",
    label: "Catppuccin Mocha",
    mode: "dark",
    background: "#1e1e2e",
  },
  {
    id: "tokyo-night",
    label: "Tokyo Night",
    mode: "dark",
    background: "#1a1b26",
  },
  {
    id: "dracula",
    label: "Dracula",
    mode: "dark",
    background: "#282a36",
  },
  {
    id: "nord",
    label: "Nord",
    mode: "dark",
    background: "#2e3440",
  },
  {
    id: "gruvbox-dark",
    label: "Gruvbox Dark",
    mode: "dark",
    background: "#282828",
  },
  {
    id: "rose-pine",
    label: "Rosé Pine",
    mode: "dark",
    background: "#191724",
  },
  {
    id: "solarized-dark",
    label: "Solarized Dark",
    mode: "dark",
    background: "#002b36",
  },
] as const;
