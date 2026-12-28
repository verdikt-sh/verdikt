import { mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { documentUnits } from "@repo/passage/document-units";
import {
  ANCHOR_CONTEXT_LENGTH,
  type AnchorUnit,
  contextOf,
  occurrencesOf,
} from "@repo/passage/quote-anchor";
import { resolveAnchors } from "@repo/passage/resolve";
import { sourceLineOf } from "@repo/passage/source-line";
import type { CommentAnchor } from "@repo/sdk";

interface Found {
  readonly at: number;
  readonly start: number;
  readonly exact: string;
  readonly line: number;
}

export interface PassageAsked {
  readonly quote: string | null;
  readonly line: number | null;
}

const HELP = "verdikt help comment add";
const LINES_SAID = 6;

function onOneLine(text: string): string {
  return text.replaceAll(/\s+/gu, " ").trim();
}

function flat(text: string): string {
  return text.replaceAll("\n", " ");
}

function linesSaid(lines: readonly number[]): string {
  const all = [...new Set(lines)].map(String);
  const shown = all.slice(0, LINES_SAID);
  const rest = all.length - shown.length;
  const last = rest === 0 ? shown.pop() : `${String(rest)} more`;
  const said = [shown.join(", "), last].filter(Boolean).join(" and ");
  return `line${all.length === 1 ? "" : "s"} ${said}`;
}

export class Passage {
  private readonly blocks: readonly (readonly AnchorUnit[])[];
  private readonly units: readonly AnchorUnit[];
  private readonly lines: readonly string[];

  public constructor(content: string) {
    this.blocks = documentUnits(content);
    this.units = this.blocks.flat();
    this.lines = content.split(/\r?\n/u);
  }

  public anchor({ quote, line }: PassageAsked): CommentAnchor {
    if (quote !== null) {
      return this.quoting(quote, line);
    }
    return line === null ? this.opening() : this.onLine(line);
  }

  public lineOf(anchor: CommentAnchor): number | null {
    const [placed] = this.placed(anchor);
    if (placed === undefined || placed === null) {
      return null;
    }
    const unit = this.blocks[placed.block]?.[placed.unit];
    return unit === undefined
      ? null
      : sourceLineOf({
          lines: this.lines,
          unit,
          exact: anchor.exact,
          start: placed.start,
        }).line;
  }

  private quoting(quote: string, line: number | null): CommentAnchor {
    const said = quoted(onOneLine(quote));
    if (quote.trim() === "") {
      throw mistyped("--quote needs words of the document.", HELP);
    }
    const found = this.readings(quote)
      .map((words) => this.occurrences(words))
      .find((each) => each.length > 0);
    if (found === undefined) {
      throw mistyped(
        `${said} is not in the document, in one paragraph, item, cell or block of code.`,
        HELP,
      );
    }
    const kept =
      line === null ? found : found.filter((one) => one.line === line);
    const [only] = kept;
    if (only === undefined) {
      throw mistyped(
        `${said} is not on line ${String(line)}. It is on ${linesSaid(found.map((one) => one.line))}.`,
        HELP,
      );
    }
    if (kept.length > 1) {
      const lines = new Set(kept.map((one) => one.line));
      throw mistyped(
        `${said} is ${String(kept.length)} times in the document, on ${linesSaid([...lines])}. ${lines.size > 1 ? "Say which with --line, or quote" : "Quote"} more words.`,
        HELP,
      );
    }
    return this.held(only);
  }

  private onLine(line: number): CommentAnchor {
    const written = this.lines[line - 1];
    if (written === undefined) {
      throw mistyped(
        `The document has ${String(this.lines.length)} lines, not ${String(line)}.`,
        HELP,
      );
    }
    const covering = this.units.flatMap((unit, at) =>
      unit.text !== "" && unit.lines[0] < line && line <= unit.lines[1]
        ? [{ unit, at }]
        : [],
    );
    const inner = covering.toSorted(
      (a, b) => b.unit.lines[0] - a.unit.lines[0] || a.at - b.at,
    )[0];
    if (inner === undefined) {
      throw mistyped(
        `Line ${String(line)} has no words a comment can hold on to.`,
        HELP,
      );
    }
    const onIt = this.readings(written)
      .flatMap((words) => this.occurrences(words))
      .find(
        (one) => covering.some(({ at }) => at === one.at) && one.line === line,
      );
    return this.held(
      onIt ?? { at: inner.at, start: 0, exact: inner.unit.text, line },
    );
  }

  private opening(): CommentAnchor {
    for (const [at, { text }] of this.units.entries()) {
      const anchor = this.anchorOf({ at, start: 0, exact: text, line: 0 });
      if (text !== "" && this.isHeld(anchor, { at, start: 0 })) {
        return anchor;
      }
    }
    throw mistyped(
      "This document has no words a comment can hold on to. Say which with --quote or --line.",
      HELP,
    );
  }

  private readings(quote: string): string[] {
    const rendered = documentUnits(quote.trim())
      .flat()
      .map(({ text }) => flat(text))
      .join(" ");
    return [...new Set([quote.trim(), onOneLine(quote), rendered])].filter(
      (words) => words !== "",
    );
  }

  private occurrences(words: string): Found[] {
    return this.units.flatMap((unit, at) =>
      occurrencesOf({
        text: unit.kind === "code" ? unit.text : flat(unit.text),
        exact: words,
      }).map((start) => {
        const exact = unit.text.slice(start, start + words.length);
        return {
          at,
          start,
          exact,
          line: this.sourceLine({ unit, start, exact }),
        };
      }),
    );
  }

  private sourceLine({
    unit,
    start,
    exact,
  }: Pick<Found, "start" | "exact"> & { readonly unit: AnchorUnit }): number {
    const { line, columns } = sourceLineOf({
      lines: this.lines,
      unit,
      exact,
      start,
    });
    if (columns !== null) {
      return line;
    }
    const [first, end] = unit.lines;
    const before = flat(unit.text.slice(0, start)).trim();
    let read = "";
    for (let at = first; at < end; at += 1) {
      const text = this.readings(this.lines[at] ?? "").at(-1) ?? "";
      read = `${read} ${text}`.trim();
      if (read.length > before.length) {
        return at + 1;
      }
    }
    return line;
  }

  private held(found: Found): CommentAnchor {
    const anchor = this.anchorOf(found);
    if (!this.isHeld(anchor, found)) {
      throw mistyped(
        `${quoted(found.exact)} reads the same in several places, so the comment could not tell them apart. Quote more words.`,
        HELP,
      );
    }
    return anchor;
  }

  private anchorOf({ at, start, exact }: Found): CommentAnchor {
    const text = this.units[at]?.text ?? "";
    const times = this.units.reduce(
      (sum, unit) => sum + occurrencesOf({ text: unit.text, exact }).length,
      0,
    );
    const context =
      times > 1 || exact.length < ANCHOR_CONTEXT_LENGTH
        ? contextOf({ text, start, end: start + exact.length })
        : { prefix: null, suffix: null };
    return { unit: this.units[at]?.kind ?? "block", exact, ...context };
  }

  private isHeld(
    anchor: CommentAnchor,
    { at, start }: Pick<Found, "at" | "start">,
  ): boolean {
    const [placed] = this.placed(anchor);
    return (
      placed?.start === start &&
      this.blocks[placed.block]?.[placed.unit] === this.units[at]
    );
  }

  private placed(anchor: CommentAnchor): ReturnType<typeof resolveAnchors> {
    return resolveAnchors({
      units: this.blocks.map((units) => units.map(({ text }) => text)),
      anchors: [anchor],
    });
  }
}
