import type { Token } from "markdown-it";

import type { BlockBody } from "~/features/reader/lib/markdown/block";
import type { BlockShape } from "~/features/reader/lib/markdown/estimate-height";
import {
  fenceKindOf,
  treeLanguageOf,
} from "~/features/reader/lib/markdown/fence-kinds";

export type FencePiece = { shape: BlockShape; body: BlockBody; text: string };

const LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  "": "Text",
  text: "Text",
  md: "Markdown",
  markdown: "Markdown",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  js: "JavaScript",
  javascript: "JavaScript",
  bash: "Shell",
  sh: "Shell",
  shell: "Shell",
  sql: "SQL",
  lua: "Lua",
  yaml: "YAML",
  yml: "YAML",
  json: "JSON",
  diff: "Diff",
  http: "HTTP",
  html: "HTML",
  css: "CSS",
};

export function languageOf(token: Token): string {
  return token.info.trim().split(/\s+/, 1).join("").toLowerCase();
}

export function codeOf(token: Token): string {
  return token.content.replace(/\n$/, "");
}

export function fencePiece(
  token: Token,
  nextDiagram: () => number,
): FencePiece {
  const language = languageOf(token);
  const code = codeOf(token);
  const kind = fenceKindOf({ language, code });
  if (kind === "diagram") {
    return {
      shape: { kind: "diagram" },
      body: { kind: "diagram", code, number: nextDiagram() },
      text: "",
    };
  }
  const tree = kind === "tree";
  return {
    shape: { kind: "code", lines: code.split("\n").length },
    body: {
      kind: "code",
      language: tree ? treeLanguageOf(code) : language,
      label: LANGUAGE_LABELS[language] ?? language,
      code,
      tree,
    },
    text: code,
  };
}
