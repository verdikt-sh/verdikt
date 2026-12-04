import { create } from "zustand";

import {
  ACTUAL_SIZE,
  fitWidth,
  overflows,
  type PageWidth,
  scaled,
  zoomedIn,
  zoomedOut,
  type ZoomStep,
} from "~/features/reader/lib/html/page-zoom";

type Measure = { page: PageWidth; at: number };

type Zoomed = { level: number; measure: Measure | null; fitting: boolean };

const STEPPED: Record<ZoomStep, (level: number) => number> = {
  in: zoomedIn,
  out: zoomedOut,
  actual: () => ACTUAL_SIZE,
};

type ZoomState = { places: ReadonlyMap<string, Zoomed> };

const REMEMBERED = 256;

const AT_ACTUAL_SIZE: Zoomed = {
  level: ACTUAL_SIZE,
  measure: null,
  fitting: false,
};

type ZoomActions = {
  change: (key: string, change: (place: Zoomed) => Zoomed) => void;
};

const useZoomStore = create<ZoomState & ZoomActions>()((set) => ({
  places: new Map(),
  change: (key, change) => {
    set((state) => {
      const before = state.places.get(key) ?? AT_ACTUAL_SIZE;
      const after = change(before);
      if (after === before) return state;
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

export const htmlZoom = {
  levelOf: (key: string): number =>
    useZoomStore.getState().places.get(key)?.level ?? ACTUAL_SIZE,
  zoom: (key: string, to: ZoomStep): void => {
    useZoomStore.getState().change(key, (place) => ({
      ...place,
      level: STEPPED[to](place.level),
      fitting: false,
    }));
  },
  scale: (key: string, factor: number): void => {
    useZoomStore.getState().change(key, (place) => ({
      ...place,
      level: scaled(place.level, factor),
      fitting: false,
    }));
  },
  fit: (key: string): void => {
    useZoomStore.getState().change(key, (place) => {
      const { measure } = place;
      if (measure !== null && overflows(measure.page)) {
        return {
          ...place,
          level: fitWidth(measure.at, measure.page),
          fitting: false,
        };
      }
      if (measure?.at === ACTUAL_SIZE) {
        return { ...place, level: ACTUAL_SIZE, fitting: false };
      }
      return { ...place, level: ACTUAL_SIZE, fitting: true };
    });
  },
  measured: (key: string, page: PageWidth): void => {
    useZoomStore.getState().change(key, (place) => {
      const measure = { page, at: place.level };
      if (!place.fitting) return { ...place, measure };
      return {
        level: overflows(page) ? fitWidth(place.level, page) : place.level,
        measure,
        fitting: false,
      };
    });
  },
};

export function useHtmlZoom(key: string): number {
  return useZoomStore((state) => state.places.get(key)?.level ?? ACTUAL_SIZE);
}
