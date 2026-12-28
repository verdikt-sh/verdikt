import type { Token } from "markdown-it";

import type { DiffLine, LineSpan } from "./diff-lines.js";
import { type TextFold, textFold } from "./fold.js";
import type { AnchorUnit, UnitKind } from "./quote-anchor.js";

type Fold = TextFold<null>;

const FOLDED = { source: null, kept: false };
const KEPT = { source: null, kept: true };

const BREAKS = new Set(["hardbreak", "image", "checkbox_input"]);

function spanOf(token: Token | undefined): LineSpan {
  const [start = 0, end = start] = token?.map ?? [];
  return [start, end];
}

function pushAll(
  fold: Fold,
  { text, kept }: { text: string; kept: boolean },
): void {
  const at = kept ? KEPT : FOLDED;
  for (let index = 0; index < text.length; index += 1) {
    fold.push(text.charAt(index), at);
  }
}

function pushInline(fold: Fold, inline: Token): void {
  for (const child of inline.children ?? []) {
    if (child.type === "text" || child.type === "code_inline") {
      pushAll(fold, { text: child.content, kept: false });
    } else if (child.type === "softbreak") {
      fold.push("\n", FOLDED);
    } else if (BREAKS.has(child.type)) {
      fold.split();
    }
  }
}

function inlineUnit(input: {
  inline: Token;
  kind: UnitKind;
  lines: LineSpan;
}): AnchorUnit {
  const fold = textFold<null>({ unit: true });
  pushInline(fold, input.inline);
  return { kind: input.kind, text: fold.text(), lines: input.lines };
}

function codeUnit(token: Token): AnchorUnit {
  const fold = textFold<null>({ unit: true });
  pushAll(fold, { text: token.content, kept: true });
  return { kind: "code", text: fold.text(), lines: spanOf(token) };
}

function tightParagraphs(tokens: readonly Token[], open: number): Token[] {
  const opened = tokens[open];
  const inlines: Token[] = [];
  if (opened === undefined) return inlines;
  for (let index = open + 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) break;
    if (token.type === "list_item_close" && token.level === opened.level) {
      break;
    }
    const inline = tokens[index + 1];
    if (
      token.type === "paragraph_open" &&
      token.hidden &&
      token.level === opened.level + 1 &&
      inline?.type === "inline"
    ) {
      inlines.push(inline);
    }
  }
  return inlines;
}

function itemUnit(item: Token, inlines: readonly Token[]): AnchorUnit {
  const fold = textFold<null>({ unit: true });
  for (const inline of inlines) {
    fold.split();
    pushInline(fold, inline);
  }
  return { kind: "list-item", text: fold.text(), lines: spanOf(item) };
}

function isCell(token: Token | undefined): boolean {
  return token?.type === "th_open" || token?.type === "td_open";
}

function kindOf({ cell, items }: { cell: boolean; items: number }): UnitKind {
  if (cell) return "table-cell";
  return items > 0 ? "list-item" : "block";
}

export function unitsOf(tokens: readonly Token[]): AnchorUnit[] {
  const units: AnchorUnit[] = [];
  const taken = new Set<Token>();
  let items = 0;
  let row: LineSpan = [0, 0];
  for (const [index, token] of tokens.entries()) {
    switch (token.type) {
      case "list_item_open": {
        items += 1;
        const inlines = tightParagraphs(tokens, index);
        for (const inline of inlines) taken.add(inline);
        if (inlines.length > 0) units.push(itemUnit(token, inlines));
        break;
      }
      case "list_item_close": {
        items -= 1;
        break;
      }
      case "tr_open": {
        const [start] = spanOf(token);
        row = [start, start + 1];
        break;
      }
      case "fence":
      case "code_block": {
        units.push(codeUnit(token));
        break;
      }
      case "inline": {
        if (taken.has(token)) break;
        const cell = isCell(tokens[index - 1]);
        units.push(
          inlineUnit({
            inline: token,
            kind: kindOf({ cell, items }),
            lines: cell ? row : spanOf(token),
          }),
        );
        break;
      }
      default: {
        break;
      }
    }
  }
  return units;
}

export function diffUnit({
  diff,
  lines,
}: {
  diff: readonly DiffLine[];
  lines: LineSpan;
}): AnchorUnit {
  const fold = textFold<null>({ unit: true });
  const shown = diff
    .map((line) => (line.kind === "hunk" ? line.text : line.text.slice(1)))
    .join("\n");
  pushAll(fold, { text: shown, kept: true });
  return { kind: "change", text: fold.text(), lines };
}
