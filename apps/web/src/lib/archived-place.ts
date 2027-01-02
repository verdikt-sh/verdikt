import { ALL_FOLDED, type ArchivedFolds } from "~/lib/archived-folds";
import type { ArchivedSearch } from "~/lib/archived-search";
import type { Space } from "~/lib/in-space";

type ArchivedPlace = { search: ArchivedSearch; offset: number };

type KeptPlace = { place: ArchivedPlace; folds: ArchivedFolds };

const FIRST_PLACE: KeptPlace = {
  place: { search: { aq: "", show: "all" }, offset: 0 },
  folds: ALL_FOLDED,
};

const kept = new Map<Space, KeptPlace>();

function keptIn(space: Space): KeptPlace {
  return kept.get(space) ?? FIRST_PLACE;
}

export function rememberArchivedPlace(
  space: Space,
  place: ArchivedPlace,
): void {
  kept.set(space, { ...keptIn(space), place });
}

export function keptArchivedSearch(space: Space): ArchivedSearch {
  return keptIn(space).place.search;
}

export function keptArchivedOffset(
  space: Space,
  { aq, show }: ArchivedSearch,
): number {
  const { search, offset } = keptIn(space).place;
  return search.aq === aq && search.show === show ? offset : 0;
}

export function rememberArchivedFolds(
  space: Space,
  folds: ArchivedFolds,
): void {
  kept.set(space, { ...keptIn(space), folds });
}

export function keptArchivedFolds(space: Space): ArchivedFolds {
  return keptIn(space).folds;
}
