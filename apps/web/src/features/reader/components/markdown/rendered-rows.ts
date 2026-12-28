import type { FrontmatterField } from "@repo/passage/frontmatter";

import type {
  Block,
  ParsedDocument,
} from "~/features/reader/lib/markdown/block";
import {
  blockKey,
  OUTDATED_ROW_KEY,
} from "~/features/reader/lib/reading/block-key";

export type RenderedRow =
  | { kind: "frontmatter"; fields: readonly FrontmatterField[] }
  | { kind: "block"; block: Block; index: number }
  | { kind: "outdated" };

const FIELD_HEIGHT = 20;
const FRONTMATTER_FRAME = 50;
const OUTDATED_HEIGHT = 160;

export function rowsOf(
  parsed: ParsedDocument,
  outdated: boolean,
): RenderedRow[] {
  const blocks = parsed.blocks.map((block, index): RenderedRow => ({
    kind: "block",
    block,
    index,
  }));
  const head: RenderedRow[] =
    parsed.frontmatter.length === 0
      ? []
      : [{ kind: "frontmatter", fields: parsed.frontmatter }];
  const end: RenderedRow[] = outdated ? [{ kind: "outdated" }] : [];
  return [...head, ...blocks, ...end];
}

export function rowKey(row: RenderedRow): string {
  if (row.kind === "block") return blockKey(row.index);
  return row.kind === "outdated" ? OUTDATED_ROW_KEY : row.kind;
}

export function rowHeight(row: RenderedRow): number {
  switch (row.kind) {
    case "frontmatter": {
      return row.fields.length * FIELD_HEIGHT + FRONTMATTER_FRAME;
    }
    case "block": {
      return row.block.height;
    }
    case "outdated": {
      return OUTDATED_HEIGHT;
    }
  }
}
