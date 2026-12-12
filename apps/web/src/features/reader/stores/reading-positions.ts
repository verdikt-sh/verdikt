import { create } from "zustand";

import type { ListPosition } from "~/components/virtual-list";
import { withNewest } from "~/features/reader/lib/newest-kept";
import type { ReaderView } from "~/features/reader/lib/reader-document";

export type ReadPlace = {
  key: string;
  view: ReaderView;
  fingerprint: string;
};

type Left = Omit<ReadPlace, "key"> & { position: ListPosition };

type PositionsState = {
  left: ReadonlyMap<string, Left>;
  back: ReadonlySet<string>;
};

const REMEMBERED = 64;

const usePositionsStore = create<PositionsState>()(() => ({
  left: new Map(),
  back: new Set(),
}));

export function leaveAt(
  { key, view, fingerprint }: ReadPlace,
  position: ListPosition,
): void {
  usePositionsStore.setState((state) => {
    const left = withNewest(state.left, {
      key,
      value: { view, fingerprint, position },
      kept: REMEMBERED,
    });
    const back = new Set(state.back);
    back.delete(key);
    return { left, back };
  });
}

export function comeBackTo({
  key,
  view,
}: Omit<ReadPlace, "fingerprint">): void {
  if (usePositionsStore.getState().left.get(key)?.view !== view) return;
  usePositionsStore.setState(({ back }) => ({ back: new Set([...back, key]) }));
}

export function positionToOpenAt(place: ReadPlace): ListPosition | null {
  const { left, back } = usePositionsStore.getState();
  const found = back.has(place.key) ? left.get(place.key) : undefined;
  return found !== undefined &&
    found.view === place.view &&
    found.fingerprint === place.fingerprint
    ? found.position
    : null;
}
