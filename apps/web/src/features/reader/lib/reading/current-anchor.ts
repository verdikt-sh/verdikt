type HeadingPosition = { anchor: string; top: number };

type Reading = {
  headings: readonly HeadingPosition[];
  scrollOffset: number;
  atEnd: boolean;
};

const READ_SLACK = 24;

const TOP_SLACK = 8;

export function currentAnchor({
  headings,
  scrollOffset,
  atEnd,
}: Reading): string | null {
  const first = headings[0];
  if (first === undefined) return null;
  if (atEnd && scrollOffset > 0)
    return headings[headings.length - 1]?.anchor ?? null;
  let anchor = first.anchor;
  for (const heading of headings) {
    if (heading.top > scrollOffset + READ_SLACK) break;
    anchor = heading.anchor;
  }
  return anchor;
}

export function reportedAnchor(reading: Reading): string | null {
  if (reading.scrollOffset < TOP_SLACK) return null;
  return currentAnchor(reading);
}
