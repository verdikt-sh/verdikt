import type { DiffLine, LineSpan } from "@repo/passage/diff-lines";
import type { FrontmatterField } from "@repo/passage/frontmatter";
import type { AnchorUnit } from "@repo/passage/quote-anchor";

export type CalloutTone = "note" | "tip" | "important" | "warning" | "caution";

type BlockBase = {
  lines: LineSpan;
  height: number;
  gap: number;
  text: string;
  anchor: string | null;
  units: readonly AnchorUnit[];
};

export type Block = BlockBase &
  (
    | { kind: "prose"; html: string }
    | {
        kind: "code";
        language: string;
        label: string;
        code: string;
        tree: boolean;
      }
    | { kind: "table"; html: string; wide: boolean; beforeAfter: boolean }
    | {
        kind: "change";
        path: string;
        headingHtml: string;
        notesHtml: readonly string[];
        diff: readonly DiffLine[];
        added: number;
        removed: number;
      }
    | { kind: "callout"; tone: CalloutTone; html: string }
    | { kind: "diagram"; code: string; number: number }
  );

export type BlockBody = Block extends infer Kind
  ? Kind extends Block
    ? Omit<Kind, keyof BlockBase>
    : never
  : never;

export type OutlineEntry = {
  anchor: string;
  level: 1 | 2 | 3;
  text: string;
  block: number;
};

export type ParsedDocument = {
  blocks: readonly Block[];
  outline: readonly OutlineEntry[];
  frontmatter: readonly FrontmatterField[];
  paths: readonly string[];
};
