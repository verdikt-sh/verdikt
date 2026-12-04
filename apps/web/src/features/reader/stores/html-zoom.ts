import { create } from "zustand";

import {
  ACTUAL_SIZE,
  type Box,
  clamped,
  panned,
  type PageView,
  type Point,
  zoomedAt,
} from "~/features/reader/lib/html/page-zoom";

type ZoomState = { places: ReadonlyMap<string, PageView> };

type ZoomActions = {
  change: (key: string, change: (view: PageView) => PageView) => void;
};

const REMEMBERED = 256;

const useZoomStore = create<ZoomState & ZoomActions>()((set) => ({
  places: new Map(),
  change: (key, change) => {
    set((state) => {
      const before = state.places.get(key) ?? ACTUAL_SIZE;
      const after = change(before);
      if (
        after.zoom === before.zoom &&
        after.x === before.x &&
        after.y === before.y
      ) {
        return state;
      }
      const places = new Map(state.places);
      places.delete(key);
      places.set(key, after);
      for (const oldest of places.keys()) {
        if (places.size <= REMEMBERED) break;
        places.delete(oldest);
      }
      return { places };
    });
  },
}));

function viewOf(key: string): PageView {
  return useZoomStore.getState().places.get(key) ?? ACTUAL_SIZE;
}

export const htmlZoom = {
  viewOf,
  pinch: (
    key: string,
    pinch: { factor: number; at: Point; box: Box },
  ): void => {
    useZoomStore.getState().change(key, (view) => zoomedAt(view, pinch));
  },
  pan: (key: string, pan: { by: Point; box: Box }): Point => {
    const { view, rest } = panned(viewOf(key), pan);
    useZoomStore.getState().change(key, () => view);
    return rest;
  },
  fit: (key: string, box: Box): void => {
    useZoomStore.getState().change(key, (view) => clamped(view, box));
  },
};

export function useHtmlZoom(key: string): PageView {
  return useZoomStore((state) => state.places.get(key) ?? ACTUAL_SIZE);
}
