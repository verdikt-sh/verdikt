import {
  ANCHOR_CONTEXT_LENGTH,
  ANCHOR_EXACT_MAX_LENGTH,
  type AnchorUnit,
  contextOf,
  occurrencesOf,
  splitsPair,
} from "@repo/passage/quote-anchor";

import {
  unitRootOf,
  unitRootsOf,
  unitTextOf,
} from "~/features/reader/lib/anchor/unit-roots";
import { offsetAt } from "~/features/reader/lib/anchor/visible-text";
import type { AnchorCapture } from "~/lib/comment-anchor";

type Blocks = readonly (readonly AnchorUnit[])[];

type Span = { start: number; end: number };

type Part = { root: Element; text: string; span: Span | null };

const WHITESPACE = /\s/;

function liveRangeOf(range: AbstractRange): Range {
  const live = (range.startContainer.ownerDocument ?? document).createRange();
  live.setStart(range.startContainer, range.startOffset);
  live.setEnd(range.endContainer, range.endOffset);
  return live;
}

function blockOf(node: Node): HTMLElement | null {
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest<HTMLElement>("[data-block]") ?? null;
}

function appearsTwice(blocks: Blocks, exact: string): boolean {
  let seen = 0;
  for (const units of blocks) {
    for (const unit of units) {
      seen += occurrencesOf({ text: unit.text, exact }).length;
      if (seen > 1) return true;
    }
  }
  return false;
}

function trimmed(text: string, span: Span): Span | null {
  let { start, end } = span;
  while (start < end && WHITESPACE.test(text.charAt(start))) start += 1;
  while (end > start && WHITESPACE.test(text.charAt(end - 1))) end -= 1;
  if (splitsPair(text, start)) start -= 1;
  if (splitsPair(text, end)) end += 1;
  return start < end ? { start, end } : null;
}

function partOf(range: Range, root: Element): Part | null {
  const { text, segments } = unitTextOf(root);
  const start =
    unitRootOf(range.startContainer) === root
      ? offsetAt({
          segments,
          node: range.startContainer,
          offset: range.startOffset,
        })
      : 0;
  const end =
    unitRootOf(range.endContainer) === root
      ? offsetAt({
          segments,
          node: range.endContainer,
          offset: range.endOffset,
        })
      : text.length;
  if (start === null || end === null) return null;
  return { root, text, span: trimmed(text, { start, end }) };
}

function blocksTouched(range: Range): HTMLElement[] {
  const common = range.commonAncestorContainer;
  const element = common instanceof Element ? common : common.parentElement;
  if (element === null) return [];
  const own = element.closest<HTMLElement>("[data-block]");
  if (own !== null) return [own];
  return [...element.querySelectorAll<HTMLElement>("[data-block]")].filter(
    (block) => range.intersectsNode(block),
  );
}

function nextPart(range: Range, after: Element): Part | null {
  for (const block of blocksTouched(range)) {
    for (const root of unitRootsOf(block)) {
      const follows =
        (after.compareDocumentPosition(root) &
          Node.DOCUMENT_POSITION_FOLLOWING) !==
        0;
      if (!follows || !range.intersectsNode(root)) continue;
      const part = partOf(range, root);
      if (part?.span !== null) return part;
    }
  }
  return null;
}

function firstPart(range: Range): Part | null {
  const block = blockOf(range.startContainer);
  if (block === null) return null;
  const from = unitRootOf(range.startContainer);
  const root =
    from ??
    unitRootsOf(block).find((candidate) => range.intersectsNode(candidate));
  if (root === undefined) return null;
  const part = partOf(range, root);
  if (part?.span !== null || from === null) return part;
  return nextPart(range, root);
}

export function captureAnchor({
  range,
  blocks,
}: {
  range: AbstractRange;
  blocks: Blocks;
}): AnchorCapture | null {
  if (range.collapsed) return null;
  const part = firstPart(liveRangeOf(range));
  const block = part === null ? null : blockOf(part.root);
  if (part === null || block === null) return null;
  const unit = unitRootsOf(block).indexOf(part.root);
  const index = Number(block.dataset.block);
  const kind = blocks[index]?.[unit]?.kind;
  const { span, text } = part;
  if (
    kind === undefined ||
    span === null ||
    span.end - span.start > ANCHOR_EXACT_MAX_LENGTH
  ) {
    return null;
  }
  const exact = text.slice(span.start, span.end);
  const context =
    exact.length < ANCHOR_CONTEXT_LENGTH || appearsTwice(blocks, exact)
      ? contextOf({ text, ...span })
      : { prefix: null, suffix: null };
  return {
    anchor: { unit: kind, exact, ...context },
    placement: { block: index, unit, ...span },
  };
}
