import { create } from "zustand";

type FoldedFolders = { folded: ReadonlySet<string> };

const useFoldedStore = create<FoldedFolders>()(() => ({ folded: new Set() }));

export function useFoldedFolders(): ReadonlySet<string> {
  return useFoldedStore(({ folded }) => folded);
}

export function toggleFolder(folder: string): void {
  useFoldedStore.setState(({ folded }) => {
    const next = new Set(folded);
    if (!next.delete(folder)) next.add(folder);
    return { folded: next };
  });
}
