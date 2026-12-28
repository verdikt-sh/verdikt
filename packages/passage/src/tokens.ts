import type { Token } from "markdown-it";

import type { LineSpan } from "./diff-lines.js";

export type Group = { first: Token; tokens: Token[] };

const DIAGRAM_LANGUAGES = new Set(["mermaid"]);

export function groupsOf(tokens: readonly Token[]): Group[] {
  const groups: Group[] = [];
  let group: Group | null = null;
  let depth = 0;
  for (const token of tokens) {
    if (group === null) {
      group = { first: token, tokens: [] };
      groups.push(group);
    }
    group.tokens.push(token);
    depth += token.nesting;
    if (depth === 0) group = null;
  }
  return groups;
}

export function inlineText(token: Token): string {
  return (token.children ?? [])
    .map((child) => {
      switch (child.type) {
        case "text":
        case "code_inline": {
          return child.content;
        }
        case "softbreak":
        case "hardbreak": {
          return " ";
        }
        default: {
          return "";
        }
      }
    })
    .join("");
}

export function inlineTexts(group: readonly Token[]): string[] {
  return group
    .filter((token) => token.type === "inline")
    .map((token) => inlineText(token).trim());
}

export function spanOf(token: Token): LineSpan {
  const [start = 0, end = start] = token.map ?? [];
  return [start, end];
}

export function languageOf(token: Token): string {
  return token.info.trim().split(/\s+/, 1).join("").toLowerCase();
}

export function codeOf(token: Token): string {
  return token.content.replace(/\n$/, "");
}

export function isDiagram(language: string): boolean {
  return DIAGRAM_LANGUAGES.has(language);
}
