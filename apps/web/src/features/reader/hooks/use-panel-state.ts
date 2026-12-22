import { useParams, useSearch } from "@tanstack/react-router";

import { type LineRange, lineRangeOf } from "~/features/reader/lib/line-range";
import type { ReaderView } from "~/features/reader/lib/reader-document";
import {
  isFullPage,
  picked,
  PLACE_KEYS,
  type TabPlace,
} from "~/lib/panel-search";

export type PanelState = {
  taskId: string | null;
  tabs: readonly string[];
  doc: string | null;
  full: boolean;
  place: TabPlace;
};

export type ShownPlace = {
  view: ReaderView;
  lines: LineRange | null;
  at: string | null;
  compare: string | null;
};

const NO_TABS: readonly string[] = [];

export function shownPlace(place: TabPlace): ShownPlace {
  return {
    view: place.dv === "source" ? "source" : "rendered",
    lines: place.lines === undefined ? null : lineRangeOf(place.lines),
    at: place.at ?? null,
    compare: place.cmp ?? null,
  };
}

export function usePanelState(): PanelState {
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? null,
  });
  const panel = useSearch({
    strict: false,
    select: (search) => ({
      tabs: search.tabs ?? NO_TABS,
      doc: search.doc ?? null,
      full: isFullPage({ taskId, search }),
      place: picked(search, PLACE_KEYS),
    }),
  });
  return { taskId, ...panel };
}
