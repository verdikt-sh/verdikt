import { occurrencesOf, type QuoteAnchor } from "./quote-anchor.js";

export type Placement = {
  block: number;
  unit: number;
  start: number;
  end: number;
};

type Units = readonly (readonly string[])[];

type Candidate = Placement & { text: string };

function candidatesOf(units: Units, exact: string): Candidate[] {
  const candidates: Candidate[] = [];
  for (const [block, texts] of units.entries()) {
    for (const [unit, text] of texts.entries()) {
      for (const start of occurrencesOf({ text, exact })) {
        candidates.push({
          block,
          unit,
          start,
          end: start + exact.length,
          text,
        });
      }
    }
  }
  return candidates;
}

function fits(candidate: Candidate, anchor: QuoteAnchor): boolean {
  const { text, start, end } = candidate;
  const { prefix, suffix } = anchor;
  return (
    (prefix === null || text.endsWith(prefix, start)) &&
    (suffix === null || text.startsWith(suffix, end))
  );
}

function placementOf(candidate: Candidate): Placement {
  const { block, unit, start, end } = candidate;
  return { block, unit, start, end };
}

function resolveOne(units: Units, anchor: QuoteAnchor): Placement | null {
  const candidates = candidatesOf(units, anchor.exact);
  const [only] = candidates;
  if (only === undefined) return null;
  if (candidates.length === 1) return placementOf(only);
  if (anchor.prefix === null && anchor.suffix === null) return null;
  const kept = candidates.filter((candidate) => fits(candidate, anchor));
  const [chosen] = kept;
  return kept.length === 1 && chosen !== undefined ? placementOf(chosen) : null;
}

export function resolveAnchors({
  units,
  anchors,
}: {
  units: Units;
  anchors: readonly QuoteAnchor[];
}): (Placement | null)[] {
  return anchors.map((anchor) => resolveOne(units, anchor));
}
