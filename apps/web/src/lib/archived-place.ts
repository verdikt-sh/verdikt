import { ALL_FOLDED, type ArchivedFolds } from "~/lib/archived-folds";
import type { ArchivedSearch } from "~/lib/archived-search";

type ArchivedPlace = { search: ArchivedSearch; offset: number };

const kept: { place: ArchivedPlace; folds: ArchivedFolds } = {
  place: { search: { aq: "", show: "all" }, offset: 0 },
  folds: ALL_FOLDED,
};

export function rememberArchivedPlace(place: ArchivedPlace): void {
  kept.place = place;
}

export function keptArchivedSearch(): ArchivedSearch {
  return kept.place.search;
}

export function keptArchivedOffset({ aq, show }: ArchivedSearch): number {
  const { search, offset } = kept.place;
  return search.aq === aq && search.show === show ? offset : 0;
}

export function rememberArchivedFolds(folds: ArchivedFolds): void {
  kept.folds = folds;
}

export function keptArchivedFolds(): ArchivedFolds {
  return kept.folds;
}
