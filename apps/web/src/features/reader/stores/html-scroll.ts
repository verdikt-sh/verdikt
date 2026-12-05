import { create } from "zustand";

import { keptReadingScroll, rememberReadingScroll } from "~/lib/task-panels";

export type ScrollPoint = { x: number; y: number };

export type ScrollPlace = { key: string; fingerprint: string };

type Remembered = ScrollPoint & { fingerprint: string };

type ScrollActions = {
  remember: (place: ScrollPlace, at: ScrollPoint) => void;
  forget: (key: string) => void;
};

type ScrollState = {
  places: ReadonlyMap<string, Remembered>;
  actions: ScrollActions;
};

const REMEMBERED = 256;

const useScrollStore = create<ScrollState>()((set) => ({
  places: new Map(),
  actions: {
    remember: ({ key, fingerprint }, at) => {
      set((state) => {
        const places = new Map(state.places);
        places.delete(key);
        places.set(key, { fingerprint, ...at });
        for (const oldest of places.keys()) {
          if (places.size <= REMEMBERED) break;
          places.delete(oldest);
        }
        return { places };
      });
    },
    forget: (key) => {
      set((state) => {
        if (!state.places.has(key)) return state;
        const places = new Map(state.places);
        places.delete(key);
        return { places };
      });
    },
  },
}));

export const htmlScroll = {
  remember: (place: ScrollPlace, at: ScrollPoint): void => {
    useScrollStore.getState().actions.remember(place, at);
    rememberReadingScroll(place.key, { ...at, fingerprint: place.fingerprint });
  },
  recall: ({ key, fingerprint }: ScrollPlace): ScrollPoint | null => {
    const { places, actions } = useScrollStore.getState();
    const found = places.get(key) ?? keptReadingScroll(key);
    if (found === null) return null;
    if (found.fingerprint !== fingerprint) {
      actions.forget(key);
      return null;
    }
    return { x: found.x, y: found.y };
  },
};
