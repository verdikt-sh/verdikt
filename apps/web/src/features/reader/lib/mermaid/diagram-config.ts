import type { MermaidConfig } from "mermaid";

export type ThemeVariables = Readonly<Record<string, string | boolean>>;

export const MERMAID_VERSION = "12.3.0";

export const FONT_SIZE = 14;

const SECURE = [
  "secure",
  "securityLevel",
  "startOnLoad",
  "maxTextSize",
  "suppressErrorRendering",
  "maxEdges",
  "theme",
  "themeVariables",
  "themeCSS",
  "fontFamily",
  "fontSize",
  "htmlLabels",
  "look",
  "layout",
  "textPlacement",
  "mirrorActors",
];

export function lockedConfig(theme: ThemeVariables): MermaidConfig {
  const fontFamily = theme.fontFamily;
  return {
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    htmlLabels: false,
    theme: "base",
    themeVariables: theme,
    look: "classic",
    layout: "dagre",
    fontSize: FONT_SIZE,
    ...(typeof fontFamily === "string" ? { fontFamily } : {}),
    journey: { textPlacement: "tspan" },
    sequence: { mirrorActors: false },
    secure: SECURE,
  };
}
