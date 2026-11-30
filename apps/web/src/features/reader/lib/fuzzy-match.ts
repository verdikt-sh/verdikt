export type FuzzyMatch = {
  path: string;
  score: number;
  positions: readonly number[];
};

type FileSearchResult = {
  matches: readonly FuzzyMatch[];
  total: number;
};

export type FileSearch = {
  search: (query: string) => FileSearchResult;
};

type Probe = {
  query: string;
  target: string;
  from: number;
  start: number;
  length: number;
  first: number;
  bonused: number;
};

type Narrowing = { query: string; count: number; result: FileSearchResult };

const SHOWN = 60;

const NAME_BONUS = 40;

const LENGTH_COST = 0.05;

const SCATTERED = Number.NEGATIVE_INFINITY;

const NO_RESULT: FileSearchResult = { matches: [], total: 0 };

function isSeparator(code: number): boolean {
  return (
    code === 47 ||
    code === 45 ||
    code === 95 ||
    code === 46 ||
    code === 32 ||
    (code >= 9 && code <= 13)
  );
}

function walk(probe: Probe, positions: number[] | null): number | null {
  const { query, target, from, start } = probe;
  probe.bonused = 0;
  let score = 0;
  let next = start;
  let last = -2;
  for (let index = 0; index < query.length; index += 1) {
    const found = target.indexOf(query.charAt(index), next);
    if (found === -1) return null;
    if (index === 0) probe.first = found;
    score += 1;
    const follows = found === last + 1;
    const startsWord =
      found === from ||
      found === 0 ||
      isSeparator(target.charCodeAt(found - 1));
    if (follows) score += 6;
    if (startsWord) score += 8;
    if (follows || startsWord) probe.bonused += 1;
    score -= Math.min(4, (found - next) * 0.5);
    positions?.push(found);
    last = found;
    next = found + 1;
  }
  return score;
}

function tight(probe: Probe): boolean {
  return probe.bonused >= Math.floor(probe.query.length / 2);
}

function walkTight(probe: Probe, positions: number[] | null): number | null {
  probe.start = probe.from;
  for (let tries = 0; ; tries += 1) {
    if (positions !== null) positions.length = 0;
    const score = walk(probe, positions);
    if (score === null) return tries === 0 ? null : SCATTERED;
    if (tight(probe)) return score;
    probe.start = probe.target.indexOf(probe.query.charAt(0), probe.first + 1);
    if (probe.start === -1) return SCATTERED;
  }
}

function scoreOf(probe: Probe, positions: number[] | null): number | null {
  const { length } = probe;
  const byName = walkTight(probe, positions);
  if (byName !== null && byName !== SCATTERED) {
    return byName + NAME_BONUS - length * LENGTH_COST;
  }
  probe.from = 0;
  const byPath = walkTight(probe, positions);
  return byPath === null || byPath === SCATTERED
    ? byPath
    : byPath - length * LENGTH_COST;
}

function normalized(query: string): string {
  return query.toLowerCase().replace(/\s+/gu, "");
}

export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const wanted = normalized(query);
  if (wanted === "") return null;
  const lower = target.toLowerCase();
  const probe: Probe = {
    query: wanted,
    target: lower,
    from: lower.lastIndexOf("/") + 1,
    start: 0,
    length: target.length,
    first: 0,
    bonused: 0,
  };
  const positions: number[] = [];
  const score = scoreOf(probe, positions);
  return score === null || score === SCATTERED
    ? null
    : { path: target, score, positions };
}

export function createFileSearch(files: readonly string[]): FileSearch {
  const lower = files.map((file) => file.toLowerCase());
  const nameStarts = Int32Array.from(
    lower,
    (file) => file.lastIndexOf("/") + 1,
  );
  const matched = new Int32Array(files.length);
  const bestIndex = new Int32Array(SHOWN);
  const bestScore = new Float64Array(SHOWN);
  let narrowing: Narrowing | null = null;

  const scoreAt = (probe: Probe, index: number): number | null => {
    probe.target = lower[index] ?? "";
    probe.from = nameStarts[index] ?? 0;
    probe.length = (files[index] ?? "").length;
    return scoreOf(probe, null);
  };

  let shown = 0;

  const keep = (index: number, score: number): void => {
    if (shown === SHOWN && score <= (bestScore[SHOWN - 1] ?? 0)) return;
    let slot = shown === SHOWN ? SHOWN - 1 : shown;
    while (slot > 0 && (bestScore[slot - 1] ?? 0) < score) {
      bestScore[slot] = bestScore[slot - 1] ?? 0;
      bestIndex[slot] = bestIndex[slot - 1] ?? 0;
      slot -= 1;
    }
    bestScore[slot] = score;
    bestIndex[slot] = index;
    if (shown < SHOWN) shown += 1;
  };

  const shownMatches = (wanted: string): FuzzyMatch[] => {
    const matches: FuzzyMatch[] = [];
    for (let slot = 0; slot < shown; slot += 1) {
      const match = fuzzyMatch(wanted, files[bestIndex[slot] ?? 0] ?? "");
      if (match !== null) matches.push(match);
    }
    return matches;
  };

  const search = (query: string): FileSearchResult => {
    const wanted = normalized(query);
    if (wanted === "") {
      narrowing = null;
      return NO_RESULT;
    }
    if (narrowing?.query === wanted) return narrowing.result;
    const narrowed =
      narrowing !== null && wanted.startsWith(narrowing.query)
        ? narrowing.count
        : null;
    const probe: Probe = {
      query: wanted,
      target: "",
      from: 0,
      start: 0,
      length: 0,
      first: 0,
      bonused: 0,
    };
    let count = 0;
    let total = 0;
    shown = 0;
    for (let at = 0; at < (narrowed ?? files.length); at += 1) {
      const index = narrowed === null ? at : (matched[at] ?? 0);
      const score = scoreAt(probe, index);
      if (score === null) continue;
      matched[count] = index;
      count += 1;
      if (score === SCATTERED) continue;
      total += 1;
      keep(index, score);
    }
    const result = { matches: shownMatches(wanted), total };
    narrowing = { query: wanted, count, result };
    return result;
  };

  return { search };
}
